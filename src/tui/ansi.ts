// Terminal coloring — the ONLY place ANSI escapes are produced. Core formatters return
// plain strings; this module decorates them. picocolors honors NO_COLOR / non-TTY.

import pc from 'picocolors'

let enabled = true

export function setColorEnabled(on: boolean): void {
  enabled = on
}

function apply(fn: (s: string) => string, s: string): string {
  return enabled ? fn(s) : s
}

export const dim = (s: string) => apply(pc.dim, s)
export const bold = (s: string) => apply(pc.bold, s)
export const red = (s: string) => apply(pc.red, s)
export const green = (s: string) => apply(pc.green, s)
export const yellow = (s: string) => apply(pc.yellow, s)
export const cyan = (s: string) => apply(pc.cyan, s)

/** Stable per-seat colors, assigned in join order (plan §8). */
const PLAYER_PALETTE = [pc.cyan, pc.magenta, pc.yellow, pc.green, pc.blue, pc.red]
const assigned = new Map<string, (s: string) => string>()

export function playerColor(player: string): (s: string) => string {
  let fn = assigned.get(player)
  if (!fn) {
    fn = PLAYER_PALETTE[assigned.size % PLAYER_PALETTE.length]!
    assigned.set(player, fn)
  }
  const chosen = fn
  return (s: string) => apply(chosen, s)
}

export function colorPlayer(player: string): string {
  return playerColor(player)(player)
}
