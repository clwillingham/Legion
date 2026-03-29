<script setup lang="ts">
import type { TriggerInfo } from '../../composables/useTriggers.js';

defineProps<{
  triggers: TriggerInfo[];
}>();

const emit = defineEmits<{
  'toggle-active': [id: string, newActive: boolean];
  delete: [id: string];
}>();

function configSummary(trigger: TriggerInfo): string {
  if (trigger.type === 'cron') return `cron: ${String(trigger.config.cron ?? '')}`;
  if (trigger.type === 'delay') return `delay: ${String(trigger.config.ms ?? '')}ms`;
  if (trigger.type === 'inbox_message') return `file: ${String(trigger.config.filePath ?? '')}`;
  return JSON.stringify(trigger.config);
}
</script>

<template>
  <div class="overflow-x-auto">
    <table v-if="triggers.length > 0" class="w-full text-sm text-left">
      <thead class="text-xs text-gray-400 uppercase bg-gray-800">
        <tr>
          <th class="px-4 py-3">Type</th>
          <th class="px-4 py-3">Config</th>
          <th class="px-4 py-3">Target Agent</th>
          <th class="px-4 py-3">Status</th>
          <th class="px-4 py-3">Actions</th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="trigger in triggers"
          :key="trigger.id"
          data-testid="trigger-row"
          class="border-b border-gray-800 hover:bg-gray-800/40"
        >
          <td class="px-4 py-3 font-mono text-legion-400">{{ trigger.type }}</td>
          <td class="px-4 py-3 text-gray-300 font-mono text-xs">{{ configSummary(trigger) }}</td>
          <td class="px-4 py-3 text-gray-300">{{ trigger.action.invokeAgent }}</td>
          <td class="px-4 py-3">
            <span
              :class="trigger.active
                ? 'bg-green-900/40 text-green-400 border border-green-700'
                : 'bg-gray-700/40 text-gray-400 border border-gray-600'"
              class="px-2 py-0.5 rounded-full text-xs font-medium"
            >
              {{ trigger.active ? 'Active' : 'Inactive' }}
            </span>
          </td>
          <td class="px-4 py-3 flex gap-2">
            <button
              data-testid="toggle-active"
              class="text-xs px-2 py-1 rounded bg-gray-700 hover:bg-gray-600 text-gray-200 transition-colors"
              @click="emit('toggle-active', trigger.id, !trigger.active)"
            >
              {{ trigger.active ? 'Deactivate' : 'Activate' }}
            </button>
            <button
              data-testid="delete-trigger"
              class="text-xs px-2 py-1 rounded bg-red-900/40 hover:bg-red-800 text-red-400 transition-colors"
              @click="emit('delete', trigger.id)"
            >
              Delete
            </button>
          </td>
        </tr>
      </tbody>
    </table>
    <div v-else class="py-12 text-center text-gray-500">
      No triggers registered. Use the <code class="text-legion-400">register_trigger</code> tool to add one.
    </div>
  </div>
</template>