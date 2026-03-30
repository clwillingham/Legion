import { resolve } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { Storage } from './Storage.js';
import { Config } from '../config/Config.js';
import { Collective } from '../collective/Collective.js';
import { ToolRegistry } from '../tools/ToolRegistry.js';
import { RuntimeRegistry } from '../runtime/RuntimeRegistry.js';
import { EventBus } from '../events/EventBus.js';
import {
  createDefaultParticipants,
  type DefaultParticipantOptions,
} from '../collective/defaults.js';
import { communicateTool } from '../tools/communicate.js';
import { fileReadTool } from '../tools/file-read.js';
import { fileWriteTool } from '../tools/file-write.js';
import { collectiveTools } from '../tools/collective-tools.js';
import { agentTools } from '../tools/agent-tools.js';
import { fileTools } from '../tools/file-tools.js';
import { processTools } from '../tools/process-tools.js';
import { approvalTools } from '../tools/approval-tools.js';
import { PendingApprovalRegistry } from '../authorization/PendingApprovalRegistry.js';
import { WorkspaceToolLoader } from '../tools/WorkspaceToolLoader.js';
import { TriggerRegistry } from '../triggers/TriggerRegistry.js';
import { TriggerDaemon } from '../triggers/TriggerDaemon.js';
import { createTriggerTools } from '../tools/trigger-tools.js';
import { cronTrigger } from '../triggers/built-in/cron.js';
import { delayTrigger } from '../triggers/built-in/delay.js';
import { inboxMessageTrigger } from '../triggers/built-in/inbox-message.js';
import { loadWorkspaceTriggerTypes } from '../triggers/workspace-trigger-loader.js';
import type { Session } from '../communication/Session.js';
import { AuthEngine } from '../authorization/AuthEngine.js';
import type { RuntimeContext } from '../runtime/ParticipantRuntime.js';
import type { AnyParticipantConfig } from '../collective/Participant.js';
import { ApprovalLog } from '../authorization/ApprovalLog.js';

/**
 * Workspace — the root context for a Legion project.
 *
 * A workspace is tied to a directory on disk. It owns:
 * - Config (layered configuration)
 * - Storage (.legion/ directory)
 * - Collective (participant registry)
 * - ToolRegistry
 * - RuntimeRegistry
 * - EventBus
 */
export class Workspace {
  readonly root: string;
  readonly config: Config;
  readonly storage: Storage;
  readonly collective: Collective;
  readonly toolRegistry: ToolRegistry;
  readonly runtimeRegistry: RuntimeRegistry;
  readonly eventBus: EventBus;

  /**
   * Shared registry for paused agent conversations awaiting caller approval.
   * One instance per Workspace, shared across all sessions and contexts.
   */
  readonly pendingApprovalRegistry: PendingApprovalRegistry;

  private triggerRegistry: TriggerRegistry | null = null;
  private triggerDaemon: TriggerDaemon | null = null;
  private _activeSession: Session | null = null;
  private readonly _authEngine: AuthEngine;

  constructor(root: string) {
    this.root = resolve(root);
    this.config = new Config(this.root);
    this.storage = new Storage(resolve(this.root, '.legion'));
    this.collective = new Collective(this.storage);
    this.toolRegistry = new ToolRegistry();
    this.runtimeRegistry = new RuntimeRegistry();
    this.eventBus = new EventBus();
    this.pendingApprovalRegistry = new PendingApprovalRegistry();
    const approvalLog = new ApprovalLog(this.storage.scope('sessions'));
    this._authEngine = new AuthEngine({ approvalLog, eventBus: this.eventBus });
  }

