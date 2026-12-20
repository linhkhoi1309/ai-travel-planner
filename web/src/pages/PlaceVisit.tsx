// On a place page: want to go, check in, and reviews (brief section 4, part 3).
// The review form is shown to every signed-in user; without a check-in the
// server refuses it (403 no-checkin) and the reason is shown under the form.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bookmark, BookmarkCheck, MapPinCheck, MessageSquare, Star } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError, type MyPlaceState, type Reviews } from '../api';
import { Link } from '../components/Link';
import { Button, buttonClass } from '../components/ui/button';
import { Card, CardContent, CardHeader } from '../components/ui/card';
import { Field, Textarea } from '../components/ui/input';
import { cn } from '../lib/cn';
import { useMe } from '../lib/me';
import { toastError } from '../lib/query';
import { ErrorBox } from './common';

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

function Stars({ value, size = 'size-4' }: { value: number; size?: string }) {
  return (
    <span className="inline-flex" aria-label={`${value} out of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={cn(
            size,
            n <= Math.round(value) ? 'fill-warning text-warning' : 'text-muted-foreground',
          )}
          aria-hidden
        />
      ))}
    </span>
  );
}

export function VisitCard({ placeId }: { placeId: string }) {
  const user = useMe();
  const queryClient = useQueryClient();
  const key = ['my-place', placeId];
  const state = useQuery({
    queryKey: key,
    queryFn: () => api<MyPlaceState>('GET', `/v1/me/places/${encodeURIComponent(placeId)}`),
    enabled: !!user,
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: key });
    void queryClient.invalidateQueries({ queryKey: ['my-places'] });
  };
  const want = useMutation({
    mutationFn: (on: boolean) =>
      api(on ? 'PUT' : 'DELETE', `/v1/me/want-to-go/${encodeURIComponent(placeId)}`),
    onSuccess: (_r, on) => {
      refresh();
      toast.success(on ? 'Saved to Want to go' : 'Removed from Want to go');
    },
    onError: (e) => toastError(e),
  });
  const checkIn = useMutation({
    mutationFn: () => api('POST', `/v1/places/${encodeURIComponent(placeId)}/checkins`),
    onSuccess: () => {
      refresh();
      toast.success('Checked in', { description: 'You can review this place now.' });
    },
    onError: (e) => toastError(e),
  });

  if (!user) {
    return (
      <Card>
        <CardHeader title="Your visit" />
        <CardContent className="text-sm text-muted-foreground">
          <Link to="/signin" className="text-primary hover:underline">
            Sign in
          </Link>{' '}
          to save this place, check in and review it.
        </CardContent>
      </Card>
    );
  }
  const s = state.data;
  return (
    <Card>
      <CardHeader
        title="Your visit"
        description={
          s && s.checkins > 0
            ? `Checked in ${s.checkins} time(s), last on ${day(s.lastCheckinAt!)}`
            : 'Not checked in yet'
        }
      />
      <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
        <Button
          variant={s?.wantToGo ? 'secondary' : 'outline'}
          onClick={() => want.mutate(!s?.wantToGo)}
          loading={want.isPending}
          disabled={!s}
          aria-pressed={s?.wantToGo ?? false}
        >
          {s?.wantToGo ? (
            <BookmarkCheck className="size-4" aria-hidden />
          ) : (
            <Bookmark className="size-4" aria-hidden />
          )}
          {s?.wantToGo ? 'In Want to go' : 'Want to go'}
        </Button>
        <Button onClick={() => checkIn.mutate()} loading={checkIn.isPending} disabled={!s}>
          <MapPinCheck className="size-4" aria-hidden /> Check in here
        </Button>
        <Link
          to="/me/places"
          className={buttonClass('link', 'sm', 'justify-start sm:col-span-2 lg:col-span-1')}
        >
          See my map of visits
        </Link>
      </CardContent>
    </Card>
  );
}

function ReviewForm({ placeId, initial }: { placeId: string; initial: MyPlaceState['review'] }) {
  const queryClient = useQueryClient();
  const [rating, setRating] = useState(initial?.rating ?? 0);
  const [text, setText] = useState(initial?.text ?? '');
  const send = useMutation({
    mutationFn: () =>
      api('POST', `/v1/places/${encodeURIComponent(placeId)}/reviews`, { rating, text }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['reviews', placeId] });
      void queryClient.invalidateQueries({ queryKey: ['my-place', placeId] });
      toast.success(initial ? 'Review updated' : 'Review posted');
    },
  });
  const noCheckin =
    send.error instanceof ApiError && send.error.problem.type.endsWith('/no-checkin');
  return (
    <form
      className="grid gap-3 rounded-lg border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        send.mutate();
      }}
    >
      <fieldset className="grid gap-1.5">
        <legend className="text-sm font-medium">
          {initial ? 'Your review' : 'Write a review'}
        </legend>
        <div className="flex gap-1" role="radiogroup" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={rating === n}
              aria-label={`${n} star${n > 1 ? 's' : ''}`}
              onClick={() => setRating(n)}
              className="cursor-pointer rounded p-0.5 focus-visible:outline-2 focus-visible:outline-primary"
            >
              <Star
                className={cn(
                  'size-6',
                  n <= rating ? 'fill-warning text-warning' : 'text-muted-foreground',
                )}
                aria-hidden
              />
            </button>
          ))}
        </div>
      </fieldset>
      <Field label="What was it like?" hint="Optional, up to 2000 characters.">
        {(p) => (
          <Textarea
            {...p}
            value={text}
            maxLength={2000}
            rows={3}
            onChange={(e) => setText(e.target.value)}
          />
        )}
      </Field>
      {noCheckin ? (
        <p role="alert" className="text-sm text-destructive">
          You can review a place only after you check in there. Press “Check in here” when you
          visit.
        </p>
      ) : (
        <ErrorBox error={send.error as ApiError | null} />
      )}
      <Button type="submit" className="w-fit" loading={send.isPending} disabled={rating === 0}>
        {initial ? 'Update review' : 'Post review'}
      </Button>
    </form>
  );
}

export function ReviewsSection({ placeId }: { placeId: string }) {
  const user = useMe();
  const reviews = useQuery({
    queryKey: ['reviews', placeId],
    queryFn: () => api<Reviews>('GET', `/v1/places/${encodeURIComponent(placeId)}/reviews`),
  });
  const mine = useQuery({
    queryKey: ['my-place', placeId],
    queryFn: () => api<MyPlaceState>('GET', `/v1/me/places/${encodeURIComponent(placeId)}`),
    enabled: !!user,
  });
  const r = reviews.data;
  return (
    <section className="grid gap-3" aria-labelledby="reviews-title">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="reviews-title" className="text-lg font-semibold">
          Reviews
        </h2>
        {r && r.average !== null && (
          <span className="flex items-center gap-2 text-sm text-muted-foreground">
            <Stars value={r.average} /> {r.average} · {r.count} review(s)
          </span>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Only people who checked in here can review it.
      </p>
      {user && mine.data && (
        <ReviewForm
          key={mine.data.review?.updatedAt ?? 'new'}
          placeId={placeId}
          initial={mine.data.review}
        />
      )}
      {reviews.error ? (
        <ErrorBox error={reviews.error as ApiError} />
      ) : r && r.count === 0 ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <MessageSquare className="size-4" aria-hidden /> No reviews yet.
        </p>
      ) : (
        <ul className="grid gap-3">
          {r?.reviews.map((rv) => (
            <li key={rv.id} className="rounded-lg border p-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Stars value={rv.rating} />
                <span className="font-medium">{rv.author}</span>
                {rv.mine && <span className="text-xs text-primary">(you)</span>}
                <span className="text-xs text-muted-foreground">{day(rv.updatedAt)}</span>
              </div>
              {rv.text && <p className="mt-1.5 text-sm whitespace-pre-line">{rv.text}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
