# Services Architecture Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the trigger system with a Services architecture where services are first-class participants with identity, lifecycle, tool access through AuthEngine, and communication via the `communicate` pattern.

**Architecture:** Services are participants (`type: 'service'`) stored in the collective, managed by a `ServiceManager` on the Workspace. Each service type implements a `ServiceType` interface with a `create()` factory that produces `ServiceInstance` objects. Instances run an async `run()` loop via a sandboxed `ServiceContext`. A `ServiceRuntime` handles incoming messages. Tools access running services via `context.serviceManager`.

**Tech Stack:** TypeScript, Zod (schemas), Vitest (tests), node-cron (CronService)

**Spec:** `docs/superpowers/specs/2026-03-31-services-architecture-design.md`

---

## File Map

### New Files

| File | Responsibility |
|---|---|
| `packages/core/src/services/ServiceType.ts` | `ServiceType`, `ServiceInstance`, `ErrorAction` interfaces |
| `packages/core/src/services/ServiceType.test.ts` | Tests for interface normalization helpers |
| `packages/core/src/services/BaseService.ts` | Abstract `BaseService` class (convenience authoring) |
| `packages/core/src/services/ServiceContext.ts` | `ServiceContext` interface + `createServiceContext()` factory |
| `packages/core/src/services/ServiceContext.test.ts` | Tests for context: sleep, communicate, callTool, stop signal |
| `packages/core/src/services/ServiceManager.ts` | `ServiceManager` class — lifecycle, registry, instance tracking |
| `packages/core/src/services/ServiceManager.test.ts` | Tests for start/stop/restart/error handling flows |
| `packages/core/src/services/ServiceRuntime.ts` | `ServiceRuntime` (ParticipantRuntime for incoming messages) |
| `packages/core/src/services/ServiceRuntime.test.ts` | Tests for message routing |
| `packages/core/src/services/service-loader.ts` | `loadWorkspaceServiceTypes()` — loads custom `.js`/`.mjs` from disk |
| `packages/core/src/services/service-loader.test.ts` | Tests for loader with valid/invalid modules |
| `packages/core/src/services/built-in/cron.ts` | `CronService` — built-in cron job manager |
| `packages/core/src/services/built-in/cron.test.ts` | Tests for CronService: addJob, listJobs, cancelJob, run loop |
| `packages/core/src/tools/cron-tools.ts` | `register_cron_job`, `list_cron_jobs`, `cancel_cron_job` tools |
| `packages/core/src/tools/cron-tools.test.ts` | Tests for cron tools |
| `packages/core/src/tools/service-tools.ts` | `list_services`, `start_service`, `stop_service` tools |
| `packages/core/src/tools/service-tools.test.ts` | Tests for service management tools |

### Modified Files

| File | Change |
|---|---|
| `packages/core/src/collective/Participant.ts` | Add `ServiceConfigSchema` to discriminated union |
| `packages/core/src/runtime/ParticipantRuntime.ts` | Add `serviceManager` to `RuntimeContext` |
| `packages/core/src/config/ConfigSchema.ts` | Replace trigger config with services config |
| `packages/core/src/events/events.ts` | Replace trigger events with service events |
| `packages/core/src/workspace/Workspace.ts` | Replace TriggerDaemon with ServiceManager |
| `packages/core/src/index.ts` | Replace trigger exports with service exports |

### Removed Files (final task)

| File |
|---|
| `packages/core/src/triggers/TriggerDaemon.ts` |
| `packages/core/src/triggers/TriggerRegistry.ts` |
| `packages/core/src/triggers/TriggerType.ts` |
| `packages/core/src/triggers/TriggerEntry.ts` |
| `packages/core/src/triggers/TriggerEntry.test.ts` |
| `packages/core/src/triggers/built-in/cron.ts` |
| `packages/core/src/triggers/built-in/cron.test.ts` |
| `packages/core/src/triggers/built-in/delay.ts` |
| `packages/core/src/triggers/built-in/delay.test.ts` |
| `packages/core/src/triggers/built-in/inbox-message.ts` |
| `packages/core/src/triggers/built-in/inbox-message.test.ts` |
| `packages/core/src/triggers/workspace-trigger-loader.ts` |
| `packages/core/src/tools/trigger-tools.ts` |
| `packages/core/src/tools/trigger-tools.test.ts` |

---

## Task 1: ServiceType and ErrorAction Interfaces

**Files:**
- Create: `packages/core/src/services/ServiceType.ts`
- Create: `packages/core/src/services/ServiceType.test.ts`

These are the foundational interfaces. `ServiceType` is the blueprint, `ServiceInstance` is what runs, `ErrorAction` controls error recovery.

- [ ] **Step 1: Write the test file**

```typescript
// packages/core/src/services/ServiceType.test.ts
import { describe, it, expect } from 'vitest';
import type { ServiceType, ServiceInstance, ErrorAction } from './ServiceType.js';

describe('ServiceType', () => {
  it('accepts a minimal ServiceType definition', () => {
    const type: ServiceType = {
      name: 'test',
      description: 'A test service',
      create(_config) {
        return {
          async run(_context) {
            // no-op
          },
        };
      },
    };

    expect(type.name).toBe('test');
    expect(type.canReceive).toBeUndefined();
    const instance = type.create({});
    expect(typeof instance.run).toBe('function');
    expect(instance.onMessage).toBeUndefined();
    expect(instance.onError).toBeUndefined();
    expect(instance.stop).toBeUndefined();
  });

  it('accepts a full ServiceType definition', () => {
    const type: ServiceType = {
      name: 'full',
      description: 'Full service',
      configSchema: { type: 'object', properties: { key: { type: 'string' } } },
      canReceive: true,
      create(config) {
        return {
          async run(_context) {},
          async onMessage(message, _context) {
            return `echo: ${message}`;
          },
          async onError(_error, _config, _context): Promise<ErrorAction> {
            return { action: 'restart', delayMs: 1000 };
          },
          async stop() {},
        };
      },
    };

    expect(type.canReceive).toBe(true);
    const instance = type.create({ key: 'value' });
    expect(typeof instance.onMessage).toBe('function');
    expect(typeof instance.onError).toBe('function');
    expect(typeof instance.stop).toBe('function');
  });

  it('ErrorAction covers all variants', () => {
    const restart: ErrorAction = { action: 'restart' };
    const restartDelay: ErrorAction = { action: 'restart', delayMs: 5000 };
    const stop: ErrorAction = { action: 'stop' };
    const stopNotify: ErrorAction = { action: 'stop', notify: 'user' };

    expect(restart.action).toBe('restart');
    expect(restartDelay.delayMs).toBe(5000);
    expect(stop.action).toBe('stop');
    expect(stopNotify.notify).toBe('user');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run packages/core/src/services/ServiceType.test.ts`
Expected: FAIL — cannot resolve `./ServiceType.js`

- [ ] **Step 3: Write the implementation**

```typescript
// packages/core/src/services/ServiceType.ts
import type { ServiceContext } from './ServiceContext.js';

/**
 * JSONSchema type — same alias used throughout Legion.
 */
export type JSONSchema = Record<string, unknown>;

/**
 * ErrorAction — returned from onError to tell ServiceManager what to do.
 */
export type ErrorAction =
  | { action: 'restart'; delayMs?: number }
  | { action: 'stop'; notify?: string };

/**
 * ServiceInstance — a running service instance created by ServiceType.create().
 */
export interface ServiceInstance {
  /** The async run loop. Runs until context.stopped fires or the function returns. */
  run(context: ServiceContext): Promise<void>;

  /** Handle incoming communicate calls (if canReceive is true). */
  onMessage?(message: string, context: ServiceContext): Promise<string>;

  /**
   * Called when run() throws an unhandled error.
   * Returns an ErrorAction telling the ServiceManager what to do next.
   * If not defined, defaults to { action: 'stop' }.
   */
  onError?(error: Error, config: Record<string, unknown>, context: ServiceContext): Promise<ErrorAction>;

  /** Called on stop — opportunity to clean up resources. */
  stop?(): Promise<void>;
}

/**
 * ServiceType — a blueprint for creating service instances.
 *
 * Register with ServiceManager. Multiple instances (with different configs)
 * can be created from the same type.
 */
export interface ServiceType {
  /** Unique name for this service type (e.g. 'cron', 'price_watcher') */
  name: string;

  /** Human-readable description */
  description: string;

  /** JSON Schema for the service config */
  configSchema?: JSONSchema;

  /** Whether instances of this type can receive incoming messages. Default: false. */
  canReceive?: boolean;

  /** Create a new service instance with the given config. */
  create(config: Record<string, unknown>): ServiceInstance;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run packages/core/src/services/ServiceType.test.ts`
Expected: PASS (all 3 tests). The `ServiceContext` import will fail at this point since it doesn't exist yet — create a temporary stub:

```typescript
// packages/core/src/services/ServiceContext.ts (temporary stub)
export interface ServiceContext {}
```

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/services/
git commit -m "feat(services): add ServiceType, ServiceInstance, ErrorAction interfaces"
```

---

## Task 2: ServiceContext Interface and Factory

**Files:**
- Modify: `packages/core/src/services/ServiceContext.ts` (replace stub)
- Create: `packages/core/src/services/ServiceContext.test.ts`

The `ServiceContext` is the sandboxed API services use. It wraps Session.send, ToolExecutor, sleep, storage, and eventBus. The `createServiceContext()` factory builds it from workspace infrastructure.

- [ ] **Step 1: Write the test file**

```typescript
// packages/core/src/services/ServiceContext.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createServiceContext } from './ServiceContext.js';
import type { ServiceContext } from './ServiceContext.js';

