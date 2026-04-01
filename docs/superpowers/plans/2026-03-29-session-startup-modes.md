# Session Startup Modes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a `sessionStartup` config option that prevents blank sessions from accumulating by reusing the last session when it has no conversations, with modes `new`, `resume-if-blank` (default), and `resume-last`.

**Architecture:** A new `Session.resolveStartupSession()` static factory in core encapsulates all startup logic. Both CLI (`REPL.start()`) and server (`LegionServer.start()`) replace their `Session.create()` calls with this factory. Config schema gets the new `sessionStartup` field defaults to `resume-if-blank`.

**Tech Stack:** TypeScript, Vitest (globals), Zod, Node.js fs/promises

**Spec:** `docs/superpowers/specs/2026-03-29-session-startup-modes-design.md`

---

## File Map

| File | Change |
|---|---|
| `packages/core/src/config/ConfigSchema.ts` | Add `sessionStartup` field to `WorkspaceConfigSchema` |
| `packages/core/src/communication/Session.ts` | Add `resolveStartupSession()` static method |
| `packages/core/src/communication/Session.test.ts` | New file — tests for `resolveStartupSession` |
| `packages/cli/src/repl/REPL.ts` | Replace `Session.create()` in `start()` with `resolveStartupSession` |
| `packages/server/src/server.ts` | Replace `Session.create()` + `persist()` with `resolveStartupSession` |

---

## Task 1: Add `sessionStartup` to config schema

**Files:**
- Modify: `packages/core/src/config/ConfigSchema.ts`

- [ ] **Step 1: Add the field to `WorkspaceConfigSchema`**

In `packages/core/src/config/ConfigSchema.ts`, find the `WorkspaceConfigSchema` object and add after the `triggerDaemon` field:

```typescript
  /** Session startup strategy. Controls whether to reuse the last session or always start fresh. */
  sessionStartup: z.enum(['new', 'resume-if-blank', 'resume-last']).default('resume-if-blank'),
```

The full end of the schema should look like:

```typescript
  /** Trigger daemon configuration. */
  triggerDaemon: z.object({
    enabled: z.boolean().default(false),
    registryPath: z.string().default('.legion/triggers/registry.json'),
    daemonTickMs: z.number().default(5000),
  }).default({}),

  /** Session startup strategy. Controls whether to reuse the last session or always start fresh. */
  sessionStartup: z.enum(['new', 'resume-if-blank', 'resume-last']).default('resume-if-blank'),
});
```

- [ ] **Step 2: Build to verify no type errors**

```bash
cd /home/chris/source/javascript/legion
npm run build -w @legion-collective/core 2>&1 | tail -20
```

Expected: build succeeds with no errors.

- [ ] **Step 3: Commit**

```bash
git add packages/core/src/config/ConfigSchema.ts
git commit -m "feat(config): add sessionStartup config field"
```

---

## Task 2: Add `Session.resolveStartupSession()` static method

**Files:**
- Modify: `packages/core/src/communication/Session.ts`

- [ ] **Step 1: Add the static method**

At the end of the `Session` class, after the `listAll` method (before the closing `}`), add:

```typescript
  /**
   * Resolve the startup session based on the configured mode.
   *
   * - 'new': always create and persist a fresh session.
   * - 'resume-if-blank': resume the most recent active session if it has no
   *   conversations; otherwise create a new one.
   * - 'resume-last': always resume the most recent active session.
   *
   * Always persists the returned session to disk before returning.
   */
  static async resolveStartupSession(
    mode: 'new' | 'resume-if-blank' | 'resume-last',
    storage: Storage,
    runtimeRegistry: RuntimeRegistry,
    collective: Collective,
    eventBus: EventBus,
  ): Promise<Session> {
    if (mode === 'new') {
      const session = Session.create(undefined, storage, runtimeRegistry, collective, eventBus);
      await session.persist();
      return session;
    }

    const allSessions = await Session.listAll(storage, { status: 'active' });
    const mostRecent = allSessions[0]; // sorted newest-first by listAll

    if (!mostRecent) {
      const session = Session.create(undefined, storage, runtimeRegistry, collective, eventBus);
      await session.persist();
      return session;
    }

    if (mode === 'resume-last') {
      const resumed = await Session.resume(
        mostRecent.id,
        storage,
        runtimeRegistry,
        collective,
        eventBus,
      );
      if (resumed) return resumed;
      // Resume failed (corrupted data) — fall back to new session
      const session = Session.create(undefined, storage, runtimeRegistry, collective, eventBus);
      await session.persist();
      return session;
    }

    // mode === 'resume-if-blank'
    const conversationFiles = await storage.list(`sessions/${mostRecent.id}/conversations`);
    const hasConversations = conversationFiles.some((f) => f.endsWith('.json'));

    if (!hasConversations) {
      const resumed = await Session.resume(
        mostRecent.id,
        storage,
        runtimeRegistry,
        collective,
        eventBus,
      );
      if (resumed) return resumed;
    }

    // Has conversations, or resume failed — create new
    const session = Session.create(undefined, storage, runtimeRegistry, collective, eventBus);
    await session.persist();
    return session;
  }
```

