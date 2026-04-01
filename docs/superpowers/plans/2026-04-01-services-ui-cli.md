# Services UI & CLI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Update the web UI and CLI to support services as first-class participants alongside agents/users/mocks, and remove dead trigger UI code.

**Architecture:** Extend the existing Collective page, `ParticipantCard`, and `useCollective` composable to handle `type: 'service'` participants. Add a new `useServices` composable for runtime state (running/stopped, start/stop, WebSocket events). Create `ServiceForm` and `ServiceDetailPanel` components. Update server routes and CLI commands.

**Tech Stack:** Vue 3 (`<script setup>`), Tailwind, Vitest + `@vue/test-utils`, Fastify, Commander.js + `@inquirer/prompts`

---

## File Structure

### Files to Delete
- `packages/server/web/src/views/TriggersView.vue` — dead view calling non-existent `/triggers` endpoint
- `packages/server/web/src/components/triggers/TriggerList.vue` — dead trigger table component
- `packages/server/web/src/components/triggers/TriggerList.test.ts` — tests for dead component
- `packages/server/web/src/composables/useTriggers.ts` — dead composable calling non-existent `/triggers` endpoint
- `packages/server/web/src/composables/useTriggers.test.ts` — tests for dead composable

### Files to Modify
- `packages/server/web/src/router/index.ts` — remove `/triggers` route + import
- `packages/server/web/src/components/layout/Sidebar.vue` — remove "Triggers" nav link
- `packages/server/web/src/composables/useCollective.ts` — add `'service'` type, service fields, `ServiceFormData`, `createService()`
- `packages/server/web/src/views/CollectiveView.vue` — add service mode/filter/counts/buttons, integrate ServiceForm + ServiceDetailPanel
- `packages/server/web/src/components/collective/ParticipantCard.vue` — add `running` prop, service rendering branch, new emits
- `packages/server/web/src/views/CollectiveView.test.ts` — add service-related tests
- `packages/server/web/src/components/collective/ParticipantCard.test.ts` — add service-related tests
- `packages/server/src/routes/collective.ts` — add `'service'` to type filter
- `packages/server/src/routes/services.ts` — fix `(workspace as any)` hack
- `packages/cli/src/commands/collective.ts` — add service choice to `add`, service display to `list`

### Files to Create
- `packages/server/web/src/composables/useServices.ts` — service runtime state composable
- `packages/server/web/src/composables/useServices.test.ts` — tests
- `packages/server/web/src/components/collective/ServiceForm.vue` — service creation form
- `packages/server/web/src/components/collective/ServiceForm.test.ts` — tests
- `packages/server/web/src/components/collective/ServiceDetailPanel.vue` — service detail panel
- `packages/server/web/src/components/collective/ServiceDetailPanel.test.ts` — tests

---

## Task 1: Remove Dead Trigger Files and References

**Files:**
- Delete: `packages/server/web/src/views/TriggersView.vue`
- Delete: `packages/server/web/src/components/triggers/TriggerList.vue`
- Delete: `packages/server/web/src/components/triggers/TriggerList.test.ts`
- Delete: `packages/server/web/src/composables/useTriggers.ts`
- Delete: `packages/server/web/src/composables/useTriggers.test.ts`
- Modify: `packages/server/web/src/router/index.ts`
- Modify: `packages/server/web/src/components/layout/Sidebar.vue`

- [ ] **Step 1: Delete the dead trigger files**

```bash
rm packages/server/web/src/views/TriggersView.vue
rm packages/server/web/src/components/triggers/TriggerList.vue
rm packages/server/web/src/components/triggers/TriggerList.test.ts
rm packages/server/web/src/composables/useTriggers.ts
rm packages/server/web/src/composables/useTriggers.test.ts
rmdir packages/server/web/src/components/triggers
```

- [ ] **Step 2: Remove trigger route from router**

In `packages/server/web/src/router/index.ts`, remove the TriggersView import and route:

**Remove** the import line:
```typescript
const TriggersView = () => import('../views/TriggersView.vue');
```

**Remove** the route:
```typescript
    { path: '/triggers', component: TriggersView },
```

The file should look like:
```typescript
import { createRouter, createWebHistory } from 'vue-router';

const ChatView = () => import('../views/ChatView.vue');
const CollectiveView = () => import('../views/CollectiveView.vue');
const SessionsView = () => import('../views/SessionsView.vue');
const ProcessesView = () => import('../views/ProcessesView.vue');
const FilesView = () => import('../views/FilesView.vue');
const ConfigView = () => import('../views/ConfigView.vue');

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', redirect: '/chat' },
    { path: '/chat', component: ChatView },
    { path: '/chat/:conversationId', component: ChatView },
    { path: '/collective', component: CollectiveView },
    { path: '/sessions', component: SessionsView },
    { path: '/processes', component: ProcessesView },
    { path: '/files', component: FilesView },
    { path: '/files/:path(.*)', component: FilesView },
    { path: '/config', component: ConfigView },
  ],
});
```

- [ ] **Step 3: Remove trigger nav link from Sidebar**

In `packages/server/web/src/components/layout/Sidebar.vue`, remove the triggers entry from the `links` array:

```typescript
  { path: '/triggers', label: 'Triggers', icon: '⏰' },
```

The links array should be:
```typescript
const links = [
  { path: '/chat', label: 'Chat', icon: '💬' },
  { path: '/collective', label: 'Collective', icon: '👥' },
  { path: '/sessions', label: 'Sessions', icon: '📋' },
  { path: '/processes', label: 'Processes', icon: '⚙️' },
  { path: '/files', label: 'Files', icon: '📁' },
  { path: '/config', label: 'Config', icon: '🔧' },
];
```

- [ ] **Step 4: Verify the web app builds**

```bash
cd packages/server/web && npx vue-tsc --noEmit && cd ../../..
```

Expected: No errors (the dead files referenced no live code).

- [ ] **Step 5: Run existing tests to confirm nothing breaks**

```bash
npm test
```

