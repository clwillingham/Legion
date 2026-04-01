<script setup lang="ts">
import { computed } from 'vue';
import type { Participant } from '../../composables/useCollective.js';
import type { ServiceActivity } from '../../composables/useServices.js';

const props = defineProps<{
  participant: Participant;
  running: boolean;
  activity: ServiceActivity[];
}>();

const emit = defineEmits<{
  close: [];
  start: [id: string];
  stop: [id: string];
  edit: [participant: Participant];
  remove: [id: string];
}>();

const filteredActivity = computed(() =>
  props.activity.filter(a => a.serviceId === props.participant.id),
);

const configJson = computed(() => {
  try {
    return JSON.stringify(props.participant.serviceConfig ?? {}, null, 2);
  } catch {
    return '{}';
  }
});
</script>

<template>
  <div class="bg-gray-800 border border-gray-700 rounded-lg p-6">
    <!-- Header -->
    <div class="flex items-center justify-between mb-4">
      <div class="flex items-center gap-3">
        <button
          class="text-gray-400 hover:text-gray-200 transition-colors"
          @click="emit('close')"
        >← Back</button>
        <h3 class="text-lg font-medium text-gray-200">{{ participant.name }}</h3>
        <span class="text-xs px-1.5 py-0.5 rounded bg-blue-900/50 text-blue-400">{{ participant.serviceType }}</span>
        <span
          v-if="running"
          class="text-xs px-2 py-0.5 rounded-full bg-green-900 text-green-400 flex items-center gap-1"
        ><span class="w-1.5 h-1.5 rounded-full bg-green-400 inline-block"></span> Running</span>
        <span
          v-else
          class="text-xs px-2 py-0.5 rounded-full bg-gray-700 text-gray-400 flex items-center gap-1"
        ><span class="w-1.5 h-1.5 rounded-full bg-gray-500 inline-block"></span> Stopped</span>
      </div>

      <!-- Controls -->
      <div class="flex items-center gap-2">
        <button
          class="px-4 py-2 bg-gray-700 hover:bg-gray-600 text-gray-300 text-sm rounded transition-colors"
          @click="emit('edit', participant)"
        >Edit</button>
        <button
          v-if="!running"
          class="px-4 py-2 bg-green-700 hover:bg-green-600 text-white text-sm rounded transition-colors"
          @click="emit('start', participant.id)"
        >Start</button>
        <button
          v-else
          class="px-4 py-2 bg-red-700 hover:bg-red-600 text-white text-sm rounded transition-colors"
          @click="emit('stop', participant.id)"
        >Stop</button>
        <button
          class="px-4 py-2 bg-red-900/50 hover:bg-red-800 text-red-400 text-sm rounded transition-colors"
          @click="emit('remove', participant.id)"
        >Remove</button>
      </div>
    </div>

    <!-- Info -->
    <div class="grid grid-cols-2 gap-4 mb-4">
      <div>
        <span class="text-xs text-gray-600">ID</span>
        <p class="text-sm font-mono text-gray-400">{{ participant.id }}</p>
      </div>
      <div>
        <span class="text-xs text-gray-600">Service Type</span>
        <p class="text-sm text-gray-400">{{ participant.serviceType }}</p>
      </div>
      <div>
        <span class="text-xs text-gray-600">Auto-start</span>
        <p class="text-sm text-gray-400">{{ participant.autoStart ? 'Yes' : 'No' }}</p>
      </div>
      <div>
        <span class="text-xs text-gray-600">Can Receive Messages</span>
        <p class="text-sm text-gray-400">{{ participant.canReceive ? 'Yes' : 'No' }}</p>
      </div>
    </div>

    <p v-if="participant.description" class="text-sm text-gray-400 mb-4">{{ participant.description }}</p>

    <!-- Config -->
    <details open class="mb-4">
      <summary class="text-sm font-medium text-gray-300 cursor-pointer select-none py-1 hover:text-gray-200">
        Service Config
      </summary>
      <pre class="mt-2 bg-gray-900 border border-gray-700 rounded p-3 text-xs text-gray-400 font-mono overflow-x-auto">{{ configJson }}</pre>
    </details>

    <!-- Activity Log -->
    <details open>
      <summary class="text-sm font-medium text-gray-300 cursor-pointer select-none py-1 hover:text-gray-200">
        Activity Log ({{ filteredActivity.length }})
      </summary>
      <div class="mt-2 max-h-64 overflow-y-auto space-y-1">
        <div
          v-for="(entry, idx) in filteredActivity"
          :key="idx"
          class="flex items-start gap-2 text-xs py-1 border-b border-gray-700/50"
        >
          <span class="text-gray-600 shrink-0 w-32">{{ new Date(entry.timestamp).toLocaleString() }}</span>
          <span
            class="shrink-0 px-1.5 py-0.5 rounded"
            :class="{
              'bg-green-900/50 text-green-400': entry.type === 'service:started',
              'bg-gray-700 text-gray-400': entry.type === 'service:stopped',
              'bg-red-900/50 text-red-400': entry.type === 'service:error',
              'bg-blue-900/50 text-blue-400': entry.type === 'service:message:sent',
            }"
          >{{ entry.type.replace('service:', '') }}</span>
          <span class="text-gray-400">{{ entry.detail }}</span>
        </div>
        <div v-if="filteredActivity.length === 0" class="text-xs text-gray-600 py-2">
          No activity recorded yet.
        </div>
      </div>
    </details>
  </div>
</template>
