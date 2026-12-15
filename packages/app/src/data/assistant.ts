/**
 * The assistant's view of the calendar (prompt 09 §4, §6, §9), in the data process. Everything it
 * returns is cut down to what the AI may see, and text from the calendar is marked as data.
 */
import { parseToolCall, parseWrite, type ReadTool, type WriteRequest } from '@kalends/ai';
import {
  INSIGHT_KINDS,
  addDays,
  busyIntervals,
  dateInZone,
  effectiveReadLevel,
  findFreeSlots,
  findInsights,
  parsePlainDate,
  resolveInDirectory,
  startOfDay,
  trackerProgress,
  urgency,
  isPending,
  type AclContext,
  type IanaZone,
  type Insight,
  type InsightKind,
  type Instant,
  type Item,
  type Result,
  type TrackerLink,
} from '@kalends/core';
import {
  exceptionsFor,
  getItem,
  listDirectories,
  queryWindow,
  search,
  type WindowEntry,
} from '@kalends/host/queries';
import {
  ACCESS_LEVELS,
  accessOf,
  aiCapabilities,
  aiContext,
  setAccess,
  setAiCapabilities,
  type AccessLevel,
  type AiCapabilities,
} from './assistantAccess.js';
import { isoLocal, parseWhen, timeFields, whenText } from './assistantTime.js';
import {
  AI,
  applyWrites,
  previewWrites,
  type AppliedWrites,
  type Preview,
  type WriteDeps,
} from './assistantWrites.js';

const DAY = 86_400_000;
const MAX_RECORDS = 50;
const MAX_WINDOW_DAYS = 62;

export interface ToolOutcome {
  readonly result: unknown;
  /** The result carries text the user did not write (§6): changes now need a click. */
  readonly tainted: boolean;
}

export interface AccessRow {
  readonly directoryId: string;
  readonly name: string;
  readonly depth: number;
  readonly level: AccessLevel;
}

export interface InsightSettings {
  readonly disabled: readonly InsightKind[];
}

/** One call's view of the data. */
class Reader {
  tainted = false;
  private readonly acl: AclContext;
  private readonly dirs;
  private readonly now: Instant;
  hidden = 0;

  constructor(
    private readonly deps: WriteDeps,
    readonly zone: IanaZone,
  ) {
    this.now = deps.now();
    this.acl = aiContext(deps.db, this.now);
    this.dirs = listDirectories(deps.db);
  }

  level(item: Item): 'full' | 'busy' | null {
    const level = effectiveReadLevel(this.acl, AI, item);
    if (level === 'read_full' || level === 'read_basic') return 'full';
    return level === 'availability' ? 'busy' : null;
  }

  path(id: string | null): string {
    const names: string[] = [];
    let cur = id;
    while (cur !== null) {
      const dir = this.dirs.find((d) => d.id === cur);
      if (dir === undefined) break;
      names.unshift(dir.name);
      cur = dir.parentId;
    }
    return names.join('/');
  }

  /** Marks text from the calendar as data, and notices when the user did not write it. */
  text(item: Item, value: string): { untrusted_text: string } {
    if (
      item.managedBy !== null ||
      item.source.kind === 'extension' ||
      item.source.kind === 'import' ||
      item.source.kind === 'capture'
    ) {
      this.tainted = true;
    }
    return { untrusted_text: value.slice(0, 2000) };
  }

  record(item: Item, recurrenceId?: string): Record<string, unknown> | undefined {
    const level = this.level(item);
    if (level === null) {
      this.hidden++;
      return undefined;
    }
    const base = {
      id: item.id,
      ...(recurrenceId === undefined ? {} : { occurrence: recurrenceId }),
      ...timeFields(item.temporal, this.zone),
      availability: item.availability,
    };
    if (level === 'busy')
      return { ...base, restricted: 'You can only see that this time is taken.' };
    const folder = this.path(item.directoryId);
    return {
      ...base,
      title: this.text(item, item.title),
      type: item.semanticType,
      status: item.status,
      priority: item.priority,
      ...(folder === '' ? {} : { folder: { untrusted_text: folder } }),
      ...(item.location === undefined ? {} : { location: this.text(item, item.location) }),
      ...(item.tags.length === 0 ? {} : { tags: this.text(item, item.tags.join(', ')) }),
      ...(item.recurrence === undefined && recurrenceId === undefined ? {} : { repeats: true }),
    };
  }

