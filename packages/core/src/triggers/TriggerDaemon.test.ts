import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { TriggerDaemon } from './TriggerDaemon'
import { TriggerRegistry } from './TriggerRegistry'
import { EventBus } from '../events/EventBus.js'
import type { TriggerType } from './TriggerType'
import type { TriggerEntry } from './TriggerEntry.js'
import { mkdirSync, rmSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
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

const makeEntry = (overrides: Partial<TriggerEntry> = {}): TriggerEntry => ({
  id: 'test-trigger',
  registeredBy: 'user',
  type: 'instant',
  config: {},
  action: { invokeAgent: 'agent-1', context: 'do something' },
  active: true,
  ...overrides,
})

const instantTrigger: TriggerType = {
  name: 'instant',
  description: 'fires once immediately',
  configSchema: {},
  async *create(_config) {
    yield { firedAt: 'now' }
  },
}

describe('TriggerDaemon event emission', () => {
  let tempDir: string
  let registry2: TriggerRegistry
  let eventBus: EventBus
  let daemon: TriggerDaemon

  afterEach(async () => {
    await daemon?.stop()
    if (tempDir) await rm(tempDir, { recursive: true, force: true })
  })

  async function setup() {
    tempDir = await mkdtemp(join(tmpdir(), 'legion-daemon-test-'))
    registry2 = new TriggerRegistry(join(tempDir, 'registry.json'))
    eventBus = new EventBus()
  }

  it('emits trigger:fired when a generator yields', async () => {
    await setup()
    await registry2.add(makeEntry())
    const firedEvents: unknown[] = []
    eventBus.on('trigger:fired', (e) => firedEvents.push(e))
    const onAction = vi.fn()

    daemon = new TriggerDaemon({
      registry: registry2,
      triggerTypes: [instantTrigger],
      onAction,
      daemonTickMs: 100,
      eventBus,
    })
    await daemon.start()
    await new Promise(r => setTimeout(r, 50))

    expect(firedEvents.length).toBeGreaterThan(0)
    const event = firedEvents[0] as { type: string; triggerId: string; triggerType: string }
    expect(event.type).toBe('trigger:fired')
    expect(event.triggerId).toBe('test-trigger')
    expect(event.triggerType).toBe('instant')
  })

  it('emits trigger:deactivated when generator completes', async () => {
    await setup()
    await registry2.add(makeEntry())
    const deactivatedEvents: unknown[] = []
    eventBus.on('trigger:deactivated', (e) => deactivatedEvents.push(e))

    daemon = new TriggerDaemon({
      registry: registry2,
      triggerTypes: [instantTrigger],
      onAction: vi.fn(),
      daemonTickMs: 100,
      eventBus,
    })
    await daemon.start()
    await new Promise(r => setTimeout(r, 50))

    expect(deactivatedEvents.length).toBeGreaterThan(0)
    const event = deactivatedEvents[0] as { type: string; reason: string }
    expect(event.type).toBe('trigger:deactivated')
    expect(event.reason).toBe('completed')
  })

  it('emits trigger:error when generator throws', async () => {
    await setup()
    const errorTrigger: TriggerType = {
      name: 'erroring',
      description: 'throws immediately',
      configSchema: {},
      async *create(_config) {
        throw new Error('boom')
        yield {} // unreachable, satisfies TS
      },
    }
    await registry2.add(makeEntry({ type: 'erroring' }))
    const errorEvents: unknown[] = []
    eventBus.on('trigger:error', (e) => errorEvents.push(e))

    daemon = new TriggerDaemon({
      registry: registry2,
      triggerTypes: [errorTrigger],
      onAction: vi.fn(),
      daemonTickMs: 100,
      eventBus,
    })
    await daemon.start()
    await new Promise(r => setTimeout(r, 50))

    expect(errorEvents.length).toBeGreaterThan(0)
    const event = errorEvents[0] as { type: string; error: string }
    expect(event.type).toBe('trigger:error')
    expect(event.error).toBe('boom')
  })
})