Expected: All tests pass. No tests depended on the dead trigger files.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "chore: remove dead trigger UI files and references"
```

---

## Task 2: Update `useCollective` — Service Type and Form Data

**Files:**
- Modify: `packages/server/web/src/composables/useCollective.ts`

- [ ] **Step 1: Add `'service'` to Participant type and add service fields**

In `packages/server/web/src/composables/useCollective.ts`, update the `Participant` interface.

Change the `type` field from:
```typescript
  type: 'agent' | 'user' | 'mock';
```
to:
```typescript
  type: 'agent' | 'user' | 'mock' | 'service';
```

Add service-specific optional fields after the existing `medium?` field:
```typescript
  serviceType?: string;
  serviceConfig?: Record<string, unknown>;
  canReceive?: boolean;
  autoStart?: boolean;
  sessionName?: string;
```

- [ ] **Step 2: Add `ServiceFormData` interface**

After the existing `AgentFormData` interface, add:

```typescript
export interface ServiceFormData {
  id: string;
  name: string;
  description: string;
  serviceType: string;
  serviceConfig: Record<string, unknown>;
  canReceive: boolean;
  autoStart: boolean;
  tools: Record<string, ToolPolicy>;
  approvalAuthority?: ApprovalAuthority;
}
```

- [ ] **Step 3: Add `createService` method to the composable**

Inside the `useCollective()` function, after the `createAgent` method, add:

```typescript
  async function createService(data: ServiceFormData): Promise<Participant> {
    const config = {
      ...data,
      type: 'service' as const,
      status: 'active' as const,
    };
    const result = await api.post<Participant>('/collective/participants', config);
    await loadParticipants();
    return result;
  }
```

Update the return statement to include `createService`:
```typescript
  return {
    participants,
    loadParticipants,
    getParticipant,
    createAgent,
    createService,
    updateParticipant,
    retireParticipant,
  };
```

- [ ] **Step 4: Verify the web app type-checks**

```bash
cd packages/server/web && npx vue-tsc --noEmit && cd ../../..
```

Expected: Clean.

- [ ] **Step 5: Commit**

```bash
git add packages/server/web/src/composables/useCollective.ts
git commit -m "feat(web): add service type support to useCollective"
```

---

## Task 3: Create `useServices` Composable — Tests First

**Files:**
- Create: `packages/server/web/src/composables/useServices.test.ts`
- Create: `packages/server/web/src/composables/useServices.ts`

- [ ] **Step 1: Write the failing tests**

Create `packages/server/web/src/composables/useServices.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';

const getMock = vi.fn();
const postMock = vi.fn();
const onMessageMock = vi.fn().mockReturnValue(() => {});

vi.mock('./useApi.js', () => ({
  useApi: () => ({
    get: getMock,
    post: postMock,
  }),
}));

vi.mock('./useWebSocket.js', () => ({
  useWebSocket: () => ({
    onMessage: onMessageMock,
  }),
}));

