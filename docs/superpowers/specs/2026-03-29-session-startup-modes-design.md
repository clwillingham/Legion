# Session Startup Modes — Design Spec

**Date:** 2026-03-29  
**Status:** Approved

## Problem

Every time Legion starts (CLI or server), it creates a new session unconditionally. This results in blank sessions accumulating on disk — sessions with a `session.json` but no conversations. The desired behavior is to reuse the last session if it's blank, and to make the startup strategy configurable.

## Goals

1. Never create a new session if the most recent session has no conversations (default behavior).
2. Support an opt-in mode to always resume the last session regardless of conversation history.
3. Keep the escape hatch of always creating a new session available via config.
4. Apply consistently to both the CLI and the server.

## Non-Goals

- Changing how `--session <name>` works in the CLI (always creates a named session).
- Cleaning up existing blank sessions on disk.
- Any UI changes beyond the startup banner reflecting the resumed session.

---

## Design

### 1. Config — `sessionStartup`

Add `sessionStartup` to `WorkspaceConfigSchema` in `packages/core/src/config/ConfigSchema.ts`:

```typescript
sessionStartup: z.enum(['new', 'resume-if-blank', 'resume-last']).default('resume-if-blank'),
```

| Value | Behavior |
|---|---|
| `new` | Always create a fresh session (previous behavior, escape hatch) |
| `resume-if-blank` | Resume the most recent active session if it has no conversations; otherwise create new **(default)** |
| `resume-last` | Always resume the most recent active session regardless of conversation history |

The default `resume-if-blank` takes effect immediately with no config change required by the user.

---

### 2. `Session.resolveStartupSession()` — new static factory

A new static method on the `Session` class in `packages/core/src/communication/Session.ts`:

```typescript
static async resolveStartupSession(
  mode: 'new' | 'resume-if-blank' | 'resume-last',
  storage: Storage,
  runtimeRegistry: RuntimeRegistry,
  collective: Collective,
  eventBus: EventBus,
): Promise<Session>
```

**Algorithm:**

```
if mode === 'new':
  create + persist + return new session

find most recent active session via Session.listAll(storage, { status: 'active' })

if no prior session:
  create + persist + return new session

if mode === 'resume-last':
  attempt Session.resume(mostRecent.id, ...)
  if resume fails: create + persist + return new session
  return resumed session

if mode === 'resume-if-blank':
  check storage.list(`sessions/<id>/conversations/`)
  filter for .json files
  if no conversation files: attempt resume → return resumed session (or new if resume fails)
  else: create + persist + return new session
```

**"Blank" definition:** A session is blank if its `conversations/` directory either does not exist or contains no `.json` files.

**Persistence guarantee:** `resolveStartupSession` always ensures the returned session is persisted to disk before returning (either it was already persisted on resume, or `persist()` is called after creation). This makes every startup session discoverable by future `Session.listAll()` calls, fixing the current CLI gap where sessions existed only in memory.

---

### 3. Entry point changes

#### CLI — `REPL.start()` in `packages/cli/src/repl/REPL.ts`

Replace the current `Session.create()` block:

```typescript
// Before
const sessionName = this.sessionName ?? `session-${...}`;
this.session = Session.create(sessionName, ...);

// After
if (this.sessionName) {
  // --session flag: always create a named session (existing behavior)
  this.session = Session.create(this.sessionName, ...);
  await this.session.persist();
} else {
  const mode = this.workspace.config.get('sessionStartup') ?? 'resume-if-blank';
  this.session = await Session.resolveStartupSession(mode, ...);
}
```

The startup banner already prints the session name, so users will see which session they've been placed in.

#### Server — `LegionServer.start()` in `packages/server/src/server.ts`

Replace the current `Session.create()` + explicit `persist()` block:

```typescript
// Before
this._session = Session.create(undefined, ...);
await this._session.persist();

// After
const mode = this.workspace.config.get('sessionStartup') ?? 'resume-if-blank';
this._session = await Session.resolveStartupSession(mode, ...);
```

The explicit `persist()` call is removed — `resolveStartupSession` handles persistence internally.

**No changes needed to:** `Session.create()`, `Session.resume()`, `Session.listAll()`, routes, or any other commands.

---

### 4. Testing

New tests in `packages/core/src/communication/Session.test.ts`, using a temp dir + `Storage` (no LLM calls):

| Test | Expected outcome |
|---|---|
| `resolveStartupSession('new', ...)` always | Creates a fresh session |
| `resolveStartupSession('resume-if-blank', ...)` — no prior sessions | Creates a new session |
| `resolveStartupSession('resume-if-blank', ...)` — one blank session exists | Resumes it |
| `resolveStartupSession('resume-if-blank', ...)` — last session has conversations | Creates a new session |
| `resolveStartupSession('resume-last', ...)` — session has conversations | Resumes it |
| `resolveStartupSession('resume-last', ...)` — no prior sessions | Creates a new session |
| `resolveStartupSession('resume-if-blank', ...)` — resume fails (corrupted) | Creates a new session |

---

### 5. Error handling

- If `Session.listAll()` succeeds but `Session.resume()` throws (corrupted session data) → fall back to creating a new session.
- Unexpected I/O errors (e.g. disk full) propagate up to the caller unchanged, same as current behavior.

---

## Files Changed

| File | Change |
|---|---|
| `packages/core/src/config/ConfigSchema.ts` | Add `sessionStartup` field to `WorkspaceConfigSchema` |
| `packages/core/src/communication/Session.ts` | Add `resolveStartupSession()` static method |
| `packages/core/src/communication/Session.test.ts` | New tests for `resolveStartupSession` |
| `packages/cli/src/repl/REPL.ts` | Use `resolveStartupSession` (or named-session path) in `start()` |
| `packages/server/src/server.ts` | Use `resolveStartupSession` in `start()` |
| `packages/core/src/index.ts` | Export `SessionStartupMode` type if needed |
