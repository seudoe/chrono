/**
 * One hidden, sandboxed BrowserWindow per active extension (prompt 05 §5.2). It loads our
 * bootstrap, which starts the extension's logic Worker. The MessagePort that main keeps is the
 * identity of the caller (G3).
 */
import {
  BrowserWindow,
  MessageChannelMain,
  session,
  type MessagePortMain,
  type Session,
} from 'electron';
import { EXT_SCHEME, HOST_PREFIX } from '@kalends/host/config';
import { respond, resolveRequest, type PackageResolver } from './serve.js';

export interface HostWindowOptions {
  readonly id: string;
  /** Package-relative path of the worker bundle (manifest `main`). */
  readonly main: string;
  readonly lookup: PackageResolver;
  readonly hostDir: string;
  readonly preload: string;
  readonly devTools: boolean;
  readonly pingEveryMs?: number;
}

export interface HostWindow {
  readonly id: string;
  /** OS process id of the renderer, for memory polling and kills. */
  pid(): number;
  post(message: unknown): void;
  onMessage(cb: (message: unknown) => void): void;
  onClosed(cb: (reason: 'closed' | 'crashed' | 'unresponsive') => void): void;
  /** Kills the process now. */
  destroy(): void;
}

/** The partition name: not `persist:`, so nothing survives an activation. */
export const partitionFor = (id: string): string => `ext:${id}`;

/** Everything a host session refuses, in one place (prompt 05 §5.2). */
export function lockSession(
  ses: Session,
  id: string,
  lookup: PackageResolver,
  hostDir: string,
): void {
  ses.setPermissionRequestHandler((_wc, _permission, callback) => {
    callback(false);
  });
  ses.setPermissionCheckHandler(() => false);
  ses.setDevicePermissionHandler(() => false);
  ses.setDisplayMediaRequestHandler((_request, callback) => {
    callback({});
  });
  ses.setSpellCheckerEnabled(false);
  const own = `${EXT_SCHEME}://${id}/`;
  ses.webRequest.onBeforeRequest((details, callback) => {
    if (process.env.KALENDS_EXT_DEBUG === '1') {
      process.stderr.write(`[ext-wr] ${details.url} ${String(!details.url.startsWith(own))}\n`);
    }
    callback({ cancel: !details.url.startsWith(own) });
  });
  ses.on('will-download', (event) => {
    event.preventDefault();
  });
  // A partition is reused when the same extension activates again.
  if (ses.protocol.isProtocolHandled(EXT_SCHEME)) ses.protocol.unhandle(EXT_SCHEME);
  ses.protocol.handle(EXT_SCHEME, (request) => {
    const r = resolveRequest(request.url, lookup, hostDir, id);
    if (process.env.KALENDS_EXT_DEBUG === '1') {
      process.stderr.write(`[ext-req] ${request.url} -> ${r.kind}\n`);
    }
    return respond(r);
  });
}

/** Drops every kind of web storage the partition holds (prompt 05 S1: no persistence). */
async function wipe(ses: Session): Promise<void> {
  await Promise.all([ses.clearStorageData(), ses.clearCache(), ses.clearCodeCaches({})]).catch(
    () => undefined,
  );
}

export function createHostWindow(opts: HostWindowOptions): HostWindow {
  const ses = session.fromPartition(partitionFor(opts.id));
  lockSession(ses, opts.id, opts.lookup, opts.hostDir);
  const win = new BrowserWindow({
    show: false,
    width: 320,
    height: 240,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      session: ses,
      preload: opts.preload,
      backgroundThrottling: false,
      webgl: false,
      spellcheck: false,
      enableWebSQL: false,
      webviewTag: false,
      autoplayPolicy: 'document-user-activation-required',
      devTools: opts.devTools,
    },
  });
  const wc = win.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (event) => {
    event.preventDefault();
  });
  wc.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
  wc.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
  if (process.env.KALENDS_EXT_DEBUG === '1') {
    const log = (text: string): void => {
      process.stderr.write(`${text}
`);
    };
    wc.on('console-message', (e) => {
      log(`[ext-console] ${e.message}`);
    });
    wc.on('did-fail-load', (_e, code, desc, url) => {
      log(`[ext-fail] ${String(code)} ${desc} ${url}`);
    });
    wc.on('did-finish-load', () => {
      void wc.executeJavaScript('document.documentElement.outerHTML').then((h: string) => {
        log(`[ext-html] ${h}`);
      });
    });
    wc.on('preload-error', (_e, p, err) => {
      log(`[ext-preload] ${p} ${err.message}`);
    });
  }

  const { port1, port2 } = new MessageChannelMain();
  const handlers: ((m: unknown) => void)[] = [];
  const closers: ((r: 'closed' | 'crashed' | 'unresponsive') => void)[] = [];
  let finished = false;
  const finish = (reason: 'closed' | 'crashed' | 'unresponsive'): void => {
    if (finished) return;
    finished = true;
    port1.close();
    void wipe(ses);
    for (const c of closers) c(reason);
  };
  const port: MessagePortMain = port1;
  port.on('message', (e) => {
    for (const h of handlers) h(e.data);
  });
  port.start();
  wc.once('did-finish-load', () => {
    wc.postMessage(
      'kalends-ext:port',
      { id: opts.id, main: opts.main, pingEveryMs: opts.pingEveryMs ?? 5000 },
      [port2],
    );
  });
  wc.on('render-process-gone', (_e, d) => {
    finish(d.reason === 'clean-exit' ? 'closed' : 'crashed');
  });
  wc.on('unresponsive', () => {
    finish('unresponsive');
  });
  win.on('closed', () => {
    finish('closed');
  });
  // An in-memory partition lives as long as the app: nothing may carry over between activations.
  void wipe(ses)
    .then(() => win.loadURL(`${EXT_SCHEME}://${opts.id}${HOST_PREFIX}host.html`))
    // Stopped while loading; the supervisor already knows from the window closing.
    .catch(() => undefined);

  return {
    id: opts.id,
    pid: () => wc.getOSProcessId(),
    post: (m) => {
      if (!finished) port.postMessage(m);
    },
    onMessage: (cb) => {
      handlers.push(cb);
    },
    onClosed: (cb) => {
      closers.push(cb);
    },
    destroy: () => {
      if (!win.isDestroyed()) {
        win.destroy();
      }
      finish('closed');
    },
  };
}
