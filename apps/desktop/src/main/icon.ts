import { nativeImage, type NativeImage } from 'electron';

/**
 * The app icon, drawn at runtime (a rounded blue tile with a calendar page), so the prototype
 * needs no binary assets. Replaced by real artwork in packaging.
 */
export function appIcon(size: number): NativeImage {
  const buf = Buffer.alloc(size * size * 4);
  const r = size * 0.2;
  const inRounded = (x: number, y: number): boolean => {
    const cx = Math.min(Math.max(x, r), size - 1 - r);
    const cy = Math.min(Math.max(y, r), size - 1 - r);
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const o = (y * size + x) * 4;
      if (!inRounded(x, y)) continue;
      const u = x / size;
      const v = y / size;
      let [red, green, blue] = [37, 99, 235];
      const page = u > 0.22 && u < 0.78 && v > 0.3 && v < 0.78;
      const header = page && v < 0.42;
      const dots =
        page &&
        v > 0.5 &&
        (Math.floor((u - 0.22) / 0.14) + Math.floor((v - 0.5) / 0.1)) % 2 === 0 &&
        (v - 0.5) % 0.1 < 0.06 &&
        (u - 0.22) % 0.14 < 0.09;
      if (page) [red, green, blue] = header ? [219, 234, 254] : [255, 255, 255];
      if (dots) [red, green, blue] = [37, 99, 235];
      buf[o] = blue; // BGRA
      buf[o + 1] = green;
      buf[o + 2] = red;
      buf[o + 3] = 255;
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}
