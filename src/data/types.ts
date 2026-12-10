// Types of the shared place data in data/ (the product owners' data at 50d277c). The fields and
// their meaning are documented in data/README.md; keep these in step with it.

export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

/** ["HH:MM", "HH:MM"] in Vietnam time. The close may pass 24:00 ("26:00" = 02:00 next day). */
export type OpeningPeriod = [string, string];

export interface Place {
  id: string;
  name: string;
  name_en: string | null;
  category: string;
  category_vi: string;
  district: string;
  address: string;
  lat: number;
  lon: number;
  coord_precision: 'poi' | 'street';
  description: string;
  indoor_outdoor: 'indoor' | 'outdoor';
  /** Display and filtering only: the ticket is already an item in the menu. */
  ticket_price_vnd: number | null;
  price_level: 1 | 2 | 3 | 4;
  typical_duration_min: number;
  opening_hours: Partial<Record<Weekday, OpeningPeriod[]>>;
  opening_hours_note: string | null;
  interests: string[];
  sources: { url: string; covers: string[] }[];
}

export interface MenuItem {
  item_id: string;
  place_id: string;
  name: string;
  kind: 'ticket' | 'food' | 'drink' | 'service';
  price_vnd: number;
}

export interface TravelTimeMatrix {
  mode: 'motorbike';
  place_ids: string[];
  /** minutes[i][j]: from place_ids[i] to place_ids[j]. Look indices up by id. */
  minutes: number[][];
  distance_m: number[][];
}

/** The data, loaded once at startup (src/data/load.ts, task 1.1). */
export interface PlaceData {
  places: Map<string, Place>;
  menuItems: Map<string, MenuItem>;
  menuByPlace: Map<string, MenuItem[]>;
  /** Motorbike minutes from one place to another, or undefined for an unknown id. */
  travelMinutes(fromId: string, toId: string): number | undefined;
  /** Motorbike distance in metres, or undefined for an unknown id. */
  travelMetres(fromId: string, toId: string): number | undefined;
}
