import type { ServiceType, ServiceInstance, ErrorAction } from './ServiceType.js';
import type { ServiceContext } from './ServiceContext.js';
import { BaseService } from './BaseService.js';

describe('ServiceType', () => {
  const stubContext = {} as ServiceContext;

  it('supports a minimal definition', () => {
    const serviceType: ServiceType = {
      name: 'minimal',
      description: 'A minimal service',
      create: () => ({
        run: async () => {},
      }),
    };

    expect(serviceType.name).toBe('minimal');
    expect(serviceType.description).toBe('A minimal service');
    expect(serviceType.configSchema).toBeUndefined();
    expect(serviceType.canReceive).toBeUndefined();

    const instance = serviceType.create({});
    expect(instance.run).toBeTypeOf('function');
  });

  it('supports a full definition with all optional members', async () => {
    const serviceType: ServiceType = {
      name: 'full',
      description: 'A full service',
      configSchema: { type: 'object', properties: { interval: { type: 'number' } } },
      canReceive: true,
      create: (_config) => ({
        run: async () => {},
        onMessage: async (msg) => `echo: ${msg}`,
        onError: async () => ({ action: 'restart' as const }),
        stop: async () => {},
      }),
    };

    expect(serviceType.canReceive).toBe(true);
    expect(serviceType.configSchema).toHaveProperty('properties');

    const instance = serviceType.create({ interval: 5000 });
    expect(instance.onMessage).toBeTypeOf('function');
    expect(instance.onError).toBeTypeOf('function');
    expect(instance.stop).toBeTypeOf('function');

    const reply = await instance.onMessage!('hello', stubContext);
    expect(reply).toBe('echo: hello');
  });
});

describe('ErrorAction', () => {
  it('covers restart without delay', () => {
    const action: ErrorAction = { action: 'restart' };
    expect(action.action).toBe('restart');
    expect('delayMs' in action && action.delayMs).toBeFalsy();
  });

  it('covers restart with delay', () => {
    const action: ErrorAction = { action: 'restart', delayMs: 5000 };
    expect(action.action).toBe('restart');
    expect(action.delayMs).toBe(5000);
  });

  it('covers stop without notify', () => {
    const action: ErrorAction = { action: 'stop' };
    expect(action.action).toBe('stop');
    expect('notify' in action && action.notify).toBeFalsy();
  });

  it('covers stop with notify', () => {
    const action: ErrorAction = { action: 'stop', notify: 'admin' };
    expect(action.action).toBe('stop');
    expect(action.notify).toBe('admin');
  });
});

describe('BaseService', () => {
  class TestService extends BaseService {
    name = 'test-service';
    description = 'A test service';

    async run(_context: ServiceContext): Promise<void> {
      // no-op
    }
  }

  it('implements ServiceType via create() returning self', () => {
    const service = new TestService();
    const instance: ServiceInstance = service.create({});
    expect(instance).toBe(service);
    expect(instance.run).toBeTypeOf('function');
  });

  it('defaults canReceive to false', () => {
    const service = new TestService();
    expect(service.canReceive).toBe(false);
  });

  it('allows overriding canReceive', () => {
    class ReceivingService extends BaseService {
      name = 'receiver';
      description = 'Receives messages';
      override canReceive = true;

      async run(): Promise<void> {}
    }

    const service = new ReceivingService();
    expect(service.canReceive).toBe(true);
  });
});
