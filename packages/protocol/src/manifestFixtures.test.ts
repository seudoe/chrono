/** Deliberately broken manifests: each is rejected at the place that is wrong. */
import { describe, expect, it } from 'vitest';
import { validateManifest } from './index.js';

const base = {
  manifestVersion: 1,
  id: 'acme.sync',
  displayName: 'Acme Sync',
  version: '1.2.3',
  description: 'Syncs things.',
  engines: { kalends: '^1.0.0', api: '^1.0.0' },
  main: 'dist/extension.js',
  platforms: ['desktop'],
  capabilities: { required: ['commands', 'items.create'], optional: [] },
  contributes: { commands: [{ id: 'acme.sync.go', title: 'Go' }] },
};
const command = { id: 'acme.sync.go', title: 'Go' };
const web = (origin: string): object => ({
  capabilities: { required: ['network'] },
  network: { origins: [origin] },
  privacy: { transmits: [{ origin, purpose: 'x', dataCategories: ['none'] }] },
});
const contributes = (more: object): object => ({ contributes: { commands: [command], ...more } });
const job = { id: 'j', every: 'PT1H' };
const view = { id: 'acme.sync.v', title: 'V', location: 'sidebar', entry: 'ui/index.html' };
const provider = {
  id: 'p',
  label: 'P',
  flow: 'device',
  clientId: 'c',
  scopes: [],
  tokenUrl: 'https://auth.acme.com/token',
};

/** [what is wrong, the change, where the diagnostic points] */
const BROKEN: [string, object, string][] = [
  ['manifest version from the future', { manifestVersion: 2 }, '/manifestVersion'],
  ['no id', { id: undefined }, '/id'],
  ['id without publisher', { id: 'sync' }, '/id'],
  ['id in capitals', { id: 'Acme.Sync' }, '/id'],
  ['id with a path', { id: '../x.y' }, '/id'],
  ['empty name', { displayName: '' }, '/displayName'],
  ['name too long', { displayName: 'x'.repeat(61) }, '/displayName'],
  ['no description', { description: undefined }, '/description'],
  ['description too long', { description: 'x'.repeat(501) }, '/description'],
  ['version not SemVer', { version: '1.0' }, '/version'],
  ['version with a v', { version: 'v1.0.0' }, '/version'],
  ['no engines', { engines: undefined }, '/engines'],
  ['no api range', { engines: { kalends: '^1.0.0' } }, '/engines/api'],
  ['bad kalends range', { engines: { kalends: 'latest', api: '^1.0.0' } }, '/engines/kalends'],
  ['bad api range', { engines: { kalends: '^1.0.0', api: 'new' } }, '/engines/api'],
  ['empty main', { main: '' }, '/main'],
  ['platforms not a list', { platforms: 'desktop' }, '/platforms'],
  ['unknown engine', { engines: { kalends: '*', api: '^1.0.0', node: '22' } }, '/engines'],
  ['no main', { main: undefined }, '/main'],
  ['absolute main', { main: '/etc/x.js' }, '/main'],
  ['main outside the package', { main: '../x.js' }, '/main'],
  ['icon outside the package', { icon: '../i.png' }, '/icon'],
  ['no platforms', { platforms: [] }, '/platforms'],
  ['unknown platform', { platforms: ['toaster'] }, '/platforms/0'],
  ['bad repository', { repository: 'not a url' }, '/repository'],
  ['too many categories', { categories: ['a', 'b', 'c', 'd', 'e', 'f'] }, '/categories'],
  ['too many keywords', { keywords: Array.from({ length: 11 }, () => 'k') }, '/keywords'],
  ['unknown top-level field', { postinstall: 'rm' }, '/'],
  ['no capabilities', { capabilities: undefined }, '/capabilities'],
  ['unknown capability', { capabilities: { required: ['root'] } }, '/capabilities/required/0'],
  [
    'capability in both lists',
    { capabilities: { required: ['commands'], optional: ['commands'] } },
    '/capabilities',
  ],
  [
    'capability twice',
    { capabilities: { required: ['commands', 'commands'] } },
    '/capabilities/required',
  ],
  ['plain http origin', web('http://api.acme.com'), '/network/origins/0'],
  ['wildcard everything', web('https://*'), '/network/origins/0'],
  ['origin with a path', web('https://api.acme.com/v1'), '/network/origins/0'],
  ['localhost origin', web('https://localhost'), '/network/origins/0'],
  ['private address origin', web('https://192.168.0.1'), '/network/origins/0'],
  ['unknown activation event', { activationEvents: ['onEverything'] }, '/activationEvents/0'],
  [
    'activation for no command',
    { activationEvents: ['onCommand:acme.sync.nope'] },
    '/activationEvents/0',
  ],
  ['activation for no view', { activationEvents: ['onView:nope'] }, '/activationEvents/0'],
  ['activation for no job', { activationEvents: ['onJob:nope'] }, '/activationEvents/0'],
  ['unknown contribution', contributes({ themes: [] }), '/contributes'],
  [
    'command without title',
    { contributes: { commands: [{ id: 'acme.sync.go' }] } },
    '/contributes/commands/0/title',
  ],
  [
    'command with extra field',
    { contributes: { commands: [{ ...command, run: 'x' }] } },
    '/contributes/commands/0',
  ],
  ['unknown menu place', contributes({ menus: { 'window/top': [] } }), '/contributes/menus'],
  [
    'view in an unknown place',
    contributes({ views: [{ ...view, location: 'popup' }] }),
    '/contributes/views/0/location',
  ],
  [
    'view outside the package',
    contributes({ views: [{ ...view, entry: '../x.html' }] }),
    '/contributes/views/0/entry',
  ],
  [
    'status text too long',
    contributes({ statusBar: [{ id: 's', text: 'x'.repeat(41) }] }),
    '/contributes/statusBar/0/text',
  ],
  [
    'unknown status icon',
    contributes({ statusBar: [{ id: 's', icon: 'skull' }] }),
    '/contributes/statusBar/0/icon',
  ],
  ['settings not an object', contributes({ settings: { type: 'array' } }), '/contributes/settings'],
  [
    'item field with a bad pointer',
    contributes({ itemFields: [{ label: 'L', pointer: 'status', type: 'text' }] }),
    '/contributes/itemFields/0/pointer',
  ],
  ['mount without a name', contributes({ mount: {} }), '/contributes/mount/displayName'],
  [
    'job interval not a duration',
    contributes({ jobs: [{ ...job, every: 'hourly' }] }),
    '/contributes/jobs/0/every',
  ],
  [
    'job with an unknown need',
    contributes({ jobs: [{ ...job, requires: 'gpu' }] }),
    '/contributes/jobs/0/requires',
  ],
  [
    'job with bad jitter',
    contributes({ jobs: [{ ...job, jitter: '5m' }] }),
    '/contributes/jobs/0/jitter',
  ],
  [
    'unknown sign-in flow',
    contributes({ authProviders: [{ ...provider, flow: 'password' }] }),
    '/contributes/authProviders/0/flow',
  ],
  [
    'sign-in with a client secret',
    contributes({ authProviders: [{ ...provider, clientSecret: 's' }] }),
    '/contributes/authProviders/0',
  ],
  [
    'sign-in without a token address',
    contributes({ authProviders: [{ ...provider, tokenUrl: undefined }] }),
    '/contributes/authProviders/0/tokenUrl',
  ],
  [
    'data category unknown',
    {
      ...web('https://api.acme.com'),
      privacy: {
        transmits: [{ origin: 'https://api.acme.com', purpose: 'x', dataCategories: ['all'] }],
      },
    },
    '/privacy/transmits/0/dataCategories/0',
  ],
  [
    'no purpose given',
    {
      ...web('https://api.acme.com'),
      privacy: { transmits: [{ origin: 'https://api.acme.com', dataCategories: ['none'] }] },
    },
    '/privacy/transmits/0/purpose',
  ],
];

