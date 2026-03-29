# Documentation & Trigger Web Visibility Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Document the triggers and custom tools features with user-facing guides and developer architecture docs, update the README, and add a Triggers view to the web interface backed by a new REST API route.

**Architecture:** Documentation goes under `docs/guides/` (user-facing) and `docs/architecture/` (developer internals). The web feature adds trigger events to `packages/core/src/events/events.ts`, emits them from `TriggerDaemon`, exposes a new REST route at `/api/triggers`, and adds a Vue view with a composable similar to `useProcesses`.

**Tech Stack:** TypeScript (core/server), Fastify (routes), Vue 3 + Composition API (SPA), Vitest (tests), Tailwind CSS (styling).

---

## File Map

### Part A: Documentation

| File | Action | Purpose |
|---|---|---|
| `docs/guides/custom-tools.md` | Create | User guide: writing and using custom tools |
| `docs/guides/triggers.md` | Create | User guide: using triggers |
| `docs/architecture/custom-tools-internals.md` | Create | Developer internals: WorkspaceToolLoader, ToolRegistry, ToolContext |
| `docs/architecture/triggers-internals.md` | Create | Developer internals: TriggerType, TriggerDaemon, TriggerRegistry |
| `README.md` | Update | Add server package, custom tools/triggers sections, update roadmap |
| `docs/ARCHITECTURE.md` | Update | Add paragraphs for triggers and tool loader |

### Part B: Web Feature

| File | Action | Purpose |
|---|---|---|
| `packages/core/src/events/events.ts` | Update | Add `TriggerFiredEvent`, `TriggerErrorEvent`, `TriggerDeactivatedEvent` interfaces and add to `LegionEvent` union + `EventMap` |
| `packages/core/src/triggers/TriggerDaemon.ts` | Update | Accept optional `eventBus`, emit trigger events |
| `packages/core/src/workspace/Workspace.ts` | Update | Pass `eventBus` to `TriggerDaemon` constructor |
| `packages/server/src/routes/triggers.ts` | Create | `GET /triggers`, `PATCH /triggers/:id`, `DELETE /triggers/:id` |
| `packages/server/src/server.ts` | Update | Register trigger routes under `/api` prefix |
| `packages/server/web/src/composables/useTriggers.ts` | Create | State + CRUD for trigger list, WS event handlers |
| `packages/server/web/src/components/triggers/TriggerList.vue` | Create | Table of triggers with status badges, active toggle, delete |
| `packages/server/web/src/views/TriggersView.vue` | Create | Page view wrapping TriggerList |
| `packages/server/web/src/router/index.ts` | Update | Add `/triggers` route |
| `packages/server/web/src/components/layout/Sidebar.vue` | Update | Add Triggers nav link |

---

## Part A: Documentation Tasks

### Task A1: Create `docs/guides/` and `docs/architecture/` directories + user guide for custom tools

**Files:**
- Create: `docs/guides/custom-tools.md`

- [ ] **Step 1: Create the file**

```bash
mkdir -p docs/guides docs/architecture
```

Create `docs/guides/custom-tools.md` with this content:

````markdown
# Custom Tools

Legion agents can use **custom tools** you define — functions written in JavaScript that extend what agents can do. Custom tools work identically to built-in tools: they appear in the agent's tool list, respect authorization policies, and can return errors the LLM can adapt to.

Common uses: calling internal APIs, querying databases, reading proprietary data formats, triggering internal workflows.

---

## Creating a Tool File

Create a `.js` or `.mjs` file in your workspace's `./tools/` directory. The file must export a default object matching the `Tool` interface.

```javascript
// tools/fetch_weather.js
export default {
  name: 'fetch_weather',
  description: 'Fetches current weather for a given city. Returns temperature in Celsius and a condition description.',
  parameters: {
    type: 'object',
    properties: {
      city: { type: 'string', description: 'City name, e.g. "London"' },
    },
    required: ['city'],
  },
  async execute(args, context) {
    const { city } = args;
    try {
      const res = await fetch(`https://wttr.in/${encodeURIComponent(city)}?format=j1`);
      if (!res.ok) return { status: 'error', error: `HTTP ${res.status}` };
      const data = await res.json();
      const temp = data.current_condition[0].temp_C;
      const desc = data.current_condition[0].weatherDesc[0].value;
      return { status: 'success', data: { city, temp_C: temp, condition: desc } };
    } catch (err) {
      return { status: 'error', error: err.message };
    }
  },
};
```

### Required fields

| Field | Type | Description |
|---|---|---|
| `name` | `string` | Snake_case identifier, unique across all tools. Shown to the LLM. |
| `description` | `string` | Plain-language description of what the tool does. LLMs use this to decide when to call it. Be specific. |
| `parameters` | JSON Schema object | Describes the tool's input. An `{ type: 'object', properties: {}, required: [] }` is valid for tools with no parameters. |
| `execute` | `async function(args, context)` | The tool implementation. Must return a `ToolResult`. |

---

## Tool Results

Return an object with a `status` field. **Never throw** — the LLM receives errors as tool results and can adapt.

```javascript
// Success
return { status: 'success', data: anyValue };

// Error — LLM sees the message and can try a different approach
return { status: 'error', error: 'Connection refused to database' };
```

---

## Tool Context

The second argument to `execute` provides access to the workspace:

```javascript
async execute(args, context) {
  // context.workspaceRoot  — absolute path to the workspace directory
  // context.session        — current Session object
  // context.participantId  — id of the agent calling this tool
  // context.eventBus       — emit custom events
  // context.config         — Config object (layered workspace config)
  // context.storage        — Storage object (.legion/ directory I/O)
}
```

---

## File Placement

Tools load from the directory configured by `toolsDir` in `.legion/config.json` (default: `./tools` relative to workspace root). Any `.js` or `.mjs` file in that directory is loaded at workspace startup.

```
my-project/
  .legion/
    config.json          # optionally: { "toolsDir": "./custom-tools" }
  tools/
    fetch_weather.js     # ← loaded automatically
    query_db.js          # ← loaded automatically
