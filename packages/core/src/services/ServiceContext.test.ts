import { createServiceContext, type ServiceContextOptions } from './ServiceContext.js';

function createMockOptions(overrides: Partial<ServiceContextOptions> = {}): ServiceContextOptions {
  const abortController = overrides.abortController ?? new AbortController();
  return {
    participantId: 'svc-test',
    participant: { id: 'svc-test', name: 'Test Service', type: 'service' } as any,
    abortController,
    session: {
      send: vi.fn().mockResolvedValue({ status: 'success', response: 'ok' }),
    } as any,
    toolRegistry: {} as any,
    config: {} as any,
    eventBus: {} as any,
    storage: {
      scope: vi.fn().mockReturnValue({ fake: 'scoped-storage' }),
    } as any,
    workspaceRoot: '/tmp/test-workspace',
    authEngine: {} as any,
    pendingApprovalRegistry: {} as any,
    ...overrides,
  };
}

describe('ServiceContext', () => {
  it('exposes participantId', () => {
    const ctx = createServiceContext(createMockOptions({ participantId: 'my-svc' }));
    expect(ctx.participantId).toBe('my-svc');
  });

  it('exposes stopped signal from abortController', () => {
    const ac = new AbortController();
    const ctx = createServiceContext(createMockOptions({ abortController: ac }));
    expect(ctx.stopped.aborted).toBe(false);
    ac.abort();
    expect(ctx.stopped.aborted).toBe(true);
  });

  it('creates scoped storage via storage.scope()', () => {
    const opts = createMockOptions({ participantId: 'my-svc' });
    const ctx = createServiceContext(opts);
    expect(opts.storage.scope).toHaveBeenCalledWith('services/my-svc');
    expect((ctx.storage as any).fake).toBe('scoped-storage');
  });

  describe('sleep', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('resolves after timeout', async () => {
      const ctx = createServiceContext(createMockOptions());
      let resolved = false;
      const p = ctx.sleep(1000).then(() => {
        resolved = true;
      });
      expect(resolved).toBe(false);
      await vi.advanceTimersByTimeAsync(1000);
      await p;
      expect(resolved).toBe(true);
    });

    it('resolves immediately when already stopped', async () => {
      const ac = new AbortController();
      ac.abort();
      const ctx = createServiceContext(createMockOptions({ abortController: ac }));
      let resolved = false;
      const p = ctx.sleep(10000).then(() => {
        resolved = true;
      });
      // Should resolve on next microtask since already aborted
      await p;
      expect(resolved).toBe(true);
    });

    it('resolves early when stopped mid-sleep', async () => {
      const ac = new AbortController();
      const ctx = createServiceContext(createMockOptions({ abortController: ac }));
      let resolved = false;
      const p = ctx.sleep(10000).then(() => {
        resolved = true;
      });
      expect(resolved).toBe(false);
      ac.abort();
      // The abort listener resolves the promise synchronously
      await p;
      expect(resolved).toBe(true);
    });
  });

  describe('communicate', () => {
    it('delegates to session.send', async () => {
      const opts = createMockOptions({ participantId: 'svc-a' });
      const ctx = createServiceContext(opts);
      const result = await ctx.communicate('agent-b', 'hello');
      expect(result).toEqual({ status: 'success', response: 'ok' });
      expect(opts.session.send).toHaveBeenCalledWith(
        'svc-a',
        'agent-b',
        'hello',
        undefined,
        expect.objectContaining({ participant: opts.participant }),
      );
    });
  });
});
