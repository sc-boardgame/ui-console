// The two value-level helpers for reading a `PaymentWire`, and the one for building one.
//
// Pure, dependency-free, and deliberately tiny — they exist so that no consumer has to spell
// `payment.workers` (or reason about a payment that arrived in the pre-BW2 shape) for itself.
// `paymentEditor.ts` owns everything ABOUT a payment — what it costs, whether it force-mines, how
// to edit it; this module owns only the shape.
//
// See `../model/commands.ts`'s `PaymentWire` for the wire break these exist because of.

import type { PaymentWire, ResourceTokensWire, WorkerAssignmentsWire } from '../model/commands.js'

/** The empty payment — a real, submittable value, not a missing one: it is what a FREE purchase
 *  must send (`PurchaseBuildingOrModuleChoice`/`PurchaseTechnologyChoice` on a free design refuse
 *  anything else), and what every base-game payment's `tokens` half always is. */
export const EMPTY_PAYMENT: PaymentWire = { workers: [], tokens: [] }

/** Build a payment from its worker assignments, with no resource tokens unless given — the shape
 *  every composer in this codebase produces (neither frontend spends tokens; see
 *  `PaymentWire`'s own note). */
export function paymentOf(
  workers: WorkerAssignmentsWire,
  tokens: ResourceTokensWire = [],
): PaymentWire {
  return { workers, tokens }
}

/**
 * The worker → Resource-card assignments of a payment.
 *
 * ## The one transitional tolerance, and why it is not speculative
 *
 * A `PaymentWire` is `{workers, tokens}` as of the engine's BW2 refactor. This function ALSO
 * accepts the pre-BW2 shape — a bare `MapEntry[]` — and reads it as the worker half with no
 * tokens.
 *
 * That is not defensive programming against a hypothetical: the `server` repo has **not** absorbed
 * BW2 (its `CommandCodecRoundTripTest` still constructs commands from a bare
 * `Map<ResourceCardId,Integer>`, so it does not compile against the current engine), which means a
 * server built before that lands still emits the old shape. Without this, such a payload would
 * read as `undefined → []` and every cost derived from it would silently display as **zero** —
 * a wrong number presented as fact, which is the exact failure mode `technologyCostFor`'s
 * *"a false cost reads as fact"* rule exists to prevent.
 *
 * ⚠ Reading is tolerant; **writing is not**. {@link paymentOf} always emits the current shape,
 * because a submit has to pick one and the engine's contract is the one that is current. Delete
 * this tolerance once the server repo has absorbed BW2 and the deployed server is known to be past
 * it.
 */
export function workerAssignmentsOf(payment: PaymentWire | undefined): WorkerAssignmentsWire {
  if (!payment) return []
  if (Array.isArray(payment)) return payment as WorkerAssignmentsWire
  return payment.workers ?? []
}

/** The resource-token half of a payment. Always empty for a pre-BW2 payload and for every
 *  base-game one. */
export function resourceTokensOf(payment: PaymentWire | undefined): ResourceTokensWire {
  if (!payment || Array.isArray(payment)) return []
  return payment.tokens ?? []
}
