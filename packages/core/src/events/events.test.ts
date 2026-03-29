import { describe, it, expect } from 'vitest';
import type { TriggerFiredEvent, TriggerErrorEvent, TriggerDeactivatedEvent, LegionEvent, EventMap } from './events.js';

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
