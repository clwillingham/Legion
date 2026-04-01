/**
 * Event type definitions for the Legion event system.
 *
 * Events are fired by the core engine and consumed by the CLI/UI layer
 * for display purposes (logging, progress indicators, approval prompts).
 */

export interface MessageSentEvent {
  type: 'message:sent';
  sessionId: string;
  fromParticipantId: string;
  toParticipantId: string;
  content: string;
  timestamp: Date;
}

export interface MessageReceivedEvent {
  type: 'message:received';
  sessionId: string;
  fromParticipantId: string;
  toParticipantId: string;
  content: string;
  timestamp: Date;
}

export interface ToolCallEvent {
  type: 'tool:call';
  sessionId: string;
  participantId: string;
  toolName: string;
  arguments: Record<string, unknown>;
  timestamp: Date;
}

export interface ToolResultEvent {
  type: 'tool:result';
  sessionId: string;
  participantId: string;
  toolName: string;
  result: { success: boolean; output: string };
  timestamp: Date;
}

export interface ApprovalRequestedEvent {
  type: 'approval:requested';
  sessionId: string;
  participantId: string;
  toolName: string;
  arguments: Record<string, unknown>;
  requestId: string;
  timestamp: Date;
}

export interface ApprovalResolvedEvent {
  type: 'approval:resolved';
  requestId: string;
  approved: boolean;
  reason?: string;
  timestamp: Date;
}

export interface SessionStartedEvent {
  type: 'session:started';
  sessionId: string;
  timestamp: Date;
}

export interface SessionEndedEvent {
  type: 'session:ended';
  sessionId: string;
  timestamp: Date;
}

export interface IterationEvent {
  type: 'iteration';
  sessionId: string;
  participantId: string;
  iteration: number;
  maxIterations: number;
  timestamp: Date;
}

export interface ErrorEvent {
  type: 'error';
  sessionId?: string;
  participantId?: string;
  error: Error;
  timestamp: Date;
}

// ── Process Events ─────────────────────────────────────────────

export interface ProcessStartedEvent {
  type: 'process:started';
  sessionId: string;
  participantId: string;
  processId: number;
  pid: number;
  command: string;
  label?: string;
  mode: 'sync' | 'background';
  timestamp: Date;
}

export interface ProcessOutputEvent {
  type: 'process:output';
  sessionId: string;
  processId: number;
  output: string;
  stream: 'stdout' | 'stderr';
  timestamp: Date;
}

export interface ProcessCompletedEvent {
  type: 'process:completed';
  sessionId: string;
  processId: number;
  command: string;
  exitCode: number | null;
  signal: string | null;
  durationMs: number;
  mode: 'sync' | 'background';
  timestamp: Date;
}

export interface ProcessErrorEvent {
  type: 'process:error';
  sessionId: string;
  processId: number;
  error: string;
  timestamp: Date;
}

// ── Conversation Events ──────────────────────────────────────

export interface ConversationUpdatedEvent {
  type: 'conversation:updated';
  sessionId: string;
  conversationId: string;
  message: import('../communication/Message.js').Message;
  timestamp: Date;
}

export interface ConversationMessageReplacedEvent {
  type: 'conversation:message-replaced';
  sessionId: string;
  conversationId: string;
  message: import('../communication/Message.js').Message;
  index: number;
  timestamp: Date;
}

// ── Trigger Events ──────────────────────────────────────────

export interface TriggerFiredEvent {
  type: 'trigger:fired';
  triggerId: string;
  triggerType: string;
  invokedAgent: string;
  payload: Record<string, unknown>;
  timestamp: Date;
}

export interface TriggerErrorEvent {
  type: 'trigger:error';
  triggerId: string;
  triggerType: string;
  error: string;
  attempt: number;
  maxAttempts: number;
  timestamp: Date;
}

export interface TriggerDeactivatedEvent {
  type: 'trigger:deactivated';
  triggerId: string;
  triggerType: string;
  reason: 'completed' | 'retries_exhausted';
  timestamp: Date;
}

// ── Service Events ──────────────────────────────────────────

export interface ServiceStartedEvent {
  type: 'service:started';
  serviceId: string;
  serviceType: string;
  timestamp: Date;
}

export interface ServiceStoppedEvent {
  type: 'service:stopped';
  serviceId: string;
  serviceType: string;
  reason: 'completed' | 'manual' | 'error';
  timestamp: Date;
}

export interface ServiceErrorEvent {
  type: 'service:error';
  serviceId: string;
  serviceType: string;
  error: string;
  errorAction: string;
  timestamp: Date;
}

export interface ServiceMessageSentEvent {
  type: 'service:message:sent';
  serviceId: string;
  targetId: string;
  timestamp: Date;
}

/**
 * Union of all event types.
 */
export type LegionEvent =
  | MessageSentEvent
  | MessageReceivedEvent
  | ToolCallEvent
  | ToolResultEvent
  | ApprovalRequestedEvent
  | ApprovalResolvedEvent
  | SessionStartedEvent
  | SessionEndedEvent
  | IterationEvent
  | ErrorEvent
  | ProcessStartedEvent
  | ProcessOutputEvent
  | ProcessCompletedEvent
  | ProcessErrorEvent
  | ConversationUpdatedEvent
  | ConversationMessageReplacedEvent
  | TriggerFiredEvent
  | TriggerErrorEvent
  | TriggerDeactivatedEvent
  | ServiceStartedEvent
  | ServiceStoppedEvent
  | ServiceErrorEvent
  | ServiceMessageSentEvent;

/**
 * Map event type strings to their event interfaces.
 */
export type EventMap = {
  'message:sent': MessageSentEvent;
  'message:received': MessageReceivedEvent;
  'tool:call': ToolCallEvent;
  'tool:result': ToolResultEvent;
  'approval:requested': ApprovalRequestedEvent;
  'approval:resolved': ApprovalResolvedEvent;
  'session:started': SessionStartedEvent;
  'session:ended': SessionEndedEvent;
  iteration: IterationEvent;
  error: ErrorEvent;
  'process:started': ProcessStartedEvent;
  'process:output': ProcessOutputEvent;
  'process:completed': ProcessCompletedEvent;
  'process:error': ProcessErrorEvent;
  'conversation:updated': ConversationUpdatedEvent;
  'conversation:message-replaced': ConversationMessageReplacedEvent;
  'trigger:fired': TriggerFiredEvent;
  'trigger:error': TriggerErrorEvent;
  'trigger:deactivated': TriggerDeactivatedEvent;
  'service:started': ServiceStartedEvent;
  'service:stopped': ServiceStoppedEvent;
  'service:error': ServiceErrorEvent;
  'service:message:sent': ServiceMessageSentEvent;
};
