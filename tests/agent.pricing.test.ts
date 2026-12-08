// What one plan costs (PA#3 rubric, criterion 2: "README and AI-LOG.md name
// the model and what one plan costs, with the arithmetic"). Spec: docs/PLAN.md,
// task 3.3. Prices are Anthropic's list prices for Claude Haiku 4.5.
import { describe, expect, it } from 'vitest';
import { MODEL_PRICES_USD_PER_MTOK, costUsd } from '../src/agent/pricing.js';

describe('costUsd', () => {
  it('uses the Haiku 4.5 list prices: $1 per million input tokens, $5 per million output', () => {
    expect(MODEL_PRICES_USD_PER_MTOK['claude-haiku-4-5-20251001']).toEqual({ input: 1, output: 5 });
  });

  it('is input tokens × input price + output tokens × output price', () => {
    // 48,856 × $1/M + 3,591 × $5/M = $0.048856 + $0.017955 = $0.066811
    expect(
      costUsd('claude-haiku-4-5-20251001', { inputTokens: 48_856, outputTokens: 3_591 }),
    ).toBeCloseTo(0.066811, 9);
  });

  it('is zero for no tokens', () => {
    expect(costUsd('claude-haiku-4-5-20251001', { inputTokens: 0, outputTokens: 0 })).toBe(0);
  });

  it('refuses a model with no known price rather than guessing', () => {
    expect(() => costUsd('some-other-model', { inputTokens: 1, outputTokens: 1 })).toThrow(
      /some-other-model/,
    );
  });
});

describe('Haiku 5.5: priced per request by prompt length', () => {
  it('uses $0.10 / $0.50 per million for a prompt of up to 100,000 tokens', () => {
    // 100,000 × $0.10/M + 1,000 × $0.50/M = $0.0100 + $0.0005 = $0.0105
    expect(costUsd('claude-haiku-5-5', { inputTokens: 100_000, outputTokens: 1_000 })).toBeCloseTo(
      0.0105,
      9,
    );
  });

  it('uses $0.50 / $2.50 per million, on input and output, for a prompt over 100,000 tokens', () => {
    // 100,001 × $0.50/M + 1,000 × $2.50/M = $0.0500005 + $0.0025 = $0.0525005
    expect(costUsd('claude-haiku-5-5', { inputTokens: 100_001, outputTokens: 1_000 })).toBeCloseTo(
      0.0525005,
      9,
    );
  });
});
