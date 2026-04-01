import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { loadWorkspaceServiceTypes } from './service-loader.js';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp } from 'node:fs/promises';

describe('loadWorkspaceServiceTypes', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'legion-service-loader-'));
  });

  afterEach(() => rmSync(dir, { recursive: true }));

  it('returns empty array when directory does not exist', async () => {
    const types = await loadWorkspaceServiceTypes(join(dir, 'nonexistent'));
    expect(types).toEqual([]);
  });

  it('loads a valid service type from .mjs file', async () => {
    writeFileSync(
      join(dir, 'test-service.mjs'),
      `export default {
        name: 'test',
        description: 'A test service',
        create(config) {
          return {
            async run(context) {}
          };
        }
      };`,
    );

    const types = await loadWorkspaceServiceTypes(dir);
    expect(types).toHaveLength(1);
    expect(types[0].name).toBe('test');
  });

  it('skips files without valid service type exports', async () => {
    writeFileSync(
      join(dir, 'invalid.mjs'),
      `export default { foo: 'bar' };`,
    );

    const types = await loadWorkspaceServiceTypes(dir);
    expect(types).toHaveLength(0);
  });

  it('ignores non-js files', async () => {
    writeFileSync(join(dir, 'readme.md'), '# not a service');
    const types = await loadWorkspaceServiceTypes(dir);
    expect(types).toHaveLength(0);
  });
});
