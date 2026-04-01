<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useCollective, type Participant, type AgentFormData, type ServiceFormData } from '../composables/useCollective.js';
import { useServices } from '../composables/useServices.js';
import ParticipantCard from '../components/collective/ParticipantCard.vue';
import AgentForm from '../components/collective/AgentForm.vue';
import ServiceForm from '../components/collective/ServiceForm.vue';
import ServiceDetailPanel from '../components/collective/ServiceDetailPanel.vue';

const { participants, loadParticipants, createAgent, createService, updateParticipant, retireParticipant } = useCollective();
const { loadServices, startService, stopService, isRunning, activity } = useServices();

// UI state
const mode = ref<'list' | 'create' | 'createService' | 'edit' | 'editService' | 'detail'>('list');
const editTarget = ref<Participant | undefined>(undefined);
const selectedParticipant = ref<Participant | undefined>(undefined);
const typeFilter = ref<string>('');
const showRetired = ref(false);
const retireConfirm = ref<string | null>(null);
const saving = ref(false);
const error = ref('');

const retireTarget = computed(() => {
  if (!retireConfirm.value) return undefined;
  return participants.value.find(p => p.id === retireConfirm.value);
});
const isServiceRetire = computed(() => retireTarget.value?.type === 'service');

const filteredParticipants = computed(() => {
  return participants.value.filter((p) => {
    if (typeFilter.value && p.type !== typeFilter.value) return false;
    if (!showRetired.value && p.status === 'retired') return false;
    return true;
  });
});

const counts = computed(() => ({
  total: participants.value.length,
  agents: participants.value.filter(p => p.type === 'agent' && p.status === 'active').length,
  users: participants.value.filter(p => p.type === 'user').length,
  services: participants.value.filter(p => p.type === 'service' && p.status === 'active').length,
  retired: participants.value.filter(p => p.status === 'retired').length,
}));

onMounted(() => {
  loadParticipants();
  loadServices();
});

function startCreate() {
  editTarget.value = undefined;
  mode.value = 'create';
  error.value = '';
}

function startEdit(participant: Participant) {
  editTarget.value = participant;
  mode.value = 'edit';
  error.value = '';
}

function startCreateService() {
  editTarget.value = undefined;
  selectedParticipant.value = undefined;
  mode.value = 'createService';
  error.value = '';
}

function startEditService(participant: Participant) {
  editTarget.value = participant;
  selectedParticipant.value = undefined;
  mode.value = 'editService';
  error.value = '';
}

function showDetail(participant: Participant) {
  selectedParticipant.value = participant;
  mode.value = 'detail';
  error.value = '';
}

function cancelForm() {
  mode.value = 'list';
  editTarget.value = undefined;
  selectedParticipant.value = undefined;
  error.value = '';
}

async function handleAgentSubmit(data: AgentFormData) {
  saving.value = true;
  error.value = '';
  try {
    if (mode.value === 'create') {
      await createAgent(data);
    } else {
      await updateParticipant(data.id, data);
    }
    mode.value = 'list';
    editTarget.value = undefined;
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    saving.value = false;
  }
}

async function handleServiceSubmit(data: ServiceFormData) {
  saving.value = true;
  error.value = '';
  try {
    if (mode.value === 'editService') {
      await updateParticipant(data.id, data);
    } else {
      await createService(data);
    }
    mode.value = 'list';
    editTarget.value = undefined;
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    saving.value = false;
  }
}

async function handleStart(id: string) {
  try {
    await startService(id);
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  }
}

async function handleStop(id: string) {
  try {
    await stopService(id);
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  }
}

