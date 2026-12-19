/** For build tooling: write `manifest.ts` with checking, then emit it as `manifest.json`. */
import type { Manifest } from '@synqroy/protocol';

export type { Capability, Manifest } from '@synqroy/protocol';

type DeepPartial<T> = T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;

/** The fields every manifest needs; everything else has a default. */
export type ManifestInput = DeepPartial<Manifest> &
  Pick<Manifest, 'manifestVersion' | 'id' | 'displayName' | 'version' | 'description'>;

export function defineManifest<const M extends ManifestInput>(manifest: M): M {
  return manifest;
}
