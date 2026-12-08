import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useRef,
  useState,
} from 'react';
import { PopoverSurface } from '../overlays/Popover.js';
import { type MenuEntry, MenuList } from './Menu.js';
import styles from './menu.module.css';

interface OpenState {
  readonly x: number;
  readonly y: number;
  /** Element to focus again when the menu closes. */
  readonly returnTo: HTMLElement | null;
}

const asHTMLElement = (el: Element | null): HTMLElement | null =>
  el instanceof HTMLElement ? el : null;

export interface ContextMenuTargetProps {
  readonly onContextMenu: (e: MouseEvent) => void;
  readonly onKeyDown: (e: KeyboardEvent) => void;
}

export interface UseContextMenu {
  /** Spread on the element that owns the context menu. */
  readonly targetProps: ContextMenuTargetProps;
  /** Render once, anywhere: the menu (when open). */
  readonly menu: ReactNode;
  readonly isOpen: boolean;
  /** Open anchored below an element (keyboard-opened menus of composite widgets). */
  readonly openFor: (element: HTMLElement) => void;
}

/**
 * Context menu opened by right-click, Shift+F10 or the context-menu key (prompt 03 §4). With the
 * keyboard it opens at the focused element; focus returns there on close.
 */
export function useContextMenu(
  entries: readonly MenuEntry[],
  label: string,
  onAction: (id: string) => void,
): UseContextMenu {
  const [open, setOpen] = useState<OpenState | null>(null);
  const anchor = useRef<HTMLSpanElement>(null);

  const openAt = useCallback((x: number, y: number, returnTo: HTMLElement | null) => {
    setOpen({ x, y, returnTo });
  }, []);

  const close = useCallback(() => {
    setOpen((prev) => {
      prev?.returnTo?.focus();
      return null;
    });
  }, []);

  const targetProps: ContextMenuTargetProps = {
    onContextMenu: (e) => {
      e.preventDefault();
      // Keyboard-generated contextmenu events (menu key) report 0,0: anchor to the element.
      if (e.clientX === 0 && e.clientY === 0) {
        const r = e.currentTarget.getBoundingClientRect();
        openAt(r.left, r.bottom, asHTMLElement(e.currentTarget));
      } else {
        openAt(e.clientX, e.clientY, asHTMLElement(e.currentTarget));
      }
    },
    onKeyDown: (e) => {
      if ((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu') {
        e.preventDefault();
        const r = e.currentTarget.getBoundingClientRect();
        openAt(r.left, r.bottom, asHTMLElement(document.activeElement));
      }
    },
  };

  const menu = open && (
    <>
      {/* Physical left/top on purpose: pointer coordinates are physical, also in RTL. */}
      <span ref={anchor} className={styles.anchor} style={{ left: open.x, top: open.y }} />
      <PopoverSurface
        triggerRef={anchor}
        isOpen
        onOpenChange={(isOpen) => {
          if (!isOpen) close();
        }}
        placement="bottom start"
      >
        <MenuList
          entries={entries}
          label={label}
          onAction={(id) => {
            onAction(id);
            close();
          }}
          onClose={close}
          focusOnOpen="first"
        />
      </PopoverSurface>
    </>
  );

  const openFor = useCallback(
    (element: HTMLElement) => {
      const r = element.getBoundingClientRect();
      openAt(r.left, r.bottom, element);
    },
    [openAt],
  );

  return { targetProps, menu, isOpen: open !== null, openFor };
}
