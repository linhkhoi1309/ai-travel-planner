// Runs one tool call from the model. Every failure the model can correct (bad
// arguments, an unknown tool or place) comes back as a tool error, never an
// exception, so the agent loop can count it toward the 12 calls and go on.
import { z } from 'zod';
import { CostError } from '../../cost.js';
import type { ToolContext } from './context.js';
import { TOOLS, ToolError } from './definitions.js';

export type ToolResult = { ok: true; output: unknown } | { ok: false; error: string };

export const TOOL_NAMES = TOOLS.map((t) => t.name);

const BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

export function runTool(name: string, args: unknown, ctx: ToolContext): ToolResult {
  const tool = BY_NAME.get(name);
  if (!tool) {
    return { ok: false, error: `unknown tool ${name}; the tools are ${TOOL_NAMES.join(', ')}` };
  }
  const parsed = tool.input.safeParse(args);
  if (!parsed.success) return { ok: false, error: z.prettifyError(parsed.error) };
  try {
    return { ok: true, output: tool.run(parsed.data, ctx) };
  } catch (err) {
    if (err instanceof ToolError || err instanceof CostError)
      return { ok: false, error: err.message };
    throw err;
  }
}

export interface ToolDefinition {
  name: string;
  description: string;
  input_schema: {
    type: 'object';
    properties?: Record<string, unknown>;
    required?: string[];
    additionalProperties?: boolean;
    [key: string]: unknown;
  };
}

/** The tools as the model API describes them: name, description and the JSON Schema of the input. */
export function toolDefinitions(): ToolDefinition[] {
  return TOOLS.map((t) => {
    // Every input is a strictObject, so the schema is a closed object; $schema is dropped for the API.
    const schema = z.toJSONSchema(t.input, { io: 'input' }) as Record<string, unknown>;
    delete schema.$schema;
    return {
      name: t.name,
      description: t.description,
      input_schema: { ...schema, type: 'object' } as ToolDefinition['input_schema'],
    };
  });
}
