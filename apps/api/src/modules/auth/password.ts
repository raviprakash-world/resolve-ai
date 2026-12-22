import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

// OWASP's scrypt setting for 32 MB of memory. The "s1" prefix names this set of parameters.
const PARAMS = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

function derive(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    // The same characters can be typed as different bytes; NFKC makes them equal.
    scrypt(password.normalize('NFKC'), salt, 32, PARAMS, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return `s1$${salt.toString('base64')}$${key.toString('base64')}`;
}

/** Takes equally long without a stored hash, so timing does not reveal which accounts exist. */
export async function verifyPassword(password: string, stored: string | null | undefined) {
  const [, salt = '', key = ''] = stored?.split('$') ?? [];
  const actual = await derive(password, Buffer.from(salt, 'base64'));
  const expected = Buffer.from(key, 'base64');
  return expected.length === actual.length && timingSafeEqual(actual, expected);
}
