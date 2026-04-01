import { describe, it, expect, vi, beforeEach } from 'vitest';
import { registerCronJobTool, listCronJobsTool, cancelCronJobTool } from './cron-tools.js';
import { CronService } from '../services/built-in/cron.js';

function createMockContext(cronService?: CronService) {
  return {
    serviceManager: {
      getInstanceByType: vi.fn().mockReturnValue(cronService),
    },
  } as any;
}

describe('cron tools', () => {
  let cronService: CronService;

  beforeEach(() => {
    cronService = new CronService();
  });

  describe('register_cron_job', () => {
    it('registers a cron job', async () => {
      const ctx = createMockContext(cronService);
      const result = await registerCronJobTool.execute(
        { schedule: '0 9 * * *', targetAgent: 'ur-agent', message: 'hello' },
        ctx,
      );
      expect(result.status).toBe('success');
      expect((result.data as any).jobId).toBeTruthy();
      expect(cronService.listJobs()).toHaveLength(1);
    });

    it('returns error when cron service is not running', async () => {
      const ctx = createMockContext(undefined);
      const result = await registerCronJobTool.execute(
        { schedule: '0 9 * * *', targetAgent: 'a', message: 'm' },
        ctx,
      );
      expect(result.status).toBe('error');
      expect(result.error).toContain('not running');
    });
  });

  describe('list_cron_jobs', () => {
    it('lists all cron jobs', async () => {
      const ctx = createMockContext(cronService);
      cronService.addJob({ schedule: '0 9 * * *', targetAgent: 'a', message: 'm1' });
      cronService.addJob({ schedule: '0 17 * * *', targetAgent: 'b', message: 'm2' });

      const result = await listCronJobsTool.execute({}, ctx);
      expect(result.status).toBe('success');
      expect((result.data as any[]).length).toBe(2);
    });
  });

  describe('cancel_cron_job', () => {
    it('cancels a cron job by ID', async () => {
      const ctx = createMockContext(cronService);
      const id = cronService.addJob({ schedule: '0 9 * * *', targetAgent: 'a', message: 'm' });

      const result = await cancelCronJobTool.execute({ jobId: id }, ctx);
      expect(result.status).toBe('success');
      expect(cronService.listJobs()).toHaveLength(0);
    });

    it('returns error for unknown job ID', async () => {
      const ctx = createMockContext(cronService);
      const result = await cancelCronJobTool.execute({ jobId: 'nonexistent' }, ctx);
      expect(result.status).toBe('error');
    });
  });
});
