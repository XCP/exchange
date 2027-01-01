/** The page numbers worth showing: the ends, and the ones around where you are. Null is a gap. */
export function pageList(page: number, pages: number): (number | null)[] {
  const near = [1, page - 1, page, page + 1, pages]
  // Near an end, fill in the row so it does not change width as you step away from it.
  if (page <= 3) near.push(2, 3, 4)
  if (page >= pages - 2) near.push(pages - 1, pages - 2, pages - 3)
  const shown = [...new Set(near)].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b)
  return shown.flatMap((n, i) => {
    const skipped = i === 0 ? 0 : n - shown[i - 1] - 1
    // A gap of one takes as much room as the number it hides.
    return skipped === 0 ? [n] : skipped === 1 ? [n - 1, n] : [null, n]
  })
}
