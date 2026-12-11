import { MAX_TAG_FILTERS, parseTagList } from '@rebloomify/core'

export type TagMode = 'include' | 'exclude'

export interface TagFilters {
  /** Query-string form: comma-separated. */
  tags: string
  notTags: string
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/**
 * Add a tag as an include or exclude filter. A tag is only ever in one
 * list, so setting it moves it if it was in the other.
 */
export function setTag(
  current: Partial<TagFilters>,
  tag: string,
  mode: TagMode,
): TagFilters {
  const name = tag.trim().replaceAll(',', ' ')
  const without = (list: string | undefined) =>
    parseTagList(list).filter((item) => !same(item, name))
  const include = without(current.tags)
  const exclude = without(current.notTags)
  if (name) (mode === 'include' ? include : exclude).push(name)
  return {
    tags: include.slice(-MAX_TAG_FILTERS).join(','),
    notTags: exclude.slice(-MAX_TAG_FILTERS).join(','),
  }
}

export function removeTag(
  current: Partial<TagFilters>,
  tag: string,
): TagFilters {
  const without = (list: string | undefined) =>
    parseTagList(list)
      .filter((item) => !same(item, tag))
      .join(',')
  return { tags: without(current.tags), notTags: without(current.notTags) }
}
