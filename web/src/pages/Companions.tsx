// Travel companions (brief section 4, part 10): opt in, see other opted-in
// travellers with an AI match score made from interests only, block, report.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Flag, HeartHandshake, Sparkles, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError, type CompanionMatch } from '../api';
import { Link } from '../components/Link';
import { Alert } from '../components/ui/alert';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader } from '../components/ui/card';
import { Dialog } from '../components/ui/dialog';
import { EmptyState } from '../components/ui/empty-state';
import { Field, Select, Textarea } from '../components/ui/input';
import { PageHeader } from '../components/ui/page-header';
import { PageSkeleton } from '../components/ui/skeleton';
import { cn } from '../lib/cn';
import { toastError } from '../lib/query';
import { ErrorBox, humanize } from './common';

const REASONS = [
  ['spam', 'Spam or ads'],
  ['harassment', 'Harassment'],
  ['fake', 'Fake profile'],
  ['unsafe', 'Feels unsafe'],
  ['other', 'Something else'],
] as const;

function ReportDialog({ match, onClose }: { match: CompanionMatch; onClose: () => void }) {
  const [reason, setReason] = useState<string>('spam');
  const [note, setNote] = useState('');
  const send = useMutation({
    mutationFn: () => api('POST', `/v1/companions/${match.userId}/report`, { reason, note }),
    onSuccess: () => {
      toast.success('Report sent', { description: 'An admin will look at it.' });
      onClose();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Report ${match.name}`}
      description="Reports go to the admin. The person is not told who reported them."
    >
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          send.mutate();
        }}
      >
        <Field label="Reason">
          {(p) => (
            <Select {...p} value={reason} onChange={(e) => setReason(e.target.value)}>
              {REASONS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Details" hint="Optional, up to 500 characters.">
          {(p) => (
            <Textarea
              {...p}
              rows={3}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
        </Field>
        <ErrorBox error={send.error as ApiError | null} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="destructive" loading={send.isPending}>
            Send report
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function ScoreRing({ score }: { score: number }) {
  const tone =
    score >= 70 ? 'text-success' : score >= 40 ? 'text-warning' : 'text-muted-foreground';
  return (
    <div
      className={cn('grid size-14 shrink-0 place-items-center rounded-full border-4', tone)}
      style={{ borderColor: 'currentColor' }}
      aria-label={`Match score ${score} out of 100`}
    >
      <span className="text-lg font-semibold text-foreground tabular-nums">{score}</span>
    </div>
  );
}

export function CompanionsPage() {
  const queryClient = useQueryClient();
  const [reporting, setReporting] = useState<CompanionMatch | null>(null);
  const me = useQuery({
    queryKey: ['companions', 'me'],
    queryFn: () => api<{ optIn: boolean }>('GET', '/v1/companions/me'),
  });
  const matches = useQuery({
    queryKey: ['companions', 'list'],
    queryFn: () => api<{ optIn: boolean; matches: CompanionMatch[] }>('GET', '/v1/companions'),
    enabled: me.data?.optIn === true,
  });
  const blocked = useQuery({
    queryKey: ['companions', 'blocked'],
    queryFn: () =>
      api<{ blocked: { userId: number; name: string }[] }>('GET', '/v1/companions/blocked'),
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['companions'] });
  const optIn = useMutation({
    mutationFn: (on: boolean) => api('PUT', '/v1/companions/me', { optIn: on }),
    onSuccess: refresh,
    onError: (e) => toastError(e),
  });
  const block = useMutation({
    mutationFn: ({ id, on }: { id: number; on: boolean }) =>
      api(on ? 'POST' : 'DELETE', `/v1/companions/${id}/block`),
    onSuccess: (_r, { on }) => {
      refresh();
      toast.success(on ? 'Blocked: you will not see each other' : 'Unblocked');
    },
    onError: (e) => toastError(e),
  });

  if (me.error) return <ErrorBox error={me.error as ApiError} />;
  if (!me.data) return <PageSkeleton />;
  const on = me.data.optIn;

  return (
    <>
      <PageHeader
        title="Travel companions"
        description="Find people with similar tastes to explore the city with."
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="grid content-start gap-4">
          {!on ? (
            <EmptyState
              icon={HeartHandshake}
              title="You are not listed"
              action={
                <Button onClick={() => optIn.mutate(true)} loading={optIn.isPending}>
                  Opt in
                </Button>
              }
            >
              Opt in to see other travellers who opted in, with a match score. They will see your
              name and your interests (set them on your{' '}
              <Link to="/profile" className="text-primary hover:underline">
                profile
              </Link>
              ), never your email.
            </EmptyState>
          ) : matches.error ? (
            <ErrorBox error={matches.error as ApiError} />
          ) : !matches.data ? (
            <div role="status" aria-live="polite" className="grid gap-2">
              <p className="text-sm text-muted-foreground">Scoring matches…</p>
              <PageSkeleton />
            </div>
          ) : matches.data.matches.length === 0 ? (
            <EmptyState icon={HeartHandshake} title="Nobody else has opted in yet">
              Check back later.
            </EmptyState>
          ) : (
            matches.data.matches.map((m) => (
              <Card key={m.userId}>
                <CardContent className="flex gap-4">
                  <ScoreRing score={m.score} />
                  <div className="grid min-w-0 flex-1 gap-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{m.name}</span>
                      {m.source === 'model' ? (
                        <Badge tone="primary">
                          <Sparkles className="size-3" aria-hidden /> AI score
                        </Badge>
                      ) : (
                        <Badge>Overlap score (AI unavailable)</Badge>
                      )}
                    </div>
                    <p className="text-sm text-muted-foreground">{m.reason}</p>
                    <div className="flex flex-wrap gap-1">
                      {m.interests.map((i) => (
                        <Badge key={i}>{humanize(i)}</Badge>
                      ))}
                    </div>
                    <div className="flex gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => block.mutate({ id: m.userId, on: true })}
                      >
                        <Ban className="size-4" aria-hidden /> Block
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setReporting(m)}>
                        <Flag className="size-4" aria-hidden /> Report
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </div>

        <aside className="grid content-start gap-4">
          <Card>
            <CardHeader
              title="Your listing"
              description={on ? 'You are visible to other opted-in travellers.' : 'Hidden.'}
            />
            <CardContent className="grid gap-3">
              <Button
                variant={on ? 'outline' : 'primary'}
                onClick={() => optIn.mutate(!on)}
                loading={optIn.isPending}
              >
                {on ? 'Opt out' : 'Opt in'}
              </Button>
              <Alert tone="info" title="How the score is made">
                Only the two interest lists are sent to the AI model: no names, emails or anything
                you wrote. When the model is unavailable, the share of interests you have in common
                is shown instead, and labelled.
              </Alert>
            </CardContent>
          </Card>
          {blocked.data && blocked.data.blocked.length > 0 && (
            <Card>
              <CardHeader title="Blocked" />
              <CardContent>
                <ul className="grid gap-2">
                  {blocked.data.blocked.map((b) => (
                    <li key={b.userId} className="flex items-center justify-between text-sm">
                      {b.name}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => block.mutate({ id: b.userId, on: false })}
                      >
                        <Undo2 className="size-4" aria-hidden /> Unblock
                      </Button>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </aside>
      </div>
      {reporting && <ReportDialog match={reporting} onClose={() => setReporting(null)} />}
    </>
  );
}
