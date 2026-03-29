import { describe, it, expect, vi } from 'vitest'
import { cronTrigger } from './cron'

// Mock node-cron so tests don't require real wall-clock time
vi.mock('node-cron', () => ({
  default: {
    validate: (expr: string) => expr !== 'not-a-cron',
    schedule: (_expr: string, cb: () => void) => {
      // Immediately invoke the callback to simulate a cron fire
      setTimeout(cb, 0)
      return { stop: vi.fn() }
    },
  }
}))

describe('cronTrigger', () => {
  it('yields when cron fires and continues', async () => {
    const gen = cronTrigger.create({ cron: '0 9 * * MON' })
    const result = await gen.next()
    expect(result.value).toMatchObject({ firedAt: expect.any(String) })
    expect(result.done).toBe(false)
    await gen.return(undefined)
  })

  it('rejects invalid cron expressions', async () => {
    const gen = cronTrigger.create({ cron: 'not-a-cron' })
    await expect(gen.next()).rejects.toThrow()
  })
})
