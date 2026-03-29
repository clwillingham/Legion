# Custom Tools

Legion agents can use **custom tools** you define — functions written in JavaScript that extend what agents can do. Custom tools work identically to built-in tools: they appear in the agent's tool list, respect authorization policies, and can return errors the LLM can adapt to.

Common uses: calling internal APIs, querying databases, reading proprietary data formats, triggering internal workflows.

---

## Creating a Tool File

Create a `.js` or `.mjs` file in your workspace's `./tools/` directory. The file must export a default object matching the `Tool` interface.

```javascript
// tools/fetch_weather.js
export default {
  name: 'fetch_weather',
  description: 'Fetches current weather for a given city. Returns temperature in Celsius and a condition description.',
  parameters: {
    type: 'object',
    properties: {
      city: { type: 'string', description: 'City name, e.g. "London"' },
    },
    required: ['city'],
  },
  async execute(args, context) {
    const { city } = args;
    try {
      const res = await fetch(`https://wttr.in/${encodeURIComponent(city)}?format=j1`);
      if (!res.ok) return { status: 'error', error: `HTTP ${res.status}` };
      const data = await res.json();
      const temp = data.current_condition[0].temp_C;
      const desc = data.current_condition[0].weatherDesc[0].value;
      return { status: 'success', data: { city, temp_C: temp, condition: desc } };
    } catch (err) {
      return { status: 'error', error: err.message };
    }
  },
};
```

### Required fields

| Field | Type | Description |
|---|---|---|
| `name` | `string` | Snake_case identifier, unique across all tools. Shown to the LLM. |
| `description` | `string` | Plain-language description of what the tool does. LLMs use this to decide when to call it. Be specific. |
| `parameters` | JSON Schema object | Describes the tool's input. An `{ type: 'object', properties: {}, required: [] }` is valid for tools with no parameters. |
| `execute` | `async function(args, context)` | The tool implementation. Must return a `ToolResult`. |

---

## Tool Results

Return an object with a `status` field. **Never throw** — the LLM receives errors as tool results and can adapt.

```javascript
// Success
return { status: 'success', data: anyValue };

// Error — LLM sees the message and can try a different approach
return { status: 'error', error: 'Connection refused to database' };
```

---

## Tool Context

The second argument to `execute` provides access to the workspace:

```javascript
async execute(args, context) {
  // context.workspaceRoot  — absolute path to the workspace directory
  // context.session        — current Session object
  // context.participantId  — id of the agent calling this tool
  // context.eventBus       — emit custom events
  // context.config         — Config object (layered workspace config)
  // context.storage        — Storage object (.legion/ directory I/O)
}
```

---

## File Placement

Tools load from the directory configured by `toolsDir` in `.legion/config.json` (default: `./tools` relative to workspace root). Any `.js` or `.mjs` file in that directory is loaded at workspace startup.

```
my-project/
  .legion/
    config.json          # optionally: { "toolsDir": "./custom-tools" }
  tools/
    fetch_weather.js     # ← loaded automatically
    query_db.js          # ← loaded automatically
```

---

## Giving Agents Access

Add the tool name to the agent's `tools` policy in `.legion/collective/participants/<agent-id>.json`:

```json
{
  "id": "ur-agent",
  "tools": {
    "communicate": { "mode": "auto" },
    "file_read": { "mode": "auto" },
    "fetch_weather": { "mode": "auto" },
    "query_db": { "mode": "requires_approval" }
  }
}
```

Or grant access to all tools with a wildcard:

```json
{
  "tools": {
    "*": { "mode": "auto" }
  }
}
```

---

## Example: Simple Utility Tool (no I/O)

```javascript
// tools/current_time.js
export default {
  name: 'current_time',
  description: 'Returns the current date and time in ISO 8601 format.',
  parameters: { type: 'object', properties: {} },
  async execute(_args, _context) {
    return { status: 'success', data: new Date().toISOString() };
  },
};
```

---

## See Also

- [Architecture internals: Custom Tools](../architecture/custom-tools-internals.md) — how the loader and registry work under the hood
