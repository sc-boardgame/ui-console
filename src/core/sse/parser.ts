// Pure incremental SSE frame parser (bytes/text → frames), per the subset of the SSE
// wire format the server uses (server/docs/api-reference.md §3): `id: <seq>` +
// `data: <json>` deliveries, and the `event: bootstrap-required` control frame. Lines are
// separated by `\n`, tolerating `\r\n` and lone `\r`; `field: value` with one optional
// leading space stripped; `data` lines with the same frame join with `\n`; `:` prefixes a
// comment; an empty line dispatches the pending frame only if a `data` field was seen.
// No throws — malformed/unknown input degrades to being ignored, never crashes the stream.

export interface SseFrame {
  id?: string
  event?: string
  data: string
}

export class SseParser {
  private readonly decoder = new TextDecoder()
  /** Text decoded/accumulated since the last fully-consumed line boundary. */
  private buffer = ''
  /** True when the previously buffered chunk ended in a bare `\r` we can't yet classify
   * as a lone CR terminator or the first half of `\r\n` — resolved by the next feed(). */
  private pendingCR = false

  private pendingId: string | undefined
  private pendingEvent: string | undefined
  private pendingData: string[] = []
  private sawData = false

  /** Feed the next chunk (bytes or already-decoded text); returns any frames completed. */
  feed(chunk: Uint8Array | string): SseFrame[] {
    let incoming = typeof chunk === 'string' ? chunk : this.decoder.decode(chunk, { stream: true })

    if (this.pendingCR) {
      this.pendingCR = false
      if (incoming.startsWith('\n')) incoming = incoming.slice(1)
    }

    this.buffer += incoming

    const frames: SseFrame[] = []
    let lineStart = 0
    let i = 0
    while (i < this.buffer.length) {
      const code = this.buffer.charCodeAt(i)
      if (code === 13 /* \r */) {
        // A line's content never depends on whether its terminator turns out to be a
        // lone `\r` or the first half of `\r\n` — consume it right away. Only *where the
        // next line starts* is ambiguous when this `\r` is the last buffered character.
        this.consumeLine(this.buffer.slice(lineStart, i), frames)
        if (i + 1 < this.buffer.length) {
          i += this.buffer.charCodeAt(i + 1) === 10 /* \n */ ? 2 : 1
          lineStart = i
          continue
        }
        // Trailing `\r` with nothing after it yet — could be the start of `\r\n` split
        // across a chunk boundary. The line is already consumed; just remember to swallow
        // a leading `\n` on the next feed() if it arrives.
        this.pendingCR = true
        lineStart = i + 1
        break
      } else if (code === 10 /* \n */) {
        this.consumeLine(this.buffer.slice(lineStart, i), frames)
        i += 1
        lineStart = i
        continue
      }
      i += 1
    }
    this.buffer = this.buffer.slice(lineStart)
    return frames
  }

  private consumeLine(line: string, frames: SseFrame[]): void {
    if (line === '') {
      if (this.sawData) {
        const frame: SseFrame = { data: this.pendingData.join('\n') }
        if (this.pendingId !== undefined) frame.id = this.pendingId
        if (this.pendingEvent !== undefined) frame.event = this.pendingEvent
        frames.push(frame)
      }
      this.resetPending()
      return
    }
    if (line.startsWith(':')) return // comment line — ignored

    const colonIdx = line.indexOf(':')
    let field: string
    let value: string
    if (colonIdx === -1) {
      field = line
      value = ''
    } else {
      field = line.slice(0, colonIdx)
      value = line.slice(colonIdx + 1)
      if (value.startsWith(' ')) value = value.slice(1)
    }

    switch (field) {
      case 'id':
        this.pendingId = value
        break
      case 'event':
        this.pendingEvent = value
        break
      case 'data':
        this.pendingData.push(value)
        this.sawData = true
        break
      default:
        // Unrecognized field name — ignored per spec.
        break
    }
  }

  private resetPending(): void {
    this.pendingId = undefined
    this.pendingEvent = undefined
    this.pendingData = []
    this.sawData = false
  }
}
