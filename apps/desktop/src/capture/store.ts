/** Capture settings and the last month's history: counts and outcomes, never content. */
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import type { CaptureSettings, HistoryEntry } from '../shared/capture.js';

export const DEFAULT_CAPTURE_SETTINGS: CaptureSettings = {
  shortcut: 'CommandOrControl+Alt+S',
  defaultDirectoryId: null,
  cardCorner: 'bottom-right',
};

const KEEP_DAYS = 30;

const Saved = z.object({
  settings: z
    .object({
      shortcut: z.string(),
      defaultDirectoryId: z.string().nullable(),
      cardCorner: z.enum(['bottom-right', 'top-right']),
    })
    .catch(DEFAULT_CAPTURE_SETTINGS),
  history: z
    .array(
      z.object({
        id: z.string(),
        at: z.string(),
        source: z.enum(['screen', 'clipboard', 'file', 'text']),
        found: z.number(),
        added: z.number(),
        outcome: z.string(),
      }),
    )
    .catch(() => []),
});
type Saved = z.infer<typeof Saved>;

export class CaptureStore {
  private saved: Saved;

  constructor(
    private readonly file: string,
    private readonly now: () => number,
  ) {
    let raw: unknown = {};
    try {
      raw = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      /* first run */
    }
    const parsed = Saved.safeParse(raw);
    this.saved = parsed.success ? parsed.data : { settings: DEFAULT_CAPTURE_SETTINGS, history: [] };
  }

  get settings(): CaptureSettings {
    return this.saved.settings;
  }

  /** Newest first. */
  get history(): HistoryEntry[] {
    return this.saved.history
      .filter((h) => this.now() - Date.parse(h.at) < KEEP_DAYS * 86_400_000)
      .map(({ at, source, found, added, outcome }) => ({ at, source, found, added, outcome }))
      .reverse();
  }

  update(patch: Partial<CaptureSettings>): void {
    this.saved.settings = { ...this.saved.settings, ...patch };
    this.write();
  }

  /** Adds or changes the line for one capture. */
  record(id: string, entry: HistoryEntry): void {
    const at = this.saved.history.findIndex((h) => h.id === id);
    if (at < 0) this.saved.history.push({ id, ...entry });
    else this.saved.history[at] = { id, ...entry };
    this.saved.history = this.saved.history.slice(-200);
    this.write();
  }

  clearHistory(): void {
    this.saved.history = [];
    this.write();
  }

  private write(): void {
    const temp = `${this.file}.tmp`;
    writeFileSync(temp, JSON.stringify(this.saved));
    renameSync(temp, this.file);
  }
}
