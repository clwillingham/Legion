# Services Architecture — Design Spec

**Date:** 2026-03-31  
**Status:** Draft  
**Replaces:** Triggers (TriggerDaemon, TriggerRegistry, TriggerType, trigger tools)

## Problem

Legion's trigger system provides background scheduling (cron, delay, inbox watcher) but triggers are not participants — they have no identity, no tool access, no ability to reason or communicate. Messages from triggers have no traceable sender. Triggers can only fire a static string at a fixed agent; there's no way to build stateful background services (e.g. a price watcher that accumulates state across multiple fires, or a cron service that manages a registry of jobs).

The system needs a first-class concept of **background services** that are participants in the collective — with identity, communication, tool access, authorization, and lifecycle management.

## Goals

1. Services are participants (`type: 'service'`) — visible in UI, stored in collective, have an `id` and `name`.
2. Services have start/stop lifecycle with an async `run()` loop.
3. Services communicate via the `communicate` tool (traceable sender) and can optionally receive messages via an `onMessage` handler.
4. Services access tools through a sandboxed `ServiceContext` API that routes through the AuthEngine — no raw access to registries.
5. Services are constrained by tool policies like any other participant.
6. Services operate in the workspace's active session by default, configurable to a named session.
7. Tools can access running service instances via `context.serviceManager` — tools are defined independently, not tied to a specific service type.
8. Support both class-based and plain-object service definitions (built-in and workspace-custom).
9. One service type can have multiple instances with different configs.
10. Cleanly replace the trigger system with a built-in `cron` service.

## Non-Goals

