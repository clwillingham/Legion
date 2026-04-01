import { describe, it, expect, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { ref } from 'vue';
import ServiceForm from './ServiceForm.vue';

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
});
