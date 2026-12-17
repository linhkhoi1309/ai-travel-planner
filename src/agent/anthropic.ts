// The real model client: Anthropic Messages API with tool use. Built only
// when ANTHROPIC_API_KEY is set (createModelClient). The agent tests use the
// scripted fake; only tests/agent.anthropic.test.ts builds this client, with
// fetch stubbed, to test its retries. The key stays in the backend.
import Anthropic from '@anthropic-ai/sdk';
import { fromAnthropicMessage, toAnthropicMessages, toAnthropicTools } from './anthropicFormat.js';
import type { ModelClient, ModelRequest, ModelTurn } from './model.js';
import { costUsd, hasPrice } from './pricing.js';

export const DEFAULT_MODEL = 'claude-haiku-5-5';
/** Enough for a proposal of 12 candidates or a full-day schedule, with Haiku 5.5's thinking (billed as output). */
const MAX_TOKENS = 8192;
/** Retries of one model call on a transient error (408, 429, 5xx), inside the 90 seconds. */
export const MAX_RETRIES = 2;

export interface TokenUsage {
  calls: number;
  inputTokens: number;
  outputTokens: number;
}

export class AnthropicClient implements ModelClient {
  private readonly client: Anthropic;
  readonly model: string;
  /** Tokens used by every call of this client, for the cost per plan (task 3.3). */
  readonly usage: TokenUsage = { calls: 0, inputTokens: 0, outputTokens: 0 };

  constructor(options: { apiKey: string; model?: string | undefined }) {
    // A transient 429, 529 or 5xx is retried (0.5-8 s apart, or as the API's
    // retry-after says), so one overloaded answer in the held-out run does not
    // become an empty plan. The retries spend the same 90 seconds: the loop's
    // signal aborts the call, retries included, when they run out.
    this.client = new Anthropic({ apiKey: options.apiKey, maxRetries: MAX_RETRIES });
    this.model = options.model || DEFAULT_MODEL;
  }

  async complete(req: ModelRequest): Promise<ModelTurn> {
    const response = await this.client.messages.create(
      {
        model: this.model,
        max_tokens: MAX_TOKENS,
        system: req.system,
        messages: toAnthropicMessages(req.messages),
        tools: toAnthropicTools(req.tools),
      },
      { signal: req.signal },
    );
    this.usage.calls++;
    this.usage.inputTokens += response.usage.input_tokens;
    this.usage.outputTokens += response.usage.output_tokens;
    const tokens = {
      inputTokens: response.usage.input_tokens,
      outputTokens: response.usage.output_tokens,
    };
    return {
      ...fromAnthropicMessage(response),
      usage: {
        ...tokens,
        costUsd: hasPrice(this.model) ? costUsd(this.model, tokens) : undefined,
      },
      raw: response.content,
    };
  }
}

/** The real client from the environment, or null when no key is set (the app then has no agent). */
export function createModelClient(env: NodeJS.ProcessEnv = process.env): AnthropicClient | null {
  const apiKey = env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;
  return new AnthropicClient({ apiKey, model: env.MODEL_NAME });
}
