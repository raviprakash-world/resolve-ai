import { createHash, randomBytes } from 'node:crypto';

export const newToken = () => randomBytes(32).toString('base64url');

/** Tokens are random, so a fast hash is enough. Only the hash is stored. */
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
