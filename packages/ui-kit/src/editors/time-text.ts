/**
 * Forgiving wall-clock time text (UI-guide: "type 4p, 4:30pm or 16:30"). Pure, so the editors and
 * their tests share one parser. Values are `HH:mm` strings (24-hour, zero-padded).
 */

const PATTERN = /^(\d{1,2})(?::?(\d{2}))?\s*([ap])?\.?\s*(?:m\.?)?$/u;

/** Parses user text into `HH:mm`, or `null` when it is not a time. */
export function parseTimeText(text: string): string | null {
  const s = text.trim().toLowerCase();
  if (s === '') return null;
  if (s === 'noon') return '12:00';
  if (s === 'midnight') return '00:00';
  const m = PATTERN.exec(s);
  if (!m) return null;
  const [, hText = '', minText, meridiem] = m;
  let hours = Number(hText);
  const minutes = minText === undefined ? 0 : Number(minText);
  if (minutes > 59) return null;
  if (meridiem !== undefined) {
    if (hours < 1 || hours > 12) return null;
    hours = (hours % 12) + (meridiem === 'p' ? 12 : 0);
  } else if (hours > 23) {
    return null;
  }
  return `${pad(hours)}:${pad(minutes)}`;
}

/** Formats `HH:mm` for display in 12- or 24-hour style. */
export function formatTime(value: string, hour12: boolean): string {
  const [h = 0, m = 0] = value.split(':').map(Number);
  if (!hour12) return `${pad(h)}:${pad(m)}`;
  const suffix = h < 12 ? 'AM' : 'PM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12)}:${pad(m)} ${suffix}`;
}

/** Every `stepMinutes` across one day, as `HH:mm`. */
export function timeSuggestions(stepMinutes = 30): string[] {
  const out: string[] = [];
  for (let t = 0; t < 24 * 60; t += stepMinutes) {
    out.push(`${pad(Math.floor(t / 60))}:${pad(t % 60)}`);
  }
  return out;
}

/** Minutes since midnight for `HH:mm`. */
export function timeToMinutes(value: string): number {
  const [h = 0, m = 0] = value.split(':').map(Number);
  return h * 60 + m;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}
