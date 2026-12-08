// Translation between the loop's messages and the Anthropic Messages API.
// Only SDK types are imported here, so tests can check the translation
// without the client or the network.
import type { MessageParam, Tool } from '@anthropic-ai/sdk/resources/messages';
import type { ChatMessage, ModelTurn, ToolCall } from './model.js';
import type { ToolDefinition } from './tools/index.js';

export function toAnthropicMessages(messages: ChatMessage[]): MessageParam[] {
  return messages.map((m): MessageParam => {
    switch (m.role) {
      case 'user':
        return { role: 'user', content: m.text };
      case 'assistant':
        if (m.turn.raw) {
          // The blocks exactly as the API sent them, so thinking blocks go back with their signatures.
          return { role: 'assistant', content: m.turn.raw as MessageParam['content'] };
        }
        return {
          role: 'assistant',
          content:
            m.turn.kind === 'tool_calls'
              ? m.turn.calls.map((c) => ({
                  type: 'tool_use' as const,
                  id: c.id,
                  name: c.name,
                  input: c.input,
                }))
              : [{ type: 'text' as const, text: m.turn.text }],
        };
      case 'tool_results':
        return {
          role: 'user',
          content: m.results.map((r) => ({
            type: 'tool_result' as const,
            tool_use_id: r.id,
            content: r.content,
            ...(r.ok ? {} : { is_error: true }),
          })),
        };
    }
  });
}

export function toAnthropicTools(defs: ToolDefinition[]): Tool[] {
  return defs.map((d) => ({
    name: d.name,
    description: d.description,
    input_schema: d.input_schema,
  }));
}

/** The parts of a response the loop needs; the SDK's Message fits this shape. */
export interface ResponseLike {
  stop_reason: string | null;
  content: ReadonlyArray<{
    type: string;
    text?: string;
    id?: string;
    name?: string;
    input?: unknown;
    // Text blocks also carry citations; unused here.
    citations?: unknown;
  }>;
}

/**
 * Tool calls if the response has any (text beside them is dropped), otherwise
 * the text blocks joined as the final answer. No text (a refusal, an empty
 * answer) gives "", which fails the schema and costs a repair round.
 */
export function fromAnthropicMessage(msg: ResponseLike): ModelTurn {
  const calls: ToolCall[] = msg.content
    .filter((b) => b.type === 'tool_use')
    .map((b) => ({ id: b.id ?? '', name: b.name ?? '', input: b.input }));
  if (calls.length > 0) return { kind: 'tool_calls', calls };
  const text = msg.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text ?? '')
    .join('');
  return { kind: 'final', text };
}
