export interface TriggerType<TConfig = Record<string, unknown>> {
  name: string
  description: string
  configSchema: Record<string, unknown> // JSON Schema
  create(config: TConfig): AsyncGenerator<Record<string, unknown>>
}
