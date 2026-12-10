/**
 * Package intake (prompt 05 §4): turns a ZIP or a folder into a validated, in-memory package and
 * writes it to disk atomically. Nothing here trusts the package: the archive reader has already
 * rejected hostile entries, and the manifest is validated before any file is written.
 */
import { createHash } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { domainError, err, ok, type Capability, type Result } from '@chrono/core';
import {
  API_VERSION,
  satisfies,
  validateManifest,
  wildcardMatches,
  type Manifest,
  type ManifestIssue,
} from '@chrono/protocol';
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
  if (!satisfies(opts.appVersion, manifest.engines.chrono)) {
    return bad(
      `This extension needs Chrono ${manifest.engines.chrono}; you have ${opts.appVersion}.`,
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

// ---- consent ------------------------------------------------------------------------------------

export interface Consent {
  readonly required: readonly Capability[];
  readonly optional: readonly Capability[];
  readonly origins: readonly string[];
}

export const consentOf = (m: Manifest): Consent => ({
  required: m.capabilities.required,
  optional: m.capabilities.optional,
  origins: m.network.origins,
});

export interface Escalation {
  readonly newCapabilities: readonly Capability[];
  readonly newOrigins: readonly string[];
  readonly escalates: boolean;
}

/** What an update asks for beyond what the user already approved. */
export function escalation(
  next: Manifest,
  previous: { approved: readonly Capability[]; origins: readonly string[] },
): Escalation {
  const asked = [...next.capabilities.required, ...next.capabilities.optional];
  const newCapabilities = asked.filter((c) => !previous.approved.includes(c));
  const newOrigins = next.network.origins.filter(
    (o) => !previous.origins.some((p) => p === o || wildcardMatches(p, o)),
  );
  return {
    newCapabilities: [...new Set(newCapabilities)],
    newOrigins,
    escalates: newCapabilities.length > 0 || newOrigins.length > 0,
  };
}

export interface Approval {
  readonly capabilities: readonly Capability[];
  readonly origins: readonly string[];
  readonly manageOwnItems: boolean;
}

/** An approval is valid when it covers every required capability and stays inside the manifest. */
export function checkApproval(m: Manifest, a: Approval): Result<null> {
  const allowed = new Set<Capability>([...m.capabilities.required, ...m.capabilities.optional]);
  for (const c of a.capabilities) {
    if (!allowed.has(c)) return bad(`The extension did not ask for ${c}.`, { capability: c });
  }
  for (const c of m.capabilities.required) {
    if (!a.capabilities.includes(c)) {
      return bad(`${c} is required for this extension to work.`, { capability: c });
    }
  }
  for (const o of a.origins) {
    if (!m.network.origins.includes(o))
      return bad(`The extension did not ask for ${o}.`, { origin: o });
  }
  return ok(null);
}

// ---- disk -----------------------------------------------------------------------------------------

export const versionDir = (root: string, id: string, version: string): string =>
  join(root, id, version);

/** Windows scanners briefly hold new files, which makes an immediate rename fail. */
async function renameWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await rename(from, to);
      return;
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (attempt >= 8 || (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY')) throw e;
      await new Promise((r) => setTimeout(r, attempt * 50));
    }
  }
}

/** Writes to a temporary sibling, then renames into place; a crash leaves nothing half-installed. */
export async function writePackage(root: string, pkg: Package): Promise<string> {
  const target = versionDir(root, pkg.manifest.id, pkg.manifest.version);
  const tmp = `${target}.tmp-${String(process.pid)}-${String(Date.now())}`;
  await rm(tmp, { recursive: true, force: true });
  try {
    for (const [rel, data] of pkg.files) {
      const dest = join(tmp, ...rel.split('/'));
      await mkdir(dirname(dest), { recursive: true });
      await writeFile(dest, data);
    }
    await mkdir(dirname(target), { recursive: true });
    await rm(target, { recursive: true, force: true });
    await renameWithRetry(tmp, target);
  } catch (e) {
    await rm(tmp, { recursive: true, force: true });
    throw e;
  }
  return target;
}

/** Keeps the newest `keep` version folders (the current and one rollback target). */
export async function pruneVersions(root: string, id: string, keep: string[]): Promise<void> {
  let names: string[];
  try {
    names = await readdir(join(root, id));
  } catch {
    return;
  }
  for (const n of names) {
    if (!keep.includes(n)) await rm(join(root, id, n), { recursive: true, force: true });
  }
}