async function handleRetire(id: string) {
  if (retireConfirm.value !== id) {
    retireConfirm.value = id;
    return;
  }
  try {
    await retireParticipant(id);
    retireConfirm.value = null;
    if (mode.value === 'detail') {
      mode.value = 'list';
      selectedParticipant.value = undefined;
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  }
}
</script>

<template>
  <div class="p-6">
    <!-- Header -->
    <div class="flex items-center justify-between mb-4">
      <div>
        <h2 class="text-xl font-bold">Collective</h2>
        <p class="text-sm text-gray-500 mt-0.5">
          {{ counts.agents }} agent{{ counts.agents !== 1 ? 's' : '' }},
          {{ counts.users }} user{{ counts.users !== 1 ? 's' : '' }},
          {{ counts.services }} service{{ counts.services !== 1 ? 's' : '' }}
          <span v-if="counts.retired"> · {{ counts.retired }} retired</span>
        </p>
      </div>
      <div v-if="mode === 'list'" class="flex items-center gap-2">
        <button
          class="px-4 py-2 bg-legion-600 hover:bg-legion-500 text-white text-sm rounded transition-colors"
          @click="startCreate"
        >New Agent</button>
        <button
          class="px-4 py-2 bg-legion-600 hover:bg-legion-500 text-white text-sm rounded transition-colors"
          @click="startCreateService"
        >New Service</button>
      </div>
    </div>

    <!-- Error banner -->
    <div v-if="error" class="mb-4 p-3 bg-red-900/30 border border-red-800 rounded text-sm text-red-400">
      {{ error }}
      <button class="ml-2 text-red-500 underline text-xs" @click="error = ''">dismiss</button>
    </div>

    <!-- Form (create/edit) -->
    <div v-if="mode === 'create' || mode === 'edit'" class="mb-6">
      <AgentForm
        :existing="editTarget"
        @submit="handleAgentSubmit"
        @cancel="cancelForm"
      />
    </div>

    <div v-if="mode === 'createService' || mode === 'editService'" class="mb-6">
      <ServiceForm
        :existing="editTarget"
        :participants="participants"
        @submit="handleServiceSubmit"
        @cancel="cancelForm"
      />
    </div>

    <div v-if="mode === 'detail' && selectedParticipant" class="mb-6">
      <ServiceDetailPanel
        :participant="selectedParticipant"
        :running="isRunning(selectedParticipant.id)"
        :activity="activity"
        @close="cancelForm"
        @start="handleStart"
        @stop="handleStop"
        @edit="startEditService"
        @remove="handleRetire"
      />
    </div>

    <!-- Filters -->
    <div v-if="mode === 'list'" class="flex items-center gap-3 mb-4">
      <select
        v-model="typeFilter"
        class="bg-gray-800 border border-gray-700 rounded px-2.5 py-1.5 text-sm text-gray-300 focus:outline-none focus:border-gray-600"
      >
        <option value="">All types</option>
        <option value="agent">Agents</option>
        <option value="user">Users</option>
        <option value="mock">Mocks</option>
        <option value="service">Services</option>
      </select>
      <label class="flex items-center gap-1.5 text-sm text-gray-400 cursor-pointer">
        <input v-model="showRetired" type="checkbox" class="accent-legion-500" />
        Show retired
      </label>
    </div>

    <!-- Participant grid -->
    <div v-if="mode === 'list'" class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      <ParticipantCard
        v-for="p in filteredParticipants"
        :key="p.id"
        :participant="p"
        :running="p.type === 'service' ? isRunning(p.id) : undefined"
        @edit="startEdit"
        @retire="handleRetire"
        @detail="showDetail"
        @start="handleStart"
        @stop="handleStop"
      />
    </div>

    <!-- Retire confirmation modal -->
    <div
      v-if="retireConfirm"
      class="fixed inset-0 bg-black/50 flex items-center justify-center z-50"
      @click.self="retireConfirm = null"
    >
      <div class="bg-gray-800 border border-gray-700 rounded-lg p-6 max-w-sm mx-4">
        <h3 class="text-gray-200 font-medium mb-2">{{ isServiceRetire ? 'Remove service?' : 'Retire agent?' }}</h3>
        <p class="text-sm text-gray-400 mb-4">
          This will mark <span class="text-gray-300 font-mono">{{ retireConfirm }}</span> as retired.
          {{ isServiceRetire ? 'Retired services can no longer be started.' : 'Retired agents can no longer be targeted for communication.' }}
        </p>
        <div class="flex justify-end gap-2">
          <button
            class="px-3 py-1.5 bg-gray-700 hover:bg-gray-600 text-gray-300 text-sm rounded transition-colors"
            @click="retireConfirm = null"
          >Cancel</button>
          <button
            class="px-3 py-1.5 bg-red-700 hover:bg-red-600 text-white text-sm rounded transition-colors"
            @click="handleRetire(retireConfirm!)"
          >Retire</button>
        </div>
      </div>
    </div>

    <div v-if="mode === 'list' && filteredParticipants.length === 0" class="text-gray-600 text-sm">
      No participants found.
    </div>
  </div>
</template>
