import cron from 'node-cron'
import type { TriggerType } from '../TriggerType.js'

export const cronTrigger: TriggerType<{ cron: string }> = {
  name: 'cron',
  description: 'Fires on a cron expression schedule (standard 5-field or 6-field with seconds)',
  configSchema: {
    type: 'object',
    properties: { cron: { type: 'string', description: 'Cron expression e.g. "0 9 * * MON"' } },
    required: ['cron'],
  },
  async *create(config) {
    if (!cron.validate(config.cron)) {
      throw new Error(`Invalid cron expression: ${config.cron}`)
    }
    while (true) {
      let task: ReturnType<typeof cron.schedule> | undefined
      try {
        yield await new Promise<Record<string, unknown>>((resolve) => {
          task = cron.schedule(config.cron, () => {
            task?.stop()
            resolve({ firedAt: new Date().toISOString() })
          })
        })
      } finally {
        task?.stop() // ensure cleanup if generator is cancelled mid-wait
      }
    }
  },
}
