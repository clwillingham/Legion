import { z } from 'zod'

export const TriggerActionSchema = z.object({
  invokeAgent: z.string(),
  context: z.string(),
})

export const TriggerOnErrorSchema = z.object({
  notifyParticipant: z.string().optional(),
  message: z.string().optional(),
  retry: z.object({
    maxAttempts: z.number().int().positive(),
    backoffMs: z.number().int().positive(),
  }).optional(),
})

export const TriggerEntrySchema = z.object({
  id: z.string(),
  registeredBy: z.string(),
  type: z.string(),
  config: z.record(z.unknown()),
  action: TriggerActionSchema,
  onError: TriggerOnErrorSchema.optional(),
  active: z.boolean(),
})

export type TriggerEntry = z.infer<typeof TriggerEntrySchema>
export type TriggerAction = z.infer<typeof TriggerActionSchema>
export type TriggerOnError = z.infer<typeof TriggerOnErrorSchema>
