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
