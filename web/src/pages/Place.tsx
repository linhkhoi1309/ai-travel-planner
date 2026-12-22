import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  CalendarCheck,
  Clock,
  ExternalLink,
  MapPin,
  Sun,
  Ticket,
  Umbrella,
} from 'lucide-react';
import { api, ApiError, vietnamNow, vnd, WEEKDAYS, type MenuItem, type Place } from '../api';
import { Link } from '../components/Link';
import { PlaceCover } from '../components/PlaceCard';
import { Badge, type BadgeTone } from '../components/ui/badge';
import { buttonClass } from '../components/ui/button';
import { Card, CardContent, CardHeader } from '../components/ui/card';
import { Skeleton } from '../components/ui/skeleton';
import { Table, Td, Th } from '../components/ui/table';
import { cn } from '../lib/cn';
import { categoryLook, photos, PRICE_LEVELS } from '../lib/places';
import { ErrorBox } from './common';
import { ReviewsSection, VisitCard } from './PlaceVisit';

const DAY: Record<string, string> = {
  mon: 'Mon',
  tue: 'Tue',
  wed: 'Wed',
  thu: 'Thu',
  fri: 'Fri',
  sat: 'Sat',
  sun: 'Sun',
};

const KIND_TONE: Record<string, BadgeTone> = {
  ticket: 'primary',
  food: 'accent',
  drink: 'success',
  service: 'neutral',
};

