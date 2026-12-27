import { describe, expect, it } from 'vitest'
import { moveItem } from '../../src/components/useReorder'

describe('moveItem', () => {
  const list = ['a', 'b', 'c', 'd']

  it('moves an item later or earlier and keeps the rest in order', () => {
    expect(moveItem(list, 0, 2)).toEqual(['b', 'c', 'a', 'd'])
    expect(moveItem(list, 3, 0)).toEqual(['d', 'a', 'b', 'c'])
  })

  it('leaves the list it was given alone', () => {
    moveItem(list, 0, 3)
    expect(list).toEqual(['a', 'b', 'c', 'd'])
  })
})
