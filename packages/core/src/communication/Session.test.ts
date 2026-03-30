import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Storage } from '../workspace/Storage.js';
import { Session } from './Session.js';
import { RuntimeRegistry } from '../runtime/RuntimeRegistry.js';
import { EventBus } from '../events/EventBus.js';

// Minimal stub for Collective — resolveStartupSession only passes it through
const makeCollective = () =>
  ({
    get: () => undefined,
    has: () => false,
    list: () => [],
    size: 0,
  }) as unknown as import('../collective/Collective.js').Collective;

describe('Session.resolveStartupSession', () => {
  let tmpDir: string;
  let storage: Storage;
  let registry: RuntimeRegistry;
  let eventBus: EventBus;

  beforeEach(async () => {
    tmpDir = await mkdtemp(join(tmpdir(), 'legion-session-test-'));
    storage = new Storage(tmpDir);
    registry = new RuntimeRegistry();
    eventBus = new EventBus();
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  const resolve = (mode: 'new' | 'resume-if-blank' | 'resume-last') =>
    Session.resolveStartupSession(mode, storage, registry, makeCollective(), eventBus);

  describe("mode: 'new'", () => {
    it('always creates a fresh session even when a prior session exists', async () => {
      const first = await resolve('new');
      const second = await resolve('new');
      expect(second.data.id).not.toBe(first.data.id);
    });

    it('persists the session to disk', async () => {
      const session = await resolve('new');
      const sessions = await Session.listAll(storage);
      expect(sessions.some((s) => s.id === session.data.id)).toBe(true);
    });
  });

  describe("mode: 'resume-if-blank'", () => {
    it('creates a new session when no prior sessions exist', async () => {
      const session = await resolve('resume-if-blank');
      const all = await Session.listAll(storage);
      expect(all).toHaveLength(1);
      expect(all[0].id).toBe(session.data.id);
    });

    it('resumes the most recent session when it is blank', async () => {
      const first = await resolve('resume-if-blank');
      const second = await resolve('resume-if-blank');
      expect(second.data.id).toBe(first.data.id);
    });

    it('creates a new session when the most recent session has conversations', async () => {
      const first = await resolve('resume-if-blank');

      // Write a fake conversation file to simulate a non-blank session
      await storage.writeJSON(
        `sessions/${first.data.id}/conversations/user__agent.json`,
        {
          sessionId: first.data.id,
          initiatorId: 'user',
          targetId: 'agent',
          messages: [{ role: 'user', content: 'hello', createdAt: new Date().toISOString() }],
          createdAt: new Date().toISOString(),
        },
      );

      const second = await resolve('resume-if-blank');
      expect(second.data.id).not.toBe(first.data.id);
    });

    it('creates a new session when the most recent of multiple sessions has conversations', async () => {
      // Create an older blank session
      const older = await resolve('new');
      // Small gap to guarantee a distinct createdAt timestamp for the newer session
      await new Promise((r) => setTimeout(r, 2));
      // Create a newer session with conversations (this becomes the most-recent)
      const newer = await resolve('new');
      await storage.writeJSON(
        `sessions/${newer.data.id}/conversations/user__agent.json`,
        {
          sessionId: newer.data.id,
          initiatorId: 'user',
          targetId: 'agent',
          messages: [{ role: 'user', content: 'hello', createdAt: new Date().toISOString() }],
          createdAt: new Date().toISOString(),
        },
      );

      const result = await resolve('resume-if-blank');
      // Must not reuse either existing session — they're both rejected
      // (newer has conversations; older is not the most-recent)
      expect(result.data.id).not.toBe(newer.data.id);
      expect(result.data.id).not.toBe(older.data.id);
    });
  });

  describe("mode: 'resume-last'", () => {
    it('creates a new session when no prior sessions exist', async () => {
      const session = await resolve('resume-last');
      const all = await Session.listAll(storage);
      expect(all).toHaveLength(1);
      expect(all[0].id).toBe(session.data.id);
    });

    it('resumes the most recent session even when it has conversations', async () => {
      const first = await resolve('new');

      // Write a fake conversation file
      await storage.writeJSON(
        `sessions/${first.data.id}/conversations/user__agent.json`,
        {
          sessionId: first.data.id,
          initiatorId: 'user',
          targetId: 'agent',
          messages: [{ role: 'user', content: 'hello', createdAt: new Date().toISOString() }],
          createdAt: new Date().toISOString(),
        },
      );

      const second = await resolve('resume-last');
      expect(second.data.id).toBe(first.data.id);
    });

    it('resumes the most recent session when blank', async () => {
      const first = await resolve('new');
      const second = await resolve('resume-last');
      expect(second.data.id).toBe(first.data.id);
    });
  });
});
