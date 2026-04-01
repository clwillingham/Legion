# Legion: Trigger Daemon & Workspace Tool Loader — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add two domain-agnostic capabilities to Legion: a workspace tool loader (lets workspaces register custom tools) and a Trigger Daemon (async generator-based scheduler that fires agent invocations).

**Architecture:** The workspace tool loader scans a configurable `tools/` directory at startup, imports each JS module, validates it against the `Tool` interface, and registers it with `ToolRegistry`. The Trigger Daemon manages a pool of async generators — one per active trigger instance — reading from `.legion/triggers/registry.json`. Four new built-in tools (`register_trigger`, `cancel_trigger`, `list_triggers`, `update_trigger`) let agents manage triggers at runtime.

**Tech Stack:** TypeScript, Vitest, Node.js ≥20, `node-cron` (cron scheduling), `picomatch` (already in repo for glob matching)

**Working repo:** `https://github.com/clwillingham/legion` — create a branch `feature/trigger-daemon-workspace-tools`

---

## File Map

**New files (core package):**
- `packages/core/src/config/ConfigSchema.ts` ← modify: add `toolsDir`, `triggersDir`, `triggerDaemon`
- `packages/core/src/workspace/Workspace.ts` ← modify: call tool loader + start daemon at init
- `packages/core/src/tools/WorkspaceToolLoader.ts` ← new: scans dir, imports, registers tools
- `packages/core/src/triggers/TriggerType.ts` ← new: interface all trigger types implement
- `packages/core/src/triggers/TriggerEntry.ts` ← new: registry entry schema (Zod)
- `packages/core/src/triggers/TriggerRegistry.ts` ← new: read/write registry.json
- `packages/core/src/triggers/TriggerDaemon.ts` ← new: generator pool, lifecycle, retry
- `packages/core/src/triggers/built-in/cron.ts` ← new: cron trigger type
- `packages/core/src/triggers/built-in/delay.ts` ← new: delay trigger type
- `packages/core/src/triggers/built-in/inbox-message.ts` ← new: file-append watcher trigger type
- `packages/core/src/tools/register-trigger.ts` ← new: `register_trigger` tool
- `packages/core/src/tools/cancel-trigger.ts` ← new: `cancel_trigger` tool
- `packages/core/src/tools/list-triggers.ts` ← new: `list_triggers` tool
- `packages/core/src/tools/update-trigger.ts` ← new: `update_trigger` tool

**Test files:**
- `packages/core/src/config/ConfigSchema.test.ts`
- `packages/core/src/tools/WorkspaceToolLoader.test.ts`
- `packages/core/src/tools/trigger-tools.test.ts`
- `packages/core/src/triggers/TriggerEntry.test.ts`
- `packages/core/src/triggers/TriggerRegistry.test.ts`
- `packages/core/src/triggers/TriggerDaemon.test.ts`
- `packages/core/src/triggers/built-in/cron.test.ts`
- `packages/core/src/triggers/built-in/delay.test.ts`
- `packages/core/src/triggers/built-in/inbox-message.test.ts`
- `packages/core/src/triggers/TriggerDaemon.integration.test.ts`

---

## Task 1: Install dependency + extend ConfigSchema

**Files:**
- Modify: `packages/core/package.json`
- Modify: `packages/core/src/config/ConfigSchema.ts`

- [ ] **Step 1: Install node-cron**
```bash
npm install node-cron --workspace=packages/core
npm install -D @types/node-cron --workspace=packages/core
```

- [ ] **Step 2: Write the failing test**

```typescript
// packages/core/src/config/ConfigSchema.test.ts
import { describe, it, expect } from 'vitest'
import { WorkspaceConfigSchema } from './ConfigSchema'

describe('WorkspaceConfigSchema extensions', () => {
  it('accepts toolsDir', () => {
    const result = WorkspaceConfigSchema.safeParse({ toolsDir: './tools' })
    expect(result.success).toBe(true)
  })

  it('accepts triggersDir', () => {
    const result = WorkspaceConfigSchema.safeParse({ triggersDir: './triggers' })
    expect(result.success).toBe(true)
  })

  it('accepts triggerDaemon config', () => {
    const result = WorkspaceConfigSchema.safeParse({
      triggerDaemon: { enabled: true, registryPath: '.legion/triggers/registry.json', daemonTickMs: 5000 }
    })
    expect(result.success).toBe(true)
  })

  it('uses defaults when fields omitted', () => {
    const result = WorkspaceConfigSchema.safeParse({})
    expect(result.success).toBe(true)
    expect(result.data?.toolsDir).toBe('./tools')
    expect(result.data?.triggersDir).toBe('./triggers')
    expect(result.data?.triggerDaemon?.enabled).toBe(false)
  })
})
```

- [ ] **Step 3: Run test to verify it fails**
```bash
npx vitest run src/config/ConfigSchema.test.ts
```
Expected: FAIL

- [ ] **Step 4: Add fields to ConfigSchema**

Open `packages/core/src/config/ConfigSchema.ts` and add to the existing `WorkspaceConfigSchema` Zod object:

```typescript
toolsDir: z.string().default('./tools'),
triggersDir: z.string().default('./triggers'),
triggerDaemon: z.object({
  enabled: z.boolean().default(false),
  registryPath: z.string().default('.legion/triggers/registry.json'),
  daemonTickMs: z.number().default(5000),
}).default({}),
```

- [ ] **Step 5: Run test to verify it passes**
```bash
npx vitest run src/config/ConfigSchema.test.ts
```

- [ ] **Step 6: Commit**
```bash
git add packages/core/package.json packages/core/src/config/ConfigSchema.test.ts packages/core/src/config/ConfigSchema.ts
git commit -m "feat(config): add toolsDir, triggersDir, triggerDaemon to WorkspaceConfigSchema"
```

