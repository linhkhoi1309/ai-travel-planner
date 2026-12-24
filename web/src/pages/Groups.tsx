import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronRight,
  Copy,
  FileClock,
  Link2,
  Lock,
  Plus,
  Hand,
  Sparkles,
  Users,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  api,
  ApiError,
  isPublicHoliday,
  vietnamNow,
  vnd,
  type GroupView,
  type SavedPlan,
} from '../api';
import { ReportStopButton } from './Reports';
import { Link } from '../components/Link';
import { MoneyInput } from '../components/MoneyInput';
import { Alert } from '../components/ui/alert';
import { Badge } from '../components/ui/badge';
import { Button, buttonClass } from '../components/ui/button';
import { Card, CardContent, CardFooter, CardHeader } from '../components/ui/card';
import { Dialog } from '../components/ui/dialog';
import { EmptyState } from '../components/ui/empty-state';
import { Field, Input } from '../components/ui/input';
import { PageHeader } from '../components/ui/page-header';
import { PageSkeleton, Skeleton } from '../components/ui/skeleton';
import { Table, Td, Th } from '../components/ui/table';
import { toastError } from '../lib/query';
import { navigate } from '../router';
import { ErrorBox } from './common';
import { ScheduleTable } from './Draft';

interface GroupSummary {
  id: number;
  name: string;
  totalVnd: number;
}

interface DraftSummary {
  id: string;
  mode?: 'agent' | 'manual';
  status: string;
  request: { date: string };
  planId: number | null;
  limitReached: string | null;
}

export function GroupsPage() {
  const groups = useQuery({
    queryKey: ['groups'],
    queryFn: () => api<{ groups: GroupSummary[] }>('GET', '/v1/groups'),
  });
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [total, setTotal] = useState<number | null>(2_000_000);
  const create = useMutation({
    mutationFn: () => api<GroupView>('POST', '/v1/groups', { name, totalVnd: total }),
    onSuccess: (g) => navigate(`/groups/${g.id}`),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate();
  };

  const newButton = (
    <Button onClick={() => setOpen(true)}>
      <Plus className="size-4" aria-hidden /> New group
    </Button>
  );

  return (
    <>
      <PageHeader
        title="My groups"
        description="A group shares one total budget; each member can set a personal spending cap."
        actions={newButton}
      />
      <ErrorBox error={groups.error as ApiError | null} />
      {groups.isPending ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }, (_, i) => (
            <Skeleton key={i} className="h-32 rounded-xl" />
          ))}
        </div>
      ) : groups.data?.groups.length === 0 ? (
        <EmptyState icon={Users} title="No group yet" action={newButton}>
          Create a group for your trip, or open an invite link a friend sent you.
        </EmptyState>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {groups.data?.groups.map((g) => (
            <Link
              key={g.id}
              to={`/groups/${g.id}`}
              className="group flex items-center gap-4 rounded-xl border bg-card p-5 shadow-xs transition hover:shadow-md"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary">
                <Users className="size-5" aria-hidden />
              </span>
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="truncate font-semibold group-hover:text-primary">{g.name}</span>
                <span className="text-sm text-muted-foreground">Total {vnd(g.totalVnd)}</span>
              </span>
              <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
            </Link>
          ))}
        </div>
      )}

      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="New group"
        description="You can invite the others by link once it exists."
      >
        <form className="grid gap-4" onSubmit={submit} id="new-group">
          <Field label="Name">
            {(p) => (
              <Input
                {...p}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Weekend in Saigon"
                required
              />
            )}
          </Field>
          <Field label="Group total" hint="What the whole group can spend, not counting stays.">
            {(p) => <MoneyInput {...p} value={total} onChange={setTotal} required />}
          </Field>
          <ErrorBox error={create.error as ApiError | null} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={create.isPending}>
              Create group
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

function Stat({ icon: Icon, label, value }: { icon: typeof Wallet; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border bg-card p-4">
      <span className="grid size-10 place-items-center rounded-lg bg-muted">
        <Icon className="size-5 text-muted-foreground" aria-hidden />
      </span>
      <div>
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="text-lg font-semibold tabular-nums">{value}</p>
      </div>
    </div>
  );
}

