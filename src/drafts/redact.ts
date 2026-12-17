// The user's note goes into the prompt, so it loses every email address and
// every member's name (whole name and each part) before the model sees it:
// a name becomes that member's member_n. A part of 1–2 letters ("An", "Do")
// is also an everyday word, so it is replaced only where it is written as in
// the name: "An is vegetarian" loses the name, "an outdoor café" stays.
const EMAIL = /[^\s@<>()[\],;:"]+@[^\s@<>()[\],;:"]+\.[^\s@<>()[\],;:"]+/gu;
const MAX_NOTE = 300;

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Refs are written as one private-use character each until the end, so no
 * later replacement can match inside one ("member" in "member_2").
 */
const MARK = 0xe000;
const MARKS = /[\uE000-\uF8FF]/gu;

export function redactNote(note: string, memberNames: string[]): string {
  const mark = (i: number) => String.fromCharCode(MARK + i);
  let out = note
    .replace(MARKS, '')
    .replace(EMAIL, '[email]')
    // A ref the user typed is already anonymous.
    .replace(/(?<![\p{L}\p{N}_])member_(\d{1,3})(?![\p{L}\p{N}_])/gu, (ref, n: string) =>
      Number(n) >= 1 && Number(n) <= memberNames.length ? mark(Number(n) - 1) : ref,
    );

  // Which members each whole name or word of a name belongs to.
  const owners = new Map<string, Set<number>>();
  const texts = new Map<string, string>();
  memberNames.forEach((name, i) => {
    for (const text of [name.trim(), ...name.trim().split(/\s+/u)]) {
      if (!text || /^\p{N}+$/u.test(text)) continue;
      // A short part is matched as written, so its case is part of the key.
      const key = [...text].length >= 3 ? text.toLowerCase() : text;
      texts.set(key, text);
      owners.set(key, (owners.get(key) ?? new Set()).add(i));
    }
  });
  // Whole names first: longest first, then each word of a name.
  const keys = [...texts.keys()].sort((a, b) => b.length - a.length);
  for (const key of keys) {
    const text = texts.get(key)!;
    const members = [...owners.get(key)!];
    out = out.replace(
      new RegExp(
        `(?<![\\p{L}\\p{N}])${escape(text)}(?![\\p{L}\\p{N}])`,
        [...text].length >= 3 ? 'giu' : 'gu',
      ),
      // A part several members share would name the wrong one.
      mark(members.length === 1 ? members[0]! : memberNames.length),
    );
  }
  return out
    .replace(MARKS, (c) => {
      const i = c.charCodeAt(0) - MARK;
      return i < memberNames.length ? `member_${i + 1}` : '[name]';
    })
    .slice(0, MAX_NOTE);
}
