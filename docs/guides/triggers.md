# Triggers

**Triggers** let agents run automatically in response to time-based schedules or file system events — without a human sending a message. A trigger watches for a condition, and when it fires, sends a pre-configured message to a target agent.

---

## How Triggers Work

1. You register a trigger (via the `register_trigger` tool or an agent)
2. The **Trigger Daemon** starts an async generator for the trigger
3. When the generator yields (condition fires), the daemon sends a message to the target agent
4. The agent runs its agentic loop and responds
5. On error, the daemon retries with exponential backoff (if configured)

---

## Enabling the Daemon

Triggers require the daemon to be enabled in `.legion/config.json`:

```json
{
  "triggerDaemon": {
    "enabled": true,
    "registryPath": ".legion/triggers/registry.json",
    "daemonTickMs": 5000
  }
}
```

`daemonTickMs` controls how often the daemon polls for newly registered triggers (default: 5000ms).

---

## Built-in Trigger Types

### `cron` — Scheduled execution

Fires on a cron schedule. Uses standard 5-field or 6-field (with seconds) cron syntax.

```
┌─ second (optional)
│ ┌─ minute
│ │ ┌─ hour
│ │ │ ┌─ day of month
│ │ │ │ ┌─ month
│ │ │ │ │ ┌─ day of week
│ │ │ │ │ │
* * * * * *
```

Config: `{ "cron": "0 9 * * MON-FRI" }` — fires at 9am every weekday

### `delay` — One-shot timer

Fires once after a specified delay, then deactivates automatically.

Config: `{ "ms": 60000 }` — fires after 60 seconds

### `inbox_message` — File watcher

Fires when a new line is appended to a JSONL file. Useful for external systems to queue messages for agents.

Config: `{ "filePath": "/path/to/inbox.jsonl" }`

---

## Registering a Trigger

Use the `register_trigger` tool (available to agents with access to it):

```
register_trigger({
  type: "cron",
  config: { cron: "0 9 * * MON-FRI" },
  action: {
    invokeAgent: "ur-agent",
    context: "Good morning! Please prepare today's standup summary by reviewing yesterday's conversation history."
  },
  onError: {
    retry: { maxAttempts: 3, backoffMs: 10000 },
    notifyParticipant: "user",
    message: "Daily standup trigger failed"
  }
})
```

The trigger gets a unique `id` and is persisted to the registry. It starts running immediately if the daemon is active.

---

## Managing Triggers

| Tool | Description |
|---|---|
| `list_triggers` | List all registered triggers with their id, type, active state, and config |
| `cancel_trigger` | Remove a trigger permanently by id |
| `update_trigger` | Update a trigger's config, action, or active state |

---

## Error Handling

```json
{
  "onError": {
    "retry": {
      "maxAttempts": 3,
      "backoffMs": 5000
    },
    "notifyParticipant": "user",
    "message": "The daily report trigger encountered an error"
  }
}
```

- `retry`: if the trigger generator throws, retry up to `maxAttempts` times with `backoffMs` delay between attempts
- `notifyParticipant`: if retries are exhausted, send an error notification message to this participant
- A trigger that exhausts all retries is automatically deactivated

---

## Custom Trigger Types

You can create your own trigger types by placing `.js`/`.mjs` files in `./triggers/` (configurable via `triggersDir` in workspace config). Each file must export a default object implementing the `TriggerType` interface.

See [Architecture internals: Triggers](../architecture/triggers-internals.md) for how to write one.

---

## Practical Examples

### Daily standup report (cron)

```
register_trigger({
  type: "cron",
  config: { cron: "0 9 * * MON-FRI" },
  action: {
    invokeAgent: "ur-agent",
    context: "Prepare a daily standup summary from yesterday's activity."
  }
})
```

### One-shot reminder after 1 hour (delay)

```
register_trigger({
  type: "delay",
  config: { ms: 3600000 },
  action: {
    invokeAgent: "ur-agent",
    context: "Reminder: check whether the deployment is stable."
  }
})
```

### File inbox watcher (inbox_message)

```
register_trigger({
  type: "inbox_message",
  config: { filePath: "/tmp/legion-inbox.jsonl" },
  action: {
    invokeAgent: "ur-agent",
    context: "A new message arrived in the inbox file. Process it."
  }
})
```

The event object passed to the agent's context includes the parsed JSON line content.

---

## See Also

- [Architecture internals: Triggers](../architecture/triggers-internals.md) — how TriggerDaemon, TriggerRegistry, and TriggerType work
