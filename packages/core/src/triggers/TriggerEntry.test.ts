import { describe, it, expect } from 'vitest'
import { TriggerEntrySchema } from './TriggerEntry'

describe('TriggerEntrySchema', () => {
  it('parses a valid entry', () => {
    const result = TriggerEntrySchema.safeParse({
      id: 'abc-123',
      registeredBy: 'execution',
      type: 'cron',
      config: { cron: '0 9 * * MON' },
      action: { invokeAgent: 'execution', context: 'Weekly check' },
      active: true,
    })
    expect(result.success).toBe(true)
  })

  it('parses entry with onError', () => {
    const result = TriggerEntrySchema.safeParse({
      id: 'abc-124',
      registeredBy: 'strategy',
      type: 'price_threshold',
      config: { symbol: 'AAPL', below: 150 },
      action: { invokeAgent: 'execution', context: 'AAPL dropped' },
      onError: { notifyParticipant: 'user', message: 'Trigger failed', retry: { maxAttempts: 3, backoffMs: 5000 } },
      active: true,
    })
    expect(result.success).toBe(true)
  })

  it('rejects entry missing required fields', () => {
    const result = TriggerEntrySchema.safeParse({ id: 'x' })
    expect(result.success).toBe(false)
  })
})
