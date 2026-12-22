import { useState } from 'react';
import { Clock, MapPin, Sun, Umbrella } from 'lucide-react';
import type { Place } from '../api';
import { cn } from '../lib/cn';
import { categoryLook, photos, PRICE_LEVELS } from '../lib/places';
import { Link } from './Link';
import { Badge } from './ui/badge';

/** The photo of a place, or its category's icon when it has no open-licence photo. */
export function PlaceCover({
  place,
  width = 480,
  className,
}: {
  place: Place;
  width?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const photo = photos(place, width)[0];
  const look = categoryLook(place.category);
  if (photo && !failed) {
    return (
      <img
        src={photo.url}
        alt={`${place.name} (photo: ${photo.image.author}, ${photo.image.license})`}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className={cn('h-full w-full object-cover', className)}
      />
    );
  }
  return (
    <div
      className={cn(
        'grid h-full w-full place-items-center bg-gradient-to-br',
        look.tint,
        className,
      )}
      aria-hidden
    >
      <look.icon className="size-10 text-foreground/40" />
    </div>
  );
}

export function PlaceCard({ place }: { place: Place }) {
  const look = categoryLook(place.category);
  return (
    <Link
      to={`/places/${place.id}`}
      className="group flex flex-col overflow-hidden rounded-xl border bg-card shadow-xs transition hover:-translate-y-0.5 hover:shadow-md focus-visible:-translate-y-0.5"
    >
      <div className="relative aspect-[16/10] overflow-hidden bg-muted">
        <PlaceCover place={place} className="transition duration-300 group-hover:scale-[1.03]" />
        <Badge
          tone="neutral"
          className="absolute top-2 left-2 bg-card/90 text-foreground shadow-sm"
        >
          <look.icon className="size-3" aria-hidden />
          {place.category_vi ?? look.label}
        </Badge>
      </div>
      <div className="grid flex-1 content-start gap-1.5 p-4">
        <h3 className="leading-snug font-semibold group-hover:text-primary">{place.name}</h3>
        {place.name_en && (
          <p className="-mt-1 truncate text-sm text-muted-foreground">{place.name_en}</p>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <MapPin className="size-3.5" aria-hidden />
            {place.district}
          </span>
          <span className="inline-flex items-center gap-1">
            <Clock className="size-3.5" aria-hidden />~{place.typical_duration_min} min
          </span>
          <span className="inline-flex items-center gap-1">
            {place.indoor_outdoor === 'outdoor' ? (
              <Sun className="size-3.5" aria-hidden />
            ) : (
              <Umbrella className="size-3.5" aria-hidden />
            )}
            {place.indoor_outdoor === 'outdoor' ? 'Outdoor' : 'Indoor'}
          </span>
        </div>
        <div className="mt-auto flex items-center justify-between pt-2 text-sm">
          <span
            className="font-medium tracking-wider text-foreground"
            title={PRICE_LEVELS[place.price_level]}
          >
            {'₫'.repeat(place.price_level)}
            <span className="text-muted-foreground/40">{'₫'.repeat(4 - place.price_level)}</span>
          </span>
          <span className="text-xs text-muted-foreground">{PRICE_LEVELS[place.price_level]}</span>
        </div>
      </div>
    </Link>
  );
}
