import fixtures from '../../e2e/fixtures/share-records.json'

const records = fixtures as Record<string, unknown>

/**
 * A recipe record made up for a share id like `TESTDYN1234` (or
 * `TESTDYNX1234` for one that names no coffee). The local e2e database is
 * not reset between runs, so tests that need a recipe nobody has stored
 * yet ask for one with a number of their own.
 */
function dynamicRecord(shareId: string): unknown {
  const match = /^TESTDYN(X?)(\d{1,15})$/.exec(shareId)
  if (!match) return null
  const [, noCoffee, number] = match
  const template = structuredClone(records['TESTAAAA==']) as {
    shareMemberName: string
    recipeVo: { tableId: number; theName: string; podsVo: unknown }
  }
  template.shareMemberName = 'Link Author'
  template.recipeVo.tableId = Number(number)
  template.recipeVo.theName = `Dynamic recipe ${number}`
  template.recipeVo.podsVo = noCoffee
    ? null
    : {
        ...(template.recipeVo.podsVo as object),
        theName: `Dynamic coffee ${number}`,
      }
  return template
}

/**
 * Development and e2e only: answers recipe-record requests for the fixture
 * share ids (they all start with "TEST") from a local file, so tests never
 * call xBloom. A fixture id with no record behaves like xBloom being down.
 * Any other id goes to the real service.
 */
export const devShareFetcher: typeof fetch = async (input, init) => {
  const body = JSON.parse(String(init?.body ?? '{}')) as {
    tableIdOfRSA?: string
  }
  const shareId = body.tableIdOfRSA ?? ''
  if (!shareId.startsWith('TEST')) return fetch(input, init)
  const record = records[shareId] ?? dynamicRecord(shareId)
  return record
    ? Response.json(record)
    : new Response('unavailable', { status: 503 })
}
