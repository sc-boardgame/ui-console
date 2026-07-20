// Per-seat ring buffer of received redacted events. Both delivery paths (the POST
// /api/commands response body and the SSE feed) insert here; global `seq` order makes
// duplicate suppression a simple watermark comparison.

import type { RedactedEvent } from '../model/events.js'

export interface LoggedEvent {
  seq: number
  event: RedactedEvent
  receivedAt: number
}

export class EventLog {
  private readonly capacity: number
  private items: LoggedEvent[] = []
  private maxSeq: number | undefined

  constructor(capacity = 1000) {
    this.capacity = capacity
  }

  /** Insert one event; returns false (and does nothing) when `seq` was already seen. */
  add(seq: number, event: RedactedEvent): boolean {
    if (this.maxSeq !== undefined && seq <= this.maxSeq) return false
    this.maxSeq = seq
    this.items.push({ seq, event, receivedAt: Date.now() })
    if (this.items.length > this.capacity) this.items.splice(0, this.items.length - this.capacity)
    return true
  }

  list(): readonly LoggedEvent[] {
    return this.items
  }

  /** The newest inserted seq (the duplicate-suppression watermark). */
  get lastSeq(): number | undefined {
    return this.maxSeq
  }
}