  /** At most fifty, saying how many were left out. */
  records(entries: readonly WindowEntry[]): Record<string, unknown> {
    const all = entries.flatMap((e) => {
      const r = this.record(e.item, e.series?.recurrenceId);
      return r === undefined ? [] : [r];
    });
    return {
      items: all.slice(0, MAX_RECORDS),
      ...(all.length > MAX_RECORDS
        ? { more: all.length - MAX_RECORDS, hint: 'Narrow the search to see the rest.' }
        : {}),
      ...(this.hidden > 0
        ? { notShown: `${String(this.hidden)} items you have no access to` }
        : {}),
    };
  }

  /** Every occurrence between two instants, soonest first. */
  between(start: Instant, end: Instant, directoryIds: string[] | null = null): WindowEntry[] {
    const at = (i: Item): string =>
      i.temporal.shape === 'moment'
        ? i.temporal.at
        : i.temporal.shape === 'interval'
          ? i.temporal.start
          : startOfDay(i.temporal.startDate, this.zone);
    return queryWindow(
      this.deps.db,
      { start, end, viewerZone: this.zone, directoryIds },
      this.now,
    ).entries.sort((a, b) => Date.parse(at(a.item)) - Date.parse(at(b.item)));
  }

  /** The window for two dates, the last one included. */
  window(start: string, end: string): { start: Instant; end: Instant } | string {
    const from = parsePlainDate(start);
    const to = parsePlainDate(end);
    if (!from.ok || !to.ok || to.value < from.value)
      return 'Give two dates, the earlier one first.';
    if (Date.parse(to.value) - Date.parse(from.value) >= MAX_WINDOW_DAYS * DAY) {
      return `At most ${String(MAX_WINDOW_DAYS)} days at a time.`;
    }
    return {
      start: startOfDay(from.value, this.zone),
      end: startOfDay(addDays(to.value, 1), this.zone),
    };
  }

  links(trackerId: string): Item[] {
    return this.deps.db
      .all('SELECT json FROM tracker_links WHERE tracker_id = ?', [trackerId])
      .map((r) => JSON.parse(String(r.json)) as TrackerLink)
      .flatMap((l) => {
        const item = getItem(this.deps.db, l.itemId);
        return item === undefined || item.deletedAt !== undefined ? [] : [item];
      });
  }

  directories(): { id: string; parentId: string | null; name: string }[] {
    return this.dirs;
  }

