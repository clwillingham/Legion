# Design: Documentation & Trigger Web Visibility

**Date:** 2026-03-29  
**Status:** Approved  
**Topic:** Documentation for triggers + custom tools, and web interface visibility into the trigger registry

---

## Context

The `fd40a60` merge commit added two major features to Legion:
- **Trigger Daemon** — scheduled/event-driven agent invocations (cron, delay, inbox_message, custom types)
- **Workspace Tool Loader** — drop-in custom tools loaded from `./tools/*.js` at workspace init

Neither feature is documented anywhere. The README roadmap incorrectly lists phases 2–4 as planned/partial, and the web interface shows no trigger registry data.

---

## Scope

This design covers two tasks:
1. **Documentation** — new guides (`docs/guides/`) + new architecture docs (`docs/architecture/`) + README + ARCHITECTURE.md updates
2. **Web interface** — Trigger Registry view in the Vue SPA + backing REST API route

---

## Part 1: Documentation

### Structure

```
docs/
  guides/                        (NEW — user-facing how-to guides)
    custom-tools.md
    triggers.md
  architecture/                  (NEW — developer internals)
    custom-tools-internals.md
    triggers-internals.md
```

Existing files updated: `README.md`, `docs/ARCHITECTURE.md`

---

### `docs/guides/custom-tools.md`

**Audience:** Legion users who want to extend agent capabilities with their own tools.

**Sections:**
1. **Overview** — what custom tools are, why you'd use them (private APIs, DB queries, internal services)
2. **Creating a tool file** — annotated example in JS/MJS:
   - `name` (snake_case, unique)
   - `description` (shown to LLMs — be descriptive)
   - `parameters` (JSON Schema)
   - `execute(args, context)` → `{ status: 'success', data }` or `{ status: 'error', error }`
3. **Available context** — `context.workspace`, `context.session`, `context.participantId`, `context.eventBus`
4. **File placement** — `./tools/` directory (configurable via `toolsDir` in workspace config)
5. **Giving agents access** — tool policies in `.legion/collective/<agent>.json`
6. **Error handling** — return errors, don't throw; LLM receives error and adapts
7. **Examples:**
   - HTTP fetch tool (calls an external API)
   - Timestamp tool (no I/O, pure utility)

---

### `docs/guides/triggers.md`

**Audience:** Legion users who want agents to run automatically on a schedule or event.

**Sections:**
1. **Overview** — what triggers are, how they relate to agents (daemon fires → agent invoked)
2. **Built-in trigger types:**
   - `cron` — standard 5/6-field cron expression, uses `node-cron`
   - `delay` — one-shot timer in milliseconds
   - `inbox_message` — file watcher, fires on new JSONL line appended to a file
3. **Registering a trigger** — using the `register_trigger` tool (with config examples per type)
4. **Trigger actions** — `invokeAgent` + `context` message passed to agent
5. **Error handling config** — `onError.retry.maxAttempts`, `onError.retry.backoffMs`, `onError.notifyParticipant`
6. **Managing triggers** — `list_triggers`, `cancel_trigger`, `update_trigger`
7. **Custom trigger types** — brief intro (point to architecture doc for writing one); placement in `./triggers/`
8. **Practical examples:**
   - Daily standup report (cron)
   - One-shot reminder (delay)
   - File inbox watcher (inbox_message)
9. **Enabling the daemon** — workspace config: `triggerDaemon.enabled: true`

---

### `docs/architecture/custom-tools-internals.md`

**Audience:** Developers extending Legion or understanding its internals.

**Sections:**
1. **`WorkspaceToolLoader`** — file discovery (glob `./tools/**/*.{js,mjs}`), dynamic import, validation logic
2. **Validation rules** — required fields (`name`, `description`, `parameters`, `execute`), what happens on malformed files (skip + warn)
3. **Registration** — how `WorkspaceToolLoader` feeds into `ToolRegistry`; coexistence with built-in tools
4. **`ToolContext` interface** — full field listing with types
5. **Authorization** — custom tools go through the same `AuthEngine` policy pipeline as built-in tools
6. **`ToolResult` contract** — all status values and when to use each
7. **Lifecycle** — when loading happens (during `Workspace.initialize()`)

---

### `docs/architecture/triggers-internals.md`

**Audience:** Developers extending Legion or writing custom trigger types.

**Sections:**
1. **`TriggerType<TConfig>` interface** — `name`, `description`, `configSchema` (JSON Schema), `create(config): AsyncGenerator<Record<string, unknown>>`
2. **The async generator contract** — yield = event fires, return/done = trigger completes, throw = error (retried)
3. **`TriggerEntry` schema** — full field listing (`id`, `type`, `config`, `action`, `onError`, `active`)
4. **`TriggerRegistry`** — persistence in `.legion/triggers/registry.json`, load/save/add/remove/setActive APIs
5. **`TriggerDaemon`** — generator pool lifecycle, polling interval (`daemonTickMs`), how it calls `onAction`, exponential backoff retry, auto-deactivation on exhaustion
6. **`workspace-trigger-loader.ts`** — discovery of `./triggers/*.{js,mjs}` files, validation, registration alongside built-ins
7. **Writing a custom trigger type** — annotated example (e.g., a webhook receiver, a price-threshold trigger)
8. **Integration point** — `Workspace.initialize()` wiring

---

### `README.md` updates

**Architecture diagram:**
- Add `@legion-collective/server` package row to Packages table
- Add `WebRuntime` to the runtime layer in the ASCII diagram

