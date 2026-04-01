import { readFile } from 'node:fs/promises';
import { readdirSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { SkillEntry } from './SkillEntry.js';

const SCOPE_PRECEDENCE: Record<string, number> = {
  project: 0,
  user: 1,
  builtin: 2,
};

export class SkillRegistry {
  private skills: Map<string, SkillEntry> = new Map();

  register(entry: SkillEntry): void {
    const existing = this.skills.get(entry.name);
    if (existing) {
      const existingPrecedence = SCOPE_PRECEDENCE[existing.scope] ?? 99;
      const newPrecedence = SCOPE_PRECEDENCE[entry.scope] ?? 99;

      if (newPrecedence < existingPrecedence) {
        // New entry has higher precedence (lower number), replace
        console.warn(
          `[SkillRegistry] Skill "${entry.name}" (${entry.scope}) shadows existing (${existing.scope})`,
        );
        this.skills.set(entry.name, entry);
      } else {
        // Existing entry has higher or equal precedence, keep it
        console.warn(
          `[SkillRegistry] Skill "${entry.name}" (${entry.scope}) shadowed by existing (${existing.scope})`,
        );
      }
      return;
    }
    this.skills.set(entry.name, entry);
  }

  get(name: string): SkillEntry | undefined {
    return this.skills.get(name);
  }

  has(name: string): boolean {
    return this.skills.has(name);
  }

  list(): SkillEntry[] {
    return Array.from(this.skills.values());
  }

  async loadBody(name: string): Promise<string> {
    const entry = this.skills.get(name);
    if (!entry) {
      throw new Error(`Skill not found: ${name}`);
    }

    const content = await readFile(entry.location, 'utf-8');
    return this.stripFrontmatter(content);
  }

  listResources(name: string): string[] {
    const entry = this.skills.get(name);
    if (!entry) return [];

    if (!existsSync(entry.baseDir)) return [];

    const resources: string[] = [];
    this.walkDir(entry.baseDir, entry.baseDir, resources);
    return resources;
  }

  private walkDir(dir: string, baseDir: string, results: string[]): void {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        this.walkDir(fullPath, baseDir, results);
      } else if (entry.isFile()) {
        const rel = relative(baseDir, fullPath);
        if (rel !== 'SKILL.md') {
          results.push(rel);
        }
      }
    }
  }

  private stripFrontmatter(content: string): string {
    const trimmed = content.trimStart();
    if (!trimmed.startsWith('---')) return content;

    const endIndex = trimmed.indexOf('---', 3);
    if (endIndex === -1) return content;

    return trimmed.slice(endIndex + 3).trim();
  }
}
