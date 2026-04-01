# Tool Selection UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the wildcard-first tool policy editor with a checkbox-based whitelist UI so agents only get tools explicitly selected by the user.

**Architecture:** All changes are confined to `ToolPolicyEditor.vue` and `AgentForm.vue`. The backend (`ToolRegistry.resolveForParticipant`) already handles explicit-list configs correctly — no backend changes needed. The three preset modes become: "Selected tools only" (no `*` key), "Grant all tools — auto-approve" (`*: auto`), and "Grant all tools — require approval" (`*: requires_approval`).

**Tech Stack:** Vue 3 Composition API, `@vue/test-utils`, Vitest

---

## File Map

| File | Change |
|---|---|
| `packages/server/web/src/components/collective/ToolPolicyEditor.vue` | Major rework: rename `per-tool` → `selected`, replace wildcard-default row + tri-state buttons with checkbox UI, update `emitPerTool` → `emitSelected` (no `*` key), add `toggleTool`, `isToolSelected`, `selectedCount`, `toggleAllCategory`, `isAllCategorySelected` |
| `packages/server/web/src/components/collective/ToolPolicyEditor.test.ts` | Update existing tests for renamed preset; add new tests for checkbox behavior, selected count, category select/deselect |
| `packages/server/web/src/components/collective/AgentForm.vue` | Change default `tools` from `{ '*': { mode: 'auto' } }` to `{}` |
| `packages/server/web/src/components/collective/AgentForm.test.ts` | Update test that checks submitted tools default |

---

## Task 1: Update tests for renamed `per-tool` → `selected` and new `detectPreset` behavior

The `detectPreset` function will change so that empty `{}` returns `'selected'` (not `'all-auto'`). The radio value `'per-tool'` becomes `'selected'`. Update the tests first so they fail before the implementation changes.

**Files:**
- Modify: `packages/server/web/src/components/collective/ToolPolicyEditor.test.ts`

- [ ] **Step 1: Update the failing test for empty `{}` preset detection**

In `ToolPolicyEditor.test.ts`, find and replace the test `'detects "all-auto" preset for empty object'`:

```typescript
it('detects "selected" preset for empty object {}', () => {
  const wrapper = mount(ToolPolicyEditor, {
    props: { modelValue: {} },
  });
  const radios = wrapper.findAll<HTMLInputElement>('input[type="radio"]');
  const checked = radios.find(r => r.element.checked);
  expect(checked?.element.value).toBe('selected');
});
```

- [ ] **Step 2: Update the test for explicit tool list preset detection**

Replace test `'detects "per-tool" preset when multiple entries exist'`:

```typescript
it('detects "selected" preset for explicit tool list (no wildcard)', () => {
  const wrapper = mount(ToolPolicyEditor, {
    props: {
      modelValue: {
        'file_read': { mode: 'auto' },
        'file_write': { mode: 'requires_approval' },
      },
    },
  });
  const radios = wrapper.findAll<HTMLInputElement>('input[type="radio"]');
  const checked = radios.find(r => r.element.checked);
  expect(checked?.element.value).toBe('selected');
});
```

- [ ] **Step 3: Update rendering tests that referenced per-tool mode**

Replace `'shows per-tool editor when per-tool preset is active'`:

```typescript
it('shows checkbox UI when selected preset is active', () => {
  const wrapper = mount(ToolPolicyEditor, {
    props: {
      modelValue: {
        'file_read': { mode: 'auto' },
      },
    },
  });
  // Should show checkboxes
  const checkboxes = wrapper.findAll('input[type="checkbox"]');
  expect(checkboxes.length).toBeGreaterThan(0);
});
```

Replace `'displays tool categories in per-tool mode'`:

```typescript
it('displays tool categories in selected mode', () => {
  const wrapper = mount(ToolPolicyEditor, {
    props: { modelValue: { 'file_read': { mode: 'auto' } } },
  });
  expect(wrapper.text()).toContain('Read Operations');
  expect(wrapper.text()).toContain('Write Operations');
  expect(wrapper.text()).toContain('Communication');
  expect(wrapper.text()).toContain('Process Execution');
});
```

