import { z } from 'zod';

export const SkillEntrySchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  location: z.string().min(1),
  baseDir: z.string().min(1),
  scope: z.enum(['project', 'user', 'builtin']),
  metadata: z.record(z.string(), z.string()).optional(),
  compatibility: z.string().optional(),
});

export type SkillEntry = z.infer<typeof SkillEntrySchema>;
