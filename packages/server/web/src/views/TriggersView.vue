<script setup lang="ts">
import { onMounted } from 'vue';
import { useTriggers } from '../composables/useTriggers.js';
import TriggerList from '../components/triggers/TriggerList.vue';

const { triggers, loading, error, fetchTriggers, setActive, deleteTrigger } = useTriggers();

onMounted(() => {
  void fetchTriggers();
});
</script>

<template>
  <div class="p-6">
    <div class="mb-6 flex items-center justify-between">
      <div>
        <h1 class="text-xl font-semibold text-white">Triggers</h1>
        <p class="text-sm text-gray-400 mt-1">
          Scheduled and event-driven agent invocations. Register triggers using the
          <code class="text-legion-400">register_trigger</code> tool.
        </p>
      </div>
      <button
        class="text-sm px-3 py-1.5 rounded bg-gray-700 hover:bg-gray-600 text-gray-200 transition-colors"
        @click="fetchTriggers"
      >
        Refresh
      </button>
    </div>

    <div v-if="loading" class="text-gray-400 text-sm py-8 text-center">Loading triggers...</div>
    <div v-else-if="error" class="text-red-400 text-sm py-8 text-center">{{ error }}</div>
    <div v-else class="bg-gray-900 rounded-lg border border-gray-800">
      <TriggerList
        :triggers="triggers"
        @toggle-active="setActive"
        @delete="deleteTrigger"
      />
    </div>
  </div>
</template>