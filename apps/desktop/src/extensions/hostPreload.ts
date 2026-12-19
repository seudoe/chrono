/**
 * Preload of an extension host window. Receives the MessagePort that main keeps the other end of
 * (the port IS the identity, G3) and hands it to our trusted bootstrap in the page.
 */
import { ipcRenderer } from 'electron';

/** The preload runs in a window, but this project's Node tsconfig has no DOM types. */
interface PageWindow {
  postMessage(message: unknown, targetOrigin: string, transfer: unknown[]): void;
}

ipcRenderer.once('synqroy-ext:port', (event, init: unknown) => {
  (globalThis as unknown as PageWindow).postMessage({ type: 'synqroy-ext-port', init }, '*', [
    ...event.ports,
  ]);
});
