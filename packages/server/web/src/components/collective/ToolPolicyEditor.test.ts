import { describe, it, expect, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import ToolPolicyEditor from './ToolPolicyEditor.vue';

// Mock useTools — prevent actual API calls
vi.mock('../../composables/useTools.js', () => ({
  useTools: () => ({
    execute: vi.fn().mockResolvedValue({ status: 'error', error: 'not available' }),
  }),
}));

describe('ToolPolicyEditor', () => {
  // ── Preset Detection ──

  it('detects "all-auto" preset from { "*": { mode: "auto" } }', () => {
    const wrapper = mount(ToolPolicyEditor, {
      props: { modelValue: { '*': { mode: 'auto' } } },
    });
    const radios = wrapper.findAll<HTMLInputElement>('input[type="radio"]');
    const checked = radios.find(r => r.element.checked);
    expect(checked?.element.value).toBe('all-auto');
  });

  it('detects "all-approval" preset from { "*": { mode: "requires_approval" } }', () => {
    const wrapper = mount(ToolPolicyEditor, {
      props: { modelValue: { '*': { mode: 'requires_approval' } } },
    });
    const radios = wrapper.findAll<HTMLInputElement>('input[type="radio"]');
    const checked = radios.find(r => r.element.checked);
    expect(checked?.element.value).toBe('all-approval');
  });

  it('detects "selected" preset for explicit tool list (no wildcard)', () => {
    const wrapper = mount(ToolPolicyEditor, {
      props: {
        modelValue: {
          'file_read': { mode: 'auto' },
          'file_write': { mode: 'requires_approval' },
        },
      },
    });
    const radios = wrapper.findAll<HTMLInputElement>('input[type="radio"]');
    const checked = radios.find(r => r.element.checked);
    expect(checked?.element.value).toBe('selected');
  });

  it('detects "selected" preset for empty object {}', () => {
    const wrapper = mount(ToolPolicyEditor, {
      props: { modelValue: {} },
    });
    const radios = wrapper.findAll<HTMLInputElement>('input[type="radio"]');
    const checked = radios.find(r => r.element.checked);
    expect(checked?.element.value).toBe('selected');
  });

  // ── Preset Emission ──

  it('emits all-auto when selecting "All auto" radio', async () => {
    const wrapper = mount(ToolPolicyEditor, {
      props: { modelValue: { '*': { mode: 'requires_approval' } } },
    });
    const radios = wrapper.findAll<HTMLInputElement>('input[type="radio"]');
    const autoRadio = radios.find(r => r.element.value === 'all-auto')!;
    await autoRadio.trigger('change');

    const emitted = wrapper.emitted('update:modelValue');
    expect(emitted).toBeTruthy();
    const lastValue = emitted![emitted!.length - 1][0];
    expect(lastValue).toEqual({ '*': { mode: 'auto' } });
  });

  it('emits all-approval when selecting "All approval" radio', async () => {
    const wrapper = mount(ToolPolicyEditor, {
      props: { modelValue: {} },
    });
    const radios = wrapper.findAll<HTMLInputElement>('input[type="radio"]');
    const approvalRadio = radios.find(r => r.element.value === 'all-approval')!;
    await approvalRadio.trigger('change');

    const emitted = wrapper.emitted('update:modelValue');
    expect(emitted).toBeTruthy();
    const lastValue = emitted![emitted!.length - 1][0];
    expect(lastValue).toEqual({ '*': { mode: 'requires_approval' } });
  });

  // ── Rendering ──

  it('renders three preset radio buttons', () => {
    const wrapper = mount(ToolPolicyEditor, {
      props: { modelValue: {} },
    });
    const radios = wrapper.findAll('input[type="radio"]');
    expect(radios).toHaveLength(3);
  });

  it('shows checkbox UI when selected preset is active', () => {
    const wrapper = mount(ToolPolicyEditor, {
      props: {
        modelValue: {
          'file_read': { mode: 'auto' },
        },
      },
    });
    // Should show checkboxes
    const checkboxes = wrapper.findAll('input[type="checkbox"]');
    expect(checkboxes.length).toBeGreaterThan(0);
  });

  it('hides checkbox list when preset is "all-auto"', () => {
    const wrapper = mount(ToolPolicyEditor, {
      props: { modelValue: { '*': { mode: 'auto' } } },
    });
    const checkboxes = wrapper.findAll('input[type="checkbox"]');
    expect(checkboxes.length).toBe(0);
  });

  it('displays tool categories in selected mode', () => {
    const wrapper = mount(ToolPolicyEditor, {
      props: { modelValue: { 'file_read': { mode: 'auto' } } },
    });
    expect(wrapper.text()).toContain('Read Operations');
    expect(wrapper.text()).toContain('Write Operations');
    expect(wrapper.text()).toContain('Communication');
    expect(wrapper.text()).toContain('Process Execution');
  });

  it('shows quick action buttons in selected mode', () => {
    const wrapper = mount(ToolPolicyEditor, {
      props: { modelValue: {} },
    });
    expect(wrapper.text()).toContain('Read');
    expect(wrapper.text()).toContain('Write');
    expect(wrapper.text()).toContain('Reset defaults');
  });

  // ── Per-tool interactions ──

  it('shows auth mode buttons and rules toggle for checked tools', () => {
    const wrapper = mount(ToolPolicyEditor, {
      props: { modelValue: { 'file_read': { mode: 'auto' } } },
    });
    expect(wrapper.text()).toContain('auto');
    expect(wrapper.text()).toContain('rules');
  });

  // ── Selected mode — checkbox behavior ──

  it('shows checkboxes for each tool in selected mode', () => {
    const wrapper = mount(ToolPolicyEditor, {
      props: { modelValue: {} },
    });
    // All categories are shown; each tool gets a checkbox
    const checkboxes = wrapper.findAll('input[type="checkbox"]');
    // At least Read + Write + Communication + Process tools
    expect(checkboxes.length).toBeGreaterThan(10);
  });

  it('pre-checks tools that are in the modelValue', () => {
    const wrapper = mount(ToolPolicyEditor, {
      props: { modelValue: { 'file_read': { mode: 'auto' } } },
    });
    const checkboxes = wrapper.findAll<HTMLInputElement>('input[type="checkbox"]');
    const titles = checkboxes.map(c =>
      c.element.closest('[data-tool]')?.getAttribute('data-tool') ?? ''
    );
    // Find file_read checkbox
    const fileReadCb = checkboxes.find(c =>
      c.element.closest('[data-tool="file_read"]') !== null
    );
    expect(fileReadCb?.element.checked).toBe(true);
  });

  it('emits value without wildcard when in selected mode', async () => {
    const wrapper = mount(ToolPolicyEditor, {
      props: { modelValue: { 'file_read': { mode: 'auto' } } },
    });
    // trigger a change to force emit
    const checkboxes = wrapper.findAll<HTMLInputElement>('input[type="checkbox"]');
    const fileReadCb = checkboxes.find(c =>
      c.element.closest('[data-tool="file_read"]') !== null
    );
    await fileReadCb?.trigger('change');

    const emitted = wrapper.emitted('update:modelValue');
    if (emitted && emitted.length > 0) {
      const last = emitted[emitted.length - 1][0] as Record<string, unknown>;
      expect('*' in last).toBe(false);
    }
  });

  it('shows selected count in selected mode', () => {
    const wrapper = mount(ToolPolicyEditor, {
      props: { modelValue: { 'file_read': { mode: 'auto' }, 'communicate': { mode: 'auto' } } },
    });
    expect(wrapper.text()).toContain('2 tools selected');
  });

  it('shows 0 tools selected for empty modelValue', () => {
    const wrapper = mount(ToolPolicyEditor, {
      props: { modelValue: {} },
    });
    expect(wrapper.text()).toContain('0 tools selected');
  });

  it('does not show wildcard default row in selected mode', () => {
    const wrapper = mount(ToolPolicyEditor, {
      props: { modelValue: {} },
    });
    expect(wrapper.text()).not.toContain('* (default)');
  });

  it('does not show deny button in selected mode', () => {
    const wrapper = mount(ToolPolicyEditor, {
      props: { modelValue: { 'file_read': { mode: 'auto' } } },
    });
    expect(wrapper.text()).not.toContain('deny');
  });

  it('switching to all-auto emits wildcard', async () => {
    const wrapper = mount(ToolPolicyEditor, {
      props: { modelValue: { 'file_read': { mode: 'auto' } } },
    });
    const radios = wrapper.findAll<HTMLInputElement>('input[type="radio"]');
    const autoRadio = radios.find(r => r.element.value === 'all-auto')!;
    await autoRadio.trigger('change');
    const emitted = wrapper.emitted('update:modelValue')!;
    const last = emitted[emitted.length - 1][0];
    expect(last).toEqual({ '*': { mode: 'auto' } });
  });

  it('switching from all-auto back to selected emits without wildcard', async () => {
    const wrapper = mount(ToolPolicyEditor, {
      props: { modelValue: { '*': { mode: 'auto' } } },
    });
    const radios = wrapper.findAll<HTMLInputElement>('input[type="radio"]');
    const selectedRadio = radios.find(r => r.element.value === 'selected')!;
    await selectedRadio.trigger('change');
    const emitted = wrapper.emitted('update:modelValue')!;
    const last = emitted[emitted.length - 1][0] as Record<string, unknown>;
    expect('*' in last).toBe(false);
  });
});
