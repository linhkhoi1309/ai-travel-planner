// A scripted model and a manual clock for the agent-loop tests: no network,
// no real time. The fake model records every request it receives, so tests
// can check what the model was sent.
import type { Clock, ModelClient, ModelRequest, ModelTurn } from '../../src/agent/model.js';

export type Step = ModelTurn | ((req: ModelRequest) => ModelTurn | Promise<ModelTurn>);

/** What the fake model was sent on one call (the message list as it was then). */
export type RecordedRequest = Omit<ModelRequest, 'signal'>;

export class FakeModelClient implements ModelClient {
  readonly requests: RecordedRequest[] = [];
  private calls = 0;

  /** `script` is a list of steps, or a function giving the step for call n (0-based). */
  constructor(private readonly script: Step[] | ((n: number) => Step)) {}

  async complete(req: ModelRequest): Promise<ModelTurn> {
    const n = this.calls++;
    this.requests.push({ system: req.system, messages: [...req.messages], tools: req.tools });
    const step = typeof this.script === 'function' ? this.script(n) : this.script[n];
    if (step === undefined) throw new Error(`fake model: the script has no step ${n}`);
    return typeof step === 'function' ? step(req) : step;
  }

  get callCount(): number {
    return this.calls;
  }
}

let nextId = 0;

export function toolCall(name: string, input: unknown = {}): ModelTurn {
  return { kind: 'tool_calls', calls: [{ id: `call_${++nextId}`, name, input }] };
}

export function toolCalls(calls: { name: string; input: unknown }[]): ModelTurn {
  return { kind: 'tool_calls', calls: calls.map((c) => ({ id: `call_${++nextId}`, ...c })) };
}

/** A final answer: an object is sent as JSON text, a string as it is. */
export function final(answer: unknown): ModelTurn {
  return { kind: 'final', text: typeof answer === 'string' ? answer : JSON.stringify(answer) };
}

/** A clock that moves only when a test calls `advance`; due timers fire inside `advance`. */
export class FakeClock implements Clock {
  private t = 0;
  private timers: { at: number; fn: () => void; done: boolean }[] = [];

  now(): number {
    return this.t;
  }

  setTimeout(fn: () => void, ms: number): () => void {
    const timer = { at: this.t + ms, fn, done: false };
    this.timers.push(timer);
    return () => {
      timer.done = true;
    };
  }

  advance(ms: number): void {
    this.t += ms;
    for (const timer of this.timers) {
      if (!timer.done && timer.at <= this.t) {
        timer.done = true;
        timer.fn();
      }
    }
  }
}

/** A model call that takes `ms` of (fake) time, then answers `turn`. */
export function slow(clock: FakeClock, ms: number, turn: ModelTurn): Step {
  return () => {
    clock.advance(ms);
    return turn;
  };
}

/** A model call that takes `ms`, then never answers: it only ends when the loop aborts it. */
export function hang(clock: FakeClock, ms: number): Step {
  return (req) =>
    new Promise<ModelTurn>((_, reject) => {
      clock.advance(ms);
      if (req.signal.aborted) reject(new Error('aborted'));
      req.signal.addEventListener('abort', () => reject(new Error('aborted')));
    });
}
