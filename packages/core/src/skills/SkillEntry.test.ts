import { SkillEntrySchema } from './SkillEntry.js';

describe('SkillEntrySchema', () => {
  it('accepts a valid skill entry', () => {
    const entry = {
      name: 'test-skill',
      description: 'A test skill for unit testing',
      location: '/path/to/SKILL.md',
      baseDir: '/path/to',
      scope: 'project' as const,
    };
    const result = SkillEntrySchema.safeParse(entry);
    expect(result.success).toBe(true);
  });

  it('accepts optional metadata and compatibility fields', () => {
    const entry = {
      name: 'test-skill',
      description: 'A test skill',
      location: '/path/to/SKILL.md',
      baseDir: '/path/to',
      scope: 'user' as const,
      metadata: { author: 'test', version: '1.0' },
      compatibility: 'Requires Node.js 18+',
    };
    const result = SkillEntrySchema.safeParse(entry);
    expect(result.success).toBe(true);
  });

  it('rejects when name is missing', () => {
    const entry = {
      description: 'A test skill',
      location: '/path/to/SKILL.md',
      baseDir: '/path/to',
      scope: 'project' as const,
    };
    const result = SkillEntrySchema.safeParse(entry);
    expect(result.success).toBe(false);
  });

  it('rejects when description is missing', () => {
    const entry = {
      name: 'test-skill',
      location: '/path/to/SKILL.md',
      baseDir: '/path/to',
      scope: 'project' as const,
    };
    const result = SkillEntrySchema.safeParse(entry);
    expect(result.success).toBe(false);
  });

  it('rejects invalid scope', () => {
    const entry = {
      name: 'test-skill',
      description: 'A test skill',
      location: '/path/to/SKILL.md',
      baseDir: '/path/to',
      scope: 'invalid',
    };
    const result = SkillEntrySchema.safeParse(entry);
    expect(result.success).toBe(false);
  });
});
