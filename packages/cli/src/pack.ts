/**
 * `kalends package`: build, validate strictly, and write `<name>-<version>.chx`.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build, filesIn } from './build.js';
import { CliError } from './output.js';
import { requireManifest, type Project } from './project.js';
import { exitCodeFor, formatDiagnostic, noticesText, validate } from './validate.js';
import { zip } from './zip.js';

const TEXT = /(\.(js|mjs|json|map|html|css|md|txt|svg)|(^|\/)(LICENSE|CHANGELOG|README))$/i;
const JUNK = /(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini|\.build-id)$/i;
const DOCS = ['README.md', 'CHANGELOG.md', 'LICENSE', 'LICENSE.md', 'LICENSE.txt'];

export interface Packaged {
  readonly file: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly entries: readonly { path: string; bytes: number }[];
}

export async function pack(
  project: Project,
  opts: { strict?: boolean; types?: boolean; out?: string } = {},
): Promise<Packaged> {
  const manifest = requireManifest(project.root);
  const strict = opts.strict ?? true;
  const checked = await validate(project, { types: opts.types ?? true });
  const code = exitCodeFor(checked.diagnostics, strict);
  if (code !== 0) {
    throw new CliError(
      `${checked.diagnostics.map(formatDiagnostic).join('\n')}\n\nNot packaged: fix the problems above.`,
      code,
    );
  }
  await build(project, { production: true });

  const files = new Map<string, Buffer>();
  const add = (path: string, data: Buffer): void => {
    if (JUNK.test(path)) return;
    // The same bytes whether the checkout used Windows or Unix line endings.
    files.set(
      path,
      TEXT.test(path) ? Buffer.from(data.toString('utf8').replaceAll('\r\n', '\n')) : data,
    );
  };
  const take = (path: string): void => {
    const full = join(project.root, path);
    if (existsSync(full)) add(path, readFileSync(full));
  };
  take('manifest.json');
  for (const f of DOCS) take(f);
  for (const f of filesIn(join(project.root, 'assets'))) take(`assets/${f}`);
  const out = project.config.outDir.replaceAll('\\', '/').replace(/^\.\/|\/$/g, '');
  for (const f of filesIn(project.outDir)) take(`${out}/${f}`);
  if (checked.licenses.length > 0) {
    add('THIRD_PARTY_NOTICES.txt', Buffer.from(`${noticesText(checked.licenses)}\n`));
  }
  for (const needed of [
    manifest.main,
    ...(manifest.ui ?? []),
    ...(manifest.icon === undefined ? [] : [manifest.icon]),
  ]) {
    if (!files.has(needed)) {
      throw new CliError(
        `manifest.json names ${needed}, but the build did not produce it.\nThe logic builds to ${out}/extension.js and views to ${out}/ui/.`,
      );
    }
  }

  const archive = zip(files);
  const name = manifest.id.split('.').slice(1).join('.') || manifest.id;
  const file = resolve(project.root, opts.out ?? `${name}-${manifest.version}.chx`);
  writeFileSync(file, archive);
  return {
    file,
    sha256: createHash('sha256').update(archive).digest('hex'),
    bytes: archive.length,
    entries: [...files].map(([path, data]) => ({ path, bytes: data.length })),
  };
}
