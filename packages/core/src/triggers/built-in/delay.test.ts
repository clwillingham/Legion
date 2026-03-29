import { describe, it, expect, vi } from 'vitest'
import { delayTrigger } from './delay'

describe('delayTrigger', () => {
  it('yields once after the configured delay then completes', async () => {
    vi.useFakeTimers()
    const gen = delayTrigger.create({ ms: 1000 })

    const promisedValue = gen.next()
    await vi.advanceTimersByTimeAsync(1000) // async variant drains microtask queue
    const { value, done } = await promisedValue

    expect(value).toBeDefined()
    expect(done).toBe(false)

    const { done: done2 } = await gen.next()
    expect(done2).toBe(true)

    vi.useRealTimers()
  })
})
