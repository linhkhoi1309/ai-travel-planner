// A saved plan, edited together (brief section 4, part 7). Every member sees
// it; the page asks for it again every 5 seconds, so changes by others show up.
// An edit is sent with the version it started from (If-Match). If someone
// saved in between, the server answers 409 with their version: the page shows
// theirs next to yours, what differs, and lets you keep theirs or re-apply
// yours (which the validator checks again, like every edit).
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  GitCompare,
  Pencil,
  RefreshCw,
  Save,
  Trash2,
  Undo2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  api,
  ApiError,
  vnd,
  type MenuItem,
  type Place,
  type SavedPlan,
  type Stop,
  type Violation,
} from '../api';
import { Link } from '../components/Link';
import { Alert } from '../components/ui/alert';
import { Badge } from '../components/ui/badge';
import { Button, buttonClass } from '../components/ui/button';
import { Card, CardContent, CardHeader } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { PageSkeleton } from '../components/ui/skeleton';
import { Table, Td, Th } from '../components/ui/table';
import { cn } from '../lib/cn';
import { ErrorBox, Violations } from './common';
import { ReportStopButton } from './Reports';
import { AddStop, ScheduleTable, toHhmm, toMin } from './Draft';

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

type Places = Record<string, Place | null>;

/** What differs between their schedule and mine, stop by stop, in words. */
function differences(theirs: Stop[], mine: Stop[], places: Places): string[] {
  const name = (id: string) => places[id]?.name ?? id;
  const out: string[] = [];
  for (let i = 0; i < Math.max(theirs.length, mine.length); i++) {
    const t = theirs[i];
    const m = mine[i];
    if (!t && m) out.push(`Stop ${i + 1}: you add ${name(m.place_id)}`);
    else if (t && !m) out.push(`Stop ${i + 1}: they have ${name(t.place_id)}, you do not`);
    else if (t && m) {
      if (t.place_id !== m.place_id)
        out.push(`Stop ${i + 1}: they have ${name(t.place_id)}, you have ${name(m.place_id)}`);
      else if (t.start !== m.start || t.end !== m.end || t.date !== m.date)
        out.push(
          `Stop ${i + 1} (${name(t.place_id)}): they say ${t.start}–${t.end}, you say ${m.start}–${m.end}`,
        );
      else if ([...t.item_ids].sort().join() !== [...m.item_ids].sort().join())
        out.push(`Stop ${i + 1} (${name(t.place_id)}): different items`);
    }
  }
  return out;
}

