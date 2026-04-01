import { describe, it, expect, vi } from 'vitest';
import { listServicesTool, startServiceTool, stopServiceTool } from './service-tools.js';

function createMockContext(overrides?: any) {
  return {
    serviceManager: {
      listRunning: vi.fn().mockReturnValue([
        { id: 'cron', serviceType: 'cron', name: 'Cron Service', startedAt: new Date() },
      ]),
      listTypes: vi.fn().mockReturnValue([
        { name: 'cron', description: 'Cron service', canReceive: false },
      ]),
      start: vi.fn().mockResolvedValue(undefined),
      stop: vi.fn().mockResolvedValue(undefined),
      ...overrides?.serviceManager,
    },
    session: {
      collective: {
        get: vi.fn().mockReturnValue({
          id: 'cron',
          type: 'service',
          name: 'Cron',
          description: '',
          serviceType: 'cron',
          serviceConfig: {},
          canReceive: false,
          autoStart: true,
          session: 'active',
          tools: {},
          status: 'active',
          approvalAuthority: {},
        }),
      },
      ...overrides?.session,
    },
  } as any;
}

describe('service tools', () => {
  describe('list_services', () => {
    it('returns running services and registered types', async () => {
      const ctx = createMockContext();
      const result = await listServicesTool.execute({}, ctx);
      expect(result.status).toBe('success');
      expect((result.data as any).running).toHaveLength(1);
      expect((result.data as any).types).toHaveLength(1);
    });
  });

  describe('start_service', () => {
    it('starts a service by participant ID', async () => {
      const ctx = createMockContext();
      const result = await startServiceTool.execute({ serviceId: 'cron' }, ctx);
      expect(result.status).toBe('success');
      expect(ctx.serviceManager.start).toHaveBeenCalled();
    });

    it('returns error when participant not found', async () => {
      const ctx = createMockContext({
        session: { collective: { get: vi.fn().mockReturnValue(undefined) } },
      });
      const result = await startServiceTool.execute({ serviceId: 'nonexistent' }, ctx);
      expect(result.status).toBe('error');
    });
  });

  describe('stop_service', () => {
    it('stops a running service', async () => {
      const ctx = createMockContext();
      const result = await stopServiceTool.execute({ serviceId: 'cron' }, ctx);
      expect(result.status).toBe('success');
      expect(ctx.serviceManager.stop).toHaveBeenCalledWith('cron');
    });
  });
});
