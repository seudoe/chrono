/** Cuts, blacks out and re-encodes a picture before it leaves the device (prompt 10 §5). */
import type { Box } from '../shared/capture.js';

export const MAX_EDGE = 2048;
export const MAX_BYTES = 4 * 1024 * 1024;
export const MIN_EDGE = 16;

/** The parts of Electron's `NativeImage` that are used. */
export interface Picture {
  getSize(): { width: number; height: number };
  crop(rect: PixelRect): Picture;
  resize(options: { width: number; height: number; quality: 'best' }): Picture;
  /** Four bytes a pixel: blue, green, red, alpha. */
  toBitmap(): Buffer;
  toPNG(): Buffer;
  toJPEG(quality: number): Buffer;
}

export type FromBitmap = (bitmap: Buffer, size: { width: number; height: number }) => Picture;

export interface PixelRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const clamp = (n: number, low: number, high: number): number => Math.min(high, Math.max(low, n));

/** Fractions of a picture as whole pixels inside it. Edges round outwards, so nothing peeks out. */
export function toPixels(box: Box, size: { width: number; height: number }): PixelRect {
  const left = clamp(Math.floor(box.x * size.width + 1e-6), 0, size.width);
  const top = clamp(Math.floor(box.y * size.height + 1e-6), 0, size.height);
  const right = clamp(Math.ceil((box.x + box.width) * size.width - 1e-6), left, size.width);
  const bottom = clamp(Math.ceil((box.y + box.height) * size.height - 1e-6), top, size.height);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Paints `rect` solid black into the pixels themselves. */
export function blackOut(bitmap: Buffer, width: number, rect: PixelRect): void {
  for (let y = rect.y; y < rect.y + rect.height; y++) {
    const start = (y * width + rect.x) * 4;
    for (let i = start; i < start + rect.width * 4; i += 4) {
      bitmap[i] = 0;
      bitmap[i + 1] = 0;
      bitmap[i + 2] = 0;
      bitmap[i + 3] = 255;
    }
  }
}

/** One flat colour: an empty area, or one the system would not let us see. */
export function looksBlank(bitmap: Buffer): boolean {
  // An odd step visits every column over time.
  const step = Math.max(1, Math.floor(bitmap.length / 4 / 20_000)) | 1;
  const low = [255, 255, 255];
  const high = [0, 0, 0];
  for (let p = 0; p < bitmap.length / 4; p += step) {
    for (let c = 0; c < 3; c++) {
      const v = bitmap[p * 4 + c] ?? 0;
      if (v < (low[c] ?? 0)) low[c] = v;
      if (v > (high[c] ?? 0)) high[c] = v;
    }
  }
  return high.every((v, c) => v - (low[c] ?? 0) < 6);
}

export type Prepared =
  | { readonly ok: true; readonly dataUrl: string }
  | { readonly ok: false; readonly reason: 'small' | 'blank' | 'large' };

/**
 * The chosen area with the redactions burnt in, no larger than the server takes. Re-encoding from
 * raw pixels leaves any metadata behind. `redactions` are fractions of the whole picture.
 */
export function prepareImage(
  source: Picture,
  area: Box,
  redactions: readonly Box[],
  fromBitmap: FromBitmap,
): Prepared {
  const size = source.getSize();
  const cut = toPixels(area, size);
  if (cut.width < MIN_EDGE || cut.height < MIN_EDGE) return { ok: false, reason: 'small' };
  const bitmap = Buffer.from(source.crop(cut).toBitmap());
  if (looksBlank(bitmap)) return { ok: false, reason: 'blank' };
  for (const box of redactions) {
    const r = toPixels(box, size);
    const x = clamp(r.x - cut.x, 0, cut.width);
    const y = clamp(r.y - cut.y, 0, cut.height);
    blackOut(bitmap, cut.width, {
      x,
      y,
      width: clamp(r.x + r.width - cut.x, x, cut.width) - x,
      height: clamp(r.y + r.height - cut.y, y, cut.height) - y,
    });
  }
  let picture = fromBitmap(bitmap, { width: cut.width, height: cut.height });
  const scale = MAX_EDGE / Math.max(cut.width, cut.height);
  if (scale < 1) {
    picture = picture.resize({
      width: Math.max(1, Math.round(cut.width * scale)),
      height: Math.max(1, Math.round(cut.height * scale)),
      quality: 'best',
    });
  }
  const png = picture.toPNG();
  if (png.length <= MAX_BYTES) {
    return { ok: true, dataUrl: `data:image/png;base64,${png.toString('base64')}` };
  }
  const jpeg = picture.toJPEG(85);
  return jpeg.length <= MAX_BYTES
    ? { ok: true, dataUrl: `data:image/jpeg;base64,${jpeg.toString('base64')}` }
    : { ok: false, reason: 'large' };
}