export function Hours({ place }: { place: Place }) {
  const today = vietnamNow().weekday;
  return (
    <dl className="grid grid-cols-[3rem_1fr] gap-x-3 gap-y-1.5 text-sm">
      {WEEKDAYS.map((d) => {
        const periods = place.opening_hours[d] ?? [];
        const isToday = d === today;
        return (
          <div key={d} className="contents">
            <dt className={cn('text-muted-foreground', isToday && 'font-semibold text-foreground')}>
              {DAY[d]}
            </dt>
            <dd className={cn(isToday && 'font-semibold')}>
              {periods.length ? (
                periods.map(([o, c]) => `${o}–${c}`).join(', ')
              ) : (
                <span className="text-destructive">Closed</span>
              )}
              {isToday && (
                <Badge tone="primary" className="ml-2">
                  Today
                </Badge>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function Gallery({ place }: { place: Place }) {
  const list = photos(place, 1280);
  const [i, setI] = useState(0);
  const current = list[i];
  return (
    <div className="grid gap-2">
      <div className="relative aspect-[16/9] overflow-hidden rounded-xl border bg-muted">
        {current ? (
          <img
            src={current.url}
            alt={`${place.name}, photo ${i + 1} of ${list.length}`}
            className="h-full w-full object-cover"
          />
        ) : (
          <PlaceCover place={place} />
        )}
      </div>
      {current && (
        <p className="text-xs text-muted-foreground">
          Photo:{' '}
          <a href={current.image.page} target="_blank" rel="noreferrer" className="hover:underline">
            {current.image.author}
          </a>
          ,{' '}
          {current.image.license_url ? (
            <a
              href={current.image.license_url}
              target="_blank"
              rel="noreferrer"
              className="hover:underline"
            >
              {current.image.license}
            </a>
          ) : (
            current.image.license
          )}
          , via Wikimedia Commons
        </p>
      )}
      {list.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Photos">
          {list.map((p, j) => (
            <button
              key={p.image.file}
              type="button"
              onClick={() => setI(j)}
              aria-label={`Show photo ${j + 1}`}
              aria-pressed={i === j}
              className={cn(
                'h-16 w-24 shrink-0 cursor-pointer overflow-hidden rounded-md border-2',
                i === j ? 'border-primary' : 'border-transparent opacity-70 hover:opacity-100',
              )}
            >
              <img src={photoThumb(p.url)} alt="" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const photoThumb = (url: string) => url.replace(/width=\d+$/, 'width=200');

function hostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function MapEmbed({ place }: { place: Place }) {
  if (place.lat === undefined || place.lon === undefined) return null;
  const { lat, lon } = place;
  const d = 0.004;
  const embed = `https://www.openstreetmap.org/export/embed.html?bbox=${lon - d},${lat - d},${lon + d},${lat + d}&layer=mapnik&marker=${lat},${lon}`;
  const full = `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`;
  return (
    <div className="grid gap-2">
      <iframe
        title={`Map of ${place.name}`}
        src={embed}
        loading="lazy"
        className="aspect-[4/3] w-full rounded-lg border"
      />
      <a
        href={full}
        target="_blank"
        rel="noreferrer"
        className={buttonClass('link', 'sm', 'justify-start')}
      >
        Open in OpenStreetMap <ExternalLink className="size-3.5" aria-hidden />
      </a>
    </div>
  );
}

export function PlacePage({ id }: { id: string }) {
  const q = useQuery({
    queryKey: ['place', id],
    queryFn: () =>
      api<{ place: Place; menu: MenuItem[] }>('GET', `/v1/places/${encodeURIComponent(id)}`),
  });

  if (q.error) return <ErrorBox error={q.error as ApiError} />;
  if (!q.data) {
    return (
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]" role="status" aria-label="Loading">
        <div className="grid gap-4">
          <Skeleton className="h-8 w-80 max-w-full" />
          <Skeleton className="aspect-[16/9] rounded-xl" />
          <Skeleton className="h-24" />
        </div>
        <Skeleton className="h-96 rounded-xl" />
      </div>
    );
  }

  const { place, menu } = q.data;
  const look = categoryLook(place.category);
  return (
    <div className="grid gap-6">
      <Link to="/" className={buttonClass('link', 'sm', 'w-fit text-muted-foreground')}>
        <ArrowLeft className="size-4" aria-hidden /> Back to Explore
      </Link>
      <div className="grid gap-2">
        <div className="flex flex-wrap gap-2">
          <Badge tone="primary">
            <look.icon className="size-3" aria-hidden />
            {place.category_vi ?? look.label}
          </Badge>
          <Badge tone={place.indoor_outdoor === 'outdoor' ? 'warning' : 'neutral'}>
            {place.indoor_outdoor === 'outdoor' ? (
              <Sun className="size-3" aria-hidden />
            ) : (
              <Umbrella className="size-3" aria-hidden />
            )}
            {place.indoor_outdoor === 'outdoor' ? 'Outdoor' : 'Indoor'}
          </Badge>
          <Badge>{PRICE_LEVELS[place.price_level]}</Badge>
        </div>
        <h1 className="text-2xl font-semibold text-balance sm:text-3xl">{place.name}</h1>
        {place.name_en && <p className="text-muted-foreground">{place.name_en}</p>}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="grid min-w-0 content-start gap-6">
          <Gallery place={place} />
          {place.description && (
            <section className="grid gap-2">
              <h2 className="text-lg font-semibold">About</h2>
              <p className="leading-relaxed whitespace-pre-line">{place.description}</p>
            </section>
          )}
          <section className="grid gap-3">
            <h2 className="text-lg font-semibold">Menu and tickets</h2>
            {menu.length === 0 ? (
              <p className="text-sm text-muted-foreground">No items listed.</p>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Item</Th>
                    <Th>Kind</Th>
                    <Th className="text-right">Price</Th>
                  </tr>
                </thead>
                <tbody>
                  {menu.map((m) => (
                    <tr key={m.item_id}>
                      <Td className="font-medium">{m.name}</Td>
                      <Td>
                        <Badge tone={KIND_TONE[m.kind] ?? 'neutral'} className="capitalize">
                          {m.kind}
                        </Badge>
                      </Td>
                      <Td className="text-right tabular-nums">{vnd(m.price_vnd)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
            <p className="text-xs text-muted-foreground">
              Prices in VND, as checked
              {place.checked_at ? ` on ${place.checked_at}` : ''}. Seen a wrong price? You can
              report it on a stop of a saved plan.
            </p>
          </section>
          <ReviewsSection placeId={place.id} />
        </div>

        <aside className="grid content-start gap-4">
          <VisitCard placeId={place.id} />
          <Card>
            <CardContent className="grid gap-4 text-sm">
              <div className="flex gap-3">
                <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <div>
                  <p>{place.address}</p>
                  <p className="text-muted-foreground">{place.district}</p>
                </div>
              </div>
              <div className="flex gap-3">
                <Ticket className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <p>
                  {place.ticket_price_vnd ? `Ticket ${vnd(place.ticket_price_vnd)}` : 'Free entry'}
                </p>
              </div>
              <div className="flex gap-3">
                <Clock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <p>Usually about {place.typical_duration_min} minutes</p>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader title="Opening hours" description="Vietnam time (UTC+7)" />
            <CardContent className="grid gap-3">
              <Hours place={place} />
              {place.opening_hours_note && (
                <p className="text-xs text-muted-foreground">{place.opening_hours_note}</p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader title="Map" />
            <CardContent>
              <MapEmbed place={place} />
            </CardContent>
          </Card>
          {place.sources && place.sources.length > 0 && (
            <Card>
              <CardHeader
                title="Sources"
                description={place.checked_at ? `Checked ${place.checked_at}` : undefined}
              />
              <CardContent>
                <ul className="grid gap-1.5 text-xs">
                  {place.sources.map((s) => (
                    <li key={s.url} className="flex items-start gap-2">
                      <CalendarCheck
                        className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
                        aria-hidden
                      />
                      <a
                        href={s.url}
                        target="_blank"
                        rel="noreferrer"
                        className="break-all text-primary hover:underline"
                      >
                        {hostname(s.url)}
                      </a>
                      <span className="text-muted-foreground">({s.covers.join(', ')})</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}
