import { describe, it, expect } from 'vitest'
import { Workspace } from '../workspace/Workspace'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

describe('TriggerDaemon integration', () => {
  it('registers workspace tools and starts daemon from config', async () => {
    const wsDir = join(tmpdir(), `ws-integration-${Date.now()}`)
    mkdirSync(join(wsDir, '.legion'), { recursive: true })
    mkdirSync(join(wsDir, 'tools'), { recursive: true })

    // Write a custom workspace tool
    writeFileSync(join(wsDir, 'tools', 'hello.js'), `
      export default {
        name: 'hello_tool',
        description: 'Says hello',
        parameters: { type: 'object', properties: {} },
        execute: async () => ({ status: 'success', data: 'hello' })
      }
    `)

    // Write config with triggerDaemon enabled
    writeFileSync(join(wsDir, '.legion', 'config.json'), JSON.stringify({
      toolsDir: './tools',
      triggerDaemon: { enabled: true, registryPath: '.legion/triggers/registry.json', daemonTickMs: 500 }
    }))

    const workspace = new Workspace(wsDir)
    await workspace.initialize()

    expect(workspace.toolRegistry.has('hello_tool')).toBe(true)
    expect(workspace.toolRegistry.has('register_trigger')).toBe(true)

    await workspace.shutdown()
    rmSync(wsDir, { recursive: true })
  })
})
