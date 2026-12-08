import type { ApiError, Violation } from '../api';

export function ErrorBox({ error }: { error: ApiError | Error | null }) {
  if (!error) return null;
  const p = 'problem' in error ? error.problem : null;
  return (
    <div className="error" role="alert">
      <strong>{p?.title ?? 'Error'}</strong>: {error.message}
      {p?.errors && (
        <ul>
          {p.errors.map((e, i) => (
            <li key={i}>
              <code>{e.pointer || '(body)'}</code> {e.detail}
            </li>
          ))}
        </ul>
      )}
      {p?.violations && <Violations items={p.violations} />}
    </div>
  );
}

export function Violations({ items }: { items: Violation[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="violations">
      {items.map((v, i) => (
        <li key={i}>
          <code>{v.rule}</code>
          {v.stop !== null && ` (stop ${v.stop + 1})`}: {v.detail}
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
