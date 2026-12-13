/**
 * Fetch one recipe's full record from xBloom, by the id in its share link.
 * Only ever called for a recipe a user has acted on (favourite or remix):
 * the catalogue itself holds links, not recipes.
 */
export async function fetchShareRecord(
  shareId: string,
  fetcher: typeof fetch = fetch,
): Promise<unknown | null> {
  try {
    const response = await fetcher(
      'https://client-api.xbloom.com/RecipeDetail.html',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'rebloomify/1.0 (+https://rebloomify.com)',
        },
        body: JSON.stringify({
          tableIdOfRSA: shareId,
          // Required by the endpoint; these are the values xBloom's own
          // public share page sends.
          interfaceVersion: 19700101,
          skey: 'testskey',
        }),
      },
    )
    if (!response.ok) return null
    return (await response.json()) as unknown
  } catch {
    return null
  }
}
