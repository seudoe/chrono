import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { Button } from 'react-aria-components';
import { useI18n } from '../i18n/I18nProvider.js';
import { Icon, type IconName } from '../icons/Icon.js';
import { MenuButton } from '../menus/Menu.js';
import { Tooltip } from '../overlays/Tooltip.js';
import { fitByPriority } from './fit.js';
import styles from './shell.module.css';

export interface StatusItem {
  readonly id: string;
  readonly text: string;
  readonly icon?: IconName | undefined;
  /** Longer explanation, shown as a tooltip and used as the overflow menu label. */
  readonly tooltip?: string | undefined;
  /** Makes the item a button (e.g. open the sync panel). */
  readonly onPress?: (() => void) | undefined;
  readonly align: 'start' | 'end';
  /** Higher stays visible longer when the bar is narrow. Default 0. */
  readonly priority?: number | undefined;
}

export interface StatusBarProps {
  readonly items: readonly StatusItem[];
  /**
   * Sync and background messages, announced politely and shown at the start. A live region
   * that exists from the first render, so changes are read out.
   */
  readonly liveMessage?: string | undefined;
}

const MORE_BUTTON_WIDTH = 32;

function ItemContent({ item }: { readonly item: StatusItem }): ReactNode {
  return (
    <>
      {item.icon && <Icon name={item.icon} size="sm" />}
      {item.text}
    </>
  );
}

function renderItem(item: StatusItem): ReactNode {
  if (item.onPress) {
    const button = (
      <Button
        key={item.id}
        className={styles.statusItem}
        onPress={item.onPress}
        {...(item.tooltip !== undefined && { 'aria-label': `${item.text}, ${item.tooltip}` })}
      >
        <ItemContent item={item} />
      </Button>
    );
    return item.tooltip === undefined ? (
      button
    ) : (
      <Tooltip key={item.id} content={item.tooltip} placement="top">
        {button}
      </Tooltip>
    );
  }
  return (
    <span key={item.id} className={styles.statusItem} title={item.tooltip}>
      <ItemContent item={item} />
    </span>
  );
}

/**
 * Bottom status bar: start and end groups, priority-based overflow into a "More" menu, and a
 * polite live region for sync messages.
 */
export function StatusBar({ items, liveMessage = '' }: StatusBarProps): ReactNode {
  const { t } = useI18n();
  const bar = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState<ReadonlySet<string> | null>(null);

  useLayoutEffect(() => {
    const el = bar.current;
    const ruler = measure.current;
    if (!el || !ruler) return;
    const fit = (): void => {
      const widths = items.map((item, i) => ({
        id: item.id,
        priority: item.priority ?? 0,
        width: (ruler.children[i] as HTMLElement | undefined)?.offsetWidth ?? 0,
      }));
      const live = el.querySelector<HTMLElement>('[role="status"]')?.offsetWidth ?? 0;
      const next = fitByPriority(widths, el.clientWidth - live - 24, MORE_BUTTON_WIDTH);
      setVisible((prev) =>
        prev?.size === next.size && [...next].every((id) => prev.has(id)) ? prev : next,
      );
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [items, liveMessage]);

  const shown = (item: StatusItem): boolean => visible === null || visible.has(item.id);
  const hidden = items.filter((i) => !shown(i));

  return (
    <div ref={bar} className={styles.statusBar}>
      <div className={styles.statusGroup}>
        <span role="status" className={styles.statusItem}>
          {liveMessage}
        </span>
        {items.filter((i) => i.align === 'start' && shown(i)).map(renderItem)}
      </div>
      <div className={styles.statusGroup}>
        {items.filter((i) => i.align === 'end' && shown(i)).map(renderItem)}
        {hidden.length > 0 && (
          <MenuButton
            label={t('statusBar.more')}
            icon="more"
            entries={hidden.map((i) => ({
              id: i.id,
              label: i.tooltip === undefined ? i.text : `${i.text}: ${i.tooltip}`,
              ...(i.icon && { icon: i.icon }),
              isDisabled: !i.onPress,
            }))}
            onAction={(id) => {
              items.find((i) => i.id === id)?.onPress?.();
            }}
          />
        )}
      </div>
      <div ref={measure} className={styles.measure} aria-hidden>
        {items.map((item) => (
          <span key={item.id} className={styles.statusItem}>
            <ItemContent item={item} />
          </span>
        ))}
      </div>
    </div>
  );
}
