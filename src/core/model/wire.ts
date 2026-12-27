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

/** One message of the in-game chat. Its text is a player's own words, not game data. */
export interface ChatMessage {
  /** Grows with every message, also across a server restart. */
  id: number
  from: string
  /** Written by an AI player. */
  ai: boolean
  /** ISO timestamp. */
  at: string
  text: string
}

/** The answer to `POST /api/chat`, and the `data:` payload of an `event: chat` frame. */
export interface ChatMessageResponse {
  apiVersion: number
  message: ChatMessage
}

export interface ChatResponse {
  apiVersion: number
  messages: ChatMessage[]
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
