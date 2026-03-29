import { describe, it, expect } from 'vitest'
import { WorkspaceConfigSchema } from './ConfigSchema'

describe('WorkspaceConfigSchema extensions', () => {
  it('accepts toolsDir', () => {
    const result = WorkspaceConfigSchema.safeParse({ toolsDir: './tools' })
    expect(result.success).toBe(true)
  })

  it('accepts triggersDir', () => {
    const result = WorkspaceConfigSchema.safeParse({ triggersDir: './triggers' })
    expect(result.success).toBe(true)
  })

  it('accepts triggerDaemon config', () => {
    const result = WorkspaceConfigSchema.safeParse({
      triggerDaemon: { enabled: true, registryPath: '.legion/triggers/registry.json', daemonTickMs: 5000 }
    })
    expect(result.success).toBe(true)
  })

  it('uses defaults when fields omitted', () => {
    const result = WorkspaceConfigSchema.safeParse({})
    expect(result.success).toBe(true)
    expect(result.data?.toolsDir).toBe('./tools')
    expect(result.data?.triggersDir).toBe('./triggers')
    expect(result.data?.triggerDaemon?.enabled).toBe(false)
  })
})