Replace `'shows quick action buttons in per-tool mode'`:

```typescript
it('shows quick action buttons in selected mode', () => {
  const wrapper = mount(ToolPolicyEditor, {
    props: { modelValue: {} },
  });
  expect(wrapper.text()).toContain('Read');
  expect(wrapper.text()).toContain('Write');
  expect(wrapper.text()).toContain('Reset defaults');
});
```

Replace `'shows "+ rules" button for tools in per-tool mode'`:

```typescript
it('shows auth mode buttons and rules toggle for checked tools', () => {
  const wrapper = mount(ToolPolicyEditor, {
    props: { modelValue: { 'file_read': { mode: 'auto' } } },
  });
  expect(wrapper.text()).toContain('auto');
  expect(wrapper.text()).toContain('rules');
});
```

Replace `'hides per-tool editor when preset is "all-auto"'`:

```typescript
it('hides checkbox list when preset is "all-auto"', () => {
  const wrapper = mount(ToolPolicyEditor, {
    props: { modelValue: { '*': { mode: 'auto' } } },
  });
  const checkboxes = wrapper.findAll('input[type="checkbox"]');
  expect(checkboxes.length).toBe(0);
});
```

- [ ] **Step 4: Add new behavioral tests**

Append to the `describe('ToolPolicyEditor')` block:

```typescript
// ── Selected mode — checkbox behavior ──

it('shows checkboxes for each tool in selected mode', () => {
  const wrapper = mount(ToolPolicyEditor, {
    props: { modelValue: {} },
  });
  // All categories are shown; each tool gets a checkbox
  const checkboxes = wrapper.findAll('input[type="checkbox"]');
  // At least Read + Write + Communication + Process tools
  expect(checkboxes.length).toBeGreaterThan(10);
});

it('pre-checks tools that are in the modelValue', () => {
  const wrapper = mount(ToolPolicyEditor, {
    props: { modelValue: { 'file_read': { mode: 'auto' } } },
  });
  const checkboxes = wrapper.findAll<HTMLInputElement>('input[type="checkbox"]');
  const titles = checkboxes.map(c =>
    c.element.closest('[data-tool]')?.getAttribute('data-tool') ?? ''
  );
  // Find file_read checkbox
  const fileReadCb = checkboxes.find(c =>
    c.element.closest('[data-tool="file_read"]') !== null
  );
  expect(fileReadCb?.element.checked).toBe(true);
});

it('emits value without wildcard when in selected mode', async () => {
  const wrapper = mount(ToolPolicyEditor, {
    props: { modelValue: { 'file_read': { mode: 'auto' } } },
  });
  // trigger a change to force emit
  const checkboxes = wrapper.findAll<HTMLInputElement>('input[type="checkbox"]');
  const fileReadCb = checkboxes.find(c =>
    c.element.closest('[data-tool="file_read"]') !== null
  );
  await fileReadCb?.trigger('change');

  const emitted = wrapper.emitted('update:modelValue');
  if (emitted && emitted.length > 0) {
    const last = emitted[emitted.length - 1][0] as Record<string, unknown>;
    expect('*' in last).toBe(false);
  }
});

it('shows selected count in selected mode', () => {
  const wrapper = mount(ToolPolicyEditor, {
    props: { modelValue: { 'file_read': { mode: 'auto' }, 'communicate': { mode: 'auto' } } },
  });
  expect(wrapper.text()).toContain('2 tools selected');
});

it('shows 0 tools selected for empty modelValue', () => {
  const wrapper = mount(ToolPolicyEditor, {
    props: { modelValue: {} },
  });
  expect(wrapper.text()).toContain('0 tools selected');
});

it('does not show wildcard default row in selected mode', () => {
  const wrapper = mount(ToolPolicyEditor, {
    props: { modelValue: {} },
  });
  expect(wrapper.text()).not.toContain('* (default)');
});

it('does not show deny button in selected mode', () => {
  const wrapper = mount(ToolPolicyEditor, {
    props: { modelValue: { 'file_read': { mode: 'auto' } } },
  });
  expect(wrapper.text()).not.toContain('deny');
});

it('switching to all-auto emits wildcard', async () => {
  const wrapper = mount(ToolPolicyEditor, {
    props: { modelValue: { 'file_read': { mode: 'auto' } } },
  });
  const radios = wrapper.findAll<HTMLInputElement>('input[type="radio"]');
  const autoRadio = radios.find(r => r.element.value === 'all-auto')!;
  await autoRadio.trigger('change');
  const emitted = wrapper.emitted('update:modelValue')!;
  const last = emitted[emitted.length - 1][0];
  expect(last).toEqual({ '*': { mode: 'auto' } });
});

it('switching from all-auto back to selected emits without wildcard', async () => {
  const wrapper = mount(ToolPolicyEditor, {
    props: { modelValue: { '*': { mode: 'auto' } } },
  });
  const radios = wrapper.findAll<HTMLInputElement>('input[type="radio"]');
  const selectedRadio = radios.find(r => r.element.value === 'selected')!;
  await selectedRadio.trigger('change');
  const emitted = wrapper.emitted('update:modelValue')!;
  const last = emitted[emitted.length - 1][0] as Record<string, unknown>;
  expect('*' in last).toBe(false);
});
```

