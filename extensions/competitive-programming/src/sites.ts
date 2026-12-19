/** Where each site's contest list comes from, and how to read it. */
import type { ExtensionContext } from 'synqroy/sdk';

export type Site = 'codeforces' | 'codechef' | 'atcoder' | 'leetcode';

export interface Contest {
  readonly id: string;
  /** The setting that switches this sort of contest off, besides the site's own. */
  readonly kinds: readonly string[];
  readonly title: string;
  /** Seconds since 1970. */
  readonly start: number;
  readonly end: number;
  readonly url: string;
}

export const URLS: Record<Site, string> = {
  codeforces: 'https://codeforces.com/api/contest.list?gym=false',
  codechef: 'https://www.codechef.com/api/list/contests/all',
  atcoder: 'https://atcoder.jp/contests/?lang=en',
  leetcode:
    'https://leetcode.com/graphql?query=%7BtopTwoContests%7Btitle%20titleSlug%20startTime%20duration%7D%7D',
};

export const NAMES: Record<Site, string> = {
  codeforces: 'Codeforces',
  codechef: 'CodeChef',
  atcoder: 'AtCoder',
  leetcode: 'LeetCode',
};

/** `Starters 270` says little on a calendar, so the site's name goes in front when it is missing. */
const titled = (site: Site, name: string): string =>
  (name.toLowerCase().includes(NAMES[site].toLowerCase()) ? name : `${NAMES[site]} ${name}`).slice(
    0,
    200,
  );

export function codeforcesKinds(name: string): string[] {
  if (/educational/i.test(name)) return ['cfEducational'];
  const divisions = [...name.matchAll(/Div\.\s*([1-4])/g)].map((m) => `cfDiv${String(m[1])}`);
  return divisions.length > 0 ? divisions : ['cfOther'];
}

interface CodeforcesList {
  status?: string;
  result?: {
    id: number;
    name: string;
    phase: string;
    startTimeSeconds?: number;
    durationSeconds: number;
  }[];
}

function codeforces(text: string): Contest[] {
  const body = JSON.parse(text) as CodeforcesList;
  if (body.status !== 'OK') return [];
  return (body.result ?? []).flatMap((c) =>
    c.phase !== 'BEFORE' || c.startTimeSeconds === undefined
      ? []
      : [
          {
            id: `cf-${String(c.id)}`,
            kinds: codeforcesKinds(c.name),
            title: titled('codeforces', c.name),
            start: c.startTimeSeconds,
            end: c.startTimeSeconds + c.durationSeconds,
            url: `https://codeforces.com/contests/${String(c.id)}`,
          },
        ],
  );
}

interface CodechefList {
  future_contests?: {
    contest_code: string;
    contest_name: string;
    contest_start_date_iso: string;
    contest_end_date_iso: string;
  }[];
}

function codechef(text: string): Contest[] {
  const body = JSON.parse(text) as CodechefList;
  return (body.future_contests ?? []).map((c) => ({
    id: `cc-${c.contest_code}`,
    kinds: [],
    title: titled('codechef', c.contest_name),
    start: Date.parse(c.contest_start_date_iso) / 1000,
    end: Date.parse(c.contest_end_date_iso) / 1000,
    url: `https://www.codechef.com/${c.contest_code}`,
  }));
}

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#34;': '"',
  '&#39;': "'",
};

/** AtCoder has no list to ask for, so this reads the "upcoming" table of its contests page. */
function atcoder(html: string): Contest[] {
  const after = html.split('id="contest-table-upcoming"')[1] ?? '';
  const table = after.split('</table>')[0] ?? '';
  return table.split('<tr').flatMap((row) => {
    const at = />(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)\+(\d\d)(\d\d)</.exec(row);
    const link = /href="\/contests\/([\w-]+)">([^<]+)</.exec(row);
    const long = />(\d+):(\d\d)</.exec(row);
    if (at === null || link === null || long === null) return [];
    const [, day, clock, hours, minutes] = at;
    const [, code = '', name = ''] = link;
    const start = Date.parse(`${day}T${clock}+${hours}:${minutes}`) / 1000;
    const kinds = code.startsWith('awc')
      ? ['atcoderWeekday']
      : code.startsWith('ahc')
        ? ['atcoderHeuristic']
        : [];
    return [
      {
        id: `ac-${code}`,
        kinds,
        title: titled(
          'atcoder',
          name.replace(/&(amp|lt|gt|quot|#34|#39);/g, (e) => ENTITIES[e] ?? e).trim(),
        ),
        start,
        end: start + Number(long[1]) * 3600 + Number(long[2]) * 60,
        url: `https://atcoder.jp/contests/${code}`,
      },
    ];
  });
}

interface LeetcodeList {
  data?: {
    topTwoContests?: { title: string; titleSlug: string; startTime: number; duration: number }[];
  };
}

function leetcode(text: string): Contest[] {
  const body = JSON.parse(text) as LeetcodeList;
  return (body.data?.topTwoContests ?? []).map((c) => ({
    id: `lc-${c.titleSlug}`,
    kinds: [],
    title: titled('leetcode', c.title),
    start: c.startTime,
    end: c.startTime + c.duration,
    url: `https://leetcode.com/contest/${c.titleSlug}/`,
  }));
}

const READERS: Record<Site, (text: string) => Contest[]> = {
  codeforces,
  codechef,
  atcoder,
  leetcode,
};

export const SITES = Object.keys(READERS) as Site[];

/**
 * The contests a site lists as coming up. Each one always has some, so an empty answer means the
 * site changed or is unwell, and throws rather than clearing the calendar.
 */
export async function upcoming(ctx: ExtensionContext, site: Site): Promise<Contest[]> {
  const response = await ctx.api.network.fetch(URLS[site]);
  if (!response.ok) throw new Error(`${NAMES[site]} answered ${String(response.status)}.`);
  const found = READERS[site](await response.text()).filter(
    (c) => Number.isFinite(c.start) && c.end > c.start,
  );
  if (found.length === 0) throw new Error(`${NAMES[site]} did not send a contest list.`);
  return found;
}
