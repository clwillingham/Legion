import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'
import { existsSync } from 'node:fs'
import { TriggerEntrySchema, type TriggerEntry } from './TriggerEntry.js'
import { z } from 'zod'

export class TriggerRegistry {
  constructor(private readonly registryPath: string) {}

  async load(): Promise<TriggerEntry[]> {
    if (!existsSync(this.registryPath)) return []
    const raw = await readFile(this.registryPath, 'utf-8')
    const parsed = z.array(TriggerEntrySchema).safeParse(JSON.parse(raw))
    if (!parsed.success) throw new Error(`Invalid trigger registry: ${parsed.error.message}`)
    return parsed.data
  }

  async add(entry: TriggerEntry): Promise<void> {
    const entries = await this.load()
    entries.push(entry)
    await this.persist(entries)
  }

  async remove(id: string): Promise<void> {
    const entries = await this.load()
    await this.persist(entries.filter(e => e.id !== id))
  }

  async update(id: string, changes: Partial<TriggerEntry>): Promise<void> {
    const entries = await this.load()
    const idx = entries.findIndex(e => e.id === id)
    if (idx === -1) throw new Error(`Trigger ${id} not found`)
    entries[idx] = { ...entries[idx], ...changes }
    await this.persist(entries)
  }

  async setActive(id: string, active: boolean): Promise<void> {
    await this.update(id, { active })
  }

  private async persist(entries: TriggerEntry[]): Promise<void> {
    await mkdir(dirname(this.registryPath), { recursive: true })
    await writeFile(this.registryPath, JSON.stringify(entries, null, 2), 'utf-8')
  }
}
