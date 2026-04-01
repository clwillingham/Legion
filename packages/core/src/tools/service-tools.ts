import type { Tool, ToolResult, ToolContext } from './Tool.js';
import type { ServiceConfig } from '../collective/Participant.js';

export const listServicesTool: Tool = {
  name: 'list_services',
  description: 'List registered service types and currently running service instances.',
  parameters: {
    type: 'object',
    properties: {},
  },
  async execute(_args: unknown, context: ToolContext): Promise<ToolResult> {
    if (!context.serviceManager) {
      return { status: 'error', error: 'Service manager is not available' };
    }

    return {
      status: 'success',
      data: {
        running: context.serviceManager.listRunning(),
        types: context.serviceManager.listTypes(),
      },
    };
  },
};

export const startServiceTool: Tool = {
  name: 'start_service',
  description: 'Start a service instance by its participant ID.',
  parameters: {
    type: 'object',
    properties: {
      serviceId: {
        type: 'string',
        description: 'The participant ID of the service to start',
      },
    },
    required: ['serviceId'],
  },
  async execute(args: unknown, context: ToolContext): Promise<ToolResult> {
    const { serviceId } = args as { serviceId: string };

    if (!context.serviceManager) {
      return { status: 'error', error: 'Service manager is not available' };
    }

    const participant = context.session.collective.get(serviceId);
    if (!participant || participant.type !== 'service') {
      return {
        status: 'error',
        error: `No service participant found with ID "${serviceId}"`,
      };
    }

    try {
      await context.serviceManager.start(participant as ServiceConfig);
      return { status: 'success', data: { serviceId, started: true } };
    } catch (error) {
      return {
        status: 'error',
        error: error instanceof Error ? error.message : String(error),
      };
    }
  },
};

export const stopServiceTool: Tool = {
  name: 'stop_service',
  description: 'Stop a running service instance by its participant ID.',
  parameters: {
    type: 'object',
    properties: {
      serviceId: {
        type: 'string',
        description: 'The participant ID of the service to stop',
      },
    },
    required: ['serviceId'],
  },
  async execute(args: unknown, context: ToolContext): Promise<ToolResult> {
    const { serviceId } = args as { serviceId: string };

    if (!context.serviceManager) {
      return { status: 'error', error: 'Service manager is not available' };
    }

    try {
      await context.serviceManager.stop(serviceId);
      return { status: 'success', data: { serviceId, stopped: true } };
    } catch (error) {
      return {
        status: 'error',
        error: error instanceof Error ? error.message : String(error),
      };
    }
  },
};

export const serviceTools = [listServicesTool, startServiceTool, stopServiceTool];
