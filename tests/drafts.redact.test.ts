// The note goes into the prompt, so names and emails leave it first (task 2.5).
// A short name part (Vietnamese "An", "Do") is also an everyday word: it is
// replaced only where it is written as in the name, so "an outdoor café" and
// "do not include" reach the model as written (review on #34, point 3).
import { describe, expect, it } from 'vitest';
import { redactNote } from '../src/drafts/redact.js';

const MEMBERS = ['Do Van An', 'Binh Tran'];

describe('redactNote', () => {
  it('replaces whole names and name parts with the member ref', () => {
    expect(redactNote('Do Van An and binh tran love museums', MEMBERS)).toBe(
      'member_1 and member_2 love museums',
    );
    expect(redactNote('Binh wants pho; ask Tran', MEMBERS)).toBe(
      'member_2 wants pho; ask member_2',
    );
  });

  it('replaces a short name part written as in the name', () => {
    expect(redactNote('An is vegetarian', MEMBERS)).toBe('member_1 is vegetarian');
  });

  it('leaves everyday words that equal a short name part in another case', () => {
    expect(redactNote('an outdoor café, but do not include bars', MEMBERS)).toBe(
      'an outdoor café, but do not include bars',
    );
  });

  it('replaces email addresses', () => {
    expect(redactNote('mail x.y@example.com please', MEMBERS)).toBe('mail [email] please');
  });
});
