import { describe, it, expect } from 'vitest'
import { WorkspaceConfigSchema } from './ConfigSchema'

describe('WorkspaceConfigSchema extensions', () => {
  it('accepts toolsDir', () => {
    const result = WorkspaceConfigSchema.safeParse({ toolsDir: './tools' })
    expect(result.success).toBe(true)
  })

  it('uses defaults when fields omitted', () => {
    const result = WorkspaceConfigSchema.safeParse({})
    expect(result.success).toBe(true)
    expect(result.data?.toolsDir).toBe('./tools')
  })
})

describe('services config', () => {
  it('defaults services.enabled to true', () => {
    const config = WorkspaceConfigSchema.parse({});
    expect(config.services.enabled).toBe(true);
  });

  it('defaults services.servicesDir to ./services', () => {
    const config = WorkspaceConfigSchema.parse({});
    expect(config.services.servicesDir).toBe('./services');
  });

  it('accepts custom services config', () => {
    const config = WorkspaceConfigSchema.parse({
      services: { enabled: false, servicesDir: './my-services' },
    });
    expect(config.services.enabled).toBe(false);
    expect(config.services.servicesDir).toBe('./my-services');
  });
});