  /**
   * Initialize the workspace — create directories, defaults, load config & collective.
   *
   * If `createDefaults` is true (the default for fresh workspaces), generates
   * the default User, UR Agent, and Resource Agent participant files.
   */
  async initialize(options?: { skipDefaults?: boolean }): Promise<void> {
    // Ensure .legion directory structure exists
    await mkdir(resolve(this.root, '.legion', 'sessions'), {
      recursive: true,
    });
    await mkdir(resolve(this.root, '.legion', 'collective', 'participants'), {
      recursive: true,
    });

    // Create .legion/.gitignore
    await this.writeGitignore();

    // Load config (may not exist yet on first init)
    await this.config.load();

    // Register all built-in tools
    this.registerBuiltinTools();

    // Load workspace tools from the configured toolsDir
    const toolsDir = resolve(this.root, this.config.get('toolsDir') ?? './tools');
    const toolLoader = new WorkspaceToolLoader(toolsDir, this.toolRegistry);
    await toolLoader.load();

    // Start trigger daemon if enabled
    const daemonConfig = this.config.get('triggerDaemon');
    if (daemonConfig?.enabled) {
      const registryPath = resolve(this.root, daemonConfig.registryPath);
      const triggersDir = resolve(this.root, this.config.get('triggersDir') ?? './triggers');
      const customTriggerTypes = await loadWorkspaceTriggerTypes(triggersDir);
      const allTypes = [cronTrigger, delayTrigger, inboxMessageTrigger, ...customTriggerTypes];

      this.triggerRegistry = new TriggerRegistry(registryPath);
      this.triggerDaemon = new TriggerDaemon({
        registry: this.triggerRegistry,
        triggerTypes: allTypes,
        onAction: async (action, event) => {
          const session = this._activeSession;
          if (!session) return;
          const participant = session.collective.get(action.invokeAgent);
          if (!participant) return; // agent deleted since trigger was registered
          const payload =
            Object.keys(event).length > 0
              ? `${action.context}\n\nEvent data:\n${JSON.stringify(event, null, 2)}`
              : action.context;
          await session.send(
            action.invokeAgent,
            action.invokeAgent,
            payload,
            undefined,
            this._buildTriggerContext(participant, session),
          );
        },
        onNotify: async (participantId, message) => {
          const session = this._activeSession;
          if (!session) return;
          const participant = session.collective.get(participantId);
          if (!participant) return; // participant deleted since trigger was registered
          await session.send(
            participantId,
            participantId,
            message,
            undefined,
            this._buildTriggerContext(participant, session),
          );
        },
        daemonTickMs: daemonConfig.daemonTickMs,
        eventBus: this.eventBus,
      });

      const knownTypes = allTypes.map(t => t.name);
      const { registerTrigger, cancelTrigger, listTriggers, updateTrigger } =
        createTriggerTools(this.triggerRegistry, knownTypes);
      this.toolRegistry.register(registerTrigger);
      this.toolRegistry.register(cancelTrigger);
      this.toolRegistry.register(listTriggers);
      this.toolRegistry.register(updateTrigger);

      await this.triggerDaemon.start();
    }

    // Create default participants if this is a fresh workspace
    if (!options?.skipDefaults) {
      await this.createDefaultParticipants();
    }

    // Load collective from disk
    await this.collective.load();
  }

  private _buildTriggerContext(participant: AnyParticipantConfig, session: Session): RuntimeContext {
    return {
      participant,
      conversation: null as never,
      session,
      communicationDepth: 0,
      toolRegistry: this.toolRegistry,
      config: this.config,
      eventBus: this.eventBus,
      storage: this.storage,
      workspaceRoot: this.root,
      authEngine: this._authEngine,
      pendingApprovalRegistry: this.pendingApprovalRegistry,
    };
  }

  /**
   * Register all built-in tools with the tool registry.
   *
   * Called during initialize(). Skips tools that are already registered
   * so this is safe to call multiple times.
   */
  private registerBuiltinTools(): void {
    const allTools = [
      communicateTool,
      fileReadTool,
      fileWriteTool,
      ...collectiveTools,
      ...agentTools,
      ...fileTools,
      ...processTools,
      ...approvalTools,
    ];

    for (const tool of allTools) {
      if (!this.toolRegistry.has(tool.name)) {
        this.toolRegistry.register(tool);
      }
    }
  }

  /**
   * Create default participants (User, UR Agent, Resource Agent).
   *
   * Only creates participants that don't already exist on disk,
   * so re-running init won't overwrite customizations.
   */
  async createDefaultParticipants(options?: DefaultParticipantOptions): Promise<string[]> {
    const created: string[] = [];
    const defaults = createDefaultParticipants({
      defaultProvider: options?.defaultProvider ?? (this.config.get('defaultProvider') as 'anthropic' | 'openai' | 'openrouter' | undefined),
      defaultModel: options?.defaultModel,
      userName: options?.userName,
      userMedium: options?.userMedium,
    });

    for (const participant of Object.values(defaults)) {
      const filePath = `collective/participants/${participant.id}.json`;
      const exists = await this.storage.exists(filePath);
      if (!exists) {
        await this.storage.writeJSON(filePath, participant);
        created.push(participant.id);
      }
    }

    return created;
  }

  /**
   * Write the .legion/.gitignore file.
   *
   * Ignores session data (transient) but tracks the collective (important).
   */
  private async writeGitignore(): Promise<void> {
    const gitignorePath = resolve(this.root, '.legion', '.gitignore');
    const content = [
      '# Legion workspace',
      '# Track the collective (agent definitions), ignore session data',
      '',
      '# Session data is transient — conversation logs, locks, etc.',
      'sessions/',
      '',
      '# Keep the collective — these are your agent definitions',
      '!collective/',
      '',
      '# Config is per-workspace, track it',
      '!config.json',
      '',
    ].join('\n');

    await writeFile(gitignorePath, content, 'utf-8');
  }

  /**
   * Shut down the workspace — stops the trigger daemon if running.
   */
  async shutdown(): Promise<void> {
    this.setActiveSession(null);
    await this.triggerDaemon?.stop();
  }

  /**
   * Register the currently active session so trigger actions can be routed into it.
   * Call this whenever the active session changes (startup, session switch).
   * Pass null to unregister (e.g. before shutdown).
   */
  setActiveSession(session: Session | null): void {
    this._activeSession = session;
  }

  /**
   * Persist the collective to disk.
   */
  async saveCollective(): Promise<void> {
    const participants = this.collective.list();
    for (const p of participants) {
      await this.storage.writeJSON(`collective/participants/${p.id}.json`, p);
    }
  }

  /**
   * Check if a workspace has been initialized (has .legion directory).
   */
  static async isInitialized(root: string): Promise<boolean> {
    const storage = new Storage(resolve(root, '.legion'));
    return storage.exists('.');
  }
}
