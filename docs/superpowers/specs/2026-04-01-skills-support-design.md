# Skills Support for Legion — Design Spec

## Summary

Add Agent Skills support to Legion, enabling agents to discover and activate skills — structured instruction sets that provide workflow discipline, domain expertise, and specialized knowledge. Follows the [Agent Skills specification](https://agentskills.io/specification.md) for interoperability with other skill-compatible tools (Claude Code, Gemini CLI, etc.).

## Goals

- **Skills as a managed concept**: Legion discovers, parses, and registers skills from standard locations
- **Model-driven activation**: Agents discover skills via `list_skills` tool and activate them via `activate_skill` tool
- **Cross-client interop**: Skills authored for other tools work in Legion, and vice versa
- **Foundation for future work**: Built-in skills, per-agent skill policies, dynamic system prompts, and skill installation can be added incrementally

## Non-Goals (Future Work)

- Bundled skills shipped with core (infrastructure only, no content yet)
- Dynamic system prompt injection of skill catalogs
- `allowed-tools` frontmatter field support
- Per-agent skill policies (all agents with tool access see all skills)
- Skill deduplication tracking per conversation
- Skill installation/management tools (install from GitHub, etc.)
- Special handling for skill scripts (agents use existing `spawn_process`)

## Background

### What Are Skills?

Skills are directories containing a `SKILL.md` file with YAML frontmatter (name, description) and Markdown instructions. They can optionally include `scripts/`, `references/`, and `assets/` subdirectories. Skills follow a progressive disclosure model:

1. **Catalog** (~50-100 tokens per skill): Name + description loaded at discovery
2. **Instructions** (<5000 tokens recommended): Full SKILL.md body loaded at activation
3. **Resources** (as needed): Bundled files loaded on demand by the agent

### How Skills Exist Today

Skills exist externally as `.agents/skills/` directories used by AI coding assistants (Claude Code, Gemini CLI). Legion has zero runtime awareness of skills — no code in core, cli, or server references them. This design adds first-class skill support to Legion's engine.

## Architecture

### Approach: Skill-as-Tool

Skills become a first-class concept in core via a `SkillRegistry` (mirroring the existing `ToolRegistry` pattern) and two dedicated tools (`list_skills`, `activate_skill`). Agents interact with skills the same way they interact with everything else — through tools.

**Alternatives considered:**
- **File-read only** (agents use `file_read` to load SKILL.md directly): Too fragile — no structured wrapping, no resource listing, no registry for other components to query.
- **Skill-as-participant** (skills as a new participant type): Over-engineered — skills aren't interactive entities. Conversation overhead for what's essentially a file read.

### Data Model

```typescript
// Zod-validated schema matching Agent Skills spec frontmatter
interface SkillEntry {
  name: string;           // from frontmatter, e.g. "pdf-processing"
  description: string;    // from frontmatter
  location: string;       // absolute path to SKILL.md
  baseDir: string;        // parent directory of SKILL.md
  scope: 'project' | 'user' | 'builtin';
  metadata?: Record<string, string>;
  compatibility?: string;
}
```

Body content is **not** stored at discovery time — read from disk at activation time per spec recommendation (less memory, picks up file edits between activations).

### Discovery Locations

Scanned in precedence order (higher precedence shadows lower on name collision):

| Priority | Scope | Path | Purpose |
|----------|-------|------|---------|
| 1 | Project | `<workspaceRoot>/.agents/skills/` | Cross-client convention |
| 2 | User | `~/.agents/skills/` | Cross-client convention |
| 3 | Built-in | `<core-package>/skills/` | Reserved for future bundled skills (empty initially) |

**Collision handling:** Project-level skills shadow user-level skills with the same name. A warning is logged when a collision occurs.

### Scanning Rules

Per the Agent Skills spec:
- Look for subdirectories containing a file named exactly `SKILL.md`
- Skip `.git/`, `node_modules/`, and similar non-skill directories
- Max scan depth of 4 levels to prevent runaway scanning
- Max 2000 directories scanned per location

### SKILL.md Parsing

**Frontmatter extraction:**
1. Find opening `---` at start of file and closing `---` after it
2. Parse YAML between delimiters; extract `name`, `description`, and optional fields
3. Everything after closing `---` (trimmed) is the body content

**Lenient validation (per spec):**
- Name doesn't match parent directory → warn, load anyway
- Name exceeds 64 characters → warn, load anyway
- Description missing or empty → skip the skill, log error
- YAML completely unparseable → skip the skill, log error
- Malformed YAML (unquoted colons, etc.) → attempt recovery, warn

## Components

### SkillLoader

`packages/core/src/skills/SkillLoader.ts`

Scans discovery locations, parses SKILL.md files, returns validated `SkillEntry[]`.

```typescript
class SkillLoader {
  async load(locations: SkillLocation[]): Promise<SkillEntry[]>
}

interface SkillLocation {
  path: string;
  scope: 'project' | 'user' | 'builtin';
}
```

Responsibilities:
- Scan each location for subdirectories containing `SKILL.md`
- Parse YAML frontmatter with lenient validation
- Handle malformed YAML gracefully
- Return array of valid `SkillEntry` objects
- Log warnings/errors for malformed skills without crashing

### SkillRegistry

`packages/core/src/skills/SkillRegistry.ts`

In-memory registry following the `ToolRegistry` pattern.

```typescript
class SkillRegistry {
  register(entry: SkillEntry): void
  get(name: string): SkillEntry | undefined
  has(name: string): boolean
  list(): SkillEntry[]
  async loadBody(name: string): Promise<string>
  listResources(name: string): string[]
}
```

- `register()`: Adds a skill. On name collision, scope precedence determines the winner: project > user > builtin. The lower-precedence entry is discarded with a warning logged.
- `loadBody()`: Reads SKILL.md from `location`, strips frontmatter, returns body content. Reads from disk each time (not cached).
- `listResources()`: Lists files in the skill's `baseDir` (scripts, references, assets), excluding `SKILL.md` itself. Returns relative paths from `baseDir`.

### Skill Tools

`packages/core/src/skills/skill-tools.ts`

Two tools registered as built-in tools:

**`list_skills`** — Returns the skill catalog.
```typescript
const listSkillsTool: Tool = {
  name: 'list_skills',
  description: 'List all available skills. Skills provide specialized instructions for specific tasks. When a task matches a skill description, use activate_skill to load its full instructions.',
  parameters: { type: 'object', properties: {} },
  async execute(_args, context) {
    const skills = context.skillRegistry.list();
    if (skills.length === 0) {
      return { status: 'success', data: { skills: [], message: 'No skills are currently installed.' } };
    }
    return {
      status: 'success',
      data: skills.map(s => ({ name: s.name, description: s.description, scope: s.scope })),
    };
  },
};
```

**`activate_skill`** — Loads a skill's full instructions with structured wrapping.
```typescript
const activateSkillTool: Tool = {
  name: 'activate_skill',
  description: 'Activate a skill by name to load its full instructions into the conversation. Call list_skills first to see available skills.',
  parameters: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'The name of the skill to activate' },
    },
    required: ['name'],
  },
  async execute(args, context) {
    const { name } = args as { name: string };
    const entry = context.skillRegistry.get(name);
    if (!entry) {
      return { status: 'error', error: `No skill found with name "${name}". Call list_skills to see available skills.` };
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
```

### ToolContext Extension

```typescript
interface ToolContext {
  // ...existing fields...
  skillRegistry: SkillRegistry;
}
```

## Integration Points

### Workspace Initialization

In `Workspace.initialize()`, after existing tool registration:

```
1. registerBuiltinTools()           // existing
2. WorkspaceToolLoader.load()       // existing: custom tools
3. SkillLoader.load(locations)      // NEW: scan skill directories
4.   → register entries in SkillRegistry
5. register skill tools             // NEW: list_skills + activate_skill
```

### Agent Tool Access

Agents need `list_skills` and `activate_skill` in their tool policies to use skills. Default agents (UR Agent, Resource Agent) get these tools added to their default policy. Example:

```json
{
  "tools": {
    "list_skills": { "mode": "auto" },
    "activate_skill": { "mode": "auto" },
    "communicate": { "mode": "auto" }
  }
}
```

### Activation Flow

```
Agent receives task
  → Agent calls list_skills
  → Receives catalog: [{name, description, scope}, ...]
  → Agent decides "brainstorming" skill is relevant
  → Agent calls activate_skill({ name: "brainstorming" })
  → Receives: { instructions: "...", skillDirectory: "/path/to/...", resources: [...] }
  → Agent follows the instructions
  → If instructions reference a script: agent uses spawn_process with absolute path
  → If instructions reference a file: agent uses file_read with absolute path
```

## File Structure

```
packages/core/src/skills/
├── SkillEntry.ts           # SkillEntry type + SkillEntrySchema (Zod)
├── SkillLoader.ts          # Directory scanning + SKILL.md parsing
├── SkillLoader.test.ts     # Tests with temp skill directories
├── SkillRegistry.ts        # In-memory registry
├── SkillRegistry.test.ts   # Registry unit tests
├── skill-tools.ts          # list_skills + activate_skill definitions
└── skill-tools.test.ts     # Tool tests with MockRuntime
```

### Exports from `packages/core/src/index.ts`

- `SkillEntry` (type)
- `SkillEntrySchema` (Zod schema)
- `SkillLoader` (class)
- `SkillRegistry` (class)
- `listSkillsTool`, `activateSkillTool`, `skillTools` (tool array)

## Testing Strategy

- **SkillLoader tests**: Create temp directories with valid, malformed, and missing SKILL.md files. Verify discovery logic, lenient parsing, YAML error handling, scope assignment, and scanning limits.
- **SkillRegistry tests**: Unit test register/get/list/has, name collision behavior (project shadows user), `loadBody` returns stripped body, `listResources` returns relative paths.
- **skill-tools tests**: Use MockRuntime with a pre-populated SkillRegistry. Verify `list_skills` returns catalog, `activate_skill` returns body + resources + directory, `activate_skill` with unknown name returns error, empty registry returns appropriate message.
- All tests use `mkdtemp(join(tmpdir(), 'legion-skills-'))` with cleanup in `afterEach`.

## Agent Skills Spec Compliance

| Spec Requirement | Status |
|---|---|
| Progressive disclosure (3 tiers) | Implemented: catalog → body → resources on demand |
| SKILL.md frontmatter parsing | Implemented with lenient validation |
| Project + user scope scanning | Implemented (`.agents/skills/` convention) |
| Name collision: project shadows user | Implemented |
| Dedicated activation tool | Implemented (`activate_skill`) |
| Structured wrapping with resource listing | Implemented |
| Resource files not eagerly loaded | Implemented (agent reads on demand via `file_read`) |
| `allowed-tools` field | Deferred (experimental in spec) |
| Malformed YAML handling | Implemented (lenient parsing) |
