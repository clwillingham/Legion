import { readdir, readFile, access } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parse as parseYaml } from 'yaml';
import type { SkillEntry } from './SkillEntry.js';

export interface SkillLocation {
  path: string;
  scope: 'project' | 'user' | 'builtin';
}

const SKIP_DIRS = new Set(['.git', 'node_modules', '.DS_Store']);

export class SkillLoader {
  async load(locations: SkillLocation[]): Promise<SkillEntry[]> {
    const entries: SkillEntry[] = [];

    for (const location of locations) {
      const dirExists = await access(location.path)
        .then(() => true)
        .catch(() => false);
      if (!dirExists) continue;

      const children = await readdir(location.path, { withFileTypes: true });

      for (const child of children) {
        if (!child.isDirectory() || SKIP_DIRS.has(child.name)) continue;

        const skillDir = resolve(join(location.path, child.name));
        const skillFile = join(skillDir, 'SKILL.md');

        const fileExists = await access(skillFile)
          .then(() => true)
          .catch(() => false);
        if (!fileExists) continue;

        try {
          const content = await readFile(skillFile, 'utf-8');
          const entry = this.parseSkillFile(content, skillFile, skillDir, location.scope);
          if (entry) {
            entries.push(entry);
          }
        } catch (err) {
          console.warn(`[SkillLoader] Failed to read ${skillFile}:`, err);
        }
      }
    }

    return entries;
  }

  private parseSkillFile(
    content: string,
    location: string,
    baseDir: string,
    scope: 'project' | 'user' | 'builtin',
  ): SkillEntry | null {
    const frontmatter = this.extractFrontmatter(content);
    if (!frontmatter) {
      console.warn(`[SkillLoader] No valid frontmatter in ${location}`);
      return null;
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = parseYaml(frontmatter);
    } catch {
      console.warn(`[SkillLoader] Unparseable YAML in ${location}`);
      return null;
    }

    if (!parsed || typeof parsed !== 'object') {
      console.warn(`[SkillLoader] YAML is not an object in ${location}`);
      return null;
    }

    const name = parsed.name;
    const description = parsed.description;

    if (typeof name !== 'string' || name.length === 0) {
      console.warn(`[SkillLoader] Missing or invalid name in ${location}`);
      return null;
    }

    if (typeof description !== 'string' || description.length === 0) {
      console.warn(`[SkillLoader] Missing or empty description in ${location}, skipping`);
      return null;
    }

    const entry: SkillEntry = {
      name,
      description,
      location,
      baseDir,
      scope,
    };

    if (parsed.metadata && typeof parsed.metadata === 'object') {
      const meta: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed.metadata as Record<string, unknown>)) {
        meta[k] = String(v);
      }
      entry.metadata = meta;
    }

    if (typeof parsed.compatibility === 'string') {
      entry.compatibility = parsed.compatibility;
    }

    return entry;
  }

  private extractFrontmatter(content: string): string | null {
    const trimmed = content.trimStart();
    if (!trimmed.startsWith('---')) return null;

    const endIndex = trimmed.indexOf('---', 3);
    if (endIndex === -1) return null;

    return trimmed.slice(3, endIndex).trim();
  }
}
