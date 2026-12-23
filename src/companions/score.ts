// The AI match score of two travellers (brief section 4, part 10). Only the
// two interest lists go to the model (brief section 3): no name, email, id or
// free text. If the model fails, times out or answers out of shape, the score
// is the plain overlap of the lists (Jaccard), labelled 'fallback'.
import { z } from 'zod';
import type { ModelClient, TurnUsage } from '../agent/model.js';

export interface MatchScore {
  score: number;
  reason: string;
  source: 'model' | 'fallback';
}

const SYSTEM = [
  'You rate how well two travellers would enjoy a day out together in Ho Chi Minh City,',
  'from their interest lists alone. Answer with JSON only, no other text:',
  '{"score": <integer 0-100>, "reason": "<one short sentence about the interests>"}.',
  'Do not invent facts about the travellers.',
].join(' ');

const Answer = z.object({
  score: z.number().int().min(0).max(100),
  reason: z.string().trim().min(1).max(300),
});

const TIMEOUT_MS = 15_000;

export function overlapScore(a: string[], b: string[]): MatchScore {
  const A = new Set(a);
  const B = new Set(b);
  const union = new Set([...A, ...B]);
  const shared = [...A].filter((x) => B.has(x));
  const score = union.size === 0 ? 0 : Math.round((shared.length / union.size) * 100);
  return {
    score,
    reason: shared.length
      ? `Shared interests: ${shared.join(', ')} (overlap score; the AI score was not available).`
      : 'No shared interests (overlap score; the AI score was not available).',
    source: 'fallback',
  };
}

export async function scoreMatch(
  model: ModelClient | undefined,
  a: string[],
  b: string[],
  /** Called once per answered model call, also when the answer is unusable: it was paid for. */
  onUsage?: (usage: TurnUsage) => void,
): Promise<MatchScore> {
  if (!model) return overlapScore(a, b);
  try {
    const turn = await model.complete({
      system: SYSTEM,
      messages: [
        {
          role: 'user',
          text: `Traveller A interests: ${JSON.stringify(a)}\nTraveller B interests: ${JSON.stringify(b)}`,
        },
      ],
      tools: [],
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (turn.usage) onUsage?.(turn.usage);
    if (turn.kind !== 'final') return overlapScore(a, b);
    const json = /\{[\s\S]*\}/.exec(turn.text)?.[0];
    const parsed = json ? Answer.safeParse(JSON.parse(json)) : null;
    if (!parsed?.success) return overlapScore(a, b);
    return { score: parsed.data.score, reason: parsed.data.reason.slice(0, 200), source: 'model' };
  } catch {
    return overlapScore(a, b);
  }
}
