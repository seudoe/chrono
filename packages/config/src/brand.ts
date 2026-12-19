/**
 * Product branding tokens. The product name is a placeholder (decision log §E), so every
 * brand-dependent string in the codebase must come from here and nowhere else.
 *
 * `brand.json` holds the same values for non-TypeScript consumers (build scripts, installers).
 * A unit test keeps the two in sync.
 */
export const BRAND = {
  /** Human-facing product name, e.g. window titles. `{{PRODUCT}}` */
  product: 'Synqroy',
  /** npm scope without the `@`. `{{SCOPE}}` */
  scope: 'synqroy',
  /** Command-line binary name. `{{CLI}}` */
  cli: 'synqroy',
  /** Extension package file extension, including the dot. `{{PKG_EXT}}` */
  packageExtension: '.chx',
  /** Custom URL protocol for extension resources. `{{PROTOCOL}}` */
  protocol: 'synqroy-ext',
  /** Reverse-DNS application id (Electron appId, macOS bundle id). `{{APP_ID}}` */
  appId: 'dev.synqroy.app',
} as const;

export type Brand = typeof BRAND;

/**
 * Returns the full npm package name for a workspace package folder.
 *
 * @example packageName('sdk') // '@synqroy/sdk'
 */
export function packageName(folder: string): string {
  return `@${BRAND.scope}/${folder}`;
}
