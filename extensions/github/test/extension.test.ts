import { createMockContext, type Mock } from '@kalends/test';
import { afterEach, describe, expect, it } from 'vitest';
import manifest from '../manifest.json';
import { activate } from '../src/extension.js';

const issue = (n: number, extra: object = {}): object => ({
  node_id: `n${String(n)}`,
  number: n,
  title: `Thing ${String(n)}`,
  html_url: `https://github.com/o/r/issues/${String(n)}`,
  repository_url: 'https://api.github.com/repos/o/r',
  ...extra,
});

let mock: Mock | undefined;
afterEach(async () => {
  await mock?.host.dispose();
});

/** Signed in through the real device flow, with GitHub's answers faked. */
function host(): {
  mock: Mock;
  lists: { issues: object[]; prs: object[]; reviews: object[] };
  run: (command: string) => Promise<unknown>;
} {
  const lists = { issues: [] as object[], prs: [] as object[], reviews: [] as object[] };
  const answer = (key: keyof typeof lists): object => ({
    get items() {
      return lists[key];
    },
  });
  const search = 'https://api.github.com/search/issues*';
  mock = createMockContext({
    network: {
      mocks: [
        { url: `${search}is%3Aissue*`, body: answer('issues') },
        { url: `${search}is%3Apr%20assignee*`, body: answer('prs') },
        { url: `${search}review-requested*`, body: answer('reviews') },
        {
          url: 'https://github.com/login/device/code',
          method: 'POST',
          body: {
            device_code: 'dc',
            user_code: 'AB-12',
            verification_uri: 'https://github.com/login/device',
            interval: 1,
          },
        },
        {
          url: 'https://github.com/login/oauth/access_token',
          method: 'POST',
          body: { access_token: 'token' },
        },
      ],
    },
  });
  const made = mock;
  activate(made.ctx, 'client-id');
  return {
    mock: made,
    lists,
    run: (command) => made.host.commands.execute(`kalends.github.${command}`),
  };
}

describe('github', () => {
  it('says how to set up while there is no client id', async () => {
    mock = createMockContext({ manifest });
    activate(mock.ctx);
    await mock.host.commands.execute('kalends.github.signIn');
    expect(mock.host.messages[0]?.text).toContain('client ID');
    await mock.host.scheduler.runJob('refresh');
    expect(mock.host.network.requests).toEqual([]);
  });

  it('turns work into tasks, finishes closed ones and signs out', async () => {
    const t = host();
    t.lists.issues = [issue(1, { milestone: { due_on: '2027-01-15T08:00:00Z' } })];
    t.lists.prs = [issue(2)];
    t.lists.reviews = [issue(2), issue(3)];
    t.mock.host.answer('allow');
    await t.run('signIn');
    const find = (n: number) =>
      t.mock.host.items.list().find((i) => i.title.includes(`#${String(n)}`));
    expect(t.mock.host.items.list()).toHaveLength(3);
    expect(find(1)).toMatchObject({ temporal: { startDate: '2027-01-15' }, status: 'planned' });
    expect(find(2)?.title).toBe('o/r#2 Thing 2');
    expect(find(3)?.title).toBe('Review: o/r#3 Thing 3');

    t.lists.issues = [];
    await t.run('sync');
    expect(find(1)?.status).toBe('completed');
    t.lists.issues = [issue(1)];
    await t.run('sync');
    expect(find(1)?.status).toBe('planned');

    await t.run('signOut');
    expect(await t.mock.ctx.api.auth.getSession('github')).toBeNull();
    expect(t.mock.host.items.list()).toHaveLength(3);
  });
});
