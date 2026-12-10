/**
 * Safe package reader (prompt 05 §4.2, G9). A small ZIP parser on top of `node:zlib` so every
 * guard is ours: entry caps, size caps, compression ratio, path rules, symlinks, duplicates,
 * overlapping entries and CRC. Nothing is written until the whole archive has passed.
 */
import { createHash } from 'node:crypto';
import { crc32, inflateRawSync } from 'node:zlib';
import { domainError, err, ok, type Result } from '@chrono/core';
import { HOST_PREFIX } from '@chrono/host/config';

export interface ArchiveLimits {
  readonly maxEntries: number;
  readonly maxTotalBytes: number;
  readonly maxFileBytes: number;
  /** Uncompressed : compressed, per file and overall. */
  readonly maxRatio: number;
  readonly maxArchiveBytes: number;
}

export const DEFAULT_ARCHIVE_LIMITS: ArchiveLimits = {
  maxEntries: 5000,
  maxTotalBytes: 50 * 1024 * 1024,
  maxFileBytes: 10 * 1024 * 1024,
  maxRatio: 100,
  maxArchiveBytes: 50 * 1024 * 1024,
};

export interface ArchiveEntry {
  /** Normalised, `/`-separated, relative. */
  readonly path: string;
  readonly data: Buffer;
}

export interface ReadArchive {
  readonly entries: readonly ArchiveEntry[];
  readonly sha256: string;
  readonly totalBytes: number;
}

const bad = (reason: string, detail?: Record<string, unknown>): Result<never> =>
  err(
    domainError('VALIDATION_FAILED', `The package is not valid: ${reason}.`, { reason, ...detail }),
  );

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;

const S_IFMT = 0o170000;
const S_IFREG = 0o100000;
const S_IFDIR = 0o040000;

/** Windows reserved device names (a path segment that is one of these, with any extension). */
const DEVICE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/** Returns the cleaned path, or a reason string. */
export function checkEntryName(
  raw: string,
): { ok: true; path: string; dir: boolean } | { ok: false; reason: string } {
  if (raw === '' || raw.includes('\0'))
    return { ok: false, reason: 'an entry has an empty or NUL name' };
  if (raw.includes('\\')) return { ok: false, reason: `"${raw}" uses a backslash` };
  if (raw.startsWith('/')) return { ok: false, reason: `"${raw}" is an absolute path` };
  if (/^[a-zA-Z]:/.test(raw)) return { ok: false, reason: `"${raw}" has a drive letter` };
  const dir = raw.endsWith('/');
  const norm = raw.normalize('NFC');
  const parts = norm.split('/').filter((p, i, a) => !(p === '' && i === a.length - 1));
  for (const p of parts) {
    if (p === '' || p === '.' || p === '..')
      return { ok: false, reason: `"${raw}" escapes the package` };
    if (DEVICE.test(p)) return { ok: false, reason: `"${raw}" is a reserved device name` };
    if (/[<>:"|?*]/.test(p) || /[ .]$/.test(p))
      return { ok: false, reason: `"${raw}" has characters Windows rejects` };
    // eslint-disable-next-line no-control-regex -- rejecting control characters is the point
    if (/[\u0000-\u001f]/.test(p)) return { ok: false, reason: `"${raw}" has control characters` };
  }
  const path = parts.join('/');
  if (`/${path}`.startsWith(HOST_PREFIX) || path === '__host') {
    return { ok: false, reason: 'the "__host" name is reserved' };
  }
  return { ok: true, path, dir };
}

interface Central {
  readonly name: string;
  readonly flags: number;
  readonly method: number;
  readonly crc: number;
  readonly compressed: number;
  readonly size: number;
  readonly localOffset: number;
  readonly versionMadeBy: number;
  readonly externalAttrs: number;
}

function findEocd(buf: Buffer): number {
  const min = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) return i;
  }
  return -1;
}

