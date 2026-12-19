/** The files of each template. Pure: names in, text out. */
import { deflateSync } from 'node:zlib';
import { ManifestSchema } from '@synqroy/protocol';
import { z } from 'zod';

export const TEMPLATES = {
  minimal: 'One command, the smallest thing that works',
  'item-provider': 'Adds items from a web service and keeps them up to date',
  view: 'A sidebar panel built with React',
  oauth: 'Signs in to a service and shows it in the status bar',
} as const;

export type Template = keyof typeof TEMPLATES;
export type Language = 'ts' | 'js';

export interface Project {
  readonly publisher: string;
  readonly name: string;
  readonly template: Template;
  readonly language: Language;
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

const title = (name: string): string =>
  name
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

/** Removes the few type annotations the templates use, for the JavaScript variants. */
const typed = (ts: boolean, annotation: string): string => (ts ? annotation : '');

/** The version of the `synqroy` package that new projects ask for. */
export const SYNQROY_RANGE = '^0.2.0';

function manifestFor(p: Project): Record<string, unknown> {
  const id = `${p.publisher}.${p.name}`;
  const base = {
    $schema: './.vscode/manifest.schema.json',
    manifestVersion: 1,
    id,
    displayName: title(p.name),
    version: '0.1.0',
    description: TEMPLATES[p.template],
    icon: 'assets/icon.png',
    license: 'MIT',
    // While Synqroy is unreleased every build of it is 0.0.0.
    engines: { synqroy: '>=0.0.0', api: '^1.0.0' },
    main: 'dist/extension.js',
    platforms: ['desktop'],
  };
  const command = (name: string, label: string): object => ({
    id: `${id}.${name}`,
    title: label,
    category: title(p.name),
  });
  const calls = (origin: string, purpose: string): object => ({
    origin,
    purpose,
    dataCategories: ['none'],
  });

  switch (p.template) {
    case 'minimal':
      return {
        ...base,
        capabilities: { required: ['commands', 'storage'] },
        activationEvents: [`onCommand:${id}.hello`],
        contributes: { commands: [command('hello', 'Say hello')] },
      };
    case 'item-provider':
      return {
        ...base,
        capabilities: {
          required: ['commands', 'network', 'items.create', 'items.update', 'scheduler.background'],
        },
        network: { origins: ['https://api.example.com'] },
        privacy: { transmits: [calls('https://api.example.com', 'Download the event list')] },
        activationEvents: ['onInstall', `onCommand:${id}.sync`, 'onJob:refresh'],
        contributes: {
          commands: [command('sync', 'Update now')],
          mount: { displayName: title(p.name) },
          jobs: [{ id: 'refresh', every: 'PT6H', requires: 'network' }],
        },
      };
    case 'view':
      return {
        ...base,
        capabilities: { required: ['views.sidebar', 'storage'] },
        ui: ['dist/ui/index.html'],
        activationEvents: [`onView:${id}.panel`],
        contributes: {
          activityBar: { id: `${id}.bar`, title: title(p.name) },
          views: [
            {
              id: `${id}.panel`,
              title: title(p.name),
              location: 'sidebar',
              entry: 'dist/ui/index.html',
            },
          ],
        },
      };
    case 'oauth':
      return {
        ...base,
        capabilities: {
          required: ['commands', 'network', 'auth.oauth'],
        },
        network: { origins: ['https://github.com', 'https://api.github.com'] },
        privacy: {
          transmits: [
            calls('https://github.com', 'Sign in'),
            calls('https://api.github.com', 'Read your profile name'),
          ],
        },
        activationEvents: ['onStartupFinished', `onCommand:${id}.connect`],
        contributes: {
          commands: [command('connect', 'Sign in')],
          statusBar: [{ id: `${id}.account`, text: 'Sign in', command: `${id}.connect` }],
          authProviders: [
            {
              id: 'github',
              label: 'GitHub',
              flow: 'device',
              deviceUrl: 'https://github.com/login/device/code',
              tokenUrl: 'https://github.com/login/oauth/access_token',
              scopes: ['read:user'],
              // Register your own app and put its public client id here. There is no secret.
              clientId: 'YOUR_CLIENT_ID',
            },
          ],
        },
      };
  }
}

function sourceFor(p: Project): string {
  const ts = p.language === 'ts';
  const id = `${p.publisher}.${p.name}`;
  const head = ts ? "import type { ExtensionContext } from 'synqroy/sdk';\n" : '';
  const open = ts
    ? 'export function activate(ctx: ExtensionContext): void {'
    : "/** @param {import('synqroy/sdk').ExtensionContext} ctx */\nexport function activate(ctx) {";

  switch (p.template) {
    case 'minimal':
      return `${head}
${open}
  ctx.subscriptions.push(
    ctx.api.commands.register('${id}.hello', async () => {
      const count = ((await ctx.api.storage.local.get${typed(ts, '<number>')}('count')) ?? 0) + 1;
      await ctx.api.storage.local.set('count', count);
      await ctx.api.window.showMessage(\`Hello number \${String(count)}\`);
    }),
  );
}
`;
    case 'item-provider':
      return `${ts ? "import { time, type ExtensionContext } from 'synqroy/sdk';" : "import { time } from 'synqroy/sdk';"}

const SOURCE = 'https://api.example.com/events';
${ts ? '\ninterface RemoteEvent {\n  id: string;\n  name: string;\n  start: string;\n  end: string;\n}\n' : ''}
${ts ? 'async function sync(ctx: ExtensionContext): Promise<void> {' : "/** @param {import('synqroy/sdk').ExtensionContext} ctx */\nasync function sync(ctx) {"}
  const response = await ctx.api.network.fetch(SOURCE);
  if (!response.ok) throw new Error(\`The service answered \${String(response.status)}\`);
  const events = ${ts ? '(await response.json()) as RemoteEvent[]' : 'await response.json()'};
  // One call for the whole list. The same id updates the same item next time.
  await ctx.api.items.upsertMany(
    events.map((event) => ({
      externalId: event.id,
      title: event.name,
      semanticType: 'event',
      managed: true,
      directoryId: ctx.mount?.directoryId ?? null,
      temporal: time.interval(event.start, event.end, 'UTC'),
    })),
  );
}

${open}
  ctx.subscriptions.push(
    ctx.api.commands.register('${id}.sync', () => sync(ctx)),
    ctx.api.scheduler.onJob('refresh', () => sync(ctx)),
  );
  if (ctx.activationReason === 'onInstall') {
    sync(ctx).catch((error${typed(ts, ': unknown')}) => ctx.api.log.error(String(error)));
  }
}
`;
    case 'view':
      return `${head}
${open}
  const view = '${id}.panel';
  ctx.subscriptions.push(
    ctx.api.views.onDidReceiveMessage(view, async (message) => {
      let count = (await ctx.api.storage.local.get${typed(ts, '<number>')}('count')) ?? 0;
      if (message === 'add') {
        count += 1;
        await ctx.api.storage.local.set('count', count);
      }
      await ctx.api.views.postMessage(view, { count });
    }),
  );
}
`;
    case 'oauth':
      return `${head}
${ts ? 'async function showAccount(ctx: ExtensionContext): Promise<void> {' : "/** @param {import('synqroy/sdk').ExtensionContext} ctx */\nasync function showAccount(ctx) {"}
  const session = await ctx.api.auth.getSession('github');
  if (session === null) {
    await ctx.api.statusBar.update('${id}.account', { text: 'Sign in' });
    return;
  }
  // The app adds the token itself; your code never sees it.
  const response = await ctx.api.network.fetch('https://api.github.com/user', { auth: 'github' });
  const user = ${ts ? '(await response.json()) as { login: string }' : 'await response.json()'};
  await ctx.api.statusBar.update('${id}.account', { text: user.login });
}

${ts ? 'export async function activate(ctx: ExtensionContext): Promise<void> {' : "/** @param {import('synqroy/sdk').ExtensionContext} ctx */\nexport async function activate(ctx) {"}
  ctx.subscriptions.push(
    ctx.api.commands.register('${id}.connect', async () => {
      await ctx.api.auth.connect('github');
      await showAccount(ctx);
    }),
  );
  await showAccount(ctx);
}
`;
  }
}

function testFor(p: Project): string {
  const id = `${p.publisher}.${p.name}`;
  const x = p.language === 'ts' ? 'ts' : 'js';
  const head = `import { createMockContext } from 'synqroy/test';
import { afterEach, describe, expect, it } from 'vitest';
import { activate } from '../../src/extension.${x === 'ts' ? 'js' : x}';

let mock${p.language === 'ts' ? ': ReturnType<typeof createMockContext> | undefined' : ''};
afterEach(async () => {
  await mock?.host.dispose();
});

describe('${id}', () => {
`;
  const body = {
    minimal: `  it('counts its greetings', async () => {
    mock = createMockContext();
    activate(mock.ctx);
    await mock.host.commands.execute('${id}.hello');
    await mock.host.commands.execute('${id}.hello');
    // The app puts your extension's name in front of each message.
    expect(mock.host.messages.at(-1)?.text).toContain('Hello number 2');
  });
`,
    'item-provider': `  it('adds each event once, however often it runs', async () => {
    mock = createMockContext({ network: { mocks: 'test/fixtures/network' } });
    activate(mock.ctx);
    await mock.host.commands.execute('${id}.sync');
    await mock.host.commands.execute('${id}.sync');
    expect(mock.host.items.list().map((i) => i.title)).toEqual(['Opening night']);
  });
`,
    view: `  it('counts clicks from the view', async () => {
    mock = createMockContext();
    activate(mock.ctx);
    await mock.host.views.send('${id}.panel', 'add');
    await mock.host.idle();
    expect(mock.host.views.messagesTo('${id}.panel')).toEqual([{ count: 1 }]);
  });
`,
    oauth: `  it('signs in and shows who you are', async () => {
    mock = createMockContext({ network: { mocks: 'test/fixtures/network' } });
    await activate(mock.ctx);
    mock.host.answer('allow');
    await mock.host.commands.execute('${id}.connect');
    expect(mock.host.statusBar.items()[0]?.text).toBe('octocat');
  });
`,
  }[p.template];
  return `${head}${body}});\n`;
}

/** One test in the real app: `npm run test:app`. */
function driverTestFor(p: Project): string {
  const id = `${p.publisher}.${p.name}`;
  const body = {
    minimal: `    await app.executeCommand('${id}.hello');
    await app.waitForIdle();
    const calls = (await app.entries()).filter((e) => e.method === 'window.showMessage');
    expect(calls.at(-1)?.detail).toContain('Hello number 1');`,
    'item-provider': `    await app.network.mock(
      JSON.parse(readFileSync('test/fixtures/network/events.json', 'utf8')),
    );
    await app.executeCommand('${id}.sync');
    await app.waitForIdle();
    expect((await app.items.list()).map((i) => i.title)).toContain('Opening night');`,
    view: `    const view = await app.getViewFrame('${id}.panel');
    await view.getByRole('button', { name: 'Add one' }).click();
    await view.getByText('Clicked 1 times').waitFor();`,
    oauth: `    await app.waitForIdle();
    const calls = (await app.entries()).map((e) => e.method);
    expect(calls).toContain('statusBar.update');`,
  }[p.template];
  const expects = p.template !== 'view';
  return `${p.template === 'item-provider' ? "import { readFileSync } from 'node:fs';\n" : ''}import { launchApp } from 'synqroy/test/app';
import { ${expects ? 'afterAll, expect, it' : 'afterAll, it'} } from 'vitest';

const app = await launchApp();
afterAll(() => app.close());

it('works in the real app', async () => {
${body}
});
`;
}

function viewFiles(p: Project): Record<string, string> {
  const ts = p.language === 'ts';
  const x = ts ? 'tsx' : 'jsx';
  return {
    'ui/index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>${title(p.name)}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./main.${x}"></script>
  </body>
</html>
`,
    [`ui/main.${x}`]: `import { acquireViewApi } from 'synqroy/sdk/view';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

const synqroy = acquireViewApi();

function Panel() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const subscription = synqroy.onMessage((message) => {
      setCount(${ts ? '(message as { count: number }).count' : 'message.count'});
    });
    void synqroy.postMessage('load');
    return () => {
      subscription.dispose();
    };
  }, []);
  return (
    <main>
      <p aria-live="polite">Clicked {count} times</p>
      <button type="button" onClick={() => void synqroy.postMessage('add')}>
        Add one
      </button>
    </main>
  );
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<Panel />);
`,
    'ui/style.css': `body {
  margin: 0;
  padding: 12px;
  font: var(--synqroy-font, 13px system-ui);
  color: var(--synqroy-foreground, inherit);
}
`,
    ...(ts ? { 'ui/style.d.ts': "declare module '*.css';\n" } : {}),
  };
}

function fixtureFiles(template: Template): Record<string, string> {
  if (template === 'item-provider') {
    return {
      'test/fixtures/network/events.json': json([
        {
          url: 'https://api.example.com/events',
          body: [
            {
              id: 'e1',
              name: 'Opening night',
              start: '2026-06-01T18:00:00Z',
              end: '2026-06-01T20:00:00Z',
            },
          ],
        },
      ]),
    };
  }
  if (template === 'oauth') {
    return {
      'test/fixtures/network/github.json': json([
        {
          url: 'https://github.com/login/device/code',
          method: 'POST',
          body: {
            device_code: 'device',
            user_code: 'ABCD-1234',
            verification_uri: 'https://github.com/login/device',
            interval: 0,
            expires_in: 900,
          },
        },
        {
          url: 'https://github.com/login/oauth/access_token',
          method: 'POST',
          body: { access_token: 'test-token', token_type: 'bearer' },
        },
        { url: 'https://api.github.com/user', body: { login: 'octocat' } },
      ]),
    };
  }
  return {};
}

function toolingFiles(p: Project): Record<string, string> {
  const ts = p.language === 'ts';
  const view = p.template === 'view';
  const dev: Record<string, string> = {
    synqroy: SYNQROY_RANGE,
    playwright: '^1.50.0',
    '@eslint/js': '^10.0.0',
    eslint: '^10.0.0',
    vite: '^8.0.0',
    vitest: '^5.0.0',
    ...(ts
      ? { '@types/node': '^24.0.0', typescript: '^6.0.0', 'typescript-eslint': '^8.75.0' }
      : {}),
    ...(view
      ? {
          'eslint-plugin-jsx-a11y': '^6.10.0',
          ...(ts ? { '@types/react': '^19.0.0', '@types/react-dom': '^19.0.0' } : {}),
        }
      : {}),
  };
  const compiler = {
    compilerOptions: {
      target: 'es2023',
      module: 'esnext',
      moduleResolution: 'bundler',
      lib: ['es2023', 'dom'],
      strict: true,
      types: ['node'],
      noEmit: true,
      skipLibCheck: true,
      resolveJsonModule: true,
      ...(view ? { jsx: 'react-jsx' } : {}),
      ...(ts ? {} : { allowJs: true, checkJs: false }),
    },
    include: view ? ['src', 'ui', 'test'] : ['src', 'test'],
  };
  const eslint = `import js from '@eslint/js';
