// The translation between the loop's messages and the Anthropic Messages API
// (task 2.4). Pure functions: no SDK client, no network. The client itself
// (src/agent/anthropic.ts) is never imported by tests.
import { describe, expect, it } from 'vitest';
import { fromAnthropicMessage, toAnthropicMessages } from '../src/agent/anthropicFormat.js';
import type { ChatMessage } from '../src/agent/model.js';

describe('toAnthropicMessages', () => {
  it('sends a user message as text', () => {
    expect(toAnthropicMessages([{ role: 'user', text: 'plan a day' }])).toEqual([
      { role: 'user', content: 'plan a day' },
    ]);
  });

  it('replays tool calls as tool_use blocks with their ids', () => {
    const turn: ChatMessage = {
      role: 'assistant',
      turn: {
        kind: 'tool_calls',
        calls: [
          { id: 'toolu_1', name: 'get_profile', input: {} },
          { id: 'toolu_2', name: 'get_menu', input: { place_id: 'p001' } },
        ],
      },
    };

    expect(toAnthropicMessages([turn])).toEqual([
      {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'toolu_1', name: 'get_profile', input: {} },
          { type: 'tool_use', id: 'toolu_2', name: 'get_menu', input: { place_id: 'p001' } },
        ],
      },
    ]);
  });

  it('replays a final answer as a text block', () => {
    expect(
      toAnthropicMessages([{ role: 'assistant', turn: { kind: 'final', text: '{"stops":[]}' } }]),
    ).toEqual([{ role: 'assistant', content: [{ type: 'text', text: '{"stops":[]}' }] }]);
  });

  it('sends tool results in one user message, marking failures as errors', () => {
    const results: ChatMessage = {
      role: 'tool_results',
      results: [
        { id: 'toolu_1', ok: true, content: '{"members":[]}' },
        { id: 'toolu_2', ok: false, content: 'unknown place x99' },
      ],
    };

    expect(toAnthropicMessages([results])).toEqual([
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'toolu_1', content: '{"members":[]}' },
          {
            type: 'tool_result',
            tool_use_id: 'toolu_2',
            content: 'unknown place x99',
            is_error: true,
          },
        ],
      },
    ]);
  });

  it('keeps a whole conversation alternating between user and assistant', () => {
    const roles = toAnthropicMessages([
      { role: 'user', text: 'plan' },
      {
        role: 'assistant',
        turn: { kind: 'tool_calls', calls: [{ id: 't1', name: 'get_profile', input: {} }] },
      },
      { role: 'tool_results', results: [{ id: 't1', ok: true, content: '{}' }] },
      { role: 'assistant', turn: { kind: 'final', text: 'not json' } },
      { role: 'user', text: 'repair' },
    ]).map((m) => m.role);

    expect(roles).toEqual(['user', 'assistant', 'user', 'assistant', 'user']);
  });
});

describe('fromAnthropicMessage', () => {
  it('turns tool_use blocks into tool calls, keeping ids and ignoring text beside them', () => {
    expect(
      fromAnthropicMessage({
        stop_reason: 'tool_use',
        content: [
          { type: 'text', text: 'Let me look at the profile.', citations: null },
          { type: 'tool_use', id: 'toolu_9', name: 'get_profile', input: {} },
        ],
      }),
    ).toEqual({ kind: 'tool_calls', calls: [{ id: 'toolu_9', name: 'get_profile', input: {} }] });
  });

  it('turns a text answer into a final answer, joining its text blocks', () => {
    expect(
      fromAnthropicMessage({
        stop_reason: 'end_turn',
        content: [
          { type: 'text', text: '{"stops":', citations: null },
          { type: 'text', text: '[]}', citations: null },
        ],
      }),
    ).toEqual({ kind: 'final', text: '{"stops":[]}' });
  });

  it('gives an empty final answer when there is no text, so the loop sends a repair', () => {
    expect(fromAnthropicMessage({ stop_reason: 'refusal', content: [] })).toEqual({
      kind: 'final',
      text: '',
    });
  });
});

describe('replaying what the model sent', () => {
  it("sends an assistant turn's original content blocks back unchanged, thinking included", () => {
    const raw = [
      { type: 'thinking', thinking: 'I should read the profile first.', signature: 'sig-abc' },
      { type: 'tool_use', id: 'toolu_1', name: 'get_profile', input: {} },
    ];

    expect(
      toAnthropicMessages([
        {
          role: 'assistant',
          turn: {
            kind: 'tool_calls',
            calls: [{ id: 'toolu_1', name: 'get_profile', input: {} }],
            raw,
          },
        },
      ]),
    ).toEqual([{ role: 'assistant', content: raw }]);
  });
});
