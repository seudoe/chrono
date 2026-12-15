/**
 * Package intake (prompt 05 §4): turns a ZIP or a folder into a validated, in-memory package. The
 * apps use it to install and the marketplace to check an upload, so both judge a package alike.
 */
import { createHash } from 'node:crypto';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { domainError, err, ok, type Result } from '@kalends/core';
import {
  API_VERSION,
  satisfies,
  validateManifest,
  type Manifest,
  type ManifestIssue,
} from '@kalends/protocol';
import {
  DEFAULT_ARCHIVE_LIMITS,
  checkEntryName,
  readArchive,
  type ArchiveLimits,
} from './archive.js';

export interface Package {
  readonly manifest: Manifest;
  readonly files: ReadonlyMap<string, Buffer>;
  readonly sha256: string;
  readonly warnings: readonly ManifestIssue[];
  readonly source: 'zip' | 'folder';
}

export interface IntakeOptions {
  /** Development installs (from a folder, or with the developer switch) may use localhost origins. */
  readonly dev: boolean;
  readonly appVersion: string;
  readonly limits?: ArchiveLimits;
}

const bad = (message: string, details?: Record<string, unknown>): Result<never> =>
  err(domainError('VALIDATION_FAILED', message, details));

function fromFiles(
  files: Map<string, Buffer>,
  source: 'zip' | 'folder',
  sha256: string,
  opts: IntakeOptions,
): Result<Package> {
  const raw = files.get('manifest.json');
  if (raw === undefined) return bad('The package has no manifest.json at its top level.');
  let json: unknown;
  try {
    json = JSON.parse(raw.toString('utf8'));
  } catch {
    return bad('manifest.json is not valid JSON.');
  }
  const m = validateManifest(json, { dev: opts.dev });
  if (!m.ok) {
    const first = m.issues[0];
    return bad(`The manifest is not valid: ${first?.path ?? ''} ${first?.message ?? ''}`.trim(), {
      issues: m.issues.slice(0, 10),
    });
  }
  const manifest = m.value;
  if (!satisfies(API_VERSION, manifest.engines.api)) {
    return err(
      domainError(
        'VALIDATION_FAILED',
        `This extension needs extension API ${manifest.engines.api}; this app provides ${API_VERSION}.`,
        { reason: 'api_version' },
      ),
    );
  }
  if (!satisfies(opts.appVersion, manifest.engines.kalends)) {
    return bad(
      `This extension needs Kalends ${manifest.engines.kalends}; you have ${opts.appVersion}.`,
      { reason: 'app_version' },
    );
  }
  if (!manifest.platforms.includes('desktop')) {
    return bad('This extension does not support the desktop app.', { reason: 'platform' });
  }
  for (const file of [
    manifest.main,
    ...(manifest.ui ?? []),
    ...(manifest.icon ? [manifest.icon] : []),
  ]) {
    if (!files.has(file)) return bad(`The manifest names ${file}, but it is not in the package.`);
  }
  return ok({ manifest, files, sha256, warnings: m.warnings, source });
}

export function loadZip(buf: Buffer, opts: IntakeOptions): Result<Package> {
  const r = readArchive(buf, opts.limits ?? DEFAULT_ARCHIVE_LIMITS);
  if (!r.ok) return r;
  const files = new Map<string, Buffer>();
  for (const e of r.value.entries) files.set(e.path, e.data);
  return fromFiles(files, 'zip', r.value.sha256, opts);
}

/** A development folder: same rules as a ZIP (names, sizes), plus no symlinks or junctions. */
export async function loadFolder(dir: string, opts: IntakeOptions): Promise<Result<Package>> {
  const limits = opts.limits ?? DEFAULT_ARCHIVE_LIMITS;
  const files = new Map<string, Buffer>();
  let total = 0;
  const hash = createHash('sha256');
  const walk = async (rel: string): Promise<Result<null>> => {
    const names = (await readdir(join(dir, rel))).sort();
    for (const name of names) {
      const relPath = rel === '' ? name : `${rel}/${name}`;
      if (relPath === 'node_modules' || relPath.startsWith('node_modules/') || name === '.git')
        continue;
      const full = join(dir, relPath);
      const st = await lstat(full);
      if (st.isSymbolicLink()) return bad(`${relPath} is a link, which packages cannot contain.`);
      if (st.isDirectory()) {
        const r = await walk(relPath);
        if (!r.ok) return r;
        continue;
      }
      if (!st.isFile()) return bad(`${relPath} is not a regular file.`);
      const checked = checkEntryName(relPath);
      if (!checked.ok || checked.path !== relPath) {
        return bad(`${relPath} has a name packages cannot use.`);
      }
      if (st.size > limits.maxFileBytes) return bad(`${relPath} is too large.`);
      total += st.size;
      if (total > limits.maxTotalBytes || files.size >= limits.maxEntries) {
        return bad('The folder is too large to install.');
      }
      const data = await readFile(full);
      files.set(relPath, data);
      hash.update(relPath).update(data);
    }
    return ok(null);
  };
  const walked = await walk('');
  if (!walked.ok) return walked;
  return fromFiles(files, 'folder', hash.digest('hex'), opts);
}
