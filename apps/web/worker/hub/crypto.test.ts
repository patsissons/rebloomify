// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { seal, unseal } from './crypto'

const key = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)))
const otherKey = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)))

describe('hub session encryption', () => {
  it('round-trips a token', async () => {
    const sealed = await seal(key, 'hub-session-token')

    expect(sealed.cipher).not.toContain('hub-session-token')
    expect(await unseal(key, sealed)).toBe('hub-session-token')
  })

  it('uses a fresh nonce each time, so equal tokens look different', async () => {
    const first = await seal(key, 'same')
    const second = await seal(key, 'same')

    expect(first.nonce).not.toBe(second.nonce)
    expect(first.cipher).not.toBe(second.cipher)
  })

  it('does not decrypt with the wrong key or after tampering', async () => {
    const sealed = await seal(key, 'secret')

    expect(await unseal(otherKey, sealed)).toBeNull()
    expect(
      await unseal(key, {
        ...sealed,
        cipher: sealed.cipher.replace(/^./, 'A'),
      }),
    ).toBeNull()
  })

  it('rejects a key of the wrong length', async () => {
    await expect(seal(btoa('short'), 'x')).rejects.toThrow('32 bytes')
  })
})
