/**
 * Calls this server's own public address at intervals, so a host that puts idle services to sleep
 * keeps it running. It cannot wake a server that has already stopped: that needs a caller outside.
 */
import { log } from './log.js';

type Get = (url: string, init: { signal: AbortSignal }) => Promise<{ readonly status: number }>;

const TIMEOUT_MS = 30_000;

/** Returns what stops it. Zero minutes, or a server only this computer can reach, does nothing. */
export function keepAlive(
  config: { publicUrl: string; localOnly: boolean; KALENDS_KEEP_ALIVE_MINUTES: number },
  get: Get = fetch,
): () => void {
  const minutes = config.KALENDS_KEEP_ALIVE_MINUTES;
  if (config.localOnly || minutes === 0) return () => undefined;
  const url = new URL('/v1/health', config.publicUrl).href;
  const ping = async (): Promise<void> => {
    try {
      const { status } = await get(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (status !== 200) log(`Keep-alive: ${url} answered ${String(status)}.`);
    } catch (error) {
      log('Keep-alive: could not reach', url, error);
    }
  };
  const timer = setInterval(() => void ping(), minutes * 60_000);
  timer.unref();
  log(`Keep-alive: calling ${url} every ${String(minutes)} minutes.`);
  return () => {
    clearInterval(timer);
  };
}