import synqroy from 'synqroy/eslint';
${view ? "import a11y from 'eslint-plugin-jsx-a11y';\n" : ''}${ts ? "import tseslint from 'typescript-eslint';\n" : ''}
export default [
  { ignores: ['dist/**'] },
  js.configs.recommended,
${ts ? '  ...tseslint.configs.recommended,\n' : ''}  { files: ['src/**'], ...synqroy.configs.recommended },
${
  view
    ? `  {
    files: ['ui/**/*.{${ts ? 'tsx' : 'jsx'}}'],
    ...a11y.flatConfigs.recommended,
${ts ? '' : '    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },\n'}  },
`
    : ''
}${ts ? '' : "  { languageOptions: { globals: { document: 'readonly' } } },\n"}];
`;

  return {
    'package.json': json({
      name: p.name,
      version: '0.1.0',
      private: true,
      type: 'module',
      license: 'MIT',
      scripts: {
        dev: 'synqroy dev',
        build: 'synqroy build',
        validate: 'synqroy validate',
        test: 'synqroy test --unit',
        'test:app': 'synqroy test --driver',
        lint: 'eslint .',
        package: 'synqroy package',
      },
      dependencies: view ? { react: '^19.0.0', 'react-dom': '^19.0.0' } : {},
      devDependencies: Object.fromEntries(
        Object.entries(dev).sort(([a], [b]) => a.localeCompare(b)),
      ),
      ...(view ? { overrides: { 'eslint-plugin-jsx-a11y': { eslint: '$eslint' } } } : {}),
    }),
    [ts ? 'tsconfig.json' : 'jsconfig.json']: json(compiler),
    'eslint.config.js': eslint,
    'synqroy.config.json': json({ entry: `src/extension.${ts ? 'ts' : 'js'}` }),
  };
}

function editorFiles(p: Project): Record<string, string> {
  const schema = z.toJSONSchema(ManifestSchema, { io: 'input', unrepresentable: 'any' });
  const origin = `synqroy-ext://${p.publisher}.${p.name}`;
  const attach = (name: string, urlFilter: string, extra: object = {}): object => ({
    name,
    type: 'chrome',
    request: 'attach',
    port: 9333,
    urlFilter,
    // The app may still be opening when the first build is done.
    timeout: 30000,
    sourceMaps: true,
    webRoot: '${workspaceFolder}',
    sourceMapPathOverrides: { [`${origin}/*`]: '${workspaceFolder}/*' },
    skipFiles: ['<node_internals>/**'],
    ...extra,
  });
  return {
    '.vscode/manifest.schema.json': json(schema),
    '.vscode/launch.json': json({
      version: '0.2.0',
      configurations: [
        // Your code runs in a worker of a hidden page; the debugger follows it from the page.
        attach('Debug extension', `${origin}/__host/*`, { preLaunchTask: 'synqroy: dev' }),
        ...(p.template === 'view' ? [attach('Debug view', `${origin}/dist/ui/*`)] : []),
      ],
    }),
    '.vscode/tasks.json': json({
      version: '2.0.0',
      tasks: [
        {
          label: 'synqroy: dev',
          type: 'npm',
          script: 'dev',
          isBackground: true,
          problemMatcher: {
            owner: 'synqroy',
            fileLocation: ['relative', '${workspaceFolder}'],
            pattern: {
              regexp: '^(.+?):(\\d+):(\\d+): (error|warning): (.*)$',
              file: 1,
              line: 2,
              column: 3,
              severity: 4,
              message: 5,
            },
            background: {
              activeOnStart: true,
              beginsPattern: '\\[synqroy\\] build started',
              endsPattern: '\\[synqroy\\] build finished',
            },
          },
        },
      ],
    }),
    '.vscode/extensions.json': json({ recommendations: ['dbaeumer.vscode-eslint'] }),
    '.vscode/settings.json': json({
      'json.schemas': [{ fileMatch: ['/manifest.json'], url: './.vscode/manifest.schema.json' }],
    }),
  };
}

