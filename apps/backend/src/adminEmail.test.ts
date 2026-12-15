import { describe, expect, it } from 'vitest';
import { ADMIN } from './auth.js';
import type { Deps } from './deps.js';
import { personOf } from './routes/market.js';

const deps = (
  email: string,
  verified: boolean,
  config: { localOnly: boolean; CHRONO_ADMIN_EMAIL?: string },
): Deps =>
  ({
    config,
    accounts: { profile: () => Promise.resolve({ email, name: '', verified }) },
  }) as unknown as Deps;

describe('who is the store admin', () => {
  it('is the address in CHRONO_ADMIN_EMAIL once its owner has proved it, on a public server', async () => {
    const config = { localOnly: false, CHRONO_ADMIN_EMAIL: 'me@example.com' };
    expect((await personOf(deps('me@example.com', true, config), 'u')).isAdmin).toBe(true);
    expect((await personOf(deps('me@example.com', false, config), 'u')).isAdmin).toBe(false);
    expect((await personOf(deps('other@example.com', true, config), 'u')).isAdmin).toBe(false);
  });

  it('is nobody on a public server with no address set, not even the test admin', async () => {
    const config = { localOnly: false };
    expect((await personOf(deps(ADMIN.email, true, config), 'u')).isAdmin).toBe(false);
    expect((await personOf(deps('', true, config), 'u')).isAdmin).toBe(false);
  });

  it('keeps the test admin on a server that stays on this computer', async () => {
    expect((await personOf(deps(ADMIN.email, true, { localOnly: true }), 'u')).isAdmin).toBe(true);
  });
});
