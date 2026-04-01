import type { FastifyInstance } from 'fastify';
import type { Workspace } from '@legion-collective/core';

export async function serviceRoutes(
  fastify: FastifyInstance,
  opts: { workspace: Workspace },
): Promise<void> {
  const { workspace } = opts;

  fastify.get('/services', async () => {
    const manager = workspace.serviceManager;
    if (!manager) {
      return { running: [], types: [] };
    }
    return {
      running: manager.listRunning(),
      types: manager.listTypes(),
    };
  });

  fastify.post('/services/:id/start', async (request, reply) => {
    const { id } = request.params as { id: string };
    const manager = workspace.serviceManager;
    if (!manager) {
      return reply.code(503).send({ error: 'Service manager not available' });
    }
    // Find the service participant config
    // (We need access to the workspace's collective for this)
    try {
      const participant = (workspace as any).collective?.get(id);
      if (!participant || participant.type !== 'service') {
        return reply.code(404).send({ error: `No service participant found with ID "${id}"` });
      }
      await manager.start(participant);
      return { id, started: true };
    } catch (err) {
      return reply.code(500).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  fastify.post('/services/:id/stop', async (request, reply) => {
    const { id } = request.params as { id: string };
    const manager = workspace.serviceManager;
    if (!manager) {
      return reply.code(503).send({ error: 'Service manager not available' });
    }
    try {
      await manager.stop(id);
      return { id, stopped: true };
    } catch (err) {
      return reply.code(500).send({ error: err instanceof Error ? err.message : String(err) });
    }
  });
}
