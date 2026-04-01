import { describe, it, expect, vi, beforeEach } from 'vitest';

const getMock = vi.fn();
const postMock = vi.fn();
const onMessageMock = vi.fn().mockReturnValue(() => {});

vi.mock('./useApi.js', () => ({
  useApi: () => ({
    get: getMock,
    post: postMock,
  }),
}));

vi.mock('./useWebSocket.js', () => ({
  useWebSocket: () => ({
    onMessage: onMessageMock,
  }),
}));

describe('useServices', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    getMock.mockResolvedValue({
      running: [
        { id: 'cron-1', serviceType: 'cron', name: 'Cron Service', startedAt: '2025-01-01T00:00:00Z' },
      ],
      types: [
        { name: 'cron', description: 'Cron jobs', canReceive: false },
      ],
    });
    postMock.mockResolvedValue({ id: 'cron-1', started: true });
  });

  it('loadServices populates running services and types', async () => {
    const { useServices } = await import('./useServices.js');
    const { runningServices, serviceTypes, loadServices } = useServices();

    await loadServices();

    expect(getMock).toHaveBeenCalledWith('/services');
    expect(runningServices.value.size).toBe(1);
    expect(runningServices.value.get('cron-1')).toMatchObject({ serviceType: 'cron' });
    expect(serviceTypes.value).toHaveLength(1);
    expect(serviceTypes.value[0].name).toBe('cron');
  });

  it('startService calls POST /services/:id/start', async () => {
    const { useServices } = await import('./useServices.js');
    const { startService } = useServices();

    await startService('cron-1');

    expect(postMock).toHaveBeenCalledWith('/services/cron-1/start');
  });

  it('stopService calls POST /services/:id/stop', async () => {
    const { useServices } = await import('./useServices.js');
    const { stopService } = useServices();

    await stopService('cron-1');

    expect(postMock).toHaveBeenCalledWith('/services/cron-1/stop');
  });

  it('isRunning returns true for running services', async () => {
    const { useServices } = await import('./useServices.js');
    const { loadServices, isRunning } = useServices();

    await loadServices();

    expect(isRunning('cron-1')).toBe(true);
    expect(isRunning('not-running')).toBe(false);
  });

  it('handles service:started WebSocket event', async () => {
    const { useServices } = await import('./useServices.js');
    const { runningServices, activity } = useServices();

    // Get the handler that was registered with onMessage
    const handler = onMessageMock.mock.calls[0][0];

    handler({
      type: 'service:started',
      data: { serviceId: 'web-1', serviceType: 'webhook', name: 'Webhook', startedAt: '2025-01-01T00:00:00Z' },
      timestamp: '2025-01-01T00:00:00Z',
    });

    expect(runningServices.value.has('web-1')).toBe(true);
    expect(activity.value).toHaveLength(1);
    expect(activity.value[0].type).toBe('service:started');
  });

  it('handles service:stopped WebSocket event', async () => {
    const { useServices } = await import('./useServices.js');
    const { runningServices, activity } = useServices();

    // Add a running service first
    const handler = onMessageMock.mock.calls[0][0];
    handler({
      type: 'service:started',
      data: { serviceId: 'web-1', serviceType: 'webhook', name: 'Webhook', startedAt: '2025-01-01T00:00:00Z' },
      timestamp: '2025-01-01T00:00:00Z',
    });
    expect(runningServices.value.has('web-1')).toBe(true);

    handler({
      type: 'service:stopped',
      data: { serviceId: 'web-1' },
      timestamp: '2025-01-01T00:00:01Z',
    });

    expect(runningServices.value.has('web-1')).toBe(false);
    expect(activity.value).toHaveLength(2);
  });

  it('handles service:error WebSocket event', async () => {
    const { useServices } = await import('./useServices.js');
    const { activity } = useServices();

    const handler = onMessageMock.mock.calls[0][0];
    handler({
      type: 'service:error',
      data: { serviceId: 'cron-1', error: 'connection failed' },
      timestamp: '2025-01-01T00:00:00Z',
    });

    expect(activity.value).toHaveLength(1);
    expect(activity.value[0].type).toBe('service:error');
    expect(activity.value[0].detail).toBe('connection failed');
  });

  it('caps activity at 100 entries', async () => {
    const { useServices } = await import('./useServices.js');
    const { activity } = useServices();

    const handler = onMessageMock.mock.calls[0][0];
    for (let i = 0; i < 110; i++) {
      handler({
        type: 'service:error',
        data: { serviceId: 'cron-1', error: `error ${i}` },
        timestamp: new Date(i * 1000).toISOString(),
      });
    }

    expect(activity.value.length).toBe(100);
  });
});
