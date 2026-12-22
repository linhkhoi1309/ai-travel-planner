import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError } from '../api';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardFooter, CardHeader } from '../components/ui/card';
import { PageHeader } from '../components/ui/page-header';
import { Skeleton } from '../components/ui/skeleton';
import { cn } from '../lib/cn';
import { ErrorBox, humanize, INTERESTS } from './common';

interface Profile {
  interests: string[];
  visitedPlaceIds: string[];
}

export function ProfilePage() {
  const queryClient = useQueryClient();
  const profile = useQuery({
    queryKey: ['profile'],
    queryFn: () => api<Profile>('GET', '/v1/me/profile'),
  });
  const [interests, setInterests] = useState<string[]>([]);
  useEffect(() => {
    if (profile.data) setInterests(profile.data.interests);
  }, [profile.data]);

  const save = useMutation({
    mutationFn: () =>
      api<Profile>('PUT', '/v1/me/profile', {
        interests,
        visitedPlaceIds: profile.data?.visitedPlaceIds ?? [],
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['profile'] });
      toast.success('Interests saved');
    },
  });

  const dirty =
    profile.data !== undefined &&
    [...interests].sort().join() !== [...profile.data.interests].sort().join();
  const toggle = (i: string) =>
    setInterests((cur) => (cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i]));

  return (
    <>
      <PageHeader
        title="Profile"
        description="Your interests shape which places the planner suggests for your group."
      />
      <Card className="max-w-3xl">
        <CardHeader
          title="My interests"
          description="Pick as many as you like. You can change them any time."
        />
        <CardContent className="grid gap-4">
          {profile.isPending ? (
            <div className="flex flex-wrap gap-2">
              {Array.from({ length: 12 }, (_, i) => (
                <Skeleton key={i} className="h-9 w-24 rounded-full" />
              ))}
            </div>
          ) : (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Interests">
              {INTERESTS.map((i) => {
                const on = interests.includes(i);
                return (
                  <button
                    key={i}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(i)}
                    className={cn(
                      'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-sm transition-colors',
                      on
                        ? 'border-primary bg-primary-soft font-medium text-primary'
                        : 'border-input bg-card hover:bg-muted',
                    )}
                  >
                    {on && <Check className="size-3.5" aria-hidden />}
                    {humanize(i)}
                  </button>
                );
              })}
            </div>
          )}
          <p className="flex items-start gap-2 text-sm text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
            The planner sees you as &ldquo;member_n&rdquo; with these interests, never your name or
            email.
          </p>
          <ErrorBox error={(profile.error ?? save.error) as ApiError | null} />
        </CardContent>
        <CardFooter className="justify-end">
          {dirty && <span className="text-sm text-muted-foreground">Unsaved changes</span>}
          <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!dirty}>
            Save interests
          </Button>
        </CardFooter>
      </Card>
    </>
  );
}
