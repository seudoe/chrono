import { redact } from './redact.js';

/** Log levels in increasing severity. */
export const LOG_LEVELS = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** Fields every structured log line carries (prompt 01 §5.8). */
export interface LogContext {
  /** Owning component, e.g. `desktop.main.data-service`. */
  readonly component: string;
  /** Operation name, e.g. `item.create`. */
  readonly op?: string;
  /** Correlates one user action across processes and the backend. */
  readonly correlationId?: string;
}

/**
 * The logger interface shared by every runtime. Node and Electron main use a pino adapter
 * (prompts 04/08); renderers and workers use {@link createConsoleLogger}.
 */
export interface Logger {
  trace(msg: string, fields?: Record<string, unknown>): void;
  debug(msg: string, fields?: Record<string, unknown>): void;
  info(msg: string, fields?: Record<string, unknown>): void;
  warn(msg: string, fields?: Record<string, unknown>): void;
  error(msg: string, fields?: Record<string, unknown>): void;
  fatal(msg: string, fields?: Record<string, unknown>): void;
  /** Returns a logger whose lines also carry `bindings`. */
  child(bindings: Partial<LogContext>): Logger;
}

/** A formatted log record, handed to a {@link LogSink}. */
export interface LogRecord {
  readonly level: LogLevel;
  readonly msg: string;
  readonly context: LogContext;
  readonly fields: unknown;
}

export type LogSink = (record: LogRecord) => void;

export interface ConsoleLoggerOptions {
  readonly context: LogContext;
  /** Lowest level that is emitted. Default `info`. */
  readonly level?: LogLevel;
  /** Where records go. Default: the matching `console` method. */
  readonly sink?: LogSink;
}

function levelIndex(level: LogLevel): number {
  return LOG_LEVELS.indexOf(level);
}

/** The subset of `console` every runtime provides; typed locally because pure libs load no DOM/Node types. */
interface MinimalConsole {
  debug(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

const consoleSink: LogSink = (record) => {
  const out = (globalThis as unknown as { console: MinimalConsole }).console;
  const line = { level: record.level, msg: record.msg, ...record.context, fields: record.fields };
  switch (record.level) {
    case 'trace':
    case 'debug':
      out.debug(line);
      return;
    case 'info':
      out.info(line);
      return;
    case 'warn':
      out.warn(line);
      return;
    case 'error':
    case 'fatal':
      out.error(line);
      return;
  }
};

/**
 * Creates a structured logger over `console` (or a custom sink). Fields are always passed through
 * {@link redact}, at every level, so user content and secrets cannot leak through it.
 */
export function createConsoleLogger(options: ConsoleLoggerOptions): Logger {
  const min = levelIndex(options.level ?? 'info');
  const sink = options.sink ?? consoleSink;
  const context = options.context;

  const emit =
    (level: LogLevel) =>
    (msg: string, fields?: Record<string, unknown>): void => {
      if (levelIndex(level) < min) return;
      sink({ level, msg, context, fields: fields === undefined ? undefined : redact(fields) });
    };

  return {
    trace: emit('trace'),
    debug: emit('debug'),
    info: emit('info'),
    warn: emit('warn'),
    error: emit('error'),
    fatal: emit('fatal'),
    child: (bindings) =>
      createConsoleLogger({
        ...options,
        sink,
        context: { ...context, ...bindings },
      }),
  };
}
