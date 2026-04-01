import { describe, it, expect, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { ref } from 'vue';
import ServiceForm from './ServiceForm.vue';
import type { Participant } from '../../composables/useCollective.js';

vi.mock('../../composables/useServices.js', () => ({
  useServices: () => ({
    serviceTypes: ref([
      { name: 'cron', description: 'Cron jobs', canReceive: false },
      { name: 'webhook', description: 'Webhook listener', canReceive: true },
    ]),
    loadServices: vi.fn(),
  }),
}));

// Mock useTools — prevent actual API calls from ToolPolicyEditor
vi.mock('../../composables/useTools.js', () => ({
  useTools: () => ({
    list: vi.fn().mockResolvedValue([]),
    execute: vi.fn().mockResolvedValue({ status: 'error', error: 'not available' }),
  }),
}));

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

describe('ServiceForm', () => {
  it('renders "Create Service" heading', () => {
    const wrapper = mount(ServiceForm);
    expect(wrapper.text()).toContain('Create Service');
  });

  it('renders service type dropdown with options', () => {
    const wrapper = mount(ServiceForm);
    const select = wrapper.find('select');
    expect(select.exists()).toBe(true);
    const options = select.findAll('option');
    const values = options.map(o => (o.element as HTMLOptionElement).value);
    expect(values).toContain('cron');
    expect(values).toContain('webhook');
  });

  it('auto-generates ID from name', async () => {
    const wrapper = mount(ServiceForm);
    const nameInput = wrapper.findAll('input[type="text"]').find(
      i => (i.element as HTMLInputElement).placeholder === 'My Service',
    )!;
    await nameInput.setValue('Cron Daily Reports');

    const idInput = wrapper.findAll('input[type="text"]').find(
      i => (i.element as HTMLInputElement).placeholder === 'my-service',
    )!;
    expect((idInput.element as HTMLInputElement).value).toBe('cron-daily-reports');
  });

  it('validates JSON in serviceConfig textarea', async () => {
    const wrapper = mount(ServiceForm);
    await flushPromises();

    // Fill required fields
    const inputs = wrapper.findAll('input[type="text"]');
    const idInput = inputs.find(i => (i.element as HTMLInputElement).placeholder === 'my-service')!;
    const nameInput = inputs.find(i => (i.element as HTMLInputElement).placeholder === 'My Service')!;
    await idInput.setValue('test-svc');
    await nameInput.setValue('Test Service');
    await wrapper.find('select').setValue('cron');

    // Set invalid JSON
    const textarea = wrapper.find('textarea');
    await textarea.setValue('not valid json');

    await wrapper.find('form').trigger('submit');
    expect(wrapper.text()).toContain('Service config must be valid JSON');
  });

  it('emits submit with correct ServiceFormData', async () => {
    const wrapper = mount(ServiceForm);
    await flushPromises();

    const inputs = wrapper.findAll('input[type="text"]');
    const idInput = inputs.find(i => (i.element as HTMLInputElement).placeholder === 'my-service')!;
    const nameInput = inputs.find(i => (i.element as HTMLInputElement).placeholder === 'My Service')!;
    await idInput.setValue('cron-svc');
    await nameInput.setValue('Cron Service');
    await wrapper.find('select').setValue('cron');

    // Description
    const descInput = inputs.find(i => (i.element as HTMLInputElement).placeholder === 'What does this service do?')!;
    await descInput.setValue('Runs cron jobs');

    // Service config JSON
    const textarea = wrapper.find('textarea');
    await textarea.setValue('{"cron": "0 9 * * *"}');

    await wrapper.find('form').trigger('submit');

    expect(wrapper.emitted('submit')).toBeTruthy();
    const data = wrapper.emitted('submit')![0][0] as Record<string, unknown>;
    expect(data).toMatchObject({
      id: 'cron-svc',
      name: 'Cron Service',
      description: 'Runs cron jobs',
      serviceConfig: { cron: '0 9 * * *' },
    });
  });

  it('emits cancel when Cancel clicked', async () => {
    const wrapper = mount(ServiceForm);
    const cancelBtn = wrapper.findAll('button').find(b => b.text() === 'Cancel')!;
    await cancelBtn.trigger('click');
    expect(wrapper.emitted('cancel')).toBeTruthy();
  });

  // ── Edit mode tests ──────────────────────────────────────────

  it('shows "Edit Service" heading when existing prop is provided', () => {
    const wrapper = mount(ServiceForm, {
      props: { existing: makeService() },
    });
    expect(wrapper.text()).toContain('Edit Service');
  });

  it('pre-fills fields from existing service', () => {
    const svc = makeService({
      name: 'My Cron',
      description: 'Daily reports',
      serviceType: 'cron',
      serviceConfig: { cron: '0 9 * * *' },
      autoStart: false,
      canReceive: true,
    });
    const wrapper = mount(ServiceForm, { props: { existing: svc } });

    const idInput = wrapper.findAll('input[type="text"]').find(
      i => (i.element as HTMLInputElement).placeholder === 'my-service',
    )!;
    expect((idInput.element as HTMLInputElement).value).toBe('cron-svc');

    const nameInput = wrapper.findAll('input[type="text"]').find(
      i => (i.element as HTMLInputElement).placeholder === 'My Service',
    )!;
    expect((nameInput.element as HTMLInputElement).value).toBe('My Cron');

    const descInput = wrapper.findAll('input[type="text"]').find(
      i => (i.element as HTMLInputElement).placeholder === 'What does this service do?',
    )!;
    expect((descInput.element as HTMLInputElement).value).toBe('Daily reports');

    const textarea = wrapper.find('textarea');
    expect((textarea.element as HTMLTextAreaElement).value).toContain('"cron"');
  });

  it('disables ID input in edit mode', () => {
    const wrapper = mount(ServiceForm, {
      props: { existing: makeService() },
    });
    const idInput = wrapper.findAll('input[type="text"]').find(
      i => (i.element as HTMLInputElement).placeholder === 'my-service',
    )!;
    expect((idInput.element as HTMLInputElement).disabled).toBe(true);
  });

  it('shows "Save Changes" button in edit mode', () => {
    const wrapper = mount(ServiceForm, {
      props: { existing: makeService() },
    });
    const submitBtn = wrapper.findAll('button').find(b => b.text() === 'Save Changes');
    expect(submitBtn).toBeTruthy();
  });

  it('does not auto-generate ID from name in edit mode', async () => {
    const wrapper = mount(ServiceForm, {
      props: { existing: makeService() },
    });
    const nameInput = wrapper.findAll('input[type="text"]').find(
      i => (i.element as HTMLInputElement).placeholder === 'My Service',
    )!;
    await nameInput.setValue('Completely Different Name');

    const idInput = wrapper.findAll('input[type="text"]').find(
      i => (i.element as HTMLInputElement).placeholder === 'my-service',
    )!;
    expect((idInput.element as HTMLInputElement).value).toBe('cron-svc');
  });
});