---

## Task 2: TriggerEntry schema

**Files:**
- Create: `packages/core/src/triggers/TriggerEntry.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// packages/core/src/triggers/TriggerEntry.test.ts
import { describe, it, expect } from 'vitest'
import { TriggerEntrySchema } from './TriggerEntry'

describe('TriggerEntrySchema', () => {
  it('parses a valid entry', () => {
    const result = TriggerEntrySchema.safeParse({
      id: 'abc-123',
      registeredBy: 'execution',
      type: 'cron',
      config: { cron: '0 9 * * MON' },
      action: { invokeAgent: 'execution', context: 'Weekly check' },
      active: true,
    })
    expect(result.success).toBe(true)
  })

  it('parses entry with onError', () => {
    const result = TriggerEntrySchema.safeParse({
      id: 'abc-124',
      registeredBy: 'strategy',
      type: 'price_threshold',
      config: { symbol: 'AAPL', below: 150 },
      action: { invokeAgent: 'execution', context: 'AAPL dropped' },
      onError: { notifyParticipant: 'user', message: 'Trigger failed', retry: { maxAttempts: 3, backoffMs: 5000 } },
      active: true,
    })
    expect(result.success).toBe(true)
  })

  it('rejects entry missing required fields', () => {
    const result = TriggerEntrySchema.safeParse({ id: 'x' })
    expect(result.success).toBe(false)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**
```bash
npx vitest run src/triggers/TriggerEntry.test.ts
```

- [ ] **Step 3: Create TriggerEntry.ts**

```typescript
// packages/core/src/triggers/TriggerEntry.ts
import { z } from 'zod'

export const TriggerActionSchema = z.object({
  invokeAgent: z.string(),
  context: z.string(),
})

export const TriggerOnErrorSchema = z.object({
  notifyParticipant: z.string().optional(),
  message: z.string().optional(),
  retry: z.object({
    maxAttempts: z.number().int().positive(),
    backoffMs: z.number().int().positive(),
  }).optional(),
})

export const TriggerEntrySchema = z.object({
  id: z.string(),
  registeredBy: z.string(),
  type: z.string(),
  config: z.record(z.unknown()),
  action: TriggerActionSchema,
  onError: TriggerOnErrorSchema.optional(),
  active: z.boolean(),
})

export type TriggerEntry = z.infer<typeof TriggerEntrySchema>
export type TriggerAction = z.infer<typeof TriggerActionSchema>
export type TriggerOnError = z.infer<typeof TriggerOnErrorSchema>
```

- [ ] **Step 4: Run test to verify it passes**
```bash
npx vitest run src/triggers/TriggerEntry.test.ts
```

- [ ] **Step 5: Commit**
```bash
git add packages/core/src/triggers/
git commit -m "feat(triggers): add TriggerEntry Zod schema"
```

---

## Task 3: TriggerType interface + built-in: delay

**Files:**
- Create: `packages/core/src/triggers/TriggerType.ts`
- Create: `packages/core/src/triggers/built-in/delay.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// packages/core/src/triggers/built-in/delay.test.ts
import { describe, it, expect, vi } from 'vitest'
import { delayTrigger } from './delay'