- Services with LLMs (that's just an agent with extra steps — use an agent instead).
- Service-to-service direct method calls (communicate or tools only).
- Hot-reloading service code without restart.

---

## Design

### 1. Service Definition — `ServiceType`

A `ServiceType` is a blueprint for creating service instances. Two authoring styles are supported:

#### Class-based (recommended for services with a public API)

```typescript
abstract class BaseService {
  abstract name: string;
  abstract description: string;
  configSchema?: JSONSchema;
  canReceive?: boolean; // default: false

  abstract run(config: Record<string, unknown>, context: ServiceContext): Promise<void>;
  onMessage?(message: string, context: ServiceContext): Promise<string>;
  onError?(error: Error, config: Record<string, unknown>, context: ServiceContext): Promise<ErrorAction>;
}
```

```typescript
class CronService extends BaseService {
  name = 'cron';
  description = 'Manages scheduled jobs and fires messages on cron schedules';
  canReceive = false;

  private jobs = new Map<string, CronJob>();

  // Public API — called by tools via serviceManager.getInstance()
  addJob(job: CronJobConfig): string { /* ... */ }
  listJobs(): CronJob[] { /* ... */ }
  cancelJob(id: string): boolean { /* ... */ }

  async onError(error, config, context) {
    // Notify the user that the cron service crashed, then restart
    await context.communicate('user', `Cron service error: ${error.message}. Restarting...`);
    return { action: 'restart', delayMs: 5000 };
  }

  async run(config, context) {
    // Async loop: check for due jobs, fire messages, sleep
    while (!context.stopped.aborted) {
      const due = this.getDueJobs();
      for (const job of due) {
        await context.communicate(job.targetAgent, job.message);
      }
      await context.sleep(1000);
    }
  }
}
```

#### Plain-object (for simple services without a public API)

Example: a delay service that fires once after a timeout (documented example, not a built-in):

```typescript
// services/delay.js — place in workspace services/ directory
export default {
  name: 'delay',
  description: 'Fires a message once after a configured delay',
  configSchema: {
    type: 'object',
    properties: { ms: { type: 'number' }, targetAgent: { type: 'string' }, message: { type: 'string' } },
    required: ['ms', 'targetAgent', 'message'],
  },
  canReceive: false,

  async run(config, context) {
    await context.sleep(config.ms);
    await context.communicate(config.targetAgent, config.message);
    // run() returns → service auto-stops
  },
};
```

#### Unified interface

Both styles normalize to the same internal interface:

```typescript
interface ServiceType {
  name: string;
  description: string;
  configSchema?: JSONSchema;
  canReceive?: boolean;

  /** Create a new service instance. Called by ServiceManager on start. */
  create(config: Record<string, unknown>): ServiceInstance;
}

interface ServiceInstance {
  /** The async run loop. Runs until context.stopped fires or the function returns. */
  run(context: ServiceContext): Promise<void>;

  /** Handle incoming communicate calls (if canReceive is true). */
  onMessage?(message: string, context: ServiceContext): Promise<string>;

  /**
   * Called when run() throws an unhandled error. Receives the error, the
   * original config, and the service context. Returns an ErrorAction
   * telling the ServiceManager what to do next.
   *
   * If not defined, defaults to 'stop'.
   */
  onError?(error: Error, config: Record<string, unknown>, context: ServiceContext): Promise<ErrorAction>;

  /** Called on stop — opportunity to clean up resources. */
  stop?(): Promise<void>;
}

/** What the ServiceManager should do after onError returns. */
type ErrorAction =
  | { action: 'restart' }               // restart run() from scratch
  | { action: 'restart'; delayMs: number } // restart after a delay
  | { action: 'stop' }                   // stop the service
  | { action: 'stop'; notify?: string }  // stop and notify a participant
```

For class-based: `create()` instantiates the class with config, returns `this`.  
For plain-object: `create()` returns an object with `run`/`onMessage`/`stop` that close over the config.

---

### 2. Service Participant Config — `ServiceConfig`

Extends the participant discriminated union:

```typescript
const ServiceConfigSchema = ParticipantConfigSchema.extend({
  type: z.literal('service'),
  serviceType: z.string(),               // references a ServiceType.name
  serviceConfig: z.record(z.unknown()).default({}),  // instance-specific config
  canReceive: z.boolean().default(false),
  autoStart: z.boolean().default(true),   // start when workspace initializes
  session: z.enum(['active', 'named']).default('active'),
  sessionName: z.string().optional(),     // required if session === 'named'
});

type ServiceConfig = z.infer<typeof ServiceConfigSchema>;
```

Example participant file (`.legion/collective/participants/cron.json`):

```json
{
  "id": "cron",
  "type": "service",
  "name": "Cron Service",
  "description": "Manages scheduled jobs and fires messages on cron schedules",
  "serviceType": "cron",
  "serviceConfig": {},
  "canReceive": false,
  "autoStart": true,
  "session": "active",
  "tools": {
    "communicate": { "mode": "auto" }
  },
  "approvalAuthority": {},
  "status": "active"
}
```

The `AnyParticipantConfigSchema` discriminated union gains `ServiceConfigSchema` as a fourth variant.

---

### 3. `ServiceContext` — Sandboxed API

The key security boundary. Service code never touches raw registries, ToolRegistry, or AuthEngine directly. Every action is mediated.

```typescript
interface ServiceContext {
  /** The service's participant ID */
  participantId: string;

  /** AbortSignal — fires when stop() is called */
  stopped: AbortSignal;

  /** Send a message to another participant (routes through Session.send + AuthEngine) */
  communicate(targetId: string, message: string): Promise<CommunicateResult>;

  /** Call a tool by name (routes through ToolExecutor + AuthEngine) */
  callTool(toolName: string, args: unknown): Promise<ToolResult>;

  /** Sleep helper that respects the stopped signal */
  sleep(ms: number): Promise<void>;

  /** Service-scoped storage (persisted under .legion/services/{serviceId}/) */
  storage: Storage;

  /** EventBus for emitting observable events */
  eventBus: EventBus;
}
```

**`communicate()` implementation:** Constructs a `Session.send(serviceId, targetId, message)` call using the workspace's active session (or the configured named session). The service's participant config is the sender — so the conversation key is `serviceId__targetId`, and message history is persisted and visible in the UI.

**`callTool()` implementation:** Resolves the tool from `ToolRegistry`, checks the service's tool policy via `ToolExecutor` (which delegates to `AuthEngine`). If the tool is denied by policy, returns `{ status: 'error', error: 'Tool denied by policy' }`. If the tool requires approval, it goes through the normal approval flow.

**`sleep()` implementation:** `new Promise(resolve => { const t = setTimeout(resolve, ms); signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }); })` — returns immediately if stopped.

---

### 4. `ServiceManager`

Manages all running service instances. Lives on `Workspace`.

```typescript
class ServiceManager {
  private types: Map<string, ServiceType>;
  private instances: Map<string, RunningService>;

  constructor(options: ServiceManagerOptions);

  /** Register a service type (built-in or custom) */
  registerType(type: ServiceType): void;

  /** Start a service instance for the given ServiceConfig participant */
  async start(config: ServiceConfig): Promise<void>;

  /** Stop a running service instance */
  async stop(serviceId: string): Promise<void>;

  /** Stop all running services */
  async stopAll(): Promise<void>;

  /** Get a running service instance by participant ID */
  getInstance(serviceId: string): ServiceInstance | undefined;

  /** Get a running service instance by service type name */
  getInstanceByType(typeName: string): ServiceInstance | undefined;

  /** List all running services */
  listRunning(): RunningServiceInfo[];

  /** List all registered service types */
  listTypes(): ServiceTypeInfo[];
}

interface RunningService {
  config: ServiceConfig;
  instance: ServiceInstance;
  abortController: AbortController;
  startedAt: Date;
  runPromise: Promise<void>; // the run() promise — resolves on completion/stop
}

interface ServiceManagerOptions {
  workspace: Workspace;
}
```

**Startup flow:**
1. `Workspace.initialize()` creates the `ServiceManager`, registers built-in service types (cron)
2. Loads custom service types from workspace `services/` directory (same loader pattern as `WorkspaceToolLoader`)
3. After `collective.load()`, finds all participants with `type: 'service'` and `autoStart: true`
4. Calls `serviceManager.start(config)` for each

**`start()` flow:**
1. Look up `ServiceType` by `config.serviceType`
2. Call `type.create(config.serviceConfig)` to get a `ServiceInstance`
3. Build a `ServiceContext` with sandboxed communicate/callTool/sleep
4. Create an `AbortController` for the stopped signal
5. Start `instance.run(context)` as a detached promise (stored in `RunningService.runPromise`)
6. When `run()` completes naturally → emit `service:stopped` event
7. When `run()` throws → call `instance.onError(error, config, context)` if defined:
   - `{ action: 'restart' }` → call `start()` again (new AbortController, fresh run)
   - `{ action: 'restart', delayMs }` → sleep, then restart
   - `{ action: 'stop' }` → clean up normally
   - `{ action: 'stop', notify: participantId }` → stop and send error message to participant via communicate
   - If `onError` is not defined → defaults to `{ action: 'stop' }` (emit `service:error` event)

**`stop()` flow:**
1. Call `abortController.abort()` → `context.stopped` fires
2. Call `instance.stop?.()` for resource cleanup
3. Await `runPromise` with a timeout (e.g. 5s)
4. Remove from `instances` map
5. Emit `service:stopped` event

---

### 5. `ServiceRuntime` — ParticipantRuntime for services

Handles incoming `communicate` calls to services.

```typescript
class ServiceRuntime extends ParticipantRuntime {
  constructor(private serviceManager: ServiceManager) {}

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

    const serviceContext = this.serviceManager.buildContext(serviceConfig);
    const response = await instance.onMessage(message, serviceContext);

    return { status: 'success', response };
  }
}
```

Registered in `RuntimeRegistry` as `service` → `ServiceRuntime`.

---

### 6. Tool Access to Services — `context.serviceManager`

`ServiceManager` is added to `RuntimeContext` (and therefore `ToolContext`):

```typescript
interface RuntimeContext {
  // ... existing fields ...
  serviceManager: ServiceManager;
}
```

Tools access running service instances:

```typescript
// packages/core/src/tools/cron-tools.ts
export const registerCronJobTool: Tool = {
  name: 'register_cron_job',
  description: 'Register a new cron job with the cron service',
  parameters: {
    type: 'object',
    properties: {
      schedule: { type: 'string', description: 'Cron expression' },
      targetAgent: { type: 'string' },
      message: { type: 'string' },
    },
    required: ['schedule', 'targetAgent', 'message'],
  },
  async execute(args: unknown, context: ToolContext): Promise<ToolResult> {
    const { schedule, targetAgent, message } = args as {
      schedule: string; targetAgent: string; message: string;
    };
    const cron = context.serviceManager.getInstanceByType('cron') as CronService | undefined;
    if (!cron) {
      return { status: 'error', error: 'Cron service is not running' };
    }
    const jobId = cron.addJob({ schedule, targetAgent, message });
    return { status: 'success', data: { jobId } };
  },
};
```

A tool can access multiple services in one execution:

```typescript
async execute(args, context) {
  const cron = context.serviceManager.getInstanceByType('cron');
  const priceWatcher = context.serviceManager.getInstanceByType('price_watcher');
  // orchestrate across both
}
```

---

### 7. Service Management Tools (built-in)

General-purpose tools for managing services at runtime:

| Tool | Description |
|---|---|
| `list_services` | List registered service types and running instances |
| `start_service` | Start a service instance (if stopped) |
| `stop_service` | Stop a running service instance |

These are thin wrappers around `ServiceManager` methods.

---

### 8. Workspace Config

Replace trigger daemon config with services config:

```typescript
// In WorkspaceConfigSchema
services: z.object({
  enabled: z.boolean().default(true),
  servicesDir: z.string().default('./services'),  // custom service types
}).default({}),
```

Remove: `triggerDaemon`, `triggersDir`, `triggerDaemon.enabled`, `triggerDaemon.registryPath`, `triggerDaemon.daemonTickMs`.

---

### 9. Built-in Cron Service

Replaces `cronTrigger`, `TriggerRegistry`, and the 4 trigger tools.

```typescript
class CronService extends BaseService {
  name = 'cron';
  description = 'Manages scheduled cron jobs that send messages to agents on a schedule';
  canReceive = false;

  private jobs = new Map<string, CronJob>();

  // Public API for tools
  addJob(config: { schedule: string; targetAgent: string; message: string }): string {
    // Validate cron expression, create job, persist to service storage
  }

  listJobs(): CronJob[] {
    return Array.from(this.jobs.values());
  }

  cancelJob(id: string): boolean {
    return this.jobs.delete(id);
  }

  async run(config, context: ServiceContext) {
    // Load persisted jobs from context.storage
    await this.loadJobs(context.storage);

    while (!context.stopped.aborted) {
      const now = Date.now();
      for (const job of this.jobs.values()) {
        if (job.isDue(now)) {
          await context.communicate(job.targetAgent, job.message);
          job.markFired(now);
        }
      }
      await context.sleep(1000);
    }

    // Persist jobs on shutdown
    await this.persistJobs(context.storage);
  }
}
```

Companion tools: `register_cron_job`, `list_cron_jobs`, `cancel_cron_job` — all access `context.serviceManager.getInstanceByType('cron')`.

---

### 10. Custom Service Loader

Same pattern as `WorkspaceToolLoader`. Scans `services/` directory for `.js`/`.mjs` files:

```typescript
async function loadWorkspaceServiceTypes(dir: string): Promise<ServiceType[]>
```

Validates that each export has `name` (string) and either `create` (function) or extends `BaseService`.

---

### 11. EventBus Events

| Event | Emitted when |
|---|---|
| `service:started` | A service instance begins running |
| `service:stopped` | A service instance stops (natural completion, manual stop, or error) |
| `service:error` | A service instance's `run()` throws an unhandled error |
| `service:message:sent` | A service sends a message via `context.communicate()` |

---

### 12. UI Visibility

Services appear in:
- `list_participants` output (with `type: 'service'` and running/stopped status)
- Web UI participant list (shows service type, running state, started time)
- Conversations initiated by services show the service name as sender

---

### 13. Migration from Triggers

| Trigger concept | Service replacement |
|---|---|
| `TriggerType` | `ServiceType` |
| `TriggerEntry` | `ServiceConfig` participant |
| `TriggerRegistry` | Collective (participants) + service-scoped storage for job state |
| `TriggerDaemon` | `ServiceManager` |
| `TriggerDaemon.onAction` | `ServiceContext.communicate()` |
| `register_trigger` tool | `register_cron_job` tool (service-specific) |
| `cancel_trigger` tool | `cancel_cron_job` tool |
| `list_triggers` tool | `list_cron_jobs` + `list_services` tools |
| `update_trigger` tool | Service-specific update tools |
| Built-in `cron` trigger | Built-in `CronService` |
| Built-in `delay` trigger | Documented example (plain-object service in workspace `services/` dir) |
| Built-in `inbox_message` trigger | Custom workspace service (or built-in if warranted) |
| Custom trigger types (workspace `triggers/` dir) | Custom service types (workspace `services/` dir) |
| `triggerDaemon.enabled` config | `services.enabled` config |
| `.legion/triggers/registry.json` | Participant config files + `.legion/services/{id}/` storage |

---

## File Map

**New files (core package):**
- `packages/core/src/services/BaseService.ts` — abstract base class
- `packages/core/src/services/ServiceType.ts` — interface + normalization
- `packages/core/src/services/ServiceContext.ts` — sandboxed API
- `packages/core/src/services/ServiceManager.ts` — lifecycle management
- `packages/core/src/services/ServiceRuntime.ts` — ParticipantRuntime impl
- `packages/core/src/services/service-loader.ts` — workspace service loader
- `packages/core/src/services/built-in/cron.ts` — CronService
- `packages/core/src/tools/cron-tools.ts` — register/list/cancel cron job tools
- `packages/core/src/tools/service-tools.ts` — list/start/stop service tools

**Modified files:**
- `packages/core/src/collective/Participant.ts` — add `ServiceConfigSchema` to discriminated union
- `packages/core/src/runtime/ParticipantRuntime.ts` — add `serviceManager` to `RuntimeContext`
- `packages/core/src/workspace/Workspace.ts` — create ServiceManager, register types, auto-start services
- `packages/core/src/config/ConfigSchema.ts` — replace trigger config with services config
- `packages/core/src/index.ts` — export new public API

**Removed files (after migration):**
- `packages/core/src/triggers/` — entire directory
- `packages/core/src/tools/trigger-tools.ts`
- `packages/core/src/tools/register-trigger.ts`, `cancel-trigger.ts`, `list-triggers.ts`, `update-trigger.ts`
