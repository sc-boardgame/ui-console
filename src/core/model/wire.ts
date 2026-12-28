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

/** The time limits of a game, whole, as they were when the server sent them. Times count down from there. */
export interface Clocks {
  gameLeftMs: number | null
  timeUp: boolean
  /** `null` in a game without a turn timer. */
  turn: { seconds: number; maxExtensions: number; everyTurns: number; started: boolean } | null
  seats: SeatClock[]
  /** The vote about a seat whose player is gone. */
  vote: { player: string; leftMs: number; voters: string[]; voted: string[] } | null
  /** AIs that want to give up and need the consent of more than half of `voters`. Absent on older servers. */
  forfeitOffers?: { player: string; voters: string[]; voted: string[] }[]
}

export interface SeatClock {
  player: string
  /** `AI_COMING`: voted to an AI that hasn't taken over yet. `REMOVED`: voted out of the
   *  game. `FORFEITED`: gave up. */
  by: 'HUMAN' | 'AI' | 'AI_COMING' | 'REMOVED' | 'FORFEITED'
  /** `null` while the game doesn't wait for this seat. */
  leftMs: number | null
  limitMs: number
  extensions: number
  /** The server is making random moves for this seat. */
  random: boolean
  /** Turns in a row that ended that way, without a sign of the player. */
  strikes: number
}

/** The `data:` payload of an `event: clocks` frame. */
export interface ClocksPayload {
  apiVersion: number
  clocks: Clocks
}

export type SeatVote = 'AI' | 'REMOVE'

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
