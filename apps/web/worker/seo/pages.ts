import {
  brewableLabel,
  CUP_TYPE_LABELS,
  describePour,
  formatRating,
  isTea,
  MACHINE_LABELS,
  pourName,
  profilePath,
  recipeHeadline,
  totalPourVolumeMl,
  type BranchDetail,
  type BranchSummary,
  type Brew,
  type BrewComment,
  type Brewable,
  type Profile,
  type Recipe,
} from '@rebloomify/core'

/**
 * What the Worker puts into the page before sending it, so that search
 * engines and link previews (which do not run the app) see the real title,
 * summary and content of a recipe, coffee or profile. The app replaces
 * `body` with itself as soon as it starts.
 */
export interface PageMeta {
  title: string
  description: string
  /** Path of the page's one true address, e.g. `/branches/abc`. */
  path: string
  /** Path or URL of a picture for link previews; the site's own if absent. */
  image?: string | null
  type?: 'website' | 'article' | 'profile'
  /** HTML for the page content. Everything in it must already be escaped. */
  body: string
  /** schema.org description of the page, for search engines. */
  jsonLd?: Record<string, unknown>
  status?: 200 | 404
  /** Ask search engines to leave the page out. */
  noindex?: boolean
  /** Send the browser to this path instead (the page has moved for good). */
  redirect?: string
}

const SITE = 'ReBloomify'

export const escapeHtml = (text: string): string =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

