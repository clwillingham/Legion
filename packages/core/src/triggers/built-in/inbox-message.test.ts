import { describe, it, expect } from 'vitest'
import { inboxMessageTrigger } from './inbox-message'
import { writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

describe('inboxMessageTrigger', () => {
  it('yields when a new line is appended to the watched file', async () => {
    const dir = join(tmpdir(), `legion-test-${Date.now()}`)
    mkdirSync(dir, { recursive: true })
    const filePath = join(dir, 'inbox.jsonl')
    writeFileSync(filePath, '') // create empty file

    const gen = inboxMessageTrigger.create({ filePath })

    // Append a line after a short delay
    setTimeout(() => writeFileSync(filePath, JSON.stringify({ msg: 'hello' }) + '\n'), 50)

    const result = await Promise.race([
      gen.next(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 2000))
    ])

    expect(result.value).toMatchObject({ newEntry: expect.any(Object) })
    expect(result.done).toBe(false)

    await gen.return(undefined)
    rmSync(dir, { recursive: true })
  })
})
