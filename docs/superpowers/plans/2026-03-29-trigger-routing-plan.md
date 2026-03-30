# Trigger Routing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Wire `TriggerDaemon.onAction` to route trigger fires into the active `Session`, so registered triggers actually invoke agents.

**Architecture:** Add `_activeSession` + `setActiveSession()` to `Workspace`; replace the `onAction`/`onNotify` stubs in `initialize()` with closures that route through the active session; call `setActiveSession()` from CLI (REPL.start) and server (setSession + start).

**Tech Stack:** TypeScript, Vitest, existing `MockRuntime`, `delayTrigger`, `TriggerRegistry`, `Session`

---

### Task 1: Add `setActiveSession` to `Workspace` and wire `onAction`

**Files:**
- Modify: `packages/core/src/workspace/Workspace.ts`

The `Session` type needs to be imported. The `onAction` closure captures `this` so it always reads the current `_activeSession` at call time — no restart needed when the session changes.

- [ ] **Step 1: Add `Session` + `AuthEngine` + `ApprovalLog` imports and new fields**

In `packages/core/src/workspace/Workspace.ts`, add imports after the existing imports:

```typescript
import type { Session } from '../communication/Session.js';
import { AuthEngine } from '../authorization/AuthEngine.js';
import { ApprovalLog } from '../authorization/ApprovalLog.js';
```

Then add inside the class body, after `private triggerDaemon: TriggerDaemon | null = null;`:

```typescript
private _activeSession: Session | null = null;
private readonly _authEngine: AuthEngine;
```

And initialize `_authEngine` in the constructor, after `this.pendingApprovalRegistry = new PendingApprovalRegistry();`:

```typescript
const approvalLog = new ApprovalLog(this.storage.scope('sessions'));
this._authEngine = new AuthEngine({ approvalLog, eventBus: this.eventBus });
```

No approval handler is registered on this engine — so read tools auto-approve and write tools are denied with a clear error message (safe default for daemon-fired messages with no interactive user present).

- [ ] **Step 2: Add `setActiveSession` public method**

Add after `saveCollective()` and before the static `isInitialized`:

```typescript
/**
 * Register the currently active session so trigger actions can be routed into it.
 * Call this whenever the active session changes (startup, session switch).
 * Pass null to unregister (e.g. before shutdown).
 */
setActiveSession(session: Session | null): void {
  this._activeSession = session;
}
```

- [ ] **Step 3: Replace the `onAction` stub in `initialize()`**

Find the current stub in `initialize()`:

```typescript
        onAction: async (_action, _event) => {
          console.log('Trigger action fired:', { _action, _event });
          // Daemon-triggered agent invocations — to be wired by the consuming
          // application (e.g. CLI) by overriding or extending Workspace.
        },
```

Replace it with:

```typescript
        onAction: async (action, event) => {
          if (!this._activeSession) return;
          const payload =
            Object.keys(event).length > 0
              ? `${action.context}\n\nEvent data:\n${JSON.stringify(event, null, 2)}`
              : action.context;
          await this._activeSession.send(
            action.invokeAgent,
            action.invokeAgent,
            payload,
            undefined,
            {
              participant: this._activeSession.collective.get(action.invokeAgent)!,
              conversation: null as never,
              session: this._activeSession,
              communicationDepth: 0,
              toolRegistry: this.toolRegistry,
              config: this.config,
              eventBus: this.eventBus,
              storage: this.storage,
              workspaceRoot: this.root,
              authEngine: this._authEngine,
              pendingApprovalRegistry: this.pendingApprovalRegistry,
            },
          );
        },
```

> **Note on `Session.send` signature:** `Session.send` takes `(initiatorId, targetId, message, conversationName, context)`. The trigger fires *as the system*, so passing `action.invokeAgent` as both initiator and target creates a self-directed conversation. An alternative is a well-known system id like `'trigger-daemon'` as initiator — but since that participant doesn't exist in the collective, using the agent itself as initiator is safest for now.

- [ ] **Step 4: Wire `onNotify` to route error notifications through the active session**

In the same `TriggerDaemon` constructor call in `initialize()`, the `onNotify` option is currently absent (omitted defaults to undefined). Add it after `onAction`:

```typescript
        onNotify: async (participantId, message) => {
          if (!this._activeSession) return;
          await this._activeSession.send(
            participantId,
            participantId,
            message,
            undefined,
            {
              participant: this._activeSession.collective.get(participantId)!,
              conversation: null as never,
              session: this._activeSession,
              communicationDepth: 0,
              toolRegistry: this.toolRegistry,
              config: this.config,
              eventBus: this.eventBus,
              storage: this.storage,
              workspaceRoot: this.root,
              authEngine: this._authEngine,
              pendingApprovalRegistry: this.pendingApprovalRegistry,
            },
          );
        },
```

