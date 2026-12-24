import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify<string, Buffer, number, { N: number; r: number; p: number; maxmem: number }, Buffer>(scrypt);
const COST = { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(password.normalize('NFKC'), salt, 32, COST)).toString('hex')}`;
}
/** Takes as long for an unknown user as for a known one, so names cannot be guessed. */
export async function checkPassword(password: string, stored: string | null): Promise<boolean> {
  const [salt, key] = (stored ?? `${'0'.repeat(32)}:${'0'.repeat(64)}`).split(':');
  const given = await derive(password.normalize('NFKC'), Buffer.from(salt!, 'hex'), 32, COST);
  return timingSafeEqual(given, Buffer.from(key!, 'hex')) && stored !== null;
}
