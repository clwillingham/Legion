import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { TriggerRegistry } from './TriggerRegistry'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

describe('TriggerRegistry', () => {
  let dir: string
  let registryPath: string

  beforeEach(() => {
    dir = join(tmpdir(), `legion-trigger-test-${Date.now()}`)
    mkdirSync(dir, { recursive: true })
    registryPath = join(dir, 'registry.json')
  })

  afterEach(() => rmSync(dir, { recursive: true }))

  it('loads empty registry when file does not exist', async () => {
    const registry = new TriggerRegistry(registryPath)
    const entries = await registry.load()
    expect(entries).toEqual([])
  })

  it('persists and loads entries', async () => {
    const registry = new TriggerRegistry(registryPath)
    const entry = {
      id: 'test-1', registeredBy: 'strategy', type: 'cron',
      config: { cron: '* * * * *' }, action: { invokeAgent: 'strategy', context: 'review' }, active: true
    }
    await registry.add(entry)
    const loaded = await registry.load()
    expect(loaded).toHaveLength(1)
    expect(loaded[0].id).toBe('test-1')
  })

  it('updates active field', async () => {
    const registry = new TriggerRegistry(registryPath)
    const entry = {
      id: 'test-2', registeredBy: 'execution', type: 'delay',
      config: { ms: 1000 }, action: { invokeAgent: 'execution', context: 'check' }, active: true
    }
    await registry.add(entry)
    await registry.setActive('test-2', false)
    const loaded = await registry.load()
    expect(loaded[0].active).toBe(false)
  })

  it('removes entries', async () => {
    const registry = new TriggerRegistry(registryPath)
    await registry.add({ id: 'test-3', registeredBy: 'execution', type: 'delay', config: { ms: 1000 }, action: { invokeAgent: 'execution', context: 'x' }, active: true })
    await registry.remove('test-3')
    const loaded = await registry.load()
    expect(loaded).toHaveLength(0)
  })
})
