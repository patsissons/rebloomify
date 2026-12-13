const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ' // Crockford base32

/**
 * A ULID: 26 characters, a 48-bit millisecond timestamp followed by 80
 * random bits. Ids sort by creation time as plain strings, which keeps
 * primary-key inserts append-only and lets "newest first" lists page by id.
 *
 * Ids are identifiers, not secrets: they reveal when a row was created.
 * Anything that must be unguessable (session tokens) uses its own random
 * token instead.
 */
export function ulid(now: number = Date.now()): string {
  let time = ''
  let remaining = now
  for (let i = 0; i < 10; i++) {
    time = ALPHABET[remaining % 32] + time
    remaining = Math.floor(remaining / 32)
  }

  // 16 random bytes give 16 five-bit characters (the top 3 bits of each
  // byte are discarded, so there is no modulo bias).
  let random = ''
  for (const byte of crypto.getRandomValues(new Uint8Array(16))) {
    random += ALPHABET[byte & 31]
  }
  return time + random
}

/**
 * A recipe code: 8 random characters of the same alphabet (see
 * `packages/core/src/codes.ts`). Not derived from the id, so it says
 * nothing about when the recipe was made.
 */
export function recipeCode(): string {
  let code = ''
  for (const byte of crypto.getRandomValues(new Uint8Array(8))) {
    code += ALPHABET[byte & 31]
  }
  return code
}

/** The creation time encoded in a ULID, in milliseconds since the epoch. */
export function ulidTime(id: string): number {
  let time = 0
  for (const char of id.slice(0, 10)) {
    time = time * 32 + ALPHABET.indexOf(char)
  }
  return time
}
