import { describe, it, expect, vi } from 'vitest';
import { ServiceRuntime } from './ServiceRuntime.js';
import type { ServiceManager } from './ServiceManager.js';
import type { RuntimeContext } from '../runtime/ParticipantRuntime.js';

function createMockServiceManager(overrides?: Partial<ServiceManager>): ServiceManager {
  return {
    getInstance: vi.fn().mockReturnValue(undefined),
    getInstanceByType: vi.fn(),
    buildContext: vi.fn().mockReturnValue({}),
    ...overrides,
  } as unknown as ServiceManager;
}

function createMockContext(participantConfig: Record<string, unknown>): RuntimeContext {
  return {
    participant: participantConfig,
    conversation: {} as any,
    session: {} as any,
    communicationDepth: 0,
    toolRegistry: {} as any,
    config: {} as any,
    eventBus: { emit: vi.fn() } as any,
    storage: {} as any,
    workspaceRoot: '/workspace',
    authEngine: {} as any,
    pendingApprovalRegistry: {} as any,
  } as unknown as RuntimeContext;
}

describe('ServiceRuntime', () => {
  it('returns error when service canReceive is false', async () => {
    const manager = createMockServiceManager();
    const runtime = new ServiceRuntime(manager);
    const context = createMockContext({ id: 's1', name: 'MyService', canReceive: false });

    const result = await runtime.handleMessage('hello', context);

    expect(result.status).toBe('error');
    expect(result.error).toContain('does not accept incoming messages');
  });

  it('returns error when service is not running', async () => {
    const manager = createMockServiceManager({
      getInstance: vi.fn().mockReturnValue(undefined),
    });
    const runtime = new ServiceRuntime(manager);
    const context = createMockContext({ id: 's1', name: 'MyService', canReceive: true });

    const result = await runtime.handleMessage('hello', context);

    expect(result.status).toBe('error');
    expect(result.error).toContain('not currently running');
  });

  it('returns error when service has no onMessage handler', async () => {
    const manager = createMockServiceManager({
      getInstance: vi.fn().mockReturnValue({ run: vi.fn(), stop: vi.fn() }),
    });
    const runtime = new ServiceRuntime(manager);
    const context = createMockContext({ id: 's1', name: 'MyService', canReceive: true });

    const result = await runtime.handleMessage('hello', context);

    expect(result.status).toBe('error');
    expect(result.error).toContain('has no message handler');
  });

  it('delegates to onMessage and returns success response', async () => {
    const onMessage = vi.fn().mockResolvedValue('pong');
    const manager = createMockServiceManager({
      getInstance: vi.fn().mockReturnValue({ run: vi.fn(), stop: vi.fn(), onMessage }),
    });
    const runtime = new ServiceRuntime(manager);
    const context = createMockContext({ id: 's1', name: 'MyService', canReceive: true });

    const result = await runtime.handleMessage('ping', context);

    expect(result.status).toBe('success');
    expect(result.response).toBe('pong');
    expect(onMessage).toHaveBeenCalledWith('ping', expect.anything());
    expect(manager.buildContext).toHaveBeenCalledWith(
      context.participant,
      expect.any(AbortController),
      context.session,
    );
  });
});