export function readArchive(
  buf: Buffer,
  limits: ArchiveLimits = DEFAULT_ARCHIVE_LIMITS,
): Result<ReadArchive> {
  if (buf.length > limits.maxArchiveBytes) return bad('the file is too large');
  if (buf.length < 22) return bad('not a ZIP file');
  const eocd = findEocd(buf);
  if (eocd < 0) return bad('not a ZIP file');
  const disk = buf.readUInt16LE(eocd + 4);
  const total = buf.readUInt16LE(eocd + 10);
  const cenSize = buf.readUInt32LE(eocd + 12);
  const cenOffset = buf.readUInt32LE(eocd + 16);
  if (disk !== 0 || buf.readUInt16LE(eocd + 8) !== total)
    return bad('multi-disk archives are not supported');
  if (total === 0xffff || cenOffset === 0xffffffff || cenSize === 0xffffffff) {
    return bad('ZIP64 archives are not supported');
  }
  if (total > limits.maxEntries) return bad(`more than ${String(limits.maxEntries)} entries`);
  if (cenOffset + cenSize > eocd) return bad('the central directory is out of range');

  const central: Central[] = [];
  let p = cenOffset;
  for (let i = 0; i < total; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== CEN_SIG)
      return bad('the central directory is damaged');
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    if (p + 46 + nameLen + extraLen + commentLen > eocd)
      return bad('the central directory is damaged');
    central.push({
      versionMadeBy: buf.readUInt16LE(p + 4),
      flags: buf.readUInt16LE(p + 8),
      method: buf.readUInt16LE(p + 10),
      crc: buf.readUInt32LE(p + 16),
      compressed: buf.readUInt32LE(p + 20),
      size: buf.readUInt32LE(p + 24),
      externalAttrs: buf.readUInt32LE(p + 38),
      localOffset: buf.readUInt32LE(p + 42),
      name: buf
        .subarray(p + 46, p + 46 + nameLen)
        .toString((buf.readUInt16LE(p + 8) & 0x800) !== 0 ? 'utf8' : 'latin1'),
    });
    p += 46 + nameLen + extraLen + commentLen;
  }

  const seen = new Set<string>();
  const ranges: [number, number][] = [];
  const entries: ArchiveEntry[] = [];
  let totalBytes = 0;
  let totalCompressed = 0;

  for (const c of central) {
    const name = checkEntryName(c.name);
    if (!name.ok) return bad(name.reason);
    // Unix mode lives in the high 16 bits when the host system is Unix (3).
    const unix = c.versionMadeBy >> 8 === 3;
    const mode = unix ? c.externalAttrs >>> 16 : 0;
    if (unix && mode !== 0) {
      const kind = mode & S_IFMT;
      if (kind !== S_IFREG && kind !== S_IFDIR && kind !== 0) {
        return bad(`"${c.name}" is a link or special file`);
      }
    }
    // DOS reparse-point attribute (0x400) is how Windows tools mark symlinks and junctions.
    if ((c.externalAttrs & 0x400) !== 0) return bad(`"${c.name}" is a link`);
    if (name.dir) continue;
    if ((c.flags & 1) !== 0) return bad('encrypted entries are not supported');
    if (c.method !== 0 && c.method !== 8)
      return bad(`"${c.name}" uses an unsupported compression method`);
    if (c.size === 0xffffffff || c.compressed === 0xffffffff)
      return bad('ZIP64 entries are not supported');
    const key = name.path.toLowerCase();
    if (seen.has(key)) return bad(`"${name.path}" appears twice (case-insensitive)`);
    seen.add(key);
    if (c.size > limits.maxFileBytes)
      return bad(`"${name.path}" is larger than ${String(limits.maxFileBytes)} bytes`);
    if (c.compressed > 0 && c.size / c.compressed > limits.maxRatio) {
      return bad(`"${name.path}" compresses suspiciously well`);
    }
    totalBytes += c.size;
    totalCompressed += c.compressed;
    if (totalBytes > limits.maxTotalBytes) return bad('the package unpacks to too much data');

    const lo = c.localOffset;
    if (lo + 30 > buf.length || buf.readUInt32LE(lo) !== LOC_SIG)
      return bad('a local header is damaged');
    const dataStart = lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28);
    const dataEnd = dataStart + c.compressed;
    if (dataEnd > cenOffset) return bad('an entry overlaps the central directory');
    ranges.push([lo, dataEnd]);

    const raw = buf.subarray(dataStart, dataEnd);
    let data: Buffer;
    if (c.method === 0) {
      if (c.compressed !== c.size) return bad(`"${name.path}" has inconsistent sizes`);
      data = Buffer.from(raw);
    } else {
      try {
        data = inflateRawSync(raw, { maxOutputLength: c.size + 1 });
      } catch {
        return bad(`"${name.path}" cannot be unpacked`);
      }
    }
    if (data.length !== c.size) return bad(`"${name.path}" does not match its declared size`);
    if (crc32(data) >>> 0 !== c.crc) return bad(`"${name.path}" is corrupt (checksum)`);
    entries.push({ path: name.path, data });
  }

  // Overlapping entries are how "quine" zip bombs reuse the same bytes many times.
  ranges.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < ranges.length; i++) {
    const prev = ranges[i - 1];
    const cur = ranges[i];
    if (prev !== undefined && cur !== undefined && cur[0] < prev[1]) return bad('entries overlap');
  }
  if (totalCompressed > 0 && totalBytes / totalCompressed > limits.maxRatio) {
    return bad('the package compresses suspiciously well');
  }
  // A path that is both a file and a folder of another entry.
  const files = new Set(entries.map((e) => e.path));
  for (const e of entries) {
    const segs = e.path.split('/');
    for (let i = 1; i < segs.length; i++) {
      if (files.has(segs.slice(0, i).join('/'))) return bad(`"${e.path}" is inside a file`);
    }
  }
  return ok({ entries, sha256: createHash('sha256').update(buf).digest('hex'), totalBytes });
}
