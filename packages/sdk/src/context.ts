import type { SynqroyApi } from './api.js';
import type { Disposable } from './emitter.js';

/** What `activate(ctx)` receives. */
export interface ExtensionContext {
  readonly extension: {
    readonly id: string;
    readonly version: string;
    readonly mode: 'production' | 'development';
    readonly apiVersion: string;
  };
  readonly api: SynqroyApi;
  /** Everything here is disposed, last first, when the extension is deactivated. */
  readonly subscriptions: Disposable[];
  /** Your extension's own folder, or `null` if the manifest declares none. */
  readonly mount: { readonly directoryId: string } | null;
  /** Why you were started, for example `onJob` or `onCommand:acme.sync.now`. */
  readonly activationReason: string;
}

/** The shape of your entry module. */
export interface ExtensionModule {
  activate(ctx: ExtensionContext): unknown;
  deactivate?(): unknown;
}
