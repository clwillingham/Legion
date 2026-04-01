import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import ServiceDetailPanel from './ServiceDetailPanel.vue';
import type { Participant } from '../../composables/useCollective.js';
import type { ServiceActivity } from '../../composables/useServices.js';

function makeService(overrides: Partial<Participant> = {}): Participant {
  return {
    id: 'cron-svc',
    type: 'service',
    name: 'Cron Service',
    description: 'Runs cron jobs',
    status: 'active',
    tools: {},
    serviceType: 'cron',
    serviceConfig: { cron: '0 9 * * *' },
    autoStart: true,
    canReceive: false,
    ...overrides,
  };
}

describe('ServiceDetailPanel', () => {
  it('renders service name, type, and status', () => {
    const wrapper = mount(ServiceDetailPanel, {
      props: { participant: makeService(), running: true, activity: [] },
    });
    expect(wrapper.text()).toContain('Cron Service');
    expect(wrapper.text()).toContain('cron');
    expect(wrapper.text()).toContain('Running');
  });

  it('shows Start button when not running', () => {
    const wrapper = mount(ServiceDetailPanel, {
      props: { participant: makeService(), running: false, activity: [] },
    });
    const btns = wrapper.findAll('button');
    expect(btns.some(b => b.text() === 'Start')).toBe(true);
    expect(btns.some(b => b.text() === 'Stop')).toBe(false);
  });

  it('shows Stop button when running', () => {
    const wrapper = mount(ServiceDetailPanel, {
      props: { participant: makeService(), running: true, activity: [] },
    });
    const btns = wrapper.findAll('button');
    expect(btns.some(b => b.text() === 'Stop')).toBe(true);
    expect(btns.some(b => b.text() === 'Start')).toBe(false);
  });

  it('renders activity log entries', () => {
    const activities: ServiceActivity[] = [
      { type: 'service:started', serviceId: 'cron-svc', timestamp: '2025-01-01T00:00:00Z', detail: 'Service started' },
      { type: 'service:error', serviceId: 'cron-svc', timestamp: '2025-01-01T00:01:00Z', detail: 'Connection failed' },
    ];
    const wrapper = mount(ServiceDetailPanel, {
      props: { participant: makeService(), running: true, activity: activities },
    });
    expect(wrapper.text()).toContain('Service started');
    expect(wrapper.text()).toContain('Connection failed');
  });

  it('emits start event', async () => {
    const wrapper = mount(ServiceDetailPanel, {
      props: { participant: makeService(), running: false, activity: [] },
    });
    const btn = wrapper.findAll('button').find(b => b.text() === 'Start')!;
    await btn.trigger('click');
    expect(wrapper.emitted('start')).toBeTruthy();
    expect(wrapper.emitted('start')![0]).toEqual(['cron-svc']);
  });

  it('emits stop event', async () => {
    const wrapper = mount(ServiceDetailPanel, {
      props: { participant: makeService(), running: true, activity: [] },
    });
    const btn = wrapper.findAll('button').find(b => b.text() === 'Stop')!;
    await btn.trigger('click');
    expect(wrapper.emitted('stop')).toBeTruthy();
    expect(wrapper.emitted('stop')![0]).toEqual(['cron-svc']);
  });

  it('emits close event', async () => {
    const wrapper = mount(ServiceDetailPanel, {
      props: { participant: makeService(), running: false, activity: [] },
    });
    const closeBtn = wrapper.findAll('button').find(b => b.text().includes('Back') || b.text().includes('Close') || b.text().includes('←'))!;
    await closeBtn.trigger('click');
    expect(wrapper.emitted('close')).toBeTruthy();
  });

  it('displays service config as JSON', () => {
    const wrapper = mount(ServiceDetailPanel, {
      props: {
        participant: makeService({ serviceConfig: { cron: '0 9 * * *' } }),
        running: false,
        activity: [],
      },
    });
    expect(wrapper.text()).toContain('"cron"');
    expect(wrapper.text()).toContain('0 9 * * *');
  });

  // ── Edit & Remove tests ──────────────────────────────────────

  it('shows Edit button', () => {
    const wrapper = mount(ServiceDetailPanel, {
      props: { participant: makeService(), running: false, activity: [] },
    });
    const btn = wrapper.findAll('button').find(b => b.text() === 'Edit');
    expect(btn).toBeTruthy();
  });

  it('emits edit event when Edit clicked', async () => {
    const wrapper = mount(ServiceDetailPanel, {
      props: { participant: makeService(), running: false, activity: [] },
    });
    const btn = wrapper.findAll('button').find(b => b.text() === 'Edit')!;
    await btn.trigger('click');
    expect(wrapper.emitted('edit')).toBeTruthy();
    expect(wrapper.emitted('edit')![0]).toEqual([wrapper.props('participant')]);
  });

  it('shows Remove button', () => {
    const wrapper = mount(ServiceDetailPanel, {
      props: { participant: makeService(), running: false, activity: [] },
    });
    const btn = wrapper.findAll('button').find(b => b.text() === 'Remove');
    expect(btn).toBeTruthy();
  });

  it('emits remove event when Remove clicked', async () => {
    const wrapper = mount(ServiceDetailPanel, {
      props: { participant: makeService(), running: false, activity: [] },
    });
    const btn = wrapper.findAll('button').find(b => b.text() === 'Remove')!;
    await btn.trigger('click');
    expect(wrapper.emitted('remove')).toBeTruthy();
    expect(wrapper.emitted('remove')![0]).toEqual(['cron-svc']);
  });
});
