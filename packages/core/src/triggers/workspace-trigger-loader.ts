import { readdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { TriggerType } from './TriggerType.js'

/**
 * Load custom trigger types from a workspace directory.
 * Mirrors the WorkspaceToolLoader pattern.
 */
export async function loadWorkspaceTriggerTypes(dir: string): Promise<TriggerType[]> {
  if (!existsSync(dir)) return []
  const files = (await readdir(dir)).filter(f => f.endsWith('.js') || f.endsWith('.mjs'))
  const types: TriggerType[] = []
  for (const file of files) {
    try {
      const mod = await import(pathToFileURL(resolve(join(dir, file))).href)
      const t = mod.default
      if (t?.name && typeof t.create === 'function') {
        types.push(t)
      } else {
        console.warn(`[TriggerLoader] Skipping ${file}: missing name or create()`)
      }
    } catch (err) {
      console.warn(`[TriggerLoader] Failed to load ${file}:`, err)
    }
  }
  return types
}
