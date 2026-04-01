import { listSkillsTool, activateSkillTool } from './skill-tools.js';
import { SkillRegistry } from './SkillRegistry.js';
import type { SkillEntry } from './SkillEntry.js';
import type { ToolContext } from '../tools/Tool.js';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

function makeEntry(overrides: Partial<SkillEntry> = {}): SkillEntry {
  return {
    name: 'test-skill',
    description: 'A test skill',
    location: '/tmp/test-skill/SKILL.md',
    baseDir: '/tmp/test-skill',
    scope: 'project',
    ...overrides,
  };
}

function makeContext(skillRegistry: SkillRegistry): ToolContext {
  return { skillRegistry } as unknown as ToolContext;
}

describe('listSkillsTool', () => {
  it('returns empty list when no skills are registered', async () => {
    const registry = new SkillRegistry();
    const result = await listSkillsTool.execute({}, makeContext(registry));

    expect(result.status).toBe('success');
    expect(result.data).toEqual({ skills: [], message: 'No skills are currently installed.' });
  });

  it('returns catalog of registered skills', async () => {
    const registry = new SkillRegistry();
    registry.register(makeEntry({ name: 'skill-a', description: 'Skill A', scope: 'project' }));
    registry.register(makeEntry({ name: 'skill-b', description: 'Skill B', scope: 'user' }));

    const result = await listSkillsTool.execute({}, makeContext(registry));

    expect(result.status).toBe('success');
    const data = result.data as Array<{ name: string; description: string; scope: string }>;
    expect(data).toHaveLength(2);
    expect(data.find(s => s.name === 'skill-a')).toEqual({
      name: 'skill-a',
      description: 'Skill A',
      scope: 'project',
    });
  });
});

describe('activateSkillTool', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'legion-skill-tools-'));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true });
  });

  it('returns error for unknown skill', async () => {
    const registry = new SkillRegistry();
    const result = await activateSkillTool.execute(
      { name: 'nonexistent' },
      makeContext(registry)
    );

    expect(result.status).toBe('error');
    expect(result.error).toContain('nonexistent');
  });

  it('returns skill body, directory, and resources', async () => {
    const skillDir = join(tempDir, 'my-skill');
    const scriptsDir = join(skillDir, 'scripts');
    await mkdir(scriptsDir, { recursive: true });
    await writeFile(
      join(skillDir, 'SKILL.md'),
      `---
name: my-skill
description: A test skill
---

# My Skill

Follow these instructions.
`
    );
    await writeFile(join(scriptsDir, 'run.sh'), '#!/bin/bash\necho hello');

    const registry = new SkillRegistry();
    registry.register(
      makeEntry({
        name: 'my-skill',
        description: 'A test skill',
        location: join(skillDir, 'SKILL.md'),
        baseDir: skillDir,
      })
    );

    const result = await activateSkillTool.execute(
      { name: 'my-skill' },
      makeContext(registry)
    );

    expect(result.status).toBe('success');
    const data = result.data as {
      name: string;
      instructions: string;
      skillDirectory: string;
      resources: string[];
      note: string;
    };
    expect(data.name).toBe('my-skill');
    expect(data.instructions).toContain('# My Skill');
    expect(data.instructions).toContain('Follow these instructions.');
    expect(data.instructions).not.toContain('name: my-skill');
    expect(data.skillDirectory).toBe(skillDir);
    expect(data.resources).toContain('scripts/run.sh');
    expect(data.note).toContain('absolute paths');
  });
});
