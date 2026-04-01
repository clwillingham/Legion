# Services UI & CLI Design

Update the web UI and CLI to support services as first-class participants in the collective. Remove the dead trigger UI.

## Context

The core services architecture is complete (Tasks 1–19 of the services architecture plan). Services are participants with `type: 'service'` that run as long-lived background processes. The server already has basic `/api/services` endpoints. However:

- The web UI has dead trigger files calling non-existent `/triggers` endpoints
- The Collective page only handles agents/users/mocks
- The CLI `collective add` only offers agent/user/mock
- The server collective route only filters agent/user/mock types

## Design Decisions

1. **Unified grid** — services appear in the same Collective page grid alongside agents/users/mocks (no separate Services page)
2. **Card + detail panel** — inline Start/Stop buttons on service cards; clicking a card opens a detail panel with controls, info, error messages, and activity log
3. **Raw JSON config** — `serviceConfig` uses a textarea for JSON input. Schema-driven forms from `configSchema` are deferred to a future version.

## Approach

Extend existing components (Approach A). `ParticipantCard` already has type-conditional rendering (agent section, user section). Add a service section following the same pattern. New components only for genuinely new concerns (form, detail panel).

## Changes

### 1. Remove Dead Trigger Files

Delete:
- `packages/server/web/src/views/TriggersView.vue`
- `packages/server/web/src/components/triggers/TriggerList.vue`
- `packages/server/web/src/components/triggers/TriggerList.test.ts`
- `packages/server/web/src/composables/useTriggers.ts`
- `packages/server/web/src/composables/useTriggers.test.ts`

Update:
- `packages/server/web/src/router/index.ts` — remove `/triggers` route and `TriggersView` import
- `packages/server/web/src/components/layout/Sidebar.vue` — remove "Triggers" nav link

### 2. CollectiveView.vue Updates

The `mode` ref type expands from `'list' | 'create' | 'edit'` to `'list' | 'create' | 'createService' | 'edit' | 'detail'`. A `selectedParticipant` ref tracks which service is being viewed in detail mode.

Changes to the template:

- **Type filter dropdown** — add `<option value="service">Services</option>`
- **Stats bar** — add services count: `{{ counts.services }} service{{ counts.services !== 1 ? 's' : '' }}`
- **"New Service" button** — alongside the existing "New Agent" button. Switches to a new `'createService'` mode that renders `ServiceForm`.
- **Card click handler** — when a service card emits a `'detail'` event, switch mode to `'detail'` and set `selectedParticipant`
- **Detail panel** — render `ServiceDetailPanel` when `mode === 'detail'`

New computed property in `counts`:
```
services: participants.value.filter(p => p.type === 'service' && p.status === 'active').length,
```

### 3. useCollective.ts — Service Type Support

Update the `Participant` interface to include `'service'` as a type option:
```typescript
type: 'agent' | 'user' | 'mock' | 'service';
```

Add service-specific optional fields:
```typescript
serviceType?: string;
serviceConfig?: Record<string, unknown>;
canReceive?: boolean;
autoStart?: boolean;
sessionName?: string;
```

Add a `createService` method to the composable, similar to `createAgent`:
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

Export a `ServiceFormData` interface:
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

### 4. useServices.ts Composable (New)

Handles service-specific runtime state that `useCollective` doesn't cover (running status, start/stop actions, activity events).

```typescript
// packages/server/web/src/composables/useServices.ts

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

export function useServices() {
  // Reactive state
  const runningServices = ref<Map<string, RunningServiceInfo>>(new Map());
  const serviceTypes = ref<ServiceTypeInfo[]>([]);
  const activity = ref<ServiceActivity[]>([]);

  // API methods
  async function loadServices(): Promise<void>;       // GET /services
  async function startService(id: string): Promise<void>;  // POST /services/:id/start
  async function stopService(id: string): Promise<void>;   // POST /services/:id/stop

  // Helper
  function isRunning(id: string): boolean;

  // WebSocket subscription for service:* events
  // Subscribes on creation, updates runningServices and activity reactively
}
```

WebSocket events consumed:
- `service:started` — add to `runningServices`, push to `activity`
- `service:stopped` — remove from `runningServices`, push to `activity`
- `service:error` — push to `activity`
- `service:message:sent` — push to `activity`

Activity entries are capped at 100 most recent per service.

### 5. ParticipantCard.vue — Service Rendering Branch

Add a service-specific section following the existing agent/user pattern. For `participant.type === 'service'`:

**Status indicator**: A colored dot + text replacing the generic active/retired badge:
- Green dot + "Running" when the service is in the `runningServices` map
- Grey dot + "Stopped" when it's not running
- Red dot + "Error" when the most recent activity for this service is a `service:error`

**Service type pill**: Shows `participant.serviceType` (e.g., "cron", "webhook").

**Inline Start/Stop button**: A small action button on the card.
- Show "Start" (green) when stopped
- Show "Stop" (red) when running
- Emits `start` or `stop` event; `CollectiveView` handles the event by calling `useServices().startService(id)` or `stopService(id)`

**Click-to-detail**: Clicking the card body (not the action buttons) emits a `detail` event with the participant. The existing `edit` and `retire` events remain for agents.

The card accepts a new optional prop for running status:
```typescript
const props = defineProps<{
  participant: Participant;
  running?: boolean;
}>();
```

New emits:
```typescript
const emit = defineEmits<{
  edit: [participant: Participant];
  retire: [id: string];
  detail: [participant: Participant];
  start: [id: string];
  stop: [id: string];
}>();
```

### 6. ServiceDetailPanel.vue (New Component)

A slide-out or right-side panel shown when a service card is clicked. Sections:

**Header**: Service name, ID, service type pill, status badge (running/stopped/error).

