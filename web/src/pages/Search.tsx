import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Clock, SearchX, Search as SearchIcon, X } from 'lucide-react';
import { api, ApiError, vietnamNow, WEEKDAYS, type Place, type Weekday } from '../api';
import { PlaceCard } from '../components/PlaceCard';
import { Button } from '../components/ui/button';
import { EmptyState } from '../components/ui/empty-state';
import { Input, Label, Select } from '../components/ui/input';
import { Skeleton } from '../components/ui/skeleton';
import { CATEGORIES, ErrorBox } from './common';

const DISTRICTS = [
  'Quận 1',
  'Quận 3',
  'Quận 4',
  'Quận 5',
  'Quận 6',
  'Quận 7',
  'Quận 8',
  'Quận 10',
  'Quận 11',
  'Bình Thạnh',
  'Phú Nhuận',
  'Tân Bình',
  'Tân Phú',
  'Bình Tân',
  'Gò Vấp',
  'Thủ Đức',
  'Thủ Đức (Quận 2)',
  'Thủ Đức (Quận 9)',
  'Củ Chi',
  'Cần Giờ',
];

const WEEKDAY_LABEL: Record<Weekday, string> = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
};

/** The value after the user stops typing for `ms`. */
function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function SearchPage() {
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [district, setDistrict] = useState('');
  const [priceLevel, setPriceLevel] = useState('');
  const [weekday, setWeekday] = useState<Weekday | ''>('');
  const [time, setTime] = useState('');

  const params = new URLSearchParams();
  if (q.trim()) params.set('q', q.trim());
  if (category) params.set('category', category);
  if (district) params.set('district', district);
  if (priceLevel) params.set('price_level', priceLevel);
  if (weekday && time) {
    params.set('open_weekday', weekday);
    params.set('open_time', time);
  }
  const query = useDebounced(params.toString(), 200);

  const places = useQuery({
    queryKey: ['places', query],
    queryFn: () => api<{ places: Place[] }>('GET', `/v1/places?${query}`),
    placeholderData: keepPreviousData,
  });

  const openNow = () => {
    const now = vietnamNow();
    setWeekday(now.weekday);
    setTime(now.time);
  };
  const anyFilter = q || category || district || priceLevel || weekday || time;
  const clearAll = () => {
    setQ('');
    setCategory('');
    setDistrict('');
    setPriceLevel('');
    setWeekday('');
    setTime('');
  };

  return (
    <>
      <section className="relative mb-8 overflow-hidden rounded-2xl border bg-gradient-to-br from-primary-soft via-card to-accent-soft px-6 py-10 sm:px-10">
        <p className="text-sm font-medium text-primary">150 checked places · Ho Chi Minh City</p>
        <h1 className="mt-2 max-w-2xl text-3xl font-semibold text-balance sm:text-4xl">
          Find places that are open, nearby and within budget
        </h1>
        <p className="mt-3 max-w-xl text-muted-foreground">
          Opening hours, ticket and menu prices checked by hand. Plan a day for your group from the
          Groups page.
        </p>
        <div className="relative mt-6 max-w-xl">
          <SearchIcon
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by name, e.g. Bến Thành, bánh mì…"
            aria-label="Search by name"
            className="h-12 pl-9 text-base shadow-sm"
          />
        </div>
      </section>

      <div className="grid gap-8 lg:grid-cols-[260px_1fr]">
        <aside aria-label="Filters" className="grid content-start gap-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Filters</h2>
            {anyFilter && (
              <Button variant="link" onClick={clearAll}>
                Clear all
              </Button>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-1">
            <div className="grid gap-1.5">
              <Label htmlFor="f-type">Type</Label>
              <Select id="f-type" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">Any type</option>
                {CATEGORIES.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="f-district">District</Label>
              <Select
                id="f-district"
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
              >
                <option value="">Any district</option>
                {DISTRICTS.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </Select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="f-price">Price level</Label>
              <Select
                id="f-price"
                value={priceLevel}
                onChange={(e) => setPriceLevel(e.target.value)}
              >
                <option value="">Any price</option>
                <option value="1">₫ · under 50k</option>
                <option value="2">₫₫ · 50–150k</option>
                <option value="3">₫₫₫ · 150–400k</option>
                <option value="4">₫₫₫₫ · over 400k</option>
              </Select>
            </div>
          </div>
          <fieldset className="grid gap-2 rounded-lg border p-3">
            <legend className="px-1 text-sm font-medium">Open at</legend>
            <div className="grid grid-cols-2 gap-2">
              <Select
                value={weekday}
                onChange={(e) => setWeekday(e.target.value as Weekday | '')}
                aria-label="Weekday"
              >
                <option value="">Any day</option>
                {WEEKDAYS.map((d) => (
                  <option key={d} value={d}>
                    {WEEKDAY_LABEL[d]}
                  </option>
                ))}
              </Select>
              <Input
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                aria-label="Time"
              />
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={openNow} className="flex-1">
                <Clock className="size-3.5" aria-hidden /> Open now
              </Button>
              {(weekday || time) && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setWeekday('');
                    setTime('');
                  }}
                  aria-label="Clear the opening time"
                >
                  <X className="size-3.5" />
                </Button>
              )}
            </div>
            {weekday && !time && <p className="text-xs text-warning">Pick a time too.</p>}
            <p className="text-xs text-muted-foreground">Vietnam time (UTC+7)</p>
          </fieldset>
        </aside>

        <section aria-live="polite" aria-busy={places.isFetching}>
          <ErrorBox error={places.error as ApiError | null} className="mb-4" />
          <div className="mb-4 flex items-center justify-between">
            <p className="text-sm text-muted-foreground">
              {places.data ? `${places.data.places.length} places` : 'Loading places…'}
            </p>
          </div>
          {places.isPending ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} className="h-72 rounded-xl" />
              ))}
            </div>
          ) : places.data && places.data.places.length === 0 ? (
            <EmptyState
              icon={SearchX}
              title="No place matches these filters"
              action={
                <Button variant="outline" size="sm" onClick={clearAll}>
                  Clear the filters
                </Button>
              }
            >
              Try another district, a wider price range or a different time.
            </EmptyState>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {places.data?.places.map((p) => (
                <PlaceCard key={p.id} place={p} />
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
