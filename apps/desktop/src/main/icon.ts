import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { nativeImage, nativeTheme, type NativeImage } from 'electron';

/** Beside the bundle in an installed app (see scripts/package.mjs), in build/ when developing. */
const places = (file: string): string[] => [
  join(__dirname, file),
  join(__dirname, '..', '..', 'build', file),
];

/** The app icon at the given size: windows, taskbar and tray. The dark badge is for light themes. */
export function appIcon(size: number): NativeImage {
  const file = nativeTheme.shouldUseDarkColors ? 'icon.png' : 'icon-light.png';
  const path = places(file).find((p) => existsSync(p));
  if (path === undefined) return nativeImage.createEmpty();
  return nativeImage.createFromPath(path).resize({ width: size, height: size, quality: 'best' });
}