**Controls**: Prominent Start/Stop button. Larger than the card's inline button.

**Info section**:
- Uptime — calculated from `startedAt` (e.g., "2h 15m")
- Service type
- Auto-start setting
- Can receive messages setting

**Config display**: Read-only formatted JSON view of `participant.serviceConfig`.

**Error section** (conditional): Last error message and timestamp, shown only when the service has errored.

**Activity log**: Scrollable list of recent `ServiceActivity` entries filtered to this service ID. Each entry shows: timestamp, event type (started/stopped/error/message sent), and detail text. Latest entries at top.

**Close button**: Returns to list mode.

Props:
```typescript
const props = defineProps<{
  participant: Participant;
  running: boolean;
  activity: ServiceActivity[];
}>();
```

Emits:
```typescript
const emit = defineEmits<{
  close: [];
  start: [id: string];
  stop: [id: string];
}>();
```

### 7. ServiceForm.vue (New Component)

Form for adding a new service participant. Follows the `AgentForm` pattern (script setup, auto-ID from name, create mode only for v1).

Fields:
- **Service Type** — `<select>` populated from `useServices().serviceTypes`. Fetched on mount.
- **ID** — text input, auto-generated from name (kebab-case)
- **Name** — text input
- **Description** — textarea
- **Auto Start** — checkbox toggle (default: true)
- **Can Receive Messages** — checkbox toggle (default: false)
- **Service Config** — `<textarea>` for JSON. Validated on submit (must be valid JSON object).
- **Tools** — `ToolPolicyEditor` (reuse from AgentForm)
- **Approval Authority** — `ApprovalAuthorityEditor` (reuse from AgentForm)

Props:
```typescript
const props = defineProps<{
  participants?: Participant[];
}>();
```

Emits:
```typescript
const emit = defineEmits<{
  submit: [data: ServiceFormData];
  cancel: [];
}>();
```

### 8. Server Route Updates

**`packages/server/src/routes/collective.ts`**:
Add `'service'` to the type filter:
```typescript
if (type === 'agent' || type === 'user' || type === 'mock' || type === 'service') filter.type = type;
```

**`packages/server/src/routes/services.ts`**:
Fix the `(workspace as any).collective?.get(id)` hack — `workspace.collective` is already public:
```typescript
const participant = workspace.collective.get(id);
```

No changes needed to the WebSocket bridge — it already broadcasts all core events including `service:*` events via `eventBus.onAny()`.

### 9. CLI Updates

**`packages/cli/src/commands/collective.ts`**:

**`list` subcommand** — enhance the display for services:
```
  cron-service — Cron Service [service:cron] (active) ● Running
    Manages scheduled cron jobs
```
- Show `[service:TYPE]` instead of `[service]` to display the service type
- Show "● Running" / "○ Stopped" status indicator (requires instantiating ServiceManager — if not available in the CLI workspace context, just show the participant without running status)

**`add` subcommand** — add Service choice:
```typescript
choices: [
  { name: 'Agent (AI)', value: 'agent' },
  { name: 'User (Human)', value: 'user' },
  { name: 'Mock (Testing)', value: 'mock' },
  { name: 'Service (Background)', value: 'service' },
],
```

When `service` is selected, prompt for:
1. Service type — `select` from registered service types (requires listing them from ServiceManager, or fallback to text input)
2. Auto-start — `select` yes/no (default: yes)
3. Can receive messages — `select` yes/no (default: no)
4. Service config — `input` as JSON string (default: `{}`)

Parse with `ServiceConfigSchema` and save.

**`remove` subcommand** — no changes needed (already generic).

## Testing

Follow existing web test patterns (`@vue/test-utils` + `mount` + composable mocking).

### Updated tests:

**`ParticipantCard.test.ts`** — add ~6 tests:
- Renders service type pill for service participants
- Shows running/stopped status indicator based on `running` prop
- Shows Start button when stopped, Stop button when running
- Emits `start`/`stop` events when action buttons clicked
- Emits `detail` event when card body clicked for services
- Hides Edit/Retire buttons for service participants

**`CollectiveView.test.ts`** — add ~5 tests:
- Services filter option appears in type dropdown
- Service count shows in stats bar
- "New Service" button renders in list mode
- Service participants render in the grid
- Clicking "New Service" switches to service create mode

### New test files:

**`useServices.test.ts`** — ~8 tests (same pattern as existing `useTriggers.test.ts`):
- `loadServices` populates running services and types
- `startService` calls correct API endpoint
- `stopService` calls correct API endpoint
- `isRunning` returns correct boolean
- WebSocket `service:started` event adds to running map
- WebSocket `service:stopped` event removes from running map
- WebSocket `service:error` event adds to activity
- Activity capped at 100 entries

**`ServiceForm.test.ts`** — ~5 tests:
- Renders service type dropdown, ID, name fields
- Auto-generates ID from name
- Validates JSON in serviceConfig textarea
- Emits submit with correct ServiceFormData
- Emits cancel when cancelled

**`ServiceDetailPanel.test.ts`** — ~5 tests:
- Renders service name, type, status
- Shows Start button when not running, Stop button when running
- Renders activity log entries
- Emits start/stop events
- Emits close event

### Deleted tests:
- `TriggerList.test.ts`
- `useTriggers.test.ts`

## Out of Scope

- **Schema-driven forms** — generating form fields from `ServiceType.configSchema`. Deferred to a future version.
- **Service editing** — edit mode for existing services (e.g., changing config, toggling autoStart). Can be added later; for now, remove and re-add.
- **Log streaming** — real-time stdout/stderr from service processes. Activity events are sufficient for v1.
- **Service-specific detail routes** — no dedicated `/collective/:id` route. The detail panel is inline.
