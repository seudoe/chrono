/**
 * `kalends validate`: what the app checks when installing, plus the static checks.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { API_VERSION, satisfies } from '@kalends/protocol';
import * as esbuild from 'esbuild';
import { bundleOptions, filesIn, shortName } from './build.js';
import { checkBundle, checkUsage, findSecrets, type Diagnostic } from './checks.js';
import { loadManifest, type Project } from './project.js';

export const SIZE_WARN = 2 * 1024 * 1024;
export const SIZE_ERROR = 10 * 1024 * 1024;

export interface License {
  readonly name: string;
  readonly version: string;
  readonly license: string;
  readonly text: string;
}

/** The licences of the packages whose code ended up in the bundle. */
export function licensesOf(root: string, metafile: esbuild.Metafile): License[] {
  const found = new Map<string, License>();
  for (const input of Object.keys(metafile.inputs)) {
    if (!input.includes('node_modules/')) continue;
    let dir = dirname(resolve(root, input));
    while (dir !== dirname(dir)) {
      const file = join(dir, 'package.json');
      if (existsSync(file)) {
        const pkg = JSON.parse(readFileSync(file, 'utf8')) as {
          name?: string;
          version?: string;
          license?: unknown;
        };
        // A folder-level package.json (only "type") is not the package itself.
        if (pkg.name !== undefined && pkg.version !== undefined) {
          const textFile = filesIn(dir).find((f) => /^(licen[cs]e|copying)(\.\w+)?$/i.test(f));
          found.set(`${pkg.name}@${pkg.version}`, {
            name: pkg.name,
            version: pkg.version,
            license: typeof pkg.license === 'string' ? pkg.license : '',
            text: textFile === undefined ? '' : readFileSync(join(dir, textFile), 'utf8'),
          });
          break;
        }
      }
      dir = dirname(dir);
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function noticesText(licenses: readonly License[]): string {
  return licenses
    .map((l) =>
      `${l.name} ${l.version} (${l.license || 'licence not stated'})\n${l.text.trim()}`.trim(),
    )
    .join('\n\n---\n\n');
}

function typeCheck(project: Project): Diagnostic[] {
  const config = ['tsconfig.json', 'jsconfig.json'].find((f) => existsSync(join(project.root, f)));
  if (config === undefined) return [];
  // A jsconfig is only for the editor unless it asks for checking.
  if (
    config === 'jsconfig.json' &&
    !/"checkJs"\s*:\s*true/.test(readFileSync(join(project.root, config), 'utf8'))
  ) {
    return [];
  }
  let tsc: string;
  try {
    const require = createRequire(join(project.root, 'package.json'));
    tsc = join(dirname(require.resolve('typescript/package.json')), 'bin', 'tsc');
  } catch {
    return [
      {
        severity: 'warning',
        code: 'types',
        message: 'TypeScript is not installed, so types were not checked.',
        hint: 'npm install -D typescript',
      },
    ];
  }
  const run = spawnSync(process.execPath, [tsc, '--noEmit', '--pretty', 'false', '-p', config], {
    cwd: project.root,
    encoding: 'utf8',
  });
  if (run.status === 0) return [];
  return `${run.stdout}${run.stderr}`
    .split('\n')
    .filter((l) => l.includes('error TS'))
    .slice(0, 20)
    .map((l) => {
      const m = /^(.*?)\((\d+),\d+\): error (TS\d+): (.*)$/.exec(l.trim());
      return {
        severity: 'error' as const,
        code: 'types',
        message: m === null ? l.trim() : `${m[4] ?? ''} (${m[3] ?? ''})`,
        ...(m === null ? {} : { file: m[1] ?? '', line: Number(m[2]) }),
      };
    });
}

const SOURCE = /\.(ts|tsx|js|jsx|mjs|json|html|css|env)$/;

function secretScan(project: Project): Diagnostic[] {
  const folders = [dirname(relative(project.root, project.entry)) || '.', 'ui'];
  const files = new Set(['manifest.json', 'kalends.config.json']);
  for (const folder of folders) {
    for (const f of filesIn(join(project.root, folder))) {
      if (SOURCE.test(f) && !f.includes('node_modules/')) {
        files.add(folder === '.' ? f : `${folder.replaceAll('\\', '/')}/${f}`);
      }
    }
  }
  return [...files].flatMap((f) => {
    const path = join(project.root, f);
    return existsSync(path) && statSync(path).size < SIZE_ERROR
      ? findSecrets(readFileSync(path, 'utf8'), f)
      : [];
  });
}

export interface Validation {
  readonly diagnostics: readonly Diagnostic[];
  readonly licenses: readonly License[];
  /** Size of the minified logic bundle. */
  readonly bundleBytes: number;
}

export async function validate(
  project: Project,
  opts: { types?: boolean } = {},
): Promise<Validation> {
  const diagnostics: Diagnostic[] = [];
  const { manifest, issues } = loadManifest(project.root);
  for (const i of issues) {
    diagnostics.push({
      severity: i.severity,
      code: 'manifest',
      message: `${i.path}: ${i.message}`,
      file: 'manifest.json',
      ...(i.hint === undefined ? {} : { hint: i.hint }),
    });
  }
  if (manifest !== undefined && !satisfies(API_VERSION, manifest.engines.api)) {
    diagnostics.push({
      severity: 'error',
      code: 'manifest',
      message: `/engines/api: ${manifest.engines.api} does not include extension API ${API_VERSION}, so the app will refuse to install this.`,
      file: 'manifest.json',
    });
  }
  diagnostics.push(...secretScan(project));

  let licenses: License[] = [];
  let bundleBytes = 0;
  try {
    // In memory, minified (the size that ships) and with a map back to the sources.
    const result = await esbuild.build({
      ...bundleOptions(project, { production: true, write: false }),
      outfile: join(project.outDir, 'extension.js'),
    });
    const code = result.outputFiles?.find((f) => f.path.endsWith('.js'))?.text ?? '';
    const map = result.outputFiles?.find((f) => f.path.endsWith('.map'))?.text ?? '';
    bundleBytes = Buffer.byteLength(code);
    if (bundleBytes > SIZE_WARN) {
      diagnostics.push({
        severity: bundleBytes > SIZE_ERROR ? 'error' : 'warning',
        code: 'size',
        message: `The bundle is ${(bundleBytes / 1024 / 1024).toFixed(1)} MB.`,
        hint: 'Remove large dependencies; the limit is 10 MB.',
      });
    }
    if (manifest !== undefined) {
      const facts = checkBundle(code, map, manifest);
      diagnostics.push(...facts.diagnostics, ...checkUsage(facts, manifest));
    }
    licenses = result.metafile === undefined ? [] : licensesOf(project.root, result.metafile);
    for (const l of licenses) {
      if (l.license === '' || /^(UNLICENSED|SEE LICENSE)/i.test(l.license)) {
        diagnostics.push({
          severity: 'warning',
          code: 'license',
          message: `${shortName(l.name)} ${l.version} does not state a licence.`,
          hint: 'Check that you may ship it.',
        });
      }
    }
  } catch (e) {
    const errors = (e as { errors?: esbuild.Message[] }).errors;
    if (errors === undefined) throw e;
    for (const m of errors) {
      diagnostics.push({
        severity: 'error',
        code: m.text.includes('Node.js module') ? 'node-builtin' : 'build',
        message: m.text,
        ...(m.location === null ? {} : { file: m.location.file, line: m.location.line }),
        ...(m.notes[0] === undefined ? {} : { hint: m.notes[0].text }),
      });
    }
  }
  if (opts.types !== false) diagnostics.push(...typeCheck(project));
  return { diagnostics, licenses, bundleBytes };
}

export function formatDiagnostic(d: Diagnostic): string {
  const where =
    d.file === undefined ? '' : `${d.file}${d.line === undefined ? '' : `:${String(d.line)}`}: `;
  const hint = d.hint === undefined ? '' : `\n    ${d.hint}`;
  return `${where}${d.severity} [${d.code}] ${d.message}${hint}`;
}

/** 0 ok, 1 errors, 2 warnings under `--strict`. */
export function exitCodeFor(diagnostics: readonly Diagnostic[], strict: boolean): 0 | 1 | 2 {
  if (diagnostics.some((d) => d.severity === 'error')) return 1;
  return strict && diagnostics.length > 0 ? 2 : 0;
}
