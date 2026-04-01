import type { ServiceType, ServiceInstance, JSONSchema, ErrorAction } from './ServiceType.js';
import type { ServiceContext } from './ServiceContext.js';

export abstract class BaseService implements ServiceType, ServiceInstance {
  abstract name: string;
  abstract description: string;
  configSchema?: JSONSchema;
  canReceive = false;

  create(_config: Record<string, unknown>): ServiceInstance {
    return this;
  }

  abstract run(context: ServiceContext): Promise<void>;
  onMessage?(_message: string, _context: ServiceContext): Promise<string>;
  onError?(
    _error: Error,
    _config: Record<string, unknown>,
    _context: ServiceContext,
  ): Promise<ErrorAction>;
  stop?(): Promise<void>;
}
