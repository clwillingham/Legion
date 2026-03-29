import { describe, it, expect, vi, beforeEach } from 'vitest';

const getMock = vi.fn();
const patchMock = vi.fn();
const delMock = vi.fn();
const onMessageMock = vi.fn().mockReturnValue(() => {});

vi.mock('./useApi.js', () => ({
  useApi: () => ({
    get: getMock,
    patch: patchMock,
    del: delMock,
  }),
}));

vi.mock('./useWebSocket.js', () => ({
  useWebSocket: () => ({
    onMessage: onMessageMock,
  }),
}));

describe('useTriggers', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    getMock.mockResolvedValue([
      {
        id: 'trig-1',
        type: 'cron',
        config: { cron: '0 9 * * *' },
        action: { invokeAgent: 'ur-agent', context: 'daily report' },
        active: true,
        registeredBy: 'user',
      },
    ]);
    patchMock.mockResolvedValue({ id: 'trig-1', active: false });
    delMock.mockResolvedValue({ status: 'deleted' });
  });

  it('fetchTriggers populates the triggers list', async () => {
    const { useTriggers } = await import('./useTriggers.js');
    const { triggers, fetchTriggers } = useTriggers();

    await fetchTriggers();

    expect(triggers.value.length).toBe(1);
    expect(triggers.value[0].id).toBe('trig-1');
    expect(getMock).toHaveBeenCalledWith('/triggers');
  });

  it('deleteTrigger removes entry from list', async () => {
    const { useTriggers } = await import('./useTriggers.js');
    const { triggers, fetchTriggers, deleteTrigger } = useTriggers();

    await fetchTriggers();
    expect(triggers.value.length).toBe(1);

    await deleteTrigger('trig-1');

    expect(delMock).toHaveBeenCalledWith('/triggers/trig-1');
    expect(triggers.value.find((trigger) => trigger.id === 'trig-1')).toBeUndefined();
  });
});