describe('delayTrigger', () => {
  it('yields once after the configured delay then completes', async () => {
    vi.useFakeTimers()
    const gen = delayTrigger.create({ ms: 1000 })

    const promisedValue = gen.next()
    await vi.advanceTimersByTimeAsync(1000) // async variant drains microtask queue
    const { value, done } = await promisedValue

    expect(value).toBeDefined()
    expect(done).toBe(false)

    const { done: done2 } = await gen.next()
    expect(done2).toBe(true)

    vi.useRealTimers()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**
```bash
npx vitest run src/triggers/built-in/delay.test.ts
```

- [ ] **Step 3: Create TriggerType interface and delay trigger**

```typescript
// packages/core/src/triggers/TriggerType.ts
export interface TriggerType<TConfig = Record<string, unknown>> {
  name: string
  description: string
  configSchema: Record<string, unknown> // JSON Schema
  create(config: TConfig): AsyncGenerator<Record<string, unknown>>
}
```

```typescript
// packages/core/src/triggers/built-in/delay.ts
import type { TriggerType } from '../TriggerType'

export const delayTrigger: TriggerType<{ ms: number }> = {
  name: 'delay',
  description: 'Fires once after a specified delay in milliseconds, then completes',
  configSchema: {
    type: 'object',
    properties: { ms: { type: 'number', description: 'Delay in milliseconds' } },
    required: ['ms'],
  },
  async *create(config) {
    await new Promise(resolve => setTimeout(resolve, config.ms))
    yield { firedAt: new Date().toISOString() }
  },
}
```

- [ ] **Step 4: Run test to verify it passes**
```bash
npx vitest run src/triggers/built-in/delay.test.ts
```

- [ ] **Step 5: Commit**
```bash
git add packages/core/src/triggers/TriggerType.ts packages/core/src/triggers/built-in/delay.ts packages/core/src/triggers/built-in/delay.test.ts
git commit -m "feat(triggers): add TriggerType interface and built-in delay trigger"
```

---

## Task 4: Built-in trigger: cron

**Files:**
- Create: `packages/core/src/triggers/built-in/cron.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// packages/core/src/triggers/built-in/cron.test.ts
import { describe, it, expect, vi } from 'vitest'
import { cronTrigger } from './cron'

// Mock node-cron so tests don't require real wall-clock time
vi.mock('node-cron', () => ({
  default: {
    validate: (expr: string) => expr !== 'not-a-cron',
    schedule: (_expr: string, cb: () => void) => {
      // Immediately invoke the callback to simulate a cron fire
      setTimeout(cb, 0)
      return { stop: vi.fn() }
    },
  }
}))

describe('cronTrigger', () => {
  it('yields when cron fires and continues', async () => {
    const gen = cronTrigger.create({ cron: '0 9 * * MON' })
    const result = await gen.next()
    expect(result.value).toMatchObject({ firedAt: expect.any(String) })
    expect(result.done).toBe(false)
    await gen.return(undefined)
  })

  it('rejects invalid cron expressions', async () => {
    const gen = cronTrigger.create({ cron: 'not-a-cron' })
    await expect(gen.next()).rejects.toThrow()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**
```bash
npx vitest run src/triggers/built-in/cron.test.ts
```

- [ ] **Step 3: Create cron trigger**

```typescript
// packages/core/src/triggers/built-in/cron.ts
import cron from 'node-cron'
import type { TriggerType } from '../TriggerType'

export const cronTrigger: TriggerType<{ cron: string }> = {
  name: 'cron',
  description: 'Fires on a cron expression schedule (standard 5-field or 6-field with seconds)',
  configSchema: {
    type: 'object',
    properties: { cron: { type: 'string', description: 'Cron expression e.g. "0 9 * * MON"' } },
    required: ['cron'],
  },
  async *create(config) {
    if (!cron.validate(config.cron)) {
      throw new Error(`Invalid cron expression: ${config.cron}`)
    }
    while (true) {
      let task: ReturnType<typeof cron.schedule> | undefined
      try {
        yield await new Promise<Record<string, unknown>>((resolve) => {
          task = cron.schedule(config.cron, () => {
            task?.stop()
            resolve({ firedAt: new Date().toISOString() })
          })
        })
      } finally {
        task?.stop() // ensure cleanup if generator is cancelled mid-wait
      }
    }
  },
}
```

- [ ] **Step 4: Run test to verify it passes**
```bash
npx vitest run src/triggers/built-in/cron.test.ts
```

- [ ] **Step 5: Commit**
```bash
git add packages/core/src/triggers/built-in/cron.ts packages/core/src/triggers/built-in/cron.test.ts
git commit -m "feat(triggers): add built-in cron trigger type"
```

---

## Task 5: Built-in trigger: inbox_message

**Files:**
- Create: `packages/core/src/triggers/built-in/inbox-message.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// packages/core/src/triggers/built-in/inbox-message.test.ts
import { describe, it, expect } from 'vitest'
import { inboxMessageTrigger } from './inbox-message'
import { writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

describe('inboxMessageTrigger', () => {
  it('yields when a new line is appended to the watched file', async () => {
    const dir = join(tmpdir(), `legion-test-${Date.now()}`)
    mkdirSync(dir, { recursive: true })
    const filePath = join(dir, 'inbox.jsonl')
    writeFileSync(filePath, '') // create empty file

    const gen = inboxMessageTrigger.create({ filePath })

    // Append a line after a short delay
    setTimeout(() => writeFileSync(filePath, JSON.stringify({ msg: 'hello' }) + '\n'), 50)

    const result = await Promise.race([
      gen.next(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 2000))
    ])

    expect(result.value).toMatchObject({ newEntry: expect.any(Object) })
    expect(result.done).toBe(false)

    await gen.return(undefined)
    rmSync(dir, { recursive: true })
  })
})
```

- [ ] **Step 2: Run test to verify it fails**
```bash
npx vitest run src/triggers/built-in/inbox-message.test.ts
```

- [ ] **Step 3: Create inbox-message trigger**

```typescript
// packages/core/src/triggers/built-in/inbox-message.ts
import { watch, readFileSync } from 'node:fs'
import type { TriggerType } from '../TriggerType'

export const inboxMessageTrigger: TriggerType<{ filePath: string }> = {
  name: 'inbox_message',
  description: 'Fires when a new JSONL entry is appended to the watched file',
  configSchema: {
    type: 'object',
    properties: { filePath: { type: 'string', description: 'Path to the JSONL file to watch' } },
    required: ['filePath'],
  },
  async *create(config) {
    let lastSize = 0
    try {
      lastSize = readFileSync(config.filePath).length
    } catch { /* file may not exist yet */ }

    while (true) {
      yield await new Promise<Record<string, unknown>>((resolve, reject) => {
        const watcher = watch(config.filePath, { persistent: false }, () => {
          try {
            const content = readFileSync(config.filePath, 'utf-8')
            if (content.length > lastSize) {
              const newContent = content.slice(lastSize)
              lastSize = content.length
              const lines = newContent.trim().split('\n').filter(Boolean)
              const lastLine = lines[lines.length - 1]
              watcher.close()
              resolve({ newEntry: JSON.parse(lastLine), filePath: config.filePath })
            }
          } catch (err) {
            watcher.close()
            reject(err)
          }
        })
      })
    }
  },
}
```

- [ ] **Step 4: Run test to verify it passes**
```bash
npx vitest run src/triggers/built-in/inbox-message.test.ts
```

- [ ] **Step 5: Commit**
```bash
git add packages/core/src/triggers/built-in/inbox-message.ts packages/core/src/triggers/built-in/inbox-message.test.ts
git commit -m "feat(triggers): add built-in inbox_message trigger type"
```

---

## Task 6: TriggerRegistry

**Files:**
- Create: `packages/core/src/triggers/TriggerRegistry.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// packages/core/src/triggers/TriggerRegistry.test.ts
import { describe, it, expect, beforeEach } from 'vitest'
import { TriggerRegistry } from './TriggerRegistry'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

describe('TriggerRegistry', () => {
  let dir: string
  let registryPath: string

  beforeEach(() => {
    dir = join(tmpdir(), `legion-trigger-test-${Date.now()}`)
    mkdirSync(dir, { recursive: true })
    registryPath = join(dir, 'registry.json')
  })

  afterEach(() => rmSync(dir, { recursive: true }))

  it('loads empty registry when file does not exist', async () => {
    const registry = new TriggerRegistry(registryPath)
    const entries = await registry.load()
    expect(entries).toEqual([])
  })

  it('persists and loads entries', async () => {
    const registry = new TriggerRegistry(registryPath)
    const entry = {
      id: 'test-1', registeredBy: 'strategy', type: 'cron',
      config: { cron: '* * * * *' }, action: { invokeAgent: 'strategy', context: 'review' }, active: true
    }
    await registry.add(entry)
    const loaded = await registry.load()
    expect(loaded).toHaveLength(1)
    expect(loaded[0].id).toBe('test-1')
  })

  it('updates active field', async () => {
    const registry = new TriggerRegistry(registryPath)
    const entry = {
      id: 'test-2', registeredBy: 'execution', type: 'delay',
      config: { ms: 1000 }, action: { invokeAgent: 'execution', context: 'check' }, active: true
    }
    await registry.add(entry)
    await registry.setActive('test-2', false)
    const loaded = await registry.load()
    expect(loaded[0].active).toBe(false)
  })

  it('removes entries', async () => {
    const registry = new TriggerRegistry(registryPath)
    await registry.add({ id: 'test-3', registeredBy: 'execution', type: 'delay', config: { ms: 1000 }, action: { invokeAgent: 'execution', context: 'x' }, active: true })
    await registry.remove('test-3')
    const loaded = await registry.load()
    expect(loaded).toHaveLength(0)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**
```bash
npx vitest run src/triggers/TriggerRegistry.test.ts
```

- [ ] **Step 3: Create TriggerRegistry.ts**

```typescript
// packages/core/src/triggers/TriggerRegistry.ts
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { existsSync } from 'node:fs'
import { TriggerEntrySchema, type TriggerEntry } from './TriggerEntry'
import { z } from 'zod'

export class TriggerRegistry {
  constructor(private readonly registryPath: string) {}

  async load(): Promise<TriggerEntry[]> {
    if (!existsSync(this.registryPath)) return []
    const raw = await readFile(this.registryPath, 'utf-8')
    const parsed = z.array(TriggerEntrySchema).safeParse(JSON.parse(raw))
    if (!parsed.success) throw new Error(`Invalid trigger registry: ${parsed.error.message}`)
    return parsed.data
  }

  async add(entry: TriggerEntry): Promise<void> {
    const entries = await this.load()
    entries.push(entry)
    await this.persist(entries)
  }

  async remove(id: string): Promise<void> {
    const entries = await this.load()
    await this.persist(entries.filter(e => e.id !== id))
  }

  async update(id: string, changes: Partial<TriggerEntry>): Promise<void> {
    const entries = await this.load()
    const idx = entries.findIndex(e => e.id === id)
    if (idx === -1) throw new Error(`Trigger ${id} not found`)
    entries[idx] = { ...entries[idx], ...changes }
    await this.persist(entries)
  }

  async setActive(id: string, active: boolean): Promise<void> {
    await this.update(id, { active })
  }

  private async persist(entries: TriggerEntry[]): Promise<void> {
    await mkdir(dirname(this.registryPath), { recursive: true })
    await writeFile(this.registryPath, JSON.stringify(entries, null, 2), 'utf-8')
  }
}
```

- [ ] **Step 4: Run test to verify it passes**
```bash
npx vitest run src/triggers/TriggerRegistry.test.ts
```

- [ ] **Step 5: Commit**
```bash
git add packages/core/src/triggers/TriggerRegistry.ts packages/core/src/triggers/TriggerRegistry.test.ts
git commit -m "feat(triggers): add TriggerRegistry for persistent registry.json management"
```

---

## Task 7: TriggerDaemon

**Files:**
- Create: `packages/core/src/triggers/TriggerDaemon.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// packages/core/src/triggers/TriggerDaemon.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { TriggerDaemon } from './TriggerDaemon'
import { TriggerRegistry } from './TriggerRegistry'
import type { TriggerType } from './TriggerType'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

describe('TriggerDaemon', () => {
  let dir: string
  let registryPath: string
  let registry: TriggerRegistry

  beforeEach(() => {
    dir = join(tmpdir(), `daemon-test-${Date.now()}`)
    mkdirSync(dir, { recursive: true })
    registryPath = join(dir, 'registry.json')
    registry = new TriggerRegistry(registryPath)
  })

  afterEach(() => rmSync(dir, { recursive: true }))

  it('fires action when generator yields', async () => {
    const actionHandler = vi.fn()
    let resolveYield!: () => void
    const yieldPromise = new Promise<void>(r => resolveYield = r)

    const testTrigger: TriggerType = {
      name: 'test', description: 'test', configSchema: {},
      async *create() { await yieldPromise; yield { fired: true } }
    }

    const daemon = new TriggerDaemon({
      registry,
      triggerTypes: [testTrigger],
      onAction: actionHandler,
      daemonTickMs: 100,
    })

    await registry.add({ id: 'x', registeredBy: 'test', type: 'test', config: {}, action: { invokeAgent: 'execution', context: 'test' }, active: true })
    await daemon.start()

    resolveYield()
    await new Promise(r => setTimeout(r, 100))

    expect(actionHandler).toHaveBeenCalledWith(
      expect.objectContaining({ invokeAgent: 'execution' }),
      expect.objectContaining({ fired: true })
    )
    await daemon.stop()
  })

  it('sets active: false when generator completes', async () => {
    const testTrigger: TriggerType = {
      name: 'completes', description: '', configSchema: {},
      async *create() { yield { done: true } /* generator completes */ }
    }
    const daemon = new TriggerDaemon({ registry, triggerTypes: [testTrigger], onAction: vi.fn(), daemonTickMs: 100 })
    await registry.add({ id: 'y', registeredBy: 'test', type: 'completes', config: {}, action: { invokeAgent: 'execution', context: '' }, active: true })
    await daemon.start()
    await new Promise(r => setTimeout(r, 200))

    const entries = await registry.load()
    expect(entries[0].active).toBe(false)
    await daemon.stop()
  })

  it('retries on error up to maxAttempts', async () => {
    let attempts = 0
    const testTrigger: TriggerType = {
      name: 'errors', description: '', configSchema: {},
      async *create() { attempts++; throw new Error('boom') }
    }
    const daemon = new TriggerDaemon({ registry, triggerTypes: [testTrigger], onAction: vi.fn(), daemonTickMs: 50 })
    await registry.add({
      id: 'z', registeredBy: 'test', type: 'errors', config: {},
      action: { invokeAgent: 'execution', context: '' },
      onError: { retry: { maxAttempts: 3, backoffMs: 10 } },
      active: true
    })
    await daemon.start()
    await new Promise(r => setTimeout(r, 500))

    await vi.waitFor(() => expect(attempts).toBe(4), { timeout: 2000 }) // 1 initial + 3 retries
    const entries = await registry.load()
    expect(entries[0].active).toBe(false)
    await daemon.stop()
  })
})
```

- [ ] **Step 2: Run test to verify it fails**
```bash
npx vitest run src/triggers/TriggerDaemon.test.ts
```

- [ ] **Step 3: Create TriggerDaemon.ts**

```typescript
// packages/core/src/triggers/TriggerDaemon.ts
import type { TriggerType } from './TriggerType'
import type { TriggerRegistry } from './TriggerRegistry'
import type { TriggerEntry, TriggerAction } from './TriggerEntry'

interface TriggerDaemonOptions {
  registry: TriggerRegistry
  triggerTypes: TriggerType[]
  onAction: (action: TriggerAction, event: Record<string, unknown>) => Promise<void> | void
  onNotify?: (participantId: string, message: string) => Promise<void> | void
  daemonTickMs: number
}

interface ActiveGenerator {
  entryId: string
  generator: AsyncGenerator<Record<string, unknown>>
  attempts: number
}

export class TriggerDaemon {
  private running = false
  private tickTimer: ReturnType<typeof setInterval> | null = null
  private activeGenerators = new Map<string, ActiveGenerator>()
  private typeMap: Map<string, TriggerType>

  constructor(private readonly options: TriggerDaemonOptions) {
    this.typeMap = new Map(options.triggerTypes.map(t => [t.name, t]))
  }

  async start(): Promise<void> {
    this.running = true
    await this.syncRegistry()
    this.tickTimer = setInterval(() => this.syncRegistry(), this.options.daemonTickMs)
  }

  async stop(): Promise<void> {
    this.running = false
    if (this.tickTimer) clearInterval(this.tickTimer)
    for (const { generator } of this.activeGenerators.values()) {
      await generator.return(undefined).catch(() => {})
    }
    this.activeGenerators.clear()
  }

  private async syncRegistry(): Promise<void> {
    const entries = await this.options.registry.load()
    for (const entry of entries) {
      if (entry.active && !this.activeGenerators.has(entry.id)) {
        this.startGenerator(entry, 0)
      }
    }
  }

  private startGenerator(entry: TriggerEntry, attempts: number): void {
    const triggerType = this.typeMap.get(entry.type)
    if (!triggerType) return

    const generator = triggerType.create(entry.config as never)
    this.activeGenerators.set(entry.id, { entryId: entry.id, generator, attempts })
    this.runGenerator(entry, generator, attempts)
  }

  private async runGenerator(
    entry: TriggerEntry,
    generator: AsyncGenerator<Record<string, unknown>>,
    attempts: number
  ): Promise<void> {
    try {
      for await (const event of generator) {
        if (!this.running) break
        await this.options.onAction(entry.action, event)
      }
      // Generator completed naturally
      this.activeGenerators.delete(entry.id)
      await this.options.registry.setActive(entry.id, false)
    } catch (err) {
      this.activeGenerators.delete(entry.id)
      const retry = entry.onError?.retry
      if (retry && attempts < retry.maxAttempts) {
        await new Promise(r => setTimeout(r, retry.backoffMs))
        if (this.running) this.startGenerator(entry, attempts + 1)
      } else {
        await this.options.registry.setActive(entry.id, false)
        if (entry.onError?.notifyParticipant) {
          const msg = `${entry.onError.message ?? 'Trigger failed'}: ${(err as Error).message}`
          await this.options.onNotify?.(entry.onError.notifyParticipant, msg)
        }
      }
    }
  }
}
```

- [ ] **Step 4: Run test to verify it passes**
```bash
npx vitest run src/triggers/TriggerDaemon.test.ts
```

- [ ] **Step 5: Commit**
```bash
git add packages/core/src/triggers/TriggerDaemon.ts packages/core/src/triggers/TriggerDaemon.test.ts
git commit -m "feat(triggers): add TriggerDaemon with generator pool, lifecycle, retry"
```

---

## Task 8: Workspace tool loader

**Files:**
- Create: `packages/core/src/tools/WorkspaceToolLoader.ts`

- [ ] **Step 1: Write the failing test**

```typescript
// packages/core/src/tools/WorkspaceToolLoader.test.ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { WorkspaceToolLoader } from './WorkspaceToolLoader'
import { ToolRegistry } from './ToolRegistry'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

describe('WorkspaceToolLoader', () => {
  let dir: string

  beforeEach(() => {
    dir = join(tmpdir(), `tool-loader-test-${Date.now()}`)
    mkdirSync(dir, { recursive: true })
  })

  afterEach(() => rmSync(dir, { recursive: true }))

  it('loads nothing from empty directory', async () => {
    const registry = new ToolRegistry()
    const loader = new WorkspaceToolLoader(dir, registry)
    await loader.load()
    expect(registry.listAll()).toHaveLength(0)
  })

  it('registers a valid tool from a .js file', async () => {
    const toolFile = join(dir, 'my_tool.js')
    writeFileSync(toolFile, `
      export default {
        name: 'my_tool',
        description: 'A test tool',
        parameters: { type: 'object', properties: {} },
        execute: async (args, ctx) => ({ status: 'success', data: 'ok' })
      }
    `)
    const registry = new ToolRegistry()
    const loader = new WorkspaceToolLoader(dir, registry)
    await loader.load()
    expect(registry.has('my_tool')).toBe(true)
  })

  it('skips files that do not export a valid tool', async () => {
    const badFile = join(dir, 'bad.js')
    writeFileSync(badFile, `export default { notATool: true }`)
    const registry = new ToolRegistry()
    const loader = new WorkspaceToolLoader(dir, registry)
    // Should not throw; just skips
    await expect(loader.load()).resolves.not.toThrow()
    expect(registry.listAll()).toHaveLength(0)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**
```bash
npx vitest run src/tools/WorkspaceToolLoader.test.ts
```

- [ ] **Step 3: Create WorkspaceToolLoader.ts**

```typescript
// packages/core/src/tools/WorkspaceToolLoader.ts
import { readdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { ToolRegistry } from './ToolRegistry'

function isValidTool(obj: unknown): boolean {
  if (!obj || typeof obj !== 'object') return false
  const t = obj as Record<string, unknown>
  return (
    typeof t.name === 'string' &&
    typeof t.description === 'string' &&
    typeof t.parameters === 'object' &&
    typeof t.execute === 'function'
  )
}

export class WorkspaceToolLoader {
  constructor(
    private readonly toolsDir: string,
    private readonly registry: ToolRegistry
  ) {}

  async load(): Promise<void> {
    if (!existsSync(this.toolsDir)) return

    const files = await readdir(this.toolsDir)
    const toolFiles = files.filter(f => f.endsWith('.js') || f.endsWith('.mjs'))

    for (const file of toolFiles) {
      const fullPath = pathToFileURL(resolve(join(this.toolsDir, file))).href
      try {
        const module = await import(fullPath)
        const tool = module.default
        if (isValidTool(tool)) {
          this.registry.register(tool)
        } else {
          console.warn(`[WorkspaceToolLoader] Skipping ${file}: does not export a valid Tool`)
        }
      } catch (err) {
        console.warn(`[WorkspaceToolLoader] Failed to load ${file}:`, err)
      }
    }
  }
}
```

- [ ] **Step 4: Run test to verify it passes**
```bash
npx vitest run src/tools/WorkspaceToolLoader.test.ts
```

- [ ] **Step 5: Commit**
```bash
git add packages/core/src/tools/WorkspaceToolLoader.ts packages/core/src/tools/WorkspaceToolLoader.test.ts
git commit -m "feat(tools): add WorkspaceToolLoader for scanning and registering workspace tools"
```

---

## Task 9: Trigger tools (register, cancel, list, update)

**Files:**
- Create: `packages/core/src/tools/register-trigger.ts`
- Create: `packages/core/src/tools/cancel-trigger.ts`
- Create: `packages/core/src/tools/list-triggers.ts`
- Create: `packages/core/src/tools/update-trigger.ts`

These tools need a `TriggerDaemon` instance in their execution context. The simplest approach: pass the daemon via `ToolContext` by extending it, or inject via closure at registration time. Use the closure approach to avoid touching `ToolContext`.

- [ ] **Step 1: Write the failing test**

```typescript
// packages/core/src/tools/trigger-tools.test.ts
import { describe, it, expect, vi } from 'vitest'
import { createTriggerTools } from './trigger-tools'
import { TriggerRegistry } from '../triggers/TriggerRegistry'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

describe('trigger tools', () => {
  let dir: string, registryPath: string, registry: TriggerRegistry

  beforeEach(() => {
    dir = join(tmpdir(), `trigger-tools-test-${Date.now()}`)
    mkdirSync(dir, { recursive: true })
    registryPath = join(dir, 'registry.json')
    registry = new TriggerRegistry(registryPath)
  })

  afterEach(() => rmSync(dir, { recursive: true }))

  it('register_trigger creates an active entry', async () => {
    const { registerTrigger } = createTriggerTools(registry, ['cron'])
    const result = await registerTrigger.execute(
      { type: 'cron', config: { cron: '0 9 * * MON' }, action: { invokeAgent: 'strategy', context: 'review' }, registeredBy: 'strategy' },
      {} as any
    )
    expect(result.status).toBe('success')
    const entries = await registry.load()
    expect(entries).toHaveLength(1)
    expect(entries[0].active).toBe(true)
  })

  it('cancel_trigger removes the entry', async () => {
    const { registerTrigger, cancelTrigger } = createTriggerTools(registry, ['cron'])
    await registerTrigger.execute({ type: 'cron', config: { cron: '0 9 * * MON' }, action: { invokeAgent: 'strategy', context: '' }, registeredBy: 'strategy' }, {} as any)
    const entries = await registry.load()
    const result = await cancelTrigger.execute({ id: entries[0].id }, {} as any)
    expect(result.status).toBe('success')
    expect(await registry.load()).toHaveLength(0)
  })

  it('list_triggers returns all entries', async () => {
    const { registerTrigger, listTriggers } = createTriggerTools(registry, ['cron'])
    await registerTrigger.execute({ type: 'cron', config: { cron: '0 9 * * MON' }, action: { invokeAgent: 'strategy', context: '' }, registeredBy: 'strategy' }, {} as any)
    const result = await listTriggers.execute({}, {} as any)
    expect(result.status).toBe('success')
    expect((result.data as any[]).length).toBe(1)
  })

  it('register_trigger rejects unknown trigger type', async () => {
    const { registerTrigger } = createTriggerTools(registry, ['cron'])
    const result = await registerTrigger.execute({ type: 'unknown_type', config: {}, action: { invokeAgent: 'x', context: '' }, registeredBy: 'x' }, {} as any)
    expect(result.status).toBe('error')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**
```bash
npx vitest run src/tools/trigger-tools.test.ts
```

- [ ] **Step 3: Create trigger-tools.ts**

```typescript
// packages/core/src/tools/trigger-tools.ts
import { randomUUID } from 'node:crypto'
import type { TriggerRegistry } from '../triggers/TriggerRegistry'
import type { Tool } from './Tool'

export function createTriggerTools(registry: TriggerRegistry, knownTypes: string[]): {
  registerTrigger: Tool
  cancelTrigger: Tool
  listTriggers: Tool
  updateTrigger: Tool
} {
  const registerTrigger: Tool = {
    name: 'register_trigger',
    description: 'Register a new trigger that will invoke an agent when its condition fires',
    parameters: {
      type: 'object',
      properties: {
        type: { type: 'string', description: 'Trigger type name (e.g. cron, delay, inbox_message, price_threshold)' },
        config: { type: 'object', description: 'Config object for the trigger type' },
        action: { type: 'object', properties: { invokeAgent: { type: 'string' }, context: { type: 'string' } }, required: ['invokeAgent', 'context'] },
        registeredBy: { type: 'string', description: 'Participant ID registering this trigger' },
        onError: { type: 'object', description: 'Optional error handling config' },
      },
      required: ['type', 'config', 'action', 'registeredBy'],
    },
    execute: async (args: any) => {
      if (!knownTypes.includes(args.type)) {
        return { status: 'error', error: `Unknown trigger type: ${args.type}. Available: ${knownTypes.join(', ')}` }
      }
      const entry = { id: randomUUID(), registeredBy: args.registeredBy, type: args.type, config: args.config, action: args.action, onError: args.onError, active: true }
      await registry.add(entry)
      return { status: 'success', data: { id: entry.id } }
    },
  }

  const cancelTrigger: Tool = {
    name: 'cancel_trigger',
    description: 'Cancel and remove an active trigger by ID',
    parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    execute: async (args: any) => {
      await registry.remove(args.id)
      return { status: 'success' }
    },
  }

  const listTriggers: Tool = {
    name: 'list_triggers',
    description: 'List trigger instances, optionally filtered',
    parameters: { type: 'object', properties: { active: { type: 'boolean' }, registeredBy: { type: 'string' } } },
    execute: async (args: any) => {
      let entries = await registry.load()
      if (args.active !== undefined) entries = entries.filter(e => e.active === args.active)
      if (args.registeredBy) entries = entries.filter(e => e.registeredBy === args.registeredBy)
      return { status: 'success', data: entries }
    },
  }

  const updateTrigger: Tool = {
    name: 'update_trigger',
    description: 'Update trigger config or onError policy; restarts generator from scratch',
    parameters: { type: 'object', properties: { id: { type: 'string' }, config: { type: 'object' }, onError: { type: 'object' } }, required: ['id'] },
    execute: async (args: any) => {
      const changes: Record<string, unknown> = {}
      if (args.config) changes.config = args.config
      if (args.onError) changes.onError = args.onError
      await registry.update(args.id, changes)
      return { status: 'success' }
    },
  }

  return { registerTrigger, cancelTrigger, listTriggers, updateTrigger }
}
```

- [ ] **Step 4: Run test to verify it passes**
```bash
npx vitest run src/tools/trigger-tools.test.ts
```

- [ ] **Step 5: Commit**
```bash
git add packages/core/src/tools/trigger-tools.ts packages/core/src/tools/trigger-tools.test.ts
git commit -m "feat(tools): add register_trigger, cancel_trigger, list_triggers, update_trigger tools"
```

---

## Task 10: Wire everything into Workspace.ts

**Files:**
- Modify: `packages/core/src/workspace/Workspace.ts`

This is the integration step. The Workspace must:
1. Call `WorkspaceToolLoader.load()` after `registerBuiltinTools()`
2. Create and start the `TriggerDaemon` when `triggerDaemon.enabled` is true
3. Register trigger tools as built-ins (after daemon is ready)
4. Stop the daemon on workspace shutdown

- [ ] **Step 1: Write an integration test**

```typescript
// packages/core/src/triggers/TriggerDaemon.integration.test.ts
import { describe, it, expect } from 'vitest'
import { Workspace } from '../workspace/Workspace'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

describe('TriggerDaemon integration', () => {
  it('registers workspace tools and starts daemon from config', async () => {
    const wsDir = join(tmpdir(), `ws-integration-${Date.now()}`)
    mkdirSync(join(wsDir, '.legion'), { recursive: true })
    mkdirSync(join(wsDir, 'tools'), { recursive: true })

    // Write a custom workspace tool
    writeFileSync(join(wsDir, 'tools', 'hello.js'), `
      export default {
        name: 'hello_tool',
        description: 'Says hello',
        parameters: { type: 'object', properties: {} },
        execute: async () => ({ status: 'success', data: 'hello' })
      }
    `)

    // Write config with triggerDaemon enabled
    writeFileSync(join(wsDir, '.legion', 'config.json'), JSON.stringify({
      toolsDir: './tools',
      triggerDaemon: { enabled: true, registryPath: '.legion/triggers/registry.json', daemonTickMs: 500 }
    }))

    const workspace = new Workspace(wsDir)
    await workspace.initialize()

    expect(workspace.toolRegistry.has('hello_tool')).toBe(true)
    expect(workspace.toolRegistry.has('register_trigger')).toBe(true)

    await workspace.shutdown()
    rmSync(wsDir, { recursive: true })
  })
})
```

- [ ] **Step 2: Run test to verify it fails**
```bash
npx vitest run src/triggers/TriggerDaemon.integration.test.ts
```

- [ ] **Step 3: Modify Workspace.ts**

In `packages/core/src/workspace/Workspace.ts`, after `registerBuiltinTools()`:

```typescript
// After registerBuiltinTools():

// Load workspace tools — config access uses this.config.get() per existing Workspace patterns
const toolsDir = resolve(this.root, this.config.get('toolsDir') ?? './tools')
const toolLoader = new WorkspaceToolLoader(toolsDir, this.toolRegistry)
await toolLoader.load()

// Start trigger daemon if enabled
const daemonConfig = this.config.get('triggerDaemon')
if (daemonConfig?.enabled) {
  const registryPath = resolve(this.root, daemonConfig.registryPath)
  const triggerTypesDir = resolve(this.root, this.config.get('triggersDir') ?? './triggers')

  // Load custom trigger types from workspace (same pattern as WorkspaceToolLoader)
  const customTriggerTypes = await loadWorkspaceTriggerTypes(triggerTypesDir)
  const allTypes = [cronTrigger, delayTrigger, inboxMessageTrigger, ...customTriggerTypes]

  this.triggerRegistry = new TriggerRegistry(registryPath)
  this.triggerDaemon = new TriggerDaemon({
    registry: this.triggerRegistry,
    triggerTypes: allTypes,
    onAction: async (action, event) => {
      await this.invokeAgentFromDaemon(action.invokeAgent, action.context, event)
    },
    onNotify: async (participantId, message) => {
      await this.communicateFromSystem(participantId, message)
    },
    daemonTickMs: daemonConfig.daemonTickMs,
  })

  // Register trigger tools with known type names
  const knownTypes = allTypes.map(t => t.name)
  const { registerTrigger, cancelTrigger, listTriggers, updateTrigger } = createTriggerTools(this.triggerRegistry, knownTypes)
  this.toolRegistry.register(registerTrigger)
  this.toolRegistry.register(cancelTrigger)
  this.toolRegistry.register(listTriggers)
  this.toolRegistry.register(updateTrigger)

  await this.triggerDaemon.start()
}
```

Add a `shutdown()` method to `Workspace`:
```typescript
async shutdown(): Promise<void> {
  await this.triggerDaemon?.stop()
}
```

- [ ] **Step 4: Run integration test to verify it passes**
```bash
npx vitest run src/triggers/TriggerDaemon.integration.test.ts
```

- [ ] **Step 5: Run full test suite to check for regressions**
```bash
npm run test:unit
```
Expected: all existing tests still pass

- [ ] **Step 6: Commit**
```bash
git add packages/core/src/workspace/Workspace.ts packages/core/src/triggers/TriggerDaemon.integration.test.ts
git commit -m "feat(workspace): wire tool loader and trigger daemon into workspace initialization"
```

---

## Task 11: Export public API and publish

- [ ] **Step 1: Update `packages/core/src/index.ts`** to export new types:
```typescript
export { TriggerDaemon } from './triggers/TriggerDaemon'
export { TriggerRegistry } from './triggers/TriggerRegistry'
export type { TriggerType } from './triggers/TriggerType'
export type { TriggerEntry } from './triggers/TriggerEntry'
export { WorkspaceToolLoader } from './tools/WorkspaceToolLoader'
export { createTriggerTools } from './tools/trigger-tools'
```

- [ ] **Step 2: Run full test suite**
```bash
npm test
```
Expected: all tests pass

- [ ] **Step 3: Build packages**
```bash
npm run build
```
Expected: no TypeScript errors

- [ ] **Step 4: Add `loadWorkspaceTriggerTypes` helper** (used in Task 10 Workspace wiring — add to `packages/core/src/triggers/TriggerDaemon.ts` or a new `packages/core/src/triggers/workspace-trigger-loader.ts`):

```typescript
// Load custom trigger types from a directory — mirrors WorkspaceToolLoader pattern
async function loadWorkspaceTriggerTypes(dir: string): Promise<TriggerType[]> {
  if (!existsSync(dir)) return []
  const files = (await readdir(dir)).filter(f => f.endsWith('.js') || f.endsWith('.mjs'))
  const types: TriggerType[] = []
  for (const file of files) {
    try {
      const mod = await import(pathToFileURL(resolve(join(dir, file))).href)
      const t = mod.default
      if (t?.name && typeof t.create === 'function') types.push(t)
      else console.warn(`[TriggerLoader] Skipping ${file}: missing name or create()`)
    } catch (err) {
      console.warn(`[TriggerLoader] Failed to load ${file}:`, err)
    }
  }
  return types
}
```

- [ ] **Step 5: Link for local development** (so FART can consume it before publishing)
```bash
# From repo root — link both packages globally, then link core into CLI
npm link --workspace=packages/core
npm link --workspace=packages/cli
cd packages/cli && npm link @legion-collective/core
```

- [ ] **Step 5: Final commit**
```bash
git add packages/core/src/index.ts
git commit -m "feat(core): export TriggerDaemon, TriggerRegistry, TriggerType, WorkspaceToolLoader from public API"
```