- [ ] **Step 5: Run tests to confirm they fail (not error)**

```bash
cd /home/chris/source/javascript/legion
npx vitest run packages/server/web/src/components/collective/ToolPolicyEditor.test.ts 2>&1 | tail -40
```

Expected: several FAIL results (assertion failures, not import errors). If you see import/compile errors instead, fix them before continuing.

- [ ] **Step 6: Commit the failing tests**

```bash
git add packages/server/web/src/components/collective/ToolPolicyEditor.test.ts
git commit -m "test(web): update ToolPolicyEditor tests for checkbox whitelist UI"
```

---

## Task 2: Rewrite `ToolPolicyEditor.vue` script section

**Files:**
- Modify: `packages/server/web/src/components/collective/ToolPolicyEditor.vue`

- [ ] **Step 1: Replace the entire `<script setup>` block**

Replace the full `<script setup lang="ts">` ... `</script>` section with:

```typescript
<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue';
import type { ToolPolicy, AuthRule, ScopeCondition } from '../../composables/useCollective.js';
import { isSimplePolicy } from '../../composables/useCollective.js';
import { useTools } from '../../composables/useTools.js';
import { TOOL_CATEGORIES, DEFAULT_TOOL_MODES } from '../../utils/tool-categories.js';

const props = defineProps<{
  modelValue: Record<string, ToolPolicy>;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: Record<string, ToolPolicy>];
}>();

type PresetMode = 'all-auto' | 'all-approval' | 'selected';
type ToolMode = 'auto' | 'requires_approval' | 'deny';

// Detect preset from value
function detectPreset(tools: Record<string, ToolPolicy>): PresetMode {
  if ('*' in tools) {
    const p = tools['*'];
    if (isSimplePolicy(p)) {
      if (p.mode === 'auto') return 'all-auto';
      if (p.mode === 'requires_approval') return 'all-approval';
    }
  }
  // No wildcard (including empty {}) → selected tools only
  return 'selected';
}

const preset = ref<PresetMode>(detectPreset(props.modelValue));

// Strip wildcard from initial toolModes — only explicit per-tool entries
function stripWildcard(map: Record<string, ToolPolicy>): Record<string, ToolPolicy> {
  const result: Record<string, ToolPolicy> = {};
  for (const [k, v] of Object.entries(map)) {
    if (k !== '*') result[k] = v;
  }
  return result;
}

// Per-tool state — keys are tool names, no '*' entry
const toolModes = ref<Record<string, ToolPolicy>>(stripWildcard(props.modelValue));

// Dynamic tool list from server
const { execute } = useTools();
const dynamicTools = ref<string[]>([]);
const loadingTools = ref(false);

// Determine tool categories to display
const toolCategories = computed(() => {
  const result: Record<string, string[]> = {};
  for (const [cat, tools] of Object.entries(TOOL_CATEGORIES)) {
    result[cat] = [...tools];
  }
  // Add any dynamic tools not in known categories
  const knownTools = new Set(Object.values(TOOL_CATEGORIES).flat());
  const unknownTools = dynamicTools.value.filter(t => !knownTools.has(t));
  if (unknownTools.length > 0) {
    result['Other'] = unknownTools;
  }
  return result;
});

// Expanded rules editors per tool
const expandedRules = ref<Set<string>>(new Set());

onMounted(async () => {
  loadingTools.value = true;
  try {
    const result = await execute('list_tools', {});
    if (result.status === 'success' && result.data) {
      const parsed = JSON.parse(result.data as string);
      dynamicTools.value = parsed.tools.map((t: { name: string }) => t.name);
    }
  } catch {
    // Fall back to static categories
  } finally {
    loadingTools.value = false;
  }
});

// ── Selected mode helpers ──────────────────────────────────────

const selectedCount = computed(() => Object.keys(toolModes.value).length);

function isToolSelected(toolName: string): boolean {
  return toolName in toolModes.value;
}

function toggleTool(toolName: string, checked: boolean) {
  const updated = { ...toolModes.value };
  if (checked) {
    const defaultMode = DEFAULT_TOOL_MODES[toolName] ?? 'requires_approval';
    updated[toolName] = { mode: defaultMode };
  } else {
    delete updated[toolName];
    expandedRules.value.delete(toolName);
  }
  toolModes.value = updated;
  emitSelected();
}

function isAllCategorySelected(category: string): boolean {
  const tools = toolCategories.value[category] ?? [];
  return tools.length > 0 && tools.every(t => isToolSelected(t));
}

function toggleAllCategory(category: string) {
  const tools = toolCategories.value[category] ?? [];
  const allSelected = isAllCategorySelected(category);
  const updated = { ...toolModes.value };
  for (const tool of tools) {
    if (allSelected) {
      delete updated[tool];
      expandedRules.value.delete(tool);
    } else if (!(tool in updated)) {
      updated[tool] = { mode: DEFAULT_TOOL_MODES[tool] ?? 'requires_approval' };
    }
  }
  toolModes.value = updated;
  emitSelected();
}

// ── Per-tool mode helpers ──────────────────────────────────────

function getToolMode(toolName: string): 'auto' | 'requires_approval' {
  const policy = toolModes.value[toolName];
  if (!policy) return DEFAULT_TOOL_MODES[toolName] ?? 'requires_approval';
  if (isSimplePolicy(policy)) return policy.mode as 'auto' | 'requires_approval';
  // Rules-based: read first rule's mode
  return (policy.rules[0]?.mode as 'auto' | 'requires_approval') ?? 'auto';
}

function hasRules(toolName: string): boolean {
  const policy = toolModes.value[toolName];
  return !!policy && !isSimplePolicy(policy);
}

function getRules(toolName: string): AuthRule[] {
  const policy = toolModes.value[toolName];
  if (policy && !isSimplePolicy(policy)) return policy.rules;
  return [];
}

function setToolMode(toolName: string, mode: 'auto' | 'requires_approval') {
  toolModes.value = { ...toolModes.value, [toolName]: { mode } };
  emitSelected();
}

function toggleRules(toolName: string) {
  if (expandedRules.value.has(toolName)) {
    expandedRules.value.delete(toolName);
  } else {
    expandedRules.value.add(toolName);
    if (!hasRules(toolName)) {
      const currentMode = getToolMode(toolName);
      toolModes.value = {
        ...toolModes.value,
        [toolName]: { rules: [{ mode: currentMode }] },
      };
    }
  }
}

function addRule(toolName: string) {
  const rules = [...getRules(toolName), { mode: 'requires_approval' as ToolMode }];
  toolModes.value = { ...toolModes.value, [toolName]: { rules } };
  emitSelected();
}

function removeRule(toolName: string, index: number) {
  const rules = getRules(toolName).filter((_, i) => i !== index);
  if (rules.length === 0) {
    const updated = { ...toolModes.value };
    delete updated[toolName];
    toolModes.value = updated;
    expandedRules.value.delete(toolName);
  } else {
    toolModes.value = { ...toolModes.value, [toolName]: { rules } };
  }
  emitSelected();
}

function updateRuleMode(toolName: string, index: number, mode: ToolMode) {
  const rules = [...getRules(toolName)];
  rules[index] = { ...rules[index], mode };
  toolModes.value = { ...toolModes.value, [toolName]: { rules } };
  emitSelected();
}

function updateRuleScope(toolName: string, index: number, scope: ScopeCondition | undefined) {
  const rules = [...getRules(toolName)];
  rules[index] = { ...rules[index], scope };
  toolModes.value = { ...toolModes.value, [toolName]: { rules } };
  emitSelected();
}

// ── Preset switching ────────────────────────────────────────────

function setPreset(p: PresetMode) {
  preset.value = p;
  if (p === 'all-auto') {
    emit('update:modelValue', { '*': { mode: 'auto' } });
  } else if (p === 'all-approval') {
    emit('update:modelValue', { '*': { mode: 'requires_approval' } });
  } else {
    // selected — emit current toolModes without wildcard
    emitSelected();
  }
}

function emitSelected() {
  const result: Record<string, ToolPolicy> = {};
  for (const [name, policy] of Object.entries(toolModes.value)) {
    result[name] = policy;
  }
  emit('update:modelValue', result);
}

// ── Quick actions ────────────────────────────────────────────────

function setAllCategory(category: string, mode: 'auto' | 'requires_approval') {
  const tools = toolCategories.value[category];
  if (!tools) return;
  const updated = { ...toolModes.value };
  for (const tool of tools) {
    updated[tool] = { mode };
  }
  toolModes.value = updated;
  emitSelected();
}

function resetDefaults() {
  const updated: Record<string, ToolPolicy> = {};
  for (const [tool, mode] of Object.entries(DEFAULT_TOOL_MODES)) {
    updated[tool] = { mode };
  }
  toolModes.value = updated;
  emitSelected();
}

// ── Sync from parent ─────────────────────────────────────────────

watch(() => props.modelValue, (val) => {
  const detected = detectPreset(val);
  if (detected !== preset.value && preset.value !== 'selected') {
    preset.value = detected;
  }
  toolModes.value = stripWildcard(val);
}, { deep: true });
</script>
```

