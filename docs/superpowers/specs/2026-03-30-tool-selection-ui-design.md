# Tool Selection UI — Design Spec

**Date:** 2026-03-30  
**Status:** Approved  
**Scope:** `packages/server/web/src/components/collective/ToolPolicyEditor.vue`, `packages/server/web/src/components/collective/AgentForm.vue`

---

## Problem

The web UI for configuring an agent's tool access always saves a wildcard (`*`) entry in the `tools` config, even when the user intends to restrict the agent to a specific set of tools. This means agents always receive access to every registered tool, which is almost never the desired behavior. The backend already supports explicit tool lists (no wildcard = only named tools are available), but the UI doesn't expose this.

---

## Goals

- Make "selected tools only" (whitelist) the primary, default way to configure an agent's tools.
- Keep wildcard access available but make it clearly intentional and explicitly labeled.
- No backend changes — `ToolRegistry.resolveForParticipant()` already handles both cases correctly.
- Existing agents with wildcard configs load cleanly into the new UI without migration.

---

## Mode Model

`ToolPolicyEditor` presents three mutually exclusive modes via radio buttons:

| Label | Emitted value | Notes |
|---|---|---|
| **Selected tools only** | `{}` or `{ toolA: policy, toolB: policy, ... }` | No `*` key. Agent only sees explicitly listed tools. New default. |
| **Grant all tools — auto-approve** | `{ '*': { mode: 'auto' } }` | Explicit opt-in. Renamed from "All tools — auto-approve". |
| **Grant all tools — require approval** | `{ '*': { mode: 'requires_approval' } }` | Explicit opt-in. Renamed from "All tools — require approval". |

`detectPreset()` maps incoming `modelValue` to one of these three modes:
- `*` key present with `mode: 'auto'` → "Grant all tools — auto-approve"
- `*` key present with `mode: 'requires_approval'` → "Grant all tools — require approval"
- No `*` key (including empty `{}`) → "Selected tools only"

---

## "Selected tools only" UI

### Layout

A **summary line** above the tool categories: e.g. `5 tools selected` (updates reactively).

Tools are grouped by category in collapsible `<details>` sections, same as today. Each category header includes a **Select all / Deselect all** toggle for that category.

### Tool Row

Each tool renders as:

```
[✓] file_read          [auto] [approval]      + rules
[ ] file_write                                 + rules
```

- **Checkbox** — checked = tool is included in the agent's tool list
- **Tool name** — monospace, truncated with title tooltip
- **Auth mode toggle** — `[auto] [approval]` two-button inline toggle, only rendered when checkbox is checked. Defaults on first-check to `DEFAULT_TOOL_MODES[tool]` (read ops → auto, write ops → approval)
- **`+ rules` expander** — shown only when checkbox is checked; expands the existing scoped rules editor inline. Existing rules-based policies load and save correctly.
- No `deny` button in this mode — unchecked = tool absent from list, which is strictly stronger than `deny`

### Quick Actions

The existing quick-action row is repurposed:
- **"Read → auto"** — checks all read category tools and sets their mode to `auto`
- **"Write → approval"** — checks all write category tools and sets their mode to `requires_approval`
- **"Reset defaults"** — checks all known tools and assigns each its `DEFAULT_TOOL_MODES` value

### Emitted Value

`emitPerTool()` emits only the entries for checked tools, with no `*` key:

```typescript
// before (always adds wildcard):
const result = { '*': { mode: wildcardMode.value }, ...toolModes };

// after (selected-only mode):
const result: Record<string, ToolPolicy> = {};
for (const [name, policy] of Object.entries(toolModes.value)) {
  result[name] = policy;
}
emit('update:modelValue', result);
```

---

## Mode Transitions

### New agent default

`AgentForm.vue` changes the initial `tools` value from `{ '*': { mode: 'auto' } }` to `{}`. This maps to "Selected tools only" with nothing checked, prompting intentional tool selection.

### "Grant all" → "Selected tools only"

- Any non-`*` explicit tool entries in the existing config are preserved as the initial checked set (with their modes).
- If the config is a pure wildcard (`{ '*': ... }` with no other keys), the checklist starts empty — no automatic select-all.
- The wildcard default row is hidden.

### "Selected tools only" → "Grant all"

- The checked tool list and modes are held in component-local state (`toolModes` ref).
- The emitted value immediately switches to `{ '*': { mode: ... } }`.
- Switching back to "Selected tools only" restores the previous checklist from local state (no data loss within a session).

---

## Edge Cases

| Scenario | Behavior |
|---|---|
| Empty selection (no tools checked) | Saves as `{}`. Valid — agent is text-only. No warning shown. |
| Dynamic tools from server (not in `TOOL_CATEGORIES`) | Appear in "Other" category with checkboxes, same as today. |
| Server unreachable on mount | Static `TOOL_CATEGORIES` list shown. Checkbox behavior unchanged. |
| Existing agent with `{ '*': { mode: 'auto' } }` | Loads as "Grant all tools — auto-approve" mode. User can switch to "Selected tools only" at any time. |
| Rules-based policy (non-simple) for a tool | Tool renders as checked with `+ rules` expanded, modes preserved. |

---

## Files Changed

| File | Change |
|---|---|
| `packages/server/web/src/components/collective/ToolPolicyEditor.vue` | Rename preset labels; replace per-tool section with checkbox UI; rewrite `emitPerTool()`; remove wildcard default row from "selected" mode; update quick-action handlers |
| `packages/server/web/src/components/collective/AgentForm.vue` | Change initial `tools` default from `{ '*': { mode: 'auto' } }` to `{}` |

No backend changes. No new files.
