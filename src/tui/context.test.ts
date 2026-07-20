import { describe, expect, it } from 'vitest'
import { ActivitySignal } from './context.js'

const tick = () => new Promise((r) => setTimeout(r, 0))

describe('ActivitySignal', () => {
  it('wait resolves on wake before the timeout', async () => {
    const s = new ActivitySignal()
    let resolved = false
    void s.wait(60_000).then(() => {
      resolved = true
    })
    s.wake()
    await tick()
    expect(resolved).toBe(true)
  })

  it('wait resolves after the timeout without a wake', async () => {
    const s = new ActivitySignal()
    const start = Date.now()
    await s.wait(20)
    expect(Date.now() - start).toBeGreaterThanOrEqual(15)
  })

  it('interrupt wakes the waiter and latches until consumed', async () => {
    const s = new ActivitySignal()
    let resolved = false
    void s.wait(60_000).then(() => {
      resolved = true
    })
    s.interrupt()
    await tick()
    expect(resolved).toBe(true)
    expect(s.consumeInterrupt()).toBe(true)
    expect(s.consumeInterrupt()).toBe(false) // read-and-clear
  })

  it('interrupt latches even with no waiter (Ctrl-C during a menu)', () => {
    const s = new ActivitySignal()
    s.interrupt()
    expect(s.consumeInterrupt()).toBe(true)
  })

  it('wake alone does not latch an interrupt', async () => {
    const s = new ActivitySignal()
    void s.wait(60_000)
    s.wake()
    await tick()
    expect(s.consumeInterrupt()).toBe(false)
  })
})
