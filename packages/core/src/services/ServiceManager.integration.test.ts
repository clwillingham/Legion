import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Workspace } from '../workspace/Workspace.js';
import { MockRuntime } from '../runtime/MockRuntime.js';
import type { ServiceType } from './ServiceType.js';
import type { ServiceConfig } from '../collective/Participant.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

describe('ServiceManager integration', () => {
  let workspace: Workspace;
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await mkdtemp(join(tmpdir(), 'legion-svc-integration-'));
    workspace = new Workspace(tmpDir);
    workspace.runtimeRegistry.register('mock', () => new MockRuntime());
    await workspace.initialize({ skipDefaults: true });
  });

  afterEach(async () => {
    await workspace.shutdown();
    await rm(tmpDir, { recursive: true });
  });

  it('starts and stops a simple service via ServiceManager', async () => {
    const events: string[] = [];
    workspace.eventBus.on('service:started', () => events.push('started'));
    workspace.eventBus.on('service:stopped', () => events.push('stopped'));

    // Register a simple service type
    let runCalled = false;
    const simpleType: ServiceType = {
      name: 'simple',
      description: 'A simple test service',
      create() {
        return {
          async run(ctx) {
            runCalled = true;
            // Wait until stopped
            while (!ctx.stopped.aborted) {
              await ctx.sleep(50);
            }
          },
        };
      },
    };

    const manager = workspace.serviceManager!;
    expect(manager).toBeTruthy();
    manager.registerType(simpleType);

    // Create a mock session to provide to service manager
    const { Session } = await import('../communication/Session.js');
    const session = Session.create(
      'test',
      workspace.storage,
      workspace.runtimeRegistry,
      workspace.collective,
      workspace.eventBus,
    );
    workspace.setActiveSession(session);

    // Build a service participant config
    const serviceConfig: ServiceConfig = {
      id: 'simple-1',
      type: 'service',
      name: 'Simple Service',
      description: 'A simple test service instance',
      serviceType: 'simple',
      serviceConfig: {},
      canReceive: false,
      autoStart: false,
      session: 'active',
      tools: {},
      status: 'active',
      approvalAuthority: {},
    };

    // Start the service
    await manager.start(serviceConfig);
    expect(manager.listRunning()).toHaveLength(1);
    expect(runCalled).toBe(true);
    expect(manager.getInstance('simple-1')).toBeDefined();
    expect(manager.getInstanceByType('simple')).toBeDefined();

    // Stop the service
    await manager.stop('simple-1');
    expect(manager.listRunning()).toHaveLength(0);
    expect(manager.getInstance('simple-1')).toBeUndefined();

    // Check events were emitted
    expect(events).toContain('started');
    expect(events).toContain('stopped');
  });

  it('lists registered types including built-in CronService', () => {
    const manager = workspace.serviceManager!;
    const types = manager.listTypes();
    expect(types.some((t) => t.name === 'cron')).toBe(true);
  });

  it('auto-starts services with autoStart: true via startServices()', async () => {
    const manager = workspace.serviceManager!;

    let started = false;
    manager.registerType({
      name: 'auto',
      description: 'Auto-start service',
      create() {
        return {
          async run(ctx) {
            started = true;
            while (!ctx.stopped.aborted) {
              await ctx.sleep(50);
            }
          },
        };
      },
    });

    // Add participant to collective
    await workspace.storage.writeJSON('collective/participants/auto-1.json', {
      id: 'auto-1',
      type: 'service',
      name: 'Auto Service',
      description: 'Auto-start test',
      serviceType: 'auto',
      serviceConfig: {},
      canReceive: false,
      autoStart: true,
      session: 'active',
      tools: {},
      status: 'active',
      approvalAuthority: {},
    });
    await workspace.collective.load();

    const { Session } = await import('../communication/Session.js');
    const session = Session.create(
      'test',
      workspace.storage,
      workspace.runtimeRegistry,
      workspace.collective,
      workspace.eventBus,
    );
    workspace.setActiveSession(session);

    await workspace.startServices();

    expect(started).toBe(true);
    expect(manager.listRunning().some((r) => r.id === 'auto-1')).toBe(true);
  });
});
