import { ApiError, type Violation } from '../api';
import { Alert } from '../components/ui/alert';

/** A problem (RFC 9457) from the API, with its field errors and validator violations. */
export function ErrorBox({
  error,
  className,
}: {
  error: ApiError | Error | null | undefined;
  className?: string;
}) {
  if (!error) return null;
  const p = error instanceof ApiError ? error.problem : null;
  return (
    <Alert tone="destructive" title={p?.title ?? 'Something went wrong'} live className={className}>
      <p>{error.message}</p>
      {p?.errors && p.errors.length > 0 && (
        <ul className="mt-1">
          {p.errors.map((e, i) => (
            <li key={i}>
              {e.pointer && <code className="text-xs">{e.pointer}</code>} {e.detail}
            </li>
          ))}
        </ul>
      )}
      {p?.violations && <Violations items={p.violations} />}
    </Alert>
  );
}

/** Which of the validator's five checks a rule id belongs to, in words. */
export const RULE_LABEL: Record<string, string> = {
  V1_EXISTS: 'Places and items exist',
  V2_OPENING_HOURS: 'Opening hours',
  V3_TRAVEL_TIME: 'Travel time',
  V4_SPENDING: 'Spending',
  V5_RAIN: 'Rain',
};

export function Violations({ items }: { items: Violation[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="mt-1 grid gap-1">
      {items.map((v, i) => (
        <li key={i}>
          <span className="font-medium">{RULE_LABEL[v.rule] ?? v.rule}</span>
          {v.stop !== null && (
            <span className="text-muted-foreground"> · stop {v.stop + 1}</span>
          )}: {v.detail}
        </li>
      ))}
    </ul>
  );
}

export const CATEGORIES: [string, string][] = [
  ['museum', 'Museum'],
  ['landmark', 'Landmark'],
  ['religious_site', 'Religious site'],
  ['park_nature', 'Park & nature'],
  ['entertainment', 'Entertainment'],
  ['art_culture', 'Art & culture'],
  ['shopping_mall', 'Shopping mall'],
  ['market', 'Market'],
  ['street_food', 'Street food'],
  ['restaurant', 'Restaurant'],
  ['cafe', 'Café & tea'],
  ['nightlife', 'Nightlife'],
];

export const INTERESTS = [
  'history',
  'culture',
  'art',
  'architecture',
  'religion',
  'nature',
  'photography',
  'food',
  'street_food',
  'cafe',
  'nightlife',
  'shopping',
  'entertainment',
  'local_life',
  'family',
  'music',
  'view',
];

/** "street_food" → "Street food". */
export function humanize(s: string): string {
  const t = s.replace(/_/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}