/** Variations that must stay accepted. */
const FINE: [string, object][] = [
  ['as it is', {}],
  ['a prerelease', { version: '2.0.0-beta.1' }],
  ['an exact engine', { engines: { kalends: '1.0.0', api: '^1.0.0' } }],
  ['every platform', { platforms: ['desktop', 'web', 'mobile'] }],
  ['an icon and licence', { icon: 'assets/icon.png', license: 'MIT' }],
  ['a repository', { repository: 'https://example.com/repo' }],
  ['categories', { categories: ['sync'], keywords: ['calendar'] }],
  ['a schema reference', { $schema: './schema.json' }],
  ['no contributions', { contributes: undefined }],
  ['no permissions', { capabilities: {} }],
  ['optional permissions', { capabilities: { optional: ['storage'] } }],
  ['a network origin', web('https://api.acme.com')],
  ['a subdomain wildcard', web('https://*.acme.com')],
  ['a startup event', { activationEvents: ['onStartupFinished', 'onInstall', 'onUpgrade'] }],
  ['a command event', { activationEvents: ['onCommand:acme.sync.go'] }],
  ['a menu entry', contributes({ menus: { 'item/context': [{ command: 'acme.sync.go' }] } })],
  ['a mount', contributes({ mount: { displayName: 'Acme' } })],
  ['a setting', contributes({ settings: { type: 'object', properties: {} } })],
  ['a status item', contributes({ statusBar: [{ id: 's', text: 'Ready' }] })],
  ['an item field', contributes({ itemFields: [{ label: 'L', pointer: '/a/b', type: 'badge' }] })],
];

describe('broken manifests', () => {
  it.each(BROKEN)('rejects %s', (_what, patch, path) => {
    const result = validateManifest(JSON.parse(JSON.stringify({ ...base, ...patch })) as unknown, {
      strict: true,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.map((i) => i.path || '/')).toContainEqual(expect.stringContaining(path));
    }
  });

  it.each(FINE)('accepts %s', (_what, patch) => {
    const result = validateManifest(JSON.parse(JSON.stringify({ ...base, ...patch })) as unknown);
    expect(result.ok ? [] : result.issues).toEqual([]);
  });

  it('keeps the number of cases the spec asks for', () => {
    expect(BROKEN.length).toBeGreaterThanOrEqual(60);
    expect(BROKEN.length + FINE.length).toBeGreaterThanOrEqual(80);
  });
});
