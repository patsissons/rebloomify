import { z } from 'zod'
import { ulid } from '../lib/id'
import { randomToken, sha256Base64Url, type Identity } from './oidc'

export const SESSION_COOKIE = 'rb_session'
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30

export const sessionUserSchema = z.object({
  id: z.string(),
  username: z.string().nullable(),
  name: z.string(),
  picture: z.string().nullable(),
  provider: z.string(),
})
export type SessionUser = z.infer<typeof sessionUserSchema>

/** Create or refresh the user for a verified identity; returns the user id. */
export async function upsertUser(
  db: D1Database,
  identity: Identity,
): Promise<string> {
  const row = await db
    .prepare(
      `INSERT INTO users (id, sub, provider, email, email_verified, name, picture)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT (sub) DO UPDATE SET
         email = excluded.email, email_verified = excluded.email_verified,
         name = excluded.name, picture = excluded.picture,
         last_sign_in_at = unixepoch()
       RETURNING id`,
    )
    .bind(
      ulid(),
      identity.sub,
      identity.provider,
      identity.email,
      identity.emailVerified ? 1 : 0,
      identity.name,
      identity.picture,
    )
    .first<{ id: string }>()
  if (!row) throw new Error('User upsert returned no row')
  return row.id
}

/** Start a session and return the token to put in the cookie. */
export async function createSession(
  db: D1Database,
  userId: string,
): Promise<string> {
  const token = randomToken()
  await db.batch([
    db
      .prepare(
        `INSERT INTO sessions (id, user_id, expires_at)
         VALUES (?1, ?2, unixepoch() + ?3)`,
      )
      .bind(await sha256Base64Url(token), userId, SESSION_TTL_SECONDS),
    // Opportunistic cleanup keeps the table small without a separate job.
    db.prepare('DELETE FROM sessions WHERE expires_at < unixepoch()'),
  ])
  return token
}

export async function getSessionUser(
  db: D1Database,
  token: string | undefined,
): Promise<SessionUser | null> {
  if (!token) return null
  const row = await db
    .prepare(
      `SELECT u.id, u.username, u.name, u.picture, u.provider
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = ?1 AND s.expires_at > unixepoch()`,
    )
    .bind(await sha256Base64Url(token))
    .first<SessionUser>()
  return row ?? null
}

export async function deleteSession(
  db: D1Database,
  token: string | undefined,
): Promise<void> {
  if (!token) return
  await db
    .prepare('DELETE FROM sessions WHERE id = ?1')
    .bind(await sha256Base64Url(token))
    .run()
}

/**
 * Give a person a username, or take it away with null. The username must
 * already be normalised and valid. Answers false when someone else has it.
 */
export async function setUsername(
  db: D1Database,
  userId: string,
  username: string | null,
): Promise<boolean> {
  try {
    const result = await db
      .prepare(
        `UPDATE users SET username = ?1 WHERE id = ?2 AND NOT EXISTS
           (SELECT 1 FROM users WHERE username = ?1 AND id <> ?2)`,
      )
      .bind(username, userId)
      .run()
    return result.meta.changes > 0
  } catch (error) {
    // Two people asking for the same name at once: the index decides.
    if (/UNIQUE/i.test(String(error))) return false
    throw error
  }
}
