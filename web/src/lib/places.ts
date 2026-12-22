// How places look: photos from Wikimedia Commons (the shared data names the
// file page and the credit, not a copy of the image), and an icon and colour
// per category for the places without an open-licence photo.
import {
  Building2,
  Coffee,
  Landmark,
  Martini,
  Palette,
  ShoppingBag,
  Soup,
  Store,
  Ticket,
  Trees,
  Utensils,
  Church,
  MapPin,
  type LucideIcon,
} from 'lucide-react';
import type { Place, PlaceImage } from '../api';

const COMMONS_FILE = /^https:\/\/commons\.wikimedia\.org\/wiki\/File:(.+)$/;

/**
 * A sized image URL for a Commons photo, or null for any other source (the
 * data README says a few photos come from official sites with an unclear
 * licence; those are never shown).
 */
export function photoUrl(image: PlaceImage, width = 960): string | null {
  const m = COMMONS_FILE.exec(image.page);
  if (!m?.[1]) return null;
  const name = decodeURIComponent(m[1]);
  return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(name)}?width=${width}`;
}

export function photos(place: Pick<Place, 'images'>, width?: number) {
  return (place.images ?? [])
    .map((image) => ({ image, url: photoUrl(image, width) }))
    .filter((p): p is { image: PlaceImage; url: string } => p.url !== null);
}

export const CATEGORY_LOOK: Record<string, { icon: LucideIcon; tint: string; label: string }> = {
  museum: { icon: Landmark, tint: 'from-sky-500/25 to-indigo-500/25', label: 'Museum' },
  landmark: { icon: Building2, tint: 'from-teal-500/25 to-sky-500/25', label: 'Landmark' },
  religious_site: {
    icon: Church,
    tint: 'from-amber-500/25 to-rose-500/20',
    label: 'Religious site',
  },
  park_nature: { icon: Trees, tint: 'from-emerald-500/25 to-lime-500/20', label: 'Park & nature' },
  entertainment: {
    icon: Ticket,
    tint: 'from-fuchsia-500/20 to-violet-500/25',
    label: 'Entertainment',
  },
  art_culture: { icon: Palette, tint: 'from-rose-500/20 to-orange-500/20', label: 'Art & culture' },
  shopping_mall: {
    icon: ShoppingBag,
    tint: 'from-violet-500/20 to-sky-500/20',
    label: 'Shopping mall',
  },
  market: { icon: Store, tint: 'from-orange-500/25 to-amber-500/20', label: 'Market' },
  street_food: { icon: Soup, tint: 'from-orange-500/25 to-red-500/20', label: 'Street food' },
  restaurant: { icon: Utensils, tint: 'from-red-500/20 to-amber-500/20', label: 'Restaurant' },
  cafe: { icon: Coffee, tint: 'from-amber-600/25 to-yellow-500/15', label: 'Café & tea' },
  nightlife: { icon: Martini, tint: 'from-indigo-500/30 to-fuchsia-500/20', label: 'Nightlife' },
};

export function categoryLook(category: string) {
  return (
    CATEGORY_LOOK[category] ?? {
      icon: MapPin,
      tint: 'from-slate-500/20 to-slate-400/20',
      label: category,
    }
  );
}

export const PRICE_LEVELS: Record<number, string> = {
  1: 'Under 50k',
  2: '50–150k',
  3: '150–400k',
  4: 'Over 400k',
};
