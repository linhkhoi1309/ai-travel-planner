// Report a problem (brief section 4, part 8): a Report button on each stop of
// a saved plan, and the list of reports, each with the id of the run that made
// the plan. Only the admin and the observer may open /ops, so only they get a link.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Flag, ScrollText } from 'lucide-react';
import { toast } from 'sonner';
import { api, ApiError, type StopReport } from '../api';
import { Link } from '../components/Link';
import { Badge, type BadgeTone } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Dialog } from '../components/ui/dialog';
import { EmptyState } from '../components/ui/empty-state';
import { Field, Select, Textarea } from '../components/ui/input';
import { PageHeader } from '../components/ui/page-header';
import { PageSkeleton } from '../components/ui/skeleton';
import { useMe } from '../lib/me';
import { Table, Td, Th } from '../components/ui/table';
import { ErrorBox } from './common';

export const REPORT_KINDS: Record<StopReport['kind'], { label: string; tone: BadgeTone }> = {
  closed: { label: 'Closed', tone: 'destructive' },
  wrong_price: { label: 'Wrong price', tone: 'warning' },
  too_far: { label: 'Too far', tone: 'neutral' },
  bad_fit: { label: 'Bad fit', tone: 'neutral' },
};

export function ReportStopButton({
  planId,
  stopIndex,
  placeName,
}: {
  planId: number;
  stopIndex: number;
  placeName: string;
}) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<StopReport['kind']>('closed');
  const [note, setNote] = useState('');
  const send = useMutation({
    mutationFn: () => api('POST', `/v1/plans/${planId}/reports`, { stopIndex, kind, note }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
      toast.success('Problem reported', {
        description: 'It is in the report list and in the log of the run that made this plan.',
      });
      setOpen(false);
      setNote('');
    },
  });
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="h-6 px-1.5 text-xs text-muted-foreground"
        onClick={() => setOpen(true)}
        aria-label={`Report a problem with stop ${stopIndex + 1}, ${placeName}`}
      >
        <Flag className="size-3" aria-hidden /> Report
      </Button>
      {open && (
        <Dialog
          open
          onOpenChange={setOpen}
          title={`Report stop ${stopIndex + 1}`}
          description={placeName}
        >
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              send.mutate();
            }}
          >
            <Field label="What is wrong?">
              {(p) => (
                <Select
                  {...p}
                  value={kind}
                  onChange={(e) => setKind(e.target.value as StopReport['kind'])}
                >
                  <option value="closed">It was closed</option>
                  <option value="wrong_price">A price is wrong</option>
                  <option value="too_far">Too far from the other stops</option>
                  <option value="bad_fit">Not a good fit for us</option>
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
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={send.isPending}>
                Send report
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}

export function ReportsPage() {
  const role = useMe()?.role;
  const canOpenRuns = role === 'admin' || role === 'observer';
  const q = useQuery({
    queryKey: ['reports'],
    queryFn: () => api<{ reports: StopReport[] }>('GET', '/v1/reports'),
  });
  if (q.error) return <ErrorBox error={q.error as ApiError} />;
  if (!q.data) return <PageSkeleton />;
  return (
    <>
      <PageHeader
        title="Reported problems"
        description={
          canOpenRuns
            ? 'Stops reported on saved plans. Each links to the log of the run that made the plan.'
            : "Stops reported on your groups' saved plans, with the id of the run that made the plan."
        }
      />
      {q.data.reports.length === 0 ? (
        <EmptyState icon={Flag} title="No reports">
          Press Report on a stop of a saved plan when a place was closed or a price was wrong.
        </EmptyState>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>When</Th>
              <Th>Problem</Th>
              <Th>Stop</Th>
              <Th>Plan</Th>
              <Th>Run log</Th>
            </tr>
          </thead>
          <tbody>
            {q.data.reports.map((r) => (
              <tr key={r.id}>
                <Td className="whitespace-nowrap text-muted-foreground">
                  {new Date(r.createdAt).toLocaleString('en-GB', {
                    timeZone: 'Asia/Ho_Chi_Minh',
                  })}
                </Td>
                <Td>
                  <Badge tone={REPORT_KINDS[r.kind].tone}>{REPORT_KINDS[r.kind].label}</Badge>
                  {r.note && <p className="mt-1 text-sm">{r.note}</p>}
                  <p className="text-xs text-muted-foreground">by {r.reporter}</p>
                </Td>
                <Td>
                  {r.stopIndex + 1}.{' '}
                  <Link
                    to={`/places/${encodeURIComponent(r.placeId)}`}
                    className="hover:text-primary"
                  >
                    {r.placeName}
                  </Link>
                </Td>
                <Td>
                  <Link to={`/groups/${r.groupId}`} className="hover:text-primary">
                    #{r.planId} · {r.groupName}
                  </Link>
                </Td>
                <Td>
                  {r.runId && !canOpenRuns ? (
                    <span className="font-mono text-xs text-muted-foreground">{r.runId}</span>
                  ) : r.runId ? (
                    <Link
                      to={`/ops/runs/${encodeURIComponent(r.runId)}`}
                      className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline"
                    >
                      <ScrollText className="size-3.5" aria-hidden />
                      {r.runId}
                    </Link>
                  ) : (
                    <span className="text-xs text-muted-foreground">no run</span>
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </>
  );
}
