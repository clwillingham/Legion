import { ref } from 'vue';
import { useApi } from './useApi.js';
import { useWebSocket, type WSMessage } from './useWebSocket.js';

export interface RunningServiceInfo {
  id: string;
  serviceType: string;
  name: string;
  startedAt: string;
}

export interface ServiceTypeInfo {
  name: string;
  description: string;
  canReceive: boolean;
}

export interface ServiceActivity {
  type: string;
  serviceId: string;
  timestamp: string;
  detail: string;
}

const MAX_ACTIVITY = 100;

const runningServices = ref<Map<string, RunningServiceInfo>>(new Map());
const serviceTypes = ref<ServiceTypeInfo[]>([]);
const activity = ref<ServiceActivity[]>([]);
let handlerRegistered = false;

function pushActivity(entry: ServiceActivity) {
  activity.value = [entry, ...activity.value].slice(0, MAX_ACTIVITY);
}

function registerHandler(onMessage: (handler: (msg: WSMessage) => void) => () => void) {
  if (handlerRegistered) return;
  handlerRegistered = true;

  onMessage((msg: WSMessage) => {
    const data = msg.data;
    if (!data) return;

    if (msg.type === 'service:started') {
      const info: RunningServiceInfo = {
        id: data.serviceId as string,
        serviceType: data.serviceType as string,
        name: data.name as string,
        startedAt: data.startedAt as string,
      };
      runningServices.value = new Map(runningServices.value).set(info.id, info);
      pushActivity({
        type: 'service:started',
        serviceId: info.id,
        timestamp: msg.timestamp,
        detail: `Service ${info.name} started`,
      });
    } else if (msg.type === 'service:stopped') {
      const id = data.serviceId as string;
      const next = new Map(runningServices.value);
      next.delete(id);
      runningServices.value = next;
      pushActivity({
        type: 'service:stopped',
        serviceId: id,
        timestamp: msg.timestamp,
        detail: `Service ${id} stopped`,
      });
    } else if (msg.type === 'service:error') {
      pushActivity({
        type: 'service:error',
        serviceId: data.serviceId as string,
        timestamp: msg.timestamp,
        detail: (data.error as string) ?? 'Unknown error',
      });
    } else if (msg.type === 'service:message:sent') {
      pushActivity({
        type: 'service:message:sent',
        serviceId: data.serviceId as string,
        timestamp: msg.timestamp,
        detail: `Message sent by service`,
      });
    }
  });
}

export function useServices() {
  const api = useApi();
  const { onMessage } = useWebSocket();

  registerHandler(onMessage);

  async function loadServices(): Promise<void> {
    const result = await api.get<{ running: RunningServiceInfo[]; types: ServiceTypeInfo[] }>(
      '/services',
    );
    const map = new Map<string, RunningServiceInfo>();
    for (const r of result.running) {
      map.set(r.id, r);
    }
    runningServices.value = map;
    serviceTypes.value = result.types;
  }

  async function startService(id: string): Promise<void> {
    await api.post(`/services/${id}/start`);
  }

  async function stopService(id: string): Promise<void> {
    await api.post(`/services/${id}/stop`);
  }

  function isRunning(id: string): boolean {
    return runningServices.value.has(id);
  }

  return {
    runningServices,
    serviceTypes,
    activity,
    loadServices,
    startService,
    stopService,
    isRunning,
  };
}