```

---

## Giving Agents Access

Add the tool name to the agent's `tools` policy in `.legion/collective/participants/<agent-id>.json`:

```json
{
  "id": "ur-agent",
  "tools": {
    "communicate": { "mode": "auto" },
    "file_read": { "mode": "auto" },
    "fetch_weather": { "mode": "auto" },
    "query_db": { "mode": "requires_approval" }
  }
}
```

Or grant access to all tools with a wildcard:

```json
{
  "tools": {
    "*": { "mode": "auto" }
  }
}
```

---

## Example: Simple Utility Tool (no I/O)

```javascript
// tools/current_time.js
export default {
  name: 'current_time',
  description: 'Returns the current date and time in ISO 8601 format.',
  parameters: { type: 'object', properties: {} },
  async execute(_args, _context) {
    return { status: 'success', data: new Date().toISOString() };
  },
};
```

---

## See Also

- [Architecture internals: Custom Tools](../architecture/custom-tools-internals.md) — how the loader and registry work under the hood
````

- [ ] **Step 2: Commit**

```bash
git add docs/guides/custom-tools.md
git commit -m "docs: add user guide for custom tools"
```

---

### Task A2: User guide for triggers

**Files:**
- Create: `docs/guides/triggers.md`

- [ ] **Step 1: Create `docs/guides/triggers.md`**

````markdown
# Triggers

**Triggers** let agents run automatically in response to time-based schedules or file system events — without a human sending a message. A trigger watches for a condition, and when it fires, sends a pre-configured message to a target agent.

---

## How Triggers Work

1. You register a trigger (via the `register_trigger` tool or an agent)
2. The **Trigger Daemon** starts an async generator for the trigger
3. When the generator yields (condition fires), the daemon sends a message to the target agent
4. The agent runs its agentic loop and responds
5. On error, the daemon retries with exponential backoff (if configured)

---

## Enabling the Daemon

Triggers require the daemon to be enabled in `.legion/config.json`:

```json
{
  "triggerDaemon": {
    "enabled": true,
    "registryPath": ".legion/triggers/registry.json",
    "daemonTickMs": 5000
  }
}
```

`daemonTickMs` controls how often the daemon polls for newly registered triggers (default: 5000ms).

---

## Built-in Trigger Types

### `cron` — Scheduled execution

Fires on a cron schedule. Uses standard 5-field or 6-field (with seconds) cron syntax.

```
┌─ second (optional)
│ ┌─ minute
│ │ ┌─ hour
│ │ │ ┌─ day of month
│ │ │ │ ┌─ month
│ │ │ │ │ ┌─ day of week
│ │ │ │ │ │
* * * * * *
```

Config: `{ "cron": "0 9 * * MON-FRI" }` — fires at 9am every weekday

### `delay` — One-shot timer

Fires once after a specified delay, then deactivates automatically.

Config: `{ "ms": 60000 }` — fires after 60 seconds

### `inbox_message` — File watcher

Fires when a new line is appended to a JSONL file. Useful for external systems to queue messages for agents.

Config: `{ "filePath": "/path/to/inbox.jsonl" }`

---

## Registering a Trigger

Use the `register_trigger` tool (available to agents with access to it):

```
register_trigger({
  type: "cron",
  config: { cron: "0 9 * * MON-FRI" },
  action: {
    invokeAgent: "ur-agent",
    context: "Good morning! Please prepare today's standup summary by reviewing yesterday's conversation history."
  },
  onError: {
    retry: { maxAttempts: 3, backoffMs: 10000 },
    notifyParticipant: "user",
    message: "Daily standup trigger failed"
  }
})
```

The trigger gets a unique `id` and is persisted to the registry. It starts running immediately if the daemon is active.

---

## Managing Triggers

| Tool | Description |
|---|---|
| `list_triggers` | List all registered triggers with their id, type, active state, and config |
| `cancel_trigger` | Remove a trigger permanently by id |
| `update_trigger` | Update a trigger's config, action, or active state |

---

## Error Handling

```json
{
  "onError": {
    "retry": {
      "maxAttempts": 3,
      "backoffMs": 5000
    },
    "notifyParticipant": "user",
    "message": "The daily report trigger encountered an error"
  }
}
```

- `retry`: if the trigger generator throws, retry up to `maxAttempts` times with `backoffMs` delay between attempts
- `notifyParticipant`: if retries are exhausted, send an error notification message to this participant
- A trigger that exhausts all retries is automatically deactivated

---

## Custom Trigger Types

You can create your own trigger types by placing `.js`/`.mjs` files in `./triggers/` (configurable via `triggersDir` in workspace config). Each file must export a default object implementing the `TriggerType` interface.

See [Architecture internals: Triggers](../architecture/triggers-internals.md) for how to write one.

---

## Practical Examples

### Daily standup report (cron)

```
register_trigger({
  type: "cron",
  config: { cron: "0 9 * * MON-FRI" },
  action: {
    invokeAgent: "ur-agent",
    context: "Prepare a daily standup summary from yesterday's activity."
  }
})
```

### One-shot reminder after 1 hour (delay)

```
register_trigger({
  type: "delay",
  config: { ms: 3600000 },
  action: {
    invokeAgent: "ur-agent",
    context: "Reminder: check whether the deployment is stable."
  }
})
```

### File inbox watcher (inbox_message)

```
register_trigger({
  type: "inbox_message",
  config: { filePath: "/tmp/legion-inbox.jsonl" },
  action: {
    invokeAgent: "ur-agent",
    context: "A new message arrived in the inbox file. Process it."
  }
})
```

The event object passed to the agent's context includes the parsed JSON line content.

---

## See Also

- [Architecture internals: Triggers](../architecture/triggers-internals.md) — how TriggerDaemon, TriggerRegistry, and TriggerType work
````

- [ ] **Step 2: Commit**

```bash
git add docs/guides/triggers.md
git commit -m "docs: add user guide for triggers"
```

---

### Task A3: Architecture doc for custom tools internals

**Files:**
- Create: `docs/architecture/custom-tools-internals.md`

- [ ] **Step 1: Create `docs/architecture/custom-tools-internals.md`**

````markdown
# Custom Tools — Architecture Internals

This document describes how custom workspace tools are discovered, validated, registered, and executed. See [docs/guides/custom-tools.md](../guides/custom-tools.md) for user-facing usage.

---

## Overview

```
Workspace.initialize()
  └─ WorkspaceToolLoader.load()
       ├─ readdir(toolsDir)
       ├─ dynamic import() per .js/.mjs file
       ├─ validate: name, description, parameters, execute
       └─ ToolRegistry.register(tool)
