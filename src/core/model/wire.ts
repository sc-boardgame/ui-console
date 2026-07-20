// Response envelopes, per server/docs/api-reference.md §2–3. Every JSON response
// carries `"apiVersion": 1` (the catalog instead carries its own `schemaVersion`).

import type { RedactedEvent } from './events.js'
import type { Rejection } from './rejections.js'
import type { GameStatus, Meta, PlayerView, Ruleset } from './view.js'

export const API_VERSION = 1

export interface SeqEvent {
  seq: number
  event: RedactedEvent
}

export interface CommandOkResponse {
  apiVersion: number
  events: SeqEvent[]
}

export interface RejectionResponse {
  apiVersion: number
  rejection: Rejection
}

export interface ViewResponse {
  apiVersion: number
  seq: number
  view: PlayerView
}

export interface LegalCommandsResponse {
  apiVersion: number
  commands: unknown[]
}

export interface StatusResponse extends GameStatus {
  apiVersion: number
}

export interface MetaResponse extends Meta {
  apiVersion: number
}

/** The `data:` payload of one SSE delivery. */
export interface SseEnvelope {
  apiVersion: number
  seq: number
  event: RedactedEvent
}

/** The `data:` payload of the `event: bootstrap-required` control frame. */
export interface BootstrapRequiredPayload {
  apiVersion: number
  watermark: number
}

export interface BootstrapRequest {
  players?: string[]
  ruleset?: Ruleset
  seed?: number
  journalFile?: string
  resumeJournalFile?: string
  resumeSnapshotFile?: string
}

export interface BootstrapResponse {
  apiVersion: number
  gameId: string
  players: string[]
  seats: { player: string; token: string }[]
}

export interface SnapshotResponse {
  apiVersion: number
  watermark: number
  file: string
}
