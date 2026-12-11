/**
 * Encryption for stored hub session tokens: AES-256-GCM with a key held as
 * a Worker secret, so a copy of the database alone does not expose them.
 */

const fromBase64 = (value: string) =>
  Uint8Array.from(atob(value), (char) => char.charCodeAt(0))
const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))

async function importKey(secret: string): Promise<CryptoKey> {
  const raw = fromBase64(secret)
  if (raw.length !== 32) {
    throw new Error('HUB_SESSION_KEY must be 32 bytes, base64-encoded')
  }
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ])
}

export interface Sealed {
  cipher: string
  nonce: string
}

export async function seal(secret: string, plaintext: string): Promise<Sealed> {
  const nonce = crypto.getRandomValues(new Uint8Array(12))
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce },
    await importKey(secret),
    new TextEncoder().encode(plaintext),
  )
  return { cipher: toBase64(new Uint8Array(cipher)), nonce: toBase64(nonce) }
}

/** Returns null when the value cannot be decrypted (wrong key, tampering). */
export async function unseal(
  secret: string,
  sealed: Sealed,
): Promise<string | null> {
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(sealed.nonce) },
      await importKey(secret),
      fromBase64(sealed.cipher),
    )
    return new TextDecoder().decode(plain)
  } catch {
    return null
  }
}
