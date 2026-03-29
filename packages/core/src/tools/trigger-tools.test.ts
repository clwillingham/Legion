import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createTriggerTools } from './trigger-tools'
import { TriggerRegistry } from '../triggers/TriggerRegistry'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

describe('trigger tools', () => {
  let dir: string, registryPath: string, registry: TriggerRegistry

  beforeEach(() => {
    dir = join(tmpdir(), `trigger-tools-test-${Date.now()}`)
    mkdirSync(dir, { recursive: true })
    registryPath = join(dir, 'registry.json')
    registry = new TriggerRegistry(registryPath)
  })

  afterEach(() => rmSync(dir, { recursive: true }))

  it('register_trigger creates an active entry', async () => {
    const { registerTrigger } = createTriggerTools(registry, ['cron'])
    const result = await registerTrigger.execute(
      { type: 'cron', config: { cron: '0 9 * * MON' }, action: { invokeAgent: 'strategy', context: 'review' }, registeredBy: 'strategy' },
      {} as any
    )
    expect(result.status).toBe('success')
    const entries = await registry.load()
    expect(entries).toHaveLength(1)
    expect(entries[0].active).toBe(true)
  })

  it('cancel_trigger removes the entry', async () => {
    const { registerTrigger, cancelTrigger } = createTriggerTools(registry, ['cron'])
    await registerTrigger.execute({ type: 'cron', config: { cron: '0 9 * * MON' }, action: { invokeAgent: 'strategy', context: '' }, registeredBy: 'strategy' }, {} as any)
    const entries = await registry.load()
    const result = await cancelTrigger.execute({ id: entries[0].id }, {} as any)
    expect(result.status).toBe('success')
    expect(await registry.load()).toHaveLength(0)
  })

  it('list_triggers returns all entries', async () => {
    const { registerTrigger, listTriggers } = createTriggerTools(registry, ['cron'])
    await registerTrigger.execute({ type: 'cron', config: { cron: '0 9 * * MON' }, action: { invokeAgent: 'strategy', context: '' }, registeredBy: 'strategy' }, {} as any)
    const result = await listTriggers.execute({}, {} as any)
    expect(result.status).toBe('success')
    expect((result.data as any[]).length).toBe(1)
  })

  it('register_trigger rejects unknown trigger type', async () => {
    const { registerTrigger } = createTriggerTools(registry, ['cron'])
    const result = await registerTrigger.execute({ type: 'unknown_type', config: {}, action: { invokeAgent: 'x', context: '' }, registeredBy: 'x' }, {} as any)
    expect(result.status).toBe('error')
  })
})
