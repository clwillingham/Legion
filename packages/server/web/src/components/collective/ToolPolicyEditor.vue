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
  if (isSimplePolicy(policy)) {
    const m = policy.mode;
    return (m === 'auto' || m === 'requires_approval') ? m : 'requires_approval';
  }
  // Rules-based: read first rule's mode
  const ruleMode = policy.rules[0]?.mode;
  return (ruleMode === 'auto' || ruleMode === 'requires_approval') ? ruleMode : 'requires_approval';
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
      emitSelected();
    }
  }
}

function addRule(toolName: string) {
  const rules = [...getRules(toolName), { mode: 'requires_approval' as ToolMode }];
  toolModes.value = { ...toolModes.value, [toolName]: { rules } };
  emitSelected();
}

function removeRule(toolName: string, index: number) {
  const existing = getRules(toolName);
  const rules = existing.filter((_, i) => i !== index);
  if (rules.length === 0) {
    const ruleMode = existing[index]?.mode;
    const mode =
      ruleMode === 'auto' || ruleMode === 'requires_approval'
        ? ruleMode
        : (DEFAULT_TOOL_MODES[toolName] ?? 'requires_approval');
    toolModes.value = { ...toolModes.value, [toolName]: { mode } };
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
  if (detected === 'selected') {
    toolModes.value = stripWildcard(val);
  }
}, { deep: true });
</script>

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
            <label class="flex items-center gap-2 py-0.5 cursor-pointer">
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
            </label>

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
