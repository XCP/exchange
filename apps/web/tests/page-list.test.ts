import { describe, expect, it } from 'vitest'
import { pageList } from '@/lib/page-list'

describe('pageList', () => {
  it('shows every page when there are few', () => {
    expect(pageList(1, 1)).toEqual([1])
    expect(pageList(2, 5)).toEqual([1, 2, 3, 4, 5])
  })

  it('keeps both ends in reach from anywhere', () => {
    expect(pageList(1, 667)).toEqual([1, 2, 3, 4, null, 667])
    expect(pageList(300, 667)).toEqual([1, null, 299, 300, 301, null, 667])
    expect(pageList(667, 667)).toEqual([1, null, 664, 665, 666, 667])
  })

  it('names a page rather than hide just one', () => {
    expect(pageList(4, 20)).toEqual([1, 2, 3, 4, 5, null, 20])
  })

  it('never repeats a page or leaves the range', () => {
    for (let pages = 1; pages < 15; pages++) for (let page = 1; page <= pages; page++) {
      const shown = pageList(page, pages).filter((n) => n !== null)
      expect(shown).toContain(page)
      expect(new Set(shown).size).toBe(shown.length)
      expect(shown.every((n) => n >= 1 && n <= pages)).toBe(true)
    }
  })
})
