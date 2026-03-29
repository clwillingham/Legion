import type { TriggerType } from './TriggerType.js'
import type { TriggerRegistry } from './TriggerRegistry.js'
import type { TriggerEntry, TriggerAction } from './TriggerEntry.js'
import type { EventBus } from '../events/EventBus.js'

interface TriggerDaemonOptions {
  registry: TriggerRegistry
  triggerTypes: TriggerType[]
  onAction: (action: TriggerAction, event: Record<string, unknown>) => Promise<void> | void
  onNotify?: (participantId: string, message: string) => Promise<void> | void
  daemonTickMs: number
  eventBus?: EventBus
}

interface ActiveGenerator {
  entryId: string
  generator: AsyncGenerator<Record<string, unknown>>
  attempts: number
}

export class TriggerDaemon {
  private running = false
  private tickTimer: ReturnType<typeof setInterval> | null = null
  private activeGenerators = new Map<string, ActiveGenerator>()
  private typeMap: Map<string, TriggerType>

  constructor(private readonly options: TriggerDaemonOptions) {
    this.typeMap = new Map(options.triggerTypes.map(t => [t.name, t]))
  }

  async start(): Promise<void> {
    this.running = true
    await this.syncRegistry()
    this.tickTimer = setInterval(() => this.syncRegistry(), this.options.daemonTickMs)
  }

  async stop(): Promise<void> {
    this.running = false
    if (this.tickTimer) clearInterval(this.tickTimer)
    for (const { generator } of this.activeGenerators.values()) {
      await generator.return(undefined).catch(() => {})
    }
    this.activeGenerators.clear()
  }

  private async syncRegistry(): Promise<void> {
    const entries = await this.options.registry.load()
    for (const entry of entries) {
      if (entry.active && !this.activeGenerators.has(entry.id)) {
        this.startGenerator(entry, 0)
      }
    }
  }

  private startGenerator(entry: TriggerEntry, attempts: number): void {
    const triggerType = this.typeMap.get(entry.type)
    if (!triggerType) return

    const generator = triggerType.create(entry.config as never)
    this.activeGenerators.set(entry.id, { entryId: entry.id, generator, attempts })
    this.runGenerator(entry, generator, attempts)
  }

  private async runGenerator(
    entry: TriggerEntry,
    generator: AsyncGenerator<Record<string, unknown>>,
    attempts: number
  ): Promise<void> {
    try {
      for await (const event of generator) {
        if (!this.running) break
        this.options.eventBus?.emit({
          type: 'trigger:fired',
          triggerId: entry.id,
          triggerType: entry.type,
          invokedAgent: entry.action.invokeAgent,
          payload: event,
          timestamp: new Date(),
        })
        await this.options.onAction(entry.action, event)
      }
      // Generator completed naturally
      this.activeGenerators.delete(entry.id)
      await this.options.registry.setActive(entry.id, false)
      this.options.eventBus?.emit({
        type: 'trigger:deactivated',
        triggerId: entry.id,
        triggerType: entry.type,
        reason: 'completed',
        timestamp: new Date(),
      })
    } catch (err) {
      this.activeGenerators.delete(entry.id)
      const retry = entry.onError?.retry
      this.options.eventBus?.emit({
        type: 'trigger:error',
        triggerId: entry.id,
        triggerType: entry.type,
        error: (err as Error).message,
        attempt: attempts + 1,
        maxAttempts: retry?.maxAttempts ?? 0,
        timestamp: new Date(),
      })
      if (retry && attempts < retry.maxAttempts) {
        await new Promise(r => setTimeout(r, retry.backoffMs))
        if (this.running) this.startGenerator(entry, attempts + 1)
      } else {
        await this.options.registry.setActive(entry.id, false)
        this.options.eventBus?.emit({
          type: 'trigger:deactivated',
          triggerId: entry.id,
          triggerType: entry.type,
          reason: 'retries_exhausted',
          timestamp: new Date(),
        })
        if (entry.onError?.notifyParticipant) {
          const msg = `${entry.onError.message ?? 'Trigger failed'}: ${(err as Error).message}`
          await this.options.onNotify?.(entry.onError.notifyParticipant, msg)
        }
      }
    }
  }
}
