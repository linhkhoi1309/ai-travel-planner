// The model behind an interface: AnthropicClient (task 2.4) is the real one,
// tests use a scripted fake. The loop owns the limits; a client only answers
// one request and must stop when `signal` aborts.
import type { ToolDefinition } from './tools/index.js';

export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
}

/** Tokens of one model call, when the client reports them. */
export interface TurnUsage {
  inputTokens: number;
  outputTokens: number;
  /** The cost of this call in USD, when the client knows the model's price. */
  costUsd?: number | undefined;
}

/** One answer from the model: tool calls to run, or a final text (the JSON answer). */
export type ModelTurn = (
  { kind: 'tool_calls'; calls: ToolCall[] } | { kind: 'final'; text: string }
) & {
  usage?: TurnUsage | undefined;
  /**
   * The provider's original content blocks (thinking included), sent back
   * unchanged when the conversation is replayed. Opaque to the loop.
   */
  raw?: unknown[] | undefined;
};

export type ChatMessage =
  | { role: 'user'; text: string }
  | { role: 'assistant'; turn: ModelTurn }
  | { role: 'tool_results'; results: { id: string; ok: boolean; content: string }[] };

export interface ModelRequest {
  system: string;
  messages: ChatMessage[];
  tools: ToolDefinition[];
  /** Aborted when the 90 seconds run out; the client must reject promptly. */
  signal: AbortSignal;
}

export interface ModelClient {
  /** The model's id, for the trace and the logs. */
  readonly model?: string | undefined;
  complete(req: ModelRequest): Promise<ModelTurn>;
}

/** Time for the limits, so tests can use a manual clock. */
export interface Clock {
  now(): number;
  /** Runs `fn` after `ms`; returns a function that cancels it. */
  setTimeout(fn: () => void, ms: number): () => void;
}

export const systemClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
  },
};
