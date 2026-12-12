import {
  brewableLabel,
  recipeHeadline,
  type Brew,
  type BrewableStats,
  type BrewComment,
  type FeedPage,
  type FeedScope,
  type LogBrew,
  type Person,
  type Profile,
  type Recipe,
  type UserStats,
} from '@rebloomify/core'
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
  photo_key: string | null
  recipe: string
  brewable_id: string | null
  brewable_name: string | null
  brewable_roaster: string | null
  likes: number
  comments: number
  liked: number
}

/**
 * A brew with everything a post shows. `?2` is always the person looking
 * (null when signed out), which decides `liked`.
 */
const BREW_SELECT = `
  SELECT w.id, w.iteration_id, w.branch_id, b.title AS branch_title,
    w.user_id, u.name AS user_name, u.picture AS user_picture,
    w.rating, w.notes, w.brewed_at, w.photo_key, i.recipe,
    b.brewable_id, c.name AS brewable_name, c.roaster AS brewable_roaster,
    (SELECT count(*) FROM iterations o
     WHERE o.branch_id = w.branch_id AND o.id <= w.iteration_id) AS number,
    (SELECT count(*) FROM brew_likes l WHERE l.brew_id = w.id) AS likes,
    (SELECT count(*) FROM brew_comments m WHERE m.brew_id = w.id) AS comments,
    EXISTS (SELECT 1 FROM brew_likes l
            WHERE l.brew_id = w.id AND l.user_id = ?2) AS liked
  FROM brews w
  JOIN branches b ON b.id = w.branch_id
  JOIN iterations i ON i.id = w.iteration_id
  JOIN users u ON u.id = w.user_id
  LEFT JOIN brewables c ON c.id = b.brewable_id`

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
  photoUrl: row.photo_key ? `/api/media/${row.photo_key}` : null,
  headline: recipeHeadline(JSON.parse(row.recipe) as Recipe),
  brewableId: row.brewable_id,
  brewableLabel:
    row.brewable_name === null
      ? null
      : brewableLabel({
          name: row.brewable_name,
          roaster: row.brewable_roaster,
        }),
  likes: row.likes,
  comments: row.comments,
  liked: row.liked === 1,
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

/**
 * Remove a brew, with its likes and comments. Only its brewer may, unless
 * `userId` is null (an operator). Resolves to the photo to delete from
 * storage, or false when there was nothing to remove.
 */
export async function deleteBrew(
  db: D1Database,
  userId: string | null,
  brewId: string,
): Promise<{ photoKey: string | null } | false> {
  const brew = await db
    .prepare('SELECT user_id, photo_key FROM brews WHERE id = ?1')
    .bind(brewId)
    .first<{ user_id: string; photo_key: string | null }>()
  if (!brew || (userId !== null && brew.user_id !== userId)) return false
  await db.prepare('DELETE FROM brews WHERE id = ?1').bind(brewId).run()
  return { photoKey: brew.photo_key }
}

/** The latest brews by a person, of a recipe, or of a coffee's recipes. */
export async function listBrews(
  db: D1Database,
  of: { userId: string } | { branchId: string } | { brewableId: string },
  options: { limit?: number; viewerId?: string | null } = {},
): Promise<Brew[]> {
  const [where, value] =
    'userId' in of
      ? ['w.user_id = ?1', of.userId]
      : 'branchId' in of
        ? ['w.branch_id = ?1', of.branchId]
        : ['b.brewable_id = ?1', of.brewableId]
  const { results } = await db
    .prepare(
      `${BREW_SELECT} WHERE ${where} ORDER BY w.id DESC
       LIMIT ${Math.min(options.limit ?? 50, 200)}`,
    )
    .bind(value, options.viewerId ?? null)
    .all<BrewRow>()
  return results.map(toBrew)
}

export async function getBrew(
  db: D1Database,
  brewId: string,
  viewerId: string | null = null,
): Promise<Brew | null> {
  const row = await db
    .prepare(`${BREW_SELECT} WHERE w.id = ?1`)
    .bind(brewId, viewerId)
    .first<BrewRow>()
  return row ? toBrew(row) : null
}

const FEED_PAGE = 20

/**
 * The feed, newest first: everyone's brews, or those of the people the
 * viewer follows together with the viewer's own. `before` is the cursor
 * from the previous page.
 */
