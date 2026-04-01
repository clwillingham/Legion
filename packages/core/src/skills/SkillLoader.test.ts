import { SkillLoader } from './SkillLoader.js';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

describe('SkillLoader', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'legion-skills-'));
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true });
  });

  it('returns empty array when directory does not exist', async () => {
    const loader = new SkillLoader();
    const entries = await loader.load([{ path: join(tempDir, 'nonexistent'), scope: 'project' }]);
    expect(entries).toEqual([]);
  });

  it('returns empty array when directory is empty', async () => {
    const loader = new SkillLoader();
    const entries = await loader.load([{ path: tempDir, scope: 'project' }]);
    expect(entries).toEqual([]);
  });

  it('discovers a valid skill with frontmatter', async () => {
    const skillDir = join(tempDir, 'my-skill');
    await mkdir(skillDir, { recursive: true });
    await writeFile(
      join(skillDir, 'SKILL.md'),
      `---
name: my-skill
description: A test skill for doing things
---

# My Skill

Instructions here.
`
    );

    const loader = new SkillLoader();
    const entries = await loader.load([{ path: tempDir, scope: 'project' }]);

    expect(entries).toHaveLength(1);
    expect(entries[0].name).toBe('my-skill');
    expect(entries[0].description).toBe('A test skill for doing things');
    expect(entries[0].baseDir).toBe(skillDir);
    expect(entries[0].location).toBe(join(skillDir, 'SKILL.md'));
    expect(entries[0].scope).toBe('project');
  });

  it('discovers multiple skills', async () => {
    for (const name of ['skill-a', 'skill-b']) {
      const dir = join(tempDir, name);
      await mkdir(dir, { recursive: true });
      await writeFile(
        join(dir, 'SKILL.md'),
        `---\nname: ${name}\ndescription: Skill ${name}\n---\nContent`
      );
    }

    const loader = new SkillLoader();
    const entries = await loader.load([{ path: tempDir, scope: 'user' }]);
    expect(entries).toHaveLength(2);
    const names = entries.map(e => e.name).sort();
    expect(names).toEqual(['skill-a', 'skill-b']);
  });

  it('skips subdirectories without SKILL.md', async () => {
    const notSkill = join(tempDir, 'not-a-skill');
    await mkdir(notSkill, { recursive: true });
    await writeFile(join(notSkill, 'README.md'), 'not a skill');

    const loader = new SkillLoader();
    const entries = await loader.load([{ path: tempDir, scope: 'project' }]);
    expect(entries).toEqual([]);
  });

  it('skips skills with missing description', async () => {
    const skillDir = join(tempDir, 'bad-skill');
    await mkdir(skillDir, { recursive: true });
    await writeFile(
      join(skillDir, 'SKILL.md'),
      `---\nname: bad-skill\n---\nContent`
    );

    const loader = new SkillLoader();
    const entries = await loader.load([{ path: tempDir, scope: 'project' }]);
    expect(entries).toEqual([]);
  });

  it('skips skills with unparseable YAML', async () => {
    const skillDir = join(tempDir, 'broken-skill');
    await mkdir(skillDir, { recursive: true });
    await writeFile(
      join(skillDir, 'SKILL.md'),
      `---\n: broken: yaml: [unclosed\n---\nContent`
    );

    const loader = new SkillLoader();
    const entries = await loader.load([{ path: tempDir, scope: 'project' }]);
    expect(entries).toEqual([]);
  });

  it('loads skill with optional metadata and compatibility', async () => {
    const skillDir = join(tempDir, 'rich-skill');
    await mkdir(skillDir, { recursive: true });
    await writeFile(
      join(skillDir, 'SKILL.md'),
      `---
name: rich-skill
description: A skill with metadata
metadata:
  author: test-author
  version: "1.0"
compatibility: Requires Python 3.14+
---

Instructions.
`
    );

    const loader = new SkillLoader();
    const entries = await loader.load([{ path: tempDir, scope: 'project' }]);

    expect(entries).toHaveLength(1);
    expect(entries[0].metadata).toEqual({ author: 'test-author', version: '1.0' });
    expect(entries[0].compatibility).toBe('Requires Python 3.14+');
  });

  it('loads from multiple locations', async () => {
    const projectDir = join(tempDir, 'project-skills');
    const userDir = join(tempDir, 'user-skills');

    for (const [dir, scope, name] of [
      [projectDir, 'project', 'proj-skill'],
      [userDir, 'user', 'user-skill'],
    ] as const) {
      const skillDir = join(dir, name);
      await mkdir(skillDir, { recursive: true });
      await writeFile(
        join(skillDir, 'SKILL.md'),
        `---\nname: ${name}\ndescription: A ${scope} skill\n---\nContent`
      );
    }

    const loader = new SkillLoader();
    const entries = await loader.load([
      { path: projectDir, scope: 'project' },
      { path: userDir, scope: 'user' },
    ]);

    expect(entries).toHaveLength(2);
    expect(entries.find(e => e.name === 'proj-skill')?.scope).toBe('project');
    expect(entries.find(e => e.name === 'user-skill')?.scope).toBe('user');
  });

  it('skips .git and node_modules directories', async () => {
    const gitDir = join(tempDir, '.git');
    await mkdir(gitDir, { recursive: true });
    await writeFile(
      join(gitDir, 'SKILL.md'),
      `---\nname: git-skill\ndescription: Should be skipped\n---\nContent`
    );

    const loader = new SkillLoader();
    const entries = await loader.load([{ path: tempDir, scope: 'project' }]);
    expect(entries).toEqual([]);
  });
});
