# Skills Support Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Agent Skills support to Legion — discovery, registration, and activation of skills via dedicated tools.

**Architecture:** SkillLoader scans `.agents/skills/` directories (project + user level), parses SKILL.md frontmatter, and registers entries in a SkillRegistry. Two tools (`list_skills`, `activate_skill`) expose skills to agents. SkillRegistry is added to RuntimeContext so tools can access it.

**Tech Stack:** TypeScript, Zod (schema validation), Vitest (testing), node:fs/promises (file I/O)

**Spec:** `docs/superpowers/specs/2026-04-01-skills-support-design.md`

---

### Task 1: SkillEntry type and Zod schema

**Files:**
- Create: `packages/core/src/skills/SkillEntry.ts`
- Test: `packages/core/src/skills/SkillEntry.test.ts`

- [ ] **Step 1: Write the failing test**

Create `packages/core/src/skills/SkillEntry.test.ts`:

```typescript
import { SkillEntrySchema } from './SkillEntry.js';

describe('SkillEntrySchema', () => {
  it('accepts a valid skill entry', () => {
    const entry = {
      name: 'test-skill',
      description: 'A test skill for unit testing',
      location: '/path/to/SKILL.md',
      baseDir: '/path/to',
      scope: 'project' as const,
    };
    const result = SkillEntrySchema.safeParse(entry);
    expect(result.success).toBe(true);
  });

  it('accepts optional metadata and compatibility fields', () => {
    const entry = {
      name: 'test-skill',
      description: 'A test skill',
      location: '/path/to/SKILL.md',
      baseDir: '/path/to',
      scope: 'user' as const,
      metadata: { author: 'test', version: '1.0' },
      compatibility: 'Requires Node.js 18+',
    };
    const result = SkillEntrySchema.safeParse(entry);
    expect(result.success).toBe(true);
  });

  it('rejects when name is missing', () => {
    const entry = {
      description: 'A test skill',
      location: '/path/to/SKILL.md',
      baseDir: '/path/to',
      scope: 'project' as const,
    };
    const result = SkillEntrySchema.safeParse(entry);
    expect(result.success).toBe(false);
  });

  it('rejects when description is missing', () => {
    const entry = {
      name: 'test-skill',
      location: '/path/to/SKILL.md',
      baseDir: '/path/to',
      scope: 'project' as const,
    };
    const result = SkillEntrySchema.safeParse(entry);
    expect(result.success).toBe(false);
  });

  it('rejects invalid scope', () => {
    const entry = {
      name: 'test-skill',
      description: 'A test skill',
      location: '/path/to/SKILL.md',
      baseDir: '/path/to',
      scope: 'invalid',
    };
    const result = SkillEntrySchema.safeParse(entry);
    expect(result.success).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run packages/core/src/skills/SkillEntry.test.ts`
Expected: FAIL — module `./SkillEntry.js` not found

- [ ] **Step 3: Write implementation**

Create `packages/core/src/skills/SkillEntry.ts`:

```typescript
import { z } from 'zod';

export const SkillEntrySchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  location: z.string().min(1),
  baseDir: z.string().min(1),
  scope: z.enum(['project', 'user', 'builtin']),
  metadata: z.record(z.string(), z.string()).optional(),
  compatibility: z.string().optional(),
});

export type SkillEntry = z.infer<typeof SkillEntrySchema>;
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run packages/core/src/skills/SkillEntry.test.ts`
Expected: PASS — all 5 tests pass

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/skills/SkillEntry.ts packages/core/src/skills/SkillEntry.test.ts
git commit -m "feat(skills): add SkillEntry type and Zod schema"
```

---

### Task 2: SkillLoader — SKILL.md parsing and directory scanning

**Files:**
- Create: `packages/core/src/skills/SkillLoader.ts`
- Test: `packages/core/src/skills/SkillLoader.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `packages/core/src/skills/SkillLoader.test.ts`:

```typescript
import { SkillLoader } from './SkillLoader.js';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

describe('SkillLoader', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'legion-skills-'));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true });
  });

  it('returns empty array when directory does not exist', async () => {
    const loader = new SkillLoader();
    const entries = await loader.load([{ path: join(tempDir, 'nonexistent'), scope: 'project' }]);
    expect(entries).toEqual([]);
  });

  it('returns empty array when directory is empty', async () => {
    const loader = new SkillLoader();
    const entries = await loader.load([{ path: tempDir, scope: 'project' }]);
    expect(entries).toEqual([]);
  });

  it('discovers a valid skill with frontmatter', async () => {
    const skillDir = join(tempDir, 'my-skill');
    await mkdir(skillDir, { recursive: true });
    await writeFile(
      join(skillDir, 'SKILL.md'),
      `---