/** A plain 128×128 PNG to replace with a real icon. */
export function icon(): Buffer {
  const SIZE = 128;
  const row = Buffer.alloc(1 + SIZE * 3);
  for (let x = 0; x < SIZE; x++) row.set([0x4f, 0x6b, 0xed], 1 + x * 3);
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    let crc = 0xffffffff;
    for (const byte of body) {
      crc ^= byte;
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(SIZE, 0);
  header.writeUInt32BE(SIZE, 4);
  header.set([8, 2], 8);
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: SIZE }, () => row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const license = (publisher: string, year: number): string => `MIT License

Copyright (c) ${String(year)} ${publisher}

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
associated documentation files (the "Software"), to deal in the Software without restriction,
including without limitation the rights to use, copy, modify, merge, publish, distribute,
sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or
substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
`;

export function projectFiles(p: Project, year: number): Record<string, string | Buffer> {
  const x = p.language;
  return {
    'manifest.json': json(manifestFor(p)),
    [`src/extension.${x}`]: sourceFor(p),
    [`test/unit/extension.test.${x}`]: testFor(p),
    'test/fixtures/profile.json': json({
      directories: ['Samples'],
      items: [
        {
          title: 'A sample item',
          directory: 'Samples',
          temporal: { shape: 'moment', at: `${String(year)}-06-01T09:00:00Z`, zone: 'UTC' },
        },
      ],
    }),
    [`test/driver/app.test.${x}`]: driverTestFor(p),
    ...fixtureFiles(p.template),
    ...(p.template === 'view' ? viewFiles(p) : {}),
    ...toolingFiles(p),
    ...editorFiles(p),
    'assets/icon.png': icon(),
    '.github/workflows/ci.yml': `name: CI
on: [push, pull_request]
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm install
      - run: npm run lint
      - run: npm test
      - run: npm run validate
      - run: npm run package
`,
    'README.md': `# ${title(p.name)}

${TEMPLATES[p.template]}.

\`\`\`sh
npm install
npm run dev       # opens a separate Synqroy window with test data
npm test
npm run package   # makes the .chx file to share
\`\`\`

To debug in VS Code, press F5.
`,
    'CHANGELOG.md': '# Changelog\n\n## 0.1.0\n\n- First version.\n',
    LICENSE: license(p.publisher, year),
    '.gitignore': 'node_modules/\ndist/\n*.chx\n',
  };
}
