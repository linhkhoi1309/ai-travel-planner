// The plan wizard: candidates → pin / remove / confirm (confirmation 1) →
// schedule with spending per person, hand edits → Save (confirmation 2).
// A manual draft (brief part 6) skips the candidates: the person adds places,
// orders them (drag, or the arrow buttons), sets times and items, and saves
// through the same validator. Everything is the owner's private draft until Save.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  CheckCircle2,
  Clock,
  GripVertical,
  Lock,
  Pin,
  Plus,
  Search,
  Share2,
  Sun,
  Trash2,
  Umbrella,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  api,
  ApiError,
  vnd,
  type Draft,
  type MenuItem,
  type Place,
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
import { categoryLook } from '../lib/places';
import { navigate } from '../router';
import { ErrorBox, Violations } from './common';

const LIMIT_TEXT: Record<string, string> = {
  tool_calls: 'the agent used its 12 tool calls',
  time: 'the agent used its 90 seconds',
  repairs: 'the agent used its 2 repair rounds',
};

export function ScheduleTable({
  stops,
  places,
  stopAction,
  notices,
}: {
  stops: Stop[];
  places: Record<string, Place | null>;
  /** Something to show at the end of a stop's line (Report on a saved plan). */
  stopAction?: (index: number) => ReactNode;
  /** Holiday notes by stop index (part 5). */
  notices?: Map<number, string>;
}) {
  return (
    <ol className="relative grid gap-3 border-l-2 border-primary/20 pl-5">
      {stops.map((s, i) => {
        const p = places[s.place_id];
        const items = s.item_ids
          .map((id) => p?.menu?.find((m) => m.item_id === id))
          .filter((m) => m !== undefined);
        return (
          <li key={i} className="relative">
            <span
              className="absolute top-1 -left-[27px] grid size-4 place-items-center rounded-full border-2 border-primary bg-card"
              aria-hidden
            />
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span className="font-mono text-sm tabular-nums text-muted-foreground">
                {s.start}–{s.end}
              </span>
              {p ? (
                <Link to={`/places/${p.id}`} className="font-medium hover:text-primary">
                  {p.name}
                </Link>
              ) : (
                <span className="font-medium">{s.place_id}</span>
              )}
              {p?.indoor_outdoor === 'outdoor' && (
                <Badge tone="warning">
                  <Sun className="size-3" aria-hidden /> Outdoor
                </Badge>
              )}
              {stopAction?.(i)}
            </div>
            {notices?.has(i) && (
              <p className="mt-1 text-xs text-warning">Public holiday: “{notices.get(i)}”</p>
            )}
            {items.length > 0 && (
              <p className="mt-0.5 text-sm text-muted-foreground">
                {items.map((m) => `${m.name} (${vnd(m.price_vnd)})`).join(' · ')}
              </p>
            )}
            {stops[i + 1] && stops[i + 1]!.date !== s.date && (
              <p className="mt-2 text-xs font-medium text-muted-foreground">
                Next day · {stops[i + 1]!.date}
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}

const AGENT_STEPS = ['Confirm places', 'Review schedule', 'Save for the group'];
const MANUAL_STEPS = ['Add places', 'Order and check', 'Save for the group'];

export const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const toHhmm = (min: number) => {
  const m = Math.max(0, Math.min(23 * 60 + 59, min));
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** Search the checked places and add one as the next stop (manual mode, and edits in either mode). */
export function AddStop({
  onAdd,
  busy,
}: {
  onAdd: (place: Place, menu: MenuItem[]) => void;
  busy: boolean;
}) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Place[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const search = async () => {
    setError(null);
    try {
      const r = await api<{ places: Place[] }>(
        'GET',
        `/v1/places?q=${encodeURIComponent(q.trim())}`,
      );
      setResults(r.places.slice(0, 8));
    } catch (e) {
      setError(e as ApiError);
    }
  };
  const pick = async (placeId: string) => {
    try {
      const r = await api<{ place: Place; menu: MenuItem[] }>(
        'GET',
        `/v1/places/${encodeURIComponent(placeId)}`,
      );
      onAdd(r.place, r.menu);
      setResults(null);
      setQ('');
    } catch (e) {
      setError(e as ApiError);
    }
  };
  return (
    <div className="grid gap-2 rounded-lg border border-dashed p-3">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Find a place: name, dish, district…"
          aria-label="Find a place to add"
          className="h-9"
        />
        <Button type="submit" variant="secondary" size="sm" disabled={busy}>
          <Search className="size-4" aria-hidden /> Find
        </Button>
      </form>
      <ErrorBox error={error} />
      {results && results.length === 0 && (
        <p className="text-sm text-muted-foreground">No place matches.</p>
      )}
      {results && results.length > 0 && (
        <ul className="grid gap-1">
          {results.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                disabled={busy}
                onClick={() => void pick(p.id)}
                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted disabled:opacity-50"
              >
                <Plus className="size-4 shrink-0 text-primary" aria-hidden />
                <span className="flex-1 truncate font-medium">{p.name}</span>
                <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">
                  {p.category_vi ?? p.category} · {p.district} · ~{p.typical_duration_min} min
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Stepper({ step, steps }: { step: 1 | 2 | 3; steps: string[] }) {
  return (
    <ol className="flex flex-wrap items-center gap-2 text-sm" aria-label="Progress">
      {steps.map((label, i) => {
        const n = (i + 1) as 1 | 2 | 3;
        const done = n < step;
        const current = n === step;
        return (
          <li key={label} className="flex items-center gap-2">
            <span
              aria-current={current ? 'step' : undefined}
              className={cn(
                'grid size-7 place-items-center rounded-full border text-xs font-semibold',
                done && 'border-primary bg-primary text-primary-foreground',
                current && 'border-primary text-primary',
                !done && !current && 'text-muted-foreground',
              )}
            >
              {done ? <Check className="size-3.5" aria-hidden /> : n}
            </span>
            <span className={cn(current ? 'font-medium' : 'text-muted-foreground')}>{label}</span>
            {n < 3 && <span className="mx-1 hidden h-px w-8 bg-border sm:block" aria-hidden />}
          </li>
        );
      })}
    </ol>
  );
}

type Mark = 'pin' | 'remove' | undefined;

export function DraftPage({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [stops, setStops] = useState<Stop[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [saveViolations, setSaveViolations] = useState<Violation[] | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);

  const show = useCallback((d: Draft) => {
    setDraft(d);
    setStops(d.schedule?.stops ?? []);
    setDirty(false);
    const m: Record<string, Mark> = {};
    d.pinned.forEach((p) => (m[p] = 'pin'));
    d.removed.forEach((p) => (m[p] = 'remove'));
    setMarks(m);
  }, []);

  useEffect(() => {
    api<Draft>('GET', `/v1/drafts/${id}`)
      .then(show)
      .catch((e: ApiError) => setError(e));
  }, [id, show]);

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    setSaveViolations(null);
    try {
      await fn();
    } catch (e) {
      const err = e as ApiError;
      if (err.problem?.violations) setSaveViolations(err.problem.violations);
      setError(err);
    } finally {
      setBusy(null);
    }
  };

  if (!draft) return error ? <ErrorBox error={error} /> : <PageSkeleton />;

  const pinned = Object.keys(marks).filter((k) => marks[k] === 'pin');
  const removed = Object.keys(marks).filter((k) => marks[k] === 'remove');

  const confirmAndBuild = () =>
    run('The agent is building the schedule…', async () => {
      await api<Draft>('POST', `/v1/drafts/${id}/confirm-places`, { pinned, removed });
      show(await api<Draft>('POST', `/v1/drafts/${id}/build`));
    });
  const rebuild = () =>
    run('The agent is building the schedule…', async () =>
      show(await api<Draft>('POST', `/v1/drafts/${id}/build`)),
    );
  const saveEdits = () =>
    run('Checking your changes…', async () =>
      show(await api<Draft>('PATCH', `/v1/drafts/${id}`, { schedule: { stops } })),
    );
  const save = () =>
    run('Saving…', async () => {
      if (dirty) await api<Draft>('PATCH', `/v1/drafts/${id}`, { schedule: { stops } });
      await api<{ planId: number }>('POST', `/v1/drafts/${id}/save`);
      void queryClient.invalidateQueries({ queryKey: ['group', draft.groupId] });
      toast.success('Saved and shared with the group');
      navigate(`/groups/${draft.groupId}`);
    });

  const setStop = (i: number, patch: Partial<Stop>) => {
    setStops((cur) => cur.map((s, j) => (j === i ? { ...s, ...patch } : s)));
    setDirty(true);
  };
  const toggleItem = (i: number, itemId: string) => {
    const s = stops[i]!;
    setStop(i, {
      item_ids: s.item_ids.includes(itemId)
        ? s.item_ids.filter((x) => x !== itemId)
        : [...s.item_ids, itemId],
    });
  };
  /** Moves a place (with its items) to another position; the time slots stay where they are. */
  const move = (from: number, to: number) => {
    if (to < 0 || to >= stops.length || from === to) return;
    const content = stops.map((x) => ({ place_id: x.place_id, item_ids: x.item_ids }));
    const [moved] = content.splice(from, 1);
    content.splice(to, 0, moved!);
    setStops(stops.map((slot, i) => ({ ...slot, ...content[i]! })));
    setDirty(true);
  };
  /** A new last stop: 15 minutes after the previous one, for the place's usual time, its cheapest item. */
  const addStop = (place: Place, menu: MenuItem[]) => {
    const last = stops[stops.length - 1];
    const start = last ? toMin(last.end) + 15 : toMin(draft.request.start);
    const cheapest = [...menu].sort((a, b) => a.price_vnd - b.price_vnd)[0];
    const next: Stop[] = [
      ...stops,
      {
        date: last?.date ?? draft.request.date,
        place_id: place.id,
        start: toHhmm(start),
        end: toHhmm(start + place.typical_duration_min),
        item_ids: cheapest ? [cheapest.item_id] : [],
      },
    ];
    setStops(next);
    // Unsaved until the check accepts it: if the PATCH is refused, Save sends
    // it again (and is refused too) instead of saving without the new stop.
    setDirty(true);
    // Checked at once, so the new place's menu and the rules show.
    void run('Checking your changes…', async () =>
      show(await api<Draft>('PATCH', `/v1/drafts/${id}`, { schedule: { stops: next } })),
    );
  };

  const manual = draft.mode === 'manual';
  const step: 1 | 2 | 3 = draft.status !== 'built' ? 1 : dirty || !draft.validation?.ok ? 2 : 3;

  return (
    <div className="grid gap-6">
      <Link
        to={`/groups/${draft.groupId}`}
        className={buttonClass('link', 'sm', 'w-fit text-muted-foreground')}
      >
        <ArrowLeft className="size-4" aria-hidden /> Back to the group
      </Link>
      <div className="grid gap-3">
        <h1 className="text-2xl font-semibold sm:text-3xl">
          {manual ? 'Plan by hand' : 'Plan'} for {draft.request.date}
          <span className="ml-2 text-lg font-normal text-muted-foreground">
            {draft.request.start}–{draft.request.end}
          </span>
        </h1>
        <Stepper step={step} steps={manual ? MANUAL_STEPS : AGENT_STEPS} />
        <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Lock className="size-3.5" aria-hidden />
          Private draft: the other members see nothing until you press Save.
        </p>
      </div>

      {draft.holidays && draft.holidays.length > 0 && (
        <Alert tone="info" title={`Public holiday: ${draft.holidays.join(', ')}`}>
          {manual
            ? 'Expect crowds and changed hours.'
            : 'The agent was told the day is a holiday: expect crowds and changed hours.'}
          {draft.holidayNotices && draft.holidayNotices.length > 0 ? (
            <ul className="mt-1 list-disc pl-5">
              {draft.holidayNotices.map((n) => (
                <li key={n.stopIndex}>
                  Stop {n.stopIndex + 1}, {draft.places[n.placeId]?.name ?? n.placeId}: “{n.note}”
                </li>
              ))}
            </ul>
          ) : (
            ' No stop in this schedule has a holiday note.'
          )}
        </Alert>
      )}
      {draft.limitReached && (
        <Alert tone="critical" title="Limit reached" live>
          {LIMIT_TEXT[draft.limitReached]}. This is the best draft so far
          {draft.problems.length > 0 && ', and it still has problems'}. Check it, fix it by hand,
          and Save only if the checks pass.
          {draft.problems.length > 0 && (
            <ul className="mt-1">
              {draft.problems.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          )}
        </Alert>
      )}
      <div aria-live="polite">
        {busy && (
          <Alert tone="info" title={busy}>
            This can take up to 90 seconds.
          </Alert>
        )}
      </div>
      <ErrorBox error={saveViolations ? null : error} />

      {draft.proposal ? (
        <Card>
          <CardHeader
            title="1 · Candidates"
            description={
              draft.status === 'built'
                ? `Confirmed: ${draft.pinned.length} pinned, ${draft.removed.length} removed.`
                : 'Pin the places you want, remove the ones you do not, then confirm.'
            }
          />
          <CardContent className="grid gap-4">
            <ul className="grid gap-3 md:grid-cols-2">
              {draft.proposal.candidates.map((c) => {
                const mark = marks[c.place_id];
                const locked = draft.status === 'built';
                const look = categoryLook(c.place?.category ?? '');
                return (
                  <li
                    key={c.place_id}
                    className={cn(
                      'grid gap-2 rounded-lg border p-4 transition-colors',
                      mark === 'pin' && 'border-primary bg-primary-soft/60',
                      mark === 'remove' && 'opacity-50',
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <span className="grid size-9 shrink-0 place-items-center rounded-md bg-muted">
                        <look.icon className="size-4 text-muted-foreground" aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className={cn('font-medium', mark === 'remove' && 'line-through')}>
                          {c.place ? (
                            <Link to={`/places/${c.place_id}`} className="hover:text-primary">
                              {c.place.name}
                            </Link>
                          ) : (
                            c.place_id
                          )}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {c.place?.category_vi ?? c.place?.category} · {c.place?.district}
                        </p>
                      </div>
                    </div>
                    <p className="text-sm">{c.reason}</p>
                    <div className="flex flex-wrap gap-1">
                      {c.scores.map((s) => (
                        <Badge key={s.member} tone={s.score >= 7 ? 'success' : 'neutral'}>
                          {s.member} {s.score}/10
                        </Badge>
                      ))}
                    </div>
                    {!locked && (
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant={mark === 'pin' ? 'primary' : 'outline'}
                          aria-pressed={mark === 'pin'}
                          onClick={() =>
                            setMarks({ ...marks, [c.place_id]: mark === 'pin' ? undefined : 'pin' })
                          }
                        >
                          <Pin className="size-3.5" aria-hidden /> Pin
                        </Button>
                        <Button
                          size="sm"
                          variant={mark === 'remove' ? 'destructive' : 'outline'}
                          aria-pressed={mark === 'remove'}
                          onClick={() =>
                            setMarks({
                              ...marks,
                              [c.place_id]: mark === 'remove' ? undefined : 'remove',
                            })
                          }
                        >
                          <X className="size-3.5" aria-hidden /> Remove
                        </Button>
                      </div>
                    )}
                    {locked && mark && (
                      <Badge tone={mark === 'pin' ? 'primary' : 'destructive'} className="w-fit">
                        {mark === 'pin' ? 'Pinned' : 'Removed'}
                      </Badge>
                    )}
                  </li>
                );
              })}
            </ul>
            {draft.status !== 'built' && (
              <div className="flex flex-wrap items-center justify-end gap-3">
                <span className="text-sm text-muted-foreground">
                  {pinned.length} pinned · {removed.length} removed
                </span>
                <Button onClick={() => void confirmAndBuild()} loading={!!busy}>
                  Confirm and build the schedule
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      ) : manual ? null : (
        <Alert tone="warning" title="No places proposed">
          The agent stopped before it could propose places. Start a new plan from the group page.
        </Alert>
      )}

      {!manual && draft.status === 'confirmed' && !draft.schedule && (
        <Button className="w-fit" onClick={() => void rebuild()} loading={!!busy}>
          Try building the schedule again
        </Button>
      )}

      {(draft.status === 'built' || manual) && (
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <Card className="min-w-0">
            <CardHeader
              title={manual ? 'Your schedule' : '2 · Review the schedule'}
              description={
                manual
                  ? 'Add places, drag them (or use the arrows) into order, set the times and what each member buys, then check.'
                  : 'Change times, items, the order, or add and remove a stop; then check your changes.'
              }
            />
            <CardContent className="grid gap-4">
              <AddStop onAdd={addStop} busy={!!busy} />
              {stops.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No stop yet. Find a place above to add the first one.
                </p>
              ) : (
                <Table>
                  <thead>
                    <tr>
                      <Th>
                        <span className="sr-only">Drag</span>
                      </Th>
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
                      const p = draft.places[s.place_id];
                      return (
                        <tr
                          key={i}
                          draggable
                          onDragStart={() => setDragFrom(i)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (dragFrom !== null) move(dragFrom, i);
                            setDragFrom(null);
                          }}
                          onDragEnd={() => setDragFrom(null)}
                          className={cn(dragFrom === i && 'opacity-50')}
                        >
                          <Td className="w-8 cursor-grab text-muted-foreground">
                            <GripVertical className="size-4" aria-hidden />
                          </Td>
                          <Td className="min-w-40">
                            <div className="grid gap-1.5">
                              <Input
                                type="date"
                                value={s.date}
                                onChange={(e) => setStop(i, { date: e.target.value })}
                                aria-label={`Stop ${i + 1} date`}
                                className="h-8"
                              />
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
                            </div>
                          </Td>
                          <Td className="min-w-40">
                            <p className="font-medium">{p?.name ?? s.place_id}</p>
                            <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                              {p?.indoor_outdoor === 'outdoor' ? (
                                <Sun className="size-3" aria-hidden />
                              ) : (
                                <Umbrella className="size-3" aria-hidden />
                              )}
                              {p?.indoor_outdoor}
                              {p && (
                                <>
                                  <Clock className="ml-1 size-3" aria-hidden />~
                                  {p.typical_duration_min} min
                                </>
                              )}
                            </p>
                          </Td>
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
                                    onChange={() => toggleItem(i, m.item_id)}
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
                              onClick={() => {
                                setStops(stops.filter((_, j) => j !== i));
                                setDirty(true);
                              }}
                            >
                              <Trash2 className="size-4 text-muted-foreground" />
                            </Button>
                          </Td>
                        </tr>
                      );
                    })}
                  </tbody>
                </Table>
              )}
              {dirty && stops.length > 0 && (
                <div className="flex flex-wrap items-center justify-end gap-3">
                  <span className="text-sm text-warning">You have unchecked changes.</span>
                  <Button variant="outline" onClick={() => void saveEdits()} loading={!!busy}>
                    Check my changes
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          <aside className="grid content-start gap-4">
            {draft.validation &&
              !dirty &&
              (draft.validation.ok ? (
                <Alert tone="success" title="All five checks pass">
                  Places and items exist, opening hours, travel time, spending and rain.
                </Alert>
              ) : (
                <Alert tone="destructive" title="This schedule breaks the rules">
                  <Violations items={draft.validation.violations} />
                </Alert>
              ))}

            {draft.cost && !dirty && (
              <Card>
                <CardHeader
                  title="Spending per person"
                  description="Calculated by code (compute_cost), never by the model."
                />
                <CardContent className="grid gap-4">
                  {draft.cost.members.map((m) => {
                    const over = m.limitVnd !== null && m.spentVnd > m.limitVnd;
                    const pct =
                      m.limitVnd && m.limitVnd > 0
                        ? Math.min(100, Math.round((m.spentVnd / m.limitVnd) * 100))
                        : 0;
                    return (
                      <div key={m.userId} className="grid gap-1.5">
                        <div className="flex justify-between gap-2 text-sm">
                          <span className="truncate">{m.name}</span>
                          <span
                            className={cn('tabular-nums', over && 'font-semibold text-destructive')}
                          >
                            {vnd(m.spentVnd)}
                            <span className="text-muted-foreground"> / {vnd(m.limitVnd)}</span>
                          </span>
                        </div>
                        {m.limitVnd !== null && (
                          <div
                            className="h-2 overflow-hidden rounded-full bg-muted"
                            role="meter"
                            aria-valuemin={0}
                            aria-valuemax={m.limitVnd}
                            aria-valuenow={m.spentVnd}
                            aria-label={`${m.name}'s spending against the limit`}
                          >
                            <div
                              className={cn(
                                'h-full rounded-full',
                                over ? 'bg-destructive' : 'bg-primary',
                              )}
                              style={{ width: `${over ? 100 : pct}%` }}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                  <div className="flex justify-between border-t pt-3 text-sm">
                    <span className="text-muted-foreground">Group</span>
                    <span className="font-medium tabular-nums">
                      {vnd(draft.cost.groupVnd)}
                      <span className="text-muted-foreground">
                        {' '}
                        / {vnd(draft.cost.groupTotalVnd)}
                      </span>
                    </span>
                  </div>
                </CardContent>
              </Card>
            )}

            {saveViolations && (
              <Alert tone="destructive" title="Save refused by the validator" live>
                <Violations items={saveViolations} />
              </Alert>
            )}

            <Card className="border-primary/40">
              <CardContent className="grid gap-3">
                <p className="text-sm text-muted-foreground">
                  The validator runs again when you save. Once saved, every member sees this plan.
                </p>
                <Button
                  size="lg"
                  onClick={() => void save()}
                  loading={busy === 'Saving…'}
                  disabled={!!busy || stops.length === 0}
                >
                  {step === 3 ? (
                    <CheckCircle2 className="size-4" aria-hidden />
                  ) : (
                    <Share2 className="size-4" aria-hidden />
                  )}
                  Save and share with the group
                </Button>
              </CardContent>
            </Card>
          </aside>
        </div>
      )}
    </div>
  );
}
