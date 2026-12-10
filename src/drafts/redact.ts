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

export function redactNote(note: string, memberNames: string[]): string {
  let out = note.replace(EMAIL, '[email]');
  // Whole names first, longest first, then each word of a name.
  const replacements: [string, string, string][] = [];
  memberNames.forEach((name, i) => {
    const ref = `member_${i + 1}`;
    replacements.push([name.trim(), ref, 'giu']);
    for (const part of name.trim().split(/\s+/u)) {
      if ([...part].length >= 3) replacements.push([part, ref, 'giu']);
      else if (part) replacements.push([part, ref, 'gu']);
    }
  });
  replacements.sort((a, b) => b[0].length - a[0].length);
  for (const [text, ref, flags] of replacements) {
    if (!text) continue;
    out = out.replace(
      new RegExp(`(?<![\\p{L}\\p{N}])${escape(text)}(?![\\p{L}\\p{N}])`, flags),
      ref,
    );
  }
  return out.slice(0, MAX_NOTE);
}