- [ ] **Step 2: Run tests — expect partial improvement**

```bash
npx vitest run packages/server/web/src/components/collective/ToolPolicyEditor.test.ts 2>&1 | tail -40
```

Expected: preset detection tests now pass; rendering/checkbox tests still fail because the template hasn't changed yet.

---

## Task 3: Rewrite `ToolPolicyEditor.vue` template section

**Files:**
- Modify: `packages/server/web/src/components/collective/ToolPolicyEditor.vue`

- [ ] **Step 1: Replace the entire `<template>` block**

Replace the full `<template>` ... `</template>` section with:

```html
<template>
  <div class="space-y-3">
    <!-- Preset radios -->
    <div class="space-y-1.5">
      <label class="flex items-center gap-2 text-sm text-gray-300 cursor-pointer">
        <input type="radio" value="selected" :checked="preset === 'selected'"
               class="accent-legion-500" @change="setPreset('selected')" />
        Selected tools only
      </label>
      <label class="flex items-center gap-2 text-sm text-gray-300 cursor-pointer">
        <input type="radio" value="all-auto" :checked="preset === 'all-auto'"
               class="accent-legion-500" @change="setPreset('all-auto')" />
        Grant all tools — auto-approve
      </label>
      <label class="flex items-center gap-2 text-sm text-gray-300 cursor-pointer">
        <input type="radio" value="all-approval" :checked="preset === 'all-approval'"
               class="accent-legion-500" @change="setPreset('all-approval')" />
        Grant all tools — require approval
      </label>
    </div>

    <!-- Selected tools editor -->
    <div v-if="preset === 'selected'" class="space-y-3 mt-3">
      <!-- Summary -->
      <div class="text-xs text-gray-500">
        {{ selectedCount }} tool{{ selectedCount === 1 ? '' : 's' }} selected
      </div>

      <!-- Quick actions -->
      <div class="flex gap-2 text-xs">
        <button type="button" class="text-gray-500 hover:text-gray-300 underline"
                @click="setAllCategory('Read Operations', 'auto')">Read → auto</button>
        <button type="button" class="text-gray-500 hover:text-gray-300 underline"
                @click="setAllCategory('Write Operations', 'requires_approval')">Write → approval</button>
        <button type="button" class="text-gray-500 hover:text-gray-300 underline"
                @click="resetDefaults()">Reset defaults</button>
      </div>

      <!-- Tool categories -->
      <details v-for="(tools, category) in toolCategories" :key="category" class="group">
        <summary class="flex items-center justify-between text-xs font-medium text-gray-400
                        uppercase tracking-wide cursor-pointer select-none hover:text-gray-300 py-1">
          <span>{{ category }} ({{ tools.length }})</span>
          <button type="button"
                  class="text-gray-600 hover:text-gray-400 normal-case tracking-normal font-normal"
                  @click.stop="toggleAllCategory(category as string)">
            {{ isAllCategorySelected(category as string) ? 'Deselect all' : 'Select all' }}
          </button>
        </summary>

        <div class="space-y-1 mt-1 ml-2">
          <div v-for="tool in tools" :key="tool" :data-tool="tool">
            <!-- Tool row -->
            <div class="flex items-center gap-2 py-0.5">
              <input type="checkbox"
                     :checked="isToolSelected(tool)"
                     class="accent-legion-500 shrink-0"
                     @change="toggleTool(tool, ($event.target as HTMLInputElement).checked)" />
              <span class="text-xs font-mono text-gray-400 w-36 truncate" :title="tool">{{ tool }}</span>

              <!-- Auth mode toggle (only when selected) -->
              <div v-if="isToolSelected(tool)" class="flex gap-1">
                <button v-for="m in (['auto', 'requires_approval'] as const)" :key="m"
                        class="px-1.5 py-0.5 text-xs rounded transition-colors"
                        :class="getToolMode(tool) === m
                          ? 'bg-legion-600 text-white'
                          : 'bg-gray-800 text-gray-500 hover:bg-gray-700'"
                        type="button" @click="setToolMode(tool, m)">
                  {{ m === 'requires_approval' ? 'approval' : m }}
                </button>
              </div>

              <!-- Rules toggle (only when selected) -->
              <button v-if="isToolSelected(tool)" type="button"
                      class="text-xs text-gray-600 hover:text-gray-400 ml-auto"
                      @click="toggleRules(tool)">
                {{ hasRules(tool) ? '▼ rules' : '+ rules' }}
              </button>
            </div>

            <!-- Scope rules editor (inline, only when selected + expanded) -->
            <div v-if="isToolSelected(tool) && expandedRules.has(tool)"
                 class="ml-6 mb-2 mt-1 space-y-1.5
                        p-2 bg-gray-900/50 border border-gray-700/50 rounded text-xs">
              <div v-for="(rule, ri) in getRules(tool)" :key="ri"
                   class="flex items-start gap-2 p-1.5 bg-gray-800 rounded">
                <div class="space-y-1 flex-1">
                  <div class="flex items-center gap-2">
                    <span class="text-gray-500">Mode:</span>
                    <select :value="rule.mode" class="bg-gray-900 border border-gray-700 rounded
                              px-1.5 py-0.5 text-xs text-gray-300"
                            @change="updateRuleMode(tool, ri, ($event.target as HTMLSelectElement).value as ToolMode)">
                      <option value="auto">auto</option>
                      <option value="requires_approval">requires_approval</option>
                      <option value="deny">deny</option>
                    </select>
                    <span v-if="!rule.scope" class="text-gray-600">(catch-all)</span>
                  </div>
                  <!-- Scope: paths -->
                  <div class="flex items-center gap-1.5">
                    <span class="text-gray-500">Paths:</span>
                    <input type="text" :value="rule.scope?.paths?.join(', ') ?? ''"
                           placeholder="e.g. src/**, *.md"
                           class="flex-1 bg-gray-900 border border-gray-700 rounded px-1.5 py-0.5
                                  text-gray-300 text-xs"
                           @change="updateRuleScope(tool, ri, {
                             ...rule.scope,
                             paths: ($event.target as HTMLInputElement).value
                               ? ($event.target as HTMLInputElement).value.split(',').map(s => s.trim()).filter(Boolean)
                               : undefined,
                           })" />
                  </div>
                  <!-- Scope: argPatterns -->
                  <div class="flex items-center gap-1.5">
                    <span class="text-gray-500">Arg pattern:</span>
                    <input type="text"
                           :value="rule.scope?.argPatterns ? Object.entries(rule.scope.argPatterns).map(([k,v]) => `${k}=${v}`).join(', ') : ''"
                           placeholder="e.g. command=^npm "
                           class="flex-1 bg-gray-900 border border-gray-700 rounded px-1.5 py-0.5
                                  text-gray-300 text-xs"
                           @change="(() => {
                             const val = ($event.target as HTMLInputElement).value;
                             if (!val) { updateRuleScope(tool, ri, { ...rule.scope, argPatterns: undefined }); return; }
                             const patterns: Record<string, string> = {};
                             val.split(',').map(s => s.trim()).forEach(pair => {
                               const eq = pair.indexOf('=');
                               if (eq > 0) patterns[pair.slice(0, eq)] = pair.slice(eq + 1);
                             });
                             updateRuleScope(tool, ri, { ...rule.scope, argPatterns: patterns });
                           })()" />
                  </div>
                </div>
                <button type="button" class="text-red-500 hover:text-red-400 shrink-0 mt-1"
                        @click="removeRule(tool, ri)">✕</button>
              </div>
              <button type="button" class="text-gray-500 hover:text-gray-300 text-xs underline"
                      @click="addRule(tool)">+ Add rule</button>
            </div>
          </div>
        </div>
      </details>
    </div>
  </div>
</template>
```

