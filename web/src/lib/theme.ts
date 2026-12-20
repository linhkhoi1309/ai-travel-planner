// Light, dark or the system's choice, remembered in this browser only. The
// storage may be missing (private window, blocked site data), so every access
// is guarded and the page works without it.
import { useCallback, useEffect, useState } from 'react';

export type ThemeChoice = 'system' | 'light' | 'dark';
const KEY = 'atp-theme';

function read(): ThemeChoice {
  try {
    const v = window.localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

function apply(choice: ThemeChoice): void {
  const root = document.documentElement;
  if (choice === 'system') delete root.dataset.theme;
  else root.dataset.theme = choice;
}

/** Applies the saved choice before the first render, to avoid a flash. */
export function applySavedTheme(): void {
  apply(read());
}

export function useTheme(): [ThemeChoice, (c: ThemeChoice) => void] {
  const [choice, setChoice] = useState<ThemeChoice>(read);
  useEffect(() => apply(choice), [choice]);
  const set = useCallback((c: ThemeChoice) => {
    setChoice(c);
    try {
      if (c === 'system') window.localStorage.removeItem(KEY);
      else window.localStorage.setItem(KEY, c);
    } catch {
      // Not remembered; the choice still holds for this visit.
    }
  }, []);
  return [choice, set];
}