/** Cut to a length that fits a search result, at a word where possible. */
export function summarise(text: string, max = 160): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length <= max) return flat
  const cut = flat.slice(0, max - 1)
  const space = cut.lastIndexOf(' ')
  return `${space > max / 2 ? cut.slice(0, space) : cut}…`
}

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? '' : 's'}`

const link = (href: string, text: string) =>
  `<a href="${escapeHtml(href)}">${escapeHtml(text)}</a>`

function recipeHtml(recipe: Recipe): string {
  const tea = isTea(recipe)
  const facts: [string, string][] = [
    ['Machine', MACHINE_LABELS[recipe.machine]],
    ['Brewer', CUP_TYPE_LABELS[recipe.cupType]],
    [tea ? 'Tea' : 'Dose', `${recipe.doseG} g`],
    ['Ratio', `1:${recipe.ratio}`],
    [
      'Grind',
      recipe.grindSize === null ? 'Off (pre-ground)' : `${recipe.grindSize}`,
    ],
    ['Water', `${totalPourVolumeMl(recipe)} ml`],
    ...(recipe.bypass
      ? ([['Bypass', `${recipe.bypass.volumeMl} ml`]] as [string, string][])
      : []),
  ]
  return (
    `<dl>${facts
      .map(
        ([name, value]) =>
          `<dt>${escapeHtml(name)}</dt><dd>${escapeHtml(value)}</dd>`,
      )
      .join('')}</dl>` +
    `<ol>${recipe.pours
      .map(
        (pour, index) =>
          `<li>${escapeHtml(`${pourName(index, tea)}: ${describePour(pour, tea)}`)}</li>`,
      )
      .join('')}</ol>`
  )
}

function branchListHtml(branches: BranchSummary[]): string {
  if (branches.length === 0) return '<p>No recipes yet.</p>'
  return `<ul>${branches
    .map((branch) => {
      const rating =
        branch.rating === null
          ? ''
          : `, rated ${formatRating(branch.rating)} of 5`
      return (
        `<li>${link(`/branches/${branch.id}`, branch.title)} ` +
        escapeHtml(
          `${branch.ownerName ? `by ${branch.ownerName}` : 'from xBloom'} · ` +
            `${plural(branch.iterationCount, 'iteration')}, ` +
            `${plural(branch.brews, 'brew')}${rating}`,
        ) +
        '</li>'
      )
    })
    .join('')}</ul>`
}

/** A recipe (branch): its details, its latest iteration and its history. */
export function branchPage(branch: BranchDetail): PageMeta {
  const latest = branch.iterations.at(-1)
  const tea = latest ? isTea(latest.recipe) : false
  const { coffee } = branch
  const of = coffee.name
    ? brewableLabel({ name: coffee.name, roaster: coffee.roaster ?? null })
    : null
  const by = branch.ownerName ?? latest?.authorName ?? 'xBloom'
  const generated = [
    `${tea ? 'Tea' : 'Coffee'} recipe for the xBloom Studio${of ? `, for ${of}` : ''}`,
    latest ? recipeHeadline(latest.recipe) : null,
    `By ${by}`,
  ]
    .filter(Boolean)
    .join('. ')
  const description = summarise(branch.description || `${generated}.`)
  const about = [coffee.origin, coffee.process, coffee.varietal]
    .filter(Boolean)
    .join(' · ')

  const body = [
    `<h1>${escapeHtml(branch.title)}</h1>`,
    `<p>${
      branch.ownerId
        ? `By ${link(`/users/${branch.ownerId}`, branch.ownerName ?? 'someone')}`
        : `As published on xBloom by ${escapeHtml(by)}`
    }${about ? ` · ${escapeHtml(about)}` : ''}</p>`,
    of
      ? `<p>${tea ? 'Tea' : 'Coffee'}: ${
          branch.brewableId
            ? link(`/reblooms/${branch.brewableId}`, of)
            : escapeHtml(of)
        }</p>`
      : '',
    branch.description ? `<p>${escapeHtml(branch.description)}</p>` : '',
    latest
      ? `<h2>Recipe (iteration ${branch.iterations.length})</h2>${recipeHtml(latest.recipe)}`
      : '',
    branch.iterations.length > 1
      ? `<h2>Iterations</h2><ol>${branch.iterations
          .map(
            (item) =>
              `<li>${escapeHtml(
                `${item.authorName}: ${item.message || recipeHeadline(item.recipe)}`,
              )}</li>`,
          )
          .join('')}</ol>`
      : '',
    branch.forkedFrom
      ? `<p>Forked from ${link(`/branches/${branch.forkedFrom.branchId}`, branch.forkedFrom.branchTitle)}</p>`
      : '',
    branch.forks.length > 0
      ? `<h2>Remixes of this recipe</h2>${branchListHtml(branch.forks)}`
      : '',
    branch.sourceUrl
      ? `<p>${link(branch.sourceUrl, 'View the original on xBloom')}</p>`
      : '',
  ].join('')

  return {
    title: `${branch.title} — xBloom ${tea ? 'tea ' : ''}recipe | ${SITE}`,
    description,
    path: `/branches/${branch.id}`,
    image: branch.photoUrl,
    type: 'article',
    body,
    ...(latest
      ? {
          jsonLd: {
            '@context': 'https://schema.org',
            '@type': 'Recipe',
            name: branch.title,
            description,
            author: { '@type': 'Person', name: by },
            datePublished: new Date(latest.createdAt).toISOString(),
            recipeCategory: tea ? 'Tea' : 'Coffee',
            recipeIngredient: [
              `${latest.recipe.doseG} g ${of ?? (tea ? 'tea' : 'coffee')}`,
              `${totalPourVolumeMl(latest.recipe)} ml water`,
            ],
            recipeInstructions: latest.recipe.pours.map((pour, index) => ({
              '@type': 'HowToStep',
              name: pourName(index, tea),
              text: describePour(pour, tea),
            })),
          },
        }
      : {}),
  }
}

/** A coffee or tea with every recipe made for it. */
export function brewablePage(
  brewable: Brewable,
  branches: BranchSummary[],
): PageMeta {
  const label = brewableLabel(brewable)
  const tea = brewable.kind === 'tea'
  const facts = [brewable.origin, brewable.process, brewable.varietal]
    .filter(Boolean)
    .join(' · ')
  const rating =
    brewable.rating === null
      ? ''
      : `, rated ${formatRating(brewable.rating)} of 5`
  const counts = `${plural(brewable.recipes, 'recipe')} and ${plural(brewable.brews, 'brew')}${rating}`
  return {
    title: `${label} — xBloom ${tea ? 'tea ' : ''}recipes | ${SITE}`,
    description: summarise(
      `xBloom Studio recipes for ${label}${facts ? ` (${facts})` : ''}: ${counts}. Compare them, brew them and make your own.`,
    ),
    path: `/reblooms/${brewable.id}`,
    body: [
      `<h1>${escapeHtml(brewable.name)}</h1>`,
      brewable.roaster || brewable.roasterRegion
        ? `<p>${tea ? 'From' : 'Roasted by'} ${escapeHtml(
            [brewable.roaster, brewable.roasterRegion]
              .filter(Boolean)
              .join(' · '),
          )}</p>`
        : '',
      facts ? `<p>${escapeHtml(facts)}</p>` : '',
      `<p>${escapeHtml(counts)}</p>`,
      `<h2>Recipes</h2>${branchListHtml(branches)}`,
    ].join(''),
  }
}

/** A person's public page. */
export function profilePage(
  user: Profile['user'],
  branches: BranchSummary[],
): PageMeta {
  return {
    title: `${user.name} — xBloom recipes and brews | ${SITE}`,
    description: summarise(
      `${user.name} has shared ${plural(branches.length, 'xBloom recipe')} on ${SITE}.`,
    ),
    // Their username's address is the one to index when they have one.
    path: profilePath(user),
    type: 'profile',
    body: `<h1>${escapeHtml(user.name)}</h1><h2>Recipes</h2>${branchListHtml(branches)}`,
  }
}

/** ReBlooms: the coffees, teas and recipes people have acted on. */
export function rebloomsPage(
  brewables: Brewable[],
  branches: BranchSummary[],
): PageMeta {
  return {
    title: `ReBlooms — coffees, teas and recipes for xBloom | ${SITE}`,
    description:
      'The coffees and teas xBloom owners have saved, brewed or remixed a recipe for, and the recipes themselves.',
    path: '/reblooms',
    body: [
      '<h1>ReBlooms</h1>',
      '<h2>Coffees and teas</h2>',
      brewables.length === 0
        ? '<p>None yet.</p>'
        : `<ul>${brewables
            .map(
              (brewable) =>
                `<li>${link(`/reblooms/${brewable.id}`, brewableLabel(brewable))} ${escapeHtml(
                  plural(brewable.recipes, 'recipe'),
                )}</li>`,
            )
            .join('')}</ul>`,
      `<h2>Recipes</h2>${branchListHtml(branches)}`,
    ].join(''),
  }
}

/** "Alex brewed Recipe (iteration 2)", linked, with the rating and notes. */
function brewHtml(brew: Brew): string {
  return (
    `${link(`/users/${brew.userId}`, brew.userName)} brewed ` +
    link(
      `/branches/${brew.branchId}`,
      `${brew.branchTitle} (iteration ${brew.number})`,
    ) +
    escapeHtml(
      [
        brew.rating === null ? '' : `, rated ${brew.rating} of 5`,
        brew.notes ? `: ${brew.notes}` : '',
      ].join(''),
    )
  )
}

/** One brew: who brewed what, how it went, and what people said. */
export function brewPage(brew: Brew, comments: BrewComment[]): PageMeta {
  const what = `${brew.branchTitle} (iteration ${brew.number})`
  return {
    title: `${brew.userName} brewed ${brew.branchTitle} | ${SITE}`,
    description: summarise(
      [
        `${brew.userName} brewed ${what}`,
        brew.rating === null ? '' : `, rated ${brew.rating} of 5`,
        `. ${brew.headline}.`,
        brew.notes ? ` ${brew.notes}` : '',
      ].join(''),
    ),
    path: `/brews/${brew.id}`,
    image: brew.photoUrl,
    type: 'article',
    body: [
      `<h1>${escapeHtml(`${brew.userName} brewed ${brew.branchTitle}`)}</h1>`,
      `<p>${brewHtml(brew)}</p>`,
      `<p>${escapeHtml(brew.headline)}</p>`,
      brew.brewableId && brew.brewableLabel
        ? `<p>${link(`/reblooms/${brew.brewableId}`, brew.brewableLabel)}</p>`
        : '',
      comments.length === 0
        ? ''
        : `<h2>Comments</h2><ul>${comments
            .map(
              (comment) =>
                `<li>${escapeHtml(`${comment.userName}: ${comment.body}`)}</li>`,
            )
            .join('')}</ul>`,
    ].join(''),
  }
}

/** The feed: the latest brews. */
export function feedPage(brews: Brew[]): PageMeta {
  return {
    title: `Feed — what xBloom owners are brewing | ${SITE}`,
    description:
      'The latest brews logged by xBloom owners: the recipe, the rating and tasting notes. Brew the same recipe or remix it.',
    path: '/feed',
    body:
      '<h1>Feed</h1>' +
      (brews.length === 0
        ? '<p>Nobody has logged a brew yet.</p>'
        : `<ul>${brews.map((brew) => `<li>${brewHtml(brew)}</li>`).join('')}</ul>`),
  }
}

/** A recipe, coffee or person that does not exist. */
export function notFoundPage(path: string, what: string): PageMeta {
  return {
    title: `Not found | ${SITE}`,
    description: `That ${what} could not be found on ${SITE}.`,
    path,
    body: `<h1>Not found</h1><p>That ${escapeHtml(what)} could not be found.</p><p>${link('/', 'Search xBloom recipes')}</p>`,
    status: 404,
    noindex: true,
  }
}

/** A page that is personal or has nothing for a search engine. */
export function privatePage(path: string): PageMeta {
  return {
    title: `${SITE} — recipes for xBloom coffee machines`,
    description: '',
    path,
    body: '',
    noindex: true,
  }
}