```

Custom tools are indistinguishable from built-in tools after registration. They go through the same authorization pipeline and share the same `ToolContext`.

---

## `WorkspaceToolLoader`

**File:** `packages/core/src/tools/WorkspaceToolLoader.ts`

```typescript
class WorkspaceToolLoader {
  constructor(toolsDir: string, registry: ToolRegistry)
  async load(): Promise<void>
}
```

**Discovery:** Lists all `.js` and `.mjs` files in `toolsDir`. Uses `pathToFileURL` for cross-platform dynamic import compatibility.

**Validation (isValidTool):**
```typescript
typeof tool.name === 'string'
typeof tool.description === 'string'
typeof tool.parameters === 'object'
typeof tool.execute === 'function'
```

Malformed files are skipped with a `console.warn` and do not crash workspace initialization.

**Registration:** Each valid tool is passed to `ToolRegistry.register(tool)`. If a tool with the same `name` was already registered (e.g., a built-in), the built-in takes precedence because built-ins are registered first in `Workspace.initialize()`.

---

## `ToolRegistry`

**File:** `packages/core/src/tools/ToolRegistry.ts`

Central store mapping `name → Tool`. Key methods:

```typescript
register(tool: Tool): void        // throws if name already registered
has(name: string): boolean
get(name: string): Tool | undefined
resolveForParticipant(participant): Tool[]  // applies tool policies
```

`resolveForParticipant` filters tools based on the participant's `tools` config:
- `"*": { mode: ... }` — expose all registered tools
- Explicit tool names — expose only listed tools
- Missing tool names — tool is not exposed to that participant

---

## `ToolContext`

**File:** `packages/core/src/tools/Tool.ts`

Passed as the second argument to every tool's `execute()`:

```typescript
interface ToolContext {
  participantId: string;          // id of the agent calling this tool
  session: Session;               // current session
  workspaceRoot: string;          // absolute path to workspace directory
  config: Config;                 // layered config (workspace + global + defaults)
  storage: Storage;               // .legion/ directory I/O
  eventBus: EventBus;             // emit custom events
  toolRegistry: ToolRegistry;     // all registered tools
  authEngine: AuthEngine;         // authorization engine
  pendingApprovalRegistry: PendingApprovalRegistry;
  conversation: Conversation;     // the conversation this tool call is part of
}
```

---

## `ToolResult`

```typescript
interface ToolResult {
  status: 'success' | 'error' | 'approval_required' | 'rejected';
  data?: unknown;       // returned to LLM on success
  error?: string;       // returned to LLM on error
  approvalRequest?: ApprovalRequest;  // for requires_approval flow
}
```

The LLM receives `data` or `error` as the tool result content. `approval_required` and `rejected` are handled by the `ToolExecutor` / `AgentRuntime` loop.

---

## Authorization Pipeline

Custom tools go through the same `AuthEngine` as built-ins:

1. `ToolExecutor.execute()` calls `AuthEngine.checkAuthorization(participantId, toolName, args)`
2. `AuthEngine` looks up the tool policy for `participantId`:
   - `auto` → execute immediately
   - `requires_approval` → pause, emit `approval:requested` event, wait for response
   - `deny` → return `{ status: 'rejected' }`
3. Policy resolution order: participant config → workspace config → built-in default (reads=auto, writes=requires_approval)

---

## Lifecycle

```
Workspace.initialize()
  1. registerBuiltinTools()           ← all built-in tools registered first
  2. WorkspaceToolLoader.load()       ← custom tools registered after
  3. createTriggerTools()             ← trigger tools registered last (if daemon enabled)
```

Custom tools loaded after built-ins ensures built-in names are never overwritten by user files.
````

- [ ] **Step 2: Commit**

```bash
git add docs/architecture/custom-tools-internals.md
git commit -m "docs: add architecture internals for custom tools"
```

---

### Task A4: Architecture doc for triggers internals

**Files:**
- Create: `docs/architecture/triggers-internals.md`

- [ ] **Step 1: Create `docs/architecture/triggers-internals.md`**

````markdown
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
````

- [ ] **Step 2: Commit**

```bash
git add docs/architecture/triggers-internals.md
git commit -m "docs: add architecture internals for triggers"
```

---

### Task A5: Update README.md

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Add `@legion-collective/server` to the Packages table**

Find the Packages table (under `### Packages`). Replace:

```markdown
| Package | Description |
|---|---|
| `@legion-collective/core` | The engine — participants, sessions, conversations, runtimes, tools, providers, authorization. Zero UI concerns. |
| `@legion-collective/cli` | CLI entry point & interactive REPL. Provides `REPLRuntime` for terminal-based human participation. |
```

With:

```markdown
| Package | Description |
|---|---|
| `@legion-collective/core` | The engine — participants, sessions, conversations, runtimes, tools, providers, authorization. Zero UI concerns. |
| `@legion-collective/cli` | CLI entry point & interactive REPL. Provides `REPLRuntime` for terminal-based human participation. |
| `@legion-collective/server` | Fastify HTTP + WebSocket server. Serves the Vue 3 SPA and bridges the EventBus to WebSocket clients for real-time updates. |
```

- [ ] **Step 2: Add `TriggerDaemon` and `WorkspaceToolLoader` to Key Abstractions table**

Find the Key Abstractions table. Add two rows after `EventBus`:

```markdown
| **TriggerDaemon** | Runs active triggers as async generators. Fires agent invocations when conditions are met, with exponential backoff retry on error. |
| **WorkspaceToolLoader** | Scans `./tools/` for `.js`/`.mjs` files and registers them as tools at workspace init, alongside built-in tools. |
```

- [ ] **Step 3: Add trigger tools to Built-in Tools tables**

After the Exploration table, add a new Trigger Management table:

```markdown
### Trigger Management
| Tool | Description |
|---|---|
| `register_trigger` | Register a new trigger (cron, delay, inbox_message, or custom type) |
| `cancel_trigger` | Remove a trigger by id |
| `list_triggers` | List all registered triggers and their status |
| `update_trigger` | Update a trigger's config, action, or active state |
```

- [ ] **Step 4: Add Custom Tools section (after Authorization section)**

```markdown
## Custom Tools

Agents can access tools you define in `./tools/` — JavaScript files that export a `Tool` object with `name`, `description`, `parameters`, and `execute`. Custom tools are loaded at workspace startup and participate in the same authorization system as built-in tools.

See [docs/guides/custom-tools.md](docs/guides/custom-tools.md) for a full guide.
```

- [ ] **Step 5: Add Triggers section (after Custom Tools)**

```markdown
## Triggers

Triggers let agents run automatically on a schedule or in response to file system events — no human message needed. Enable the trigger daemon in `.legion/config.json`, then register triggers using the `register_trigger` tool. Built-in types: `cron`, `delay`, `inbox_message`. Custom trigger types can be added in `./triggers/`.

See [docs/guides/triggers.md](docs/guides/triggers.md) for a full guide.
```

- [ ] **Step 6: Add Web Interface section (after Triggers)**

```markdown
## Web Interface

Legion includes a browser-based interface. Start it with:

```bash
legion serve
```

Opens a Vue 3 SPA at `http://localhost:3000` with:
- **Chat** — real-time conversation view with tool call expansion, approval cards, and nested communicate blocks
- **Collective** — create, edit, and retire agents; configure tool policies and approval authority
- **Sessions** — browse session and conversation history
- **Processes** — monitor and manage background shell processes
- **Triggers** — view and manage registered triggers
- **Files** — workspace file explorer
- **Config** — edit workspace configuration

