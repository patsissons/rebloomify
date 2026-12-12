import { describe, expect, it } from 'vitest'
import { normalizeUsername, profilePath, usernameProblem } from './usernames'

describe('usernameProblem', () => {
  it('accepts letters, numbers, hyphens and underscores', () => {
    for (const name of ['pat', 'pat-s', 'pat_s_99', '123', 'a'.repeat(30)]) {
      expect(usernameProblem(name)).toBeNull()
    }
  })

  it('refuses names that are too short or too long', () => {
    expect(usernameProblem('ab')).toBe('length')
    expect(usernameProblem('a'.repeat(31))).toBe('length')
  })

  it('refuses other characters and leading or trailing punctuation', () => {
    for (const name of [
      'pat s',
      'pat.s',
      'Pat',
      '-pat',
      'pat_',
      'p@t',
      'pät',
    ]) {
      expect(usernameProblem(name)).toBe('characters')
    }
  })

  it('refuses reserved names and anything shaped like a user id', () => {
    expect(usernameProblem('admin')).toBe('reserved')
    expect(usernameProblem('rebloomify')).toBe('reserved')
    expect(usernameProblem('01kc8z3v5n7q9r1t3w5y7a9c2e')).toBe('reserved')
  })
})

describe('normalizeUsername', () => {
  it('trims and lower-cases', () => {
    expect(normalizeUsername('  Pat-S ')).toBe('pat-s')
  })
})

describe('profilePath', () => {
  it('uses the username when there is one, and the id otherwise', () => {
    expect(profilePath({ id: 'u1', username: 'pat' })).toBe('/u/pat')
    expect(profilePath({ id: 'u1', username: null })).toBe('/users/u1')
    expect(profilePath({ id: 'u1' })).toBe('/users/u1')
  })
})
