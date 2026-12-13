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
  iterationLabel,
  type Iteration,
  type RecipeDetail,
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
  /** Path of the page's one true address, e.g. `/recipes/abc`. */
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

/** What a recipe is called in a list: its name, then its coffee. */
const recipeTitle = (iteration: Iteration) =>
  `${iterationLabel(iteration)} for ${brewableLabel(iteration.coffee)}`

function iterationListHtml(iterations: Iteration[]): string {
  if (iterations.length === 0) return '<p>No recipes yet.</p>'
  return `<ul>${iterations
    .map((iteration) => {
      const rating =
        iteration.rating === null
          ? ''
          : `, rated ${formatRating(iteration.rating)} of 5`
      return (
        `<li>${link(`/recipes/${iteration.id}`, recipeTitle(iteration))} ` +
        escapeHtml(
          `by ${iteration.authorName} · ${recipeHeadline(iteration.recipe)} · ` +
            `${plural(iteration.brews, 'brew')}${rating}`,
        ) +
        '</li>'
      )
    })
    .join('')}</ul>`
}

/** A recipe: its settings, what it was based on and what was based on it. */
export function recipePage(detail: RecipeDetail): PageMeta {
  const { iteration, brewable, lineage, children } = detail
  const tea = isTea(iteration.recipe)
  const of = brewableLabel(brewable)
  const by = iteration.authorName
  const name = iterationLabel(iteration)
  const title = `${name} for ${of}`
  const generated = [
    `${tea ? 'Tea' : 'Coffee'} recipe for the xBloom Studio, for ${of}`,
    recipeHeadline(iteration.recipe),
    `By ${by}`,
  ].join('. ')
  const description = summarise(iteration.message || `${generated}.`)
  const about = [brewable.origin, brewable.process, brewable.varietal]
    .filter(Boolean)
    .join(' · ')
  const base = lineage.at(-2)

  const body = [
    `<h1>${escapeHtml(title)}</h1>`,
    `<p>${
      iteration.imported
        ? `As published on xBloom by ${escapeHtml(by)}`
        : iteration.ownerId
          ? `By ${link(`/users/${iteration.ownerId}`, by)}`
          : `By ${escapeHtml(by)}`
    }${about ? ` · ${escapeHtml(about)}` : ''}</p>`,
    `<p>${tea ? 'Tea' : 'Coffee'}: ${link(`/reblooms/${brewable.id}`, of)}</p>`,
    iteration.message ? `<p>${escapeHtml(iteration.message)}</p>` : '',
    `<h2>Recipe</h2>${recipeHtml(iteration.recipe)}`,
    base
      ? `<p>Based on ${link(`/recipes/${base.id}`, `${iterationLabel(base)} by ${base.authorName}`)}</p>`
      : '',
    children.length > 0
      ? `<h2>Recipes based on this one</h2>${iterationListHtml(children)}`
      : '',
    iteration.sourceUrl
      ? `<p>${link(iteration.sourceUrl, 'View the original on xBloom')}</p>`
      : '',
  ].join('')

  return {
    title: `${title} — xBloom ${tea ? 'tea ' : ''}recipe | ${SITE}`,
    description,
    path: `/recipes/${iteration.id}`,
    image: brewable.photoUrl,
    type: 'article',
    body,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'Recipe',
      name: title,
      description,
      author: { '@type': 'Person', name: by },
      datePublished: new Date(iteration.createdAt).toISOString(),
      recipeCategory: tea ? 'Tea' : 'Coffee',
      recipeIngredient: [
        `${iteration.recipe.doseG} g ${of}`,
        `${totalPourVolumeMl(iteration.recipe)} ml water`,
      ],
      recipeInstructions: iteration.recipe.pours.map((pour, index) => ({
        '@type': 'HowToStep',
        name: pourName(index, tea),
        text: describePour(pour, tea),
      })),
    },
  }
}

/** A coffee or tea with every recipe made for it. */
export function brewablePage(
  brewable: Brewable,
  iterations: Iteration[],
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
    image: brewable.photoUrl,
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
      `<h2>Recipes</h2>${iterationListHtml(iterations)}`,
    ].join(''),
  }
}

/** A person's public page. */
export function profilePage(
  user: Profile['user'],
  iterations: Iteration[],
): PageMeta {
  return {
    title: `${user.name} — xBloom recipes and brews | ${SITE}`,
    description: summarise(
      `${user.name} has shared ${plural(iterations.length, 'xBloom recipe')} on ${SITE}.`,
    ),
    // Their username's address is the one to index when they have one.
    path: profilePath(user),
    type: 'profile',
    body: `<h1>${escapeHtml(user.name)}</h1><h2>Recipes</h2>${iterationListHtml(iterations)}`,
  }
}

/** ReBlooms: the coffees, teas and recipes people have acted on. */
export function rebloomsPage(
  brewables: Brewable[],
  iterations: Iteration[],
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
      `<h2>Recipes</h2>${iterationListHtml(iterations)}`,
    ].join(''),
  }
}

/** What was brewed: the recipe's name and the coffee it is for. */
const brewedWhat = (brew: Brew) =>
  `${brew.recipeLabel} for ${brew.brewableLabel}`

/** "Alex brewed Recipe for Coffee", linked, with the rating and notes. */
function brewHtml(brew: Brew): string {
  return (
    `${link(`/users/${brew.userId}`, brew.userName)} brewed ` +
    link(`/recipes/${brew.iterationId}`, brewedWhat(brew)) +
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
  const what = brewedWhat(brew)
  return {
    title: `${brew.userName} brewed ${brew.brewableLabel} | ${SITE}`,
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
      `<h1>${escapeHtml(`${brew.userName} brewed ${brew.brewableLabel}`)}</h1>`,
      `<p>${brewHtml(brew)}</p>`,
      `<p>${escapeHtml(brew.headline)}</p>`,
      `<p>${link(`/reblooms/${brew.brewableId}`, brew.brewableLabel)}</p>`,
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