name: my-skill
description: A test skill for doing things
---

# My Skill

Instructions here.
`
    );

    const loader = new SkillLoader();
    const entries = await loader.load([{ path: tempDir, scope: 'project' }]);

    expect(entries).toHaveLength(1);
    expect(entries[0].name).toBe('my-skill');
    expect(entries[0].description).toBe('A test skill for doing things');
    expect(entries[0].baseDir).toBe(skillDir);
    expect(entries[0].location).toBe(join(skillDir, 'SKILL.md'));
    expect(entries[0].scope).toBe('project');
  });

  it('discovers multiple skills', async () => {
    for (const name of ['skill-a', 'skill-b']) {
      const dir = join(tempDir, name);
      await mkdir(dir, { recursive: true });
      await writeFile(
        join(dir, 'SKILL.md'),
        `---\nname: ${name}\ndescription: Skill ${name}\n---\nContent`
      );
    }

    const loader = new SkillLoader();
    const entries = await loader.load([{ path: tempDir, scope: 'user' }]);
    expect(entries).toHaveLength(2);
    const names = entries.map(e => e.name).sort();
    expect(names).toEqual(['skill-a', 'skill-b']);
  });

  it('skips subdirectories without SKILL.md', async () => {
    const notSkill = join(tempDir, 'not-a-skill');
    await mkdir(notSkill, { recursive: true });
    await writeFile(join(notSkill, 'README.md'), 'not a skill');

    const loader = new SkillLoader();
    const entries = await loader.load([{ path: tempDir, scope: 'project' }]);
    expect(entries).toEqual([]);
  });

  it('skips skills with missing description', async () => {
    const skillDir = join(tempDir, 'bad-skill');
    await mkdir(skillDir, { recursive: true });
    await writeFile(
      join(skillDir, 'SKILL.md'),
      `---\nname: bad-skill\n---\nContent`
    );

    const loader = new SkillLoader();
    const entries = await loader.load([{ path: tempDir, scope: 'project' }]);
    expect(entries).toEqual([]);
  });

  it('skips skills with unparseable YAML', async () => {
    const skillDir = join(tempDir, 'broken-skill');
    await mkdir(skillDir, { recursive: true });
    await writeFile(
      join(skillDir, 'SKILL.md'),
      `---\n: broken: yaml: [unclosed\n---\nContent`
    );

    const loader = new SkillLoader();
    const entries = await loader.load([{ path: tempDir, scope: 'project' }]);
    expect(entries).toEqual([]);
  });

  it('loads skill with optional metadata and compatibility', async () => {
    const skillDir = join(tempDir, 'rich-skill');
    await mkdir(skillDir, { recursive: true });
    await writeFile(
      join(skillDir, 'SKILL.md'),
      `---
name: rich-skill
description: A skill with metadata
metadata:
  author: test-author
  version: "1.0"
compatibility: Requires Python 3.14+
---

Instructions.
`
    );

    const loader = new SkillLoader();
    const entries = await loader.load([{ path: tempDir, scope: 'project' }]);

    expect(entries).toHaveLength(1);
    expect(entries[0].metadata).toEqual({ author: 'test-author', version: '1.0' });
    expect(entries[0].compatibility).toBe('Requires Python 3.14+');
  });

  it('loads from multiple locations', async () => {
    const projectDir = join(tempDir, 'project-skills');
    const userDir = join(tempDir, 'user-skills');

    for (const [dir, scope, name] of [
      [projectDir, 'project', 'proj-skill'],
      [userDir, 'user', 'user-skill'],
    ] as const) {
      const skillDir = join(dir, name);
      await mkdir(skillDir, { recursive: true });
      await writeFile(
        join(skillDir, 'SKILL.md'),
        `---\nname: ${name}\ndescription: A ${scope} skill\n---\nContent`
      );
    }

    const loader = new SkillLoader();
    const entries = await loader.load([
      { path: projectDir, scope: 'project' },
      { path: userDir, scope: 'user' },
    ]);

    expect(entries).toHaveLength(2);
    expect(entries.find(e => e.name === 'proj-skill')?.scope).toBe('project');
    expect(entries.find(e => e.name === 'user-skill')?.scope).toBe('user');
  });

  it('skips .git and node_modules directories', async () => {
    const gitDir = join(tempDir, '.git');
    await mkdir(gitDir, { recursive: true });
    await writeFile(
      join(gitDir, 'SKILL.md'),
      `---\nname: git-skill\ndescription: Should be skipped\n---\nContent`
    );

    const loader = new SkillLoader();
    const entries = await loader.load([{ path: tempDir, scope: 'project' }]);
    expect(entries).toEqual([]);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/core/src/skills/SkillLoader.test.ts`
Expected: FAIL — module `./SkillLoader.js` not found

- [ ] **Step 3: Write implementation**

Create `packages/core/src/skills/SkillLoader.ts`:

```typescript
import { readdir, readFile, access } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parse as parseYaml } from 'yaml';
import type { SkillEntry } from './SkillEntry.js';

export interface SkillLocation {
  path: string;
  scope: 'project' | 'user' | 'builtin';
}

const SKIP_DIRS = new Set(['.git', 'node_modules', '.DS_Store']);

export class SkillLoader {
  async load(locations: SkillLocation[]): Promise<SkillEntry[]> {
    const entries: SkillEntry[] = [];

    for (const location of locations) {
      const dirExists = await access(location.path)
        .then(() => true)
        .catch(() => false);
      if (!dirExists) continue;

      const children = await readdir(location.path, { withFileTypes: true });

      for (const child of children) {
        if (!child.isDirectory() || SKIP_DIRS.has(child.name)) continue;

        const skillDir = resolve(join(location.path, child.name));
        const skillFile = join(skillDir, 'SKILL.md');

        const fileExists = await access(skillFile)
          .then(() => true)
          .catch(() => false);
        if (!fileExists) continue;

        try {
          const content = await readFile(skillFile, 'utf-8');
          const entry = this.parseSkillFile(content, skillFile, skillDir, location.scope);
          if (entry) {
            entries.push(entry);
          }
        } catch (err) {
          console.warn(`[SkillLoader] Failed to read ${skillFile}:`, err);
        }
      }
    }

    return entries;
  }

  private parseSkillFile(
    content: string,
    location: string,
    baseDir: string,
    scope: 'project' | 'user' | 'builtin'
  ): SkillEntry | null {
    const frontmatter = this.extractFrontmatter(content);
    if (!frontmatter) {
      console.warn(`[SkillLoader] No valid frontmatter in ${location}`);
      return null;
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = parseYaml(frontmatter);
    } catch {
      console.warn(`[SkillLoader] Unparseable YAML in ${location}`);
      return null;
    }

    if (!parsed || typeof parsed !== 'object') {
      console.warn(`[SkillLoader] YAML is not an object in ${location}`);
      return null;
    }

    const name = parsed.name;
    const description = parsed.description;

    if (typeof name !== 'string' || name.length === 0) {
      console.warn(`[SkillLoader] Missing or invalid name in ${location}`);
      return null;
    }

    if (typeof description !== 'string' || description.length === 0) {
      console.warn(`[SkillLoader] Missing or empty description in ${location}, skipping`);
      return null;
    }

    const entry: SkillEntry = {
      name,
      description,
      location,
      baseDir,
      scope,
    };

    if (parsed.metadata && typeof parsed.metadata === 'object') {
      const meta: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed.metadata as Record<string, unknown>)) {
        meta[k] = String(v);
      }
      entry.metadata = meta;
    }

    if (typeof parsed.compatibility === 'string') {
      entry.compatibility = parsed.compatibility;
    }

    return entry;
  }

  private extractFrontmatter(content: string): string | null {
    const trimmed = content.trimStart();
    if (!trimmed.startsWith('---')) return null;

    const endIndex = trimmed.indexOf('---', 3);
    if (endIndex === -1) return null;

    return trimmed.slice(3, endIndex).trim();
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/core/src/skills/SkillLoader.test.ts`
Expected: PASS — all tests pass

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/skills/SkillLoader.ts packages/core/src/skills/SkillLoader.test.ts
git commit -m "feat(skills): add SkillLoader for SKILL.md discovery and parsing"
```

---

### Task 3: SkillRegistry — in-memory skill registry

**Files:**
- Create: `packages/core/src/skills/SkillRegistry.ts`
- Test: `packages/core/src/skills/SkillRegistry.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `packages/core/src/skills/SkillRegistry.test.ts`:

```typescript
import { SkillRegistry } from './SkillRegistry.js';
import type { SkillEntry } from './SkillEntry.js';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

function makeEntry(overrides: Partial<SkillEntry> = {}): SkillEntry {
  return {
    name: 'test-skill',
    description: 'A test skill',
    location: '/tmp/test-skill/SKILL.md',
    baseDir: '/tmp/test-skill',
    scope: 'project',
    ...overrides,
  };
}

describe('SkillRegistry', () => {
  it('registers and retrieves a skill', () => {
    const registry = new SkillRegistry();
    const entry = makeEntry();
    registry.register(entry);

    expect(registry.get('test-skill')).toBe(entry);
    expect(registry.has('test-skill')).toBe(true);
  });

  it('returns undefined for unknown skill', () => {
    const registry = new SkillRegistry();
    expect(registry.get('nonexistent')).toBeUndefined();
    expect(registry.has('nonexistent')).toBe(false);
  });

  it('lists all registered skills', () => {
    const registry = new SkillRegistry();
    const a = makeEntry({ name: 'skill-a' });
    const b = makeEntry({ name: 'skill-b' });
    registry.register(a);
    registry.register(b);

    const list = registry.list();
    expect(list).toHaveLength(2);
    expect(list.map(e => e.name).sort()).toEqual(['skill-a', 'skill-b']);
  });

  it('project scope shadows user scope on name collision', () => {
    const registry = new SkillRegistry();
    const projectSkill = makeEntry({
      name: 'shared-skill',
      description: 'Project version',
      scope: 'project',
    });
    const userSkill = makeEntry({
      name: 'shared-skill',
      description: 'User version',
      scope: 'user',
    });

    registry.register(projectSkill);
    registry.register(userSkill);

    const result = registry.get('shared-skill');
    expect(result?.description).toBe('Project version');
    expect(result?.scope).toBe('project');
  });

  it('user scope shadows builtin scope on name collision', () => {
    const registry = new SkillRegistry();
    const userSkill = makeEntry({
      name: 'shared-skill',
      description: 'User version',
      scope: 'user',
    });
    const builtinSkill = makeEntry({
      name: 'shared-skill',
      description: 'Builtin version',
      scope: 'builtin',
    });

    registry.register(userSkill);
    registry.register(builtinSkill);

    const result = registry.get('shared-skill');
    expect(result?.description).toBe('User version');
    expect(result?.scope).toBe('user');
  });

  it('higher-precedence skill registered second replaces lower-precedence', () => {
    const registry = new SkillRegistry();
    const userSkill = makeEntry({
      name: 'skill',
      description: 'User version',
      scope: 'user',
    });
    const projectSkill = makeEntry({
      name: 'skill',
      description: 'Project version',
      scope: 'project',
    });

    // User registered first, then project (higher precedence) comes in
    registry.register(userSkill);
    registry.register(projectSkill);

    const result = registry.get('skill');
    expect(result?.description).toBe('Project version');
  });

  describe('loadBody', () => {
    let tempDir: string;

    beforeEach(async () => {
      tempDir = await mkdtemp(join(tmpdir(), 'legion-skill-registry-'));
    });

    afterEach(async () => {
      await rm(tempDir, { recursive: true });
    });

    it('reads body content from SKILL.md, stripping frontmatter', async () => {
      const skillDir = join(tempDir, 'my-skill');
      await mkdir(skillDir, { recursive: true });
      await writeFile(
        join(skillDir, 'SKILL.md'),
        `---
name: my-skill
description: Test skill
---

# My Skill

Do the thing.
`
      );

      const registry = new SkillRegistry();
      registry.register(
        makeEntry({
          name: 'my-skill',
          location: join(skillDir, 'SKILL.md'),
          baseDir: skillDir,
        })
      );

      const body = await registry.loadBody('my-skill');
      expect(body).toContain('# My Skill');
      expect(body).toContain('Do the thing.');
      expect(body).not.toContain('name: my-skill');
    });

    it('throws for unknown skill name', async () => {
      const registry = new SkillRegistry();
      await expect(registry.loadBody('nonexistent')).rejects.toThrow();
    });
  });

  describe('listResources', () => {
    let tempDir: string;

    beforeEach(async () => {
      tempDir = await mkdtemp(join(tmpdir(), 'legion-skill-resources-'));
    });

    afterEach(async () => {
      await rm(tempDir, { recursive: true });
    });

    it('lists files in skill directory excluding SKILL.md', async () => {
      const skillDir = join(tempDir, 'my-skill');
      const scriptsDir = join(skillDir, 'scripts');
      const refsDir = join(skillDir, 'references');
      await mkdir(scriptsDir, { recursive: true });
      await mkdir(refsDir, { recursive: true });
      await writeFile(join(skillDir, 'SKILL.md'), '---\nname: x\ndescription: x\n---\n');
      await writeFile(join(scriptsDir, 'extract.py'), '# script');
      await writeFile(join(refsDir, 'REFERENCE.md'), '# ref');

      const registry = new SkillRegistry();
      registry.register(
        makeEntry({ name: 'my-skill', baseDir: skillDir, location: join(skillDir, 'SKILL.md') })
      );

      const resources = registry.listResources('my-skill');
      expect(resources).toContain('scripts/extract.py');
      expect(resources).toContain('references/REFERENCE.md');
      expect(resources).not.toContain('SKILL.md');
    });

    it('returns empty array for skill with no extra files', async () => {
      const skillDir = join(tempDir, 'bare-skill');
      await mkdir(skillDir, { recursive: true });
      await writeFile(join(skillDir, 'SKILL.md'), '---\nname: x\ndescription: x\n---\n');

      const registry = new SkillRegistry();
      registry.register(
        makeEntry({ name: 'bare-skill', baseDir: skillDir, location: join(skillDir, 'SKILL.md') })
      );

      const resources = registry.listResources('bare-skill');
      expect(resources).toEqual([]);
    });

    it('returns empty array for unknown skill', () => {
      const registry = new SkillRegistry();
      const resources = registry.listResources('nonexistent');
      expect(resources).toEqual([]);
    });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/core/src/skills/SkillRegistry.test.ts`
Expected: FAIL — module `./SkillRegistry.js` not found

- [ ] **Step 3: Write implementation**

Create `packages/core/src/skills/SkillRegistry.ts`:

```typescript
import { readFile } from 'node:fs/promises';
import { readdirSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { SkillEntry } from './SkillEntry.js';

const SCOPE_PRECEDENCE: Record<string, number> = {
  project: 0,
  user: 1,
  builtin: 2,
};

export class SkillRegistry {
  private skills: Map<string, SkillEntry> = new Map();

  register(entry: SkillEntry): void {
    const existing = this.skills.get(entry.name);
    if (existing) {
      const existingPrecedence = SCOPE_PRECEDENCE[existing.scope] ?? 99;
      const newPrecedence = SCOPE_PRECEDENCE[entry.scope] ?? 99;

      if (newPrecedence < existingPrecedence) {
        // New entry has higher precedence (lower number), replace
        console.warn(
          `[SkillRegistry] Skill "${entry.name}" (${entry.scope}) shadows existing (${existing.scope})`
        );
        this.skills.set(entry.name, entry);
      } else {
        // Existing entry has higher or equal precedence, keep it
        console.warn(
          `[SkillRegistry] Skill "${entry.name}" (${entry.scope}) shadowed by existing (${existing.scope})`
        );
      }
      return;
    }
    this.skills.set(entry.name, entry);
  }

  get(name: string): SkillEntry | undefined {
    return this.skills.get(name);
  }

  has(name: string): boolean {
    return this.skills.has(name);
  }

  list(): SkillEntry[] {
    return Array.from(this.skills.values());
  }

  async loadBody(name: string): Promise<string> {
    const entry = this.skills.get(name);
    if (!entry) {
      throw new Error(`Skill not found: ${name}`);
    }

    const content = await readFile(entry.location, 'utf-8');
    return this.stripFrontmatter(content);
  }

  listResources(name: string): string[] {
    const entry = this.skills.get(name);
    if (!entry) return [];

    if (!existsSync(entry.baseDir)) return [];

    const resources: string[] = [];
    this.walkDir(entry.baseDir, entry.baseDir, resources);
    return resources;
  }

  private walkDir(dir: string, baseDir: string, results: string[]): void {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        this.walkDir(fullPath, baseDir, results);
      } else if (entry.isFile()) {
        const rel = relative(baseDir, fullPath);
        if (rel !== 'SKILL.md') {
          results.push(rel);
        }
      }
    }
  }

  private stripFrontmatter(content: string): string {
    const trimmed = content.trimStart();
    if (!trimmed.startsWith('---')) return content;

    const endIndex = trimmed.indexOf('---', 3);
    if (endIndex === -1) return content;

    return trimmed.slice(endIndex + 3).trim();
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/core/src/skills/SkillRegistry.test.ts`
Expected: PASS — all tests pass

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/skills/SkillRegistry.ts packages/core/src/skills/SkillRegistry.test.ts
git commit -m "feat(skills): add SkillRegistry with precedence-based collision handling"
```

---

### Task 4: Skill tools — list_skills and activate_skill

**Files:**
- Create: `packages/core/src/skills/skill-tools.ts`
- Test: `packages/core/src/skills/skill-tools.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `packages/core/src/skills/skill-tools.test.ts`:

```typescript
import { listSkillsTool, activateSkillTool } from './skill-tools.js';
import { SkillRegistry } from './SkillRegistry.js';
import type { SkillEntry } from './SkillEntry.js';
import type { ToolContext } from '../tools/Tool.js';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

function makeEntry(overrides: Partial<SkillEntry> = {}): SkillEntry {
  return {
    name: 'test-skill',
    description: 'A test skill',
    location: '/tmp/test-skill/SKILL.md',
    baseDir: '/tmp/test-skill',
    scope: 'project',
    ...overrides,
  };
}

function makeContext(skillRegistry: SkillRegistry): ToolContext {
  return { skillRegistry } as unknown as ToolContext;
}

describe('listSkillsTool', () => {
  it('returns empty list when no skills are registered', async () => {
    const registry = new SkillRegistry();
    const result = await listSkillsTool.execute({}, makeContext(registry));

    expect(result.status).toBe('success');
    expect(result.data).toEqual({ skills: [], message: 'No skills are currently installed.' });
  });

  it('returns catalog of registered skills', async () => {
    const registry = new SkillRegistry();
    registry.register(makeEntry({ name: 'skill-a', description: 'Skill A', scope: 'project' }));
    registry.register(makeEntry({ name: 'skill-b', description: 'Skill B', scope: 'user' }));

    const result = await listSkillsTool.execute({}, makeContext(registry));

    expect(result.status).toBe('success');
    const data = result.data as Array<{ name: string; description: string; scope: string }>;
    expect(data).toHaveLength(2);
    expect(data.find(s => s.name === 'skill-a')).toEqual({
      name: 'skill-a',
      description: 'Skill A',
      scope: 'project',
    });
  });
});

describe('activateSkillTool', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'legion-skill-tools-'));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true });
  });

  it('returns error for unknown skill', async () => {
    const registry = new SkillRegistry();
    const result = await activateSkillTool.execute(
      { name: 'nonexistent' },
      makeContext(registry)
    );

    expect(result.status).toBe('error');
    expect(result.error).toContain('nonexistent');
  });

  it('returns skill body, directory, and resources', async () => {
    const skillDir = join(tempDir, 'my-skill');
    const scriptsDir = join(skillDir, 'scripts');
    await mkdir(scriptsDir, { recursive: true });
    await writeFile(
      join(skillDir, 'SKILL.md'),
      `---
name: my-skill
description: A test skill
---

# My Skill

Follow these instructions.
`
    );
    await writeFile(join(scriptsDir, 'run.sh'), '#!/bin/bash\necho hello');

    const registry = new SkillRegistry();
    registry.register(
      makeEntry({
        name: 'my-skill',
        description: 'A test skill',
        location: join(skillDir, 'SKILL.md'),
        baseDir: skillDir,
      })
    );

    const result = await activateSkillTool.execute(
      { name: 'my-skill' },
      makeContext(registry)
    );

    expect(result.status).toBe('success');
    const data = result.data as {
      name: string;
      instructions: string;
      skillDirectory: string;
      resources: string[];
      note: string;
    };
    expect(data.name).toBe('my-skill');
    expect(data.instructions).toContain('# My Skill');
    expect(data.instructions).toContain('Follow these instructions.');
    expect(data.instructions).not.toContain('name: my-skill');
    expect(data.skillDirectory).toBe(skillDir);
    expect(data.resources).toContain('scripts/run.sh');
    expect(data.note).toContain('absolute paths');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run packages/core/src/skills/skill-tools.test.ts`
Expected: FAIL — module `./skill-tools.js` not found

- [ ] **Step 3: Write implementation**

Create `packages/core/src/skills/skill-tools.ts`:

```typescript
import type { Tool, ToolResult, ToolContext } from '../tools/Tool.js';

export const listSkillsTool: Tool = {
  name: 'list_skills',
  description:
    'List all available skills. Skills provide specialized instructions for specific tasks. When a task matches a skill description, use activate_skill to load its full instructions.',
  parameters: {
    type: 'object',
    properties: {},
  },
  async execute(_args: unknown, context: ToolContext): Promise<ToolResult> {
    const skills = context.skillRegistry.list();
    if (skills.length === 0) {
      return {
        status: 'success',
        data: { skills: [], message: 'No skills are currently installed.' },
      };
    }
    return {
      status: 'success',
      data: skills.map(s => ({ name: s.name, description: s.description, scope: s.scope })),
    };
  },
};

export const activateSkillTool: Tool = {
  name: 'activate_skill',
  description:
    'Activate a skill by name to load its full instructions into the conversation. Call list_skills first to see available skills.',
  parameters: {
    type: 'object',
    properties: {
      name: {
        type: 'string',
        description: 'The name of the skill to activate',
      },
    },
    required: ['name'],
  },
  async execute(args: unknown, context: ToolContext): Promise<ToolResult> {
    const { name } = args as { name: string };
    const entry = context.skillRegistry.get(name);
    if (!entry) {
      return {
        status: 'error',
        error: `No skill found with name "${name}". Call list_skills to see available skills.`,
      };
    }

    const body = await context.skillRegistry.loadBody(name);
    const resources = context.skillRegistry.listResources(name);

    return {
      status: 'success',
      data: {
        name: entry.name,
        instructions: body,
        skillDirectory: entry.baseDir,
        resources,
        note: 'Relative paths in these instructions are relative to the skill directory. Use absolute paths in tool calls.',
      },
    };
  },
};

export const skillTools = [listSkillsTool, activateSkillTool];
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run packages/core/src/skills/skill-tools.test.ts`
Expected: PASS — all tests pass

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/skills/skill-tools.ts packages/core/src/skills/skill-tools.test.ts
git commit -m "feat(skills): add list_skills and activate_skill tools"
```

---

### Task 5: Add skillRegistry to RuntimeContext

**Files:**
- Modify: `packages/core/src/runtime/ParticipantRuntime.ts` (add `skillRegistry` to `RuntimeContext`)

- [ ] **Step 1: Add skillRegistry field to RuntimeContext interface**

In `packages/core/src/runtime/ParticipantRuntime.ts`, add the `skillRegistry` field to the `RuntimeContext` interface after the `serviceManager` field:

```typescript
import type { SkillRegistry } from '../skills/SkillRegistry.js';
```

And in the interface:

```typescript
  /**
   * Registry of discovered skills.
   * Available when skills are loaded in the workspace.
   */
  skillRegistry: SkillRegistry;
```

- [ ] **Step 2: Run existing tests to verify nothing broke**

Run: `npx vitest run`
Expected: Some tests may fail because they construct RuntimeContext without `skillRegistry`. Check and fix as needed — anywhere a RuntimeContext is constructed in tests, add `skillRegistry: new SkillRegistry()`. This is expected since we're extending the interface.

- [ ] **Step 3: Fix any broken test fixtures**

Find all test files that construct `RuntimeContext` objects and add the `skillRegistry` field. Use `new SkillRegistry()` as an empty default. Common locations:
- `packages/core/src/runtime/AgentRuntime.test.ts`
- `packages/core/src/tools/*.test.ts`
- Any test creating a mock context

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run`
Expected: PASS — all tests pass

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(skills): add skillRegistry to RuntimeContext"
```

---

### Task 6: Wire SkillLoader and SkillRegistry into Workspace

**Files:**
- Modify: `packages/core/src/workspace/Workspace.ts`

- [ ] **Step 1: Add SkillRegistry as a Workspace property**

In `packages/core/src/workspace/Workspace.ts`, add imports:

```typescript
import { SkillLoader } from '../skills/SkillLoader.js';
import { SkillRegistry } from '../skills/SkillRegistry.js';
import { skillTools } from '../skills/skill-tools.js';
```

Add property alongside existing registries:

```typescript
readonly skillRegistry: SkillRegistry;
```

Initialize in constructor:

```typescript
this.skillRegistry = new SkillRegistry();
```

- [ ] **Step 2: Add skill loading to initialize()**

In the `initialize()` method, add skill loading after `WorkspaceToolLoader.load()` and before service manager initialization:

```typescript
    // Load skills from project and user directories
    const skillLoader = new SkillLoader();
    const skillLocations = [
      { path: resolve(this.root, '.agents', 'skills'), scope: 'project' as const },
      { path: resolve(homedir(), '.agents', 'skills'), scope: 'user' as const },
    ];
    const skillEntries = await skillLoader.load(skillLocations);
    for (const entry of skillEntries) {
      this.skillRegistry.register(entry);
    }

    // Register skill tools
    for (const tool of skillTools) {
      if (!this.toolRegistry.has(tool.name)) {
        this.toolRegistry.register(tool);
      }
    }
```

Add `homedir` import from `node:os`.

- [ ] **Step 3: Ensure skillRegistry is passed through RuntimeContext**

Check where RuntimeContext is constructed in Workspace (or Session). The `skillRegistry` must be included. Find the code that creates RuntimeContext objects and ensure `skillRegistry: this.skillRegistry` is passed. This is typically in `Session.ts` or wherever the context is assembled before calling `runtime.handleMessage()`.

- [ ] **Step 4: Run the full test suite**

Run: `npx vitest run`
Expected: PASS — all tests pass

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat(skills): wire SkillLoader and SkillRegistry into Workspace initialization"
```

---

### Task 7: Export skills from core index

**Files:**
- Modify: `packages/core/src/index.ts`

- [ ] **Step 1: Add skills exports**

Add a new `// --- Skills ---` section to `packages/core/src/index.ts`:

```typescript
// --- Skills ---
export type { SkillEntry } from './skills/SkillEntry.js';
export { SkillEntrySchema } from './skills/SkillEntry.js';
export { SkillLoader } from './skills/SkillLoader.js';
export type { SkillLocation } from './skills/SkillLoader.js';
export { SkillRegistry } from './skills/SkillRegistry.js';
export { listSkillsTool, activateSkillTool, skillTools } from './skills/skill-tools.js';
```

- [ ] **Step 2: Build the project**

Run: `npm run build`
Expected: Build succeeds with no errors

- [ ] **Step 3: Run the full test suite**

Run: `npm test`
Expected: PASS — all tests pass

- [ ] **Step 4: Commit**

```bash
git add packages/core/src/index.ts
git commit -m "feat(skills): export skills API from core index"
```

---

### Task 8: Add default tool access for skills to default agents

**Files:**
- Modify: `packages/core/src/collective/defaults.ts`

- [ ] **Step 1: Add skill tools to default agent tool policies**

In `packages/core/src/collective/defaults.ts`, add `list_skills` and `activate_skill` to the tool policies of the default UR Agent and Resource Agent:

In `createDefaultURAgent()`:
```typescript
tools: {
  communicate: { mode: 'auto' },
  file_read: { mode: 'auto' },
  file_write: { mode: 'requires_approval' },
  list_participants: { mode: 'auto' },
  list_skills: { mode: 'auto' },
  activate_skill: { mode: 'auto' },
},
```

In `createDefaultResourceAgent()`:
```typescript
tools: {
  communicate: { mode: 'auto' },
  create_agent: { mode: 'auto' },
  modify_agent: { mode: 'requires_approval' },
  retire_agent: { mode: 'requires_approval' },
  list_participants: { mode: 'auto' },
  list_skills: { mode: 'auto' },
  activate_skill: { mode: 'auto' },
},
```

- [ ] **Step 2: Run the full test suite**

Run: `npm test`
Expected: PASS — all tests pass

- [ ] **Step 3: Commit**

```bash
git add packages/core/src/collective/defaults.ts
git commit -m "feat(skills): add skill tools to default agent tool policies"
```

---

### Task 9: End-to-end verification

- [ ] **Step 1: Run full build**

Run: `npm run build`
Expected: Build succeeds

- [ ] **Step 2: Run full test suite**

Run: `npm test`
Expected: All tests pass

- [ ] **Step 3: Run linter**

Run: `npm run lint`
Expected: No errors

- [ ] **Step 4: Manual verification**

Verify the skill discovery works with actual skills in the workspace:

```bash
ls .agents/skills/
```

This workspace already has skills installed. After building and starting a Legion session, agents should be able to call `list_skills` and see them.

- [ ] **Step 5: Final commit (if any remaining changes)**

```bash
git add -A
git commit -m "feat(skills): final cleanup and verification"
```
