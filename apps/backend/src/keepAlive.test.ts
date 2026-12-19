import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepAlive } from './keepAlive.js';

const config = {
  publicUrl: 'https://synqroy.example',
  localOnly: false,
  SYNQROY_KEEP_ALIVE_MINUTES: 10,
};
const TEN_MINUTES = 600_000;

describe('keep-alive', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('calls its own health address every ten minutes until stopped', async () => {
    const get = vi.fn(() => Promise.resolve({ status: 200 }));
    const stop = keepAlive(config, get);
    await vi.advanceTimersByTimeAsync(TEN_MINUTES - 1);
    expect(get).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(TEN_MINUTES + 1);
    expect(get).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenCalledWith('https://synqroy.example/v1/health', expect.anything());
    stop();
    await vi.advanceTimersByTimeAsync(TEN_MINUTES);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('carries on after a call that fails', async () => {
    const get = vi.fn(() => Promise.reject(new Error('down')));
    const stop = keepAlive(config, get);
    await vi.advanceTimersByTimeAsync(TEN_MINUTES * 2);
    expect(get).toHaveBeenCalledTimes(2);
    stop();
  });

  it('does nothing on a local server or when turned off', async () => {
    const get = vi.fn(() => Promise.resolve({ status: 200 }));
    keepAlive({ ...config, localOnly: true }, get);
    keepAlive({ ...config, SYNQROY_KEEP_ALIVE_MINUTES: 0 }, get);
    await vi.advanceTimersByTimeAsync(TEN_MINUTES);
    expect(get).not.toHaveBeenCalled();
  });
});
