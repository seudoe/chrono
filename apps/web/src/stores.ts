/**
 * Where the browser keeps the sign-in and the assistant's history: this site's own storage. The
 * server sends a policy that lets only its own scripts run here.
 */
import type { Session, SessionStore, TextStore } from '@synqroy/app/control/stores';

export type KeyValue = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const textStore = (storage: KeyValue, key: string): TextStore => ({
  load: () => Promise.resolve(storage.getItem(key) ?? undefined),
  save: (text) => {
    storage.setItem(key, text);
    return Promise.resolve();
  },
});

export function sessionStore(storage: KeyValue): SessionStore {
  const KEY = 'synqroy.session';
  return {
    available: () => Promise.resolve(true),
    load: () => {
      const text = storage.getItem(KEY);
      return Promise.resolve(text === null ? undefined : (JSON.parse(text) as Session));
    },
    save: (session) => {
      storage.setItem(KEY, JSON.stringify(session));
      return Promise.resolve();
    },
    clear: () => {
      storage.removeItem(KEY);
      return Promise.resolve();
    },
  };
}