export async function listFeed(
  db: D1Database,
  options: {
    scope: FeedScope
    viewerId: string | null
    before?: string | null
    limit?: number
  },
): Promise<FeedPage> {
  const limit = Math.min(options.limit ?? FEED_PAGE, 50)
  const conditions = ['(?1 IS NULL OR w.id < ?1)']
  if (options.scope === 'following') {
    conditions.push(
      `(w.user_id = ?2 OR w.user_id IN
         (SELECT followed_id FROM follows WHERE follower_id = ?2))`,
    )
  } else if (options.scope === 'me') {
    conditions.push('w.user_id = ?2')
  }
  const { results } = await db
    .prepare(
      `${BREW_SELECT} WHERE ${conditions.join(' AND ')}
       ORDER BY w.id DESC LIMIT ${limit + 1}`,
    )
    .bind(options.before ?? null, options.viewerId)
    .all<BrewRow>()
  const page = results.slice(0, limit).map(toBrew)
  return {
    brews: page,
    nextBefore: results.length > limit ? page.at(-1)!.id : null,
  }
}

/** Like or unlike a brew. False when the brew does not exist. */
export async function setBrewLike(
  db: D1Database,
  userId: string,
  brewId: string,
  liked: boolean,
): Promise<boolean> {
  const brew = await db
    .prepare('SELECT id FROM brews WHERE id = ?1')
    .bind(brewId)
    .first()
  if (!brew) return false
  await (
    liked
      ? db
          .prepare(
            `INSERT OR IGNORE INTO brew_likes (user_id, brew_id, created_at)
             VALUES (?1, ?2, ?3)`,
          )
          .bind(userId, brewId, Date.now())
      : db
          .prepare('DELETE FROM brew_likes WHERE user_id = ?1 AND brew_id = ?2')
          .bind(userId, brewId)
  ).run()
  return true
}

interface CommentRow {
  id: string
  brew_id: string
  user_id: string
  user_name: string
  user_picture: string | null
  body: string
  created_at: number
}

const toComment = (row: CommentRow): BrewComment => ({
  id: row.id,
  brewId: row.brew_id,
  userId: row.user_id,
  userName: row.user_name,
  userPicture: row.user_picture,
  body: row.body,
  createdAt: row.created_at,
})

/** A brew's comments, oldest first. */
export async function listComments(
  db: D1Database,
  brewId: string,
): Promise<BrewComment[]> {
  const { results } = await db
    .prepare(
      `SELECT m.id, m.brew_id, m.user_id, u.name AS user_name,
         u.picture AS user_picture, m.body, m.created_at
       FROM brew_comments m JOIN users u ON u.id = m.user_id
       WHERE m.brew_id = ?1 ORDER BY m.id LIMIT 500`,
    )
    .bind(brewId)
    .all<CommentRow>()
  return results.map(toComment)
}

/** Comment on a brew. Null when the brew does not exist. */
export async function addComment(
  db: D1Database,
  user: SessionUser,
  brewId: string,
  body: string,
): Promise<BrewComment | null> {
  const brew = await db
    .prepare('SELECT id FROM brews WHERE id = ?1')
    .bind(brewId)
    .first()
  if (!brew) return null
  const now = Date.now()
  const id = ulid(now)
  await db
    .prepare(
      `INSERT INTO brew_comments (id, brew_id, user_id, body, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5)`,
    )
    .bind(id, brewId, user.id, body, now)
    .run()
  return {
    id,
    brewId,
    userId: user.id,
    userName: user.name,
    userPicture: user.picture,
    body,
    createdAt: now,
  }
}

/**
 * Remove a comment. Its author may, and so may the person whose brew it
 * is on; `userId` null is an operator. False when not allowed or missing.
 */
export async function deleteComment(
  db: D1Database,
  userId: string | null,
  commentId: string,
): Promise<boolean> {
  const result = await db
    .prepare(
      `DELETE FROM brew_comments WHERE id = ?1 AND (
         ?2 IS NULL OR user_id = ?2 OR brew_id IN
           (SELECT id FROM brews WHERE user_id = ?2))`,
    )
    .bind(commentId, userId)
    .run()
  return result.meta.changes > 0
}

/** Follow or unfollow someone. */
export async function setFollow(
  db: D1Database,
  followerId: string,
  followedId: string,
  following: boolean,
): Promise<'ok' | 'not-found' | 'self'> {
  if (followerId === followedId) return 'self'
  const person = await db
    .prepare('SELECT id FROM users WHERE id = ?1')
    .bind(followedId)
    .first()
  if (!person) return 'not-found'
  await (
    following
      ? db
          .prepare(
            `INSERT OR IGNORE INTO follows (follower_id, followed_id, created_at)
             VALUES (?1, ?2, ?3)`,
          )
          .bind(followerId, followedId, Date.now())
      : db
          .prepare(
            'DELETE FROM follows WHERE follower_id = ?1 AND followed_id = ?2',
          )
          .bind(followerId, followedId)
  ).run()
  return 'ok'
}

type Follows = Pick<
  Profile,
  | 'followers'
  | 'following'
  | 'followerCount'
  | 'followingCount'
  | 'followedByViewer'
>

