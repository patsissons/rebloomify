// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { likeLiteral } from './search'

describe('likeLiteral', () => {
  it('escapes LIKE wildcards and the escape character', () => {
    expect(likeLiteral('100%_sure!')).toBe('100!%!_sure!!')
  })

  it('leaves ordinary text alone', () => {
    expect(likeLiteral('red apple')).toBe('red apple')
  })
})
