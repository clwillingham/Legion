import type { TriggerType } from '../TriggerType.js'

export const delayTrigger: TriggerType<{ ms: number }> = {
  name: 'delay',
  description: 'Fires once after a specified delay in milliseconds, then completes',
  configSchema: {
    type: 'object',
    properties: { ms: { type: 'number', description: 'Delay in milliseconds' } },
    required: ['ms'],
  },
  async *create(config) {
    await new Promise(resolve => setTimeout(resolve, config.ms))
    yield { firedAt: new Date().toISOString() }
  },
}
