<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue';
import type { Participant, ServiceFormData } from '../../composables/useCollective.js';
import { useServices } from '../../composables/useServices.js';
import ToolPolicyEditor from './ToolPolicyEditor.vue';
import ApprovalAuthorityEditor from './ApprovalAuthorityEditor.vue';
import type { ToolPolicy, ApprovalAuthority } from '../../composables/useCollective.js';

const props = defineProps<{
  existing?: Participant;
  participants?: Participant[];
}>();

const emit = defineEmits<{
  submit: [data: ServiceFormData];
  cancel: [];
}>();

const isEdit = computed(() => !!props.existing);

const { serviceTypes, loadServices } = useServices();

onMounted(() => loadServices());

// ── Identity ──────────────────────────────────────────────────
const id = ref(props.existing?.id ?? '');
const name = ref(props.existing?.name ?? '');
const description = ref(props.existing?.description ?? '');
const idEdited = ref(false);

// Auto-generate ID from name (skip if user manually edited or in edit mode)
watch(name, (val) => {
  if (!isEdit.value && val && !idEdited.value) {
    id.value = val.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }
});

// ── Service Config ───────────────────────────────────────────
const serviceType = ref(props.existing?.serviceType ?? '');
const autoStart = ref(props.existing?.autoStart ?? true);
const canReceive = ref(props.existing?.canReceive ?? false);
const serviceConfigJson = ref(
  props.existing?.serviceConfig
    ? JSON.stringify(props.existing.serviceConfig, null, 2)
    : '{}',
);

// ── Tool Authorization ──────────────────────────────────────
const tools = ref<Record<string, ToolPolicy>>(props.existing?.tools ?? {});

// ── Approval Authority ──────────────────────────────────────
const approvalAuthority = ref<ApprovalAuthority>(props.existing?.approvalAuthority ?? {});

// ── Submission ──────────────────────────────────────────────
const error = ref('');

function handleSubmit() {
  error.value = '';

  if (!id.value.trim()) {
    error.value = 'ID is required';
    return;
  }
  if (!name.value.trim()) {
    error.value = 'Name is required';
    return;
  }
  if (!serviceType.value) {
    error.value = 'Service type is required';
    return;
  }

  let parsedConfig: Record<string, unknown>;
  try {
    parsedConfig = JSON.parse(serviceConfigJson.value);
    if (typeof parsedConfig !== 'object' || parsedConfig === null || Array.isArray(parsedConfig)) {
      error.value = 'Service config must be valid JSON object';
      return;
    }
  } catch {
    error.value = 'Service config must be valid JSON';
    return;
  }

  const data: ServiceFormData = {
    id: id.value.trim(),
    name: name.value.trim(),
    description: description.value.trim(),
    serviceType: serviceType.value,
    serviceConfig: parsedConfig,
    canReceive: canReceive.value,
    autoStart: autoStart.value,
    tools: tools.value,
    approvalAuthority: approvalAuthority.value,
  };

  emit('submit', data);
}
</script>

<template>
  <div class="bg-gray-800 border border-gray-700 rounded-lg p-6">
    <h3 class="text-lg font-medium text-gray-200 mb-4">{{ isEdit ? 'Edit Service' : 'Create Service' }}</h3>

    <form class="space-y-4" @submit.prevent="handleSubmit">
      <!-- ═══ Service Type ═══ -->
      <div>
        <label class="block text-sm text-gray-400 mb-1">Service Type</label>
        <select
          v-model="serviceType"
          class="w-full bg-gray-900 border border-gray-700 rounded px-3 py-2 text-sm text-gray-200
                 focus:outline-none focus:border-gray-500"
        >
          <option value="" disabled>Select a service type…</option>
          <option
            v-for="st in serviceTypes"
            :key="st.name"
            :value="st.name"
          >{{ st.name }} — {{ st.description }}</option>
        </select>
      </div>

      <!-- ═══ Identity ═══ -->
      <div>
        <label class="block text-sm text-gray-400 mb-1">ID</label>
        <input
          v-model="id"
          type="text"
          placeholder="my-service"
          :disabled="isEdit"
          class="w-full bg-gray-900 border border-gray-700 rounded px-3 py-2 text-sm text-gray-200
                 focus:outline-none focus:border-gray-500 disabled:opacity-50 disabled:cursor-not-allowed"
          @input="idEdited = true"
        />
      </div>

      <div>
        <label class="block text-sm text-gray-400 mb-1">Name</label>
        <input
          v-model="name"
          type="text"
          placeholder="My Service"
          class="w-full bg-gray-900 border border-gray-700 rounded px-3 py-2 text-sm text-gray-200
                 focus:outline-none focus:border-gray-500"
        />
      </div>

      <div>
        <label class="block text-sm text-gray-400 mb-1">Description</label>
        <input
          v-model="description"
          type="text"
          placeholder="What does this service do?"
          class="w-full bg-gray-900 border border-gray-700 rounded px-3 py-2 text-sm text-gray-200
                 focus:outline-none focus:border-gray-500"
        />
      </div>

      <!-- ═══ Toggles ═══ -->
      <div class="flex items-center gap-6">
        <label class="flex items-center gap-2 text-sm text-gray-400 cursor-pointer">
          <input v-model="autoStart" type="checkbox" class="accent-legion-500" />
          Auto-start
        </label>
        <label class="flex items-center gap-2 text-sm text-gray-400 cursor-pointer">
          <input v-model="canReceive" type="checkbox" class="accent-legion-500" />
          Can receive messages
        </label>
      </div>

      <!-- ═══ Service Config ═══ -->
      <div>
        <label class="block text-sm text-gray-400 mb-1">Service Config (JSON)</label>
        <textarea
          v-model="serviceConfigJson"
          rows="4"
          placeholder="{}"
          class="w-full bg-gray-900 border border-gray-700 rounded px-3 py-2 text-sm text-gray-200
                 font-mono resize-y focus:outline-none focus:border-gray-500"
        ></textarea>
      </div>

      <!-- ═══ Tool Authorization ═══ -->
      <details>
        <summary class="text-sm font-medium text-gray-300 cursor-pointer select-none py-1
                        hover:text-gray-200">
          Tool Authorization
        </summary>
        <div class="mt-2">
          <ToolPolicyEditor v-model="tools" />
        </div>
      </details>

      <!-- ═══ Approval Authority ═══ -->
      <details>
        <summary class="text-sm font-medium text-gray-300 cursor-pointer select-none py-1
                        hover:text-gray-200">
          Approval Authority
        </summary>
        <div class="mt-2">
          <ApprovalAuthorityEditor
            v-model="approvalAuthority"
            :participants="participants ?? []"
          />
        </div>
      </details>

      <!-- Error -->
      <div v-if="error" class="text-sm text-red-400">{{ error }}</div>

      <!-- Actions -->
      <div class="flex items-center gap-3 pt-2">
        <button
          type="submit"
          class="px-4 py-2 bg-legion-600 hover:bg-legion-500 text-white text-sm rounded transition-colors"
        >{{ isEdit ? 'Save Changes' : 'Create Service' }}</button>
        <button
          type="button"
          class="px-4 py-2 bg-gray-700 hover:bg-gray-600 text-gray-300 text-sm rounded transition-colors"
          @click="emit('cancel')"
        >Cancel</button>
      </div>
    </form>
  </div>
</template>
