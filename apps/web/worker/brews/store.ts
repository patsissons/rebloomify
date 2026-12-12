import type { Brew, LogBrew, Profile } from '@rebloomify/core'
import type { SessionUser } from '../auth/sessions'
import { ulid } from '../lib/id'

interface BrewRow {
  id: string
  iteration_id: string
  branch_id: string
  branch_title: string
  number: number
  user_id: string
  user_name: string
  user_picture: string | null
  rating: number | null
  notes: string
  brewed_at: number
}

const BREW_SELECT = `
  SELECT w.id, w.iteration_id, w.branch_id, b.title AS branch_title,
    w.user_id, u.name AS user_name, u.picture AS user_picture,
    w.rating, w.notes, w.brewed_at,
    (SELECT count(*) FROM iterations o
     WHERE o.branch_id = w.branch_id AND o.id <= w.iteration_id) AS number
  FROM brews w
  JOIN branches b ON b.id = w.branch_id
  JOIN users u ON u.id = w.user_id`

const toBrew = (row: BrewRow): Brew => ({
  id: row.id,
  iterationId: row.iteration_id,
  branchId: row.branch_id,
  branchTitle: row.branch_title,
  number: row.number,
  userId: row.user_id,
  userName: row.user_name,
  userPicture: row.user_picture,
  rating: row.rating,
  notes: row.notes,
  brewedAt: row.brewed_at,
})

/** Record that the user brewed an iteration. Null if it does not exist. */
export async function logBrew(
  db: D1Database,
  user: SessionUser,
  iterationId: string,
  input: LogBrew,
): Promise<{ brewId: string; branchId: string } | null> {
  const iteration = await db
    .prepare('SELECT branch_id FROM iterations WHERE id = ?1')
    .bind(iterationId)
    .first<{ branch_id: string }>()
  if (!iteration) return null
  const now = Date.now()
  const brewId = ulid(now)
  await db
    .prepare(
      `INSERT INTO brews (id, user_id, iteration_id, branch_id, rating,
         notes, brewed_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
    )
    .bind(
      brewId,
      user.id,
      iterationId,
      iteration.branch_id,
      input.rating,
      input.notes,
      now,
    )
    .run()
  return { brewId, branchId: iteration.branch_id }
}

/** Remove one of the user's own brews. False if it is not theirs. */
export async function deleteBrew(
  db: D1Database,
  user: SessionUser,
  brewId: string,
): Promise<boolean> {
  const result = await db
    .prepare('DELETE FROM brews WHERE id = ?1 AND user_id = ?2')
    .bind(brewId, user.id)
    .run()
  return result.meta.changes > 0
}

/** The latest brews by a person, of a recipe, or of a coffee's recipes. */
export async function listBrews(
  db: D1Database,
  of: { userId: string } | { branchId: string } | { brewableId: string },
  limit = 50,
): Promise<Brew[]> {
  const [where, value] =
    'userId' in of
      ? ['w.user_id = ?1', of.userId]
      : 'branchId' in of
        ? ['w.branch_id = ?1', of.branchId]
        : ['b.brewable_id = ?1', of.brewableId]
  const { results } = await db
    .prepare(
      `${BREW_SELECT} WHERE ${where} ORDER BY w.id DESC LIMIT ${Math.min(limit, 200)}`,
    )
    .bind(value)
    .all<BrewRow>()
  return results.map(toBrew)
}

/** The public details of a person. Never includes their email. */
export async function getPublicUser(
  db: D1Database,
  userId: string,
): Promise<Profile['user'] | null> {
  const row = await db
    .prepare(
      'SELECT id, name, picture, created_at AS joined FROM users WHERE id = ?1',
    )
    .bind(userId)
    .first<{
      id: string
      name: string
      picture: string | null
      joined: number
    }>()
  return row
    ? {
        id: row.id,
        name: row.name,
        picture: row.picture,
        // Stored in seconds.
        joinedAt: row.joined * 1000,
      }
    : null
}
