import { describe, it, expect } from 'vitest';
import { ServiceConfigSchema, AnyParticipantConfigSchema } from './Participant.js';

describe('ServiceConfigSchema', () => {
  it('parses a valid service config', () => {
    const config = ServiceConfigSchema.parse({
      id: 'cron',
      type: 'service',
      name: 'Cron Service',
      description: 'Manages cron jobs',
      serviceType: 'cron',
      serviceConfig: {},
      canReceive: false,
      autoStart: true,
      session: 'active',
      tools: { communicate: { mode: 'auto' } },
    });
    expect(config.type).toBe('service');
    expect(config.serviceType).toBe('cron');
    expect(config.canReceive).toBe(false);
    expect(config.autoStart).toBe(true);
  });

  it('applies defaults for optional fields', () => {
    const config = ServiceConfigSchema.parse({
      id: 'svc',
      type: 'service',
      name: 'Svc',
      description: 'A service',
      serviceType: 'test',
    });
    expect(config.serviceConfig).toEqual({});
    expect(config.canReceive).toBe(false);
    expect(config.autoStart).toBe(true);
    expect(config.session).toBe('active');
    expect(config.sessionName).toBeUndefined();
  });

  it('accepts session: named with sessionName', () => {
    const config = ServiceConfigSchema.parse({
      id: 'svc',
      type: 'service',
      name: 'Svc',
      description: 'Service',
      serviceType: 'test',
      session: 'named',
      sessionName: 'my-session',
    });
    expect(config.session).toBe('named');
    expect(config.sessionName).toBe('my-session');
  });

  it('is included in AnyParticipantConfigSchema discriminated union', () => {
    const result = AnyParticipantConfigSchema.safeParse({
      id: 'cron',
      type: 'service',
      name: 'Cron',
      description: 'Cron service',
      serviceType: 'cron',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.type).toBe('service');
    }
  });
});
