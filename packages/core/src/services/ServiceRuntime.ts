import { ParticipantRuntime } from '../runtime/ParticipantRuntime.js';
import type { RuntimeContext, RuntimeResult } from '../runtime/ParticipantRuntime.js';
import type { ServiceManager } from './ServiceManager.js';
import type { ServiceConfig } from '../collective/Participant.js';

export class ServiceRuntime extends ParticipantRuntime {
  constructor(private serviceManager: ServiceManager) {
    super();
  }

  async handleMessage(message: string, context: RuntimeContext): Promise<RuntimeResult> {
    const serviceConfig = context.participant as ServiceConfig;

    if (!serviceConfig.canReceive) {
      return {
        status: 'error',
        error: `Service "${serviceConfig.name}" does not accept incoming messages.`,
      };
    }

    const instance = this.serviceManager.getInstance(serviceConfig.id);
    if (!instance) {
      return {
        status: 'error',
        error: `Service "${serviceConfig.name}" is not currently running.`,
      };
    }

    if (!instance.onMessage) {
      return {
        status: 'error',
        error: `Service "${serviceConfig.name}" has no message handler.`,
      };
    }

    const serviceContext = this.serviceManager.buildContext(
      serviceConfig,
      new AbortController(),
      context.session,
    );
    const response = await instance.onMessage(message, serviceContext);

    return { status: 'success', response };
  }
}
