/**
 * payment.test.ts — the payment SHAPE helpers, and the wire break they exist for.
 *
 * `PaymentWire` was `MapEntry<ResourceCardId, number>[]` until the engine's BW2 milestone replaced
 * every command's bare `Map<ResourceCardId,Integer>` with an `engine.command.Payment(workers,
 * tokens)` record. The server's codec is a generic reflection pass, so that record encodes as an
 * OBJECT and `IdCodec.decodeRecordObject` refuses anything else — a bare array is now a
 * `DecodeError`, i.e. HTTP 400 on submit. This package had not been updated.
 *
 * What this file pins:
 *  - the composed shape is an object with BOTH halves, never an array (the submit-blocking fact);
 *  - the readers agree with the composer;
 *  - the one transitional tolerance — a pre-BW2 bare array still reads as the worker half — and,
 *    equally, that it is READ-only: nothing here ever writes that shape back.
 */
import { describe, expect, it } from 'vitest'
import type { PaymentWire } from '../model/commands.js'
import type { ResourceCardId } from '../model/ids.js'
import { EMPTY_PAYMENT, paymentOf, resourceTokensOf, workerAssignmentsOf } from './payment.js'

const AREA: ResourceCardId = { '@kind': 'AreaResourceCardId', planet: 'char', areaIndex: 0 }
const PERM: ResourceCardId = { '@kind': 'PermanentResourceId', owner: 'raynor', index: 1 }

describe('the composed shape', () => {
  it('is an object with both halves — never the pre-BW2 bare array', () => {
    const p = paymentOf([{ key: AREA, value: 2 }])
    // ⚠ The assertion that matters: a bare array is refused by the server codec outright.
    expect(Array.isArray(p)).toBe(false)
    expect(p).toEqual({ workers: [{ key: AREA, value: 2 }], tokens: [] })
  })

  it('defaults tokens to empty — the base game never grants one', () => {
    expect(paymentOf([]).tokens).toEqual([])
  })

  it('carries tokens when given them', () => {
    const p = paymentOf([{ key: PERM, value: 1 }], [{ key: 'GAS', value: 1 }])
    expect(p.tokens).toEqual([{ key: 'GAS', value: 1 }])
  })

  it('EMPTY_PAYMENT is a real, submittable value — both halves present and empty', () => {
    // A free purchase must send exactly this; `undefined`/`[]` would be refused.
    expect(EMPTY_PAYMENT).toEqual({ workers: [], tokens: [] })
    expect(Array.isArray(EMPTY_PAYMENT)).toBe(false)
  })
})

describe('the readers agree with the composer', () => {
  it('reads back what paymentOf wrote', () => {
    const workers = [{ key: AREA, value: 2 }]
    const tokens = [{ key: 'MINERAL' as const, value: 1 }]
    const p = paymentOf(workers, tokens)
    expect(workerAssignmentsOf(p)).toEqual(workers)
    expect(resourceTokensOf(p)).toEqual(tokens)
  })

  it('an absent payment reads as empty on both halves', () => {
    expect(workerAssignmentsOf(undefined)).toEqual([])
    expect(resourceTokensOf(undefined)).toEqual([])
  })
})

describe('the transitional tolerance — a pre-BW2 payload', () => {
  /**
   * The `server` repo has not absorbed BW2 (its `CommandCodecRoundTripTest` still builds commands
   * from a bare `Map<ResourceCardId,Integer>`, so it does not compile against the current engine),
   * so a server built before that lands still emits the old array. Without this tolerance such a
   * payload reads as `undefined → []` and every derived cost displays as **zero** — a wrong number
   * presented as fact, which is worse than no number at all.
   */
  it('reads a bare array as the worker half, with no tokens', () => {
    const legacy = [{ key: AREA, value: 2 }] as unknown as PaymentWire
    expect(workerAssignmentsOf(legacy)).toEqual([{ key: AREA, value: 2 }])
    expect(resourceTokensOf(legacy)).toEqual([])
  })

  it('reads an EMPTY bare array as empty, not as a missing payment', () => {
    const legacy = [] as unknown as PaymentWire
    expect(workerAssignmentsOf(legacy)).toEqual([])
    expect(resourceTokensOf(legacy)).toEqual([])
  })

  it('is READ-only — nothing composes the legacy shape', () => {
    // The tolerance must never become bidirectional: a submit has to pick one shape and the
    // engine's current contract is the one that is current. Re-emitting what was read normalises.
    const legacy = [{ key: PERM, value: 1 }] as unknown as PaymentWire
    const reemitted = paymentOf(workerAssignmentsOf(legacy), resourceTokensOf(legacy))
    expect(Array.isArray(reemitted)).toBe(false)
    expect(reemitted).toEqual({ workers: [{ key: PERM, value: 1 }], tokens: [] })
  })
})
