import { z } from 'zod'

export const USERNAME_MIN = 3
export const USERNAME_MAX = 30

/**
 * Names that would read as part of the site, or as someone official.
 * Compared after lower-casing.
 */
const RESERVED = new Set([
  'about',
  'admin',
  'administrator',
  'api',
  'help',
  'me',
  'moderator',
  'new',
  'null',
  'official',
  'rebloomify',
  'root',
  'settings',
  'staff',
  'support',
  'system',
  'undefined',
  'xbloom',
])

export type UsernameProblem = 'length' | 'characters' | 'reserved'

export const USERNAME_PROBLEMS: Record<UsernameProblem, string> = {
  length: `Use between ${USERNAME_MIN} and ${USERNAME_MAX} characters.`,
  characters:
    'Use only letters, numbers, hyphens and underscores, starting and ending with a letter or number.',
  reserved: 'That username is not available.',
}

/** Usernames are stored and compared in lower case. */
export const normalizeUsername = (raw: string) => raw.trim().toLowerCase()

/** What is wrong with a (normalised) username, or null when it is usable. */
export function usernameProblem(username: string): UsernameProblem | null {
  if (username.length < USERNAME_MIN || username.length > USERNAME_MAX) {
    return 'length'
  }
  if (!/^[a-z0-9](?:[a-z0-9_-]*[a-z0-9])?$/.test(username)) return 'characters'
  // 26 letters and numbers is the shape of a user id, which the same
  // addresses also accept.
  if (RESERVED.has(username) || /^[a-z0-9]{26}$/.test(username)) {
    return 'reserved'
  }
  return null
}

/** Body of a request to set a username; null removes it. */
export const setUsernameSchema = z.object({
  username: z.string().max(100).nullable(),
})

/** The address of a person's page: their username when they have one. */
export function profilePath(user: {
  id: string
  username?: string | null
}): string {
  return user.username ? `/u/${user.username}` : `/users/${user.id}`
}
