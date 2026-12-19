/**
 * Package intake (prompt 05 §4): turns a ZIP or a folder into a validated, in-memory package and
 * writes it to disk atomically. Nothing here trusts the package: the archive reader has already
 * rejected hostile entries, and the manifest is validated before any file is written.
 */
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { domainError, err, ok, type Capability, type Result } from '@synqroy/core';
import { wildcardMatches, type Manifest } from '@synqroy/protocol';
import type { Package } from '@synqroy/host/intake';

export { loadFolder, loadZip, type IntakeOptions, type Package } from '@synqroy/host/intake';

const bad = (message: string, details?: Record<string, unknown>): Result<never> =>
  err(domainError('VALIDATION_FAILED', message, details));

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
