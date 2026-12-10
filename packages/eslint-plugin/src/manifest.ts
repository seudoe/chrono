/**
 * Finds the extension's `manifest.json` for the rules that compare code with it.
 */
import { readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export interface ManifestFacts {
  readonly commands: ReadonlySet<string>;
  readonly origins: readonly string[];
}

const cache = new Map<string, { mtimeMs: number; facts: ManifestFacts | undefined }>();

function read(path: string): ManifestFacts | undefined {
  let mtimeMs: number;
  try {
    mtimeMs = statSync(path).mtimeMs;
  } catch {
    return undefined;
  }
  const hit = cache.get(path);
  if (hit?.mtimeMs === mtimeMs) return hit.facts;
  let facts: ManifestFacts | undefined;
  try {
    const m = JSON.parse(readFileSync(path, 'utf8')) as {
      manifestVersion?: unknown;
      contributes?: { commands?: { id?: unknown }[] };
      network?: { origins?: unknown[] };
    };
    // A `manifest.json` of some other kind (a web app's, say) is not ours.
    if (m.manifestVersion !== undefined) {
      facts = {
        commands: new Set((m.contributes?.commands ?? []).map((c) => String(c.id))),
        origins: (m.network?.origins ?? []).map(String),
      };
    }
  } catch {
    facts = undefined;
  }
  cache.set(path, { mtimeMs, facts });
  return facts;
}

/** `explicit` (the rule option) or the nearest manifest above the file being linted. */
export function manifestFor(
  filename: string,
  cwd: string,
  explicit: string | undefined,
): ManifestFacts | undefined {
  if (explicit !== undefined) return read(resolve(cwd, explicit));
  let dir = dirname(resolve(cwd, filename));
  for (;;) {
    const facts = read(join(dir, 'manifest.json'));
    if (facts !== undefined) return facts;
    const up = dirname(dir);
    if (up === dir) return undefined;
    dir = up;
  }
}
