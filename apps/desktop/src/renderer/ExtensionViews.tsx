/**
 * Extension views (prompt 05 §10): a sandboxed iframe with an opaque origin, inside host chrome
 * that always says who provided it. The app creates the message channel, so the identity attached
 * to a request is the identity of the iframe it made, never anything the message claims (G3).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ExtensionViewFrame, InlineMessage } from '@chrono/ui-kit';
import publicTokens from '@chrono/ui-kit/public-tokens.json';
import type { ExtensionUiDto, ExtensionUiEvent } from '../shared/ipc/index.js';
import { api } from './api.js';
import { t } from './i18n.js';
import { ExtensionMenu, useExtensionUi } from './extensionUi.js';

export type ViewInfo = ExtensionUiDto['views'][number];
export const viewKey = (v: { extensionId: string; id: string }): string =>
  `view:${v.extensionId}:${v.id}`;

const UNLOAD_HIDDEN_MS = 2 * 60_000;

/** The public view tokens (03 §9) for the theme the app is showing now. */
function tokens(): Record<string, string> {
  const forced = document.documentElement.dataset.theme;
  const dark =
    forced === undefined
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : forced === 'dark';
  const out: Record<string, string> = {};
  for (const x of publicTokens.tokens) {
    const value = dark ? x.values?.dark : x.values?.light;
    if (value !== undefined) out[x.name] = value;
  }
  return out;
}

const event = (name: string, payload: unknown) => ({ v: 1, event: name, payload });

/** What each view saved with `setState`, kept while the app runs. */
const saved = new Map<string, unknown>();
const MAX_STATE = 64 * 1024;

const environment = () => ({
  locale: navigator.language,
  zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  platform: navigator.platform,
  reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
});

function Frame({ view }: { readonly view: ViewInfo }): ReactNode {
  const frame = useRef<HTMLIFrameElement>(null);
  const port = useRef<MessagePort | null>(null);
  const loads = useRef(0);
  const [generation, setGeneration] = useState(0);
  const [stopped, setStopped] = useState(false);
  const { extensionId: id, id: viewId } = view;

  useEffect(() => {
    void api.extensions.openView({ id, viewId });
    const theme = new MutationObserver(() => {
      port.current?.postMessage(event('theme.changed', { tokens: tokens() }));
    });
    theme.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    const off = api.onEvent((e) => {
      if (e.type !== 'ext-ui') return;
      const m = e.payload as ExtensionUiEvent;
      if (m.type === 'post' && m.extensionId === id && m.viewId === viewId) {
        port.current?.postMessage(event('view.message', { viewId, message: m.message }));
      }
    });
    return () => {
      off();
      theme.disconnect();
      port.current?.close();
      port.current = null;
      void api.extensions.closeView({ id, viewId });
    };
  }, [id, viewId]);

  const connect = (): void => {
    loads.current += 1;
    const target = frame.current?.contentWindow;
    // A second load means the page navigated away from what we loaded: drop it.
    if (loads.current > 1 || target === null || target === undefined) {
      port.current?.close();
      port.current = null;
      setStopped(true);
      return;
    }
    const channel = new MessageChannel();
    port.current = channel.port1;
    channel.port1.onmessage = (m: MessageEvent<unknown>) => {
      const data = m.data as { type?: unknown; key?: unknown; state?: unknown } | null;
      if (data?.type === 'chrono-view-key') {
        const k = data as unknown as KeyboardEventInit;
        if (k.key === 'F6' || k.key === 'Escape') frame.current?.blur();
        window.dispatchEvent(new KeyboardEvent('keydown', k));
        return;
      }
      if (data?.type === 'chrono-view-state') {
        const { state } = data as { state?: unknown };
        if (JSON.stringify([state]).length <= MAX_STATE) saved.set(`${id}/${viewId}`, state);
        return;
      }
      void api.extensions.viewRequest({ id, viewId, message: m.data }).then((r) => {
        if (r.ok && r.value.reply !== null) port.current?.postMessage(r.value.reply);
      });
    };
    // The frame has an opaque origin, so '*' is the only target it can be addressed by.
    target.postMessage({ type: 'chrono-view-port', tokens: tokens() }, '*', [channel.port2]);
    const state = saved.get(`${id}/${viewId}`) ?? null;
    const init = { viewId, state, tokens: tokens(), environment: environment() };
    channel.port1.postMessage(event('view.init', init));
  };

  return (
    <ExtensionViewFrame
      identity={{
        id,
        displayName: view.extensionName,
        version: view.version,
        source: view.dev ? 'development' : 'file',
      }}
      onAction={(action) => {
        if (action !== 'reload') return;
        loads.current = 0;
        setStopped(false);
        setGeneration((g) => g + 1);
      }}
    >
      <ExtensionMenu location="view/title" extensionId={id} arg={viewId} />
      {stopped ? (
        <InlineMessage tone="warning">{t('ext.viewStopped')}</InlineMessage>
      ) : (
        <iframe
          key={generation}
          ref={frame}
          title={view.title}
          sandbox="allow-scripts"
          allow=""
          referrerPolicy="no-referrer"
          src={`chrono-ext://${id}/${view.entry}`}
          onLoad={connect}
          style={{ display: 'block', inlineSize: '100%', blockSize: '100%', border: 0 }}
        />
      )}
    </ExtensionViewFrame>
  );
}

/**
 * Keeps a view alive while it is shown and for two minutes after, then unloads it. `active` is the
 * `viewKey` of the view to show in this slot, if any.
 */
export function ExtensionViews(props: {
  readonly active: string | null;
  readonly location: ViewInfo['location'];
}): ReactNode {
  const views = useExtensionUi().views.filter((v) => v.location === props.location);
  const [mounted, setMounted] = useState<readonly string[]>([]);
  const active = views.some((v) => viewKey(v) === props.active) ? props.active : null;
  if (active !== null && !mounted.includes(active)) setMounted([...mounted, active]);

  useEffect(() => {
    const timers = mounted
      .filter((k) => k !== active)
      .map((k) =>
        window.setTimeout(() => {
          setMounted((m) => m.filter((x) => x !== k));
        }, UNLOAD_HIDDEN_MS),
      );
    return () => {
      for (const x of timers) window.clearTimeout(x);
    };
  }, [mounted, active]);

  return (
    <>
      {views
        .filter((v) => mounted.includes(viewKey(v)))
        .map((v) => (
          <div
            key={viewKey(v)}
            style={{ display: viewKey(v) === active ? 'block' : 'none', blockSize: '100%' }}
          >
            <Frame view={v} />
          </div>
        ))}
    </>
  );
}
