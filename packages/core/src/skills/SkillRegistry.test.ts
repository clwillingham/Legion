import { SkillRegistry } from './SkillRegistry.js';
import type { SkillEntry } from './SkillEntry.js';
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

describe('SkillRegistry', () => {
  it('registers and retrieves a skill', () => {
    const registry = new SkillRegistry();
    const entry = makeEntry();
    registry.register(entry);

    expect(registry.get('test-skill')).toBe(entry);
    expect(registry.has('test-skill')).toBe(true);
  });

  it('returns undefined for unknown skill', () => {
    const registry = new SkillRegistry();
    expect(registry.get('nonexistent')).toBeUndefined();
    expect(registry.has('nonexistent')).toBe(false);
  });

  it('lists all registered skills', () => {
    const registry = new SkillRegistry();
    const a = makeEntry({ name: 'skill-a' });
    const b = makeEntry({ name: 'skill-b' });
    registry.register(a);
    registry.register(b);

    const list = registry.list();
    expect(list).toHaveLength(2);
    expect(list.map(e => e.name).sort()).toEqual(['skill-a', 'skill-b']);
  });

  it('project scope shadows user scope on name collision', () => {
    const registry = new SkillRegistry();
    const projectSkill = makeEntry({
      name: 'shared-skill',
      description: 'Project version',
      scope: 'project',
    });
    const userSkill = makeEntry({
      name: 'shared-skill',
      description: 'User version',
      scope: 'user',
    });

    registry.register(projectSkill);
    registry.register(userSkill);

    const result = registry.get('shared-skill');
    expect(result?.description).toBe('Project version');
    expect(result?.scope).toBe('project');
  });

  it('user scope shadows builtin scope on name collision', () => {
    const registry = new SkillRegistry();
    const userSkill = makeEntry({
      name: 'shared-skill',
      description: 'User version',
      scope: 'user',
    });
    const builtinSkill = makeEntry({
      name: 'shared-skill',
      description: 'Builtin version',
      scope: 'builtin',
    });

    registry.register(userSkill);
    registry.register(builtinSkill);

    const result = registry.get('shared-skill');
    expect(result?.description).toBe('User version');
    expect(result?.scope).toBe('user');
  });

  it('higher-precedence skill registered second replaces lower-precedence', () => {
    const registry = new SkillRegistry();
    const userSkill = makeEntry({
      name: 'skill',
      description: 'User version',
      scope: 'user',
    });
    const projectSkill = makeEntry({
      name: 'skill',
      description: 'Project version',
      scope: 'project',
    });

    // User registered first, then project (higher precedence) comes in
    registry.register(userSkill);
    registry.register(projectSkill);

    const result = registry.get('skill');
    expect(result?.description).toBe('Project version');
  });

  describe('loadBody', () => {
    let tempDir: string;

    beforeEach(async () => {
      tempDir = await mkdtemp(join(tmpdir(), 'legion-skill-registry-'));
    });

    afterEach(async () => {
      await rm(tempDir, { recursive: true });
    });

    it('reads body content from SKILL.md, stripping frontmatter', async () => {
      const skillDir = join(tempDir, 'my-skill');
      await mkdir(skillDir, { recursive: true });
      await writeFile(
        join(skillDir, 'SKILL.md'),
        `---
name: my-skill
description: Test skill
---

# My Skill

Do the thing.
`
      );

      const registry = new SkillRegistry();
      registry.register(
        makeEntry({
          name: 'my-skill',
          location: join(skillDir, 'SKILL.md'),
          baseDir: skillDir,
        })
      );

      const body = await registry.loadBody('my-skill');
      expect(body).toContain('# My Skill');
      expect(body).toContain('Do the thing.');
      expect(body).not.toContain('name: my-skill');
    });

    it('throws for unknown skill name', async () => {
      const registry = new SkillRegistry();
      await expect(registry.loadBody('nonexistent')).rejects.toThrow();
    });
  });

  describe('listResources', () => {
    let tempDir: string;

    beforeEach(async () => {
      tempDir = await mkdtemp(join(tmpdir(), 'legion-skill-resources-'));
    });

    afterEach(async () => {
      await rm(tempDir, { recursive: true });
    });

    it('lists files in skill directory excluding SKILL.md', async () => {
      const skillDir = join(tempDir, 'my-skill');
      const scriptsDir = join(skillDir, 'scripts');
      const refsDir = join(skillDir, 'references');
      await mkdir(scriptsDir, { recursive: true });
      await mkdir(refsDir, { recursive: true });
      await writeFile(join(skillDir, 'SKILL.md'), '---\nname: x\ndescription: x\n---\n');
      await writeFile(join(scriptsDir, 'extract.py'), '# script');
      await writeFile(join(refsDir, 'REFERENCE.md'), '# ref');

      const registry = new SkillRegistry();
      registry.register(
        makeEntry({ name: 'my-skill', baseDir: skillDir, location: join(skillDir, 'SKILL.md') })
      );

      const resources = registry.listResources('my-skill');
      expect(resources).toContain('scripts/extract.py');
      expect(resources).toContain('references/REFERENCE.md');
      expect(resources).not.toContain('SKILL.md');
    });

    it('returns empty array for skill with no extra files', async () => {
      const skillDir = join(tempDir, 'bare-skill');
      await mkdir(skillDir, { recursive: true });
      await writeFile(join(skillDir, 'SKILL.md'), '---\nname: x\ndescription: x\n---\n');

      const registry = new SkillRegistry();
      registry.register(
        makeEntry({ name: 'bare-skill', baseDir: skillDir, location: join(skillDir, 'SKILL.md') })
      );

      const resources = registry.listResources('bare-skill');
      expect(resources).toEqual([]);
    });

    it('returns empty array for unknown skill', () => {
      const registry = new SkillRegistry();
      const resources = registry.listResources('nonexistent');
      expect(resources).toEqual([]);
    });
  });
});
