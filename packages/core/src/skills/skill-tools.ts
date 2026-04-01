import type { Tool, ToolResult, ToolContext } from '../tools/Tool.js';

export const listSkillsTool: Tool = {
  name: 'list_skills',
  description:
    'List all available skills. Skills provide specialized instructions for specific tasks. When a task matches a skill description, use activate_skill to load its full instructions.',
  parameters: {
    type: 'object',
    properties: {},
  },
  async execute(_args: unknown, context: ToolContext): Promise<ToolResult> {
    if (!context.skillRegistry) {
      return { status: 'error', error: 'Skills are not available in this context.' };
    }
    const skills = context.skillRegistry.list();
    if (skills.length === 0) {
      return {
        status: 'success',
        data: { skills: [], message: 'No skills are currently installed.' },
      };
    }
    return {
      status: 'success',
      data: skills.map(s => ({ name: s.name, description: s.description, scope: s.scope })),
    };
  },
};

export const activateSkillTool: Tool = {
  name: 'activate_skill',
  description:
    'Activate a skill by name to load its full instructions into the conversation. Call list_skills first to see available skills.',
  parameters: {
    type: 'object',
    properties: {
      name: {
        type: 'string',
        description: 'The name of the skill to activate',
      },
    },
    required: ['name'],
  },
  async execute(args: unknown, context: ToolContext): Promise<ToolResult> {
    if (!context.skillRegistry) {
      return { status: 'error', error: 'Skills are not available in this context.' };
    }
    const { name } = args as { name: string };
    const entry = context.skillRegistry.get(name);
    if (!entry) {
      return {
        status: 'error',
        error: `No skill found with name "${name}". Call list_skills to see available skills.`,
      };
    }

    const body = await context.skillRegistry.loadBody(name);
    const resources = context.skillRegistry.listResources(name);

    return {
      status: 'success',
      data: {
        name: entry.name,
        instructions: body,
        skillDirectory: entry.baseDir,
        resources,
        note: 'Relative paths in these instructions are relative to the skill directory. Use absolute paths in tool calls.',
      },
    };
  },
};

export const skillTools = [listSkillsTool, activateSkillTool];
