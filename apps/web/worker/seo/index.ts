import { profilePath } from '@rebloomify/core'
import {
  getRecipeDetail,
  listIterationsForBrewable,
  listIterationsForUser,
  redirectedBranch,
  searchIterations,
} from '../recipes/store'
import {
  getBrewable,
  redirectedBrewableId,
  searchBrewables,
} from '../brewables/store'
import { getBrew, getPublicUser, listComments, listFeed } from '../brews/store'
import {
  brewPage,
  brewablePage,
  feedPage,
  notFoundPage,
  privatePage,
  profilePage,
  recipePage,
  rebloomsPage,
  type PageMeta,
} from './pages'

export const SITE_ORIGIN = 'https://rebloomify.com'

/** Pages about the signed-in person, or tools with nothing to index. */
const PRIVATE =
  /^\/(me|settings|new|compare|remix(\/.*)?|recipes\/entry\/[^/]+)\/?$/

/**
 * What to put into the page at this address before sending it, or null to
 * send the app as it is (the home page and anything unknown).
 */
export async function pageFor(
  db: D1Database,
  pathname: string,
): Promise<PageMeta | null> {
  if (PRIVATE.test(pathname)) return privatePage(pathname)
  if (/^\/reblooms\/?$/.test(pathname)) {
    const [brewables, iterations] = await Promise.all([
      searchBrewables(db, '', 100),
      searchIterations(db, '', 100),
    ])
    return rebloomsPage(brewables, iterations)
  }
  if (/^\/feed\/?$/.test(pathname)) {
    const { brews } = await listFeed(db, {
      scope: 'everyone',
      viewerId: null,
      limit: 50,
    })
    return feedPage(brews)
  }
  const match =
    /^\/(recipes|branches|reblooms|users|u|brews)\/([^/]+)\/?$/.exec(pathname)
  if (!match) return null
  const [, kind, rawId] = match
  const id = decodeURIComponent(rawId!)
  if (kind === 'recipes') {
    const detail = await getRecipeDetail(db, id, null)
    return detail ? recipePage(detail) : notFoundPage(pathname, 'recipe')
  }
  if (kind === 'branches') {
    // Recipe pages from before every iteration had a page of its own.
    const moved = await redirectedBranch(db, id)
    return moved
      ? { ...privatePage(pathname), redirect: `/recipes/${moved}` }
      : notFoundPage(pathname, 'recipe')
  }
  if (kind === 'brews') {
    const brew = await getBrew(db, id)
    return brew
      ? brewPage(brew, await listComments(db, id))
      : notFoundPage(pathname, 'brew')
  }
  if (kind === 'reblooms') {
    const brewable = await getBrewable(db, id)
    if (!brewable) {
      // A coffee merged into another has moved to that one's address.
      const moved = await redirectedBrewableId(db, id)
      return moved
        ? { ...privatePage(pathname), redirect: `/reblooms/${moved}` }
        : notFoundPage(pathname, 'coffee')
    }
    return brewablePage(brewable, await listIterationsForBrewable(db, id))
  }
  const user = await getPublicUser(db, id)
  if (!user) return notFoundPage(pathname, 'person')
  return profilePage(user, await listIterationsForUser(db, user.id))
}

const absolute = (pathOrUrl: string) =>
  /^https?:/.test(pathOrUrl) ? pathOrUrl : `${SITE_ORIGIN}${pathOrUrl}`

/**
 * Rewrite the app's HTML with a page's title, summary, link-preview tags
 * and content. The content goes inside the app's root element, which the
 * app replaces as soon as it starts, so people see the app and anything
 * that does not run scripts sees the content.
 */
