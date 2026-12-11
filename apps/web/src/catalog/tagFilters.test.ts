import { describe, expect, it } from 'vitest'
import { removeTag, setTag } from './tagFilters'

describe('setTag', () => {
  it('adds include and exclude tags', () => {
    const included = setTag({}, 'Ethiopia', 'include')
    expect(included).toEqual({ tags: 'Ethiopia', notTags: '' })
    expect(setTag(included, 'Honey', 'exclude')).toEqual({
      tags: 'Ethiopia',
      notTags: 'Honey',
    })
  })

  it('moves a tag between lists instead of duplicating it', () => {
    expect(
      setTag({ tags: 'Ethiopia,Washed', notTags: '' }, 'ethiopia', 'exclude'),
    ).toEqual({ tags: 'Washed', notTags: 'ethiopia' })
  })

  it('ignores blank input and keeps commas out of tags', () => {
    expect(setTag({ tags: 'Kenya' }, '  ', 'include')).toEqual({
      tags: 'Kenya',
      notTags: '',
    })
    expect(setTag({}, 'a,b', 'include').tags).toBe('a b')
  })
})

describe('removeTag', () => {
  it('removes a tag from whichever list holds it', () => {
    expect(
      removeTag({ tags: 'Kenya,Washed', notTags: 'Honey' }, 'honey'),
    ).toEqual({ tags: 'Kenya,Washed', notTags: '' })
    expect(
      removeTag({ tags: 'Kenya,Washed', notTags: 'Honey' }, 'Kenya'),
    ).toEqual({ tags: 'Washed', notTags: 'Honey' })
  })
})