/** The group total, editable by the member who created the group (part 4). */
function TotalCard({ group }: { group: GroupView }) {
  const queryClient = useQueryClient();
  const [total, setTotal] = useState<number | null>(group.totalVnd);
  const save = useMutation({
    mutationFn: () =>
      api<GroupView & { affectedPlans: { planId: number }[] }>('PATCH', `/v1/groups/${group.id}`, {
        totalVnd: total,
      }),
    onSuccess: (r) => {
      void queryClient.invalidateQueries({ queryKey: ['group', group.id] });
      if (r.affectedPlans.length) {
        toast.warning('Total saved', {
          description: `Plans now over the total: ${r.affectedPlans.map((p) => `#${p.planId}`).join(', ')}. They need checking again.`,
        });
      } else toast.success('Total saved');
    },
  });
  return (
    <Card>
      <CardHeader
        title="Group total"
        description="You created this group, so you set its total. It cannot go below a member's cap."
      />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <CardContent className="grid gap-3">
          <Field label="Total">
            {(p) => <MoneyInput {...p} value={total} onChange={setTotal} required />}
          </Field>
          <ErrorBox error={save.error as ApiError | null} />
          <Button
            type="submit"
            variant="outline"
            loading={save.isPending}
            disabled={total === group.totalVnd}
          >
            Save total
          </Button>
        </CardContent>
      </form>
    </Card>
  );
}

