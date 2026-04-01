import type { ServiceContext } from './ServiceContext.js';

export type JSONSchema = Record<string, unknown>;

export type ErrorAction =
  | { action: 'restart'; delayMs?: number }
  | { action: 'stop'; notify?: string };

export interface ServiceInstance {
  run(context: ServiceContext): Promise<void>;
  onMessage?(message: string, context: ServiceContext): Promise<string>;
  onError?(
    error: Error,
    config: Record<string, unknown>,
    context: ServiceContext,
  ): Promise<ErrorAction>;
  stop?(): Promise<void>;
}

export interface ServiceType {
  name: string;
  description: string;
  configSchema?: JSONSchema;
  canReceive?: boolean;
  create(config: Record<string, unknown>): ServiceInstance;
}
