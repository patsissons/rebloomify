import { Hono, type Context } from 'hono'
import { getCookie } from 'hono/cookie'
import { z } from 'zod'
import { PHOTO_MAX_BYTES, PHOTO_TYPES, photoCropSchema } from '@rebloomify/core'
import {
  getSessionUser,
  SESSION_COOKIE,
  type SessionUser,
} from '../auth/sessions'
import { brewableEditBlock, cropPreviewKey } from '../brewables/store'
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

  /** The brewable a photo is being set on, if this person may change it. */
  const owned = async (c: Context<Bindings>, user: SessionUser) => {
    const brewable = await c.env.DB.prepare(
      'SELECT created_by, imported, photo_key, photo_crop FROM brewables WHERE id = ?1',
    )
      .bind(c.req.param('id'))
      .first<{
        created_by: string | null
        imported: number
        photo_key: string | null
        photo_crop: string | null
      }>()
    if (!brewable) return { error: c.json({ error: 'not-found' }, 404) }
    const block = brewableEditBlock(brewable, user.id)
    if (block) {
      return {
        error: c.json({ error: block }, block === 'forbidden' ? 403 : 409),
      }
    }
    return { brewable }
  }

  /** Remove the cropped copy that went with a crop that is being replaced. */
  const dropPreview = async (
    c: Context<Bindings>,
    brewable: { photo_crop: string | null },
  ) => {
    const key = cropPreviewKey(brewable.photo_crop)
    if (key) await bucket(c)?.delete(key)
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

  /**
   * Set (or replace) a brewable's photo, normally of the bag. Only its
   * owner may. The body is the image itself.
   */
  routes.put('/reblooms/:id/photo', async (c) => {
    const media = bucket(c)
    if (!media) return c.json({ error: 'photos-unavailable' }, 503)
    const user = await currentUser(c)
    if (!user) return c.json({ error: 'Sign in required' }, 401)
    const found = await owned(c, user)
    if (found.error) return found.error

    const stored = await storeUpload(c, media, `reblooms/${c.req.param('id')}`)
    if ('error' in stored) return stored.error
    await c.env.DB.prepare(
      // A new photo starts uncropped: the old crop was of the old one.
      'UPDATE brewables SET photo_key = ?2, photo_crop = NULL, updated_at = ?3 WHERE id = ?1',
    )
      .bind(c.req.param('id'), stored.key, Date.now())
      .run()
    if (found.brewable.photo_key) await media.delete(found.brewable.photo_key)
    await dropPreview(c, found.brewable)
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
   * Choose the part of a brewable's photo to show (`{ crop }`), or show
   * all of it again (`{ crop: null }`). The stored photo is not changed.
   */
  routes.put('/reblooms/:id/photo/crop', async (c) => {
    const user = await currentUser(c)
    if (!user) return c.json({ error: 'Sign in required' }, 401)
    const body = z
      .object({ crop: photoCropSchema.nullable() })
      .safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'Invalid crop' }, 400)
    const found = await owned(c, user)
    if (found.error) return found.error
    if (!found.brewable.photo_key) return c.json({ error: 'no-photo' }, 409)
    await c.env.DB.prepare(
      'UPDATE brewables SET photo_crop = ?2, updated_at = ?3 WHERE id = ?1',
    )
      .bind(
        c.req.param('id'),
        body.data.crop ? JSON.stringify(body.data.crop) : null,
        Date.now(),
      )
      .run()
    await dropPreview(c, found.brewable)
    return c.json({ photoCrop: body.data.crop })
  })

  /**
   * Keep a copy of the cropped part of a brewable's photo as its own
   * image, for link previews. The owner's browser makes it after cropping
   * (the body is the image); it lasts until the crop or photo changes.
   */
  routes.put('/reblooms/:id/photo/preview', async (c) => {
    const media = bucket(c)
    if (!media) return c.json({ error: 'photos-unavailable' }, 503)
    const user = await currentUser(c)
    if (!user) return c.json({ error: 'Sign in required' }, 401)
    const found = await owned(c, user)
    if (found.error) return found.error
    if (!found.brewable.photo_key || !found.brewable.photo_crop) {
      return c.json({ error: 'no-crop' }, 409)
    }
    const stored = await storeUpload(c, media, `reblooms/${c.req.param('id')}`)
    if ('error' in stored) return stored.error
    await c.env.DB.prepare(
      `UPDATE brewables SET photo_crop = json_set(photo_crop, '$.preview', ?2),
         updated_at = ?3
       WHERE id = ?1 AND photo_crop IS NOT NULL`,
    )
      .bind(c.req.param('id'), stored.key, Date.now())
      .run()
    await dropPreview(c, found.brewable)
    return c.json({ photoPreviewUrl: `/api/media/${stored.key}` })
  })

  routes.delete('/reblooms/:id/photo', async (c) => {
    const user = await currentUser(c)
    if (!user) return c.json({ error: 'Sign in required' }, 401)
    const found = await owned(c, user)
    if (found.error) return found.error
    await c.env.DB.prepare(
      'UPDATE brewables SET photo_key = NULL, photo_crop = NULL, updated_at = ?2 WHERE id = ?1',
    )
      .bind(c.req.param('id'), Date.now())
      .run()
    if (found.brewable.photo_key) {
      await bucket(c)?.delete(found.brewable.photo_key)
    }
    await dropPreview(c, found.brewable)
    return c.json({ photoUrl: null })
  })

  return routes
}