  context(): Record<string, unknown> {
    const today = dateInZone(this.now, this.zone);
    const entries = this.between(
      startOfDay(today, this.zone),
      startOfDay(addDays(today, 1), this.zone),
    );
    return {
      now: isoLocal(this.now, this.zone),
      weekday: new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' }).format(
        new Date(`${today}T00:00:00Z`),
      ),
      zone: this.zone,
      workingHours: workingHours(this.deps),
      itemsToday: entries.filter((e) => this.level(e.item) !== null).length,
    };
  }

  access(resource: string): string {
    const level = this.acl;
    const probe = { id: 'probe', directoryId: resource, managedBy: null } as unknown as Item;
    const read = effectiveReadLevel(level, AI, probe);
    if (read === null || read === 'discover') return 'no access';
    if (read === 'availability') return 'busy times only';
    const write = resolveWrite(level, probe);
    return write ? 'full' : 'read only';
  }

  openItems(): Item[] {
    return this.between(
      new Date(Date.parse(this.now) - 30 * DAY).toISOString() as Instant,
      new Date(Date.parse(this.now) + 30 * DAY).toISOString() as Instant,
    )
      .map((e) => e.item)
      .filter((i) => isPending(i.status) && this.level(i) === 'full');
  }

  run(tool: ReadTool, args: Record<string, unknown>): unknown {
    const bad = (message: string) => ({ error: { code: 'VALIDATION_FAILED', hint: message } });
    const missing = { error: { code: 'NOT_FOUND', hint: 'No item with that id.' } };
    const w = (): { start: Instant; end: Instant } | string =>
      this.window(String(args.start), String(args.end));
    switch (tool) {
      case 'get_context':
        return this.context();
      case 'search_items': {
        const hits = search(this.deps.db, String(args.query), {
          zone: this.zone,
          now: this.now,
          limit: 200,
        });
        // Only what can be read in full is searchable, so a search cannot probe hidden text.
        return this.records(
          hits
            .filter((h) => this.level(h.item) === 'full')
            .slice(0, Number(args.limit ?? 20))
            .map((h) => ({ item: h.item })),
        );
      }
      case 'list_occurrences': {
        const window = w();
        if (typeof window === 'string') return bad(window);
        let ids: string[] | null = null;
        if (typeof args.directory === 'string') {
          const wanted = args.directory.toLowerCase();
          const found = this.dirs.find((d) => this.path(d.id).toLowerCase() === wanted);
          if (found === undefined) return bad('No such folder. Check list_directories.');
          ids = [found.id];
        }
        return this.records(
          this.between(window.start, window.end, ids).filter(
            (e) =>
              args.type === undefined ||
              (e.item.semanticType === args.type && this.level(e.item) === 'full'),
          ),
        );
      }
      case 'get_item': {
        const item = getItem(this.deps.db, String(args.id));
        if (item === undefined || item.deletedAt !== undefined) return missing;
        const record = this.record(item);
        if (record === undefined) return missing;
        if (this.level(item) !== 'full') return record;
        const alerts = this.deps.db
          .all('SELECT json FROM alerts WHERE item_id = ?', [item.id])
          .map((r) => (JSON.parse(String(r.json)) as { trigger: unknown }).trigger);
        const links = this.links(item.id).flatMap((i) => this.record(i) ?? []);
        const changed = exceptionsFor(this.deps.db, [item.id]).get(item.id) ?? [];
        return {
          ...record,
          ...(item.description === undefined
            ? {}
            : { description: this.text(item, item.description) }),
          ...(item.recurrence?.kind === 'rule' ? { rrule: item.recurrence.rrule } : {}),
          ...(changed.length > 0 ? { changedOccurrences: changed.length } : {}),
          ...(alerts.length > 0 ? { reminders: alerts } : {}),
          ...(links.length > 0 ? { linked: links } : {}),
        };
      }
      case 'list_directories':
        return {
          folders: this.dirs.slice(0, 200).flatMap((d) => {
            const access = this.access(d.id);
            return access === 'no access'
              ? []
              : [{ path: { untrusted_text: this.path(d.id) }, access }];
          }),
        };
      case 'find_free_slots': {
        const window = w();
        if (typeof window === 'string') return bad(window);
        const busy = busyIntervals(
          this.between(window.start, window.end)
            .map((e) => e.item)
            .filter((i) => this.level(i) !== null),
          { zone: this.zone },
        );
        const slots = findFreeSlots(
          busy,
          // The past is not free time.
          {
            start: Date.parse(window.start) < Date.parse(this.now) ? this.now : window.start,
            end: window.end,
          },
          {
            minDurationMs: Number(args.durationMinutes) * 60_000,
            zone: this.zone,
            ...(args.workingHoursOnly === false ? {} : { workingHours: workingHours(this.deps) }),
          },
        );
        return {
          slots: slots.slice(0, Number(args.count ?? 10)).map((s) => ({
            start: isoLocal(s.start, this.zone),
            end: isoLocal(s.end, this.zone),
          })),
        };
      }
      case 'get_busy': {
        const window = w();
        if (typeof window === 'string') return bad(window);
        return {
          busy: busyIntervals(
            this.between(window.start, window.end)
              .map((e) => e.item)
              .filter((i) => this.level(i) !== null),
            { zone: this.zone },
          )
            .slice(0, 100)
            .map((s) => ({ start: isoLocal(s.start, this.zone), end: isoLocal(s.end, this.zone) })),
        };
      }
      case 'check_conflicts': {
        const from = parseWhen(String(args.start), this.zone);
        const to = parseWhen(String(args.end), this.zone);
        if (from === undefined || to === undefined) return bad('Those are not times.');
        const start = from.kind === 'time' ? from.instant : startOfDay(from.date, this.zone);
        const end = to.kind === 'time' ? to.instant : startOfDay(addDays(to.date, 1), this.zone);
        if (Date.parse(end) <= Date.parse(start)) return bad('The end must be after the start.');
        return this.records(
          this.between(start, end).filter(
            (e) => e.item.availability !== 'free' && e.item.status !== 'cancelled',
          ),
        );
      }
      case 'get_attention_list': {
        const ranked = this.openItems()
          .map((item) => ({ item, urgency: urgency(item, this.now) }))
          .filter((r) => r.urgency.bucket !== 'none')
          .sort((a, b) => b.urgency.score - a.urgency.score)
          .slice(0, Number(args.limit ?? 10));
        return {
          items: ranked.map((r) => ({ ...this.record(r.item), urgency: r.urgency.bucket })),
        };
      }
      case 'aggregate_time': {
        const window = w();
        if (typeof window === 'string') return bad(window);
        let entries = this.between(window.start, window.end).filter(
          (e) => this.level(e.item) === 'full' && e.item.status !== 'cancelled',
        );
        if (typeof args.query === 'string' && args.query.trim() !== '') {
          const ids = new Set(
            search(this.deps.db, args.query, {
              zone: this.zone,
              now: this.now,
              limit: 1000,
            }).map((h) => h.item.id),
          );
          entries = entries.filter((e) => ids.has(e.item.id));
        }
        const groups = new Map<string, { count: number; hours: number }>();
        for (const { item } of entries) {
          const t = item.temporal;
          const hours =
            t.shape === 'interval' ? (Date.parse(t.end) - Date.parse(t.start)) / 3_600_000 : 0;
          const keys =
            args.groupBy === 'type'
              ? [item.semanticType]
              : args.groupBy === 'month'
                ? [
                    (t.shape === 'calendar_period'
                      ? t.startDate
                      : dateInZone(t.shape === 'moment' ? t.at : t.start, this.zone)
                    ).slice(0, 7),
                  ]
                : args.groupBy === 'tag'
                  ? item.tags.length === 0
                    ? ['(no tag)']
                    : item.tags
                  : [this.path(item.directoryId) || '(no folder)'];
          if (args.groupBy === 'tag' || args.groupBy === 'directory') this.text(item, '');
          for (const key of keys) {
            const g = groups.get(key) ?? { count: 0, hours: 0 };
            groups.set(key, { count: g.count + 1, hours: g.hours + hours });
          }
        }
        return {
          groups: [...groups].slice(0, 100).map(([key, g]) => ({
            group: { untrusted_text: key },
            count: g.count,
            hours: Math.round(g.hours * 10) / 10,
          })),
        };
      }
      case 'get_tracker': {
        const tracker = getItem(this.deps.db, String(args.id));
        if (tracker?.semanticType !== 'tracker' || this.level(tracker) !== 'full') return missing;
        const linked = this.links(tracker.id);
        const p = trackerProgress(tracker, linked, this.now);
        return {
          tracker: this.record(tracker),
          total: p.total,
          completed: p.completed,
          daysSinceChange: p.staleDays,
          items: linked.flatMap((i) => this.record(i) ?? []).slice(0, MAX_RECORDS),
        };
      }
    }
  }
}

