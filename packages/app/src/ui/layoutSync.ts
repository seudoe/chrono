/**
 * Keeps the arrangement of tabs: restored from this device, saved back when the person changes it,
 * and shared through the account so every device agrees (prompt 15 §8). Sizes, folded sections,
 * the panel’s side and which container is open stay on the device (`ui.state`).
 */
import { useEffect, useMemo, useRef } from 'react';
import { z } from 'zod';
import { LayoutSchema, parseLayout, reconcile, type Layout } from '../layout/model.js';
import { decide, type Stored } from '../layout/sync.js';
import { api } from './api.js';
import { useExtensionUi, useExtensionUiReady } from './extensionUi.js';
import { useSettings } from './queries.js';
import { layoutPatch, useUi } from './store.js';
import { viewDefs } from './views.js';

const KEY = 'ui.layout';
const PULL_EVERY_MS = 60_000;
const PUSH_AFTER_MS = 1_000;

const StoredSchema = z.object({ layout: LayoutSchema, rev: z.number(), dirty: z.boolean() });

function readStored(value: unknown): Stored | undefined {
  const r = StoredSchema.safeParse(value);
  if (!r.success) return undefined;
  const layout = parseLayout(r.data.layout);
  return layout === undefined ? undefined : { ...r.data, layout };
}

/** Changes the app makes by itself (a new extension view, the account copy) are not the person’s. */
let quiet = false;
function adopt(layout: Layout): void {
  quiet = true;
  try {
    useUi.getState().set(layoutPatch(useUi.getState(), layout));
  } finally {
    quiet = false;
  }
}

export function useLayout(): void {
  const settings = useSettings().data;
  const ready = useExtensionUiReady();
  const views = useExtensionUi().views;
  const defs = useMemo(() => viewDefs(views), [views]);
  const defsRef = useRef(defs);
  defsRef.current = defs;
  const stored = useRef<Stored | undefined>(undefined);
  const started = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const pulling = useRef(false);

  const save = (next: Stored): void => {
    stored.current = next;
    void api.settings.set({ key: KEY, value: next });
  };

  /** Sends unsent changes, or takes a newer copy from the account. */
  const sync = async (): Promise<void> => {
    if (pulling.current || !started.current) return;
    pulling.current = true;
    try {
      const r = await api.account.layoutGet({});
      const remote = r.ok && r.value.signedIn ? r.value : undefined;
      const d = decide(stored.current, remote);
      if (
        d.push &&
        useUi.getState().layout.sidebar.length + useUi.getState().layout.panel.length > 0
      ) {
        const mine = stored.current?.layout ?? useUi.getState().layout;
        const sent = await api.account.layoutPut({ layout: mine });
        if (sent.ok) save({ layout: mine, rev: sent.value.rev, dirty: false });
      } else if (d.layout !== undefined && d.layout !== stored.current?.layout) {
        save({ layout: d.layout, rev: d.rev, dirty: d.dirty });
        adopt(reconcile(d.layout, defsRef.current));
      } else if (stored.current !== undefined && d.rev !== stored.current.rev) {
        save({ ...stored.current, rev: d.rev });
      }
    } finally {
      pulling.current = false;
    }
  };

  // Restore from this device once, as soon as the extension views are known.
  useEffect(() => {
    if (started.current || settings === undefined || !ready) return;
    started.current = true;
    stored.current = readStored(settings[KEY]);
    adopt(reconcile(stored.current?.layout, defs));
    void sync();
  }, [settings, ready]);

  // A view that came or went (an extension turned on or off): fit the layout to what exists.
  useEffect(() => {
    if (!started.current || !ready) return;
    const now = useUi.getState().layout;
    const next = reconcile(now, defs);
    if (JSON.stringify(next) !== JSON.stringify(now)) adopt(next);
  }, [defs, ready]);

  // Save the person’s changes, then send them.
  useEffect(
    () =>
      useUi.subscribe((state, prev) => {
        if (quiet || !started.current || state.layout === prev.layout) return;
        save({ layout: state.layout, rev: stored.current?.rev ?? 0, dirty: true });
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => void sync(), PUSH_AFTER_MS);
      }),
    [],
  );

  // Look at the account again now and then, and when the window comes back.
  useEffect(() => {
    const again = (): void => void sync();
    const id = window.setInterval(again, PULL_EVERY_MS);
    window.addEventListener('focus', again);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', again);
    };
  }, []);
}
