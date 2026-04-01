import type { Message } from '../communication/Message.js';
import type { ToolDefinition } from './Provider.js';

/**
 * MessageTranslator — converts between Legion's canonical message format
 * and provider-specific wire formats.
 *
 * The canonical format stores everything flat: each Message has optional
 * `toolCalls` (what the assistant requested) and `toolResults` (what came
 * back from tool execution). Providers have different shapes for these.
 *
 * Anthropic:
 *   - System prompt is a top-level parameter, not a message
 *   - Assistant messages can contain `text` and `tool_use` content blocks
 *   - Tool results are sent as `user` messages with `tool_result` content blocks
 *
 * OpenAI:
 *   - System prompt is a `{ role: 'system' }` message
 *   - Assistant messages have `content` + optional `tool_calls` array
 *   - Tool results are separate messages with `{ role: 'tool' }` role
 */

// ============================================================
// Anthropic format types
// ============================================================

export interface AnthropicMessage {
  role: 'user' | 'assistant';
  content: string | AnthropicContentBlock[];
}

export type AnthropicContentBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean };

export interface AnthropicToolDef {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

// ============================================================
// OpenAI format types
// ============================================================

export interface OpenAIMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: OpenAIToolCall[];
  tool_call_id?: string;
}

export interface OpenAIToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface OpenAIToolDef {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

// ============================================================
// Translation functions
// ============================================================

/**
 * Translate canonical messages to Anthropic's Messages API format.
 *
 * Handles:
 * - Plain text messages → simple `{ role, content: string }` messages
 * - Assistant messages with tool calls → content blocks with `tool_use`
 * - Messages with tool results → `user` messages with `tool_result` blocks
 *
 * Anthropic requires strict alternation of user/assistant roles.
 * Tool results are wrapped in user messages.
 *
 * Resilience: if the conversation was interrupted mid-flight (e.g. a process
 * crash while a communicate call was in-flight), there may be `tool_use`
 * blocks with no corresponding `tool_result`. We inject synthetic error
 * `tool_result` blocks so the API call succeeds and the agent can recover.
 * Consecutive same-role messages are merged into one to satisfy Anthropic's
 * strict role-alternation requirement.
 */
export function toAnthropicMessages(messages: Message[]): AnthropicMessage[] {
  const raw: AnthropicMessage[] = [];

  // Track tool_use IDs emitted by the last assistant message that still need
  // a corresponding tool_result in the next user message.
  const pendingToolUseIds: string[] = [];

  const flushPending = (): AnthropicContentBlock[] => {
    const blocks: AnthropicContentBlock[] = pendingToolUseIds.map((id) => ({
      type: 'tool_result' as const,
      tool_use_id: id,
      content: 'Tool result lost due to unexpected interruption.',
      is_error: true,
    }));
    pendingToolUseIds.length = 0;
    return blocks;
  };

  for (const msg of messages) {
    if (msg.role === 'assistant' && msg.toolCalls?.length) {
      // If a previous assistant turn had unresolved tool_use IDs (shouldn't
      // happen in a well-formed conversation), flush them now.
      if (pendingToolUseIds.length > 0) {
        raw.push({ role: 'user', content: flushPending() });
      }

      const blocks: AnthropicContentBlock[] = [];

      if (msg.content) {
        blocks.push({ type: 'text', text: msg.content });
      }

      for (const tc of msg.toolCalls) {
        blocks.push({
          type: 'tool_use',
          id: tc.id,
          name: tc.tool,
          input: (tc.args as Record<string, unknown>) ?? {},
        });
        pendingToolUseIds.push(tc.id);
      }

      raw.push({ role: 'assistant', content: blocks });
    } else if (msg.toolResults?.length) {
      // Tool results → user message with tool_result blocks.
      // Anthropic requires tool results to come as user role messages.
      const blocks: AnthropicContentBlock[] = msg.toolResults.map((tr) => ({
        type: 'tool_result' as const,
        tool_use_id: tr.toolCallId,
        content: tr.result,
        is_error: tr.status === 'error' ? true : undefined,
      }));

      // Mark covered IDs as resolved.
      for (const tr of msg.toolResults) {
        const idx = pendingToolUseIds.indexOf(tr.toolCallId);
        if (idx >= 0) pendingToolUseIds.splice(idx, 1);
      }

      // If there are still unresolved IDs (partial result message), inject
      // synthetic errors for the remainder.
      if (pendingToolUseIds.length > 0) {
        blocks.push(...flushPending());
      }

      raw.push({ role: 'user', content: blocks });
    } else {
      // Plain text message. If this is a user message and there are pending
      // tool_use IDs (conversation was interrupted), inject synthetic errors
      // as a separate user entry — the merge pass below will combine them.
      if (msg.role === 'user' && pendingToolUseIds.length > 0) {
        raw.push({ role: 'user', content: flushPending() });
      }
      raw.push({ role: msg.role, content: msg.content });
    }
  }

  // Flush any remaining pending tool_use IDs at end of messages.
  if (pendingToolUseIds.length > 0) {
    raw.push({ role: 'user', content: flushPending() });
  }

  // Merge consecutive same-role messages. Anthropic requires strict
  // user/assistant alternation; consecutive user messages occur when the
  // conversation is in a broken/interrupted state.
  return mergeConsecutiveAnthropicMessages(raw);
}

/**
 * Merge consecutive messages with the same role by combining their content
 * blocks. Strings are promoted to `{ type: 'text' }` blocks before merging.
 */
function mergeConsecutiveAnthropicMessages(messages: AnthropicMessage[]): AnthropicMessage[] {
  const result: AnthropicMessage[] = [];

  for (const msg of messages) {
    const last = result[result.length - 1];

    if (last && last.role === msg.role) {
      // Same role as last — merge content.
      const toBlocks = (
        c: string | AnthropicContentBlock[],
      ): AnthropicContentBlock[] =>
        Array.isArray(c) ? c : [{ type: 'text' as const, text: c }];

      last.content = [...toBlocks(last.content), ...toBlocks(msg.content)];
    } else {
      result.push({ ...msg });
    }
  }

  return result;
}

/**
 * Translate canonical messages to OpenAI's Chat Completions API format.
 *
 * Handles:
 * - System prompt → `{ role: 'system' }` message (prepended separately)
 * - Plain text messages → `{ role: 'user' | 'assistant', content }` messages
 * - Assistant messages with tool calls → message with `tool_calls` array
 * - Tool results → `{ role: 'tool', tool_call_id, content }` messages
 *
 * Resilience: if the conversation was interrupted mid-flight, there may be
 * `tool_calls` with no corresponding `role: 'tool'` results. Synthetic error
 * tool messages are injected so the API call succeeds and the agent can
 * recover gracefully.
 */
export function toOpenAIMessages(
  messages: Message[],
  systemPrompt?: string,
): OpenAIMessage[] {
  const result: OpenAIMessage[] = [];

  if (systemPrompt) {
    result.push({ role: 'system', content: systemPrompt });
  }

  // Track tool_call IDs that still need a matching role:'tool' response.
  const pendingToolCallIds: string[] = [];

  const flushPending = (): void => {
    for (const id of pendingToolCallIds) {
      result.push({
        role: 'tool',
        content: 'Tool result lost due to unexpected interruption.',
        tool_call_id: id,
      });
    }
    pendingToolCallIds.length = 0;
  };

  for (const msg of messages) {
    if (msg.role === 'assistant' && msg.toolCalls?.length) {
      // If a previous assistant turn had unresolved tool_calls, flush them.
      if (pendingToolCallIds.length > 0) {
        flushPending();
      }

      result.push({
        role: 'assistant',
        content: msg.content || null,
        tool_calls: msg.toolCalls.map((tc) => ({
          id: tc.id,
          type: 'function' as const,
          function: {
            name: tc.tool,
            arguments: JSON.stringify(tc.args ?? {}),
          },
        })),
      });

      for (const tc of msg.toolCalls) {
        pendingToolCallIds.push(tc.id);
      }
    } else if (msg.toolResults?.length) {
      // Tool results → one message per tool result.
      for (const tr of msg.toolResults) {
        result.push({
          role: 'tool',
          content: tr.result,
          tool_call_id: tr.toolCallId,
        });
        const idx = pendingToolCallIds.indexOf(tr.toolCallId);
        if (idx >= 0) pendingToolCallIds.splice(idx, 1);
      }

      // Any still-pending IDs were not covered — inject synthetic errors.
      if (pendingToolCallIds.length > 0) {
        flushPending();
      }
    } else {
      // Plain text message. If there are pending tool_call IDs (interrupted
      // conversation), inject synthetic tool messages before the user message.
      if (pendingToolCallIds.length > 0) {
        flushPending();
      }
      result.push({
        role: msg.role,
        content: msg.content,
      });
    }
  }

  // Flush any remaining pending tool_call IDs at end of messages.
  if (pendingToolCallIds.length > 0) {
    flushPending();
  }

  return result;
}

/**
 * Translate tool definitions to Anthropic format.
 *
 * Anthropic uses `input_schema` with a top-level JSON Schema object.
 */
export function toAnthropicTools(tools: ToolDefinition[]): AnthropicToolDef[] {
  return tools.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: {
      type: 'object',
      ...t.parameters,
    },
  }));
}

/**
 * Translate tool definitions to OpenAI format.
 *
 * OpenAI wraps tools in `{ type: 'function', function: { ... } }`.
 */
export function toOpenAITools(tools: ToolDefinition[]): OpenAIToolDef[] {
  return tools.map((t) => ({
    type: 'function' as const,
    function: {
      name: t.name,
      description: t.description,
      parameters: {
        type: 'object',
        ...t.parameters,
      },
    },
  }));
}
