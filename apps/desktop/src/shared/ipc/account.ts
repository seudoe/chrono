/** What the account screen shows. Shared by main (which produces it) and the renderer. */
export interface AccountState {
  readonly phase: 'signedOut' | 'signingIn' | 'choose' | 'signedIn';
  readonly server: string;
  readonly email: string | null;
  readonly lastSyncAt: number | null;
  readonly syncing: boolean;
  readonly error: string | null;
  readonly pending: number;
  readonly conflicts: number;
  readonly problems: number;
}

export interface SyncProblems {
  readonly conflicts: readonly {
    id: string;
    type: string;
    title: string;
    field: string;
    kept: unknown;
    lost: unknown;
    at: string;
  }[];
  readonly problems: readonly { id: string; kind: string; message: string; at: string }[];
}

export interface AccountDevices {
  readonly current: string;
  readonly devices: readonly {
    id: string;
    name: string;
    platform: string;
    lastSeenAt: number;
  }[];
}

export interface OtherExtension {
  readonly id: string;
  readonly name: string;
  readonly version: string;
}
