import type { ServiceType, ServiceInstance, ErrorAction } from './ServiceType.js';
import { createServiceContext } from './ServiceContext.js';
import type { ServiceConfig } from '../collective/Participant.js';
import type { Session } from '../communication/Session.js';
import type { ToolRegistry } from '../tools/ToolRegistry.js';
import type { Config } from '../config/Config.js';
import type { EventBus } from '../events/EventBus.js';
import type { Storage } from '../workspace/Storage.js';
import type { AuthEngine } from '../authorization/AuthEngine.js';
import type { PendingApprovalRegistry } from '../authorization/PendingApprovalRegistry.js';
import type { ServiceContext } from './ServiceContext.js';

export interface ServiceManagerOptions {
  session?: Session;
  toolRegistry: ToolRegistry;
  config: Config;
  eventBus: EventBus;
  storage: Storage;
  workspaceRoot: string;
  authEngine: AuthEngine;
  pendingApprovalRegistry: PendingApprovalRegistry;
}

interface RunningService {
  config: ServiceConfig;
  instance: ServiceInstance;
  abortController: AbortController;
  startedAt: Date;
  runPromise: Promise<void>;
}

export interface RunningServiceInfo {
  id: string;
  serviceType: string;
  name: string;
  startedAt: Date;
}

export interface ServiceTypeInfo {
  name: string;
  description: string;
  canReceive: boolean;
}

export class ServiceManager {
  private types = new Map<string, ServiceType>();
  private instances = new Map<string, RunningService>();
  private options: ServiceManagerOptions;
  private _session: Session | null;

  constructor(options: ServiceManagerOptions) {
    this.options = options;
    this._session = options.session ?? null;
  }

  setSession(session: Session | null): void {
    this._session = session;
  }

  registerType(type: ServiceType): void {
    this.types.set(type.name, type);
  }

  async start(config: ServiceConfig): Promise<void> {
    const type = this.types.get(config.serviceType);
    if (!type) {
      throw new Error(
        `Unknown service type "${config.serviceType}". ` +
          `Available: ${Array.from(this.types.keys()).join(', ')}`,
      );
    }

    const instance = type.create(config.serviceConfig ?? {});
    const abortController = new AbortController();

    const session = this._session;
    if (!session) {
      throw new Error('Cannot start service: no active session');
    }

    const context = this.buildContext(config, abortController, session);

    this.options.eventBus.emit({
      type: 'service:started' as const,
      serviceId: config.id,
      serviceType: config.serviceType,
      timestamp: new Date(),
    });

    const runPromise = this.runWithErrorHandling(instance, config, context, abortController);

    this.instances.set(config.id, {
      config,
      instance,
      abortController,
      startedAt: new Date(),
      runPromise,
    });
  }

  async stop(serviceId: string): Promise<void> {
    const running = this.instances.get(serviceId);
    if (!running) return;

    running.abortController.abort();

    try {
      await running.instance.stop?.();
    } catch {
      // swallow stop errors
    }

    await Promise.race([
      running.runPromise,
      new Promise<void>((resolve) => setTimeout(resolve, 5000)),
    ]);

    this.instances.delete(serviceId);

    this.options.eventBus.emit({
      type: 'service:stopped' as const,
      serviceId,
      serviceType: running.config.serviceType,
      reason: 'manual' as const,
      timestamp: new Date(),
    });
  }

  async stopAll(): Promise<void> {
    const ids = [...this.instances.keys()];
    await Promise.all(ids.map((id) => this.stop(id)));
  }

  getInstance(serviceId: string): ServiceInstance | undefined {
    return this.instances.get(serviceId)?.instance;
  }

  getInstanceByType(typeName: string): ServiceInstance | undefined {
    for (const running of this.instances.values()) {
      if (running.config.serviceType === typeName) {
        return running.instance;
      }
    }
    return undefined;
  }

  listRunning(): RunningServiceInfo[] {
    return Array.from(this.instances.values()).map((r) => ({
      id: r.config.id,
      serviceType: r.config.serviceType,
      name: r.config.name,
      startedAt: r.startedAt,
    }));
  }

  listTypes(): ServiceTypeInfo[] {
    return [...this.types.values()].map((type) => ({
      name: type.name,
      description: type.description,
      canReceive: type.canReceive ?? false,
    }));
  }

  buildContext(
    config: ServiceConfig,
    abortController: AbortController,
    session: Session,
  ): ServiceContext {
    return createServiceContext({
      participantId: config.id,
      participant: config,
      abortController,
      session,
      toolRegistry: this.options.toolRegistry,
      config: this.options.config,
      eventBus: this.options.eventBus,
      storage: this.options.storage,
      workspaceRoot: this.options.workspaceRoot,
      authEngine: this.options.authEngine,
      pendingApprovalRegistry: this.options.pendingApprovalRegistry,
    });
  }

  private async runWithErrorHandling(
    instance: ServiceInstance,
    config: ServiceConfig,
    context: ServiceContext,
    abortController: AbortController,
  ): Promise<void> {
    try {
      await instance.run(context);
      // If aborted, stop() handles cleanup and events
      if (abortController.signal.aborted) return;
      this.instances.delete(config.id);
      this.options.eventBus.emit({
        type: 'service:stopped' as const,
        serviceId: config.id,
        serviceType: config.serviceType,
        reason: 'completed' as const,
        timestamp: new Date(),
      });
    } catch (error) {
      // If aborted, stop() handles cleanup and events
      if (abortController.signal.aborted) return;
      const err = error instanceof Error ? error : new Error(String(error));
      let errorAction: ErrorAction = { action: 'stop' };

      if (instance.onError) {
        try {
          errorAction = await instance.onError(err, config.serviceConfig ?? {}, context);
        } catch {
          errorAction = { action: 'stop' };
        }
      }

      this.options.eventBus.emit({
        type: 'service:error' as const,
        serviceId: config.id,
        serviceType: config.serviceType,
        error: err.message,
        errorAction: errorAction.action,
        timestamp: new Date(),
      });

      if (errorAction.action === 'restart') {
        this.instances.delete(config.id);
        const delayMs = 'delayMs' in errorAction ? errorAction.delayMs : undefined;
        if (delayMs && delayMs > 0) {
          await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
        }
        await this.start(config);
      } else {
        this.instances.delete(config.id);
        if ('notify' in errorAction && errorAction.notify) {
          const session = this._session;
          if (session) {
            try {
              await session.send(
                config.id,
                errorAction.notify,
                `Service "${config.name}" stopped due to error: ${err.message}`,
                undefined,
                {
                  participant: config,
                  conversation: null as never,
                  session,
                  communicationDepth: 0,
                  toolRegistry: this.options.toolRegistry,
                  config: this.options.config,
                  eventBus: this.options.eventBus,
                  storage: this.options.storage,
                  workspaceRoot: this.options.workspaceRoot,
                  authEngine: this.options.authEngine,
                  pendingApprovalRegistry: this.options.pendingApprovalRegistry,
                },
              );
            } catch {
              // Best-effort notification
            }
          }
        }
        this.options.eventBus.emit({
          type: 'service:stopped' as const,
          serviceId: config.id,
          serviceType: config.serviceType,
          reason: 'error' as const,
          timestamp: new Date(),
        });
      }
    }
  }
}