describe('useServices', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    getMock.mockResolvedValue({
      running: [
        { id: 'cron-1', serviceType: 'cron', name: 'Cron Service', startedAt: '2025-01-01T00:00:00Z' },
      ],
      types: [
        { name: 'cron', description: 'Cron jobs', canReceive: false },
      ],
    });
    postMock.mockResolvedValue({ id: 'cron-1', started: true });
  });

  it('loadServices populates running services and types', async () => {
    const { useServices } = await import('./useServices.js');
    const { runningServices, serviceTypes, loadServices } = useServices();

    await loadServices();

    expect(getMock).toHaveBeenCalledWith('/services');
    expect(runningServices.value.size).toBe(1);
    expect(runningServices.value.get('cron-1')).toMatchObject({ serviceType: 'cron' });
    expect(serviceTypes.value).toHaveLength(1);
    expect(serviceTypes.value[0].name).toBe('cron');
  });

  it('startService calls POST /services/:id/start', async () => {
    const { useServices } = await import('./useServices.js');
    const { startService } = useServices();

    await startService('cron-1');

    expect(postMock).toHaveBeenCalledWith('/services/cron-1/start');
  });

  it('stopService calls POST /services/:id/stop', async () => {
    const { useServices } = await import('./useServices.js');
    const { stopService } = useServices();

    await stopService('cron-1');

    expect(postMock).toHaveBeenCalledWith('/services/cron-1/stop');
  });

  it('isRunning returns true for running services', async () => {
    const { useServices } = await import('./useServices.js');
    const { loadServices, isRunning } = useServices();

    await loadServices();

    expect(isRunning('cron-1')).toBe(true);
    expect(isRunning('not-running')).toBe(false);
  });

  it('handles service:started WebSocket event', async () => {
    const { useServices } = await import('./useServices.js');
    const { runningServices, activity } = useServices();

    // Get the handler that was registered with onMessage
    const handler = onMessageMock.mock.calls[0][0];

    handler({
      type: 'service:started',
      data: { serviceId: 'web-1', serviceType: 'webhook', name: 'Webhook', startedAt: '2025-01-01T00:00:00Z' },
      timestamp: '2025-01-01T00:00:00Z',
    });

    expect(runningServices.value.has('web-1')).toBe(true);
    expect(activity.value).toHaveLength(1);
    expect(activity.value[0].type).toBe('service:started');
  });

  it('handles service:stopped WebSocket event', async () => {
    const { useServices } = await import('./useServices.js');
    const { runningServices, activity } = useServices();

    // Add a running service first
    const handler = onMessageMock.mock.calls[0][0];
    handler({
      type: 'service:started',
      data: { serviceId: 'web-1', serviceType: 'webhook', name: 'Webhook', startedAt: '2025-01-01T00:00:00Z' },
      timestamp: '2025-01-01T00:00:00Z',
    });
    expect(runningServices.value.has('web-1')).toBe(true);

    handler({
      type: 'service:stopped',
      data: { serviceId: 'web-1' },
      timestamp: '2025-01-01T00:00:01Z',
    });

    expect(runningServices.value.has('web-1')).toBe(false);
    expect(activity.value).toHaveLength(2);
  });

  it('handles service:error WebSocket event', async () => {
    const { useServices } = await import('./useServices.js');
    const { activity } = useServices();

    const handler = onMessageMock.mock.calls[0][0];
    handler({
      type: 'service:error',
      data: { serviceId: 'cron-1', error: 'connection failed' },
      timestamp: '2025-01-01T00:00:00Z',
    });

    expect(activity.value).toHaveLength(1);
    expect(activity.value[0].type).toBe('service:error');
    expect(activity.value[0].detail).toBe('connection failed');
  });

  it('caps activity at 100 entries', async () => {
    const { useServices } = await import('./useServices.js');
    const { activity } = useServices();

    const handler = onMessageMock.mock.calls[0][0];
    for (let i = 0; i < 110; i++) {
      handler({
        type: 'service:error',
        data: { serviceId: 'cron-1', error: `error ${i}` },
        timestamp: new Date(i * 1000).toISOString(),
      });
    }

    expect(activity.value.length).toBe(100);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
npx vitest run packages/server/web/src/composables/useServices.test.ts
```

Expected: FAIL — `useServices` module not found.

- [ ] **Step 3: Implement `useServices` composable**

Create `packages/server/web/src/composables/useServices.ts`:

```typescript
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

export function useServices() {
  const api = useApi();
  const { onMessage } = useWebSocket();

  onMessage((msg: WSMessage) => {
    const data = msg.data as Record<string, unknown> | undefined;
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
        timestamp: msg.timestamp as string,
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
        timestamp: msg.timestamp as string,
        detail: `Service ${id} stopped`,
      });
    } else if (msg.type === 'service:error') {
      pushActivity({
        type: 'service:error',
        serviceId: data.serviceId as string,
        timestamp: msg.timestamp as string,
        detail: (data.error as string) ?? 'Unknown error',
      });
    } else if (msg.type === 'service:message:sent') {
      pushActivity({
        type: 'service:message:sent',
        serviceId: data.serviceId as string,
        timestamp: msg.timestamp as string,
        detail: `Message sent by service`,
      });
    }
  });

  function pushActivity(entry: ServiceActivity) {
    activity.value = [entry, ...activity.value].slice(0, MAX_ACTIVITY);
  }

  async function loadServices(): Promise<void> {
    const result = await api.get<{ running: RunningServiceInfo[]; types: ServiceTypeInfo[] }>('/services');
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
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
npx vitest run packages/server/web/src/composables/useServices.test.ts
```

Expected: All 8 tests pass.

- [ ] **Step 5: Commit**

```bash
git add packages/server/web/src/composables/useServices.ts packages/server/web/src/composables/useServices.test.ts
git commit -m "feat(web): add useServices composable for service runtime state"
```

---

## Task 4: Update `ParticipantCard` — Tests First

**Files:**
- Modify: `packages/server/web/src/components/collective/ParticipantCard.test.ts`
- Modify: `packages/server/web/src/components/collective/ParticipantCard.vue`

- [ ] **Step 1: Add service tests to ParticipantCard.test.ts**

In `packages/server/web/src/components/collective/ParticipantCard.test.ts`, update the `makeParticipant` helper to support the expanded `Participant` type (the existing `type: 'agent'` default is fine). Add the following tests at the end of the `describe('ParticipantCard', ...)` block:

```typescript
  it('renders service type pill for service participants', () => {
    const wrapper = mount(ParticipantCard, {
      props: {
        participant: makeParticipant({
          type: 'service',
          name: 'Cron Service',
          serviceType: 'cron',
          model: undefined,
          systemPrompt: undefined,
          tools: {},
        }),
      },
    });
    expect(wrapper.text()).toContain('cron');
  });

  it('shows running status when running prop is true', () => {
    const wrapper = mount(ParticipantCard, {
      props: {
        participant: makeParticipant({
          type: 'service',
          serviceType: 'cron',
          model: undefined,
          tools: {},
        }),
        running: true,
      },
    });
    expect(wrapper.text()).toContain('Running');
  });

  it('shows stopped status when running prop is false', () => {
    const wrapper = mount(ParticipantCard, {
      props: {
        participant: makeParticipant({
          type: 'service',
          serviceType: 'cron',
          model: undefined,
          tools: {},
        }),
        running: false,
      },
    });
    expect(wrapper.text()).toContain('Stopped');
  });

  it('shows Start button when service is stopped', () => {
    const wrapper = mount(ParticipantCard, {
      props: {
        participant: makeParticipant({
          type: 'service',
          serviceType: 'cron',
          model: undefined,
          tools: {},
        }),
        running: false,
      },
    });
    expect(wrapper.findAll('button').some(b => b.text() === 'Start')).toBe(true);
  });

  it('shows Stop button when service is running', () => {
    const wrapper = mount(ParticipantCard, {
      props: {
        participant: makeParticipant({
          type: 'service',
          serviceType: 'cron',
          model: undefined,
          tools: {},
        }),
        running: true,
      },
    });
    expect(wrapper.findAll('button').some(b => b.text() === 'Stop')).toBe(true);
  });

  it('emits start event when Start clicked', async () => {
    const wrapper = mount(ParticipantCard, {
      props: {
        participant: makeParticipant({
          id: 'svc-1',
          type: 'service',
          serviceType: 'cron',
          model: undefined,
          tools: {},
        }),
        running: false,
      },
    });
    const btn = wrapper.findAll('button').find(b => b.text() === 'Start')!;
    await btn.trigger('click');
    expect(wrapper.emitted('start')).toBeTruthy();
    expect(wrapper.emitted('start')![0]).toEqual(['svc-1']);
  });

  it('emits stop event when Stop clicked', async () => {
    const wrapper = mount(ParticipantCard, {
      props: {
        participant: makeParticipant({
          id: 'svc-1',
          type: 'service',
          serviceType: 'cron',
          model: undefined,
          tools: {},
        }),
        running: true,
      },
    });
    const btn = wrapper.findAll('button').find(b => b.text() === 'Stop')!;
    await btn.trigger('click');
    expect(wrapper.emitted('stop')).toBeTruthy();
    expect(wrapper.emitted('stop')![0]).toEqual(['svc-1']);
  });

  it('emits detail when service card body clicked', async () => {
    const p = makeParticipant({
      type: 'service',
      serviceType: 'cron',
      model: undefined,
      tools: {},
    });
    const wrapper = mount(ParticipantCard, {
      props: { participant: p, running: false },
    });
    await wrapper.find('[data-testid="card-body"]').trigger('click');
    expect(wrapper.emitted('detail')).toBeTruthy();
    expect(wrapper.emitted('detail')![0]).toEqual([p]);
  });

  it('hides Edit/Retire buttons for service participants', () => {
    const wrapper = mount(ParticipantCard, {
      props: {
        participant: makeParticipant({
          type: 'service',
          serviceType: 'cron',
          model: undefined,
          tools: {},
        }),
        running: false,
      },
    });
    const buttons = wrapper.findAll('button');
    expect(buttons.some(b => b.text() === 'Edit')).toBe(false);
    expect(buttons.some(b => b.text() === 'Retire')).toBe(false);
  });
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
npx vitest run packages/server/web/src/components/collective/ParticipantCard.test.ts
```

Expected: New tests FAIL (missing `running` prop, missing service rendering, missing emits).

- [ ] **Step 3: Update ParticipantCard.vue**

Replace the full `packages/server/web/src/components/collective/ParticipantCard.vue` with:

```vue
<script setup lang="ts">
import { computed } from 'vue';
import type { Participant } from '../../composables/useCollective.js';
import { isSimplePolicy } from '../../composables/useCollective.js';

const props = defineProps<{
  participant: Participant;
  running?: boolean;
}>();

const emit = defineEmits<{
  edit: [participant: Participant];
  retire: [id: string];
  detail: [participant: Participant];
  start: [id: string];
  stop: [id: string];
}>();

const isAgent = computed(() => props.participant.type === 'agent');
const isService = computed(() => props.participant.type === 'service');
const isRetired = computed(() => props.participant.status === 'retired');

const toolSummary = computed(() => {
  const tools = props.participant.tools;
  const entries = Object.entries(tools);
  if (entries.length === 0) return 'No tools';
  // Check for wildcard
  if ('*' in tools) {
    const wc = tools['*'];
    const label = isSimplePolicy(wc) ? wc.mode : 'rules';
    return `All tools (${entries.length > 1 ? entries.length - 1 + ' overrides' : label})`;
  }
  if (entries.length <= 3) return entries.map(([name]) => name).join(', ');
  return `${entries.length} tools`;
});

function handleCardClick() {
  if (isService.value) {
    emit('detail', props.participant);
  }
}
</script>

<template>
  <div
    class="bg-gray-800 border border-gray-700 rounded-lg p-4 flex flex-col"
    :class="{ 'opacity-60': isRetired, 'cursor-pointer hover:border-gray-600': isService }"
    data-testid="card-body"
    @click="handleCardClick"
  >
    <!-- Header: name + status -->
    <div class="flex items-center justify-between mb-2">
      <h3 class="font-medium text-gray-200 truncate">{{ participant.name }}</h3>
      <!-- Service status: running/stopped -->
      <template v-if="isService">
        <span
          v-if="running"
          class="text-xs px-2 py-0.5 rounded-full shrink-0 ml-2 bg-green-900 text-green-400 flex items-center gap-1"
        ><span class="w-1.5 h-1.5 rounded-full bg-green-400 inline-block"></span> Running</span>
        <span
          v-else
          class="text-xs px-2 py-0.5 rounded-full shrink-0 ml-2 bg-gray-700 text-gray-400 flex items-center gap-1"
        ><span class="w-1.5 h-1.5 rounded-full bg-gray-500 inline-block"></span> Stopped</span>
      </template>
      <!-- Non-service status: active/retired -->
      <span
        v-else
        class="text-xs px-2 py-0.5 rounded-full shrink-0 ml-2"
        :class="participant.status === 'active'
          ? 'bg-green-900 text-green-400'
          : 'bg-red-900 text-red-400'"
      >{{ participant.status }}</span>
    </div>

    <!-- ID + Type -->
    <div class="flex items-center gap-2 mb-2">
      <span class="text-xs font-mono text-gray-500 truncate">{{ participant.id }}</span>
      <span
        class="text-xs px-1.5 py-0.5 rounded bg-gray-700 text-gray-400 shrink-0"
      >{{ participant.type }}</span>
    </div>

    <!-- Description -->
    <p class="text-sm text-gray-400 mb-3 line-clamp-2 flex-1">{{ participant.description }}</p>

    <!-- Agent details -->
    <div v-if="isAgent" class="space-y-1 mb-3">
      <div v-if="participant.model" class="text-xs text-gray-500">
        <span class="text-gray-600">Model:</span>
        {{ participant.model.provider }}/{{ participant.model.model }}
      </div>
      <div class="text-xs text-gray-500">
        <span class="text-gray-600">Tools:</span>
        {{ toolSummary }}
      </div>
    </div>

    <!-- User details -->
    <div v-if="participant.type === 'user' && participant.medium" class="mb-3">
      <div class="text-xs text-gray-500">
        <span class="text-gray-600">Medium:</span>
        {{ participant.medium.type }}
      </div>
    </div>

    <!-- Service details -->
    <div v-if="isService" class="space-y-1 mb-3">
      <div class="text-xs text-gray-500">
        <span class="text-gray-600">Type:</span>
        <span class="ml-1 px-1.5 py-0.5 rounded bg-blue-900/50 text-blue-400">{{ participant.serviceType }}</span>
      </div>
    </div>

    <!-- Agent actions -->
    <div v-if="isAgent && !isRetired" class="flex items-center gap-2 pt-2 border-t border-gray-700">
      <button
        class="text-xs px-2.5 py-1 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded transition-colors"
        @click.stop="emit('edit', participant)"
      >Edit</button>
      <button
        class="text-xs px-2.5 py-1 bg-red-900/50 hover:bg-red-800 text-red-400 rounded transition-colors"
        @click.stop="emit('retire', participant.id)"
      >Retire</button>
    </div>

    <!-- Service actions -->
    <div v-if="isService && !isRetired" class="flex items-center gap-2 pt-2 border-t border-gray-700">
      <button
        v-if="!running"
        class="text-xs px-2.5 py-1 bg-green-900/50 hover:bg-green-800 text-green-400 rounded transition-colors"
        @click.stop="emit('start', participant.id)"
      >Start</button>
      <button
        v-else
        class="text-xs px-2.5 py-1 bg-red-900/50 hover:bg-red-800 text-red-400 rounded transition-colors"
        @click.stop="emit('stop', participant.id)"
      >Stop</button>
    </div>
  </div>
</template>
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
npx vitest run packages/server/web/src/components/collective/ParticipantCard.test.ts
```

Expected: All tests pass (existing + new).

- [ ] **Step 5: Commit**

```bash
git add packages/server/web/src/components/collective/ParticipantCard.vue packages/server/web/src/components/collective/ParticipantCard.test.ts
git commit -m "feat(web): add service rendering to ParticipantCard"
```

---

## Task 5: Create `ServiceForm` — Tests First

**Files:**
- Create: `packages/server/web/src/components/collective/ServiceForm.test.ts`
- Create: `packages/server/web/src/components/collective/ServiceForm.vue`

- [ ] **Step 1: Write the failing tests**

Create `packages/server/web/src/components/collective/ServiceForm.test.ts`:

```typescript
import { describe, it, expect, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import ServiceForm from './ServiceForm.vue';

vi.mock('../../composables/useServices.js', () => ({
  useServices: () => ({
    serviceTypes: { value: [
      { name: 'cron', description: 'Cron jobs', canReceive: false },
      { name: 'webhook', description: 'Webhook listener', canReceive: true },
    ] },
    loadServices: vi.fn(),
  }),
}));

// Mock useTools — prevent actual API calls from ToolPolicyEditor
vi.mock('../../composables/useTools.js', () => ({
  useTools: () => ({
    list: vi.fn().mockResolvedValue([]),
    execute: vi.fn().mockResolvedValue({ status: 'error', error: 'not available' }),
  }),
}));

describe('ServiceForm', () => {
  it('renders "Create Service" heading', () => {
    const wrapper = mount(ServiceForm);
    expect(wrapper.text()).toContain('Create Service');
  });

  it('renders service type dropdown with options', () => {
    const wrapper = mount(ServiceForm);
    const select = wrapper.find('select');
    expect(select.exists()).toBe(true);
    const options = select.findAll('option');
    const values = options.map(o => (o.element as HTMLOptionElement).value);
    expect(values).toContain('cron');
    expect(values).toContain('webhook');
  });

  it('auto-generates ID from name', async () => {
    const wrapper = mount(ServiceForm);
    const nameInput = wrapper.findAll('input[type="text"]').find(
      i => (i.element as HTMLInputElement).placeholder === 'My Service',
    )!;
    await nameInput.setValue('Cron Daily Reports');

    const idInput = wrapper.findAll('input[type="text"]').find(
      i => (i.element as HTMLInputElement).placeholder === 'my-service',
    )!;
    expect((idInput.element as HTMLInputElement).value).toBe('cron-daily-reports');
  });

  it('validates JSON in serviceConfig textarea', async () => {
    const wrapper = mount(ServiceForm);
    await flushPromises();

    // Fill required fields
    const inputs = wrapper.findAll('input[type="text"]');
    const idInput = inputs.find(i => (i.element as HTMLInputElement).placeholder === 'my-service')!;
    const nameInput = inputs.find(i => (i.element as HTMLInputElement).placeholder === 'My Service')!;
    await idInput.setValue('test-svc');
    await nameInput.setValue('Test Service');

    // Set invalid JSON
    const textarea = wrapper.find('textarea');
    await textarea.setValue('not valid json');

    await wrapper.find('form').trigger('submit');
    expect(wrapper.text()).toContain('Service config must be valid JSON');
  });

  it('emits submit with correct ServiceFormData', async () => {
    const wrapper = mount(ServiceForm);
    await flushPromises();

    const inputs = wrapper.findAll('input[type="text"]');
    const idInput = inputs.find(i => (i.element as HTMLInputElement).placeholder === 'my-service')!;
    const nameInput = inputs.find(i => (i.element as HTMLInputElement).placeholder === 'My Service')!;
    await idInput.setValue('cron-svc');
    await nameInput.setValue('Cron Service');

    // Description
    const descInput = inputs.find(i => (i.element as HTMLInputElement).placeholder === 'What does this service do?')!;
    await descInput.setValue('Runs cron jobs');

    // Service config JSON
    const textarea = wrapper.find('textarea');
    await textarea.setValue('{"cron": "0 9 * * *"}');

    await wrapper.find('form').trigger('submit');

    expect(wrapper.emitted('submit')).toBeTruthy();
    const data = wrapper.emitted('submit')![0][0] as Record<string, unknown>;
    expect(data).toMatchObject({
      id: 'cron-svc',
      name: 'Cron Service',
      description: 'Runs cron jobs',
      serviceConfig: { cron: '0 9 * * *' },
    });
  });

  it('emits cancel when Cancel clicked', async () => {
    const wrapper = mount(ServiceForm);
    const cancelBtn = wrapper.findAll('button').find(b => b.text() === 'Cancel')!;
    await cancelBtn.trigger('click');
    expect(wrapper.emitted('cancel')).toBeTruthy();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
npx vitest run packages/server/web/src/components/collective/ServiceForm.test.ts
```

Expected: FAIL — `ServiceForm.vue` not found.

- [ ] **Step 3: Implement ServiceForm.vue**

Create `packages/server/web/src/components/collective/ServiceForm.vue`:

```vue
<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue';
import type { Participant, ServiceFormData } from '../../composables/useCollective.js';
import { useServices } from '../../composables/useServices.js';
import ToolPolicyEditor from './ToolPolicyEditor.vue';
import ApprovalAuthorityEditor from './ApprovalAuthorityEditor.vue';
import type { ToolPolicy, ApprovalAuthority } from '../../composables/useCollective.js';

const props = defineProps<{
  participants?: Participant[];
}>();

const emit = defineEmits<{
  submit: [data: ServiceFormData];
  cancel: [];
}>();

const { serviceTypes, loadServices } = useServices();

onMounted(() => loadServices());

// ── Identity ──────────────────────────────────────────────────
const id = ref('');
const name = ref('');
const description = ref('');

// Auto-generate ID from name
watch(name, (val) => {
  if (val) {
    id.value = val.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }
});

// ── Service Config ───────────────────────────────────────────
const serviceType = ref('');
const autoStart = ref(true);
const canReceive = ref(false);
const serviceConfigJson = ref('{}');

// ── Tool Authorization ──────────────────────────────────────
const tools = ref<Record<string, ToolPolicy>>({});

// ── Approval Authority ──────────────────────────────────────
const approvalAuthority = ref<ApprovalAuthority>({});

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
    <h3 class="text-lg font-medium text-gray-200 mb-4">Create Service</h3>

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
          class="w-full bg-gray-900 border border-gray-700 rounded px-3 py-2 text-sm text-gray-200
                 focus:outline-none focus:border-gray-500"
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
        >Create Service</button>
        <button
          type="button"
          class="px-4 py-2 bg-gray-700 hover:bg-gray-600 text-gray-300 text-sm rounded transition-colors"
          @click="emit('cancel')"
        >Cancel</button>
      </div>
    </form>
  </div>
</template>
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
npx vitest run packages/server/web/src/components/collective/ServiceForm.test.ts
```

Expected: All 5 tests pass.

- [ ] **Step 5: Commit**

```bash
git add packages/server/web/src/components/collective/ServiceForm.vue packages/server/web/src/components/collective/ServiceForm.test.ts
git commit -m "feat(web): add ServiceForm component"
```

---

## Task 6: Create `ServiceDetailPanel` — Tests First

**Files:**
- Create: `packages/server/web/src/components/collective/ServiceDetailPanel.test.ts`
- Create: `packages/server/web/src/components/collective/ServiceDetailPanel.vue`

- [ ] **Step 1: Write the failing tests**

Create `packages/server/web/src/components/collective/ServiceDetailPanel.test.ts`:

```typescript
import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import ServiceDetailPanel from './ServiceDetailPanel.vue';
import type { Participant } from '../../composables/useCollective.js';
import type { ServiceActivity } from '../../composables/useServices.js';

function makeService(overrides: Partial<Participant> = {}): Participant {
  return {
    id: 'cron-svc',
    type: 'service',
    name: 'Cron Service',
    description: 'Runs cron jobs',
    status: 'active',
    tools: {},
    serviceType: 'cron',
    serviceConfig: { cron: '0 9 * * *' },
    autoStart: true,
    canReceive: false,
    ...overrides,
  };
}

describe('ServiceDetailPanel', () => {
  it('renders service name, type, and status', () => {
    const wrapper = mount(ServiceDetailPanel, {
      props: { participant: makeService(), running: true, activity: [] },
    });
    expect(wrapper.text()).toContain('Cron Service');
    expect(wrapper.text()).toContain('cron');
    expect(wrapper.text()).toContain('Running');
  });

  it('shows Start button when not running', () => {
    const wrapper = mount(ServiceDetailPanel, {
      props: { participant: makeService(), running: false, activity: [] },
    });
    const btns = wrapper.findAll('button');
    expect(btns.some(b => b.text() === 'Start')).toBe(true);
    expect(btns.some(b => b.text() === 'Stop')).toBe(false);
  });

  it('shows Stop button when running', () => {
    const wrapper = mount(ServiceDetailPanel, {
      props: { participant: makeService(), running: true, activity: [] },
    });
    const btns = wrapper.findAll('button');
    expect(btns.some(b => b.text() === 'Stop')).toBe(true);
    expect(btns.some(b => b.text() === 'Start')).toBe(false);
  });

  it('renders activity log entries', () => {
    const activities: ServiceActivity[] = [
      { type: 'service:started', serviceId: 'cron-svc', timestamp: '2025-01-01T00:00:00Z', detail: 'Service started' },
      { type: 'service:error', serviceId: 'cron-svc', timestamp: '2025-01-01T00:01:00Z', detail: 'Connection failed' },
    ];
    const wrapper = mount(ServiceDetailPanel, {
      props: { participant: makeService(), running: true, activity: activities },
    });
    expect(wrapper.text()).toContain('Service started');
    expect(wrapper.text()).toContain('Connection failed');
  });

  it('emits start event', async () => {
    const wrapper = mount(ServiceDetailPanel, {
      props: { participant: makeService(), running: false, activity: [] },
    });
    const btn = wrapper.findAll('button').find(b => b.text() === 'Start')!;
    await btn.trigger('click');
    expect(wrapper.emitted('start')).toBeTruthy();
    expect(wrapper.emitted('start')![0]).toEqual(['cron-svc']);
  });

  it('emits stop event', async () => {
    const wrapper = mount(ServiceDetailPanel, {
      props: { participant: makeService(), running: true, activity: [] },
    });
    const btn = wrapper.findAll('button').find(b => b.text() === 'Stop')!;
    await btn.trigger('click');
    expect(wrapper.emitted('stop')).toBeTruthy();
    expect(wrapper.emitted('stop')![0]).toEqual(['cron-svc']);
  });

  it('emits close event', async () => {
    const wrapper = mount(ServiceDetailPanel, {
      props: { participant: makeService(), running: false, activity: [] },
    });
    const closeBtn = wrapper.findAll('button').find(b => b.text().includes('Back') || b.text().includes('Close') || b.text().includes('←'))!;
    await closeBtn.trigger('click');
    expect(wrapper.emitted('close')).toBeTruthy();
  });

  it('displays service config as JSON', () => {
    const wrapper = mount(ServiceDetailPanel, {
      props: {
        participant: makeService({ serviceConfig: { cron: '0 9 * * *' } }),
        running: false,
        activity: [],
      },
    });
    expect(wrapper.text()).toContain('"cron"');
    expect(wrapper.text()).toContain('0 9 * * *');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
npx vitest run packages/server/web/src/components/collective/ServiceDetailPanel.test.ts
```

Expected: FAIL — `ServiceDetailPanel.vue` not found.

- [ ] **Step 3: Implement ServiceDetailPanel.vue**

Create `packages/server/web/src/components/collective/ServiceDetailPanel.vue`:

```vue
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
          v-if="!running"
          class="px-4 py-2 bg-green-700 hover:bg-green-600 text-white text-sm rounded transition-colors"
          @click="emit('start', participant.id)"
        >Start</button>
        <button
          v-else
          class="px-4 py-2 bg-red-700 hover:bg-red-600 text-white text-sm rounded transition-colors"
          @click="emit('stop', participant.id)"
        >Stop</button>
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
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
npx vitest run packages/server/web/src/components/collective/ServiceDetailPanel.test.ts
```

Expected: All 8 tests pass.

- [ ] **Step 5: Commit**

```bash
git add packages/server/web/src/components/collective/ServiceDetailPanel.vue packages/server/web/src/components/collective/ServiceDetailPanel.test.ts
git commit -m "feat(web): add ServiceDetailPanel component"
```

---

## Task 7: Update `CollectiveView` — Tests First

**Files:**
- Modify: `packages/server/web/src/views/CollectiveView.test.ts`
- Modify: `packages/server/web/src/views/CollectiveView.vue`

- [ ] **Step 1: Add service tests to CollectiveView.test.ts**

In `packages/server/web/src/views/CollectiveView.test.ts`, add the `useServices` mock alongside the existing mocks, update the `useCollective` mock, and add new tests.

After the existing `vi.mock('../composables/useTools.js', ...)` block, add:

```typescript
vi.mock('../composables/useServices.js', () => ({
  useServices: () => ({
    runningServices: { value: new Map() },
    serviceTypes: { value: [] },
    activity: { value: [] },
    loadServices: vi.fn(),
    startService: vi.fn(),
    stopService: vi.fn(),
    isRunning: vi.fn().mockReturnValue(false),
  }),
}));
```

Add `mockCreateService` alongside the existing mock functions:

```typescript
const mockCreateService = vi.fn();
```

Add `createService: mockCreateService` to the `useCollective` mock return object (alongside the existing `createAgent: mockCreateAgent`).

Update the `makeParticipant` helper to include `'service'` as a valid type (the default `'agent'` is fine, but tests below pass `type: 'service'`).

Add the following tests at the end of the `describe('CollectiveView', ...)` block:

```typescript
  it('shows Services option in type filter dropdown', () => {
    const wrapper = mount(CollectiveView);
    const select = wrapper.find('select');
    const options = select.findAll('option');
    const values = options.map(o => (o.element as HTMLOptionElement).value);
    expect(values).toContain('service');
  });

  it('shows service count in stats bar', () => {
    mockParticipants.value = [
      makeParticipant({ id: 'a1', type: 'agent', status: 'active' }),
      makeParticipant({ id: 's1', type: 'service', status: 'active', serviceType: 'cron', model: undefined, tools: {} }),
    ];
    const wrapper = mount(CollectiveView);
    expect(wrapper.text()).toContain('1 service');
  });

  it('shows "New Service" button in list mode', () => {
    const wrapper = mount(CollectiveView);
    const btn = wrapper.findAll('button').find(b => b.text() === 'New Service');
    expect(btn).toBeTruthy();
  });

  it('renders service participants in the grid', () => {
    mockParticipants.value = [
      makeParticipant({ id: 's1', type: 'service', name: 'Cron Service', serviceType: 'cron', model: undefined, tools: {} }),
    ];
    const wrapper = mount(CollectiveView);
    expect(wrapper.text()).toContain('Cron Service');
  });

  it('switches to service create mode when New Service clicked', async () => {
    const wrapper = mount(CollectiveView);
    const btn = wrapper.findAll('button').find(b => b.text() === 'New Service')!;
    await btn.trigger('click');
    expect(wrapper.text()).toContain('Create Service');
  });
```

- [ ] **Step 2: Run tests to verify the new tests fail**

```bash
npx vitest run packages/server/web/src/views/CollectiveView.test.ts
```

Expected: New tests FAIL (missing service option, count, buttons).

- [ ] **Step 3: Update CollectiveView.vue**

Replace `packages/server/web/src/views/CollectiveView.vue` with:

```vue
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
const mode = ref<'list' | 'create' | 'createService' | 'edit' | 'detail'>('list');
const editTarget = ref<Participant | undefined>(undefined);
const selectedParticipant = ref<Participant | undefined>(undefined);
const typeFilter = ref<string>('');
const showRetired = ref(false);
const retireConfirm = ref<string | null>(null);
const saving = ref(false);
const error = ref('');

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

function startCreateService() {
  mode.value = 'createService';
  error.value = '';
}

function startEdit(participant: Participant) {
  editTarget.value = participant;
  mode.value = 'edit';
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
    await createService(data);
    mode.value = 'list';
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  } finally {
    saving.value = false;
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
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  }
}

async function handleStart(id: string) {
  try {
    await startService(id);
    await loadServices();
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err);
  }
}

async function handleStop(id: string) {
  try {
    await stopService(id);
    await loadServices();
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

    <!-- Agent Form (create/edit) -->
    <div v-if="mode === 'create' || mode === 'edit'" class="mb-6">
      <AgentForm
        :existing="editTarget"
        @submit="handleAgentSubmit"
        @cancel="cancelForm"
      />
    </div>

    <!-- Service Form (create) -->
    <div v-if="mode === 'createService'" class="mb-6">
      <ServiceForm
        :participants="participants"
        @submit="handleServiceSubmit"
        @cancel="cancelForm"
      />
    </div>

    <!-- Service Detail Panel -->
    <div v-if="mode === 'detail' && selectedParticipant" class="mb-6">
      <ServiceDetailPanel
        :participant="selectedParticipant"
        :running="isRunning(selectedParticipant.id)"
        :activity="activity"
        @close="cancelForm"
        @start="handleStart"
        @stop="handleStop"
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
        <h3 class="text-gray-200 font-medium mb-2">Retire participant?</h3>
        <p class="text-sm text-gray-400 mb-4">
          This will mark <span class="text-gray-300 font-mono">{{ retireConfirm }}</span> as retired.
          Retired participants can no longer be targeted for communication.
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
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
npx vitest run packages/server/web/src/views/CollectiveView.test.ts
```

Expected: All tests pass (existing + new).

- [ ] **Step 5: Commit**

```bash
git add packages/server/web/src/views/CollectiveView.vue packages/server/web/src/views/CollectiveView.test.ts
git commit -m "feat(web): integrate services into CollectiveView"
```

---

## Task 8: Update Server Routes

**Files:**
- Modify: `packages/server/src/routes/collective.ts`
- Modify: `packages/server/src/routes/services.ts`

- [ ] **Step 1: Add `'service'` to collective type filter**

In `packages/server/src/routes/collective.ts`, change:

```typescript
    if (type === 'agent' || type === 'user' || type === 'mock') filter.type = type;
```

to:

```typescript
    if (type === 'agent' || type === 'user' || type === 'mock' || type === 'service') filter.type = type;
```

Also update the filter type to include `service`:

```typescript
    const filter: { type?: 'agent' | 'user' | 'mock' | 'service'; status?: 'active' | 'retired' } = {};
```

- [ ] **Step 2: Fix the `(workspace as any)` hack in services.ts**

In `packages/server/src/routes/services.ts`, change:

```typescript
      const participant = (workspace as any).collective?.get(id);
```

to:

```typescript
      const participant = workspace.collective.get(id);
```

- [ ] **Step 3: Run the build to verify**

```bash
npm run build
```

Expected: Clean build.

- [ ] **Step 4: Run all tests**

```bash
npm test
```

Expected: All tests pass.

- [ ] **Step 5: Commit**

```bash
git add packages/server/src/routes/collective.ts packages/server/src/routes/services.ts
git commit -m "fix(server): add service to collective filter, fix workspace.collective access"
```

---

## Task 9: Update CLI `collective` Command

**Files:**
- Modify: `packages/cli/src/commands/collective.ts`

- [ ] **Step 1: Update imports**

In `packages/cli/src/commands/collective.ts`, add `ServiceConfigSchema` to the imports:

```typescript
import {
  Workspace,
  type AnyParticipantConfig,
  AgentConfigSchema,
  UserConfigSchema,
  MockConfigSchema,
  ServiceConfigSchema,
} from '@legion-collective/core';
```

- [ ] **Step 2: Update `list` subcommand to show service info**

In the `list` command's `action` handler, change the loop body from:

```typescript
    for (const p of participants) {
      const status = p.status === 'retired' ? chalk.red('retired') : chalk.green('active');
      console.log(
        `  ${chalk.cyan(p.id)} — ${p.name} [${p.type}] (${status})`,
      );
      if (p.description) console.log(chalk.dim(`    ${p.description}`));
    }
```

to:

```typescript
    for (const p of participants) {
      const status = p.status === 'retired' ? chalk.red('retired') : chalk.green('active');
      const typeLabel = p.type === 'service' && 'serviceType' in p
        ? `service:${(p as Record<string, unknown>).serviceType}`
        : p.type;
      console.log(
        `  ${chalk.cyan(p.id)} — ${p.name} [${typeLabel}] (${status})`,
      );
      if (p.description) console.log(chalk.dim(`    ${p.description}`));
    }
```

- [ ] **Step 3: Add service option to `add` subcommand**

In the `add` command's `action` handler, update the type selection choices:

```typescript
    const type = await select({
      message: 'Participant type:',
      choices: [
        { name: 'Agent (AI)', value: 'agent' },
        { name: 'User (Human)', value: 'user' },
        { name: 'Mock (Testing)', value: 'mock' },
        { name: 'Service (Background)', value: 'service' },
      ],
    });
```

After the existing `mock` config block (after the closing `}`), add the `service` branch:

```typescript
    } else if (type === 'service') {
      const serviceType = await input({
        message: 'Service type (e.g., cron, webhook):',
        validate: (val) => val.trim().length > 0 ? true : 'Service type is required',
      });

      const autoStartStr = await select({
        message: 'Auto-start on session?',
        choices: [
          { name: 'Yes', value: 'yes' },
          { name: 'No', value: 'no' },
        ],
      });

      const canReceiveStr = await select({
        message: 'Can receive messages?',
        choices: [
          { name: 'No', value: 'no' },
          { name: 'Yes', value: 'yes' },
        ],
      });

      const serviceConfigStr = await input({
        message: 'Service config (JSON):',
        default: '{}',
        validate: (val) => {
          try {
            const parsed = JSON.parse(val);
            if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
              return 'Must be a JSON object';
            }
            return true;
          } catch {
            return 'Invalid JSON';
          }
        },
      });

      config = ServiceConfigSchema.parse({
        id,
        name,
        type: 'service',
        description: description || `Service: ${name}`,
        serviceType,
        serviceConfig: JSON.parse(serviceConfigStr),
        autoStart: autoStartStr === 'yes',
        canReceive: canReceiveStr === 'yes',
      });
```

- [ ] **Step 4: Build and verify**

```bash
npm run build
```

Expected: Clean build.

- [ ] **Step 5: Run all tests**

```bash
npm test
```

Expected: All tests pass.

- [ ] **Step 6: Commit**

```bash
git add packages/cli/src/commands/collective.ts
git commit -m "feat(cli): add service support to collective add/list"
```

---

## Task 10: Final Verification

- [ ] **Step 1: Full build**

```bash
npm run build
```

Expected: Clean build for all packages.

- [ ] **Step 2: Full test suite**

```bash
npm test
```

Expected: All tests pass.

- [ ] **Step 3: Lint**

```bash
npm run lint
```

Expected: No errors.

- [ ] **Step 4: Web app type-check**

```bash
cd packages/server/web && npx vue-tsc --noEmit && cd ../../..
```

Expected: Clean.

- [ ] **Step 5: Commit final state (if any lint fixes needed)**

```bash
npm run lint:fix
git add -A
git status  # Only commit if there are changes
git commit -m "chore: lint fixes"
```
