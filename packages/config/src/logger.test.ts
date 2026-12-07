import { afterEach, describe, expect, it, vi } from 'vitest';
import { createConsoleLogger, type LogRecord } from './logger.js';
import { REDACTED } from './redact.js';

describe('createConsoleLogger', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('filters by level and redacts fields', () => {
    const records: LogRecord[] = [];
    const log = createConsoleLogger({
      context: { component: 'test' },
      level: 'info',
      sink: (r) => records.push(r),
    });
    log.debug('hidden');
    log.info('created', { title: 'Dentist', itemId: 'i1' });
    log.warn('no fields');
    expect(records).toEqual([
      {
        level: 'info',
        msg: 'created',
        context: { component: 'test' },
        fields: { title: REDACTED, itemId: 'i1' },
      },
      { level: 'warn', msg: 'no fields', context: { component: 'test' }, fields: undefined },
    ]);
  });

  it('child loggers merge bindings', () => {
    const records: LogRecord[] = [];
    const log = createConsoleLogger({ context: { component: 'c' }, sink: (r) => records.push(r) });
    log.child({ op: 'item.create', correlationId: 'k1' }).error('boom');
    expect(records[0]?.context).toEqual({ component: 'c', op: 'item.create', correlationId: 'k1' });
  });

  it('writes to the matching console method by default', () => {
    const spies = {
      debug: vi.spyOn(console, 'debug').mockImplementation(() => undefined),
      info: vi.spyOn(console, 'info').mockImplementation(() => undefined),
      warn: vi.spyOn(console, 'warn').mockImplementation(() => undefined),
      error: vi.spyOn(console, 'error').mockImplementation(() => undefined),
    };
    const log = createConsoleLogger({ context: { component: 'c' }, level: 'trace' });
    log.trace('t');
    log.debug('d');
    log.info('i');
    log.warn('w');
    log.error('e');
    log.fatal('f');
    expect(spies.debug).toHaveBeenCalledTimes(2);
    expect(spies.info).toHaveBeenCalledTimes(1);
    expect(spies.warn).toHaveBeenCalledTimes(1);
    expect(spies.error).toHaveBeenCalledTimes(2);
  });
});