function InviteCard({ groupId }: { groupId: number }) {
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const make = useMutation({
    mutationFn: () => api<{ url: string }>('POST', `/v1/groups/${groupId}/invites`),
    onSuccess: (r) => setLink(`${window.location.origin}${r.url}`),
    onError: (e) => toastError(e),
  });
  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.message('Select the link and copy it.');
    }
  };
  return (
    <Card>
      <CardHeader
        title="Invite friends"
        description="Anyone with the link can join for 7 days, after signing in."
      />
      <CardContent className="grid gap-3">
        {link ? (
          <div className="flex gap-2">
            <Input
              readOnly
              value={link}
              onFocus={(e) => e.target.select()}
              aria-label="Invite link"
            />
            <Button variant="outline" onClick={() => void copy()} aria-label="Copy the link">
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
            </Button>
          </div>
        ) : (
          <Button variant="outline" onClick={() => make.mutate()} loading={make.isPending}>
            <Link2 className="size-4" aria-hidden /> Create an invite link
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

export function GroupPage({ id }: { id: number }) {
  const queryClient = useQueryClient();
  const group = useQuery({
    queryKey: ['group', id],
    queryFn: () => api<GroupView>('GET', `/v1/groups/${id}`),
  });
  const plans = useQuery({
    queryKey: ['group', id, 'plans'],
    queryFn: () => api<{ plans: SavedPlan[] }>('GET', `/v1/groups/${id}/plans`),
  });
  const drafts = useQuery({
    queryKey: ['group', id, 'drafts'],
    queryFn: () => api<{ drafts: DraftSummary[] }>('GET', `/v1/groups/${id}/drafts`),
  });

  const me = group.data?.members.find((m) => m.isMe);
  const [cap, setCap] = useState<number | null | undefined>(undefined);
  const capValue = cap === undefined ? (me?.capVnd ?? null) : cap;
  const saveCap = useMutation({
    mutationFn: () =>
      api<{ affectedPlans: { planId: number }[] }>(
        'PUT',
        `/v1/groups/${id}/members/${me!.userId}/spending-cap`,
        { capVnd: capValue },
      ),
    onSuccess: (r) => {
      setCap(undefined);
      void queryClient.invalidateQueries({ queryKey: ['group', id] });
      if (r.affectedPlans.length) {
        toast.warning('Cap saved', {
          description: `Plans that no longer fit: ${r.affectedPlans.map((p) => `#${p.planId}`).join(', ')}`,
        });
      } else toast.success('Cap saved');
    },
  });

  const today = vietnamNow();
  const [date, setDate] = useState(today.date);
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('20:00');
  const [note, setNote] = useState('');
  const propose = useMutation({
    mutationFn: () =>
      api<{ id: string }>('POST', `/v1/groups/${id}/agent/propose`, {
        date,
        start,
        end,
        ...(note.trim() ? { note } : {}),
      }),
    onSuccess: (d) => navigate(`/drafts/${d.id}`),
  });
  // Manual mode: the same request, no model; the person picks and orders the places.
  const manual = useMutation({
    mutationFn: () => api<{ id: string }>('POST', `/v1/groups/${id}/manual`, { date, start, end }),
    onSuccess: (d) => navigate(`/drafts/${d.id}`),
  });

  if (group.error) return <ErrorBox error={group.error as ApiError} />;
  if (!group.data || !me) return <PageSkeleton />;
  const g = group.data;

  return (
    <>
      <Link to="/groups" className={buttonClass('link', 'sm', 'mb-2 text-muted-foreground')}>
        <ArrowLeft className="size-4" aria-hidden /> All groups
      </Link>
      <PageHeader title={g.name} description={`${g.members.length} member(s)`} />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Stat icon={Wallet} label="Group total" value={vnd(g.totalVnd)} />
        <Stat icon={Lock} label="Lowest cap" value={vnd(g.lowestCapVnd)} />
        <Stat icon={Users} label="Members" value={String(g.members.length)} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="grid min-w-0 content-start gap-6">
          <Card>
            <CardHeader
              title="Plan a day"
              description="Let the agent propose places and build the schedule, or build it yourself. Either way the same checks run when you save."
            />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                propose.mutate();
              }}
            >
              <CardContent className="grid gap-4">
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field
                    label="Date"
                    hint={
                      isPublicHoliday(date)
                        ? 'Public holiday: expect crowds and holiday hours. The agent is told.'
                        : undefined
                    }
                  >
                    {(p) => (
                      <Input
                        {...p}
                        type="date"
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                        required
                      />
                    )}
                  </Field>
                  <Field label="From">
                    {(p) => (
                      <Input
                        {...p}
                        type="time"
                        value={start}
                        onChange={(e) => setStart(e.target.value)}
                        required
                      />
                    )}
                  </Field>
                  <Field label="To">
                    {(p) => (
                      <Input
                        {...p}
                        type="time"
                        value={end}
                        onChange={(e) => setEnd(e.target.value)}
                        required
                      />
                    )}
                  </Field>
                </div>
                <Field label="Note (optional)" hint="A wish for the day, in your own words.">
                  {(p) => (
                    <Input
                      {...p}
                      value={note}
                      maxLength={300}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="e.g. a slow morning, street food at night"
                    />
                  )}
                </Field>
                <ErrorBox error={(propose.error ?? manual.error) as ApiError | null} />
                {propose.isPending && (
                  <Alert tone="info" title="The agent is looking for places…" live>
                    It checks opening hours, menus and the weather. This usually takes under a
                    minute.
                  </Alert>
                )}
              </CardContent>
              <CardFooter className="justify-between">
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Lock className="size-3.5" aria-hidden /> Private until you press Save
                </span>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    loading={manual.isPending}
                    disabled={propose.isPending}
                    onClick={(e) => {
                      const form = e.currentTarget.form;
                      if (form && !form.reportValidity()) return;
                      manual.mutate();
                    }}
                  >
                    <Hand className="size-4" aria-hidden />
                    Build it myself
                  </Button>
                  <Button type="submit" loading={propose.isPending} disabled={manual.isPending}>
                    <Sparkles className="size-4" aria-hidden />
                    Propose places
                  </Button>
                </div>
              </CardFooter>
            </form>
          </Card>

          {drafts.data && drafts.data.drafts.length > 0 && (
            <Card>
              <CardHeader title="My drafts" description="Only you can see these." />
              <CardContent className="grid gap-2">
                {drafts.data.drafts.map((d) => (
                  <Link
                    key={d.id}
                    to={`/drafts/${d.id}`}
                    className="flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm hover:bg-muted"
                  >
                    <FileClock className="size-4 text-muted-foreground" aria-hidden />
                    <span className="font-medium">{d.request.date}</span>
                    <Badge className="capitalize">{d.status}</Badge>
                    {d.mode === 'manual' && <Badge tone="accent">By hand</Badge>}
                    {d.planId && <Badge tone="success">Saved as plan #{d.planId}</Badge>}
                    {d.limitReached && <Badge tone="destructive">Limit reached</Badge>}
                    <ChevronRight className="ml-auto size-4 text-muted-foreground" aria-hidden />
                  </Link>
                ))}
              </CardContent>
            </Card>
          )}

          <section className="grid gap-3">
            <h2 className="text-lg font-semibold">Saved plans</h2>
            {plans.isPending ? (
              <Skeleton className="h-40 rounded-xl" />
            ) : plans.data?.plans.length === 0 ? (
              <EmptyState icon={CalendarDays} title="No saved plan yet">
                Plans appear here for the whole group once someone presses Save.
              </EmptyState>
            ) : (
              plans.data?.plans.map((p) => (
                <Card key={p.planId}>
                  <CardHeader
                    title={`Plan #${p.planId}`}
                    description={
                      p.updatedBy && p.updatedAt
                        ? `Saved by ${p.savedBy.name} · last changed by ${p.updatedBy.name}, ${new Date(p.updatedAt).toLocaleString('en-GB')}`
                        : `Saved by ${p.savedBy.name} · ${new Date(p.savedAt).toLocaleString('en-GB')}`
                    }
                    action={
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="primary">{vnd(p.perPersonVnd)} per person</Badge>
                        <Link to={`/plans/${p.planId}`} className={buttonClass('outline', 'sm')}>
                          Open and edit
                        </Link>
                        {p.status !== 'saved' && <Badge tone="destructive">{p.status}</Badge>}
                      </div>
                    }
                  />
                  <CardContent>
                    <ScheduleTable
                      stops={p.schedule.stops}
                      places={p.places}
                      stopAction={(i) => (
                        <ReportStopButton
                          planId={p.planId}
                          stopIndex={i}
                          placeName={p.places[p.schedule.stops[i]!.place_id]?.name ?? ''}
                        />
                      )}
                    />
                  </CardContent>
                </Card>
              ))
            )}
          </section>
        </div>

        <aside className="grid content-start gap-6">
          <Card>
            <CardHeader title="Members" />
            <CardContent>
              <Table>
                <thead>
                  <tr>
                    <Th>Member</Th>
                    <Th className="text-right">Cap</Th>
                  </tr>
                </thead>
                <tbody>
                  {g.members.map((m) => (
                    <tr key={m.userId}>
                      <Td>
                        {m.name}
                        {m.isMe && (
                          <Badge tone="primary" className="ml-2">
                            You
                          </Badge>
                        )}
                      </Td>
                      <Td className="text-right tabular-nums">
                        {m.capVnd === null ? (
                          <span className="text-muted-foreground">No cap</span>
                        ) : (
                          vnd(m.capVnd)
                        )}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </CardContent>
          </Card>

          {g.canEditTotal && <TotalCard key={g.totalVnd} group={g} />}

          <Card>
            <CardHeader
              title="My spending cap"
              description="Only you can set yours; nobody can change another member's."
            />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveCap.mutate();
              }}
            >
              <CardContent className="grid gap-3">
                <Field label="Cap" hint={`At most the group total, ${vnd(g.totalVnd)}.`}>
                  {(p) => (
                    <MoneyInput
                      {...p}
                      value={capValue}
                      onChange={setCap}
                      max={g.totalVnd}
                      required
                    />
                  )}
                </Field>
                <ErrorBox error={saveCap.error as ApiError | null} />
                <Button type="submit" variant="outline" loading={saveCap.isPending}>
                  Save cap
                </Button>
              </CardContent>
            </form>
          </Card>

          <InviteCard groupId={id} />
        </aside>
      </div>
    </>
  );
}

interface InviteInfo {
  groupName: string;
  totalVnd: number;
  memberCount: number;
  alreadyMember: boolean;
}

export function JoinPage({ token }: { token: string }) {
  const info = useQuery({
    queryKey: ['invite', token],
    queryFn: () => api<InviteInfo>('GET', `/v1/invites/${encodeURIComponent(token)}`),
  });
  const queryClient = useQueryClient();
  const accept = useMutation({
    mutationFn: () => api<GroupView>('POST', `/v1/invites/${encodeURIComponent(token)}/accept`),
    onSuccess: (g) => {
      void queryClient.invalidateQueries({ queryKey: ['groups'] });
      navigate(`/groups/${g.id}`);
    },
  });

  if (info.error) return <ErrorBox error={info.error as ApiError} />;
  if (!info.data) return <PageSkeleton />;
  return (
    <Card className="mx-auto max-w-md">
      <CardContent className="grid justify-items-center gap-4 p-8 text-center">
        <span className="grid size-14 place-items-center rounded-full bg-primary-soft text-primary">
          <Users className="size-7" aria-hidden />
        </span>
        <div className="grid gap-1">
          <p className="text-sm text-muted-foreground">You are invited to</p>
          <h1 className="text-2xl font-semibold">{info.data.groupName}</h1>
          <p className="text-sm text-muted-foreground">
            {info.data.memberCount} member(s) · group total {vnd(info.data.totalVnd)}
          </p>
        </div>
        <ErrorBox error={accept.error as ApiError | null} />
        <Button
          size="lg"
          className="w-full"
          onClick={() => accept.mutate()}
          loading={accept.isPending}
        >
          {info.data.alreadyMember ? 'Open the group' : 'Join the group'}
        </Button>
      </CardContent>
    </Card>
  );
}
