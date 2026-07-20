// Async print discipline (plan §8.1): SSE lines arriving while a prompt is open are
// queued and flushed after it closes; at the bare REPL prompt they print immediately,
// clearing and re-drawing the partially-typed input line instead of garbling it.

export class Printer {
  private queue: string[] = []
  private suspendDepth = 0
  private redrawPrompt: (() => void) | null = null
  private readonly out: NodeJS.WriteStream

  constructor(out: NodeJS.WriteStream = process.stdout) {
    this.out = out
  }

  /** Hook the active readline so an immediate print can re-render the input line. */
  setPromptRedraw(fn: (() => void) | null): void {
    this.redrawPrompt = fn
  }

  /** While suspended (an interactive prompt is open), lines queue instead of printing. */
  suspend(): void {
    this.suspendDepth++
  }

  resume(): void {
    this.suspendDepth = Math.max(0, this.suspendDepth - 1)
    if (this.suspendDepth === 0 && this.queue.length > 0) {
      const pending = this.queue
      this.queue = []
      this.out.write('── while you decided ──\n')
      for (const line of pending) this.out.write(`${line}\n`)
      this.redrawPrompt?.()
    }
  }

  println(line: string): void {
    if (this.suspendDepth > 0) {
      this.queue.push(line)
      return
    }
    if (this.out.isTTY) this.out.write('\x1b[2K\r')
    this.out.write(`${line}\n`)
    this.redrawPrompt?.()
  }

  /** Print many lines as one block. */
  printLines(lines: readonly string[]): void {
    for (const line of lines) this.println(line)
  }

  // ── full-screen (play mode) support — TTY only, no-ops when piped ──────────

  /** Switch to the terminal's alternate screen buffer (scrollback preserved underneath). */
  enterAltScreen(): void {
    if (this.out.isTTY) this.out.write('\x1b[?1049h\x1b[H')
  }

  /** Return to the normal buffer, restoring whatever was on screen before. */
  leaveAltScreen(): void {
    if (this.out.isTTY) this.out.write('\x1b[?1049l')
  }

  /** Clear the (alternate) screen and home the cursor — the per-frame redraw primitive. */
  clearScreen(): void {
    if (this.out.isTTY) this.out.write('\x1b[2J\x1b[H')
  }

  get isTTY(): boolean {
    return Boolean(this.out.isTTY)
  }

  /** Terminal height in rows (undefined when not a TTY). */
  get rows(): number | undefined {
    return this.out.rows
  }
}
