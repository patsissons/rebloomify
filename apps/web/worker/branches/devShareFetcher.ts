import fixtures from '../../e2e/fixtures/share-records.json'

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
  const record = (fixtures as Record<string, unknown>)[shareId]
  return record
    ? Response.json(record)
    : new Response('unavailable', { status: 503 })
}
