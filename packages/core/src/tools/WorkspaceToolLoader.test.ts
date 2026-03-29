import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { WorkspaceToolLoader } from './WorkspaceToolLoader'
import { ToolRegistry } from './ToolRegistry'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

describe('WorkspaceToolLoader', () => {
  let dir: string

  beforeEach(() => {
    dir = join(tmpdir(), `tool-loader-test-${Date.now()}`)
    mkdirSync(dir, { recursive: true })
  })

  afterEach(() => rmSync(dir, { recursive: true }))

  it('loads nothing from empty directory', async () => {
    const registry = new ToolRegistry()
    const loader = new WorkspaceToolLoader(dir, registry)
    await loader.load()
    expect(registry.listAll()).toHaveLength(0)
  })

  it('registers a valid tool from a .js file', async () => {
    const toolFile = join(dir, 'my_tool.js')
    writeFileSync(toolFile, `
      export default {
        name: 'my_tool',
        description: 'A test tool',
        parameters: { type: 'object', properties: {} },
        execute: async (args, ctx) => ({ status: 'success', data: 'ok' })
      }
    `)
    const registry = new ToolRegistry()
    const loader = new WorkspaceToolLoader(dir, registry)
    await loader.load()
    expect(registry.has('my_tool')).toBe(true)
  })

  it('skips files that do not export a valid tool', async () => {
    const badFile = join(dir, 'bad.js')
    writeFileSync(badFile, `export default { notATool: true }`)
    const registry = new ToolRegistry()
    const loader = new WorkspaceToolLoader(dir, registry)
    // Should not throw; just skips
    await expect(loader.load()).resolves.not.toThrow()
    expect(registry.listAll()).toHaveLength(0)
  })
})