export function applyPage(html: Response, page: PageMeta): Response {
  const url = absolute(page.path)
  const set = (content: string) => ({
    element(element: Element) {
      element.setAttribute('content', content)
    },
  })
  const drop = {
    element(element: Element) {
      element.remove()
    },
  }
  // The site's own picture has a size and description; a recipe's does not.
  const image = page.image ? absolute(page.image) : null
  let rewriter = new HTMLRewriter()
    .on('title', {
      element(element) {
        element.setInnerContent(page.title)
      },
    })
    .on('link[rel="canonical"]', {
      element(element) {
        element.setAttribute('href', url)
      },
    })
    .on('meta[property="og:url"]', set(url))
    .on('meta[property="og:type"]', set(page.type ?? 'website'))
    .on('meta[property="og:title"]', set(page.title))
    .on('meta[name="twitter:title"]', set(page.title))
    .on('head', {
      element(element) {
        if (page.noindex) {
          element.append('<meta name="robots" content="noindex" />', {
            html: true,
          })
        }
        if (page.jsonLd) {
          // "<" is escaped so the data cannot end the script element.
          const json = JSON.stringify(page.jsonLd).replace(/</g, '\\u003c')
          element.append(
            `<script type="application/ld+json">${json}</script>`,
            { html: true },
          )
        }
      },
    })
  if (page.description) {
    rewriter = rewriter
      .on('meta[name="description"]', set(page.description))
      .on('meta[property="og:description"]', set(page.description))
      .on('meta[name="twitter:description"]', set(page.description))
  }
  if (image) {
    rewriter = rewriter
      .on('meta[property="og:image"]', set(image))
      .on('meta[name="twitter:image"]', set(image))
      .on('meta[property="og:image:type"]', drop)
      .on('meta[property="og:image:width"]', drop)
      .on('meta[property="og:image:height"]', drop)
      .on('meta[property="og:image:alt"]', set(page.title))
  }
  if (page.body) {
    rewriter = rewriter.on('div#root', {
      element(element) {
        element.setInnerContent(`<main>${page.body}</main>`, { html: true })
      },
    })
  }
  const rewritten = rewriter.transform(html)
  const headers = new Headers(rewritten.headers)
  // The same file is sent with different content for every address, so its
  // own validators must not be used to answer "has this page changed?".
  headers.delete('ETag')
  headers.delete('Last-Modified')
  headers.set('Cache-Control', 'no-cache')
  return new Response(rewritten.body, {
    status: page.status ?? rewritten.status,
    headers,
  })
}

export const ROBOTS = `User-agent: *
Allow: /
Allow: /api/media/
Disallow: /api/

Sitemap: ${SITE_ORIGIN}/sitemap.xml
`

/** Every public page, for search engines to find. */
export async function sitemap(db: D1Database): Promise<string> {
  const [recipes, brewables, users] = await db.batch<{
    id: string
    username?: string | null
    changed: number | null
  }>([
    db.prepare(
      'SELECT id, updated_at AS changed FROM iterations ORDER BY updated_at DESC LIMIT 20000',
    ),
    db.prepare(
      'SELECT id, updated_at AS changed FROM brewables ORDER BY updated_at DESC LIMIT 10000',
    ),
    db.prepare(
      `SELECT i.author_id AS id, u.username AS username,
         max(i.updated_at) AS changed
       FROM iterations i JOIN users u ON u.id = i.author_id
       GROUP BY i.author_id LIMIT 10000`,
    ),
  ])
  const entry = (path: string, changed?: number | null) =>
    `<url><loc>${SITE_ORIGIN}${path}</loc>${
      changed
        ? `<lastmod>${new Date(changed).toISOString().slice(0, 10)}</lastmod>`
        : ''
    }</url>`
  // Ids are ULIDs and usernames are plain letters, numbers, hyphens and
  // underscores, so neither needs escaping in a URL or in XML.
  const safe = (row: { id: string }) => /^[0-9A-Za-z_-]+$/.test(row.id)
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    entry('/'),
    entry('/reblooms'),
    entry('/feed'),
    ...brewables!.results
      .filter(safe)
      .map((row) => entry(`/reblooms/${row.id}`, row.changed)),
    ...recipes!.results
      .filter(safe)
      .map((row) => entry(`/recipes/${row.id}`, row.changed)),
    ...users!.results
      .filter(safe)
      .map((row) => entry(profilePath(row), row.changed)),
    '</urlset>',
  ].join('\n')
}