All views are driven by WebSocket events from the Legion EventBus for real-time updates.
```

- [ ] **Step 7: Update Roadmap table**

Replace the existing Roadmap table with:

```markdown
| Phase | Status | Description |
|---|---|---|
| **Phase 1: Core Engine** | ✅ Complete | Sessions, conversations, runtimes, tools, providers, authorization, CLI/REPL |
| **Phase 2: Process Management** | ✅ Complete | Shell process spawn, background processes, output streaming |
| **Phase 3: Authorization** | ✅ Complete | Granular tool policies, delegated approval authority, approval logging |
| **Phase 4: Web Interface** | ✅ Complete | Vue 3 SPA, Fastify server, WebSocket bridge, 7 views |
| **Triggers & Custom Tools** | ✅ Complete | Cron/delay/inbox triggers, trigger daemon, workspace tool loader |
| **Phase 5: Learning & Memory** | 📋 Planned | Cross-session knowledge, conversation search, dynamic system prompts |
| **Phase 6: Advanced** | 📋 Planned | Local models (Ollama), web browsing, plugin system, multi-user |
```

- [ ] **Step 8: Update Project Structure tree**

Replace the existing packages structure with:

```markdown
```
packages/
  core/                        # @legion-collective/core — the engine
    src/
      collective/              # Participant types, Collective CRUD, default factories
      communication/           # Message, Conversation (with locking), Session
      runtime/                 # ParticipantRuntime, AgentRuntime, MockRuntime, ToolExecutor
      tools/                   # Tool interface, ToolRegistry, WorkspaceToolLoader, built-in tools
      triggers/                # TriggerType, TriggerEntry, TriggerRegistry, TriggerDaemon, built-ins
      providers/               # LLM adapters (Anthropic, OpenAI, OpenRouter) + MessageTranslator
      config/                  # Layered config with Zod schemas
      workspace/               # Workspace discovery/init, Storage (JSON persistence)
      authorization/           # AuthEngine, policies, ApprovalRequest
      events/                  # EventBus & event type definitions
      errors/                  # Custom error types

  cli/                         # @legion-collective/cli — terminal interface
    src/
      commands/                # CLI commands (init, start, config, collective, serve)
      repl/                    # REPL loop, REPLRuntime, event-driven display
      approval/                # Terminal-based approve/reject prompts

  server/                      # @legion-collective/server — web server
    src/
      routes/                  # REST API route handlers
      runtime/                 # WebRuntime for browser users
      websocket/               # WebSocket manager + EventBus bridge
    web/                       # Vue 3 SPA (separate npm project)
      src/
        views/                 # Page-level components
        components/            # Reusable UI components
        composables/           # Vue composables (state + API calls)
        router/                # Vue Router config
```
```

- [ ] **Step 9: Update Workspace Directory tree to include triggers**

Replace the sessions entry in the workspace tree to add:

```
  triggers/
    registry.json              # Trigger registry (git-ignored)
```

- [ ] **Step 10: Commit**

```bash
git add README.md
git commit -m "docs: update README with server package, custom tools, triggers, web interface, roadmap"
```

---

### Task A6: Update `docs/ARCHITECTURE.md`

**Files:**
- Modify: `docs/ARCHITECTURE.md`

- [ ] **Step 1: Read the current ARCHITECTURE.md to find the right insertion point**

```bash
cat docs/ARCHITECTURE.md
```

- [ ] **Step 2: Add a Triggers section**

After the existing section that describes the tool system (or at the end of the main content), add:

```markdown
## Trigger Daemon

The trigger system provides event-driven and scheduled agent invocations without human input. Each trigger is an instance of a `TriggerType` — an object whose `create(config)` method returns an async generator. The generator yields one value per event (e.g., each cron tick, each file append). A `TriggerDaemon` manages the generator pool: on each daemon tick it syncs the `TriggerRegistry`, starts generators for newly active triggers, calls `onAction` on each yield, and handles errors with configurable retry/backoff.

Custom trigger types can be added in `./triggers/` as `.js`/`.mjs` files exporting a default `TriggerType` object. They are loaded alongside built-ins at workspace initialization.

See [docs/architecture/triggers-internals.md](architecture/triggers-internals.md) for full internals.
```

- [ ] **Step 3: Add a Workspace Tool Loader section**

```markdown
## Workspace Tool Loader

Custom tools are loaded at workspace initialization by `WorkspaceToolLoader`, which scans the `toolsDir` directory (default `./tools/`) for `.js`/`.mjs` files. Valid files (those with `name`, `description`, `parameters`, and `execute` fields) are registered in the same `ToolRegistry` as built-in tools. They participate in the same authorization pipeline and are exposed to agents via the same tool policy config.

See [docs/architecture/custom-tools-internals.md](architecture/custom-tools-internals.md) for full internals.
```

- [ ] **Step 4: Commit**

```bash
git add docs/ARCHITECTURE.md
git commit -m "docs: add trigger daemon and workspace tool loader sections to ARCHITECTURE.md"
```

---

## Part B: Web Feature Tasks

### Task B1: Add trigger events to `events.ts`

**Files:**
- Modify: `packages/core/src/events/events.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/core/src/events/events.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import type { TriggerFiredEvent, TriggerErrorEvent, TriggerDeactivatedEvent, LegionEvent, EventMap } from './events.js';

