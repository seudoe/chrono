import { createMockContext, type Mock } from '@synqroy/test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { activate, readCalendar } from '../src/extension.js';

const event = (uid: string, date: string, name: string, kind: string): string =>
  [
    'BEGIN:VEVENT',
    `DTSTART;VALUE=DATE:${date}`,
    `UID:${uid}`,
    `DESCRIPTION:${kind}`,
    `SUMMARY:${name}`,
    'END:VEVENT',
  ].join('\r\n');

const feed = [
  'BEGIN:VCALENDAR',
  event('a', '20270126', 'Republic Day', 'Public holiday'),
  event('b', '20270211', 'Vasant\r\n  Panchami\\, spring', 'Observance\\nTo hide'),
  event('c', '20210126', 'Long ago', 'Public holiday'),
  'END:VCALENDAR',
].join('\r\n');

let mock: Mock | undefined;
afterEach(async () => {
  vi.useRealTimers();
  await mock?.host.dispose();
});

describe('indian holidays', () => {
  it('reads folded and escaped lines', () => {
    expect(readCalendar(feed)[1]).toMatchObject({
      name: 'Vasant Panchami, spring',
      start: '2027-02-11',
      public: false,
    });
  });

  it('adds public holidays, and observances only while switched on', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-11T00:00:00Z'));
    mock = createMockContext({
      network: { mocks: [{ url: 'https://calendar.google.com/*', body: feed }] },
    });
    const { ctx, host } = mock;
    activate(ctx);
    const live = (): string[] =>
      host.items
        .list()
        .map((i) => i.title)
        .sort();
    const sync = (): Promise<unknown> => host.commands.execute('synqroy.indian-holidays.sync');

    await sync();
    await sync();
    expect(live()).toEqual(['Republic Day']);
    expect(host.items.list()[0]).toMatchObject({
      availability: 'free',
      temporal: { startDate: '2027-01-26' },
    });
    await host.settings.set('observances', true);
    await sync();
    expect(live()).toEqual(['Republic Day', 'Vasant Panchami, spring']);
    await host.settings.set('observances', false);
    await sync();
    expect(live()).toEqual(['Republic Day']);
  });

  it('refuses an empty calendar', async () => {
    mock = createMockContext({
      network: { mocks: [{ url: 'https://calendar.google.com/*', body: '<html>' }] },
    });
    activate(mock.ctx);
    await expect(mock.host.commands.execute('synqroy.indian-holidays.sync')).rejects.toThrow();
  });
});
