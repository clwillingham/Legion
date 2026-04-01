import { resolve } from 'node:path';
import { homedir } from 'node:os';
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
import { SkillLoader } from '../skills/SkillLoader.js';
import { SkillRegistry } from '../skills/SkillRegistry.js';
import { skillTools } from '../skills/skill-tools.js';
import { ServiceManager } from '../services/ServiceManager.js';
import { ServiceRuntime } from '../services/ServiceRuntime.js';
import { CronService } from '../services/built-in/cron.js';
import { loadWorkspaceServiceTypes } from '../services/service-loader.js';
import { cronTools } from '../tools/cron-tools.js';
import { serviceTools } from '../tools/service-tools.js';
import type { Session } from '../communication/Session.js';
import { AuthEngine } from '../authorization/AuthEngine.js';
import { ApprovalLog } from '../authorization/ApprovalLog.js';
import type { ServiceConfig } from '../collective/Participant.js';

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
  readonly skillRegistry: SkillRegistry;

  /**
   * Shared registry for paused agent conversations awaiting caller approval.
   * One instance per Workspace, shared across all sessions and contexts.
   */
  readonly pendingApprovalRegistry: PendingApprovalRegistry;

  private _serviceManager: ServiceManager | null = null;
  private _activeSession: Session | null = null;

  /** Access the service manager. Available after initialize(). */
  get serviceManager(): ServiceManager | null {
    return this._serviceManager;
  }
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
    this.skillRegistry = new SkillRegistry();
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

    // Load skills from project and user directories
    const skillLoader = new SkillLoader();
    const skillLocations = [
      { path: resolve(this.root, '.agents', 'skills'), scope: 'project' as const },
      { path: resolve(homedir(), '.agents', 'skills'), scope: 'user' as const },
    ];
    const skillEntries = await skillLoader.load(skillLocations);
    for (const entry of skillEntries) {
      this.skillRegistry.register(entry);
    }

    // Register skill tools
    for (const tool of skillTools) {
      if (!this.toolRegistry.has(tool.name)) {
        this.toolRegistry.register(tool);
      }
    }

    // Initialize service manager if enabled
    const servicesConfig = this.config.get('services');
    if (servicesConfig?.enabled !== false) {
      this._serviceManager = new ServiceManager({
        toolRegistry: this.toolRegistry,
        config: this.config,
        eventBus: this.eventBus,
        storage: this.storage,
        workspaceRoot: this.root,
        authEngine: this._authEngine,
        pendingApprovalRegistry: this.pendingApprovalRegistry,
      });

      // Register built-in service types
      this._serviceManager.registerType(new CronService());

      // Load custom service types from workspace
      const servicesDir = resolve(this.root, servicesConfig?.servicesDir ?? './services');
      const customTypes = await loadWorkspaceServiceTypes(servicesDir);
      for (const type of customTypes) {
        this._serviceManager.registerType(type);
      }

      // Register service and cron tools
      for (const tool of [...serviceTools, ...cronTools]) {
        if (!this.toolRegistry.has(tool.name)) {
          this.toolRegistry.register(tool);
        }
      }

      // Register ServiceRuntime for 'service' participant type
      this.runtimeRegistry.register('service', () => new ServiceRuntime(this._serviceManager!));
    }

    // Create default participants if this is a fresh workspace
    if (!options?.skipDefaults) {
      await this.createDefaultParticipants();
    }

    // Load collective from disk
    await this.collective.load();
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
   * Shut down the workspace — stops all services.
   */
  async shutdown(): Promise<void> {
    await this._serviceManager?.stopAll();
    this.setActiveSession(null);
  }

  /**
   * Register the currently active session so services can be routed into it.
   * Call this whenever the active session changes (startup, session switch).
   * Pass null to unregister (e.g. before shutdown).
   */
  setActiveSession(session: Session | null): void {
    this._activeSession = session;
    this._serviceManager?.setSession(session);
  }

  /**
   * Start all services with autoStart: true.
   * Call this after setActiveSession() so services have a session to work with.
   */
  async startServices(): Promise<void> {
    if (!this._serviceManager || !this._activeSession) return;

    const participants = this.collective.list();
    for (const p of participants) {
      if (p.type === 'service' && (p as ServiceConfig).autoStart !== false) {
        try {
          await this._serviceManager.start(p as ServiceConfig);
        } catch (error) {
          // Log startup failure via eventBus but don't fail workspace initialization
          this.eventBus.emit({
            type: 'service:error' as const,
            serviceId: p.id,
            serviceType: (p as ServiceConfig).serviceType,
            error: error instanceof Error ? error.message : String(error),
            errorAction: 'stop',
            timestamp: new Date(),
          });
        }
      }
    }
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
