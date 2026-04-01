import { describe, it, expect } from 'vitest';
import type {
  TriggerFiredEvent,
  TriggerErrorEvent,
  TriggerDeactivatedEvent,
  ServiceStartedEvent,
  ServiceStoppedEvent,
  ServiceErrorEvent,
  ServiceMessageSentEvent,
  LegionEvent,
  EventMap,
} from './events.js';

describe('Trigger event types', () => {
  it('TriggerFiredEvent has the right shape', () => {
    const event: TriggerFiredEvent = {
      type: 'trigger:fired',
      triggerId: 'trig-1',
      triggerType: 'cron',
      invokedAgent: 'ur-agent',
      payload: { firedAt: '2026-01-01T09:00:00Z' },
      timestamp: new Date(),
    };
    expect(event.type).toBe('trigger:fired');
  });

  it('TriggerErrorEvent has the right shape', () => {
    const event: TriggerErrorEvent = {
      type: 'trigger:error',
      triggerId: 'trig-1',
      triggerType: 'cron',
      error: 'Connection refused',
      attempt: 1,
      maxAttempts: 3,
      timestamp: new Date(),
    };
    expect(event.type).toBe('trigger:error');
  });

  it('TriggerDeactivatedEvent has the right shape', () => {
    const event: TriggerDeactivatedEvent = {
      type: 'trigger:deactivated',
      triggerId: 'trig-1',
      triggerType: 'cron',
      reason: 'retries_exhausted',
      timestamp: new Date(),
    };
    expect(event.type).toBe('trigger:deactivated');
  });

  it('trigger events are part of the LegionEvent union', () => {
    const events: LegionEvent[] = [
      {
        type: 'trigger:fired',
        triggerId: 'trig-1',
        triggerType: 'cron',
        invokedAgent: 'ur-agent',
        payload: {},
        timestamp: new Date(),
      },
    ];
    expect(events[0].type).toBe('trigger:fired');
  });

  it('EventMap contains trigger event keys', () => {
    const key1: keyof EventMap = 'trigger:fired';
    const key2: keyof EventMap = 'trigger:error';
    const key3: keyof EventMap = 'trigger:deactivated';
    expect(key1).toBe('trigger:fired');
    expect(key2).toBe('trigger:error');
    expect(key3).toBe('trigger:deactivated');
  });
});

describe('Service event types', () => {
  it('ServiceStartedEvent has expected shape', () => {
    const event: ServiceStartedEvent = {
      type: 'service:started',
      serviceId: 'cron',
      serviceType: 'cron',
      timestamp: new Date(),
    };
    expect(event.type).toBe('service:started');
  });

  it('ServiceStoppedEvent has expected shape', () => {
    const event: ServiceStoppedEvent = {
      type: 'service:stopped',
      serviceId: 'cron',
      serviceType: 'cron',
      reason: 'manual',
      timestamp: new Date(),
    };
    expect(event.type).toBe('service:stopped');
  });

  it('ServiceErrorEvent has expected shape', () => {
    const event: ServiceErrorEvent = {
      type: 'service:error',
      serviceId: 'cron',
      serviceType: 'cron',
      error: 'something broke',
      errorAction: 'restart',
      timestamp: new Date(),
    };
    expect(event.type).toBe('service:error');
  });

  it('ServiceMessageSentEvent has expected shape', () => {
    const event: ServiceMessageSentEvent = {
      type: 'service:message:sent',
      serviceId: 'cron',
      targetId: 'ur-agent',
      timestamp: new Date(),
    };
    expect(event.type).toBe('service:message:sent');
  });

  it('service events are part of the LegionEvent union', () => {
    const events: LegionEvent[] = [
      {
        type: 'service:started',
        serviceId: 'cron',
        serviceType: 'cron',
        timestamp: new Date(),
      },
    ];
    expect(events[0].type).toBe('service:started');
  });

  it('EventMap contains service event keys', () => {
    const key1: keyof EventMap = 'service:started';
    const key2: keyof EventMap = 'service:stopped';
    const key3: keyof EventMap = 'service:error';
    const key4: keyof EventMap = 'service:message:sent';
    expect(key1).toBe('service:started');
    expect(key2).toBe('service:stopped');
    expect(key3).toBe('service:error');
    expect(key4).toBe('service:message:sent');
  });
});
