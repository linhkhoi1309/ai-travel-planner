// Loads the shared place data (data/, the product owners' data at 50d277c) once, into the maps of
// PlaceData. The files are read as published and never changed (README, "Place data").
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { MenuItem, Place, PlaceData, TravelTimeMatrix } from './types.js';

/** data/ at the repository root. */
export const DEFAULT_DATA_DIR = fileURLToPath(new URL('../../data/', import.meta.url));

function readJson<T>(dir: string, file: string): T {
  return JSON.parse(readFileSync(join(dir, file), 'utf8')) as T;
}

export function loadData(dir: string = DEFAULT_DATA_DIR): PlaceData {
  const places = readJson<Place[]>(dir, 'places.json');
  const menu = readJson<MenuItem[]>(dir, 'menu_items.json');
  const matrix = readJson<TravelTimeMatrix>(dir, 'travel_time_matrix.json');

  const menuByPlace = new Map<string, MenuItem[]>();
  for (const item of menu) {
    const list = menuByPlace.get(item.place_id);
    if (list) list.push(item);
    else menuByPlace.set(item.place_id, [item]);
  }

  // Row and column i belong to place_ids[i]; never assume the order of places.json.
  const index = new Map(matrix.place_ids.map((id, i) => [id, i]));
  const lookup =
    (table: number[][]) =>
    (fromId: string, toId: string): number | undefined => {
      const i = index.get(fromId);
      const j = index.get(toId);
      return i === undefined || j === undefined ? undefined : table[i]?.[j];
    };

  return {
    places: new Map(places.map((p) => [p.id, p])),
    menuItems: new Map(menu.map((m) => [m.item_id, m])),
    menuByPlace,
    travelMinutes: lookup(matrix.minutes),
    travelMetres: lookup(matrix.distance_m),
  };
}

let cached: PlaceData | undefined;

/** The data in data/, read on first use and kept for the life of the process. */
export function defaultData(): PlaceData {
  cached ??= loadData();
  return cached;
}
