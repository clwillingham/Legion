import type { FastifyInstance } from 'fastify';
import type { TriggerEntry, TriggerRegistry, Workspace } from '@legion-collective/core';

export async function triggerRoutes(
  fastify: FastifyInstance,
  opts: { workspace: Workspace },
): Promise<void> {
  const { workspace } = opts;

  function getRegistry(): TriggerRegistry | null {
    return (workspace as Workspace & { triggerRegistry?: TriggerRegistry | null }).triggerRegistry ?? null;
  }

  fastify.get('/triggers', async () => {
    const registry = getRegistry();
    if (!registry) {
      return [];
    }

    return registry.load();
  });

  fastify.patch('/triggers/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const registry = getRegistry();
    if (!registry) {
      return reply.code(404).send({ error: `Trigger not found: ${id}` });
    }

    const entries = await registry.load();
    const entry = entries.find((candidate) => candidate.id === id);
    if (!entry) {
      return reply.code(404).send({ error: `Trigger not found: ${id}` });
    }

    try {
      await registry.update(id, request.body as Partial<TriggerEntry>);
      const updatedEntries = await registry.load();
      return updatedEntries.find((candidate) => candidate.id === id);
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      return reply.code(400).send({ error });
    }
  });

  fastify.delete('/triggers/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const registry = getRegistry();
    if (!registry) {
      return reply.code(404).send({ error: `Trigger not found: ${id}` });
    }

    const entries = await registry.load();
    const entry = entries.find((candidate) => candidate.id === id);
    if (!entry) {
      return reply.code(404).send({ error: `Trigger not found: ${id}` });
    }

    await registry.remove(id);
    return { status: 'deleted', id };
  });
}