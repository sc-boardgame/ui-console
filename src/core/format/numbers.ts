const GROUPED = new Intl.NumberFormat('en-US')

/** `3,412` — thousands grouping pinned to one locale, so output is the same on every host. */
export function groupThousands(n: number): string {
  return GROUPED.format(n)
}
