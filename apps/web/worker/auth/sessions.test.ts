// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'
import { getPublicUser } from '../brews/store'
import { testDatabase, testUser } from '../testing/d1'
import { setUsername } from './sessions'

let db: D1Database
let ada: string
let ben: string

beforeEach(async () => {
  db = await testDatabase()
  ada = await testUser(db, 'ada')
  ben = await testUser(db, 'ben')
})

describe('setUsername', () => {
  it('gives a person a username their page can be found by', async () => {
    expect(await setUsername(db, ada, 'ada-brews')).toBe(true)
    expect(await getPublicUser(db, 'ada-brews')).toMatchObject({
      id: ada,
      username: 'ada-brews',
    })
    // The address by id keeps working, and capitals do not matter.
    expect((await getPublicUser(db, ada))?.username).toBe('ada-brews')
    expect((await getPublicUser(db, 'Ada-Brews'))?.id).toBe(ada)
  })

  it('refuses a username someone else has', async () => {
    await setUsername(db, ada, 'brewer')
    expect(await setUsername(db, ben, 'brewer')).toBe(false)
    expect((await getPublicUser(db, ben))?.username).toBeNull()
    // Saving your own again is fine.
    expect(await setUsername(db, ada, 'brewer')).toBe(true)
  })

  it('frees the old name when it is changed or removed', async () => {
    await setUsername(db, ada, 'first')
    expect(await setUsername(db, ada, 'second')).toBe(true)
    expect(await getPublicUser(db, 'first')).toBeNull()
    expect(await setUsername(db, ben, 'first')).toBe(true)

    expect(await setUsername(db, ada, null)).toBe(true)
    expect(await getPublicUser(db, 'second')).toBeNull()
    expect((await getPublicUser(db, ada))?.username).toBeNull()
    // Several people can have no username.
    expect(await setUsername(db, ben, null)).toBe(true)
  })

  it('finds a person by id before anyone by username', async () => {
    // Test ids are not ULIDs, so a username can match one here.
    await setUsername(db, ben, ada)
    expect((await getPublicUser(db, ada))?.id).toBe(ada)
  })
})