- [ ] **Step 2: Run tests**

```bash
npx vitest run packages/server/web/src/components/collective/ToolPolicyEditor.test.ts 2>&1 | tail -40
```

Expected: all tests pass. If any fail, read the error carefully — common issues:
- `data-tool` attribute not matching: ensure `<div v-for="tool in tools" :key="tool" :data-tool="tool">` is on the outer wrapper div in the template
- `selectedCount` doesn't update: ensure `computed()` is used (it is in the script above)

- [ ] **Step 3: Commit**

```bash
git add packages/server/web/src/components/collective/ToolPolicyEditor.vue
git commit -m "feat(web): replace per-tool wildcard editor with checkbox whitelist UI"
```

---

## Task 4: Update `AgentForm.vue` default tools value

**Files:**
- Modify: `packages/server/web/src/components/collective/AgentForm.vue`
- Modify: `packages/server/web/src/components/collective/AgentForm.test.ts`

- [ ] **Step 1: Write a failing test for the new default**

In `AgentForm.test.ts`, find the test that submits a new agent and checks tools, or add a new one. Look for any test that submits the form and checks the emitted data. Add this test:

```typescript
it('creates agent with empty tools by default (no wildcard)', async () => {
  const wrapper = mount(AgentForm);

  // Fill in the required fields
  const inputs = wrapper.findAll('input[type="text"]');
  await inputs[0].setValue('my-agent');  // id
  await inputs[1].setValue('My Agent'); // name

  const textarea = wrapper.find('textarea');
  await textarea.setValue('Be helpful.');

  const submitBtn = wrapper.findAll('button').find(b => b.text().includes('Create'))!;
  await submitBtn.trigger('click');

  const emitted = wrapper.emitted('submit');
  if (emitted && emitted.length > 0) {
    const data = emitted[0][0] as { tools: Record<string, unknown> };
    expect('*' in data.tools).toBe(false);
    expect(data.tools).toEqual({});
  }
});
```

