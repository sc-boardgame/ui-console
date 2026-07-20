// Minimal column aligner — no deps. Pads every column to the width of its widest cell so
// rows line up when printed with a monospace font. Ragged rows (fewer cells than the widest
// row) are treated as having empty cells for the missing columns.

/**
 * Pad each column of `rows` to the width of its widest cell, joining cells with `gap` spaces.
 * Returns one aligned string per input row (same length/order as `rows`).
 */
export function alignColumns(rows: string[][], gap = 2): string[] {
  if (rows.length === 0) return []
  const columnCount = Math.max(...rows.map((row) => row.length))
  const widths: number[] = Array.from({ length: columnCount }, () => 0)
  for (const row of rows) {
    for (let i = 0; i < columnCount; i++) {
      const cell = row[i] ?? ''
      if (cell.length > widths[i]!) widths[i] = cell.length
    }
  }
  const padding = ' '.repeat(Math.max(gap, 0))
  return rows.map((row) => {
    const cells: string[] = []
    for (let i = 0; i < columnCount; i++) {
      const cell = row[i] ?? ''
      // Don't pad the last column — trailing spaces are pointless.
      cells.push(i === columnCount - 1 ? cell : cell.padEnd(widths[i]!))
    }
    return cells.join(padding)
  })
}