- [ ] **Step 5: Call `setActiveSession(null)` in `shutdown()`**

Find `shutdown()`:

```typescript
  async shutdown(): Promise<void> {
    await this.triggerDaemon?.stop();
  }
```

Replace with:

```typescript
  async shutdown(): Promise<void> {
    this.setActiveSession(null);
    await this.triggerDaemon?.stop();
  }
```

- [ ] **Step 6: Verify TypeScript compiles**

```bash
cd /home/chris/source/javascript/legion
npm run build -w @legion-collective/core 2>&1 | tail -20
```

Expected: no type errors.

- [ ] **Step 7: Commit**

```bash
git add packages/core/src/workspace/Workspace.ts
git commit -m "feat(core): add setActiveSession to Workspace, wire trigger onAction/onNotify"
```

---

### Task 2: Wire `setActiveSession` in the CLI

**Files:**
- Modify: `packages/cli/src/repl/REPL.ts`

- [ ] **Step 1: Call `setActiveSession` after session is resolved in `start()`**

In `REPL.start()`, find the end of the session resolution block (around line 135-148). The block ends just before the `console.log(chalk.bold.blue(...))` welcome banner. Add the call at the end of both branches:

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
    this.workspace.setActiveSession(this.session);  // ← add this line
```

- [ ] **Step 2: Verify TypeScript compiles**

```bash
npm run build -w @legion-collective/cli 2>&1 | tail -20
```

Expected: no type errors.

- [ ] **Step 3: Commit**

```bash
git add packages/cli/src/repl/REPL.ts
git commit -m "feat(cli): register active session with workspace on REPL start"
```

---

### Task 3: Wire `setActiveSession` in the server

**Files:**
- Modify: `packages/server/src/server.ts`

There are two places where `_session` is set: `setSession()` (used by session switch routes) and directly in `start()` (startup). Both need to call `setActiveSession`.

- [ ] **Step 1: Update `setSession()` to also register the active session**

Find:

```typescript
  setSession(session: Session): void {
    this._session = session;
  }
```

Replace with:

```typescript
  setSession(session: Session): void {
    this._session = session;
    this.workspace.setActiveSession(session);
  }
```

- [ ] **Step 2: Update `start()` to use `setSession()` instead of assigning `_session` directly**

Find the startup session resolution at the bottom of `start()`:

```typescript
    const startupMode = this.workspace.config.get('sessionStartup') ?? 'resume-if-blank';
    this._session = await Session.resolveStartupSession(
      startupMode,
      this.workspace.storage,
      this.workspace.runtimeRegistry,
      this.workspace.collective,
      this.workspace.eventBus,
    );
```

Replace with:

```typescript
    const startupMode = this.workspace.config.get('sessionStartup') ?? 'resume-if-blank';
    const startupSession = await Session.resolveStartupSession(
      startupMode,
      this.workspace.storage,
      this.workspace.runtimeRegistry,
      this.workspace.collective,
      this.workspace.eventBus,
    );
    this.setSession(startupSession);
