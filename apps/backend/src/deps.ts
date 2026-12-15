/** What routes are given. */
import type { Admins } from './admins.js';
import type { Devs } from './devs.js';
import type { People } from './people.js';
import type { auditLog } from './audit.js';
import type { Accounts } from './auth.js';
import type { Config } from './config.js';
import type { DevicesStore } from './data/devices.js';
import type { UserData } from './data/user.js';
import type { rateLimiter } from './http.js';
import type { Market } from './market/market.js';
import type { sharedCache } from './market/shared.js';
import type { Gateway, Transcriber } from './providers.js';
import type { Blobs } from './storage/index.js';

/** Tells a user's other open devices that there is something to pull. */
// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types -- the shape is the contract
export function eventHub() {
  const listeners = new Map<string, Set<{ deviceId: string; notify: () => void }>>();
  return {
    listen(userId: string, deviceId: string, notify: () => void): () => void {
      const set = listeners.get(userId) ?? new Set();
      const entry = { deviceId, notify };
      listeners.set(userId, set.add(entry));
      return () => {
        set.delete(entry);
        if (set.size === 0) listeners.delete(userId);
      };
    },
    nudge(userId: string, from: string): void {
      for (const l of listeners.get(userId) ?? []) if (l.deviceId !== from) l.notify();
    },
  };
}

export interface Deps {
  readonly config: Config;
  /** People: the calendar's users. */
  readonly accounts: Accounts;
  /** Developers: the authors of extensions. */
  readonly devAccounts: Accounts;
  readonly admins: Admins;
  readonly devs: Devs;
  readonly people: People;
  /** One person's calendar data. */
  readonly userData: (userId: string) => UserData;
  readonly audit: ReturnType<typeof auditLog>;
  readonly devices: DevicesStore;
  readonly events: ReturnType<typeof eventHub>;
  readonly gateway: Gateway;
  /** Undefined when no provider here turns speech into text. */
  readonly transcribe: Transcriber | undefined;
  readonly market: Market;
  /** Where packages, people's files and backups are kept. */
  readonly blobs: Blobs;
  readonly shared: ReturnType<typeof sharedCache>;
  readonly limit: ReturnType<typeof rateLimiter>;
  readonly now: () => number;
  readonly allUsersAiRequests: (day: string) => Promise<number>;
}
