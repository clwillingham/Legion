import { getCurrentInstance, onUnmounted, ref } from 'vue';
import { useApi } from './useApi.js';
import { useWebSocket, type WSMessage } from './useWebSocket.js';

export interface TriggerInfo {
  id: string;
  registeredBy: string;
  type: string;
  config: Record<string, unknown>;
  action: { invokeAgent: string; context: string };
  onError?: {
    notifyParticipant?: string;
    message?: string;
    retry?: { maxAttempts: number; backoffMs: number };
  };
  active: boolean;
}

const triggers = ref<TriggerInfo[]>([]);
const loading = ref(false);
const error = ref<string | null>(null);

export function useTriggers() {
  const api = useApi();
  const { onMessage } = useWebSocket();

  const unsub = onMessage((msg: WSMessage) => {
    if (
      msg.type === 'trigger:fired' ||
      msg.type === 'trigger:error' ||
      msg.type === 'trigger:deactivated'
    ) {
      void fetchTriggers();
    }
  });

  if (getCurrentInstance()) {
    onUnmounted(() => unsub());
  }

  async function fetchTriggers() {
    loading.value = true;
    error.value = null;
    try {
      triggers.value = await api.get<TriggerInfo[]>('/triggers');
    } catch (err) {
      error.value = err instanceof Error ? err.message : String(err);
    } finally {
      loading.value = false;
    }
  }

  async function setActive(id: string, active: boolean) {
    await api.patch(`/triggers/${id}`, { active });
    await fetchTriggers();
  }

  async function deleteTrigger(id: string) {
    await api.del(`/triggers/${id}`);
    triggers.value = triggers.value.filter((trigger) => trigger.id !== id);
  }

  return { triggers, loading, error, fetchTriggers, setActive, deleteTrigger };
}