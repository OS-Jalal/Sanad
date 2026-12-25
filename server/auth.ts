/** Secrets for sessions, and the count of password tries. */
const WINDOW = 5 * 60_000;
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
export const fingerprint = async (bytes: Uint8Array) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes.slice())));
export const sha256 = (text: string) => fingerprint(new TextEncoder().encode(text));
export const newToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));

export class Limiter {
  private tries = new Map<string, { count: number; until: number }>();
  /** Counts a try before the slow password check, so parallel guesses are counted too. False when there were too many. */
  try(key: string, max: number, now: number): boolean {
    for (const [other, t] of this.tries) if (t.until < now) this.tries.delete(other);
    const count = this.tries.get(key)?.count ?? 0;
    if (count >= max) return false;
    this.tries.set(key, { count: count + 1, until: now + WINDOW });
    return true;
  }
  /** Takes back a try that turned out to be right. */
  forgive(key: string) {
    const found = this.tries.get(key);
    if (found) found.count--;
  }
  clear(key: string) { this.tries.delete(key); }
}
