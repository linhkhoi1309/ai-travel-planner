// The real client's retries (PA#4 task 2.4). In the held-out run one transient
// 529 or 429 must not turn a request into an empty plan, so the client retries
// a few times; the loop's abort signal still ends every call at 90 seconds.
// `fetch` is stubbed: no network, no key, no tokens.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnthropicClient } from '../src/agent/anthropic.js';
import type { ModelRequest } from '../src/agent/model.js';

const MESSAGE = {
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  model: 'claude-haiku-5-5',
  content: [{ type: 'text', text: '{"candidates": []}' }],
  stop_reason: 'end_turn',
  stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 5 },
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    // retry-after-ms keeps the SDK's wait between tries to 1 ms in tests.
    headers: { 'content-type': 'application/json', 'retry-after-ms': '1' },
  });
const overloaded = () => json(529, { type: 'error', error: { type: 'overloaded_error' } });

/** A client whose HTTP calls are answered by `answers`, in order. */
function clientAnswering(...answers: (() => Response)[]) {
  const calls = { n: 0 };
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      const answer = answers[calls.n++];
      if (!answer) throw new Error(`unexpected request ${calls.n}`);
      return answer();
    }),
  );
  return { client: new AnthropicClient({ apiKey: 'sk-ant-test-not-a-key' }), calls };
}

const request = (signal = new AbortController().signal): ModelRequest => ({
  system: 'test',
  messages: [{ role: 'user', text: 'hi' }],
  tools: [],
  signal,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('AnthropicClient retries', () => {
  it('retries an overloaded answer and returns the next good one', async () => {
    const { client, calls } = clientAnswering(overloaded, () => json(200, MESSAGE));

    const turn = await client.complete(request());

    expect(turn).toMatchObject({ kind: 'final', text: '{"candidates": []}' });
    expect(calls.n).toBe(2);
    expect(client.usage).toMatchObject({ calls: 1, inputTokens: 10, outputTokens: 5 });
  });

  it('retries a rate limit too', async () => {
    const { client, calls } = clientAnswering(
      () => json(429, { type: 'error', error: { type: 'rate_limit_error' } }),
      () => json(200, MESSAGE),
    );

    await expect(client.complete(request())).resolves.toMatchObject({ kind: 'final' });
    expect(calls.n).toBe(2);
  });

  it('gives up after two retries, so one call is at most three requests', async () => {
    const { client, calls } = clientAnswering(overloaded, overloaded, overloaded, () =>
      json(200, MESSAGE),
    );

    await expect(client.complete(request())).rejects.toThrow();
    expect(calls.n).toBe(3);
  });

  it('never retries a request the API refuses as wrong', async () => {
    const { client, calls } = clientAnswering(
      () => json(400, { type: 'error', error: { type: 'invalid_request_error' } }),
      () => json(200, MESSAGE),
    );

    await expect(client.complete(request())).rejects.toThrow();
    expect(calls.n).toBe(1);
  });

  it("stops retrying once the loop's signal aborts", async () => {
    const abort = new AbortController();
    const { client, calls } = clientAnswering(() => {
      abort.abort();
      return overloaded();
    });

    await expect(client.complete(request(abort.signal))).rejects.toThrow();
    expect(calls.n).toBe(1);
  });
});
