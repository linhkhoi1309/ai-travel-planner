// What a plan costs in model tokens (PA#3 rubric: "README and AI-LOG.md name
// the model and what one plan costs, with the arithmetic"). List prices from
// Anthropic's pricing page, USD per million tokens; update them with the model.
// A price is per request: Haiku 5.5 charges more, on input and output, for a
// request whose prompt is over 100,000 tokens. So a plan's cost is the sum of
// the cost of each call, never one price applied to the plan's total tokens.
export interface ModelPrice {
  input: number;
  output: number;
  /** Prices for a request whose prompt (input tokens) is over `overTokens`. */
  longPrompt?: { overTokens: number; input: number; output: number };
}

export const MODEL_PRICES_USD_PER_MTOK: Record<string, ModelPrice> = {
  'claude-haiku-5-5': {
    input: 0.1,
    output: 0.5,
    longPrompt: { overTokens: 100_000, input: 0.5, output: 2.5 },
  },
  'claude-haiku-4-5-20251001': { input: 1, output: 5 },
};

export interface TokenCount {
  inputTokens: number;
  outputTokens: number;
}

export function hasPrice(model: string): boolean {
  return model in MODEL_PRICES_USD_PER_MTOK;
}

/** The cost of one request: input tokens × input price + output tokens × output price, in USD. */
export function costUsd(model: string, tokens: TokenCount): number {
  const base = MODEL_PRICES_USD_PER_MTOK[model];
  if (!base) throw new Error(`no price known for model ${model}; add it to pricing.ts`);
  const price =
    base.longPrompt && tokens.inputTokens > base.longPrompt.overTokens ? base.longPrompt : base;
  return (tokens.inputTokens * price.input + tokens.outputTokens * price.output) / 1_000_000;
}
