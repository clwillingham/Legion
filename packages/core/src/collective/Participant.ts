import { z } from 'zod';
import {
  ToolPolicySchema,
  type ToolPolicy,
} from '../authorization/policies.js';
import {
  ApprovalAuthoritySchema,
  type ApprovalAuthority,
} from '../authorization/authority.js';

export { ToolPolicySchema, type ToolPolicy };
export { ApprovalAuthoritySchema, type ApprovalAuthority };

// ============================================================
// Medium Configuration — how to reach a user participant
// ============================================================

export const MediumConfigSchema = z.object({
  type: z.string(), // 'repl' | 'web' | etc.
  config: z.record(z.unknown()).optional(),
});

export type MediumConfig = z.infer<typeof MediumConfigSchema>;

// ============================================================
// Mock Response — scripted response for testing
// ============================================================

export const MockResponseSchema = z.object({
  trigger: z.string(), // Message pattern to match ('*' for default)
  response: z.string(), // Response to return
});

export type MockResponse = z.infer<typeof MockResponseSchema>;

// ============================================================
// Base Participant Config
// ============================================================

export const ParticipantConfigSchema = z.object({
  id: z.string(),
  type: z.enum(['agent', 'user', 'mock', 'service']),
  name: z.string(),
  description: z.string(),
  tools: z.record(ToolPolicySchema).default({}),
  approvalAuthority: ApprovalAuthoritySchema.default({}),
  status: z.enum(['active', 'retired']).default('active'),
});

export type ParticipantConfig = z.infer<typeof ParticipantConfigSchema>;

// ============================================================
// Agent Config
// ============================================================

export const ModelConfigSchema = z.object({
  /**
   * Provider name. May be a built-in ('anthropic', 'openai', 'openrouter')
   * or any name configured in providers config (e.g. 'llamacpp', 'lmstudio').
   * Validated at runtime against the configured provider list.
   */
  provider: z.string(),
  model: z.string(),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().positive().optional(),
});

export const RuntimeOverridesSchema = z.object({
  maxIterations: z.number().positive().optional(),
  maxCommunicationDepth: z.number().positive().optional(),
  maxTurnsPerCommunication: z.number().positive().optional(),
});

export const AgentConfigSchema = ParticipantConfigSchema.extend({
  type: z.literal('agent'),
  model: ModelConfigSchema,
  systemPrompt: z.string(),
  runtimeConfig: RuntimeOverridesSchema.optional(),
  createdBy: z.string(),
  createdAt: z.string(),
});

export type AgentConfig = z.infer<typeof AgentConfigSchema>;

// ============================================================
// User Config
// ============================================================

export const UserConfigSchema = ParticipantConfigSchema.extend({
  type: z.literal('user'),
  medium: MediumConfigSchema,
});

export type UserConfig = z.infer<typeof UserConfigSchema>;

// ============================================================
// Mock Config
// ============================================================

export const MockConfigSchema = ParticipantConfigSchema.extend({
  type: z.literal('mock'),
  responses: z.array(MockResponseSchema).default([]),
});

export type MockConfig = z.infer<typeof MockConfigSchema>;

// ============================================================
// Service Config
// ============================================================

export const ServiceConfigSchema = ParticipantConfigSchema.extend({
  type: z.literal('service'),
  serviceType: z.string(),
  serviceConfig: z.record(z.unknown()).default({}),
  canReceive: z.boolean().default(false),
  autoStart: z.boolean().default(true),
  session: z.enum(['active', 'named']).default('active'),
  sessionName: z.string().optional(),
});

export type ServiceConfig = z.infer<typeof ServiceConfigSchema>;

// ============================================================
// Discriminated union of all participant types
// ============================================================

export const AnyParticipantConfigSchema = z.discriminatedUnion('type', [
  AgentConfigSchema,
  UserConfigSchema,
  MockConfigSchema,
  ServiceConfigSchema,
]);

export type AnyParticipantConfig = z.infer<typeof AnyParticipantConfigSchema>;
