// Place search, shared by GET /v1/places and the search_places tool, so the
// screens and the agent agree on "open at". Hours are read by src/data/hours.ts.
import type { PlaceFilters } from '../agent/tools/context.js';
import { isOpenAt, toMinutes } from '../data/hours.js';
import type { Place, PlaceData } from '../data/types.js';

export interface SearchFilters extends PlaceFilters {
  /** Exact price level 1–4 (the screens); the agent uses price_level_max. */
  price_level?: number | undefined;
  /** Part of the Vietnamese or English name, any case. */
  q?: string | undefined;
}

/** Every place that matches all the given filters, in id order. Incomplete places are kept: the tool drops them. */
export function searchPlaces(data: PlaceData, filters: SearchFilters): Place[] {
  const q = filters.q?.trim().toLocaleLowerCase('vi');
  const interests = filters.interests?.length ? new Set(filters.interests) : undefined;
  const openAt = filters.open_at;
  const minute = openAt ? toMinutes(openAt.time) : 0;

  return [...data.places.values()]
    .filter(
      (p) =>
        (filters.category === undefined || p.category === filters.category) &&
        (filters.district === undefined || p.district === filters.district) &&
        (filters.price_level === undefined || p.price_level === filters.price_level) &&
        (filters.price_level_max === undefined || p.price_level <= filters.price_level_max) &&
        (interests === undefined || p.interests.some((i) => interests.has(i))) &&
        (!q ||
          p.name.toLocaleLowerCase('vi').includes(q) ||
          (p.name_en ?? '').toLocaleLowerCase('vi').includes(q)) &&
        (openAt === undefined || isOpenAt(p, openAt.weekday, minute)),
    )
    .sort((a, b) => a.id.localeCompare(b.id));
}