const resolveWrite = (ctx: AclContext, probe: Item): boolean =>
  effectiveReadLevel(ctx, AI, probe) === 'read_full' &&
  resolveInDirectory(ctx, AI, probe.directoryId, 'create').allowed;

function workingHours(deps: WriteDeps): { start: string; end: string } {
  const raw = deps.db.get("SELECT json FROM settings WHERE key = 'calendar.workingHours'")?.json;
  const minutes =
    typeof raw === 'string' ? (JSON.parse(raw) as { start: number; end: number }) : undefined;
  const clock = (m: number): string =>
    `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const { start, end } = minutes ?? { start: 540, end: 1020 };
  return end > start && end < 1440
    ? { start: clock(start), end: clock(end) }
    : { start: '09:00', end: '17:00' };
}

/** The next two weeks with their weekdays; models are unreliable at working those out. */
function comingDays(now: Instant, zone: IanaZone): string[] {
  const format = new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short' });
  const iso = new Intl.DateTimeFormat('en-CA', { timeZone: zone });
  return Array.from({ length: 14 }, (_, i) => {
    // Whole days from now; good enough for labelling dates, also across clock changes.
    const at = Date.parse(now) + i * 86_400_000;
    return `${format.format(at)} ${iso.format(at)}`;
  });
}

export class AssistantData {
  constructor(private readonly deps: WriteDeps) {}

  /** Facts for the start of a user message. */
  context(zone: IanaZone): Record<string, unknown> {
    const reader = new Reader(this.deps, zone);
    const restricted = reader
      .directories()
      .flatMap((d) => {
        const access = reader.access(d.id);
        return access === 'full' ? [] : [`${reader.path(d.id)}: ${access}`];
      })
      .slice(0, 20);
    const can = aiCapabilities(this.deps.db);
    const cannot = Object.entries(can)
      .filter(([, allowed]) => !allowed)
      .map(([name]) => name);
    return {
      ...reader.context(),
      days: comingDays(this.deps.now(), zone),
      ...(restricted.length > 0 ? { restrictedFolders: restricted } : {}),
      ...(cannot.length > 0 ? { notAllowedTo: cannot } : {}),
    };
  }

  /** A read tool. Changes go through `preview` and `apply`. */
  tool(name: string, args: string, zone: IanaZone): ToolOutcome {
    const call = parseToolCall(name, args);
    if (call.kind !== 'read') {
      const hint = call.kind === 'invalid' ? call.message : 'Not a reading tool.';
      return { result: { error: { code: 'VALIDATION_FAILED', hint } }, tainted: false };
    }
    const reader = new Reader(this.deps, zone);
    const result = reader.run(call.tool, call.args);
    return { result, tainted: reader.tainted };
  }

  private checked(requests: readonly { tool: string; args: unknown }[]): WriteRequest[] {
    return requests.map((r) => {
      const parsed = parseWrite(r.tool, r.args);
      if (typeof parsed === 'string') throw new Error(parsed);
      return parsed;
    });
  }

  preview(requests: readonly WriteRequest[], zone: IanaZone): Result<Preview> {
    return previewWrites(this.deps, zone, this.checked(requests));
  }

  apply(
    requests: readonly WriteRequest[],
    zone: IanaZone,
    expected?: Readonly<Record<string, number>>,
  ): Result<AppliedWrites> {
    return applyWrites(this.deps, zone, this.checked(requests), expected);
  }

  accessList(): { folders: AccessRow[]; capabilities: AiCapabilities } {
    const dirs = listDirectories(this.deps.db);
    const ordered: AccessRow[] = [];
    const walk = (parentId: string | null, depth: number): void => {
      for (const d of dirs.filter((x) => x.parentId === parentId)) {
        ordered.push({
          directoryId: d.id,
          name: d.name,
          depth,
          level: accessOf(this.deps.db, d.id),
        });
        walk(d.id, depth + 1);
      }
    };
    walk(null, 0);
    return { folders: ordered, capabilities: aiCapabilities(this.deps.db) };
  }

  setAccess(directoryId: string, level: AccessLevel): void {
    if (!ACCESS_LEVELS.includes(level)) throw new Error('Unknown access level');
    setAccess(this.deps, directoryId, level);
  }

  setCapabilities(value: AiCapabilities): void {
    setAiCapabilities(this.deps.db, value);
  }

  // ---- insights: the user's own view, so nothing is hidden from it --------------------------

  private dismissed(): Record<string, string> {
    const raw = this.deps.db.get("SELECT value FROM meta WHERE key = 'insights_dismissed'")?.value;
    return typeof raw === 'string' ? (JSON.parse(raw) as Record<string, string>) : {};
  }

  insights(zone: IanaZone, settings: InsightSettings = { disabled: [] }): Insight[] {
    const now = this.deps.now();
    const at = (ms: number): Instant => new Date(ms).toISOString() as Instant;
    const entries = queryWindow(
      this.deps.db,
      {
        start: at(Date.parse(now) - 30 * DAY),
        end: at(Date.parse(now) + 16 * DAY),
        viewerZone: zone,
        directoryIds: null,
      },
      now,
    ).entries.map((e) => ({
      item: e.item,
      ...(e.series === undefined ? {} : { recurrenceId: e.series.recurrenceId }),
    }));
    const reader = new Reader(this.deps, zone);
    const trackers = this.deps.db
      .all(
        'SELECT json FROM items WHERE deleted_at IS NULL AND json LIKE \'%"semanticType":"tracker"%\'',
      )
      .map((r) => JSON.parse(String(r.json)) as Item)
      .map((tracker) => ({ tracker, linked: reader.links(tracker.id) }));
    const gone = this.dismissed();
    return findInsights({
      entries,
      trackers,
      now,
      zone,
      workingHours: workingHours(this.deps),
      disabled: settings.disabled.filter((k) => INSIGHT_KINDS.includes(k)),
    }).filter((i) => gone[i.id] !== i.stamp);
  }

  dismiss(id: string, stamp: string): void {
    const all = Object.entries({ ...this.dismissed(), [id]: stamp }).slice(-500);
    this.deps.db.run("INSERT OR REPLACE INTO meta(key, value) VALUES ('insights_dismissed', ?)", [
      JSON.stringify(Object.fromEntries(all)),
    ]);
  }

  /** A short plain account of today and the next three days, without any AI. */
  briefing(zone: IanaZone): string {
    const now = this.deps.now();
    const today = dateInZone(now, zone);
    const entries = queryWindow(
      this.deps.db,
      {
        start: startOfDay(today, zone),
        end: startOfDay(addDays(today, 4), zone),
        viewerZone: zone,
        directoryIds: null,
      },
      now,
    ).entries.filter((e) => isPending(e.item.status));
    const until = Date.parse(startOfDay(addDays(today, 1), zone));
    const first = (i: Item): number =>
      Date.parse(
        i.temporal.shape === 'moment'
          ? i.temporal.at
          : i.temporal.shape === 'interval'
            ? i.temporal.start
            : startOfDay(i.temporal.startDate, zone),
      );
    const sorted = entries.map((e) => e.item).sort((a, b) => first(a) - first(b));
    const todays = sorted.filter((i) => first(i) < until);
    const due = sorted.filter((i) => first(i) >= until && i.semanticType === 'deadline');
    const lines = [
      todays.length === 0
        ? 'Nothing is planned today.'
        : `Today (${String(todays.length)}): ${todays
            .slice(0, 6)
            .map((i) => `${i.title} (${whenText(i.temporal, zone)})`)
            .join('; ')}`,
      ...(due.length === 0
        ? []
        : [
            `Coming deadlines: ${due
              .slice(0, 5)
              .map((i) => `${i.title} (${whenText(i.temporal, zone)})`)
              .join('; ')}`,
          ]),
    ];
    const insights = this.insights(zone);
    if (insights.length > 0) {
      lines.push(
        `Needs a look: ${insights
          .slice(0, 3)
          .map((i) => i.title)
          .join('; ')}`,
      );
    }
    return lines.join('\n');
  }
}
