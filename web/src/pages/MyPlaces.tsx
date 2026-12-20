// Your places (brief section 4, part 3): the want-to-go list and the places
// you checked in at, with the map of visits.
import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookmarkX, Bookmark, MapPinned } from 'lucide-react';
import { api, ApiError, type MyPlaces } from '../api';
import { Link } from '../components/Link';
import { PlacesMap, type MapPoint } from '../components/PlacesMap';
import { Badge } from '../components/ui/badge';
import { Button, buttonClass } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
import { EmptyState } from '../components/ui/empty-state';
import { PageHeader } from '../components/ui/page-header';
import { PageSkeleton } from '../components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import { categoryLook } from '../lib/places';
import { toastError } from '../lib/query';
import { ErrorBox } from './common';

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

export function MyPlacesPage() {
  const queryClient = useQueryClient();
  const q = useQuery({
    queryKey: ['my-places'],
    queryFn: () => api<MyPlaces>('GET', '/v1/me/places'),
  });
  const remove = useMutation({
    mutationFn: (placeId: string) =>
      api('DELETE', `/v1/me/want-to-go/${encodeURIComponent(placeId)}`),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['my-places'] }),
    onError: (e) => toastError(e),
  });

  const points = useMemo<MapPoint[]>(
    () =>
      (q.data?.visited ?? []).flatMap((v) =>
        v.lat !== null && v.lon !== null
          ? [
              {
                id: v.placeId,
                name: v.name,
                lat: v.lat,
                lon: v.lon,
                detail: `${v.checkins} check-in(s), last ${when(v.lastAt)}`,
              },
            ]
          : [],
      ),
    [q.data],
  );

  if (q.error) return <ErrorBox error={q.error as ApiError} />;
  if (!q.data) return <PageSkeleton />;
  const { wantToGo, visited } = q.data;

  return (
    <>
      <PageHeader
        title="My places"
        description="Places you want to go to, and the places you checked in at. Check in on a place's page."
      />
      <Tabs defaultValue={visited.length || !wantToGo.length ? 'visited' : 'want'}>
        <TabsList>
          <TabsTrigger value="visited">Visited ({visited.length})</TabsTrigger>
          <TabsTrigger value="want">Want to go ({wantToGo.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="visited" className="grid gap-4">
          <PlacesMap points={points} label="Map of the places you checked in at" />
          {visited.length === 0 ? (
            <EmptyState
              icon={MapPinned}
              title="No check-ins yet"
              action={
                <Link to="/" className={buttonClass('primary', 'sm')}>
                  Explore places
                </Link>
              }
            >
              Open a place and press Check in when you are there. Your visits show on this map, and
              you can review a place after a check-in.
            </EmptyState>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {visited.map((v) => {
                const look = categoryLook(v.category ?? '');
                return (
                  <li key={v.placeId}>
                    <Card>
                      <CardContent className="flex items-center gap-3">
                        <look.icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                        <div className="min-w-0 flex-1">
                          <Link
                            to={`/places/${encodeURIComponent(v.placeId)}`}
                            className="font-medium hover:text-primary"
                          >
                            {v.name}
                          </Link>
                          <p className="text-xs text-muted-foreground">
                            {v.district} · last {when(v.lastAt)}
                          </p>
                        </div>
                        <Badge tone="success">{v.checkins}×</Badge>
                      </CardContent>
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}
        </TabsContent>

        <TabsContent value="want">
          {wantToGo.length === 0 ? (
            <EmptyState
              icon={Bookmark}
              title="Nothing saved yet"
              action={
                <Link to="/" className={buttonClass('primary', 'sm')}>
                  Explore places
                </Link>
              }
            >
              Press Want to go on a place to keep it here.
            </EmptyState>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {wantToGo.map((w) => {
                const look = categoryLook(w.category ?? '');
                return (
                  <li key={w.placeId}>
                    <Card>
                      <CardContent className="flex items-center gap-3">
                        <look.icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                        <div className="min-w-0 flex-1">
                          <Link
                            to={`/places/${encodeURIComponent(w.placeId)}`}
                            className="font-medium hover:text-primary"
                          >
                            {w.name}
                          </Link>
                          <p className="text-xs text-muted-foreground">{w.district}</p>
                        </div>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Remove ${w.name} from want to go`}
                          onClick={() => remove.mutate(w.placeId)}
                        >
                          <BookmarkX className="size-4" aria-hidden />
                        </Button>
                      </CardContent>
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}
        </TabsContent>
      </Tabs>
    </>
  );
}
