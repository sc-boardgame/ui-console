// Typed transport-layer errors. Every failure the ServerClient can produce is one of
// these, so callers (session/tui) can `instanceof`-branch without parsing message text.
// See docs/agents/tasks/implementation.md §14 (error handling matrix) and
// server/docs/api-reference.md §2 (status codes).

import type { Rejection } from '../model/rejections.js'

/** Base class for every error thrown by `core/transport` and `core/sse`. */
export class TransportError extends Error {
  constructor(message: string) {
    super(message)
    this.name = new.target.name
  }
}

/** The request never reached the server (network failure, DNS, connection refused, …). */
export class ServerUnreachableError extends TransportError {
  readonly baseUrl: string

  constructor(baseUrl: string, cause?: unknown) {
    super(`cannot reach ${baseUrl} — is the server running?`)
    this.baseUrl = baseUrl
    if (cause !== undefined) this.cause = cause
  }
}

/** `401` — missing/invalid/unresolved bearer token. */
export class AuthError extends TransportError {
  constructor(message = 'token rejected for this call — check/refresh the seat token') {
    super(message)
  }
}

/** `403` — the command's `player` does not match the authenticated seat. */
export class ForbiddenError extends TransportError {
  constructor(message = "forbidden: command's player does not match your seat") {
    super(message)
  }
}

/** `400` — malformed/undecodable request body. Carries the raw response text. */
export class BadRequestError extends TransportError {
  readonly body: string

  constructor(body: string) {
    super(`bad request: server could not decode the request (${body})`)
    this.body = body
  }
}

/** Every JSON response must carry the expected `apiVersion`; a mismatch is a hard error. */
export class ApiVersionError extends TransportError {
  readonly expected: number
  readonly actual: number

  constructor(expected: number, actual: number) {
    super(`apiVersion mismatch: expected ${expected}, got ${actual}`)
    this.expected = expected
    this.actual = actual
  }
}

/** `422` — the command was well-formed but refused by engine rules. */
export class RejectionError extends TransportError {
  readonly rejection: Rejection

  constructor(rejection: Rejection) {
    super(`rejected: ${rejection['@kind']} (rule ${rejection.rule})`)
    this.rejection = rejection
  }
}

/** Any other non-2xx status not covered by a more specific error above. */
export class HttpStatusError extends TransportError {
  readonly status: number
  readonly body: string

  constructor(status: number, body: string) {
    super(`unexpected HTTP ${status}: ${body}`)
    this.status = status
    this.body = body
  }
}
