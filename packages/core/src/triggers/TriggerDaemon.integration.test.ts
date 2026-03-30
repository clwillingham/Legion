import { describe, it, expect, afterEach } from 'vitest'
import { Workspace } from '../workspace/Workspace.js'
import { Session } from '../communication/Session.js'
import { MockRuntime } from '../runtime/MockRuntime.js'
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

describe('TriggerDaemon routing integration', () => {
  let wsDir: string

  afterEach(async () => {
    if (wsDir) {
      rmSync(wsDir, { recursive: true, force: true })
    }
  })

  it('trigger fires and mock participant receives message', async () => {
    wsDir = join(tmpdir(), `legion-trigger-routing-${Date.now()}`)
    const legionDir = join(wsDir, '.legion')
    const triggersDir = join(legionDir, 'triggers')
    const participantsDir = join(legionDir, 'collective', 'participants')

    mkdirSync(triggersDir, { recursive: true })
    mkdirSync(participantsDir, { recursive: true })

    // Write workspace config with trigger daemon enabled and fast tick
    writeFileSync(join(legionDir, 'config.json'), JSON.stringify({
      triggerDaemon: {
        enabled: true,
        registryPath: '.legion/triggers/registry.json',
        daemonTickMs: 100,
      },
    }))

    // Write trigger registry entry: delay trigger targeting trigger-target
    writeFileSync(join(triggersDir, 'registry.json'), JSON.stringify([
      {
        id: 'test-delay-trigger',
        registeredBy: 'test',
        type: 'delay',
        config: { ms: 50 },
        action: {
          invokeAgent: 'trigger-target',
          context: 'Hello from trigger',
        },
        active: true,
      },
    ]))

    // Write mock participant to disk
    writeFileSync(join(participantsDir, 'trigger-target.json'), JSON.stringify({
      id: 'trigger-target',
      type: 'mock',
      name: 'Trigger Target',
      description: 'Mock participant for trigger routing test',
      tools: {},
      approvalAuthority: {},
      status: 'active',
      responses: [{ trigger: '*', response: 'Got it!' }],
    }))

    // Initialize workspace (skipDefaults to keep things lean)
    const workspace = new Workspace(wsDir)
    await workspace.initialize({ skipDefaults: true })

    // Reload collective to pick up the participant we wrote to disk
    await workspace.collective.load()

    // Register MockRuntime for 'mock' participant type
    workspace.runtimeRegistry.register('mock', () => new MockRuntime())

    // Create a session and set it as active so the daemon can route into it
    const session = Session.create(
      'trigger-test',
      workspace.storage,
      workspace.runtimeRegistry,
      workspace.collective,
      workspace.eventBus,
    )
    await session.persist()
    workspace.setActiveSession(session)

    // Wait for trigger:deactivated event (max 5s)
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Timeout: trigger:deactivated not received')), 5000)
      workspace.eventBus.on('trigger:deactivated', () => {
        clearTimeout(timeout)
        resolve()
      })
    })

    // Give conversation a moment to finish writing
    await new Promise(resolve => setTimeout(resolve, 50))

    // Assert: trigger-target has at least one conversation
    const conversations = session.listConversationsFor('trigger-target')
    expect(conversations.length).toBeGreaterThanOrEqual(1)

    // Assert: that conversation includes the trigger message
    const messages = conversations[0].data.messages
    const triggerMessage = messages.find(m => m.content.includes('Hello from trigger'))
    expect(triggerMessage).toBeDefined()

    await workspace.shutdown()
  })
})
