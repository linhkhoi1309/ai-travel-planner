// What a plan costs in model tokens (PA#3 rubric: "README and AI-LOG.md name
// the model and what one plan costs, with the arithmetic"). List prices from
// Anthropic's pricing page, USD per million tokens; update them with the model.
export const MODEL_PRICES_USD_PER_MTOK: Record<string, { input: number; output: number }> = {
  'claude-haiku-4-5-20251001': { input: 1, output: 5 },
};

export interface TokenCount {
  inputTokens: number;
  outputTokens: number;
}

/** input tokens × input price + output tokens × output price, in USD. */
export function costUsd(model: string, tokens: TokenCount): number {
  const price = MODEL_PRICES_USD_PER_MTOK[model];
  if (!price) throw new Error(`no price known for model ${model}; add it to pricing.ts`);
  return (tokens.inputTokens * price.input + tokens.outputTokens * price.output) / 1_000_000;
}