- [ ] **Step 2: Build to verify no type errors**

```bash
cd /home/chris/source/javascript/legion
npm run build -w @legion-collective/core 2>&1 | tail -20
```

Expected: build succeeds with no errors.

- [ ] **Step 3: Commit**

```bash
git add packages/core/src/communication/Session.ts
git commit -m "feat(session): add resolveStartupSession static factory"
```

---

## Task 3: Write tests for `resolveStartupSession`

**Files:**
- Create: `packages/core/src/communication/Session.test.ts`

- [ ] **Step 1: Create the test file**

Create `packages/core/src/communication/Session.test.ts`:

```typescript
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Storage } from '../workspace/Storage.js';
import { Session } from './Session.js';
import { RuntimeRegistry } from '../runtime/RuntimeRegistry.js';
import { EventBus } from '../events/EventBus.js';

// Minimal stub for Collective — resolveStartupSession only passes it through
const makeCollective = () =>
  ({
    get: () => undefined,
    has: () => false,
    list: () => [],
    size: 0,
  }) as unknown as import('../collective/Collective.js').Collective;

describe('Session.resolveStartupSession', () => {
  let tmpDir: string;
  let storage: Storage;
  let registry: RuntimeRegistry;
  let eventBus: EventBus;

  beforeEach(async () => {
    tmpDir = await mkdtemp(join(tmpdir(), 'legion-session-test-'));
    storage = new Storage(tmpDir);
    registry = new RuntimeRegistry();
    eventBus = new EventBus();
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  const resolve = (mode: 'new' | 'resume-if-blank' | 'resume-last') =>
    Session.resolveStartupSession(mode, storage, registry, makeCollective(), eventBus);

  describe("mode: 'new'", () => {
    it('always creates a fresh session even when a prior session exists', async () => {
      const first = await resolve('new');
      const second = await resolve('new');
      expect(second.data.id).not.toBe(first.data.id);
    });

    it('persists the session to disk', async () => {
      const session = await resolve('new');
      const sessions = await Session.listAll(storage);
      expect(sessions.some((s) => s.id === session.data.id)).toBe(true);
    });
  });

  describe("mode: 'resume-if-blank'", () => {
    it('creates a new session when no prior sessions exist', async () => {
      const session = await resolve('resume-if-blank');
      expect(session).toBeDefined();
      expect(session.data.id).toMatch(/^session-/);
    });

    it('resumes the most recent session when it is blank', async () => {
      const first = await resolve('resume-if-blank');
      const second = await resolve('resume-if-blank');
      expect(second.data.id).toBe(first.data.id);
    });

    it('creates a new session when the most recent session has conversations', async () => {
      const first = await resolve('resume-if-blank');

      // Write a fake conversation file to simulate a non-blank session
      await storage.writeJSON(
        `sessions/${first.data.id}/conversations/user__agent.json`,
        {
          sessionId: first.data.id,
          initiatorId: 'user',
          targetId: 'agent',
          messages: [{ role: 'user', content: 'hello', createdAt: new Date().toISOString() }],
          createdAt: new Date().toISOString(),
        },
      );

      const second = await resolve('resume-if-blank');
      expect(second.data.id).not.toBe(first.data.id);
    });

    it('creates a new session when the most recent session has conversations (multiple sessions)', async () => {
      // Create an older session with conversations
      const old = await resolve('new');
      await storage.writeJSON(
        `sessions/${old.data.id}/conversations/user__agent.json`,
        {
          sessionId: old.data.id,
          initiatorId: 'user',
          targetId: 'agent',
          messages: [{ role: 'user', content: 'hello', createdAt: new Date().toISOString() }],
          createdAt: new Date().toISOString(),
        },
      );

      const newSession = await resolve('resume-if-blank');
      expect(newSession.data.id).not.toBe(old.data.id);
    });
  });

  describe("mode: 'resume-last'", () => {
    it('creates a new session when no prior sessions exist', async () => {
      const session = await resolve('resume-last');
      expect(session).toBeDefined();
      expect(session.data.id).toMatch(/^session-/);
    });

    it('resumes the most recent session even when it has conversations', async () => {
      const first = await resolve('new');

      // Write a fake conversation file
      await storage.writeJSON(
        `sessions/${first.data.id}/conversations/user__agent.json`,
        {
          sessionId: first.data.id,
          initiatorId: 'user',
          targetId: 'agent',
          messages: [{ role: 'user', content: 'hello', createdAt: new Date().toISOString() }],
          createdAt: new Date().toISOString(),
        },
      );

      const second = await resolve('resume-last');
      expect(second.data.id).toBe(first.data.id);
    });

    it('resumes the most recent session when blank', async () => {
      const first = await resolve('new');
      const second = await resolve('resume-last');
      expect(second.data.id).toBe(first.data.id);
    });
  });
});
```

- [ ] **Step 2: Run the tests and verify they all pass**

```bash
cd /home/chris/source/javascript/legion
npx vitest run packages/core/src/communication/Session.test.ts 2>&1 | tail -30
```

Expected: all tests pass (green). If any fail, debug before continuing.

- [ ] **Step 3: Commit**

