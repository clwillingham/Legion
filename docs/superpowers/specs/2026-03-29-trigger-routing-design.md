# Trigger Routing — Design Spec

**Date:** 2026-03-29  
**Status:** Approved

## Problem

The `TriggerDaemon` is fully implemented up to the point where `onAction` is called, but `onAction` is a no-op stub in `Workspace`. When a trigger fires, no agent is ever invoked. The `TriggerEntry` schema already carries `action.invokeAgent` and `action.context` — the intent is clear, but the last mile (routing into `Session.send()`) is not wired.

Additionally, there is no workspace-level concept of an "active session". Each consumer (CLI, server) tracks the current session independently, and the daemon has no path to reach either.

## Goals

1. Wire `TriggerDaemon.onAction` to actually invoke an agent via `Session.send()`.
2. Add workspace-level active session tracking (`Workspace.setActiveSession()`).
3. Update CLI and server to call `setActiveSession()` whenever the active session changes.
4. Add an integration test proving a trigger fires and a mock participant receives the message.

## Non-Goals

- Routing triggers to specific named sessions (future: add optional `sessionId` to `TriggerEntry`).
- Removing or replacing the `status` field in `SessionData` (kept for future multi-session support).
- Collapsing the dual session reference (consumer `_session` + `workspace.activeSession`) into a single source of truth — deferred to a later refactor.
- Any changes to the trigger types, `TriggerRegistry`, or trigger tools.

---

## Design

### 1. `Workspace` — active session tracking

Add a private field and public method:

```typescript
private _activeSession: Session | null = null;

setActiveSession(session: Session | null): void {
  this._activeSession = session;
}
```

Wire `onAction` and `onNotify` in the daemon constructor call (inside `initialize()`) as closures over `this._activeSession`:

```typescript
onAction: async (action, event) => {
  if (!this._activeSession) return;
  const payload =
    Object.keys(event).length > 0
      ? `${action.context}\n\nEvent data:\n${JSON.stringify(event, null, 2)}`
      : action.context;
  await this._activeSession.send(action.invokeAgent, payload);
},
onNotify: async (participantId, message) => {
  if (!this._activeSession) return;
  await this._activeSession.send(participantId, message);
},
```

Because `onAction` captures `this` (which holds `_activeSession`), session changes via `setActiveSession()` are reflected on every subsequent trigger fire — no daemon restart required.

`Workspace.shutdown()` calls `setActiveSession(null)` before stopping the daemon, preventing any in-flight trigger from routing to a dead session.

### 2. CLI — `REPL.start()`

After resolving the startup session, register it as the active workspace session:

```typescript
// After: this.session = await Session.resolveStartupSession(...)
this.workspace.setActiveSession(this.session);
```

The CLI never switches sessions at runtime, so this single call is sufficient.

### 3. Server — `LegionServer.setSession()`

`setSession()` is the single chokepoint for all session changes (startup, `POST /sessions`, `POST /sessions/:id/activate`). Add one line:

```typescript
setSession(session: Session): void {
  this._session = session;
  this.workspace.setActiveSession(session);  // ← new
}
```

No other server changes needed.

### 4. Invariant

> **Always call `workspace.setActiveSession()` when changing the active session.** Consumers (CLI, server) maintain their own session reference for convenience, but must keep `workspace.activeSession` in sync via `setActiveSession()`.

This invariant should be enforced by code review until the dual reference is collapsed in a future pass.

### 5. Payload format

When a trigger fires, the daemon passes `action.context` as the base message. If the trigger's `event` payload is non-empty (i.e. it contains fields), it is appended in a clearly delimited block:

```
<action.context>

Event data:
{ ...event payload as pretty JSON }
```

If the event is an empty object `{}` (e.g. a `cron` or `delay` trigger that carries no data), only `action.context` is sent — no spurious "Event data: {}" noise.

---

## Error Handling

| Scenario | Behavior |
|---|---|
| No active session when trigger fires | `onAction` returns immediately (silent drop). The trigger remains active and will fire again on its schedule. |
| `invokeAgent` participant does not exist | `Session.send()` / `Conversation` throws `ParticipantNotFoundError`. The daemon's `runGenerator()` catches this and treats it as a generator error — triggers retry logic per `onError.retry`, then deactivates if max attempts exceeded. |
| `Session.send()` throws for any other reason | Same: caught by daemon, retry/deactivate logic applies. |
| No active session for `onNotify` (error notification) | `onNotify` returns immediately. Error is effectively silenced at the notification step, but the trigger has already been deactivated. |

---

## Testing

New test in `packages/core/src/triggers/TriggerDaemon.integration.test.ts`:

**"trigger fires and mock participant receives message"**

1. Create a temp dir, `Storage`, `Workspace` with a `MockRuntime` registered for `mock`-type participants.
2. Add a mock participant with a catch-all response.
3. Call `workspace.initialize()`.
4. Create a `Session`, call `workspace.setActiveSession(session)`.
5. Register a `delay` trigger (`delayMs: 50`) targeting the mock participant with a known `context` string.
6. Wait for the trigger to fire (poll or use `EventBus` `trigger:fired` event).
7. Assert: the mock participant's conversation has received the expected message.
8. Assert: the trigger's `active` field is now `false` (delay auto-deactivates after firing once).

Existing unit tests in `TriggerDaemon.test.ts` (which use `vi.fn()` as `onAction`) are unaffected.

---

## Files Changed

| File | Change |
|---|---|
| `packages/core/src/workspace/Workspace.ts` | Add `_activeSession` field, `setActiveSession()` method; wire `onAction` + `onNotify` to route through it; call `setActiveSession(null)` in `shutdown()` |
| `packages/cli/src/repl/REPL.ts` | Call `workspace.setActiveSession(this.session)` after startup session is resolved |
| `packages/server/src/server.ts` | Add `workspace.setActiveSession(session)` call inside `setSession()` |
| `packages/core/src/triggers/TriggerDaemon.integration.test.ts` | New end-to-end test: trigger fires → mock participant receives message |
| `packages/core/src/index.ts` | No changes needed (no new public API surface) |
