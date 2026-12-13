import { deleteBranch } from '../branches/store'
import { Hono, type Context } from 'hono'
import { getCookie } from 'hono/cookie'
import { PHOTO_MAX_BYTES, PHOTO_TYPES } from '@rebloomify/core'
import {
  getSessionUser,
  SESSION_COOKIE,
  type SessionUser,
} from '../auth/sessions'
import { ulid } from '../lib/id'

type Bindings = { Bindings: Env }
type PhotoType = (typeof PHOTO_TYPES)[number]

const EXTENSIONS: Record<PhotoType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

/**
 * The image type the bytes actually are, from their signature. The claimed
 * Content-Type is not trusted: only real JPEG, PNG or WebP data is stored.
 */
export function sniffImageType(bytes: Uint8Array): PhotoType | null {
  const starts = (...signature: number[]) =>
    signature.every((byte, index) => bytes[index] === byte)
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png'
  const ascii = (offset: number, text: string) =>
    [...text].every(
      (char, index) => bytes[offset + index] === char.charCodeAt(0),
    )
  if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'image/webp'
  return null
}

/**
 * Recipe photos, stored in the MEDIA bucket (R2). When the bucket is not
 * bound (R2 not yet enabled on the account), uploads are off and existing
 * photo URLs simply 404.
 */
export function mediaRoutes() {
  const routes = new Hono<Bindings>()
  const bucket = (c: Context<Bindings>): R2Bucket | undefined =>
    (c.env as Partial<Env>).MEDIA
  const currentUser = (c: Context<Bindings>): Promise<SessionUser | null> =>
    getSessionUser(c.env.DB, getCookie(c, SESSION_COOKIE))

  /** Whether photo uploads are available on this server. */
  routes.get('/media', (c) => c.json({ uploads: !!bucket(c) }))

  routes.get('/media/:path{.+}', async (c) => {
    const object = await bucket(c)?.get(c.req.param('path'))
    if (!object) return c.notFound()
    return new Response(object.body, {
      headers: {
        'Content-Type':
          object.httpMetadata?.contentType ?? 'application/octet-stream',
        // Keys are never reused, so a photo can be cached forever.
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  })

  const owned = async (c: Context<Bindings>, user: SessionUser) => {
    const branch = await c.env.DB.prepare(
      'SELECT owner_id, photo_key FROM branches WHERE id = ?1',
    )
      .bind(c.req.param('id'))
      .first<{ owner_id: string | null; photo_key: string | null }>()
    if (!branch) return { error: c.json({ error: 'not-found' }, 404) }
    if (branch.owner_id !== user.id) {
      return { error: c.json({ error: 'forbidden' }, 403) }
    }
    return { branch }
  }

  /**
   * Read an uploaded image from the request and store it under `folder`.
   * Resolves to the new object's key, or to the refusal to send back.
   */
  const storeUpload = async (
    c: Context<Bindings>,
    media: R2Bucket,
    folder: string,
  ): Promise<{ key: string } | { error: Response }> => {
    // The body is read before any refusal: answering while the client is
    // still sending can drop the connection instead of delivering the reply.
    // (The platform itself caps request bodies, so this is bounded.)
    const bytes = new Uint8Array(await c.req.arrayBuffer())
    if (bytes.length > PHOTO_MAX_BYTES) {
      return { error: c.json({ error: 'too-large' }, 413) }
    }
    const type = sniffImageType(bytes)
    if (!type) return { error: c.json({ error: 'not-an-image' }, 415) }
    const key = `${folder}/${ulid()}.${EXTENSIONS[type]}`
    await media.put(key, bytes, { httpMetadata: { contentType: type } })
    return { key }
  }

  /** Set (or replace) a branch's photo. The body is the image itself. */
  routes.put('/branches/:id/photo', async (c) => {
    const media = bucket(c)
    if (!media) return c.json({ error: 'photos-unavailable' }, 503)
    const user = await currentUser(c)
    if (!user) return c.json({ error: 'Sign in required' }, 401)
    const found = await owned(c, user)
    if (found.error) return found.error

    const stored = await storeUpload(c, media, `branches/${c.req.param('id')}`)
    if ('error' in stored) return stored.error
    await c.env.DB.prepare(
      'UPDATE branches SET photo_key = ?2, updated_at = ?3 WHERE id = ?1',
    )
      .bind(c.req.param('id'), stored.key, Date.now())
      .run()
    if (found.branch.photo_key) await media.delete(found.branch.photo_key)
    return c.json({ photoUrl: `/api/media/${stored.key}` })
  })

  /** Set (or replace) the photo of one of the user's own brews. */
  routes.put('/brews/:id/photo', async (c) => {
    const media = bucket(c)
    if (!media) return c.json({ error: 'photos-unavailable' }, 503)
    const user = await currentUser(c)
    if (!user) return c.json({ error: 'Sign in required' }, 401)
    const brew = await c.env.DB.prepare(
      'SELECT user_id, photo_key FROM brews WHERE id = ?1',
    )
      .bind(c.req.param('id'))
      .first<{ user_id: string; photo_key: string | null }>()
    if (!brew) return c.json({ error: 'not-found' }, 404)
    if (brew.user_id !== user.id) return c.json({ error: 'forbidden' }, 403)

    const stored = await storeUpload(c, media, `brews/${c.req.param('id')}`)
    if ('error' in stored) return stored.error
    await c.env.DB.prepare('UPDATE brews SET photo_key = ?2 WHERE id = ?1')
      .bind(c.req.param('id'), stored.key)
      .run()
    if (brew.photo_key) await media.delete(brew.photo_key)
    return c.json({ photoUrl: `/api/media/${stored.key}` })
  })

  /**
   * Delete a recipe, with its photo. Here because the photo lives in the
   * bucket. See `deleteBranch` for when its owner may.
   */
  routes.delete('/branches/:id', async (c) => {
    const user = await currentUser(c)
    if (!user) return c.json({ error: 'Sign in required' }, 401)
    const result = await deleteBranch(c.env.DB, user.id, c.req.param('id'))
    if (!result.ok) {
      return c.json(
        { error: result.reason },
        result.reason === 'not-found'
          ? 404
          : result.reason === 'forbidden'
            ? 403
            : 409,
      )
    }
    const media = bucket(c)
    await Promise.all(result.photoKeys.map((key) => media?.delete(key)))
    return c.json({
      brewableId: result.brewableDeleted ? null : result.brewableId,
    })
  })

  routes.delete('/branches/:id/photo', async (c) => {
    const user = await currentUser(c)
    if (!user) return c.json({ error: 'Sign in required' }, 401)
    const found = await owned(c, user)
    if (found.error) return found.error
    await c.env.DB.prepare(
      'UPDATE branches SET photo_key = NULL, updated_at = ?2 WHERE id = ?1',
    )
      .bind(c.req.param('id'), Date.now())
      .run()
    if (found.branch.photo_key) await bucket(c)?.delete(found.branch.photo_key)
    return c.json({ photoUrl: null })
  })

  return routes
}
