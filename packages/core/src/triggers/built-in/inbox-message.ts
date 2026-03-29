import { watch, readFileSync } from 'node:fs'
import type { TriggerType } from '../TriggerType.js'

export const inboxMessageTrigger: TriggerType<{ filePath: string }> = {
  name: 'inbox_message',
  description: 'Fires when a new JSONL entry is appended to the watched file',
  configSchema: {
    type: 'object',
    properties: { filePath: { type: 'string', description: 'Path to the JSONL file to watch' } },
    required: ['filePath'],
  },
  async *create(config) {
    let lastSize = 0
    try {
      lastSize = readFileSync(config.filePath).length
    } catch { /* file may not exist yet */ }

    while (true) {
      yield await new Promise<Record<string, unknown>>((resolve, reject) => {
        const watcher = watch(config.filePath, { persistent: false }, () => {
          try {
            const content = readFileSync(config.filePath, 'utf-8')
            if (content.length > lastSize) {
              const newContent = content.slice(lastSize)
              lastSize = content.length
              const lines = newContent.trim().split('\n').filter(Boolean)
              const lastLine = lines[lines.length - 1]
              watcher.close()
              resolve({ newEntry: JSON.parse(lastLine), filePath: config.filePath })
            }
          } catch (err) {
            watcher.close()
            reject(err)
          }
        })
      })
    }
  },
}
