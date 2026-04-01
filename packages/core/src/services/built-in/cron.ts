import { BaseService } from '../BaseService.js';
import type { ServiceContext } from '../ServiceContext.js';
import type { ErrorAction } from '../ServiceType.js';
import { randomUUID } from 'node:crypto';

export interface CronJobConfig {
  schedule: string;
  targetAgent: string;
  message: string;
}

export interface CronJob {
  id: string;
  schedule: string;
  targetAgent: string;
  message: string;
  lastFired?: string;
  createdAt: string;
}

const STORAGE_KEY = 'cron-jobs.json';

/**
 * CronService — manages scheduled cron jobs that fire messages to agents.
 *
 * Jobs are persisted to service-scoped storage so they survive restarts.
 * The run loop checks every second for due jobs using cron expression matching.
 */
export class CronService extends BaseService {
  name = 'cron';
  description = 'Manages scheduled cron jobs that send messages to agents on a schedule';
  canReceive = false;
  configSchema = {
    type: 'object',
    properties: {},
  };

  private jobs = new Map<string, CronJob>();

  addJob(config: CronJobConfig): string {
    const id = randomUUID();
    const job: CronJob = {
      id,
      schedule: config.schedule,
      targetAgent: config.targetAgent,
      message: config.message,
      createdAt: new Date().toISOString(),
    };
    this.jobs.set(id, job);
    return id;
  }

  listJobs(): CronJob[] {
    return Array.from(this.jobs.values());
  }

  cancelJob(id: string): boolean {
    return this.jobs.delete(id);
  }

  getJob(id: string): CronJob | undefined {
    return this.jobs.get(id);
  }

  async onError(
    error: Error,
    _config: Record<string, unknown>,
    context: ServiceContext,
  ): Promise<ErrorAction> {
    try {
      await context.communicate('user', `Cron service error: ${error.message}. Restarting...`);
    } catch {
      // Best-effort notification
    }
    return { action: 'restart', delayMs: 5000 };
  }

  async run(context: ServiceContext): Promise<void> {
    // Load persisted jobs
    await this.loadJobs(context);

    while (!context.stopped.aborted) {
      const now = new Date();
      for (const job of this.jobs.values()) {
        if (this.isDue(job, now)) {
          await context.communicate(job.targetAgent, job.message);
          job.lastFired = now.toISOString();

          context.eventBus.emit({
            type: 'service:message:sent' as const,
            serviceId: context.participantId,
            targetId: job.targetAgent,
            timestamp: now,
          });
        }
      }

      // Persist after each tick
      await this.persistJobs(context);

      await context.sleep(1000);
    }

    // Persist on shutdown
    await this.persistJobs(context);
  }

  /**
   * Check if a cron job is due to fire.
   * Uses minute-level matching against the current time.
   */
  private isDue(job: CronJob, now: Date): boolean {
    // Parse cron expression: minute hour dayOfMonth month dayOfWeek
    const parts = job.schedule.split(/\s+/);
    if (parts.length < 5) return false;

    // Only fire once per minute — check if we already fired this minute
    if (job.lastFired) {
      const lastFired = new Date(job.lastFired);
      if (
        lastFired.getMinutes() === now.getMinutes() &&
        lastFired.getHours() === now.getHours() &&
        lastFired.getDate() === now.getDate() &&
        lastFired.getMonth() === now.getMonth()
      ) {
        return false;
      }
    }

    const [minute, hour, dayOfMonth, month, dayOfWeek] = parts;
    return (
      this.matchField(minute, now.getMinutes()) &&
      this.matchField(hour, now.getHours()) &&
      this.matchField(dayOfMonth, now.getDate()) &&
      this.matchField(month, now.getMonth() + 1) &&
      this.matchField(dayOfWeek, now.getDay())
    );
  }

  /** Match a single cron field (supports *, number, *\/n step, ranges, and comma-separated values). */
  private matchField(field: string, value: number): boolean {
    if (field === '*') return true;

    // */n — every n
    if (field.startsWith('*/')) {
      const step = parseInt(field.slice(2), 10);
      return !isNaN(step) && step > 0 && value % step === 0;
    }

    // Comma-separated values
    if (field.includes(',')) {
      return field.split(',').some((v) => parseInt(v, 10) === value);
    }

    // Range: a-b
    if (field.includes('-')) {
      const [start, end] = field.split('-').map((v) => parseInt(v, 10));
      return value >= start && value <= end;
    }

    // Exact match
    return parseInt(field, 10) === value;
  }

  private async loadJobs(context: ServiceContext): Promise<void> {
    try {
      const data = await context.storage.readJSON(STORAGE_KEY);
      if (Array.isArray(data)) {
        for (const job of data) {
          if (job.id && job.schedule && job.targetAgent && job.message) {
            this.jobs.set(job.id, job as CronJob);
          }
        }
      }
    } catch {
      // No saved jobs — fresh start
    }
  }

  private async persistJobs(context: ServiceContext): Promise<void> {
    try {
      await context.storage.writeJSON(STORAGE_KEY, Array.from(this.jobs.values()));
    } catch {
      // Best-effort persistence
    }
  }
}
