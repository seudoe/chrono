/**
 * The marketplace (prompt 12): publishers, immutable versions, approval, signing, reviews and
 * install counts. Both the API and the website go through here, so the rules live in one place.
 * Its tables are the one part of the database everyone shares.
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_ARCHIVE_LIMITS } from '@chrono/host/archive';
import { EXT_COMPAT_VERSION } from '@chrono/host/config';
import { loadZip } from '@chrono/host/intake';
import { compareSemVer, parseSemVer, type Manifest, type SemVer } from '@chrono/protocol';
import { hashToken, secretToken } from '../auth.js';
import type { Db, Row } from '../data/db.js';
import { ApiError } from '../http.js';

export const MAX_PACKAGE_BYTES = 10 * 1024 * 1024;
export const MAX_REVIEW = 1000;
const MAX_WAITING = 5;
const MAX_DOC = 20_000;
const RESERVED = 'chrono';
const PUBLISHER_NAME = /^[a-z][a-z0-9-]{1,38}$/;
const WEB_SESSION_MS = 7 * 24 * 3_600_000;

export interface Person {
  readonly userId: string;
  readonly isAdmin: boolean;
}

export type Status = 'pending' | 'approved' | 'rejected' | 'revoked';
export type Sort = 'relevance' | 'installs' | 'rating' | 'newest';

export interface Version {
  readonly id: string;
  readonly version: string;
  readonly status: Status;
  readonly sha256: string;
  readonly size: number;
  readonly manifest: Manifest;
  readonly signature: string | null;
  /** Why it was rejected or taken back. */
  readonly reason: string | null;
  readonly uploadedAt: number;
}

export interface Listing {
  readonly id: string;
  readonly name: string;
  readonly publisher: string;
  readonly description: string;
  readonly version: string;
  readonly categories: readonly string[];
  readonly installs: number;
  readonly rating: number | null;
  readonly reviews: number;
  readonly updatedAt: number;
}

export interface Review {
  readonly author: string;
  readonly stars: number;
  readonly text: string;
  readonly updatedAt: number;
  readonly mine: boolean;
  /** Names the review to an admin who removes it. */
  readonly key: string;
}

export interface Update {
  readonly id: string;
  /** Set when the installed version was taken back. */
  readonly revoked: string | null;
  readonly latest: { version: string; sha256: string; signature: string } | null;
}

const refuse = (message: string): ApiError => new ApiError(400, 'VALIDATION', message);
const missing = (): ApiError => new ApiError(404, 'NOT_FOUND', 'No such extension or version.');

const versionOf = (r: Row): Version => ({
  id: String(r.ext_id),
  version: String(r.version),
  status: r.status as Status,
  sha256: String(r.sha256),
  size: Number(r.size),
  manifest: JSON.parse(String(r.manifest)) as Manifest,
  signature: r.signature as string | null,
  reason: r.reason as string | null,
  uploadedAt: Number(r.uploaded_at),
});

const semver = (v: Version): SemVer =>
  parseSemVer(v.version) ?? { major: 0, minor: 0, patch: 0, prerelease: undefined };
const newestFirst = (a: Version, b: Version): number => compareSemVer(semver(b), semver(a));

/** What an approval signs: the app checks this before it installs anything. */
export const signedText = (id: string, version: string, sha256: string): string =>
  `${id}\n${version}\n${sha256}`;

function signingKey(dir: string) {
  const file = join(dir, 'market-key.pem');
  let pem: string;
  try {
    pem = readFileSync(file, 'utf8');
  } catch {
    pem = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' });
    writeFileSync(file, pem, { mode: 0o600 });
  }
  const key = createPrivateKey(pem);
  const publicKey = createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64');
  return { key, publicKey };
}

// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types -- the shape is the contract
export function marketStore(db: Db, dataDir: string, now: () => number) {
  const { key, publicKey } = signingKey(dataDir);
  const packages = join(dataDir, 'packages');
  mkdirSync(packages, { recursive: true });
  const fileOf = (sha256: string): string => join(packages, `${sha256}.chx`);

  const publisherOf = (userId: string): string | undefined => {
    const r = db.get('SELECT name FROM market_publishers WHERE user_id = ?', [userId]);
    return r === undefined ? undefined : String(r.name);
  };
  const versions = (id: string): Version[] =>
    db.all('SELECT * FROM market_versions WHERE ext_id = ?', [id]).map(versionOf).sort(newestFirst);
  const latest = (all: readonly Version[]): Version | undefined =>
    all.find((v) => v.status === 'approved');
  const version = (id: string, number: string): Version => {
    const r = db.get('SELECT * FROM market_versions WHERE ext_id = ? AND version = ?', [
      id,
      number,
    ]);
    if (r === undefined) throw missing();
    return versionOf(r);
  };

  const listing = (v: Version): Listing => {
    const installs = db.get('SELECT COUNT(*) AS n FROM market_installs WHERE ext_id = ?', [v.id]);
    const stars = db.get(
      'SELECT COUNT(*) AS n, AVG(stars) AS a FROM market_reviews WHERE ext_id = ?',
      [v.id],
    );
    const count = Number(stars?.n ?? 0);
    return {
      id: v.id,
      name: v.manifest.displayName,
      publisher: v.id.split('.')[0] ?? '',
      description: v.manifest.description,
      version: v.version,
      categories: v.manifest.categories ?? [],
      installs: Number(installs?.n ?? 0),
      rating: count === 0 ? null : Math.round(Number(stars?.a) * 10) / 10,
      reviews: count,
      updatedAt: v.uploadedAt,
    };
  };

  /** Every extension that has something to install. */
  const published = (): Version[] =>
    db.all('SELECT id FROM market_extensions').flatMap((r) => latest(versions(String(r.id))) ?? []);

  return {
    publicKey,
    publisherOf,
    versions,
    version,

    claim(person: Person, name: string): void {
      if (!PUBLISHER_NAME.test(name)) {
        throw refuse('Use 2 to 39 small letters, digits or dashes, starting with a letter.');
      }
      if (name === RESERVED && !person.isAdmin) throw refuse('That name is reserved.');
      db.transaction(() => {
        if (publisherOf(person.userId) !== undefined) throw refuse('You already have a name.');
        if (db.get('SELECT 1 AS x FROM market_publishers WHERE name = ?', [name]) !== undefined) {
          throw refuse('That name is taken.');
        }
        db.run('INSERT INTO market_publishers VALUES (?,?,?)', [name, person.userId, now()]);
      });
    },

    /** Checks a package and puts it in the queue. */
    upload(person: Person, data: Buffer): Version {
      const publisher = publisherOf(person.userId);
      if (publisher === undefined) throw refuse('Choose your publisher name first.');
      const loaded = loadZip(data, {
        dev: false,
        appVersion: EXT_COMPAT_VERSION,
        limits: { ...DEFAULT_ARCHIVE_LIMITS, maxArchiveBytes: MAX_PACKAGE_BYTES },
      });
      if (!loaded.ok) throw refuse(loaded.error.message);
      const { manifest, sha256, files } = loaded.value;
      if (manifest.id.split('.')[0] !== publisher) {
        throw refuse(`The id must start with "${publisher}.", your publisher name.`);
      }
      const text = (name: string): string =>
        (files.get(name)?.toString('utf8') ?? '').slice(0, MAX_DOC);
      return db.transaction(() => {
        const waiting = db.get(
          `SELECT COUNT(*) AS n FROM market_versions v JOIN market_extensions e ON e.id = v.ext_id
           WHERE e.publisher = ? AND v.status = 'pending'`,
          [publisher],
        );
        if (Number(waiting?.n ?? 0) >= MAX_WAITING) {
          throw refuse('Too many of your versions are waiting for approval.');
        }
        const earlier = versions(manifest.id)[0];
        const next = parseSemVer(manifest.version);
        if (
          next === undefined ||
          (earlier !== undefined && compareSemVer(next, semver(earlier)) <= 0)
        ) {
          throw refuse(`Use a version number higher than ${earlier?.version ?? '0.0.0'}.`);
        }
        writeFileSync(fileOf(sha256), data);
        db.run('INSERT OR IGNORE INTO market_extensions VALUES (?,?,?)', [
          manifest.id,
          publisher,
          now(),
        ]);
        db.run('INSERT INTO market_versions VALUES (?,?,?,?,?,?,?,?,?,?,?)', [
          manifest.id,
          manifest.version,
          'pending',
          sha256,
          data.length,
          JSON.stringify(manifest),
          text('README.md'),
          text('CHANGELOG.md'),
          null,
          null,
          now(),
        ]);
        return version(manifest.id, manifest.version);
      });
    },

    waiting(): Version[] {
      return db
        .all("SELECT * FROM market_versions WHERE status = 'pending' ORDER BY uploaded_at")
        .map(versionOf);
    },

    /** The version an admin compares a waiting one with. */
    current(id: string): Version | undefined {
      return latest(versions(id));
    },

    mine(userId: string): Version[] {
      const publisher = publisherOf(userId);
      if (publisher === undefined) return [];
      return db
        .all('SELECT id FROM market_extensions WHERE publisher = ? ORDER BY id', [publisher])
        .flatMap((r) => versions(String(r.id)));
    },

    approve(id: string, number: string): void {
      const v = version(id, number);
      if (v.status !== 'pending') throw refuse('That version is not waiting.');
      const signature = sign(null, Buffer.from(signedText(id, number, v.sha256)), key);
      db.run(
        "UPDATE market_versions SET status = 'approved', signature = ? WHERE ext_id = ? AND version = ?",
        [signature.toString('base64'), id, number],
      );
    },

    reject(id: string, number: string, reason: string): void {
      if (version(id, number).status !== 'pending') throw refuse('That version is not waiting.');
      db.run(
        "UPDATE market_versions SET status = 'rejected', reason = ? WHERE ext_id = ? AND version = ?",
        [reason.slice(0, 500) || 'No reason given.', id, number],
      );
    },

    /** Takes back one approved version, or all of them when none is named. */
    revoke(id: string, number: string | null, reason: string): void {
      const hit = versions(id).filter(
        (v) => v.status === 'approved' && (number === null || v.version === number),
      );
      if (hit.length === 0) throw missing();
      for (const v of hit) {
        db.run(
          "UPDATE market_versions SET status = 'revoked', reason = ? WHERE ext_id = ? AND version = ?",
          [reason.slice(0, 500) || 'Taken back by an admin.', id, v.version],
        );
      }
    },

    /** Everyone may have an approved version; its publisher and admins may have any. */
    package(person: Person | undefined, id: string, number: string): Buffer {
      const v = version(id, number);
      const owns = person !== undefined && publisherOf(person.userId) === id.split('.')[0];
      if (v.status !== 'approved' && !owns && person?.isAdmin !== true) throw missing();
      return readFileSync(fileOf(v.sha256));
    },

    search(query: string, category: string, sort: Sort): Listing[] {
      const q = query.trim().toLowerCase();
      const scored = published().flatMap((v) => {
        const m = v.manifest;
        if (category !== '' && !(m.categories ?? []).includes(category)) return [];
        let score = 0;
        if (q !== '') {
          if (m.displayName.toLowerCase().includes(q) || v.id.includes(q)) score = 2;
          else if (`${m.description} ${(m.keywords ?? []).join(' ')}`.toLowerCase().includes(q)) {
            score = 1;
          } else return [];
        }
        return [{ score, listing: listing(v) }];
      });
      const by: Record<Sort, (a: (typeof scored)[0], b: (typeof scored)[0]) => number> = {
        relevance: (a, b) => b.score - a.score || b.listing.installs - a.listing.installs,
        installs: (a, b) => b.listing.installs - a.listing.installs,
        rating: (a, b) => (b.listing.rating ?? 0) - (a.listing.rating ?? 0),
        newest: (a, b) => b.listing.updatedAt - a.listing.updatedAt,
      };
      return scored
        .sort((a, b) => by[sort](a, b) || a.listing.name.localeCompare(b.listing.name))
        .slice(0, 100)
        .map((s) => s.listing);
    },

    categories(): string[] {
      return [...new Set(published().flatMap((v) => v.manifest.categories ?? []))].sort();
    },

    detail(id: string, viewer: string | undefined) {
      const all = versions(id);
      const v = latest(all);
      if (v === undefined) throw missing();
      const docs = db.get(
        'SELECT readme, changelog FROM market_versions WHERE ext_id = ? AND version = ?',
        [id, v.version],
      );
      const reviews: Review[] = db
        .all('SELECT * FROM market_reviews WHERE ext_id = ? ORDER BY updated_at DESC LIMIT 100', [
          id,
        ])
        .map((r) => ({
          author: String(r.author),
          stars: Number(r.stars),
          text: String(r.text),
          updatedAt: Number(r.updated_at),
          mine: r.user_id === viewer,
          key: hashToken(`review:${String(r.user_id)}`),
        }));
      return {
        ...listing(v),
        sha256: v.sha256,
        signature: v.signature ?? '',
        manifest: v.manifest,
        size: v.size,
        publishedAt: Math.min(
          ...all.filter((x) => x.status === 'approved').map((x) => x.uploadedAt),
        ),
        readme: (docs?.readme ?? '') as string,
        changelog: (docs?.changelog ?? '') as string,
        versions: all.filter((x) => x.status === 'approved').map((x) => x.version),
        reviewList: reviews,
        own: viewer !== undefined && publisherOf(viewer) === id.split('.')[0],
      };
    },

    /** One per account, however many devices. */
    installed(id: string, userId: string): void {
      if (latest(versions(id)) === undefined) throw missing();
      db.run('INSERT OR IGNORE INTO market_installs VALUES (?,?,?)', [id, userId, now()]);
    },

    review(id: string, userId: string, author: string, stars: number, text: string): void {
      if (latest(versions(id)) === undefined) throw missing();
      if (publisherOf(userId) === id.split('.')[0]) throw refuse('You cannot review your own.');
      db.run('INSERT OR REPLACE INTO market_reviews VALUES (?,?,?,?,?,?)', [
        id,
        userId,
        author.slice(0, 80) || 'Someone',
        stars,
        text.trim().slice(0, MAX_REVIEW),
        now(),
      ]);
    },

    removeReview(id: string, userId: string): void {
      db.run('DELETE FROM market_reviews WHERE ext_id = ? AND user_id = ?', [id, userId]);
    },

    /** For an admin, who knows a review only by the key shown with it. */
    removeReviewByKey(id: string, reviewKey: string): void {
      for (const r of db.all('SELECT user_id FROM market_reviews WHERE ext_id = ?', [id])) {
        const userId = String(r.user_id);
        if (hashToken(`review:${userId}`) === reviewKey) this.removeReview(id, userId);
      }
    },

    /** Only copies that came from here are answered; a hand-made build is left alone. */
    updates(installed: readonly { id: string; sha256: string }[]): Update[] {
      return installed.flatMap(({ id, sha256 }) => {
        const all = versions(id);
        const mine = all.find((v) => v.sha256 === sha256);
        if (mine === undefined || (mine.status !== 'approved' && mine.status !== 'revoked')) {
          return [];
        }
        const next = latest(all);
        const newer =
          next !== undefined && compareSemVer(semver(next), semver(mine)) > 0 ? next : undefined;
        return [
          {
            id,
            revoked: mine.status === 'revoked' ? (mine.reason ?? '') : null,
            latest:
              newer === undefined
                ? null
                : {
                    version: newer.version,
                    sha256: newer.sha256,
                    signature: newer.signature ?? '',
                  },
          },
        ];
      });
    },

    /** The age a published extension allows for a shared address; undefined when none does. */
    sharedMaxAge(id: string, url: string): number | undefined {
      const ages = versions(id)
        .filter((v) => v.status === 'approved')
        .flatMap((v) => v.manifest.sharedData ?? [])
        .filter((s) => s.url === url)
        .map((s) => s.maxAgeMinutes);
      return ages.length === 0 ? undefined : (ages[0] ?? 0) * 60_000;
    },

    /** A token for the command line; making one ends the last. */
    newPublishToken(userId: string): string {
      const token = `chx_${secretToken()}`;
      db.run('INSERT OR REPLACE INTO market_tokens VALUES (?,?,?)', [
        userId,
        hashToken(token),
        now(),
      ]);
      return token;
    },
    tokenOwner(token: string): string | undefined {
      const r = db.get('SELECT user_id FROM market_tokens WHERE hash = ?', [hashToken(token)]);
      return r === undefined ? undefined : String(r.user_id);
    },

    startWebSession(userId: string): string {
      const token = secretToken();
      db.run('DELETE FROM market_sessions WHERE expires_at <= ?', [now()]);
      db.run('INSERT INTO market_sessions VALUES (?,?,?)', [
        hashToken(token),
        userId,
        now() + WEB_SESSION_MS,
      ]);
      return token;
    },
    webSession(token: string): string | undefined {
      const r = db.get('SELECT user_id FROM market_sessions WHERE hash = ? AND expires_at > ?', [
        hashToken(token),
        now(),
      ]);
      return r === undefined ? undefined : String(r.user_id);
    },
    endWebSession(token: string): void {
      db.run('DELETE FROM market_sessions WHERE hash = ?', [hashToken(token)]);
    },

    /** A banned developer's versions come down: approved ones are taken back, waiting ones refused. */
    removeDeveloper(userId: string, reason: string): void {
      const publisher = publisherOf(userId);
      if (publisher === undefined) return;
      for (const e of db.all('SELECT id FROM market_extensions WHERE publisher = ?', [publisher])) {
        for (const v of versions(String(e.id))) {
          if (v.status !== 'approved' && v.status !== 'pending') continue;
          db.run(
            'UPDATE market_versions SET status = ?, reason = ? WHERE ext_id = ? AND version = ?',
            [v.status === 'approved' ? 'revoked' : 'rejected', reason, v.id, v.version],
          );
        }
      }
      db.run('DELETE FROM market_tokens WHERE user_id = ?', [userId]);
    },

    /** The newest reviews, for an admin who may remove them. */
    recentReviews(
      limit: number,
    ): { extId: string; key: string; author: string; stars: number; text: string }[] {
      return db
        .all('SELECT * FROM market_reviews ORDER BY updated_at DESC LIMIT ?', [limit])
        .map((r) => ({
          extId: String(r.ext_id),
          key: hashToken(`review:${String(r.user_id)}`),
          author: String(r.author),
          stars: Number(r.stars),
          text: String(r.text),
        }));
    },

    /** A deleted account takes its reviews and sign-ins; the name stays taken. */
    forget(userId: string): void {
      for (const table of [
        'market_reviews',
        'market_installs',
        'market_tokens',
        'market_sessions',
      ]) {
        db.run(`DELETE FROM ${table} WHERE user_id = ?`, [userId]);
      }
      db.run("UPDATE market_publishers SET user_id = 'gone:' || name WHERE user_id = ?", [userId]);
    },
  };
}

export type Market = ReturnType<typeof marketStore>;
