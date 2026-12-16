import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { nativeImage, type NativeImage } from 'electron';

/** Beside the bundle in an installed app (see scripts/package.mjs), in build/ when developing. */
const places = [join(__dirname, 'icon.png'), join(__dirname, '..', '..', 'build', 'icon.png')];

/** The app icon at the given size: windows, taskbar and tray. */
export function appIcon(size: number): NativeImage {
  const path = places.find((p) => existsSync(p));
  if (path === undefined) return nativeImage.createEmpty();
  return nativeImage.createFromPath(path).resize({ width: size, height: size, quality: 'best' });
}
