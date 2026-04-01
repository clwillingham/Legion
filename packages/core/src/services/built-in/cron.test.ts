import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CronService, type CronJobConfig } from './cron.js';
import type { ServiceContext } from '../ServiceContext.js';

function createMockContext(overrides?: Partial<ServiceContext>): ServiceContext {
  const abortController = new AbortController();
  return {
    participantId: 'cron-service',
    stopped: abortController.signal,
    communicate: vi.fn().mockResolvedValue({ status: 'success' }),
    callTool: vi.fn().mockResolvedValue({ status: 'success' }),
    sleep: vi.fn().mockImplementation(async () => {
      // Abort after first sleep to stop the loop
      abortController.abort();
    }),
    storage: {
      readJSON: vi.fn().mockResolvedValue(null),
      writeJSON: vi.fn(),
      exists: vi.fn().mockResolvedValue(false),
    } as any,
    eventBus: { emit: vi.fn() } as any,
    _abortController: abortController,
    ...overrides,
  } as any;
}

describe('CronService', () => {
  let service: CronService;

  beforeEach(() => {
    service = new CronService();
  });

  describe('metadata', () => {
    it('has correct name and description', () => {
      expect(service.name).toBe('cron');
      expect(service.description).toBeTruthy();
      expect(service.canReceive).toBe(false);
    });
  });

  describe('job management', () => {
    it('addJob returns a job ID', () => {
      const id = service.addJob({
        schedule: '*/5 * * * *',
        targetAgent: 'ur-agent',
        message: 'Check reports',
      });
      expect(typeof id).toBe('string');
      expect(id.length).toBeGreaterThan(0);
    });

    it('listJobs returns added jobs', () => {
      service.addJob({ schedule: '0 9 * * *', targetAgent: 'a', message: 'm1' });
      service.addJob({ schedule: '0 17 * * *', targetAgent: 'b', message: 'm2' });

      const jobs = service.listJobs();
      expect(jobs).toHaveLength(2);
      expect(jobs[0].targetAgent).toBe('a');
      expect(jobs[1].targetAgent).toBe('b');
    });

    it('cancelJob removes a job', () => {
      const id = service.addJob({ schedule: '0 9 * * *', targetAgent: 'a', message: 'm' });
      expect(service.cancelJob(id)).toBe(true);
      expect(service.listJobs()).toHaveLength(0);
    });

    it('cancelJob returns false for unknown ID', () => {
      expect(service.cancelJob('nonexistent')).toBe(false);
    });
  });

  describe('create()', () => {
    it('returns self as ServiceInstance', () => {
      const instance = service.create({});
      expect(instance).toBe(service);
    });
  });

  describe('run()', () => {
    it('runs until stopped', async () => {
      const ctx = createMockContext();
      await service.run(ctx);
      // Should have called sleep at least once
      expect(ctx.sleep).toHaveBeenCalled();
    });
  });
});
