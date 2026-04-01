import type { Tool, ToolResult, ToolContext } from './Tool.js';
import type { CronService } from '../services/built-in/cron.js';

export const registerCronJobTool: Tool = {
  name: 'register_cron_job',
  description:
    'Register a new cron job that sends a message to an agent on a schedule. ' +
    'Uses standard cron syntax: minute hour dayOfMonth month dayOfWeek.',
  parameters: {
    type: 'object',
    properties: {
      schedule: {
        type: 'string',
        description: 'Cron expression (e.g. "0 9 * * MON" for Monday 9am)',
      },
      targetAgent: {
        type: 'string',
        description: 'The participant ID to send the message to when the cron fires',
      },
      message: {
        type: 'string',
        description: 'The message to send to the target agent',
      },
    },
    required: ['schedule', 'targetAgent', 'message'],
  },
  async execute(args: unknown, context: ToolContext): Promise<ToolResult> {
    const { schedule, targetAgent, message } = args as {
      schedule: string;
      targetAgent: string;
      message: string;
    };

    const cron = context.serviceManager?.getInstanceByType('cron') as CronService | undefined;
    if (!cron) {
      return { status: 'error', error: 'Cron service is not running' };
    }

    const jobId = cron.addJob({ schedule, targetAgent, message });
    return { status: 'success', data: { jobId, schedule, targetAgent } };
  },
};

export const listCronJobsTool: Tool = {
  name: 'list_cron_jobs',
  description: 'List all registered cron jobs and their schedules.',
  parameters: {
    type: 'object',
    properties: {},
  },
  async execute(_args: unknown, context: ToolContext): Promise<ToolResult> {
    const cron = context.serviceManager?.getInstanceByType('cron') as CronService | undefined;
    if (!cron) {
      return { status: 'error', error: 'Cron service is not running' };
    }

    return { status: 'success', data: cron.listJobs() };
  },
};

export const cancelCronJobTool: Tool = {
  name: 'cancel_cron_job',
  description: 'Cancel a registered cron job by its ID.',
  parameters: {
    type: 'object',
    properties: {
      jobId: {
        type: 'string',
        description: 'The ID of the cron job to cancel',
      },
    },
    required: ['jobId'],
  },
  async execute(args: unknown, context: ToolContext): Promise<ToolResult> {
    const { jobId } = args as { jobId: string };

    const cron = context.serviceManager?.getInstanceByType('cron') as CronService | undefined;
    if (!cron) {
      return { status: 'error', error: 'Cron service is not running' };
    }

    const removed = cron.cancelJob(jobId);
    if (!removed) {
      return { status: 'error', error: `No cron job found with ID "${jobId}"` };
    }

    return { status: 'success', data: { jobId, cancelled: true } };
  },
};

export const cronTools = [registerCronJobTool, listCronJobsTool, cancelCronJobTool];