describe('Trigger event types', () => {
  it('TriggerFiredEvent has the right shape', () => {
    const event: TriggerFiredEvent = {
      type: 'trigger:fired',
      triggerId: 'trig-1',
      triggerType: 'cron',
      invokedAgent: 'ur-agent',
      payload: { firedAt: '2026-01-01T09:00:00Z' },
      timestamp: new Date(),
    };
    expect(event.type).toBe('trigger:fired');
  });

  it('TriggerErrorEvent has the right shape', () => {
    const event: TriggerErrorEvent = {
      type: 'trigger:error',
      triggerId: 'trig-1',
      triggerType: 'cron',
      error: 'Connection refused',
      attempt: 1,
      maxAttempts: 3,
      timestamp: new Date(),
    };
    expect(event.type).toBe('trigger:error');
  });

  it('TriggerDeactivatedEvent has the right shape', () => {
    const event: TriggerDeactivatedEvent = {
      type: 'trigger:deactivated',
      triggerId: 'trig-1',
      triggerType: 'cron',
      reason: 'retries_exhausted',
      timestamp: new Date(),
    };
    expect(event.type).toBe('trigger:deactivated');
  });

  it('trigger events are part of the LegionEvent union', () => {
    const events: LegionEvent[] = [
      {
        type: 'trigger:fired',
        triggerId: 'trig-1',
        triggerType: 'cron',
        invokedAgent: 'ur-agent',
        payload: {},
        timestamp: new Date(),
      },
    ];
    expect(events[0].type).toBe('trigger:fired');
  });

  it('EventMap contains trigger event keys', () => {
    const key1: keyof EventMap = 'trigger:fired';
    const key2: keyof EventMap = 'trigger:error';
    const key3: keyof EventMap = 'trigger:deactivated';
    expect(key1).toBe('trigger:fired');
    expect(key2).toBe('trigger:error');
    expect(key3).toBe('trigger:deactivated');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx vitest run packages/core/src/events/events.test.ts
```

Expected: FAIL — types not found.

- [ ] **Step 3: Add trigger event interfaces to `packages/core/src/events/events.ts`**

After the `ConversationMessageReplacedEvent` interface, add:

```typescript
// ── Trigger Events ──────────────────────────────────────────

export interface TriggerFiredEvent {
  type: 'trigger:fired';
  triggerId: string;
  triggerType: string;
  invokedAgent: string;
  payload: Record<string, unknown>;
  timestamp: Date;
}

export interface TriggerErrorEvent {
  type: 'trigger:error';
  triggerId: string;
  triggerType: string;
  error: string;
  attempt: number;
  maxAttempts: number;
  timestamp: Date;
}

export interface TriggerDeactivatedEvent {
  type: 'trigger:deactivated';
  triggerId: string;
  triggerType: string;
  reason: 'completed' | 'retries_exhausted';
  timestamp: Date;
}
```

Add the three new types to the `LegionEvent` union:

```typescript
export type LegionEvent =
  | MessageSentEvent
  | MessageReceivedEvent
  | ToolCallEvent
  | ToolResultEvent
  | ApprovalRequestedEvent
  | ApprovalResolvedEvent
  | SessionStartedEvent
  | SessionEndedEvent
  | IterationEvent
  | ErrorEvent
  | ProcessStartedEvent
  | ProcessOutputEvent
  | ProcessCompletedEvent
  | ProcessErrorEvent
  | ConversationUpdatedEvent
  | ConversationMessageReplacedEvent
  | TriggerFiredEvent
  | TriggerErrorEvent
  | TriggerDeactivatedEvent;
```

Add to the `EventMap`:

```typescript
  'trigger:fired': TriggerFiredEvent;
  'trigger:error': TriggerErrorEvent;
  'trigger:deactivated': TriggerDeactivatedEvent;
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx vitest run packages/core/src/events/events.test.ts
```

Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/events/events.ts packages/core/src/events/events.test.ts
git commit -m "feat(core): add trigger:fired, trigger:error, trigger:deactivated event types"
```

---

### Task B2: Emit trigger events from `TriggerDaemon`

**Files:**
- Modify: `packages/core/src/triggers/TriggerDaemon.ts`
- Modify: `packages/core/src/triggers/TriggerDaemon.test.ts` (create if it doesn't exist)

- [ ] **Step 1: Check for existing TriggerDaemon tests**

```bash
ls packages/core/src/triggers/*.test.ts
```

- [ ] **Step 2: Write failing tests for event emission**

Create `packages/core/src/triggers/TriggerDaemon.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TriggerDaemon } from './TriggerDaemon.js';
import { TriggerRegistry } from './TriggerRegistry.js';
import { EventBus } from '../events/EventBus.js';
import type { TriggerType } from './TriggerType.js';
import type { TriggerEntry } from './TriggerEntry.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const makeEntry = (overrides: Partial<TriggerEntry> = {}): TriggerEntry => ({
  id: 'test-trigger',
  registeredBy: 'user',
  type: 'instant',
  config: {},
  action: { invokeAgent: 'agent-1', context: 'do something' },
  active: true,
  ...overrides,
});

const instantTrigger: TriggerType = {
  name: 'instant',
  description: 'fires once immediately',
  configSchema: {},
  async *create(_config) {
    yield { firedAt: 'now' };
  },
};

describe('TriggerDaemon event emission', () => {
  let tempDir: string;
  let registry: TriggerRegistry;
  let eventBus: EventBus;
  let daemon: TriggerDaemon;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'legion-daemon-test-'));
    registry = new TriggerRegistry(join(tempDir, 'registry.json'));
    eventBus = new EventBus();
  });

  afterEach(async () => {
    await daemon?.stop();
    await rm(tempDir, { recursive: true, force: true });
  });

  it('emits trigger:fired when a generator yields', async () => {
    await registry.add(makeEntry());
    const firedEvents: unknown[] = [];
    eventBus.on('trigger:fired', (e) => firedEvents.push(e));
    const onAction = vi.fn();

    daemon = new TriggerDaemon({
      registry,
      triggerTypes: [instantTrigger],
      onAction,
      daemonTickMs: 100,
      eventBus,
    });
    await daemon.start();
    // Give the generator time to run
    await new Promise(r => setTimeout(r, 50));

    expect(firedEvents.length).toBeGreaterThan(0);
    const event = firedEvents[0] as { type: string; triggerId: string; triggerType: string };
    expect(event.type).toBe('trigger:fired');
    expect(event.triggerId).toBe('test-trigger');
    expect(event.triggerType).toBe('instant');
  });

  it('emits trigger:deactivated when generator completes', async () => {
    await registry.add(makeEntry());
    const deactivatedEvents: unknown[] = [];
    eventBus.on('trigger:deactivated', (e) => deactivatedEvents.push(e));

    daemon = new TriggerDaemon({
      registry,
      triggerTypes: [instantTrigger],
      onAction: vi.fn(),
      daemonTickMs: 100,
      eventBus,
    });
    await daemon.start();
    await new Promise(r => setTimeout(r, 50));

    expect(deactivatedEvents.length).toBeGreaterThan(0);
    const event = deactivatedEvents[0] as { type: string; reason: string };
    expect(event.type).toBe('trigger:deactivated');
    expect(event.reason).toBe('completed');
  });

  it('emits trigger:error when generator throws', async () => {
    const errorTrigger: TriggerType = {
      name: 'erroring',
      description: 'throws immediately',
      configSchema: {},
      async *create(_config) {
        throw new Error('boom');
        yield {}; // unreachable, satisfies TS
      },
    };
    await registry.add(makeEntry({ type: 'erroring' }));
    const errorEvents: unknown[] = [];
    eventBus.on('trigger:error', (e) => errorEvents.push(e));

    daemon = new TriggerDaemon({
      registry,
      triggerTypes: [errorTrigger],
      onAction: vi.fn(),
      daemonTickMs: 100,
      eventBus,
    });
    await daemon.start();
    await new Promise(r => setTimeout(r, 50));

    expect(errorEvents.length).toBeGreaterThan(0);
    const event = errorEvents[0] as { type: string; error: string };
    expect(event.type).toBe('trigger:error');
    expect(event.error).toBe('boom');
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

```bash
npx vitest run packages/core/src/triggers/TriggerDaemon.test.ts
```

Expected: FAIL — `eventBus` option not accepted by daemon.

- [ ] **Step 4: Update `TriggerDaemon.ts` to accept and use `eventBus`**

Add `eventBus?: EventBus` to `TriggerDaemonOptions` and import the event types:

```typescript
import type { TriggerType } from './TriggerType.js'
import type { TriggerRegistry } from './TriggerRegistry.js'
import type { TriggerEntry, TriggerAction } from './TriggerEntry.js'
import type { EventBus } from '../events/EventBus.js'

interface TriggerDaemonOptions {
  registry: TriggerRegistry
  triggerTypes: TriggerType[]
  onAction: (action: TriggerAction, event: Record<string, unknown>) => Promise<void> | void
  onNotify?: (participantId: string, message: string) => Promise<void> | void
  daemonTickMs: number
  eventBus?: EventBus
}
```

In `runGenerator`, add event emissions at the three lifecycle points:

```typescript
private async runGenerator(
  entry: TriggerEntry,
  generator: AsyncGenerator<Record<string, unknown>>,
  attempts: number
): Promise<void> {
  try {
    for await (const event of generator) {
      if (!this.running) break
      this.options.eventBus?.emit('trigger:fired', {
        type: 'trigger:fired',
        triggerId: entry.id,
        triggerType: entry.type,
        invokedAgent: entry.action.invokeAgent,
        payload: event,
        timestamp: new Date(),
      })
      await this.options.onAction(entry.action, event)
    }
    // Generator completed naturally
    this.activeGenerators.delete(entry.id)
    await this.options.registry.setActive(entry.id, false)
    this.options.eventBus?.emit('trigger:deactivated', {
      type: 'trigger:deactivated',
      triggerId: entry.id,
      triggerType: entry.type,
      reason: 'completed',
      timestamp: new Date(),
    })
  } catch (err) {
    this.activeGenerators.delete(entry.id)
    const retry = entry.onError?.retry
    this.options.eventBus?.emit('trigger:error', {
      type: 'trigger:error',
      triggerId: entry.id,
      triggerType: entry.type,
      error: (err as Error).message,
      attempt: attempts + 1,
      maxAttempts: retry?.maxAttempts ?? 0,
      timestamp: new Date(),
    })
    if (retry && attempts < retry.maxAttempts) {
      await new Promise(r => setTimeout(r, retry.backoffMs))
      if (this.running) this.startGenerator(entry, attempts + 1)
    } else {
      await this.options.registry.setActive(entry.id, false)
      this.options.eventBus?.emit('trigger:deactivated', {
        type: 'trigger:deactivated',
        triggerId: entry.id,
        triggerType: entry.type,
        reason: 'retries_exhausted',
        timestamp: new Date(),
      })
      if (entry.onError?.notifyParticipant) {
        const msg = `${entry.onError.message ?? 'Trigger failed'}: ${(err as Error).message}`
        await this.options.onNotify?.(entry.onError.notifyParticipant, msg)
      }
    }
  }
}
```

- [ ] **Step 5: Update `Workspace.ts` to pass `eventBus` to `TriggerDaemon`**

In `packages/core/src/workspace/Workspace.ts`, find the `TriggerDaemon` constructor call and add `eventBus: this.eventBus`:

```typescript
this.triggerDaemon = new TriggerDaemon({
  registry: this.triggerRegistry,
  triggerTypes: allTypes,
  onAction: async (_action, _event) => {
    // Daemon-triggered agent invocations — to be wired by the consuming
    // application (e.g. CLI) by overriding or extending Workspace.
  },
  daemonTickMs: daemonConfig.daemonTickMs,
  eventBus: this.eventBus,
})
```

- [ ] **Step 6: Run test to verify it passes**

```bash
npx vitest run packages/core/src/triggers/TriggerDaemon.test.ts
```

Expected: PASS (3 tests).

- [ ] **Step 7: Run full test suite to check for regressions**

```bash
npm test
```

Expected: All tests pass.

- [ ] **Step 8: Commit**

```bash
git add packages/core/src/triggers/TriggerDaemon.ts packages/core/src/triggers/TriggerDaemon.test.ts packages/core/src/workspace/Workspace.ts
git commit -m "feat(core): emit trigger:fired/error/deactivated events from TriggerDaemon"
```

---

### Task B3: Add REST route for triggers

**Files:**
- Create: `packages/server/src/routes/triggers.ts`
- Modify: `packages/server/src/server.ts`

- [ ] **Step 1: Write the failing test**

In `packages/server/src/server.test.ts`, add a new `describe` block at the end:

```typescript
describe('GET /api/triggers', () => {
  it('should return 200 with an empty array when no triggers registered', async () => {
    const response = await server.app.inject({
      method: 'GET',
      url: '/api/triggers',
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(Array.isArray(body)).toBe(true);
  });
});

describe('PATCH /api/triggers/:id', () => {
  it('should return 404 for unknown trigger id', async () => {
    const response = await server.app.inject({
      method: 'PATCH',
      url: '/api/triggers/nonexistent',
      payload: { active: false },
      headers: { 'content-type': 'application/json' },
    });
    expect(response.statusCode).toBe(404);
  });
});

describe('DELETE /api/triggers/:id', () => {
  it('should return 404 for unknown trigger id', async () => {
    const response = await server.app.inject({
      method: 'DELETE',
      url: '/api/triggers/nonexistent',
    });
    expect(response.statusCode).toBe(404);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx vitest run packages/server/src/server.test.ts
```

Expected: FAIL — 404 (routes not registered).

- [ ] **Step 3: Create `packages/server/src/routes/triggers.ts`**

```typescript
import type { FastifyInstance } from 'fastify';
import type { Workspace } from '@legion-collective/core';
import { TriggerRegistry } from '@legion-collective/core';

export async function triggerRoutes(
  fastify: FastifyInstance,
  opts: { workspace: Workspace },
): Promise<void> {
  const { workspace } = opts;

  function getRegistry(): TriggerRegistry | null {
    return (workspace as unknown as { triggerRegistry: TriggerRegistry | null }).triggerRegistry;
  }

  fastify.get('/triggers', async (_request, reply) => {
    const registry = getRegistry();
    if (!registry) return [];
    try {
      return await registry.load();
    } catch {
      return reply.code(500).send({ error: 'Failed to load trigger registry' });
    }
  });

  fastify.patch('/triggers/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const registry = getRegistry();
    if (!registry) return reply.code(503).send({ error: 'Trigger daemon not enabled' });

    const entries = await registry.load();
    const entry = entries.find(e => e.id === id);
    if (!entry) return reply.code(404).send({ error: `Trigger not found: ${id}` });

    const changes = request.body as Record<string, unknown>;
    try {
      await registry.update(id, changes);
      const updated = await registry.load();
      return updated.find(e => e.id === id);
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      return reply.code(400).send({ error });
    }
  });

  fastify.delete('/triggers/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const registry = getRegistry();
    if (!registry) return reply.code(503).send({ error: 'Trigger daemon not enabled' });

    const entries = await registry.load();
    const entry = entries.find(e => e.id === id);
    if (!entry) return reply.code(404).send({ error: `Trigger not found: ${id}` });

    await registry.remove(id);
    return { status: 'deleted', id };
  });
}
```

> Note: `workspace.triggerRegistry` is private. The cast above is a minimal workaround — if the team prefers, expose `triggerRegistry` publicly on `Workspace` or add a `getTriggerRegistry()` accessor before this task. The plan works either way.

- [ ] **Step 4: Register the route in `packages/server/src/server.ts`**

Import:
```typescript
import { triggerRoutes } from './routes/triggers.js';
```

Add to the API routes registration block (after `toolRoutes`):
```typescript
await app.register(triggerRoutes, { workspace: this.workspace });
```

- [ ] **Step 5: Export `TriggerRegistry` from `@legion-collective/core` if not already exported**

Check `packages/core/src/index.ts` for `TriggerRegistry`. If missing, add:
```typescript
export { TriggerRegistry } from './triggers/TriggerRegistry.js';
```

- [ ] **Step 6: Run test to verify it passes**

```bash
npx vitest run packages/server/src/server.test.ts
```

Expected: PASS.

- [ ] **Step 7: Run full test suite**

```bash
npm test
```

Expected: All tests pass.

- [ ] **Step 8: Commit**

```bash
git add packages/server/src/routes/triggers.ts packages/server/src/server.ts packages/core/src/index.ts
git commit -m "feat(server): add GET/PATCH/DELETE /api/triggers route"
```

---

### Task B4: Add `useTriggers` composable

**Files:**
- Create: `packages/server/web/src/composables/useTriggers.ts`
- Create: `packages/server/web/src/composables/useTriggers.test.ts`

- [ ] **Step 1: Write failing tests**

Create `packages/server/web/src/composables/useTriggers.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useTriggers } from './useTriggers.js';

vi.mock('./useApi.js', () => ({
  useApi: () => ({
    get: vi.fn().mockResolvedValue([
      {
        id: 'trig-1',
        type: 'cron',
        config: { cron: '0 9 * * *' },
        action: { invokeAgent: 'ur-agent', context: 'daily report' },
        active: true,
        registeredBy: 'user',
      },
    ]),
    put: vi.fn().mockResolvedValue({ id: 'trig-1', active: false }),
    del: vi.fn().mockResolvedValue({ status: 'deleted' }),
  }),
}));

vi.mock('./useWebSocket.js', () => ({
  useWebSocket: () => ({
    onMessage: vi.fn().mockReturnValue(() => {}),
  }),
}));

describe('useTriggers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('fetchTriggers populates the triggers list', async () => {
    const { triggers, fetchTriggers } = useTriggers();
    await fetchTriggers();
    expect(triggers.value.length).toBe(1);
    expect(triggers.value[0].id).toBe('trig-1');
  });

  it('deleteTrigger removes entry from list', async () => {
    const { triggers, fetchTriggers, deleteTrigger } = useTriggers();
    await fetchTriggers();
    expect(triggers.value.length).toBe(1);
    await deleteTrigger('trig-1');
    expect(triggers.value.find(t => t.id === 'trig-1')).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx vitest run packages/server/web/src/composables/useTriggers.test.ts
```

Expected: FAIL — module not found.

- [ ] **Step 3: Create `packages/server/web/src/composables/useTriggers.ts`**

```typescript
import { ref, onUnmounted } from 'vue';
import { useApi } from './useApi.js';
import { useWebSocket, type WSMessage } from './useWebSocket.js';

export interface TriggerInfo {
  id: string;
  registeredBy: string;
  type: string;
  config: Record<string, unknown>;
  action: { invokeAgent: string; context: string };
  onError?: {
    notifyParticipant?: string;
    message?: string;
    retry?: { maxAttempts: number; backoffMs: number };
  };
  active: boolean;
}

const triggers = ref<TriggerInfo[]>([]);
const loading = ref(false);
const error = ref<string | null>(null);

export function useTriggers() {
  const api = useApi();
  const { onMessage } = useWebSocket();

  const unsub = onMessage((msg: WSMessage) => {
    if (
      msg.type === 'trigger:fired' ||
      msg.type === 'trigger:error' ||
      msg.type === 'trigger:deactivated'
    ) {
      fetchTriggers();
    }
  });

  onUnmounted(() => unsub());

  async function fetchTriggers() {
    loading.value = true;
    error.value = null;
    try {
      triggers.value = await api.get<TriggerInfo[]>('/triggers');
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err);
    } finally {
      loading.value = false;
    }
  }

  async function setActive(id: string, active: boolean) {
    await api.put(`/triggers/${id}`, { active });
    await fetchTriggers();
  }

  async function deleteTrigger(id: string) {
    await api.del(`/triggers/${id}`);
    triggers.value = triggers.value.filter(t => t.id !== id);
  }

  return { triggers, loading, error, fetchTriggers, setActive, deleteTrigger };
}
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx vitest run packages/server/web/src/composables/useTriggers.test.ts
```

Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/server/web/src/composables/useTriggers.ts packages/server/web/src/composables/useTriggers.test.ts
git commit -m "feat(web): add useTriggers composable"
```

---

### Task B5: Add `TriggerList.vue` component

**Files:**
- Create: `packages/server/web/src/components/triggers/TriggerList.vue`
- Create: `packages/server/web/src/components/triggers/TriggerList.test.ts`

- [ ] **Step 1: Write failing tests**

Create `packages/server/web/src/components/triggers/TriggerList.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import TriggerList from './TriggerList.vue';

const sampleTriggers = [
  {
    id: 'trig-1',
    type: 'cron',
    registeredBy: 'user',
    config: { cron: '0 9 * * *' },
    action: { invokeAgent: 'ur-agent', context: 'daily report' },
    active: true,
  },
  {
    id: 'trig-2',
    type: 'delay',
    registeredBy: 'user',
    config: { ms: 5000 },
    action: { invokeAgent: 'ur-agent', context: 'reminder' },
    active: false,
  },
];

describe('TriggerList', () => {
  it('renders a row for each trigger', () => {
    const wrapper = mount(TriggerList, {
      props: { triggers: sampleTriggers },
    });
    const rows = wrapper.findAll('[data-testid="trigger-row"]');
    expect(rows.length).toBe(2);
  });

  it('shows trigger type and target agent', () => {
    const wrapper = mount(TriggerList, {
      props: { triggers: sampleTriggers },
    });
    expect(wrapper.text()).toContain('cron');
    expect(wrapper.text()).toContain('ur-agent');
  });

  it('shows active/inactive state', () => {
    const wrapper = mount(TriggerList, {
      props: { triggers: sampleTriggers },
    });
    expect(wrapper.text()).toContain('Active');
    expect(wrapper.text()).toContain('Inactive');
  });

  it('emits toggle-active when toggle button clicked', async () => {
    const wrapper = mount(TriggerList, {
      props: { triggers: sampleTriggers },
    });
    const toggleButtons = wrapper.findAll('[data-testid="toggle-active"]');
    await toggleButtons[0].trigger('click');
    expect(wrapper.emitted('toggle-active')).toBeTruthy();
    expect(wrapper.emitted('toggle-active')![0]).toEqual(['trig-1', false]);
  });

  it('emits delete when delete button clicked', async () => {
    const wrapper = mount(TriggerList, {
      props: { triggers: sampleTriggers },
    });
    const deleteButtons = wrapper.findAll('[data-testid="delete-trigger"]');
    await deleteButtons[0].trigger('click');
    expect(wrapper.emitted('delete')).toBeTruthy();
    expect(wrapper.emitted('delete')![0]).toEqual(['trig-1']);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
npx vitest run packages/server/web/src/components/triggers/TriggerList.test.ts
```

Expected: FAIL — component not found.

- [ ] **Step 3: Create `packages/server/web/src/components/triggers/TriggerList.vue`**

```vue
<script setup lang="ts">
import type { TriggerInfo } from '../../composables/useTriggers.js';

defineProps<{
  triggers: TriggerInfo[];
}>();

const emit = defineEmits<{
  'toggle-active': [id: string, newActive: boolean];
  'delete': [id: string];
}>();

function configSummary(trigger: TriggerInfo): string {
  if (trigger.type === 'cron') return `cron: ${trigger.config.cron}`;
  if (trigger.type === 'delay') return `delay: ${trigger.config.ms}ms`;
  if (trigger.type === 'inbox_message') return `file: ${trigger.config.filePath}`;
  return JSON.stringify(trigger.config);
}
</script>

<template>
  <div class="overflow-x-auto">
    <table class="w-full text-sm text-left">
      <thead class="text-xs text-gray-400 uppercase bg-gray-800">
        <tr>
          <th class="px-4 py-3">Type</th>
          <th class="px-4 py-3">Config</th>
          <th class="px-4 py-3">Target Agent</th>
          <th class="px-4 py-3">Status</th>
          <th class="px-4 py-3">Actions</th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="trigger in triggers"
          :key="trigger.id"
          data-testid="trigger-row"
          class="border-b border-gray-800 hover:bg-gray-800/40"
        >
          <td class="px-4 py-3 font-mono text-legion-400">{{ trigger.type }}</td>
          <td class="px-4 py-3 text-gray-300 font-mono text-xs">{{ configSummary(trigger) }}</td>
          <td class="px-4 py-3 text-gray-300">{{ trigger.action.invokeAgent }}</td>
          <td class="px-4 py-3">
            <span
              :class="trigger.active
                ? 'bg-green-900/40 text-green-400 border border-green-700'
                : 'bg-gray-700/40 text-gray-400 border border-gray-600'"
              class="px-2 py-0.5 rounded-full text-xs font-medium"
            >
              {{ trigger.active ? 'Active' : 'Inactive' }}
            </span>
          </td>
          <td class="px-4 py-3 flex gap-2">
            <button
              data-testid="toggle-active"
              class="text-xs px-2 py-1 rounded bg-gray-700 hover:bg-gray-600 text-gray-200 transition-colors"
              @click="emit('toggle-active', trigger.id, !trigger.active)"
            >
              {{ trigger.active ? 'Deactivate' : 'Activate' }}
            </button>
            <button
              data-testid="delete-trigger"
              class="text-xs px-2 py-1 rounded bg-red-900/40 hover:bg-red-800 text-red-400 transition-colors"
              @click="emit('delete', trigger.id)"
            >
              Delete
            </button>
          </td>
        </tr>
      </tbody>
    </table>
    <div v-if="triggers.length === 0" class="py-12 text-center text-gray-500">
      No triggers registered. Use the <code class="text-legion-400">register_trigger</code> tool to add one.
    </div>
  </div>
</template>
```

- [ ] **Step 4: Run test to verify it passes**

```bash
npx vitest run packages/server/web/src/components/triggers/TriggerList.test.ts
```

Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add packages/server/web/src/components/triggers/TriggerList.vue packages/server/web/src/components/triggers/TriggerList.test.ts
git commit -m "feat(web): add TriggerList component"
```

---

### Task B6: Add `TriggersView.vue`, router route, and sidebar link

**Files:**
- Create: `packages/server/web/src/views/TriggersView.vue`
- Modify: `packages/server/web/src/router/index.ts`
- Modify: `packages/server/web/src/components/layout/Sidebar.vue`

- [ ] **Step 1: Create `packages/server/web/src/views/TriggersView.vue`**

```vue
<script setup lang="ts">
import { onMounted } from 'vue';
import { useTriggers } from '../composables/useTriggers.js';
import TriggerList from '../components/triggers/TriggerList.vue';

const { triggers, loading, error, fetchTriggers, setActive, deleteTrigger } = useTriggers();

onMounted(() => fetchTriggers());
</script>

<template>
  <div class="p-6">
    <div class="mb-6 flex items-center justify-between">
      <div>
        <h1 class="text-xl font-semibold text-white">Triggers</h1>
        <p class="text-sm text-gray-400 mt-1">
          Scheduled and event-driven agent invocations. Register triggers using the
          <code class="text-legion-400">register_trigger</code> tool.
        </p>
      </div>
      <button
        class="text-sm px-3 py-1.5 rounded bg-gray-700 hover:bg-gray-600 text-gray-200 transition-colors"
        @click="fetchTriggers"
      >
        Refresh
      </button>
    </div>

    <div v-if="loading" class="text-gray-400 text-sm py-8 text-center">Loading triggers...</div>
    <div v-else-if="error" class="text-red-400 text-sm py-8 text-center">{{ error }}</div>
    <div v-else class="bg-gray-900 rounded-lg border border-gray-800">
      <TriggerList
        :triggers="triggers"
        @toggle-active="setActive"
        @delete="deleteTrigger"
      />
    </div>
  </div>
</template>
```

- [ ] **Step 2: Add `/triggers` route to the router**

In `packages/server/web/src/router/index.ts`, add:

```typescript
const TriggersView = () => import('../views/TriggersView.vue');
```

And add to the routes array:

```typescript
{ path: '/triggers', component: TriggersView },
```

- [ ] **Step 3: Add Triggers nav link to `Sidebar.vue`**

In `packages/server/web/src/components/layout/Sidebar.vue`, add to the `links` array after Processes:

```typescript
{ path: '/triggers', label: 'Triggers', icon: '⏰' },
```

- [ ] **Step 4: Run the full test suite**

```bash
npm test
```

Expected: All tests pass.

- [ ] **Step 5: Commit**

```bash
git add packages/server/web/src/views/TriggersView.vue packages/server/web/src/router/index.ts packages/server/web/src/components/layout/Sidebar.vue
git commit -m "feat(web): add TriggersView, /triggers route, and sidebar nav link"
```

---

## Final Verification

- [ ] **Build all packages**

```bash
npm run build
```

Expected: No TypeScript errors in core, server, or CLI.

- [ ] **Run full test suite**

```bash
npm test
```

Expected: All tests pass.

- [ ] **Lint**

```bash
npm run lint
```

Expected: No errors.
