import { randomUUID } from 'node:crypto'
import type { TriggerRegistry } from '../triggers/TriggerRegistry.js'
import type { Tool } from './Tool.js'

export function createTriggerTools(registry: TriggerRegistry, knownTypes: string[]): {
  registerTrigger: Tool
  cancelTrigger: Tool
  listTriggers: Tool
  updateTrigger: Tool
} {
  const registerTrigger: Tool = {
    name: 'register_trigger',
    description: 'Register a new trigger that will invoke an agent when its condition fires',
    parameters: {
      type: 'object',
      properties: {
        type: { type: 'string', description: 'Trigger type name (e.g. cron, delay, inbox_message, price_threshold)' },
        config: { type: 'object', description: 'Config object for the trigger type' },
        action: { type: 'object', properties: { invokeAgent: { type: 'string' }, context: { type: 'string' } }, required: ['invokeAgent', 'context'] },
        registeredBy: { type: 'string', description: 'Participant ID registering this trigger' },
        onError: { type: 'object', description: 'Optional error handling config' },
      },
      required: ['type', 'config', 'action', 'registeredBy'],
    },
    execute: async (args: unknown) => {
      const a = args as Record<string, unknown>
      if (!knownTypes.includes(a.type as string)) {
        return { status: 'error' as const, error: `Unknown trigger type: ${a.type}. Available: ${knownTypes.join(', ')}` }
      }
      const entry = {
        id: randomUUID(),
        registeredBy: a.registeredBy as string,
        type: a.type as string,
        config: a.config as Record<string, unknown>,
        action: a.action as { invokeAgent: string; context: string },
        onError: a.onError as Record<string, unknown> | undefined,
        active: true,
      }
      await registry.add(entry)
      return { status: 'success' as const, data: { id: entry.id } }
    },
  }

  const cancelTrigger: Tool = {
    name: 'cancel_trigger',
    description: 'Cancel and remove an active trigger by ID',
    parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    execute: async (args: unknown) => {
      const a = args as Record<string, unknown>
      await registry.remove(a.id as string)
      return { status: 'success' as const }
    },
  }

  const listTriggers: Tool = {
    name: 'list_triggers',
    description: 'List trigger instances, optionally filtered',
    parameters: { type: 'object', properties: { active: { type: 'boolean' }, registeredBy: { type: 'string' } } },
    execute: async (args: unknown) => {
      const a = args as Record<string, unknown>
      let entries = await registry.load()
      if (a.active !== undefined) entries = entries.filter(e => e.active === a.active)
      if (a.registeredBy) entries = entries.filter(e => e.registeredBy === a.registeredBy)
      return { status: 'success' as const, data: entries }
    },
  }

  const updateTrigger: Tool = {
    name: 'update_trigger',
    description: 'Update trigger config or onError policy; restarts generator from scratch',
    parameters: { type: 'object', properties: { id: { type: 'string' }, config: { type: 'object' }, onError: { type: 'object' } }, required: ['id'] },
    execute: async (args: unknown) => {
      const a = args as Record<string, unknown>
      const changes: Record<string, unknown> = {}
      if (a.config) changes.config = a.config
      if (a.onError) changes.onError = a.onError
      await registry.update(a.id as string, changes)
      return { status: 'success' as const }
    },
  }

  return { registerTrigger, cancelTrigger, listTriggers, updateTrigger }
}
