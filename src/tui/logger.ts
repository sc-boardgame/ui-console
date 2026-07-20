// JSONL audit logging (FR-7.3): `log file <path>` appends one line per received event and
// per submitted command; `log off` closes the stream. Off by default.

import { createWriteStream } from 'node:fs'
import type { RedactedEvent } from '../core/model/events.js'
import type { ReplContext } from './context.js'

export function startLog(ctx: ReplContext, path: string): void {
  stopLog(ctx)
  ctx.log.stream = createWriteStream(path, { flags: 'a', mode: 0o600 })
  ctx.log.path = path
}

export function stopLog(ctx: ReplContext): void {
  ctx.log.stream?.end()
  ctx.log.stream = undefined
  ctx.log.path = undefined
}

export function logEvent(ctx: ReplContext, seq: number, event: RedactedEvent): void {
  ctx.log.stream?.write(`${JSON.stringify({ ts: Date.now(), seq, event })}\n`)
}

export function logSent(ctx: ReplContext, sent: unknown): void {
  ctx.log.stream?.write(`${JSON.stringify({ ts: Date.now(), sent })}\n`)
}
