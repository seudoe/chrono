import type { ReactNode } from 'react';
import { useI18n } from '../i18n/I18nProvider.js';
import type { MessageKey } from '../i18n/translator.js';
import styles from './feedback.module.css';

export type Platform = 'mac' | 'other';

/** The current platform, from the user agent (Electron reports the real OS). */
export function detectPlatform(
  nav: { readonly userAgent: string } | undefined = typeof navigator === 'undefined'
    ? undefined
    : navigator,
): Platform {
  return nav !== undefined && /Mac|iPhone|iPad/.test(nav.userAgent) ? 'mac' : 'other';
}

/** Modifier names in a shortcut string; `Mod` is ⌘ on macOS and Ctrl elsewhere. */
const MODIFIERS = ['Mod', 'Ctrl', 'Alt', 'Shift', 'Meta'] as const;
type Modifier = (typeof MODIFIERS)[number];

const MAC_SYMBOL: Record<Modifier, string> = {
  Mod: '⌘',
  Meta: '⌘',
  Ctrl: '⌃',
  Alt: '⌥',
  Shift: '⇧',
};
const SHORT_NAME: Record<Modifier, MessageKey> = {
  Mod: 'key.ctrlShort',
  Ctrl: 'key.ctrlShort',
  Alt: 'key.altShort',
  Shift: 'key.shiftShort',
  Meta: 'key.metaShort',
};
const KEY_SYMBOL: Readonly<Record<string, string>> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Enter: '↵',
};

function spokenKey(mod: Modifier, platform: Platform): MessageKey {
  if (mod === 'Mod') return platform === 'mac' ? 'key.command' : 'key.control';
  if (mod === 'Meta') return platform === 'mac' ? 'key.command' : 'key.meta';
  if (mod === 'Ctrl') return 'key.control';
  return mod === 'Alt' ? (platform === 'mac' ? 'key.option' : 'key.alt') : 'key.shift';
}

const isModifier = (k: string): k is Modifier => (MODIFIERS as readonly string[]).includes(k);

export interface KeyboardShortcutProps {
  /** `Mod+Shift+P`, `Alt+ArrowUp`, `F2`. Chords separated by a space: `Mod+K Mod+S`. */
  readonly keys: string;
  readonly platform?: Platform | undefined;
}

/**
 * A keyboard shortcut, shown with the platform's conventions (⌘⇧P on macOS, Ctrl+Shift+P
 * elsewhere) and spoken as words ("Command Shift P").
 */
export function KeyboardShortcut({
  keys,
  platform = detectPlatform(),
}: KeyboardShortcutProps): ReactNode {
  const { t } = useI18n();
  const chords = keys.split(' ').map((chord) => chord.split('+'));
  const spoken = chords
    .map((parts) => parts.map((p) => (isModifier(p) ? t(spokenKey(p, platform)) : p)).join(' '))
    .join(', ');
  return (
    <span className={styles.kbd}>
      <span aria-hidden>
        {chords.map((parts, i) => (
          <span key={i} className={styles.kbd}>
            {parts.map((p, j) => (
              <kbd key={j}>
                {isModifier(p)
                  ? platform === 'mac'
                    ? MAC_SYMBOL[p]
                    : t(SHORT_NAME[p])
                  : (KEY_SYMBOL[p] ?? p)}
              </kbd>
            ))}
          </span>
        ))}
      </span>
      <span className="synqroy-visually-hidden">{spoken}</span>
    </span>
  );
}
