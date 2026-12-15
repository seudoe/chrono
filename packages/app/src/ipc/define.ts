/**
 * IPC contract primitives (prompt 04 §3). A contract is a nested record `domain → method →
 * { params, result, errors }`. The preload bindings, the main-process router, the data-service
 * dispatcher and the renderer client are all derived from it, so there are no hand-written
 * channel strings.
 */
import type { ErrorCode, Result } from '@kalends/core';
import { z } from 'zod';

export interface MethodDef<P extends z.ZodType = z.ZodType, R extends z.ZodType = z.ZodType> {
  readonly params: P;
  readonly result: R;
  readonly errors: readonly ErrorCode[];
}

export const method = <P extends z.ZodType, R extends z.ZodType>(
  def: MethodDef<P, R>,
): MethodDef<P, R> => def;

/** A schema that only checks "is an object"; the owning service validates with the core schema. */
export const entity = <T>(): z.ZodType<T> =>
  z.custom<T>((v) => typeof v === 'object' && v !== null, { error: 'Expected an object' });

export type Contract = Readonly<Record<string, Readonly<Record<string, MethodDef>>>>;

export interface IpcError {
  readonly code: ErrorCode | 'IPC_INVALID_PARAMS' | 'IPC_FORBIDDEN' | 'INTERNAL';
  readonly message: string;
  readonly details?: unknown;
}

export type IpcResult<T> = Result<T, IpcError>;

export type ClientApi<C extends Contract> = {
  readonly [D in keyof C]: {
    readonly [M in keyof C[D]]: C[D][M] extends MethodDef<infer P, infer R>
      ? (params: z.input<P>) => Promise<IpcResult<z.output<R>>>
      : never;
  };
};

/** `domain.method`, the one channel name the transport uses. */
export const channelName = (domain: string, name: string): string => `${domain}.${name}`;

export function methodsOf(contract: Contract): { domain: string; name: string; channel: string }[] {
  return Object.entries(contract).flatMap(([domain, methods]) =>
    Object.keys(methods).map((name) => ({ domain, name, channel: channelName(domain, name) })),
  );
}

export function findMethod(contract: Contract, channel: string): MethodDef | undefined {
  const [domain, name] = channel.split('.');
  if (domain === undefined || name === undefined) return undefined;
  return Object.hasOwn(contract, domain) ? contract[domain]?.[name] : undefined;
}
