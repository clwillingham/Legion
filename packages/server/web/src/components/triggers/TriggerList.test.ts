import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import TriggerList from './TriggerList.vue';

const sampleTriggers = [
  {
    id: 'trig-1',
    type: 'cron',
    registeredBy: 'user',
    config: { cron: '0 9 * * *' },
    action: { invokeAgent: 'ur-agent', context: 'daily report' },
    active: true,
  },
  {
    id: 'trig-2',
    type: 'delay',
    registeredBy: 'user',
    config: { ms: 5000 },
    action: { invokeAgent: 'ur-agent', context: 'reminder' },
    active: false,
  },
];

describe('TriggerList', () => {
  it('renders a row for each trigger', () => {
    const wrapper = mount(TriggerList, {
      props: { triggers: sampleTriggers },
    });
    const rows = wrapper.findAll('[data-testid="trigger-row"]');
    expect(rows.length).toBe(2);
  });

  it('shows trigger type and target agent', () => {
    const wrapper = mount(TriggerList, {
      props: { triggers: sampleTriggers },
    });
    expect(wrapper.text()).toContain('cron');
    expect(wrapper.text()).toContain('ur-agent');
  });

  it('shows active/inactive state', () => {
    const wrapper = mount(TriggerList, {
      props: { triggers: sampleTriggers },
    });
    expect(wrapper.text()).toContain('Active');
    expect(wrapper.text()).toContain('Inactive');
  });

  it('emits toggle-active when toggle button clicked', async () => {
    const wrapper = mount(TriggerList, {
      props: { triggers: sampleTriggers },
    });
    const toggleButtons = wrapper.findAll('[data-testid="toggle-active"]');
    await toggleButtons[0].trigger('click');
    expect(wrapper.emitted('toggle-active')).toBeTruthy();
    expect(wrapper.emitted('toggle-active')![0]).toEqual(['trig-1', false]);
  });

  it('emits delete when delete button clicked', async () => {
    const wrapper = mount(TriggerList, {
      props: { triggers: sampleTriggers },
    });
    const deleteButtons = wrapper.findAll('[data-testid="delete-trigger"]');
    await deleteButtons[0].trigger('click');
    expect(wrapper.emitted('delete')).toBeTruthy();
    expect(wrapper.emitted('delete')![0]).toEqual(['trig-1']);
  });
});