import type { Session } from '../communication/Session.js';
import type { ToolRegistry } from '../tools/ToolRegistry.js';
import type { Config } from '../config/Config.js';
import type { EventBus } from '../events/EventBus.js';
import type { Storage } from '../workspace/Storage.js';
import type { AuthEngine } from '../authorization/AuthEngine.js';
import type { PendingApprovalRegistry } from '../authorization/PendingApprovalRegistry.js';
import type { ToolResult } from '../tools/Tool.js';
import type { RuntimeResult } from '../runtime/ParticipantRuntime.js';
import type { ParticipantConfig } from '../collective/Participant.js';
import { ToolExecutor } from '../runtime/ToolExecutor.js';

export interface ServiceContext {
  participantId: string;
  stopped: AbortSignal;
  communicate(targetId: string, message: string): Promise<RuntimeResult>;
  callTool(toolName: string, args: unknown): Promise<ToolResult>;
  sleep(ms: number): Promise<void>;
  storage: Storage;
  eventBus: EventBus;
}

export interface ServiceContextOptions {
  participantId: string;
  participant: ParticipantConfig;
  abortController: AbortController;
  session: Session;
  toolRegistry: ToolRegistry;
  config: Config;
  eventBus: EventBus;
  storage: Storage;
  workspaceRoot: string;
  authEngine: AuthEngine;
  pendingApprovalRegistry: PendingApprovalRegistry;
}

export function createServiceContext(options: ServiceContextOptions): ServiceContext {
  const {
    participantId,
    participant,
    abortController,
    session,
    toolRegistry,
    config,
    eventBus,
    storage,
    workspaceRoot,
    authEngine,
    pendingApprovalRegistry,
  } = options;

  const scopedStorage = storage.scope(`services/${participantId}`);

  const runtimeContext = {
    participant,
    conversation: null as never,
    session,
    communicationDepth: 0,
    toolRegistry,
    config,
    eventBus,
    storage,
    workspaceRoot,
    authEngine,
    pendingApprovalRegistry,
  };

  const toolExecutor = new ToolExecutor(runtimeContext, authEngine);

  return {
    participantId,
    stopped: abortController.signal,
    eventBus,
    storage: scopedStorage,

    async communicate(targetId: string, message: string): Promise<RuntimeResult> {
      return session.send(participantId, targetId, message, undefined, runtimeContext);
    },

    async callTool(toolName: string, args: unknown): Promise<ToolResult> {
      const id = `svc-${participantId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      return toolExecutor.execute({ id, tool: toolName, args }, participant);
    },

    async sleep(ms: number): Promise<void> {
      if (abortController.signal.aborted) return;
      return new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms);
        abortController.signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true },
        );
      });
    },
  };
}
