/** People's own files (images, audio …) in file storage, named by account and checksum. */
import { createHash } from 'node:crypto';
import type { UserData } from './data/user.js';
import type { Blobs } from './storage/index.js';

/** The account is hashed so a storage listing does not show who owns what. */
export const fileKey = (userId: string, sha256: string): string =>
  `files/${createHash('sha256').update(userId).digest('hex')}/${sha256}`;

/** Removes every file of an account; call it before the account's records are deleted. */
export async function eraseFiles(blobs: Blobs, user: UserData): Promise<void> {
  for (const sha256 of await user.fileHashes()) await blobs.delete(fileKey(user.userId, sha256));
}