```bash
git add packages/core/src/communication/Session.test.ts
git commit -m "test(session): add tests for resolveStartupSession"
```

---

## Task 4: Update CLI `REPL.start()` to use `resolveStartupSession`

**Files:**
- Modify: `packages/cli/src/repl/REPL.ts`

- [ ] **Step 1: Replace the session creation block in `start()`**

Find this block (around line 110–120) in `packages/cli/src/repl/REPL.ts`:

```typescript
    // Create or resume session
    const sessionName =
      this.sessionName ?? `session-${new Date().toISOString().replace(/[:.]/g, '-')}`;

    this.session = Session.create(
      sessionName,
      this.workspace.storage,
      this.workspace.runtimeRegistry,
      this.workspace.collective,
      this.workspace.eventBus,
    );
```

Replace it with:

```typescript
    // Create or resume session
    if (this.sessionName) {
      // --session flag: always create a named session
      this.session = Session.create(
        this.sessionName,
        this.workspace.storage,
        this.workspace.runtimeRegistry,
        this.workspace.collective,
        this.workspace.eventBus,
      );
      await this.session.persist();
    } else {
      const mode = this.workspace.config.get('sessionStartup') ?? 'resume-if-blank';
      this.session = await Session.resolveStartupSession(
        mode,
        this.workspace.storage,
        this.workspace.runtimeRegistry,
        this.workspace.collective,
        this.workspace.eventBus,
      );
    }
```

- [ ] **Step 2: Update the startup banner to show the session id (so users know which session they're in)**

Find the startup banner block immediately after the session creation:

```typescript
    console.log(chalk.bold.blue('🏛  Legion Interactive Session'));
    console.log(chalk.dim(`   Session:  ${sessionName}`));
    console.log(chalk.dim(`   Target:   ${this.currentTarget}`));
    console.log(chalk.dim('   Type /help for commands, /quit to exit'));
    console.log();
```

Replace it with:

```typescript
    console.log(chalk.bold.blue('🏛  Legion Interactive Session'));
    console.log(chalk.dim(`   Session:  ${this.session.data.name}`));
    console.log(chalk.dim(`   Target:   ${this.currentTarget}`));
    console.log(chalk.dim('   Type /help for commands, /quit to exit'));
    console.log();
```

- [ ] **Step 3: Build both packages to verify no type errors**

```bash
cd /home/chris/source/javascript/legion
npm run build 2>&1 | tail -20
```

Expected: build succeeds with no errors.

- [ ] **Step 4: Commit**

```bash
git add packages/cli/src/repl/REPL.ts
git commit -m "feat(cli): use resolveStartupSession in REPL startup"
```

---

## Task 5: Update server `LegionServer.start()` to use `resolveStartupSession`

**Files:**
- Modify: `packages/server/src/server.ts`

- [ ] **Step 1: Replace the session creation block**

Find this block (around line 195) in `packages/server/src/server.ts`:

```typescript
    // Create default session
    this._session = Session.create(
      undefined,
      this.workspace.storage,
      this.workspace.runtimeRegistry,
      this.workspace.collective,
      this.workspace.eventBus,
    );
    await this._session.persist();
```

Replace it with:

```typescript
    // Resolve startup session based on config
    const startupMode = this.workspace.config.get('sessionStartup') ?? 'resume-if-blank';
    this._session = await Session.resolveStartupSession(
      startupMode,
      this.workspace.storage,
      this.workspace.runtimeRegistry,
      this.workspace.collective,
      this.workspace.eventBus,
    );
```

- [ ] **Step 2: Build all packages to verify no type errors**

```bash
cd /home/chris/source/javascript/legion
npm run build 2>&1 | tail -20
```

Expected: build succeeds with no errors.

- [ ] **Step 3: Run the full test suite to verify nothing is broken**

```bash
cd /home/chris/source/javascript/legion
npm test 2>&1 | tail -30
```

Expected: all tests pass.

- [ ] **Step 4: Commit**

```bash
git add packages/server/src/server.ts
git commit -m "feat(server): use resolveStartupSession on startup"
```

---

## Task 6: Verify end-to-end behavior

- [ ] **Step 1: Check that blank sessions are no longer created on CLI startup**

```bash
cd /home/chris/source/javascript/legion
npm run build
# count current sessions
ls .legion/sessions/ | wc -l
```

Run `legion start`, immediately type `/quit`. Then:

```bash
ls .legion/sessions/ | wc -l
```

Expected: same count as before — no new blank session created.

- [ ] **Step 2: Verify resumption works**

Start a session, send one message (`hello`), quit. Start again — the banner should show the same session name as before (not a new one).

- [ ] **Step 3: Verify `sessionStartup: "new"` creates fresh sessions**

Add to `.legion/config.json`:

```json
{
  "sessionStartup": "new"
}
```

Run `legion start` and `/quit` twice. Verify two new sessions appear in `.legion/sessions/`.

Remove the override from `.legion/config.json` after verification.

- [ ] **Step 4: Final commit if any fixups were needed, otherwise done**

```bash
git log --oneline -6
```

Expected: 5 commits from this feature on top of the base branch.