/** Who follows a person and whom they follow (the latest 50 of each). */
export async function getFollows(
  db: D1Database,
  userId: string,
  viewerId: string | null,
): Promise<Follows> {
  const people = (column: 'follower_id' | 'followed_id') => {
    const other = column === 'follower_id' ? 'followed_id' : 'follower_id'
    return db
      .prepare(
        `SELECT u.id, u.name, u.picture FROM follows f
         JOIN users u ON u.id = f.${other}
         WHERE f.${column} = ?1 ORDER BY f.created_at DESC LIMIT 50`,
      )
      .bind(userId)
      .all<Person>()
  }
  const [followers, following, counts] = await Promise.all([
    people('followed_id'),
    people('follower_id'),
    db
      .prepare(
        `SELECT
           (SELECT count(*) FROM follows WHERE followed_id = ?1) AS followers,
           (SELECT count(*) FROM follows WHERE follower_id = ?1) AS following,
           EXISTS (SELECT 1 FROM follows
                   WHERE followed_id = ?1 AND follower_id = ?2) AS followed`,
      )
      .bind(userId, viewerId)
      .first<{ followers: number; following: number; followed: number }>(),
  ])
  return {
    followers: followers.results,
    following: following.results,
    followerCount: counts?.followers ?? 0,
    followingCount: counts?.following ?? 0,
    followedByViewer: counts?.followed === 1,
  }
}

/** What a person has brewed, in numbers, and the coffees they brew most. */
export async function getUserStats(
  db: D1Database,
  userId: string,
): Promise<UserStats> {
  const [totals, top] = await Promise.all([
    db
      .prepare(
        `SELECT count(*) AS brews, avg(w.rating) AS rating,
           count(DISTINCT b.brewable_id) AS brewables,
           count(DISTINCT w.branch_id) AS recipes
         FROM brews w JOIN branches b ON b.id = w.branch_id
         WHERE w.user_id = ?1`,
      )
      .bind(userId)
      .first<{
        brews: number
        rating: number | null
        brewables: number
        recipes: number
      }>(),
    db
      .prepare(
        `SELECT c.id, c.name, c.roaster, count(*) AS brews,
           avg(w.rating) AS rating
         FROM brews w JOIN branches b ON b.id = w.branch_id
         JOIN brewables c ON c.id = b.brewable_id
         WHERE w.user_id = ?1
         GROUP BY c.id ORDER BY brews DESC, max(w.id) DESC LIMIT 5`,
      )
      .bind(userId)
      .all<{
        id: string
        name: string
        roaster: string | null
        brews: number
        rating: number | null
      }>(),
  ])
  return {
    brews: totals?.brews ?? 0,
    rating: totals?.rating ?? null,
    brewables: totals?.brewables ?? 0,
    recipes: totals?.recipes ?? 0,
    top: top.results.map((row) => ({
      brewableId: row.id,
      label: brewableLabel(row),
      brews: row.brews,
      rating: row.rating,
    })),
  }
}

/** How many people have brewed a coffee, and how they rated it. */
export async function getBrewableStats(
  db: D1Database,
  brewableId: string,
): Promise<BrewableStats> {
  const [brewers, spread] = await Promise.all([
    db
      .prepare(
        `SELECT count(DISTINCT w.user_id) AS brewers
         FROM brews w JOIN branches b ON b.id = w.branch_id
         WHERE b.brewable_id = ?1`,
      )
      .bind(brewableId)
      .first<{ brewers: number }>(),
    db
      .prepare(
        `SELECT w.rating, count(*) AS brews
         FROM brews w JOIN branches b ON b.id = w.branch_id
         WHERE b.brewable_id = ?1 AND w.rating IS NOT NULL
         GROUP BY w.rating`,
      )
      .bind(brewableId)
      .all<{ rating: number; brews: number }>(),
  ])
  const ratings = [0, 0, 0, 0, 0]
  for (const row of spread.results) {
    if (row.rating >= 1 && row.rating <= 5) ratings[row.rating - 1] = row.brews
  }
  return { brewers: brewers?.brewers ?? 0, ratings }
}

/**
 * The public details of a person, found by their id or their username.
 * Never includes their email.
 */
export async function getPublicUser(
  db: D1Database,
  idOrUsername: string,
): Promise<Profile['user'] | null> {
  const row = await db
    .prepare(
      // An id wins, though a username can never have the shape of one.
      `SELECT id, username, name, picture, created_at AS joined FROM users
       WHERE id = ?1 OR username = ?2 ORDER BY id = ?1 DESC LIMIT 1`,
    )
    .bind(idOrUsername, idOrUsername.toLowerCase())
    .first<{
      id: string
      username: string | null
      name: string
      picture: string | null
      joined: number
    }>()
  return row
    ? {
        id: row.id,
        username: row.username,
        name: row.name,
        picture: row.picture,
        // Stored in seconds.
        joinedAt: row.joined * 1000,
      }
    : null
}
