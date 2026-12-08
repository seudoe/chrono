export type PaletteMode = 'commands' | 'goto' | 'tags' | 'views' | 'help';

/** Prefix of each mode; "go to" has none (prompt 03 §4). */
export const PALETTE_PREFIX = {
  commands: '>',
  tags: '#',
  views: '@',
  help: '?',
} as const satisfies Record<Exclude<PaletteMode, 'goto'>, string>;

/**
 * Split the palette input into mode and query. A prefix counts only when its mode is
 * available; otherwise the whole text searches items ("#" is a fine character in a title).
 */
export function parsePaletteInput(
  value: string,
  available: ReadonlySet<PaletteMode>,
): { readonly mode: PaletteMode; readonly query: string } {
  for (const [mode, prefix] of Object.entries(PALETTE_PREFIX) as [
    Exclude<PaletteMode, 'goto'>,
    string,
  ][]) {
    if (value.startsWith(prefix) && available.has(mode)) {
      return { mode, query: value.slice(prefix.length).trimStart() };
    }
  }
  return { mode: 'goto', query: value.trim() };
}