describe('ServiceContext', () => {
  describe('createServiceContext', () => {
    let context: ServiceContext;
    let abortController: AbortController;
    let mockSession: any;
    let mockToolRegistry: any;
    let mockToolExecutor: any;
    let mockStorage: any;
    let mockEventBus: any;
    let mockConfig: any;
    let mockAuthEngine: any;
    let mockPendingApprovalRegistry: any;

    beforeEach(() => {
      abortController = new AbortController();
      mockSession = {
        send: vi.fn().mockResolvedValue({ status: 'success', response: 'ok' }),
      };
      mockToolRegistry = {
        get: vi.fn().mockReturnValue({
          name: 'test_tool',
          execute: vi.fn().mockResolvedValue({ status: 'success', data: 'result' }),
        }),
        resolveForParticipant: vi.fn().mockReturnValue([]),
      };
      mockToolExecutor = {
        execute: vi.fn().mockResolvedValue({ status: 'success', data: 'result' }),
      };
      mockStorage = { scope: vi.fn().mockReturnValue({}) };
      mockEventBus = { emit: vi.fn() };
      mockConfig = {};
      mockAuthEngine = {};
      mockPendingApprovalRegistry = {};

      context = createServiceContext({
        participantId: 'cron-service',
        participant: { id: 'cron-service', type: 'service', name: 'Cron', description: '', tools: {}, status: 'active' } as any,
        abortController,
        session: mockSession,
        toolRegistry: mockToolRegistry,
        config: mockConfig,
        eventBus: mockEventBus,
        storage: mockStorage,
        workspaceRoot: '/workspace',
        authEngine: mockAuthEngine,
        pendingApprovalRegistry: mockPendingApprovalRegistry,
      });
    });

    it('exposes the participant ID', () => {
      expect(context.participantId).toBe('cron-service');
    });

    it('exposes the stopped signal', () => {
      expect(context.stopped).toBe(abortController.signal);
      expect(context.stopped.aborted).toBe(false);
      abortController.abort();
      expect(context.stopped.aborted).toBe(true);
    });

    it('sleep resolves after timeout', async () => {
      vi.useFakeTimers();
      const promise = context.sleep(100);
      vi.advanceTimersByTime(100);
      await promise;
      vi.useRealTimers();
    });

    it('sleep resolves immediately when already stopped', async () => {
      abortController.abort();
      // Should resolve instantly, not hang
      await context.sleep(999999);
    });

    it('sleep resolves early when stopped mid-sleep', async () => {
      vi.useFakeTimers();
      const promise = context.sleep(10000);
      abortController.abort();
      await promise;
      vi.useRealTimers();
    });

    it('communicate delegates to session.send', async () => {
      const result = await context.communicate('target-agent', 'hello');
      expect(mockSession.send).toHaveBeenCalledWith(
        'cron-service',
        'target-agent',
        'hello',
        undefined,
        expect.objectContaining({ participant: expect.objectContaining({ id: 'cron-service' }) }),
      );
      expect(result.status).toBe('success');
    });

    it('exposes scoped storage', () => {
      expect(mockStorage.scope).toHaveBeenCalledWith('services/cron-service');
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run packages/core/src/services/ServiceContext.test.ts`
Expected: FAIL — `createServiceContext` not exported from stub

- [ ] **Step 3: Write the implementation**

```typescript
// packages/core/src/services/ServiceContext.ts
import type { Session } from '../communication/Session.js';
import type { ToolRegistry } from '../tools/ToolRegistry.js';
import type { Config } from '../config/Config.js';
import type { EventBus } from '../events/EventBus.js';
import type { Storage } from '../workspace/Storage.js';
import type { AuthEngine } from '../authorization/AuthEngine.js';
import type { PendingApprovalRegistry } from '../authorization/PendingApprovalRegistry.js';
import type { ToolResult } from '../tools/Tool.js';
import type { RuntimeResult } from '../runtime/ParticipantRuntime.js';
import type { ParticipantConfig } from '../collective/Participant.js';
import { ToolExecutor } from '../runtime/ToolExecutor.js';

/**
 * ServiceContext — the sandboxed API available to running service instances.
 *
 * Every action routes through AuthEngine / ToolExecutor — services never
 * touch raw registries directly.
 */
export interface ServiceContext {
  /** The service's participant ID */
  participantId: string;

  /** AbortSignal — fires when stop() is called */
  stopped: AbortSignal;

  /** Send a message to another participant (routes through Session.send + AuthEngine) */
  communicate(targetId: string, message: string): Promise<RuntimeResult>;

  /** Call a tool by name (routes through ToolExecutor + AuthEngine) */
  callTool(toolName: string, args: unknown): Promise<ToolResult>;

  /** Sleep helper that respects the stopped signal */
  sleep(ms: number): Promise<void>;

  /** Service-scoped storage (persisted under .legion/services/{serviceId}/) */
  storage: Storage;

  /** EventBus for emitting observable events */
  eventBus: EventBus;
}

/**
 * Options for creating a ServiceContext.
 */
export interface ServiceContextOptions {
  participantId: string;
  participant: ParticipantConfig;
  abortController: AbortController;
  session: Session;
  toolRegistry: ToolRegistry;
  config: Config;
  eventBus: EventBus;
  storage: Storage;
  workspaceRoot: string;
  authEngine: AuthEngine;
  pendingApprovalRegistry: PendingApprovalRegistry;
}

/**
 * Create a ServiceContext for a running service instance.
 */
export function createServiceContext(options: ServiceContextOptions): ServiceContext {
  const {
    participantId,
    participant,
    abortController,
    session,
    toolRegistry,
    config,
    eventBus,
    storage,
    workspaceRoot,
    authEngine,
    pendingApprovalRegistry,
  } = options;

  const scopedStorage = storage.scope(`services/${participantId}`);

  const sleep = (ms: number): Promise<void> => {
    return new Promise<void>((resolve) => {
      if (abortController.signal.aborted) {
        resolve();
        return;
      }
      const timer = setTimeout(resolve, ms);
      const onAbort = () => {
        clearTimeout(timer);
        resolve();
      };
      abortController.signal.addEventListener('abort', onAbort, { once: true });
    });
  };

  const communicate = async (targetId: string, message: string): Promise<RuntimeResult> => {
    return session.send(participantId, targetId, message, undefined, {
      participant,
      conversation: null as never, // resolved by session.send
      session,
      communicationDepth: 0,
      toolRegistry,
      config,
      eventBus,
      storage,
      workspaceRoot,
      authEngine,
      pendingApprovalRegistry,
    });
  };

  const callTool = async (toolName: string, args: unknown): Promise<ToolResult> => {
    const toolExecutor = new ToolExecutor(
      {
        participant,
        conversation: null as never,
        session,
        communicationDepth: 0,
        toolRegistry,
        config,
        eventBus,
        storage,
        workspaceRoot,
        authEngine,
        pendingApprovalRegistry,
      },
      authEngine,
    );
    return toolExecutor.execute(
      { id: `service-${participantId}-${Date.now()}`, tool: toolName, args },
      participant,
    );
  };

  return {
    participantId,
    stopped: abortController.signal,
    communicate,
    callTool,
    sleep,
    storage: scopedStorage,
    eventBus,
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run packages/core/src/services/ServiceContext.test.ts`
Expected: PASS (all 6 tests)

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/services/ServiceContext.ts packages/core/src/services/ServiceContext.test.ts
git commit -m "feat(services): add ServiceContext interface and createServiceContext factory"
```

---

## Task 3: BaseService Abstract Class

**Files:**
- Create: `packages/core/src/services/BaseService.ts`

Convenience class for authoring services with a public API. Class-based services extend `BaseService` and their `create()` method is auto-generated.

- [ ] **Step 1: Write the test (extends ServiceType.test.ts)**

Add to `packages/core/src/services/ServiceType.test.ts`:

```typescript
import { BaseService } from './BaseService.js';
import type { ServiceContext } from './ServiceContext.js';

describe('BaseService', () => {
  it('implements ServiceType interface via create()', () => {
    class TestService extends BaseService {
      name = 'test';
      description = 'Test service';
      async run(_context: ServiceContext): Promise<void> {}
    }

    const service = new TestService();
    expect(service.name).toBe('test');
    expect(service.canReceive).toBe(false);

    // create() should return the instance itself
    const instance = service.create({});
    expect(instance).toBe(service);
    expect(typeof instance.run).toBe('function');
  });

  it('allows overriding canReceive', () => {
    class ReceivableService extends BaseService {
      name = 'recv';
      description = 'Receivable';
      canReceive = true;
      async run(_context: ServiceContext): Promise<void> {}
      async onMessage(message: string, _context: ServiceContext): Promise<string> {
        return `got: ${message}`;
      }
    }

    const service = new ReceivableService();
    expect(service.canReceive).toBe(true);
    const instance = service.create({});
    expect(typeof instance.onMessage).toBe('function');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run packages/core/src/services/ServiceType.test.ts`
Expected: FAIL — cannot resolve `./BaseService.js`

- [ ] **Step 3: Write the implementation**

```typescript
// packages/core/src/services/BaseService.ts
import type { ServiceType, ServiceInstance, JSONSchema, ErrorAction } from './ServiceType.js';
import type { ServiceContext } from './ServiceContext.js';

/**
 * BaseService — abstract base class for service authoring.
 *
 * Extend this class to create services with a public API that tools
 * can access via serviceManager.getInstanceByType().
 *
 * The `create()` method returns `this` — so the class instance
 * IS the ServiceInstance. This means public methods on the class
 * (like `addJob()`, `listJobs()`) are accessible from tools.
 */
export abstract class BaseService implements ServiceType, ServiceInstance {
  abstract name: string;
  abstract description: string;
  configSchema?: JSONSchema;
  canReceive = false;

  /** Creates the service instance. For class-based services, returns `this`. */
  create(_config: Record<string, unknown>): ServiceInstance {
    return this;
  }

  /** The async run loop — must be implemented by subclasses. */
  abstract run(context: ServiceContext): Promise<void>;

  /** Override to handle incoming messages (requires canReceive = true). */
  onMessage?(_message: string, _context: ServiceContext): Promise<string>;

  /** Override to control error recovery behavior. */
  onError?(_error: Error, _config: Record<string, unknown>, _context: ServiceContext): Promise<ErrorAction>;

  /** Override to clean up resources on stop. */
  stop?(): Promise<void>;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run packages/core/src/services/ServiceType.test.ts`
Expected: PASS (all 5 tests)

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/services/BaseService.ts packages/core/src/services/ServiceType.test.ts
git commit -m "feat(services): add BaseService abstract class"
```

---

## Task 4: ServiceConfig Participant Schema

**Files:**
- Modify: `packages/core/src/collective/Participant.ts`

Add `ServiceConfigSchema` to the discriminated union so services are stored as participants.

- [ ] **Step 1: Write the test**

Add to existing `packages/core/src/collective/Collective.test.ts` or create a focused test. Add these test cases at the end inside the top-level `describe` block. (Read the existing test file first to match its style.)

Test file: `packages/core/src/collective/Collective.test.ts` — append these tests:

```typescript
describe('ServiceConfigSchema', () => {
  it('parses a valid service config', () => {
    const { ServiceConfigSchema } = require('../collective/Participant.js');
    const config = ServiceConfigSchema.parse({
      id: 'cron',
      type: 'service',
      name: 'Cron Service',
      description: 'Manages cron jobs',
      serviceType: 'cron',
      serviceConfig: {},
      canReceive: false,
      autoStart: true,
      session: 'active',
      tools: { communicate: { mode: 'auto' } },
    });
    expect(config.type).toBe('service');
    expect(config.serviceType).toBe('cron');
    expect(config.canReceive).toBe(false);
    expect(config.autoStart).toBe(true);
  });

  it('applies defaults', () => {
    const { ServiceConfigSchema } = require('../collective/Participant.js');
    const config = ServiceConfigSchema.parse({
      id: 'svc',
      type: 'service',
      name: 'Svc',
      description: 'A service',
      serviceType: 'test',
    });
    expect(config.serviceConfig).toEqual({});
    expect(config.canReceive).toBe(false);
    expect(config.autoStart).toBe(true);
    expect(config.session).toBe('active');
  });

  it('is included in AnyParticipantConfigSchema', () => {
    const { AnyParticipantConfigSchema } = require('../collective/Participant.js');
    const result = AnyParticipantConfigSchema.safeParse({
      id: 'cron',
      type: 'service',
      name: 'Cron',
      description: 'Cron service',
      serviceType: 'cron',
    });
    expect(result.success).toBe(true);
  });
});
```

Note: these tests use dynamic require since they're appended. Alternatively, add them as a new test file. **Preferred approach**: create `packages/core/src/collective/Participant.test.ts`:

```typescript
// packages/core/src/collective/Participant.test.ts
import { describe, it, expect } from 'vitest';
import {
  ServiceConfigSchema,
  AnyParticipantConfigSchema,
} from './Participant.js';

describe('ServiceConfigSchema', () => {
  it('parses a valid service config', () => {
    const config = ServiceConfigSchema.parse({
      id: 'cron',
      type: 'service',
      name: 'Cron Service',
      description: 'Manages cron jobs',
      serviceType: 'cron',
      serviceConfig: {},
      canReceive: false,
      autoStart: true,
      session: 'active',
      tools: { communicate: { mode: 'auto' } },
    });
    expect(config.type).toBe('service');
    expect(config.serviceType).toBe('cron');
    expect(config.canReceive).toBe(false);
    expect(config.autoStart).toBe(true);
  });

  it('applies defaults for optional fields', () => {
    const config = ServiceConfigSchema.parse({
      id: 'svc',
      type: 'service',
      name: 'Svc',
      description: 'A service',
      serviceType: 'test',
    });
    expect(config.serviceConfig).toEqual({});
    expect(config.canReceive).toBe(false);
    expect(config.autoStart).toBe(true);
    expect(config.session).toBe('active');
    expect(config.sessionName).toBeUndefined();
  });

  it('accepts session: named with sessionName', () => {
    const config = ServiceConfigSchema.parse({
      id: 'svc',
      type: 'service',
      name: 'Svc',
      description: 'Service',
      serviceType: 'test',
      session: 'named',
      sessionName: 'my-session',
    });
    expect(config.session).toBe('named');
    expect(config.sessionName).toBe('my-session');
  });

  it('is included in AnyParticipantConfigSchema discriminated union', () => {
    const result = AnyParticipantConfigSchema.safeParse({
      id: 'cron',
      type: 'service',
      name: 'Cron',
      description: 'Cron service',
      serviceType: 'cron',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.type).toBe('service');
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run packages/core/src/collective/Participant.test.ts`
Expected: FAIL — `ServiceConfigSchema` is not exported

- [ ] **Step 3: Add ServiceConfigSchema to Participant.ts**

In `packages/core/src/collective/Participant.ts`, add after the `MockConfigSchema` section (before the discriminated union):

```typescript
// ============================================================
// Service Config
// ============================================================

export const ServiceConfigSchema = ParticipantConfigSchema.extend({
  type: z.literal('service'),
  serviceType: z.string(),
  serviceConfig: z.record(z.unknown()).default({}),
  canReceive: z.boolean().default(false),
  autoStart: z.boolean().default(true),
  session: z.enum(['active', 'named']).default('active'),
  sessionName: z.string().optional(),
});

export type ServiceConfig = z.infer<typeof ServiceConfigSchema>;
```

Update the `ParticipantConfigSchema.type` enum to include `'service'`:

Change:
```typescript
  type: z.enum(['agent', 'user', 'mock']),
```
To:
```typescript
  type: z.enum(['agent', 'user', 'mock', 'service']),
```

Update the discriminated union:

Change:
```typescript
export const AnyParticipantConfigSchema = z.discriminatedUnion('type', [
  AgentConfigSchema,
  UserConfigSchema,
  MockConfigSchema,
]);
```
To:
```typescript
export const AnyParticipantConfigSchema = z.discriminatedUnion('type', [
  AgentConfigSchema,
  UserConfigSchema,
  MockConfigSchema,
  ServiceConfigSchema,
]);
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run packages/core/src/collective/Participant.test.ts`
Expected: PASS (all 4 tests)

- [ ] **Step 5: Run full test suite to check for regressions**

Run: `npx vitest run`
Expected: PASS — no regressions from adding a new variant to the union

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/collective/Participant.ts packages/core/src/collective/Participant.test.ts
git commit -m "feat(services): add ServiceConfigSchema to participant discriminated union"
```

---

## Task 5: Service Events

**Files:**
- Modify: `packages/core/src/events/events.ts`

Replace trigger events with service events.

- [ ] **Step 1: Write the test**

Add tests to `packages/core/src/events/events.test.ts`. Read the existing file first to match style, then append:

```typescript
describe('service events', () => {
  it('ServiceStartedEvent has expected shape', () => {
    const event: ServiceStartedEvent = {
      type: 'service:started',
      serviceId: 'cron',
      serviceType: 'cron',
      timestamp: new Date(),
    };
    expect(event.type).toBe('service:started');
  });

  it('ServiceStoppedEvent has expected shape', () => {
    const event: ServiceStoppedEvent = {
      type: 'service:stopped',
      serviceId: 'cron',
      serviceType: 'cron',
      reason: 'manual',
      timestamp: new Date(),
    };
    expect(event.type).toBe('service:stopped');
  });

  it('ServiceErrorEvent has expected shape', () => {
    const event: ServiceErrorEvent = {
      type: 'service:error',
      serviceId: 'cron',
      serviceType: 'cron',
      error: 'something broke',
      errorAction: 'restart',
      timestamp: new Date(),
    };
    expect(event.type).toBe('service:error');
  });

  it('ServiceMessageSentEvent has expected shape', () => {
    const event: ServiceMessageSentEvent = {
      type: 'service:message:sent',
      serviceId: 'cron',
      targetId: 'ur-agent',
      timestamp: new Date(),
    };
    expect(event.type).toBe('service:message:sent');
  });
});
```

Import the new event types at the top of the test file.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run packages/core/src/events/events.test.ts`
Expected: FAIL — types not exported

- [ ] **Step 3: Add service events to events.ts**

In `packages/core/src/events/events.ts`, replace the trigger event section:

Remove:
```typescript
// ── Trigger Events ──────────────────────────────────────────

export interface TriggerFiredEvent { ... }
export interface TriggerErrorEvent { ... }
export interface TriggerDeactivatedEvent { ... }
```

Add:
```typescript
// ── Service Events ──────────────────────────────────────────

export interface ServiceStartedEvent {
  type: 'service:started';
  serviceId: string;
  serviceType: string;
  timestamp: Date;
}

export interface ServiceStoppedEvent {
  type: 'service:stopped';
  serviceId: string;
  serviceType: string;
  reason: 'completed' | 'manual' | 'error';
  timestamp: Date;
}

export interface ServiceErrorEvent {
  type: 'service:error';
  serviceId: string;
  serviceType: string;
  error: string;
  errorAction: string;
  timestamp: Date;
}

export interface ServiceMessageSentEvent {
  type: 'service:message:sent';
  serviceId: string;
  targetId: string;
  timestamp: Date;
}
```

Update the `LegionEvent` union — replace the three trigger entries:

```typescript
  | TriggerFiredEvent
  | TriggerErrorEvent
  | TriggerDeactivatedEvent;
```

With:

```typescript
  | ServiceStartedEvent
  | ServiceStoppedEvent
  | ServiceErrorEvent
  | ServiceMessageSentEvent;
```

Update the `EventMap` — replace the three trigger entries:

```typescript
  'trigger:fired': TriggerFiredEvent;
  'trigger:error': TriggerErrorEvent;
  'trigger:deactivated': TriggerDeactivatedEvent;
```

With:

```typescript
  'service:started': ServiceStartedEvent;
  'service:stopped': ServiceStoppedEvent;
  'service:error': ServiceErrorEvent;
  'service:message:sent': ServiceMessageSentEvent;
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run packages/core/src/events/events.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/events/events.ts packages/core/src/events/events.test.ts
git commit -m "feat(services): replace trigger events with service events"
```

---

## Task 6: Config Schema — Replace Trigger Config with Services Config

**Files:**
- Modify: `packages/core/src/config/ConfigSchema.ts`
- Modify: `packages/core/src/config/ConfigSchema.test.ts`

- [ ] **Step 1: Write the test**

Read existing `packages/core/src/config/ConfigSchema.test.ts` first. Add tests:

```typescript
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run packages/core/src/config/ConfigSchema.test.ts`
Expected: FAIL — `config.services` is undefined

- [ ] **Step 3: Update ConfigSchema.ts**

In `packages/core/src/config/ConfigSchema.ts`, replace:

```typescript
  /** Directory to scan for workspace-local trigger type JS modules. */
  triggersDir: z.string().default('./triggers'),

  /** Trigger daemon configuration. */
  triggerDaemon: z.object({
    enabled: z.boolean().default(false),
    registryPath: z.string().default('.legion/triggers/registry.json'),
    daemonTickMs: z.number().default(5000),
  }).default({}),
```

With:

```typescript
  /** Services configuration. */
  services: z.object({
    /** Whether to start services on workspace initialization. */
    enabled: z.boolean().default(true),
    /** Directory to scan for workspace-local service type JS modules. */
    servicesDir: z.string().default('./services'),
  }).default({}),
```

Also remove the `triggersDir` line if it exists separately from the `triggerDaemon` block.

Add `ServicesConfig` to the type exports at the bottom of the file:

```typescript
export type ServicesConfig = z.infer<typeof WorkspaceConfigSchema>['services'];
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run packages/core/src/config/ConfigSchema.test.ts`
Expected: PASS

- [ ] **Step 5: Run full test suite, fix any references to old config keys**

Run: `npx vitest run`
Expected: Some trigger tests may fail (expected — they'll be removed later). Core config tests should pass.

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/config/ConfigSchema.ts packages/core/src/config/ConfigSchema.test.ts
git commit -m "feat(services): replace trigger config with services config in schema"
```

---

## Task 7: ServiceManager

**Files:**
- Create: `packages/core/src/services/ServiceManager.ts`
- Create: `packages/core/src/services/ServiceManager.test.ts`

The `ServiceManager` is the heart of the system — it manages service type registration, instance lifecycle (start/stop), error recovery via ErrorAction, and provides `getInstance()`/`getInstanceByType()` for tools.

- [ ] **Step 1: Write the test file**

```typescript
// packages/core/src/services/ServiceManager.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ServiceManager } from './ServiceManager.js';
import type { ServiceType, ServiceInstance } from './ServiceType.js';
import type { ServiceContext } from './ServiceContext.js';

// Minimal mock infrastructure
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

function createTestServiceType(overrides?: Partial<ServiceType>): ServiceType {
  return {
    name: 'test',
    description: 'Test service',
    create(_config) {
      return {
        async run(context: ServiceContext) {
          // Wait until stopped
          while (!context.stopped.aborted) {
            await context.sleep(100);
          }
        },
      };
    },
    ...overrides,
  };
}

describe('ServiceManager', () => {
  let manager: ServiceManager;
  let mockOptions: ReturnType<typeof createMockOptions>;

  beforeEach(() => {
    mockOptions = createMockOptions();
    manager = new ServiceManager(mockOptions);
  });

  afterEach(async () => {
    await manager.stopAll();
  });

  describe('registerType', () => {
    it('registers a service type', () => {
      manager.registerType(createTestServiceType());
      expect(manager.listTypes()).toHaveLength(1);
      expect(manager.listTypes()[0].name).toBe('test');
    });
  });

  describe('start', () => {
    it('starts a service instance', async () => {
      manager.registerType(createTestServiceType());
      await manager.start({
        id: 'test-1',
        type: 'service',
        name: 'Test',
        description: 'Test',
        serviceType: 'test',
        serviceConfig: {},
        canReceive: false,
        autoStart: true,
        session: 'active',
        tools: {},
        status: 'active',
        approvalAuthority: {},
      } as any);

      expect(manager.listRunning()).toHaveLength(1);
      expect(manager.getInstance('test-1')).toBeDefined();
      expect(mockOptions.eventBus.emit).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'service:started', serviceId: 'test-1' }),
      );
    });

    it('rejects unknown service type', async () => {
      await expect(
        manager.start({
          id: 'bad',
          type: 'service',
          name: 'Bad',
          description: '',
          serviceType: 'nonexistent',
          serviceConfig: {},
          canReceive: false,
          autoStart: true,
          session: 'active',
          tools: {},
          status: 'active',
          approvalAuthority: {},
        } as any),
      ).rejects.toThrow('Unknown service type');
    });
  });

  describe('stop', () => {
    it('stops a running service', async () => {
      manager.registerType(createTestServiceType());
      await manager.start({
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
      } as any);

      await manager.stop('test-1');
      expect(manager.listRunning()).toHaveLength(0);
      expect(manager.getInstance('test-1')).toBeUndefined();
    });
  });

  describe('getInstanceByType', () => {
    it('returns instance by service type name', async () => {
      manager.registerType(createTestServiceType());
      await manager.start({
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
      } as any);

      expect(manager.getInstanceByType('test')).toBeDefined();
      expect(manager.getInstanceByType('nonexistent')).toBeUndefined();
    });
  });

  describe('error handling', () => {
    it('stops service when run() throws and no onError handler', async () => {
      const type = createTestServiceType({
        create() {
          return {
            async run() {
              throw new Error('boom');
            },
          };
        },
      });
      manager.registerType(type);

      await manager.start({
        id: 'crash',
        type: 'service',
        name: 'Crash',
        description: '',
        serviceType: 'test',
        serviceConfig: {},
        canReceive: false,
        autoStart: true,
        session: 'active',
        tools: {},
        status: 'active',
        approvalAuthority: {},
      } as any);

      // Give the run promise time to reject and error handler to execute
      await vi.waitFor(() => {
        expect(manager.listRunning()).toHaveLength(0);
      });

      expect(mockOptions.eventBus.emit).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'service:error', serviceId: 'crash' }),
      );
    });

    it('restarts service when onError returns restart', async () => {
      let runCount = 0;
      const type = createTestServiceType({
        create() {
          return {
            async run(context: ServiceContext) {
              runCount++;
              if (runCount === 1) {
                throw new Error('first run fails');
              }
              // Second run succeeds — wait for stop
              while (!context.stopped.aborted) {
                await context.sleep(50);
              }
            },
            async onError() {
              return { action: 'restart' as const };
            },
          };
        },
      });
      manager.registerType(type);

      await manager.start({
        id: 'restartable',
        type: 'service',
        name: 'Restartable',
        description: '',
        serviceType: 'test',
        serviceConfig: {},
        canReceive: false,
        autoStart: true,
        session: 'active',
        tools: {},
        status: 'active',
        approvalAuthority: {},
      } as any);

      // Wait for second run to start
      await vi.waitFor(() => {
        expect(runCount).toBe(2);
      });

      expect(manager.listRunning()).toHaveLength(1);
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run packages/core/src/services/ServiceManager.test.ts`
Expected: FAIL — cannot resolve `./ServiceManager.js`

- [ ] **Step 3: Write the implementation**

```typescript
// packages/core/src/services/ServiceManager.ts
import type { ServiceType, ServiceInstance, ErrorAction } from './ServiceType.js';
import type { ServiceContext, ServiceContextOptions } from './ServiceContext.js';
import { createServiceContext } from './ServiceContext.js';
import type { ServiceConfig } from '../collective/Participant.js';
import type { Session } from '../communication/Session.js';
import type { ToolRegistry } from '../tools/ToolRegistry.js';
import type { Config } from '../config/Config.js';
import type { EventBus } from '../events/EventBus.js';
import type { Storage } from '../workspace/Storage.js';
import type { AuthEngine } from '../authorization/AuthEngine.js';
import type { PendingApprovalRegistry } from '../authorization/PendingApprovalRegistry.js';

export interface ServiceManagerOptions {
  session?: Session;
  toolRegistry: ToolRegistry;
  config: Config;
  eventBus: EventBus;
  storage: Storage;
  workspaceRoot: string;
  authEngine: AuthEngine;
  pendingApprovalRegistry: PendingApprovalRegistry;
}

interface RunningService {
  config: ServiceConfig;
  instance: ServiceInstance;
  abortController: AbortController;
  startedAt: Date;
  runPromise: Promise<void>;
}

export interface RunningServiceInfo {
  id: string;
  serviceType: string;
  name: string;
  startedAt: Date;
}

export interface ServiceTypeInfo {
  name: string;
  description: string;
  canReceive: boolean;
}

export class ServiceManager {
  private types = new Map<string, ServiceType>();
  private instances = new Map<string, RunningService>();
  private options: ServiceManagerOptions;
  private _session: Session | null;

  constructor(options: ServiceManagerOptions) {
    this.options = options;
    this._session = options.session ?? null;
  }

  /** Set the active session for service context building. */
  setSession(session: Session | null): void {
    this._session = session;
  }

  /** Register a service type (built-in or custom). */
  registerType(type: ServiceType): void {
    this.types.set(type.name, type);
  }

  /** Start a service instance for the given ServiceConfig participant. */
  async start(config: ServiceConfig): Promise<void> {
    const type = this.types.get(config.serviceType);
    if (!type) {
      throw new Error(
        `Unknown service type "${config.serviceType}". ` +
          `Available: ${Array.from(this.types.keys()).join(', ')}`,
      );
    }

    const instance = type.create(config.serviceConfig ?? {});
    const abortController = new AbortController();

    const session = this._session;
    if (!session) {
      throw new Error('Cannot start service: no active session');
    }

    const context = this.buildContext(config, abortController, session);

    this.options.eventBus.emit({
      type: 'service:started' as const,
      serviceId: config.id,
      serviceType: config.serviceType,
      timestamp: new Date(),
    });

    const runPromise = this.runWithErrorHandling(instance, config, context, abortController);

    this.instances.set(config.id, {
      config,
      instance,
      abortController,
      startedAt: new Date(),
      runPromise,
    });
  }

  /** Stop a running service instance. */
  async stop(serviceId: string): Promise<void> {
    const running = this.instances.get(serviceId);
    if (!running) return;

    running.abortController.abort();

    try {
      await running.instance.stop?.();
    } catch {
      // stop() cleanup errors are swallowed
    }

    // Wait for the run promise with a timeout
    await Promise.race([
      running.runPromise,
      new Promise<void>((resolve) => setTimeout(resolve, 5000)),
    ]);

    this.instances.delete(serviceId);

    this.options.eventBus.emit({
      type: 'service:stopped' as const,
      serviceId,
      serviceType: running.config.serviceType,
      reason: 'manual' as const,
      timestamp: new Date(),
    });
  }

  /** Stop all running services. */
  async stopAll(): Promise<void> {
    const ids = Array.from(this.instances.keys());
    await Promise.all(ids.map((id) => this.stop(id)));
  }

  /** Get a running service instance by participant ID. */
  getInstance(serviceId: string): ServiceInstance | undefined {
    return this.instances.get(serviceId)?.instance;
  }

  /** Get a running service instance by service type name. */
  getInstanceByType(typeName: string): ServiceInstance | undefined {
    for (const running of this.instances.values()) {
      if (running.config.serviceType === typeName) {
        return running.instance;
      }
    }
    return undefined;
  }

  /** List all running services. */
  listRunning(): RunningServiceInfo[] {
    return Array.from(this.instances.values()).map((r) => ({
      id: r.config.id,
      serviceType: r.config.serviceType,
      name: r.config.name,
      startedAt: r.startedAt,
    }));
  }

  /** List all registered service types. */
  listTypes(): ServiceTypeInfo[] {
    return Array.from(this.types.values()).map((t) => ({
      name: t.name,
      description: t.description,
      canReceive: t.canReceive ?? false,
    }));
  }

  /** Build a ServiceContext for a service config. */
  buildContext(
    config: ServiceConfig,
    abortController: AbortController,
    session: Session,
  ): ServiceContext {
    return createServiceContext({
      participantId: config.id,
      participant: config,
      abortController,
      session,
      toolRegistry: this.options.toolRegistry,
      config: this.options.config,
      eventBus: this.options.eventBus,
      storage: this.options.storage,
      workspaceRoot: this.options.workspaceRoot,
      authEngine: this.options.authEngine,
      pendingApprovalRegistry: this.options.pendingApprovalRegistry,
    });
  }

  private async runWithErrorHandling(
    instance: ServiceInstance,
    config: ServiceConfig,
    context: ServiceContext,
    abortController: AbortController,
  ): Promise<void> {
    try {
      await instance.run(context);

      // Natural completion — remove from instances
      this.instances.delete(config.id);
      this.options.eventBus.emit({
        type: 'service:stopped' as const,
        serviceId: config.id,
        serviceType: config.serviceType,
        reason: 'completed' as const,
        timestamp: new Date(),
      });
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));

      let errorAction: ErrorAction = { action: 'stop' };

      if (instance.onError) {
        try {
          errorAction = await instance.onError(err, config.serviceConfig ?? {}, context);
        } catch {
          // onError itself failed — default to stop
          errorAction = { action: 'stop' };
        }
      }

      this.options.eventBus.emit({
        type: 'service:error' as const,
        serviceId: config.id,
        serviceType: config.serviceType,
        error: err.message,
        errorAction: errorAction.action,
        timestamp: new Date(),
      });

      if (errorAction.action === 'restart') {
        // Remove old instance
        this.instances.delete(config.id);

        const delayMs = 'delayMs' in errorAction ? errorAction.delayMs : undefined;
        if (delayMs && delayMs > 0) {
          await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
        }

        // Restart
        await this.start(config);
      } else {
        // Stop
        this.instances.delete(config.id);

        if ('notify' in errorAction && errorAction.notify) {
          const session = this._session;
          if (session) {
            try {
              await session.send(
                config.id,
                errorAction.notify,
                `Service "${config.name}" stopped due to error: ${err.message}`,
              );
            } catch {
              // Best-effort notification
            }
          }
        }

        this.options.eventBus.emit({
          type: 'service:stopped' as const,
          serviceId: config.id,
          serviceType: config.serviceType,
          reason: 'error' as const,
          timestamp: new Date(),
        });
      }
    }
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run packages/core/src/services/ServiceManager.test.ts`
Expected: PASS (all tests). Note: the error handling tests use `vi.waitFor()` because `runWithErrorHandling` executes as a detached promise.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/services/ServiceManager.ts packages/core/src/services/ServiceManager.test.ts
git commit -m "feat(services): add ServiceManager with lifecycle and error handling"
```

---

## Task 8: ServiceRuntime

**Files:**
- Create: `packages/core/src/services/ServiceRuntime.ts`
- Create: `packages/core/src/services/ServiceRuntime.test.ts`

The `ServiceRuntime` extends `ParticipantRuntime` and handles incoming `communicate` calls to services by delegating to `onMessage`.

- [ ] **Step 1: Write the test file**

```typescript
// packages/core/src/services/ServiceRuntime.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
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

function createMockContext(serviceConfig: any): RuntimeContext {
  return {
    participant: serviceConfig,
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
    serviceManager: {} as any,
  } as unknown as RuntimeContext;
}

describe('ServiceRuntime', () => {
  let runtime: ServiceRuntime;

  it('returns error when service canReceive is false', async () => {
    const manager = createMockServiceManager();
    runtime = new ServiceRuntime(manager);

    const ctx = createMockContext({
      id: 'svc',
      type: 'service',
      name: 'Test Svc',
      canReceive: false,
    });

    const result = await runtime.handleMessage('hello', ctx);
    expect(result.status).toBe('error');
    expect(result.error).toContain('does not accept incoming messages');
  });

  it('returns error when service is not running', async () => {
    const manager = createMockServiceManager({
      getInstance: vi.fn().mockReturnValue(undefined),
    });
    runtime = new ServiceRuntime(manager);

    const ctx = createMockContext({
      id: 'svc',
      type: 'service',
      name: 'Test Svc',
      canReceive: true,
    });

    const result = await runtime.handleMessage('hello', ctx);
    expect(result.status).toBe('error');
    expect(result.error).toContain('not currently running');
  });

  it('returns error when service has no onMessage handler', async () => {
    const manager = createMockServiceManager({
      getInstance: vi.fn().mockReturnValue({
        run: vi.fn(),
        // no onMessage
      }),
    });
    runtime = new ServiceRuntime(manager);

    const ctx = createMockContext({
      id: 'svc',
      type: 'service',
      name: 'Test Svc',
      canReceive: true,
    });

    const result = await runtime.handleMessage('hello', ctx);
    expect(result.status).toBe('error');
    expect(result.error).toContain('no message handler');
  });

  it('delegates to onMessage and returns response', async () => {
    const mockOnMessage = vi.fn().mockResolvedValue('pong');
    const manager = createMockServiceManager({
      getInstance: vi.fn().mockReturnValue({
        run: vi.fn(),
        onMessage: mockOnMessage,
      }),
      buildContext: vi.fn().mockReturnValue({ participantId: 'svc' }),
    });
    runtime = new ServiceRuntime(manager);

    const ctx = createMockContext({
      id: 'svc',
      type: 'service',
      name: 'Test Svc',
      canReceive: true,
    });

    const result = await runtime.handleMessage('ping', ctx);
    expect(result.status).toBe('success');
    expect(result.response).toBe('pong');
    expect(mockOnMessage).toHaveBeenCalledWith('ping', expect.anything());
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run packages/core/src/services/ServiceRuntime.test.ts`
Expected: FAIL — cannot resolve `./ServiceRuntime.js`

- [ ] **Step 3: Write the implementation**

```typescript
// packages/core/src/services/ServiceRuntime.ts
import { ParticipantRuntime } from '../runtime/ParticipantRuntime.js';
import type { RuntimeContext, RuntimeResult } from '../runtime/ParticipantRuntime.js';
import type { ServiceManager } from './ServiceManager.js';
import type { ServiceConfig } from '../collective/Participant.js';

/**
 * ServiceRuntime — handles incoming communicate calls to services.
 *
 * Registered in RuntimeRegistry as 'service' → ServiceRuntime.
 */
export class ServiceRuntime extends ParticipantRuntime {
  constructor(private serviceManager: ServiceManager) {
    super();
  }

  async handleMessage(message: string, context: RuntimeContext): Promise<RuntimeResult> {
    const serviceConfig = context.participant as ServiceConfig;

    if (!serviceConfig.canReceive) {
      return {
        status: 'error',
        error: `Service "${serviceConfig.name}" does not accept incoming messages.`,
      };
    }

    const instance = this.serviceManager.getInstance(serviceConfig.id);
    if (!instance) {
      return {
        status: 'error',
        error: `Service "${serviceConfig.name}" is not currently running.`,
      };
    }

    if (!instance.onMessage) {
      return {
        status: 'error',
        error: `Service "${serviceConfig.name}" has no message handler.`,
      };
    }

    const serviceContext = this.serviceManager.buildContext(
      serviceConfig,
      new AbortController(),
      context.session,
    );
    const response = await instance.onMessage(message, serviceContext);

    return { status: 'success', response };
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run packages/core/src/services/ServiceRuntime.test.ts`
Expected: PASS (all 4 tests)

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/services/ServiceRuntime.ts packages/core/src/services/ServiceRuntime.test.ts
git commit -m "feat(services): add ServiceRuntime for handling incoming messages to services"
```

---

## Task 9: Service Loader

**Files:**
- Create: `packages/core/src/services/service-loader.ts`
- Create: `packages/core/src/services/service-loader.test.ts`

Loads custom `ServiceType` definitions from a workspace `services/` directory. Same pattern as `WorkspaceToolLoader` and `loadWorkspaceTriggerTypes`.

- [ ] **Step 1: Write the test file**

```typescript
// packages/core/src/services/service-loader.test.ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { loadWorkspaceServiceTypes } from './service-loader.js';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp } from 'node:fs/promises';

describe('loadWorkspaceServiceTypes', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'legion-service-loader-'));
  });

  afterEach(() => rmSync(dir, { recursive: true }));

  it('returns empty array when directory does not exist', async () => {
    const types = await loadWorkspaceServiceTypes(join(dir, 'nonexistent'));
    expect(types).toEqual([]);
  });

  it('loads a valid service type from .mjs file', async () => {
    writeFileSync(
      join(dir, 'test-service.mjs'),
      `export default {
        name: 'test',
        description: 'A test service',
        create(config) {
          return {
            async run(context) {}
          };
        }
      };`,
    );

    const types = await loadWorkspaceServiceTypes(dir);
    expect(types).toHaveLength(1);
    expect(types[0].name).toBe('test');
  });

  it('skips files without valid service type exports', async () => {
    writeFileSync(
      join(dir, 'invalid.mjs'),
      `export default { foo: 'bar' };`,
    );

    const types = await loadWorkspaceServiceTypes(dir);
    expect(types).toHaveLength(0);
  });

  it('ignores non-js files', async () => {
    writeFileSync(join(dir, 'readme.md'), '# not a service');
    const types = await loadWorkspaceServiceTypes(dir);
    expect(types).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run packages/core/src/services/service-loader.test.ts`
Expected: FAIL — cannot resolve `./service-loader.js`

- [ ] **Step 3: Write the implementation**

```typescript
// packages/core/src/services/service-loader.ts
import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ServiceType } from './ServiceType.js';

/**
 * Validate that an object looks like a ServiceType.
 */
function isValidServiceType(obj: unknown): obj is ServiceType {
  return (
    typeof obj === 'object' &&
    obj !== null &&
    typeof (obj as ServiceType).name === 'string' &&
    typeof (obj as ServiceType).description === 'string' &&
    typeof (obj as ServiceType).create === 'function'
  );
}

/**
 * Load workspace-local service type definitions from a directory.
 *
 * Scans for `.js` and `.mjs` files. Each file should default-export
 * a ServiceType-shaped object or a class that extends BaseService.
 */
export async function loadWorkspaceServiceTypes(dir: string): Promise<ServiceType[]> {
  if (!existsSync(dir)) return [];

  const files = (await readdir(dir)).filter(
    (f) => f.endsWith('.js') || f.endsWith('.mjs'),
  );

  const types: ServiceType[] = [];

  for (const file of files) {
    try {
      const fullPath = pathToFileURL(resolve(join(dir, file))).href;
      const mod = await import(fullPath);
      const exported = mod.default;

      if (isValidServiceType(exported)) {
        types.push(exported);
      }
    } catch {
      // Skip files that fail to load
    }
  }

  return types;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run packages/core/src/services/service-loader.test.ts`
Expected: PASS (all 4 tests)

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/services/service-loader.ts packages/core/src/services/service-loader.test.ts
git commit -m "feat(services): add workspace service type loader"
```

---

## Task 10: Built-in CronService

**Files:**
- Create: `packages/core/src/services/built-in/cron.ts`
- Create: `packages/core/src/services/built-in/cron.test.ts`

The CronService manages scheduled cron jobs, fires messages to agents on schedule. It replaces the old `cronTrigger` + `TriggerRegistry` combination.

- [ ] **Step 1: Write the test file**

```typescript
// packages/core/src/services/built-in/cron.test.ts
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { CronService, type CronJobConfig } from './cron.js';
import type { ServiceContext } from '../ServiceContext.js';

function createMockContext(overrides?: Partial<ServiceContext>): ServiceContext {
  const abortController = new AbortController();
  return {
    participantId: 'cron-service',
    stopped: abortController.signal,
    communicate: vi.fn().mockResolvedValue({ status: 'success' }),
    callTool: vi.fn().mockResolvedValue({ status: 'success' }),
    sleep: vi.fn().mockImplementation(async () => {
      // Abort after first sleep to stop the loop
      abortController.abort();
    }),
    storage: {
      readJSON: vi.fn().mockResolvedValue(null),
      writeJSON: vi.fn(),
      exists: vi.fn().mockResolvedValue(false),
    } as any,
    eventBus: { emit: vi.fn() } as any,
    _abortController: abortController,
    ...overrides,
  } as any;
}

describe('CronService', () => {
  let service: CronService;

  beforeEach(() => {
    service = new CronService();
  });

  describe('metadata', () => {
    it('has correct name and description', () => {
      expect(service.name).toBe('cron');
      expect(service.description).toBeTruthy();
      expect(service.canReceive).toBe(false);
    });
  });

  describe('job management', () => {
    it('addJob returns a job ID', () => {
      const id = service.addJob({
        schedule: '*/5 * * * *',
        targetAgent: 'ur-agent',
        message: 'Check reports',
      });
      expect(typeof id).toBe('string');
      expect(id.length).toBeGreaterThan(0);
    });

    it('listJobs returns added jobs', () => {
      service.addJob({ schedule: '0 9 * * *', targetAgent: 'a', message: 'm1' });
      service.addJob({ schedule: '0 17 * * *', targetAgent: 'b', message: 'm2' });

      const jobs = service.listJobs();
      expect(jobs).toHaveLength(2);
      expect(jobs[0].targetAgent).toBe('a');
      expect(jobs[1].targetAgent).toBe('b');
    });

    it('cancelJob removes a job', () => {
      const id = service.addJob({ schedule: '0 9 * * *', targetAgent: 'a', message: 'm' });
      expect(service.cancelJob(id)).toBe(true);
      expect(service.listJobs()).toHaveLength(0);
    });

    it('cancelJob returns false for unknown ID', () => {
      expect(service.cancelJob('nonexistent')).toBe(false);
    });
  });

  describe('create()', () => {
    it('returns self as ServiceInstance', () => {
      const instance = service.create({});
      expect(instance).toBe(service);
    });
  });

  describe('run()', () => {
    it('runs until stopped', async () => {
      const ctx = createMockContext();
      await service.run(ctx);
      // Should have called sleep at least once
      expect(ctx.sleep).toHaveBeenCalled();
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run packages/core/src/services/built-in/cron.test.ts`
Expected: FAIL — cannot resolve `./cron.js`

- [ ] **Step 3: Write the implementation**

```typescript
// packages/core/src/services/built-in/cron.ts
import { BaseService } from '../BaseService.js';
import type { ServiceContext } from '../ServiceContext.js';
import type { ErrorAction } from '../ServiceType.js';
import { randomUUID } from 'node:crypto';

export interface CronJobConfig {
  schedule: string;
  targetAgent: string;
  message: string;
}

export interface CronJob {
  id: string;
  schedule: string;
  targetAgent: string;
  message: string;
  lastFired?: string;
  createdAt: string;
}

const STORAGE_KEY = 'cron-jobs.json';

/**
 * CronService — manages scheduled cron jobs that fire messages to agents.
 *
 * Jobs are persisted to service-scoped storage so they survive restarts.
 * The run loop checks every second for due jobs using cron expression matching.
 */
export class CronService extends BaseService {
  name = 'cron';
  description = 'Manages scheduled cron jobs that send messages to agents on a schedule';
  canReceive = false;
  configSchema = {
    type: 'object',
    properties: {},
  };

  private jobs = new Map<string, CronJob>();

  addJob(config: CronJobConfig): string {
    const id = randomUUID();
    const job: CronJob = {
      id,
      schedule: config.schedule,
      targetAgent: config.targetAgent,
      message: config.message,
      createdAt: new Date().toISOString(),
    };
    this.jobs.set(id, job);
    return id;
  }

  listJobs(): CronJob[] {
    return Array.from(this.jobs.values());
  }

  cancelJob(id: string): boolean {
    return this.jobs.delete(id);
  }

  getJob(id: string): CronJob | undefined {
    return this.jobs.get(id);
  }

  async onError(error: Error, _config: Record<string, unknown>, context: ServiceContext): Promise<ErrorAction> {
    try {
      await context.communicate('user', `Cron service error: ${error.message}. Restarting...`);
    } catch {
      // Best-effort notification
    }
    return { action: 'restart', delayMs: 5000 };
  }

  async run(context: ServiceContext): Promise<void> {
    // Load persisted jobs
    await this.loadJobs(context);

    while (!context.stopped.aborted) {
      const now = new Date();
      for (const job of this.jobs.values()) {
        if (this.isDue(job, now)) {
          await context.communicate(job.targetAgent, job.message);
          job.lastFired = now.toISOString();

          context.eventBus.emit({
            type: 'service:message:sent' as const,
            serviceId: context.participantId,
            targetId: job.targetAgent,
            timestamp: now,
          });
        }
      }

      // Persist after each tick
      await this.persistJobs(context);

      await context.sleep(1000);
    }

    // Persist on shutdown
    await this.persistJobs(context);
  }

  /**
   * Check if a cron job is due to fire.
   * Uses minute-level matching against the current time.
   */
  private isDue(job: CronJob, now: Date): boolean {
    // Parse cron expression: minute hour dayOfMonth month dayOfWeek
    const parts = job.schedule.split(/\s+/);
    if (parts.length < 5) return false;

    // Only fire once per minute — check if we already fired this minute
    if (job.lastFired) {
      const lastFired = new Date(job.lastFired);
      if (
        lastFired.getMinutes() === now.getMinutes() &&
        lastFired.getHours() === now.getHours() &&
        lastFired.getDate() === now.getDate() &&
        lastFired.getMonth() === now.getMonth()
      ) {
        return false;
      }
    }

    const [minute, hour, dayOfMonth, month, dayOfWeek] = parts;
    return (
      this.matchField(minute, now.getMinutes()) &&
      this.matchField(hour, now.getHours()) &&
      this.matchField(dayOfMonth, now.getDate()) &&
      this.matchField(month, now.getMonth() + 1) &&
      this.matchField(dayOfWeek, now.getDay())
    );
  }

  /** Match a single cron field (supports *, number, and */n). */
  private matchField(field: string, value: number): boolean {
    if (field === '*') return true;

    // */n — every n
    if (field.startsWith('*/')) {
      const step = parseInt(field.slice(2), 10);
      return !isNaN(step) && step > 0 && value % step === 0;
    }

    // Comma-separated values
    if (field.includes(',')) {
      return field.split(',').some((v) => parseInt(v, 10) === value);
    }

    // Range: a-b
    if (field.includes('-')) {
      const [start, end] = field.split('-').map((v) => parseInt(v, 10));
      return value >= start && value <= end;
    }

    // Exact match
    return parseInt(field, 10) === value;
  }

  private async loadJobs(context: ServiceContext): Promise<void> {
    try {
      const data = await context.storage.readJSON(STORAGE_KEY);
      if (Array.isArray(data)) {
        for (const job of data) {
          if (job.id && job.schedule && job.targetAgent && job.message) {
            this.jobs.set(job.id, job as CronJob);
          }
        }
      }
    } catch {
      // No saved jobs — fresh start
    }
  }

  private async persistJobs(context: ServiceContext): Promise<void> {
    try {
      await context.storage.writeJSON(STORAGE_KEY, Array.from(this.jobs.values()));
    } catch {
      // Best-effort persistence
    }
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run packages/core/src/services/built-in/cron.test.ts`
Expected: PASS (all tests)

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/services/built-in/cron.ts packages/core/src/services/built-in/cron.test.ts
git commit -m "feat(services): add built-in CronService"
```

---

## Task 11: Cron Tools

**Files:**
- Create: `packages/core/src/tools/cron-tools.ts`
- Create: `packages/core/src/tools/cron-tools.test.ts`

These tools allow agents to programmatically interact with the CronService via `context.serviceManager`.

- [ ] **Step 1: Write the test file**

```typescript
// packages/core/src/tools/cron-tools.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { registerCronJobTool, listCronJobsTool, cancelCronJobTool } from './cron-tools.js';
import { CronService } from '../services/built-in/cron.js';

function createMockContext(cronService?: CronService) {
  return {
    serviceManager: {
      getInstanceByType: vi.fn().mockReturnValue(cronService),
    },
  } as any;
}

describe('cron tools', () => {
  let cronService: CronService;

  beforeEach(() => {
    cronService = new CronService();
  });

  describe('register_cron_job', () => {
    it('registers a cron job', async () => {
      const ctx = createMockContext(cronService);
      const result = await registerCronJobTool.execute(
        { schedule: '0 9 * * *', targetAgent: 'ur-agent', message: 'hello' },
        ctx,
      );
      expect(result.status).toBe('success');
      expect((result.data as any).jobId).toBeTruthy();
      expect(cronService.listJobs()).toHaveLength(1);
    });

    it('returns error when cron service is not running', async () => {
      const ctx = createMockContext(undefined);
      const result = await registerCronJobTool.execute(
        { schedule: '0 9 * * *', targetAgent: 'a', message: 'm' },
        ctx,
      );
      expect(result.status).toBe('error');
      expect(result.error).toContain('not running');
    });
  });

  describe('list_cron_jobs', () => {
    it('lists all cron jobs', async () => {
      const ctx = createMockContext(cronService);
      cronService.addJob({ schedule: '0 9 * * *', targetAgent: 'a', message: 'm1' });
      cronService.addJob({ schedule: '0 17 * * *', targetAgent: 'b', message: 'm2' });

      const result = await listCronJobsTool.execute({}, ctx);
      expect(result.status).toBe('success');
      expect((result.data as any[]).length).toBe(2);
    });
  });

  describe('cancel_cron_job', () => {
    it('cancels a cron job by ID', async () => {
      const ctx = createMockContext(cronService);
      const id = cronService.addJob({ schedule: '0 9 * * *', targetAgent: 'a', message: 'm' });

      const result = await cancelCronJobTool.execute({ jobId: id }, ctx);
      expect(result.status).toBe('success');
      expect(cronService.listJobs()).toHaveLength(0);
    });

    it('returns error for unknown job ID', async () => {
      const ctx = createMockContext(cronService);
      const result = await cancelCronJobTool.execute({ jobId: 'nonexistent' }, ctx);
      expect(result.status).toBe('error');
    });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run packages/core/src/tools/cron-tools.test.ts`
Expected: FAIL — cannot resolve `./cron-tools.js`

- [ ] **Step 3: Write the implementation**

```typescript
// packages/core/src/tools/cron-tools.ts
import type { Tool, ToolResult, ToolContext } from './Tool.js';
import type { CronService } from '../services/built-in/cron.js';

export const registerCronJobTool: Tool = {
  name: 'register_cron_job',
  description:
    'Register a new cron job that sends a message to an agent on a schedule. ' +
    'Uses standard cron syntax: minute hour dayOfMonth month dayOfWeek.',
  parameters: {
    type: 'object',
    properties: {
      schedule: {
        type: 'string',
        description: 'Cron expression (e.g. "0 9 * * MON" for Monday 9am)',
      },
      targetAgent: {
        type: 'string',
        description: 'The participant ID to send the message to when the cron fires',
      },
      message: {
        type: 'string',
        description: 'The message to send to the target agent',
      },
    },
    required: ['schedule', 'targetAgent', 'message'],
  },
  async execute(args: unknown, context: ToolContext): Promise<ToolResult> {
    const { schedule, targetAgent, message } = args as {
      schedule: string;
      targetAgent: string;
      message: string;
    };

    const cron = context.serviceManager?.getInstanceByType('cron') as CronService | undefined;
    if (!cron) {
      return { status: 'error', error: 'Cron service is not running' };
    }

    const jobId = cron.addJob({ schedule, targetAgent, message });
    return { status: 'success', data: { jobId, schedule, targetAgent } };
  },
};

export const listCronJobsTool: Tool = {
  name: 'list_cron_jobs',
  description: 'List all registered cron jobs and their schedules.',
  parameters: {
    type: 'object',
    properties: {},
  },
  async execute(_args: unknown, context: ToolContext): Promise<ToolResult> {
    const cron = context.serviceManager?.getInstanceByType('cron') as CronService | undefined;
    if (!cron) {
      return { status: 'error', error: 'Cron service is not running' };
    }

    return { status: 'success', data: cron.listJobs() };
  },
};

export const cancelCronJobTool: Tool = {
  name: 'cancel_cron_job',
  description: 'Cancel a registered cron job by its ID.',
  parameters: {
    type: 'object',
    properties: {
      jobId: {
        type: 'string',
        description: 'The ID of the cron job to cancel',
      },
    },
    required: ['jobId'],
  },
  async execute(args: unknown, context: ToolContext): Promise<ToolResult> {
    const { jobId } = args as { jobId: string };

    const cron = context.serviceManager?.getInstanceByType('cron') as CronService | undefined;
    if (!cron) {
      return { status: 'error', error: 'Cron service is not running' };
    }

    const removed = cron.cancelJob(jobId);
    if (!removed) {
      return { status: 'error', error: `No cron job found with ID "${jobId}"` };
    }

    return { status: 'success', data: { jobId, cancelled: true } };
  },
};

export const cronTools = [registerCronJobTool, listCronJobsTool, cancelCronJobTool];
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run packages/core/src/tools/cron-tools.test.ts`
Expected: PASS (all tests)

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/tools/cron-tools.ts packages/core/src/tools/cron-tools.test.ts
git commit -m "feat(services): add cron tools (register, list, cancel)"
```

---

## Task 12: Service Management Tools

**Files:**
- Create: `packages/core/src/tools/service-tools.ts`
- Create: `packages/core/src/tools/service-tools.test.ts`

General-purpose tools: `list_services`, `start_service`, `stop_service`.

- [ ] **Step 1: Write the test file**

```typescript
// packages/core/src/tools/service-tools.test.ts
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run packages/core/src/tools/service-tools.test.ts`
Expected: FAIL — cannot resolve `./service-tools.js`

- [ ] **Step 3: Write the implementation**

```typescript
// packages/core/src/tools/service-tools.ts
import type { Tool, ToolResult, ToolContext } from './Tool.js';
import type { ServiceConfig } from '../collective/Participant.js';

export const listServicesTool: Tool = {
  name: 'list_services',
  description: 'List registered service types and currently running service instances.',
  parameters: {
    type: 'object',
    properties: {},
  },
  async execute(_args: unknown, context: ToolContext): Promise<ToolResult> {
    if (!context.serviceManager) {
      return { status: 'error', error: 'Service manager is not available' };
    }

    return {
      status: 'success',
      data: {
        running: context.serviceManager.listRunning(),
        types: context.serviceManager.listTypes(),
      },
    };
  },
};

export const startServiceTool: Tool = {
  name: 'start_service',
  description: 'Start a service instance by its participant ID.',
  parameters: {
    type: 'object',
    properties: {
      serviceId: {
        type: 'string',
        description: 'The participant ID of the service to start',
      },
    },
    required: ['serviceId'],
  },
  async execute(args: unknown, context: ToolContext): Promise<ToolResult> {
    const { serviceId } = args as { serviceId: string };

    if (!context.serviceManager) {
      return { status: 'error', error: 'Service manager is not available' };
    }

    const participant = context.session.collective.get(serviceId);
    if (!participant || participant.type !== 'service') {
      return {
        status: 'error',
        error: `No service participant found with ID "${serviceId}"`,
      };
    }

    try {
      await context.serviceManager.start(participant as ServiceConfig);
      return { status: 'success', data: { serviceId, started: true } };
    } catch (error) {
      return {
        status: 'error',
        error: error instanceof Error ? error.message : String(error),
      };
    }
  },
};

export const stopServiceTool: Tool = {
  name: 'stop_service',
  description: 'Stop a running service instance by its participant ID.',
  parameters: {
    type: 'object',
    properties: {
      serviceId: {
        type: 'string',
        description: 'The participant ID of the service to stop',
      },
    },
    required: ['serviceId'],
  },
  async execute(args: unknown, context: ToolContext): Promise<ToolResult> {
    const { serviceId } = args as { serviceId: string };

    if (!context.serviceManager) {
      return { status: 'error', error: 'Service manager is not available' };
    }

    try {
      await context.serviceManager.stop(serviceId);
      return { status: 'success', data: { serviceId, stopped: true } };
    } catch (error) {
      return {
        status: 'error',
        error: error instanceof Error ? error.message : String(error),
      };
    }
  },
};

export const serviceTools = [listServicesTool, startServiceTool, stopServiceTool];
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run packages/core/src/tools/service-tools.test.ts`
Expected: PASS (all tests)

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/tools/service-tools.ts packages/core/src/tools/service-tools.test.ts
git commit -m "feat(services): add service management tools (list, start, stop)"
```

---

## Task 13: Add `serviceManager` to RuntimeContext

**Files:**
- Modify: `packages/core/src/runtime/ParticipantRuntime.ts`

Add `serviceManager` as an optional field on `RuntimeContext` so tools can access running services.

- [ ] **Step 1: Verify no existing test breaks**

Run: `npx vitest run`
Note which tests pass. This is a baseline.

- [ ] **Step 2: Add serviceManager to RuntimeContext**

In `packages/core/src/runtime/ParticipantRuntime.ts`, add the import:

```typescript
import type { ServiceManager } from '../services/ServiceManager.js';
```

Add to the `RuntimeContext` interface, after `pendingApprovalRegistry`:

```typescript
  /**
   * Service manager for accessing running service instances.
   * Available when services are enabled in the workspace.
   */
  serviceManager?: ServiceManager;
```

- [ ] **Step 3: Run full test suite to check for regressions**

Run: `npx vitest run`
Expected: All previously passing tests still pass. The field is optional so no existing code breaks.

- [ ] **Step 4: Commit**

```bash
git add packages/core/src/runtime/ParticipantRuntime.ts
git commit -m "feat(services): add serviceManager to RuntimeContext"
```

---

## Task 14: Wire ServiceManager into Workspace

**Files:**
- Modify: `packages/core/src/workspace/Workspace.ts`

Replace TriggerDaemon wiring with ServiceManager initialization. This is the integration point that brings everything together.

- [ ] **Step 1: Update imports in Workspace.ts**

Remove trigger imports:
```typescript
import { TriggerRegistry } from '../triggers/TriggerRegistry.js';
import { TriggerDaemon } from '../triggers/TriggerDaemon.js';
import { createTriggerTools } from '../tools/trigger-tools.js';
import { cronTrigger } from '../triggers/built-in/cron.js';
import { delayTrigger } from '../triggers/built-in/delay.js';
import { inboxMessageTrigger } from '../triggers/built-in/inbox-message.js';
import { loadWorkspaceTriggerTypes } from '../triggers/workspace-trigger-loader.js';
```

Add service imports:
```typescript
import { ServiceManager } from '../services/ServiceManager.js';
import { ServiceRuntime } from '../services/ServiceRuntime.js';
import { CronService } from '../services/built-in/cron.js';
import { loadWorkspaceServiceTypes } from '../services/service-loader.js';
import { cronTools } from '../tools/cron-tools.js';
import { serviceTools } from '../tools/service-tools.js';
import type { ServiceConfig } from '../collective/Participant.js';
```

- [ ] **Step 2: Replace trigger fields with ServiceManager**

Change the class fields:

Remove:
```typescript
  private triggerRegistry: TriggerRegistry | null = null;
  private triggerDaemon: TriggerDaemon | null = null;
```

Add:
```typescript
  private _serviceManager: ServiceManager | null = null;

  /** Access the service manager. Available after initialize(). */
  get serviceManager(): ServiceManager | null {
    return this._serviceManager;
  }
```

- [ ] **Step 3: Replace trigger initialization in initialize()**

Replace the entire trigger daemon block (from `const daemonConfig = this.config.get('triggerDaemon')` through after the `await this.triggerDaemon.start()`) with:

```typescript
    // Initialize service manager if enabled
    const servicesConfig = this.config.get('services');
    if (servicesConfig?.enabled !== false) {
      this._serviceManager = new ServiceManager({
        toolRegistry: this.toolRegistry,
        config: this.config,
        eventBus: this.eventBus,
        storage: this.storage,
        workspaceRoot: this.root,
        authEngine: this._authEngine,
        pendingApprovalRegistry: this.pendingApprovalRegistry,
      });

      // Register built-in service types
      this._serviceManager.registerType(new CronService());

      // Load custom service types from workspace
      const servicesDir = resolve(this.root, servicesConfig?.servicesDir ?? './services');
      const customTypes = await loadWorkspaceServiceTypes(servicesDir);
      for (const type of customTypes) {
        this._serviceManager.registerType(type);
      }

      // Register service and cron tools
      for (const tool of [...serviceTools, ...cronTools]) {
        if (!this.toolRegistry.has(tool.name)) {
          this.toolRegistry.register(tool);
        }
      }

      // Register ServiceRuntime for 'service' participant type
      this.runtimeRegistry.register('service', () => new ServiceRuntime(this._serviceManager!));
    }
```

- [ ] **Step 4: Replace trigger context with service context in setActiveSession**

Update `setActiveSession` to also update the service manager's session:

```typescript
  setActiveSession(session: Session | null): void {
    this._activeSession = session;
    this._serviceManager?.setSession(session);
  }
```

- [ ] **Step 5: Add service auto-start after session is set**

Add a new method for starting auto-start services:

```typescript
  /**
   * Start all services with autoStart: true.
   * Call this after setActiveSession() so services have a session to work with.
   */
  async startServices(): Promise<void> {
    if (!this._serviceManager || !this._activeSession) return;

    const participants = this.collective.list();
    for (const p of participants) {
      if (p.type === 'service' && (p as ServiceConfig).autoStart !== false) {
        try {
          await this._serviceManager.start(p as ServiceConfig);
        } catch (error) {
          // Log but don't fail workspace initialization
          this.eventBus.emit({
            type: 'service:error' as const,
            serviceId: p.id,
            serviceType: (p as ServiceConfig).serviceType,
            error: error instanceof Error ? error.message : String(error),
            errorAction: 'stop',
            timestamp: new Date(),
          });
        }
      }
    }
  }
```

- [ ] **Step 6: Replace _buildTriggerContext with service-aware context building**

Remove the `_buildTriggerContext` method entirely — `ServiceContext` handles this now.

- [ ] **Step 7: Update shutdown()**

Replace:
```typescript
  async shutdown(): Promise<void> {
    this.setActiveSession(null);
    await this.triggerDaemon?.stop();
  }
```

With:
```typescript
  async shutdown(): Promise<void> {
    await this._serviceManager?.stopAll();
    this.setActiveSession(null);
  }
```

- [ ] **Step 8: Update registerBuiltinTools to include service tools**

No change needed — service tools are registered in the services block. But verify `registerBuiltinTools` doesn't register trigger tools.

- [ ] **Step 9: Run the full test suite**

Run: `npx vitest run`
Expected: Trigger-related tests will fail (expected — they're being removed next task). All service tests and non-trigger tests should pass.

- [ ] **Step 10: Commit**

```bash
git add packages/core/src/workspace/Workspace.ts
git commit -m "feat(services): wire ServiceManager into Workspace, replace TriggerDaemon"
```

---

## Task 15: Update Core Exports

**Files:**
- Modify: `packages/core/src/index.ts`

Replace trigger exports with service exports.

- [ ] **Step 1: Replace trigger exports section**

Remove:
```typescript
// --- Triggers ---
export { TriggerDaemon } from './triggers/TriggerDaemon.js';
export { TriggerRegistry } from './triggers/TriggerRegistry.js';
export type { TriggerType } from './triggers/TriggerType.js';
export type { TriggerEntry, TriggerAction, TriggerOnError } from './triggers/TriggerEntry.js';
export { TriggerEntrySchema, TriggerActionSchema, TriggerOnErrorSchema } from './triggers/TriggerEntry.js';
export { cronTrigger } from './triggers/built-in/cron.js';
export { delayTrigger } from './triggers/built-in/delay.js';
export { inboxMessageTrigger } from './triggers/built-in/inbox-message.js';
export { loadWorkspaceTriggerTypes } from './triggers/workspace-trigger-loader.js';
export { WorkspaceToolLoader } from './tools/WorkspaceToolLoader.js';
export { createTriggerTools } from './tools/trigger-tools.js';
```

Add:
```typescript
// --- Services ---
export type { ServiceType, ServiceInstance, ErrorAction, JSONSchema as ServiceJSONSchema } from './services/ServiceType.js';
export { BaseService } from './services/BaseService.js';
export type { ServiceContext, ServiceContextOptions } from './services/ServiceContext.js';
export { createServiceContext } from './services/ServiceContext.js';
export { ServiceManager } from './services/ServiceManager.js';
export type { ServiceManagerOptions, RunningServiceInfo, ServiceTypeInfo } from './services/ServiceManager.js';
export { ServiceRuntime } from './services/ServiceRuntime.js';
export { loadWorkspaceServiceTypes } from './services/service-loader.js';
export { CronService } from './services/built-in/cron.js';
export type { CronJob, CronJobConfig } from './services/built-in/cron.js';
export {
  registerCronJobTool,
  listCronJobsTool,
  cancelCronJobTool,
  cronTools,
} from './tools/cron-tools.js';
export {
  listServicesTool,
  startServiceTool,
  stopServiceTool,
  serviceTools,
} from './tools/service-tools.js';
export { WorkspaceToolLoader } from './tools/WorkspaceToolLoader.js';
```

Also add `ServiceConfig` to the participant type exports at the top:

```typescript
export type {
  ParticipantConfig,
  AgentConfig,
  UserConfig,
  MockConfig,
  ServiceConfig,
  AnyParticipantConfig,
  MockResponse,
  MediumConfig,
} from './collective/Participant.js';
export {
  AgentConfigSchema,
  UserConfigSchema,
  MockConfigSchema,
  ServiceConfigSchema,
  AnyParticipantConfigSchema,
} from './collective/Participant.js';
```

Update events exports — replace trigger event types with service event types:

Remove:
```typescript
  TriggerFiredEvent,
  TriggerErrorEvent,
  TriggerDeactivatedEvent,
```

Add:
```typescript
  ServiceStartedEvent,
  ServiceStoppedEvent,
  ServiceErrorEvent,
  ServiceMessageSentEvent,
```

- [ ] **Step 2: Verify the build compiles**

Run: `npx tsc --noEmit -p packages/core/tsconfig.json`
Expected: No errors (or only trigger-related errors if trigger files still exist).

- [ ] **Step 3: Commit**

```bash
git add packages/core/src/index.ts
git commit -m "feat(services): update core exports — replace triggers with services"
```

---

## Task 16: Remove Trigger System

**Files:**
- Remove: `packages/core/src/triggers/` (entire directory)
- Remove: `packages/core/src/tools/trigger-tools.ts`
- Remove: `packages/core/src/tools/trigger-tools.test.ts`

- [ ] **Step 1: Remove trigger files**

```bash
rm -rf packages/core/src/triggers/
rm packages/core/src/tools/trigger-tools.ts
rm packages/core/src/tools/trigger-tools.test.ts
```

- [ ] **Step 2: Check for any remaining references**

Run: `grep -r "trigger" packages/core/src/ --include="*.ts" -l` (case-insensitive)

Fix any remaining imports or references. Likely places:
- `packages/core/src/events/events.ts` — should already be updated (Task 5)
- `packages/core/src/events/events.test.ts` — may reference trigger events in existing tests, remove those
- `packages/core/src/config/ConfigSchema.ts` — should already be updated (Task 6)
- `packages/core/src/config/ConfigSchema.test.ts` — may test old trigger config, remove those

- [ ] **Step 3: Run full test suite**

Run: `npx vitest run`
Expected: All tests pass. No trigger tests remain.

- [ ] **Step 4: Build**

Run: `npm run build`
Expected: Build succeeds.

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "refactor(services): remove trigger system — fully replaced by services"
```

---

## Task 17: Update CLI and Server References

**Files:**
- Check: `packages/cli/src/` — any references to triggers that need updating
- Check: `packages/server/src/` — any references to trigger events or types

- [ ] **Step 1: Search for trigger references in CLI**

Run: `grep -ri "trigger" packages/cli/src/ --include="*.ts" -l`

For each file found, update imports and references. Common patterns:
- Replace `TriggerDaemon` references with `ServiceManager`
- Replace `trigger:fired` event subscriptions with `service:started`/`service:message:sent`
- Replace trigger tool names with service/cron tool names

- [ ] **Step 2: Search for trigger references in server**

Run: `grep -ri "trigger" packages/server/src/ --include="*.ts" -l`

Update WebSocket event bridging: replace trigger event types with service event types.

- [ ] **Step 3: Search for trigger references in server/web**

Run: `grep -ri "trigger" packages/server/web/src/ --include="*.ts" --include="*.vue" -l`

Update Vue components that display trigger info to show service info instead.

- [ ] **Step 4: Build all packages**

Run: `npm run build`
Expected: All packages build successfully.

- [ ] **Step 5: Run all tests**

Run: `npm test`
Expected: All tests pass.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "refactor: update CLI and server to use services instead of triggers"
```

---

## Task 18: Integration Test

**Files:**
- Create: `packages/core/src/services/ServiceManager.integration.test.ts`

End-to-end test: register a mock service type, add it as a participant, start it, communicate with it, stop it.

- [ ] **Step 1: Write the integration test**

```typescript
// packages/core/src/services/ServiceManager.integration.test.ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Workspace } from '../workspace/Workspace.js';
import { Session } from '../communication/Session.js';
import { MockRuntime } from '../runtime/MockRuntime.js';
import { AgentRuntime } from '../runtime/AgentRuntime.js';
import { ServiceRuntime } from './ServiceRuntime.js';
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

    // Register a counting service type
    let runCalled = false;
    const countingType: ServiceType = {
      name: 'counting',
      description: 'Counts up, then stops',
      create() {
        return {
          async run(ctx) {
            runCalled = true;
            // Just wait for stop
            while (!ctx.stopped.aborted) {
              await ctx.sleep(50);
            }
          },
        };
      },
    };

    workspace.serviceManager!.registerType(countingType);

    // Create a session and set it active
    const session = Session.create(
      'test',
      workspace.storage,
      workspace.runtimeRegistry,
      workspace.collective,
      workspace.eventBus,
    );
    workspace.setActiveSession(session);

    // Write a service participant
    const serviceConfig: ServiceConfig = {
      id: 'counter',
      type: 'service',
      name: 'Counter',
      description: 'A counting service',
      serviceType: 'counting',
      serviceConfig: {},
      canReceive: false,
      autoStart: false,
      session: 'active',
      tools: {},
      status: 'active',
      approvalAuthority: {},
    } as any;

    await workspace.serviceManager!.start(serviceConfig);
    expect(workspace.serviceManager!.listRunning()).toHaveLength(1);
    expect(runCalled).toBe(true);

    await workspace.serviceManager!.stop('counter');
    expect(workspace.serviceManager!.listRunning()).toHaveLength(0);
    expect(events).toContain('started');
    expect(events).toContain('stopped');
  });
});
```

- [ ] **Step 2: Run the integration test**

Run: `npx vitest run packages/core/src/services/ServiceManager.integration.test.ts`
Expected: PASS

- [ ] **Step 3: Commit**

```bash
git add packages/core/src/services/ServiceManager.integration.test.ts
git commit -m "test(services): add ServiceManager integration test"
```

---

## Task 19: Final Verification

- [ ] **Step 1: Run full test suite**

Run: `npm test`
Expected: All tests pass.

- [ ] **Step 2: Build all packages**

Run: `npm run build`
Expected: Clean build.

- [ ] **Step 3: Lint**

Run: `npm run lint`
Expected: No errors.

- [ ] **Step 4: Verify no trigger references remain**

Run: `grep -ri "trigger" packages/core/src/ packages/cli/src/ packages/server/src/ --include="*.ts" -l`
Expected: No matches (or only comments/docs).

- [ ] **Step 5: Final commit**

```bash
git add -A
git commit -m "feat(services): services architecture complete — triggers fully replaced"
```
