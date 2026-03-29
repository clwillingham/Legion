import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { TriggerDaemon } from './TriggerDaemon'
import { TriggerRegistry } from './TriggerRegistry'
import type { TriggerType } from './TriggerType'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

describe('TriggerDaemon', () => {
  let dir: string
  let registryPath: string
  let registry: TriggerRegistry

  beforeEach(() => {
    dir = join(tmpdir(), `daemon-test-${Date.now()}`)
    mkdirSync(dir, { recursive: true })
    registryPath = join(dir, 'registry.json')
    registry = new TriggerRegistry(registryPath)
  })

  afterEach(() => rmSync(dir, { recursive: true }))

  it('fires action when generator yields', async () => {
    const actionHandler = vi.fn()
    let resolveYield!: () => void
    const yieldPromise = new Promise<void>(r => resolveYield = r)

    const testTrigger: TriggerType = {
      name: 'test', description: 'test', configSchema: {},
      async *create() { await yieldPromise; yield { fired: true } }
    }

    const daemon = new TriggerDaemon({
      registry,
      triggerTypes: [testTrigger],
      onAction: actionHandler,
      daemonTickMs: 100,
    })

    await registry.add({ id: 'x', registeredBy: 'test', type: 'test', config: {}, action: { invokeAgent: 'execution', context: 'test' }, active: true })
    await daemon.start()

    resolveYield()
    await new Promise(r => setTimeout(r, 100))

    expect(actionHandler).toHaveBeenCalledWith(
      expect.objectContaining({ invokeAgent: 'execution' }),
      expect.objectContaining({ fired: true })
    )
    await daemon.stop()
  })

  it('sets active: false when generator completes', async () => {
    const testTrigger: TriggerType = {
      name: 'completes', description: '', configSchema: {},
      async *create() { yield { done: true } /* generator completes */ }
    }
    const daemon = new TriggerDaemon({ registry, triggerTypes: [testTrigger], onAction: vi.fn(), daemonTickMs: 100 })
    await registry.add({ id: 'y', registeredBy: 'test', type: 'completes', config: {}, action: { invokeAgent: 'execution', context: '' }, active: true })
    await daemon.start()
    await new Promise(r => setTimeout(r, 200))

    const entries = await registry.load()
    expect(entries[0].active).toBe(false)
    await daemon.stop()
  })

  it('retries on error up to maxAttempts', async () => {
    let attempts = 0
    const testTrigger: TriggerType = {
      name: 'errors', description: '', configSchema: {},
      async *create() { attempts++; throw new Error('boom') }
    }
    const daemon = new TriggerDaemon({ registry, triggerTypes: [testTrigger], onAction: vi.fn(), daemonTickMs: 50 })
    await registry.add({
      id: 'z', registeredBy: 'test', type: 'errors', config: {},
      action: { invokeAgent: 'execution', context: '' },
      onError: { retry: { maxAttempts: 3, backoffMs: 10 } },
      active: true
    })
    await daemon.start()
    await new Promise(r => setTimeout(r, 500))

    await vi.waitFor(() => expect(attempts).toBe(4), { timeout: 2000 }) // 1 initial + 3 retries
    const entries = await registry.load()
    expect(entries[0].active).toBe(false)
    await daemon.stop()
  })
})
