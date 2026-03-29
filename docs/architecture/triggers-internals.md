# Triggers — Architecture Internals

This document describes the trigger system's internal structure. See [docs/guides/triggers.md](../guides/triggers.md) for user-facing usage.

---

## Overview

```
Workspace.initialize()
  └─ TriggerDaemon.start()
       ├─ TriggerRegistry.load()     ← reads .legion/triggers/registry.json
       ├─ syncRegistry() (periodic)  ← polls for new active triggers
       └─ startGenerator(entry)
            ├─ TriggerType.create(config)  ← returns AsyncGenerator
            └─ runGenerator()
                 ├─ for await (event of generator)
                 │    └─ onAction(entry.action, event)  ← invokes target agent
                 └─ on error: retry with backoff → auto-deactivate on exhaustion
```

---

## `TriggerType<TConfig>`

**File:** `packages/core/src/triggers/TriggerType.ts`

```typescript
interface TriggerType<TConfig = Record<string, unknown>> {
  name: string;
  description: string;
  configSchema: Record<string, unknown>; // JSON Schema for config validation
  create(config: TConfig): AsyncGenerator<Record<string, unknown>>;
}
```

**The async generator contract:**
- Each `yield` = one trigger fire. The yielded object is the event payload passed to the agent's context.
- Generator returning (done) = trigger completed naturally → auto-deactivated
- Generator throwing = error → retry logic → auto-deactivate on exhaustion
- `generator.return()` is called on daemon stop for cleanup

---

## Built-in Trigger Types

**File:** `packages/core/src/triggers/built-in/`

| Name | File | Yields on |
|---|---|---|
| `cron` | `cron.ts` | Each scheduled cron tick via `node-cron` |
| `delay` | `delay.ts` | Once after `config.ms` milliseconds, then done |
| `inbox_message` | `inbox-message.ts` | Each new line appended to `config.filePath` (JSONL) |

---

## `TriggerEntry`

**File:** `packages/core/src/triggers/TriggerEntry.ts`

```typescript
interface TriggerEntry {
  id: string;                     // unique trigger instance id
  registeredBy: string;           // participant id that registered this trigger
  type: string;                   // must match a TriggerType name
  config: Record<string, unknown>; // passed to TriggerType.create()
  action: {
    invokeAgent: string;          // participant id to send the action message to
    context: string;              // message content sent to the agent
  };
  onError?: {
    notifyParticipant?: string;   // participant id to notify on exhausted retries
    message?: string;             // notification message prefix
    retry?: {
      maxAttempts: number;
      backoffMs: number;
    };
  };
  active: boolean;
}
```

---

## `TriggerRegistry`

**File:** `packages/core/src/triggers/TriggerRegistry.ts`

Persists trigger entries as a JSON array at a configurable path (default: `.legion/triggers/registry.json`).

```typescript
class TriggerRegistry {
  constructor(registryPath: string)
  async load(): Promise<TriggerEntry[]>
  async add(entry: TriggerEntry): Promise<void>
  async remove(id: string): Promise<void>
  async update(id: string, changes: Partial<TriggerEntry>): Promise<void>
  async setActive(id: string, active: boolean): Promise<void>
}
```

`load()` returns `[]` if the registry file doesn't exist yet. All writes are atomic (full file rewrite). Uses Zod (`TriggerEntrySchema`) for parse-time validation.

---

## `TriggerDaemon`

**File:** `packages/core/src/triggers/TriggerDaemon.ts`

```typescript
class TriggerDaemon {
  constructor(options: TriggerDaemonOptions)
  async start(): Promise<void>   // starts sync + polling interval
  async stop(): Promise<void>    // stops all generators, clears interval
}

interface TriggerDaemonOptions {
  registry: TriggerRegistry;
  triggerTypes: TriggerType[];
  onAction: (action: TriggerAction, event: Record<string, unknown>) => Promise<void> | void;
  onNotify?: (participantId: string, message: string) => Promise<void> | void;
  daemonTickMs: number;           // polling interval for new active triggers
  eventBus?: EventBus;            // optional — emits trigger:fired/error/deactivated
}
```

**Generator lifecycle:**
- `syncRegistry()` runs on start and every `daemonTickMs`
- For each active entry not yet in `activeGenerators`, calls `startGenerator(entry, 0)`
- `runGenerator()` iterates the generator with `for await` — each yield calls `onAction`
- On throw: waits `backoffMs`, then `startGenerator(entry, attempts + 1)` (if under `maxAttempts`)
- On exhaustion: calls `registry.setActive(id, false)`, calls `onNotify` if configured

**EventBus events emitted** (if `eventBus` is provided):
- `trigger:fired` — on each `yield` (before `onAction` is called)
- `trigger:error` — on each generator throw (before retry decision)
- `trigger:deactivated` — when a trigger auto-deactivates (completed or retries exhausted)

---

## `workspace-trigger-loader.ts`

**File:** `packages/core/src/triggers/workspace-trigger-loader.ts`

```typescript
async function loadWorkspaceTriggerTypes(dir: string): Promise<TriggerType[]>
```

Scans `dir` for `.js`/`.mjs` files, dynamically imports each, and returns those whose default export has `name` (string) and `create` (function). Mirrors `WorkspaceToolLoader`.

---

## Writing a Custom Trigger Type

Create `./triggers/price_threshold.js` in your workspace:

```javascript
// triggers/price_threshold.js
export default {
  name: 'price_threshold',
  description: 'Fires when an asset price crosses a threshold (polls every intervalMs)',
  configSchema: {
    type: 'object',
    properties: {
      symbol: { type: 'string', description: 'Asset symbol, e.g. "BTC"' },
      threshold: { type: 'number', description: 'Price threshold in USD' },
      intervalMs: { type: 'number', description: 'Poll interval in ms' },
    },
    required: ['symbol', 'threshold', 'intervalMs'],
  },
  async *create(config) {
    while (true) {
      await new Promise(r => setTimeout(r, config.intervalMs));
      const res = await fetch(`https://api.example.com/price/${config.symbol}`);
      const { price } = await res.json();
      if (price >= config.threshold) {
        yield { symbol: config.symbol, price, threshold: config.threshold, firedAt: new Date().toISOString() };
      }
    }
  },
};
```

The custom type is picked up on next workspace initialization and appears in `list_triggers` output as an available type.

---

## Integration in `Workspace.initialize()`

```typescript
// packages/core/src/workspace/Workspace.ts
if (daemonConfig?.enabled) {
  const customTriggerTypes = await loadWorkspaceTriggerTypes(triggersDir);
  const allTypes = [cronTrigger, delayTrigger, inboxMessageTrigger, ...customTriggerTypes];
  this.triggerRegistry = new TriggerRegistry(registryPath);
  this.triggerDaemon = new TriggerDaemon({
    registry: this.triggerRegistry,
    triggerTypes: allTypes,
    onAction: async (action, event) => { /* wired by consuming app */ },
    daemonTickMs: daemonConfig.daemonTickMs,
    eventBus: this.eventBus,
  });
  // register trigger tools: register_trigger, cancel_trigger, list_triggers, update_trigger
  await this.triggerDaemon.start();
}
```