export function PlanPage({ id }: { id: number }) {
  const queryClient = useQueryClient();
  const q = useQuery({
    queryKey: ['plan', id],
    queryFn: () => api<SavedPlan>('GET', `/v1/plans/${id}`),
    refetchInterval: 5_000,
  });
  const plan = q.data;

  /** The version my edit started from; null when not editing. */
  const [base, setBase] = useState<SavedPlan | null>(null);
  const [stops, setStops] = useState<Stop[]>([]);
  const [extra, setExtra] = useState<Places>({});
  const [conflict, setConflict] = useState<SavedPlan | null>(null);
  const [violations, setViolations] = useState<Violation[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  // Someone else saved while I only watch: say so once per new version.
  const seen = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!plan?.version) return;
    if (seen.current !== undefined && plan.version > seen.current && !base && plan.updatedBy) {
      toast.info(`${plan.updatedBy.name} changed this plan`, {
        description: `Now version ${plan.version}.`,
      });
    }
    seen.current = Math.max(seen.current ?? 0, plan.version);
  }, [plan, base]);

  // Only a first load that failed hides the page; a failed refresh during an
  // edit shows a notice and keeps the editor.
  if (!plan) return q.error ? <ErrorBox error={q.error as ApiError} /> : <PageSkeleton />;

  // The version I started from keeps the places someone else has removed since.
  const places: Places = {
    ...(base?.places ?? {}),
    ...plan.places,
    ...(conflict?.places ?? {}),
    ...extra,
  };
  const editing = base !== null;
  const changedUnderMe = editing && plan.version! > base.version! && !conflict;

  const startEdit = (from: SavedPlan) => {
    setBase(from);
    setStops(from.schedule.stops.map((s) => ({ ...s, item_ids: [...s.item_ids] })));
    setConflict(null);
    setViolations(null);
    setError(null);
  };
  const stopEdit = () => {
    setBase(null);
    setConflict(null);
    setViolations(null);
    setError(null);
  };

  /** Sends my schedule as an edit of `version`. */
  const send = async (version: number) => {
    setBusy(true);
    setError(null);
    setViolations(null);
    try {
      const saved = await api<SavedPlan>(
        'PATCH',
        `/v1/plans/${id}`,
        { schedule: { stops } },
        { 'If-Match': `"${version}"` },
      );
      queryClient.setQueryData(['plan', id], saved);
      void queryClient.invalidateQueries({ queryKey: ['group', saved.groupId] });
      seen.current = saved.version;
      toast.success(`Saved as version ${saved.version}`);
      stopEdit();
    } catch (e) {
      const err = e as ApiError;
      if (err.slug === 'plan-conflict' && err.problem.current) {
        setConflict(err.problem.current);
        queryClient.setQueryData(['plan', id], err.problem.current);
      } else if (err.problem?.violations) setViolations(err.problem.violations);
      else setError(err);
    } finally {
      setBusy(false);
    }
  };

  const setStop = (i: number, patch: Partial<Stop>) =>
    setStops((cur) => cur.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const move = (from: number, to: number) => {
    if (to < 0 || to >= stops.length) return;
    const content = stops.map((x) => ({ place_id: x.place_id, item_ids: x.item_ids }));
    const [moved] = content.splice(from, 1);
    content.splice(to, 0, moved!);
    setStops(stops.map((slot, i) => ({ ...slot, ...content[i]! })));
  };
  const addStop = (place: Place, menu: MenuItem[]) => {
    const last = stops[stops.length - 1];
    const start = last ? toMin(last.end) + 15 : 9 * 60;
    const cheapest = [...menu].sort((a, b) => a.price_vnd - b.price_vnd)[0];
    setExtra((cur) => ({ ...cur, [place.id]: { ...place, menu } }));
    setStops([
      ...stops,
      {
        date: last?.date ?? plan.schedule.stops[0]?.date ?? '',
        place_id: place.id,
        start: toHhmm(start),
        end: toHhmm(start + place.typical_duration_min),
        item_ids: cheapest ? [cheapest.item_id] : [],
      },
    ]);
  };

  return (
    <div className="grid gap-6">
      <Link
        to={`/groups/${plan.groupId}`}
        className={buttonClass('link', 'sm', 'w-fit text-muted-foreground')}
      >
        <ArrowLeft className="size-4" aria-hidden /> Back to the group
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="grid gap-1.5">
          <h1 className="text-2xl font-semibold sm:text-3xl">Plan #{plan.planId}</h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <Badge>version {plan.version}</Badge>
            {plan.mode === 'manual' && <Badge tone="accent">Built by hand</Badge>}
            {plan.updatedBy && plan.updatedAt
              ? `Last changed by ${plan.updatedBy.name}, ${when(plan.updatedAt)}`
              : `Saved by ${plan.savedBy.name}, ${when(plan.savedAt)}`}
            <span className="flex items-center gap-1">
              <RefreshCw className={cn('size-3', q.isFetching && 'animate-spin')} aria-hidden />
              live
            </span>
          </p>
        </div>
        {!editing && (
          <Button onClick={() => startEdit(plan)}>
            <Pencil className="size-4" aria-hidden /> Edit together
          </Button>
        )}
      </div>

      {plan.status !== 'saved' && (
        <Alert tone="warning" title="This plan needs checking again">
          A spending cap changed after it was saved. Edit it; the checks run again when you save.
        </Alert>
      )}

      {changedUnderMe && (
        <Alert tone="warning" title="Someone else changed this plan while you edit" live>
          {plan.updatedBy?.name ?? 'A member'} saved version {plan.version}. You can keep going:
          when you save, you will see both versions and choose.
        </Alert>
      )}

      {conflict && (
        <Card className="border-warning">
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <GitCompare className="size-5 text-warning" aria-hidden />
                Someone else changed this
              </span>
            }
            description={`${conflict.updatedBy?.name ?? 'A member'} saved version ${conflict.version}${conflict.updatedAt ? ` at ${when(conflict.updatedAt)}` : ''} after you started. Nothing of yours was saved yet.`}
          />
          <CardContent className="grid gap-5">
            {(() => {
              const diff = differences(conflict.schedule.stops, stops, places);
              return diff.length === 0 ? (
                <p className="text-sm">Your changes are the same as theirs.</p>
              ) : (
                <ul className="grid gap-1 text-sm">
                  {diff.map((d) => (
                    <li key={d} className="rounded-md bg-warning-soft px-3 py-1.5">
                      {d}
                    </li>
                  ))}
                </ul>
              );
            })()}
            <div className="grid gap-4 md:grid-cols-2">
              <div className="grid content-start gap-2">
                <h3 className="text-sm font-semibold">Theirs (version {conflict.version})</h3>
                <ScheduleTable stops={conflict.schedule.stops} places={places} />
              </div>
              <div className="grid content-start gap-2">
                <h3 className="text-sm font-semibold">Yours</h3>
                <ScheduleTable stops={stops} places={places} />
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={() => stopEdit()} disabled={busy}>
                <Undo2 className="size-4" aria-hidden /> Keep theirs
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  // Back to my edit, now on their version: the next save uses it.
                  // Keep the places of the version I started from, for stops
                  // they removed that I still have.
                  setBase({ ...conflict, places: { ...base?.places, ...conflict.places } });
                  setConflict(null);
                }}
                disabled={busy}
              >
                <Pencil className="size-4" aria-hidden /> Keep editing mine
              </Button>
              <Button onClick={() => void send(conflict.version!)} loading={busy}>
                <RefreshCw className="size-4" aria-hidden /> Re-apply mine
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {violations && (
        <Alert tone="destructive" title="Not saved: the edit breaks the rules" live>
          <Violations items={violations} />
        </Alert>
      )}
      <ErrorBox error={error} />
      {q.error && (
        <Alert tone="warning" title="Could not refresh the plan" live>
          Showing the last version we got; trying again every 5 seconds. Your edit is kept.
        </Alert>
      )}

      {!editing ? (
        <Card>
          <CardContent className="grid gap-4">
            <ScheduleTable
              stops={plan.schedule.stops}
              places={plan.places}
              stopAction={(i) => (
                <ReportStopButton
                  planId={plan.planId}
                  stopIndex={i}
                  placeName={plan.places[plan.schedule.stops[i]!.place_id]?.name ?? ''}
                />
              )}
            />
            <p className="text-sm text-muted-foreground">
              {vnd(plan.perPersonVnd)} per person · {vnd(plan.groupVnd)} for the group
            </p>
          </CardContent>
        </Card>
      ) : (
        !conflict && (
          <Card>
            <CardHeader
              title={`Editing version ${base.version}`}
              description="Change times, items or the order, add or remove a stop, then save. The five checks run again on save."
            />
            <CardContent className="grid gap-4">
              <AddStop onAdd={addStop} busy={busy} />
              <Table>
                <thead>
                  <tr>
                    <Th>When</Th>
                    <Th>Place</Th>
                    <Th>Items (per member)</Th>
                    <Th>
                      <span className="sr-only">Actions</span>
                    </Th>
                  </tr>
                </thead>
                <tbody>
                  {stops.map((s, i) => {
                    const p = places[s.place_id];
                    return (
                      <tr key={i}>
                        <Td className="min-w-40">
                          <div className="flex items-center gap-1">
                            <Input
                              type="time"
                              value={s.start}
                              onChange={(e) => setStop(i, { start: e.target.value })}
                              aria-label={`Stop ${i + 1} start`}
                              className="h-8 px-2"
                            />
                            <span className="text-muted-foreground">–</span>
                            <Input
                              type="time"
                              value={s.end}
                              onChange={(e) => setStop(i, { end: e.target.value })}
                              aria-label={`Stop ${i + 1} end`}
                              className="h-8 px-2"
                            />
                          </div>
                        </Td>
                        <Td className="min-w-40 font-medium">{p?.name ?? s.place_id}</Td>
                        <Td className="min-w-48">
                          <div className="grid gap-1">
                            {(p?.menu ?? []).map((m) => (
                              <label
                                key={m.item_id}
                                className="flex cursor-pointer items-center gap-2 text-sm"
                              >
                                <input
                                  type="checkbox"
                                  className="size-4 accent-[var(--primary)]"
                                  checked={s.item_ids.includes(m.item_id)}
                                  onChange={() =>
                                    setStop(i, {
                                      item_ids: s.item_ids.includes(m.item_id)
                                        ? s.item_ids.filter((x) => x !== m.item_id)
                                        : [...s.item_ids, m.item_id],
                                    })
                                  }
                                />
                                <span className="flex-1">{m.name}</span>
                                <span className="text-xs text-muted-foreground tabular-nums">
                                  {vnd(m.price_vnd)}
                                </span>
                              </label>
                            ))}
                          </div>
                        </Td>
                        <Td className="whitespace-nowrap">
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Move stop ${i + 1} up`}
                            disabled={i === 0}
                            onClick={() => move(i, i - 1)}
                          >
                            <ArrowUp className="size-4 text-muted-foreground" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Move stop ${i + 1} down`}
                            disabled={i === stops.length - 1}
                            onClick={() => move(i, i + 1)}
                          >
                            <ArrowDown className="size-4 text-muted-foreground" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Remove stop ${i + 1}`}
                            onClick={() => setStops(stops.filter((_, j) => j !== i))}
                          >
                            <Trash2 className="size-4 text-muted-foreground" />
                          </Button>
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="outline" onClick={() => stopEdit()} disabled={busy}>
                  Cancel
                </Button>
                <Button
                  onClick={() => void send(base.version!)}
                  loading={busy}
                  disabled={stops.length === 0}
                >
                  <Save className="size-4" aria-hidden /> Save for the group
                </Button>
              </div>
            </CardContent>
          </Card>
        )
      )}
    </div>
  );
}