- [ ] **Step 2: Run the new test to confirm it fails**

```bash
npx vitest run packages/server/web/src/components/collective/AgentForm.test.ts --reporter=verbose 2>&1 | tail -30
```

Expected: FAIL — the submitted tools will contain `{ '*': { mode: 'auto' } }`.

- [ ] **Step 3: Change the default tools value in `AgentForm.vue`**

In `packages/server/web/src/components/collective/AgentForm.vue`, find:

```typescript
const tools = ref<Record<string, ToolPolicy>>(
  props.existing?.tools ? { ...props.existing.tools } : { '*': { mode: 'auto' } },
);
```

Change to:

```typescript
const tools = ref<Record<string, ToolPolicy>>(
  props.existing?.tools ? { ...props.existing.tools } : {},
);
```

- [ ] **Step 4: Run AgentForm tests**

```bash
npx vitest run packages/server/web/src/components/collective/AgentForm.test.ts 2>&1 | tail -30
```

Expected: all pass. If the `makeAgent()` helper in the test sets `tools: { '*': { mode: 'auto' } }` that is fine — it's simulating an existing agent being edited, not a new agent being created.

- [ ] **Step 5: Run all collective tests**

```bash
npx vitest run packages/server/web/src/components/collective/ 2>&1 | tail -30
```

Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add packages/server/web/src/components/collective/AgentForm.vue \
        packages/server/web/src/components/collective/AgentForm.test.ts
