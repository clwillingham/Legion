import { readdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { ToolRegistry } from './ToolRegistry.js'

function isValidTool(obj: unknown): boolean {
  if (!obj || typeof obj !== 'object') return false
  const t = obj as Record<string, unknown>
  return (
    typeof t.name === 'string' &&
    typeof t.description === 'string' &&
    typeof t.parameters === 'object' &&
    typeof t.execute === 'function'
  )
}

export class WorkspaceToolLoader {
  constructor(
    private readonly toolsDir: string,
    private readonly registry: ToolRegistry
  ) {}

  async load(): Promise<void> {
    if (!existsSync(this.toolsDir)) return

    const files = await readdir(this.toolsDir)
    const toolFiles = files.filter(f => f.endsWith('.js') || f.endsWith('.mjs'))

    for (const file of toolFiles) {
      const fullPath = pathToFileURL(resolve(join(this.toolsDir, file))).href
      try {
        const module = await import(fullPath)
        const tool = module.default
        if (isValidTool(tool)) {
          this.registry.register(tool)
        } else {
          console.warn(`[WorkspaceToolLoader] Skipping ${file}: does not export a valid Tool`)
        }
      } catch (err) {
        console.warn(`[WorkspaceToolLoader] Failed to load ${file}:`, err)
      }
    }
  }
}