```

- [ ] **Step 3: Verify TypeScript compiles**

```bash
npm run build -w @legion-collective/server 2>&1 | tail -20
```

Expected: no type errors.

- [ ] **Step 4: Commit**

```bash
git add packages/server/src/server.ts
git commit -m "feat(server): register active session with workspace on start and session switch"
```

---

### Task 4: Integration test — trigger fires and mock participant receives message

**Files:**
- Modify: `packages/core/src/triggers/TriggerDaemon.integration.test.ts`

This test proves the full path: daemon fires → `onAction` → `session.send()` → `MockRuntime` processes the message.

> **Before writing the test**, read the existing `TriggerDaemon.integration.test.ts` to understand the test setup pattern used there, then extend it.

- [ ] **Step 1: Read the existing integration test**

```bash
cat packages/core/src/triggers/TriggerDaemon.integration.test.ts
```

Note the helper setup pattern so you can match it in the new test.

- [ ] **Step 2: Read how MockRuntime and mock participants work in tests**

```bash
grep -r "MockRuntime\|mock.*participant\|responses:" packages/core/src --include="*.test.ts" -l
cat packages/core/src/runtime/MockRuntime.ts 2>/dev/null || grep -r "MockRuntime" packages/core/src --include="*.ts" -l | head -3
```

- [ ] **Step 3: Add the new test**

Append a new `describe` block to `TriggerDaemon.integration.test.ts`:

```typescript
describe('trigger routing via active session', () => {
  let tmpDir: string;
  let workspace: Workspace;
  let session: Session;

  beforeEach(async () => {
    tmpDir = await mkdtemp(join(tmpdir(), 'legion-trigger-routing-'));
    workspace = new Workspace(tmpDir);
    await workspace.initialize({ skipDefaults: true });

    // Add a mock participant that will receive the trigger message
    await workspace.storage.writeJSON('collective/participants/trigger-target.json', {
      id: 'trigger-target',
      type: 'mock',
      name: 'Trigger Target',
      description: 'Mock agent for trigger routing test',
      status: 'active',
      tools: {},
      approvalAuthority: {},
      responses: [
        { trigger: '', response: 'mock-ack' },
      ],
    });
    await workspace.collective.load();

    // Register mock runtime
    workspace.runtimeRegistry.register('mock', () => new MockRuntime());

    // Create a session and set it as active
    session = Session.create('test-session', workspace.storage, workspace.runtimeRegistry, workspace.collective, workspace.eventBus);
    await session.persist();
    workspace.setActiveSession(session);
  });

  afterEach(async () => {
    await workspace.shutdown();
    await rm(tmpDir, { recursive: true, force: true });
  });

  it('routes a fired trigger into the active session', async () => {
    // Register a delay trigger targeting our mock participant
    const registry = new TriggerRegistry(join(tmpDir, '.legion', 'collective', 'triggers.json'));
    await registry.register({
      registeredBy: 'trigger-target',
      type: 'delay',
      config: { delayMs: 50 },
      action: {
        invokeAgent: 'trigger-target',
        context: 'Hello from trigger',
      },
      active: true,
    });

    // Start the daemon
    const daemon = new TriggerDaemon({
      registry,
      triggerTypes: [delayTrigger],
      onAction: async (action, event) => {
        if (!workspace['_activeSession']) return;
        const activeSession = workspace['_activeSession'] as Session;
        const payload =
          Object.keys(event).length > 0
            ? `${action.context}\n\nEvent data:\n${JSON.stringify(event, null, 2)}`
            : action.context;
        await activeSession.send(
          action.invokeAgent,
          action.invokeAgent,
          payload,
          undefined,
          {
            participant: activeSession.collective.get(action.invokeAgent)!,
            conversation: null as never,
            session: activeSession,
            communicationDepth: 0,
            toolRegistry: workspace.toolRegistry,
            config: workspace.config,
            eventBus: workspace.eventBus,
            storage: workspace.storage,
            workspaceRoot: workspace.root,
            authEngine: workspace['_authEngine'] as AuthEngine,
            pendingApprovalRegistry: workspace.pendingApprovalRegistry,
          },
        );
      },
      daemonTickMs: 100,
      eventBus: workspace.eventBus,
    });

    await daemon.start();

    // Wait for trigger:deactivated event (delay trigger fires once then deactivates)
    await new Promise<void>((resolve) => {
      workspace.eventBus.on('trigger:deactivated', () => resolve());
    });

    await daemon.stop();

    // Assert: the mock participant's conversation has the message
    const conversations = session.listConversationsFor('trigger-target');
    expect(conversations.length).toBeGreaterThan(0);
    const messages = conversations[0].data.messages;
    expect(messages.some(m => m.content.includes('Hello from trigger'))).toBe(true);
  });
});
```

> **Note:** The `onAction` in this test directly replicates the workspace logic to keep the test self-contained. Once Task 1 is done, a simpler alternative test could initialize `Workspace` with daemon enabled in config and just call `setActiveSession` — but that requires the daemon config to be set up. This approach is more explicit.

- [ ] **Step 4: Run the new test**

```bash
npx vitest run packages/core/src/triggers/TriggerDaemon.integration.test.ts 2>&1 | tail -40
```

Expected: the new test passes. If it fails with a type error on `Session.send` signature mismatch, check the actual signature and fix the arguments.

- [ ] **Step 5: Run the full test suite to check for regressions**

```bash
npm test 2>&1 | tail -30
```

Expected: all tests pass.

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/triggers/TriggerDaemon.integration.test.ts
git commit -m "test(core): add trigger routing integration test — trigger fires into active session"
```

---

## Self-Review Notes

- **Spec coverage:** All 4 spec goals covered: workspace active session tracking (Task 1), CLI wiring (Task 2), server wiring (Task 3), integration test (Task 4).
- **`Session.send` signature:** The actual signature requires a full `RuntimeContext` including a real `AuthEngine`. Tasks 1 adds `_authEngine` to Workspace (created in the constructor with auto-approve-reads / deny-writes behavior when no handler is set). Task 4 accesses it via index notation in the test.
- **`_activeSession` / `_authEngine` access in test (Task 4):** The test accesses `workspace['_activeSession']` and `workspace['_authEngine']` via index notation to bypass `private`. This is acceptable in integration tests but somewhat brittle. Once Task 1 is complete, a cleaner alternative test would wire Workspace with trigger daemon enabled via config and just call `workspace.setActiveSession(session)` — letting the real `onAction` closure handle routing. This is noted as a follow-up improvement.
- **No new public API surface** in `packages/core/src/index.ts` — `setActiveSession` is on `Workspace` which is already exported.