**Packages table:** Add:
| `@legion-collective/server` | Fastify HTTP + WebSocket server. Serves the Vue SPA and bridges EventBus to WebSocket clients. |

**Key Abstractions table:** Add:
| `TriggerDaemon` | Runs active triggers as async generators, fires agent invocations when conditions fire |  
| `WorkspaceToolLoader` | Scans `./tools/` for `.js`/`.mjs` files and registers them as tools at workspace init |

**Built-in Tools tables:** Add:
- Trigger tools section: `register_trigger`, `cancel_trigger`, `list_triggers`, `update_trigger`
- Process tools section: `spawn_process`, `list_processes`, `get_process_output`, `stop_process`

**New sections (after Authorization):**
- **Custom Tools** — one paragraph + link to `docs/guides/custom-tools.md`
- **Triggers** — one paragraph + link to `docs/guides/triggers.md`
- **Web Interface** — `legion serve`, Vue SPA at `localhost:3000`, WebSocket-driven real-time updates

**Roadmap updates:**
- Phase 2 (Process & Files): ✅ Complete
- Phase 3 (Authorization): ✅ Complete
- Phase 4 (Web Interface): ✅ Complete
- Add: **Triggers & Custom Tools**: ✅ Complete

**Project structure tree:** Add `server/`, `triggers/` (core), `tools/` (workspace example)

---

### `docs/ARCHITECTURE.md` updates

Add a paragraph on the Trigger Daemon (async generator model, registry persistence, daemon loop) with a link to `docs/architecture/triggers-internals.md`.

Add a paragraph on the Workspace Tool Loader (discovery, validation, ToolRegistry integration) with a link to `docs/architecture/custom-tools-internals.md`.

---

## Part 2: Trigger Registry Web Visibility

### Goal

Add a **Triggers view** to the Vue SPA that shows:
- All registered triggers (id, type, config summary, target agent, active state)
- Ability to activate/deactivate a trigger
- Real-time updates when trigger state changes via WebSocket events

### REST API: new endpoint in `packages/server/src/routes/`

New file: `packages/server/src/routes/triggers.ts`

| Route | Method | Purpose |
|---|---|---|
| `GET /api/triggers` | GET | List all trigger entries from `TriggerRegistry` |
| `PATCH /api/triggers/:id` | PATCH | Update a trigger (specifically `active` field, or full update) |
| `DELETE /api/triggers/:id` | DELETE | Cancel (remove) a trigger by id |

Register in `packages/server/src/server.ts` alongside existing routes.

> Note: Trigger registration (creation) is intentionally kept as a tool call — agents register triggers. The REST endpoints are for visibility and operator control only.

### WebSocket events

The `TriggerDaemon` should emit EventBus events on trigger state changes. These bridge to WebSocket automatically via the existing EventBus→WS bridge. New event types:

| Event | When |
|---|---|
| `trigger:fired` | A trigger condition fired and agent was invoked |
| `trigger:error` | A trigger generator threw an error |
| `trigger:deactivated` | A trigger was auto-deactivated (exhausted retries or completed) |

These events flow to the web client the same way all other events do — no new WebSocket plumbing needed.

### Vue SPA: new view

**New composable:** `packages/server/web/src/composables/useTriggers.ts`
- State: `triggers` (list), `loading`, `error`
- Methods: `fetchTriggers()`, `setActive(id, active)`, `deleteTrigger(id)`
- WS handler: listen for `trigger:fired`, `trigger:error`, `trigger:deactivated` events to update list reactively

**New components:**
- `packages/server/web/src/components/triggers/TriggerList.vue` — table of all triggers with status badge, config summary, active toggle, delete button
- `packages/server/web/src/components/triggers/TriggerCard.vue` — expanded view of a single trigger (full config JSON, action details, error stats)

**New view:**
- `packages/server/web/src/views/TriggersView.vue` — page wrapper, uses `TriggerList`, handles empty state

**Router:** Add `/triggers` route to `packages/server/web/src/router/index.ts`

**Navigation:** Add "Triggers" nav link alongside existing (Chat, Collective, Sessions, Processes, Files, Config)

---

## Out of Scope

- Creating/editing triggers from the web UI (use the CLI or agent tools)
- Trigger execution history / audit log (Phase 5 territory)
- Custom trigger type file management via web UI

---

## Files Changed Summary

| File | Action |
|---|---|
| `README.md` | Update |
| `docs/ARCHITECTURE.md` | Update |
| `docs/guides/custom-tools.md` | Create |
| `docs/guides/triggers.md` | Create |
| `docs/architecture/custom-tools-internals.md` | Create |
| `docs/architecture/triggers-internals.md` | Create |
| `packages/core/src/events/events.ts` | Update — add trigger event interfaces + union types |
| `packages/core/src/triggers/TriggerDaemon.ts` | Update — emit trigger events |
| `packages/server/src/routes/triggers.ts` | Create |
| `packages/server/src/server.ts` | Update — register triggers route |
| `packages/server/web/src/composables/useTriggers.ts` | Create |
| `packages/server/web/src/components/triggers/TriggerList.vue` | Create |
| `packages/server/web/src/components/triggers/TriggerCard.vue` | Create |
| `packages/server/web/src/views/TriggersView.vue` | Create |
| `packages/server/web/src/router/index.ts` | Update — add /triggers route |
| `packages/server/web/src/components/layout/Sidebar.vue` | Update — add Triggers nav link |