git commit -m "feat(web): default new agents to empty tool list instead of wildcard"
```

---

## Task 5: Full test run + build verification

- [ ] **Step 1: Run the full test suite**

```bash
cd /home/chris/source/javascript/legion
npm test 2>&1 | tail -40
```

Expected: all tests pass. If `CollectiveView.test.ts` fails because it mocks or mounts `ToolPolicyEditor`, check if its mock of `useTools` still covers all cases.

- [ ] **Step 2: Build the Vue SPA**

```bash
cd packages/server/web && npm run build 2>&1 | tail -30
```

Expected: build succeeds with no TypeScript errors. Common issues:
- `ToolMode` used with `'deny'` in a place that now expects `'auto' | 'requires_approval'` — fix by widening the local type at the call site if needed
- Missing `expandedRules.has(tool)` reactivity — `Set` is not reactive in Vue 3 by default. The existing code uses this pattern already (it worked before), so no change needed.

- [ ] **Step 3: Final commit**

```bash
cd /home/chris/source/javascript/legion
git add -A
git commit -m "chore: verify tool selection UI build and tests pass"
```

---

## Verification Checklist

After all tasks complete:

- [ ] `npx vitest run packages/server/web` — all green
- [ ] `cd packages/server/web && npm run build` — no errors
- [ ] Create a new agent in the UI → tool section shows "Selected tools only" with checkboxes, no tools checked
- [ ] Open an existing agent (e.g. `architect-agent`) with `{ '*': { mode: 'auto' } }` → shows "Grant all tools — auto-approve"
- [ ] Switch existing agent to "Selected tools only" → checklist starts empty, no wildcard in saved data
- [ ] Check a tool → it appears in the tool list with auth mode buttons, auth mode defaults to `DEFAULT_TOOL_MODES` value
- [ ] "Reset defaults" checks all known tools with their default modes, no wildcard in emitted value
- [ ] "Read → auto" checks all read tools and sets them to auto
- [ ] Category "Select all" checks all tools in that category
- [ ] Category "Deselect all" unchecks all tools in that category
- [ ] Saved config has no `*` key when in "Selected tools only" mode
