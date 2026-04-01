import type { ServiceType, ServiceInstance } from './ServiceType.js';
import { ServiceManager } from './ServiceManager.js';

function createMockOptions() {
  return {
    session: { send: vi.fn().mockResolvedValue({ status: 'success' }) } as any,
    toolRegistry: { get: vi.fn(), resolveForParticipant: vi.fn().mockReturnValue([]) } as any,
    config: {} as any,
    eventBus: { emit: vi.fn() } as any,
    storage: { scope: vi.fn().mockReturnValue({}) } as any,
    workspaceRoot: '/workspace',
    authEngine: {} as any,
    pendingApprovalRegistry: {} as any,
  };
}

function createServiceConfig(overrides: Record<string, unknown> = {}) {
  return {
    id: 'test-1',
    type: 'service',
    name: 'Test',
    description: '',
    serviceType: 'test',
    serviceConfig: {},
    canReceive: false,
    autoStart: true,
    session: 'active',
    tools: {},
    status: 'active',
    approvalAuthority: {},
    ...overrides,
  } as any;
}

describe('ServiceManager', () => {
  describe('registerType / listTypes', () => {
    it('registers and lists service types', () => {
      const opts = createMockOptions();
      const manager = new ServiceManager(opts);

      const type: ServiceType = {
        name: 'test',
        description: 'A test service',
        canReceive: true,
        create: () => ({ run: vi.fn() }) as any,
      };

      manager.registerType(type);

      const types = manager.listTypes();
      expect(types).toEqual([
        { name: 'test', description: 'A test service', canReceive: true },
      ]);
    });

    it('defaults canReceive to false', () => {
      const opts = createMockOptions();
      const manager = new ServiceManager(opts);

      const type: ServiceType = {
        name: 'basic',
        description: 'Basic service',
        create: () => ({ run: vi.fn() }) as any,
      };

      manager.registerType(type);
      expect(manager.listTypes()[0].canReceive).toBe(false);
    });
  });

  describe('start', () => {
    it('starts a service and emits service:started', async () => {
      const opts = createMockOptions();
      const manager = new ServiceManager(opts);

      const runFn = vi.fn().mockReturnValue(new Promise<void>(() => {})); // never resolves
      const type: ServiceType = {
        name: 'test',
        description: 'Test',
        create: () => ({ run: runFn }) as any,
      };

      manager.registerType(type);
      const config = createServiceConfig();
      await manager.start(config);

      expect(opts.eventBus.emit).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'service:started', serviceId: 'test-1' }),
      );

      const running = manager.listRunning();
      expect(running).toHaveLength(1);
      expect(running[0].id).toBe('test-1');
      expect(running[0].serviceType).toBe('test');
    });

    it('rejects unknown service type', async () => {
      const opts = createMockOptions();
      const manager = new ServiceManager(opts);

      const config = createServiceConfig({ serviceType: 'nonexistent' });
      await expect(manager.start(config)).rejects.toThrow('Unknown service type "nonexistent"');
    });

    it('rejects when no session is set', async () => {
      const opts = createMockOptions();
      opts.session = undefined as any;
      const manager = new ServiceManager(opts);

      const type: ServiceType = {
        name: 'test',
        description: 'Test',
        create: () => ({ run: vi.fn() }) as any,
      };
      manager.registerType(type);

      const config = createServiceConfig();
      await expect(manager.start(config)).rejects.toThrow('no active session');
    });
  });

  describe('stop', () => {
    it('stops a running service and emits service:stopped', async () => {
      const opts = createMockOptions();
      const manager = new ServiceManager(opts);

      let resolveRun!: () => void;
      const runPromise = new Promise<void>((resolve) => {
        resolveRun = resolve;
      });

      const type: ServiceType = {
        name: 'test',
        description: 'Test',
        create: () => ({ run: () => runPromise }) as any,
      };

      manager.registerType(type);
      await manager.start(createServiceConfig());

      expect(manager.listRunning()).toHaveLength(1);

      resolveRun();
      await manager.stop('test-1');

      expect(manager.listRunning()).toHaveLength(0);
      expect(opts.eventBus.emit).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'service:stopped', serviceId: 'test-1', reason: 'manual' }),
      );
    });

    it('is a no-op for unknown service id', async () => {
      const opts = createMockOptions();
      const manager = new ServiceManager(opts);
      await expect(manager.stop('nonexistent')).resolves.toBeUndefined();
    });
  });

  describe('getInstance / getInstanceByType', () => {
    it('returns the running instance by id and type', async () => {
      const opts = createMockOptions();
      const manager = new ServiceManager(opts);

      const instance: ServiceInstance = {
        run: () => new Promise<void>(() => {}), // never resolves
      };

      const type: ServiceType = {
        name: 'test',
        description: 'Test',
        create: () => instance,
      };

      manager.registerType(type);
      await manager.start(createServiceConfig());

      expect(manager.getInstance('test-1')).toBe(instance);
      expect(manager.getInstanceByType('test')).toBe(instance);
      expect(manager.getInstance('nonexistent')).toBeUndefined();
      expect(manager.getInstanceByType('nonexistent')).toBeUndefined();
    });
  });

  describe('error handling', () => {
    it('stops on error when no onError handler', async () => {
      const opts = createMockOptions();
      const manager = new ServiceManager(opts);

      const type: ServiceType = {
        name: 'test',
        description: 'Test',
        create: () => ({
          run: () => Promise.reject(new Error('boom')),
        }),
      };

      manager.registerType(type);
      await manager.start(createServiceConfig());

      await vi.waitFor(() => {
        expect(opts.eventBus.emit).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'service:error',
            serviceId: 'test-1',
            error: 'boom',
            errorAction: 'stop',
          }),
        );
      });

      await vi.waitFor(() => {
        expect(opts.eventBus.emit).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'service:stopped',
            serviceId: 'test-1',
            reason: 'error',
          }),
        );
      });

      expect(manager.listRunning()).toHaveLength(0);
    });

    it('restarts when onError returns restart', async () => {
      const opts = createMockOptions();
      const manager = new ServiceManager(opts);

      let callCount = 0;
      const type: ServiceType = {
        name: 'test',
        description: 'Test',
        create: () => ({
          run: () => {
            callCount++;
            if (callCount === 1) {
              return Promise.reject(new Error('first failure'));
            }
            return new Promise<void>(() => {}); // hang on second call
          },
          onError: async () => ({ action: 'restart' as const }),
        }),
      };

      manager.registerType(type);
      await manager.start(createServiceConfig());

      await vi.waitFor(() => {
        expect(callCount).toBe(2);
      });

      expect(opts.eventBus.emit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'service:error',
          errorAction: 'restart',
        }),
      );

      expect(manager.listRunning()).toHaveLength(1);
    });
  });
});
