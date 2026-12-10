/** Something that can be undone: an event listener, a command or a job handler. */
export interface Disposable {
  dispose(): void;
}

export type Listener<T> = (value: T) => unknown;
export type Event<T> = (listener: Listener<T>) => Disposable;

export interface Emitter<T> {
  readonly event: Event<T>;
  fire(value: T): Promise<void>;
}

/** One listener's failure is reported and never stops the others. */
export function emitter<T>(onError: (error: unknown) => void): Emitter<T> {
  const listeners = new Set<Listener<T>>();
  return {
    event(listener) {
      listeners.add(listener);
      return { dispose: () => void listeners.delete(listener) };
    },
    async fire(value) {
      await Promise.all(
        [...listeners].map(async (l) => {
          try {
            await l(value);
          } catch (e) {
            onError(e);
          }
        }),
      );
    },
  };
}
