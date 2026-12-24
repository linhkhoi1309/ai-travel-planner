// Operations (PA#5 criterion 3), for the admin and observer roles: the
// dashboard (metrics from the spans), runs (search by run or request id), one
// run (log lines and the waterfall of its spans), the SLO and alert history,
// and the raw log lines. Read-only; ids and counts only, never a name.
import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, BellRing, Gauge, ListTree, ScrollText, Search, Timer } from 'lucide-react';
import { api } from '../api';
import { Link, NavLink } from '../components/Link';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader } from '../components/ui/card';
import { EmptyState } from '../components/ui/empty-state';
import { Input, Select } from '../components/ui/input';
import { PageHeader } from '../components/ui/page-header';
import { PageSkeleton } from '../components/ui/skeleton';
import { Table, Td, Th } from '../components/ui/table';
import { cn } from '../lib/cn';
import { navigate } from '../router';
import { ErrorBox } from './common';

interface Slo {
  target: number;
  thresholdSeconds: number;
  windowMinutes: number;
  plans: number;
  good: number;
  ratio: number | null;
  failing: boolean;
}

interface Metrics {
  window: '24h' | '7d';
  plans: number;
  plansGood: number;
  plansRejected: number;
  plansPerHour: number;
  planSeconds: { p50: number | null; p90: number | null };
  toolCalls: number;
  toolStructureOkShare: number | null;
  repairs: number;
  limitStops: number;
  modelErrors: number;
  violationsBlocked: number;
  spendMonthUsd: number;
  spendCapUsd: number | null;
  slo: Slo;
  hourly: { hour: string; plans: number; good: number; p90Seconds: number | null }[];
}

interface RunRow {
  runId: string;
  startedAt: string;
  endedAt: string;
  ms: number;
  ok: boolean;
  built: boolean;
  saved: boolean;
  modelCalls: number;
  toolCalls: number;
  repairs: number;
  costUsd: number;
  limitReached: string | null;
  error: string | null;
  userId: number | null;
  groupId: number | null;
}

interface SpanView {
  spanId: string;
  parentId: string | null;
  kind: 'run' | 'model' | 'tool' | 'repair' | 'validator' | 'save';
  name: string;
  startedAt: string;
  ms: number;
  ok: boolean;
  attrs: Record<string, unknown>;
}

interface LogLine {
  id: number;
  time: string;
  level: 'info' | 'warn' | 'error';
  event: string;
  requestId: string | null;
  runId: string | null;
  userId: number | null;
  fields: Record<string, unknown>;
}

interface AlertRow {
  id: number;
  rule: 'slo' | 'model_errors';
  firedAt: string;
  resolvedAt: string | null;
  detail: string;
  notified: number;
}

const time = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const pct = (x: number | null) => (x === null ? '–' : `${Math.round(x * 100)}%`);
const usd = (x: number) => `$${x.toFixed(4)}`;

const TABS = [
  { to: '/ops', label: 'Dashboard', icon: Gauge },
  { to: '/ops/runs', label: 'Runs', icon: ListTree },
  { to: '/ops/plans', label: 'Plans', icon: Timer },
  { to: '/ops/alerts', label: 'Alerts', icon: BellRing },
  { to: '/ops/logs', label: 'Logs', icon: ScrollText },
];

function OpsFrame({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <>
      <PageHeader eyebrow="Operations" title={title} description={description} />
      <nav className="mb-6 flex flex-wrap gap-1 rounded-lg bg-muted p-1" aria-label="Operations">
        {TABS.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            exact={t.to === '/ops'}
            className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground"
            activeClassName="bg-card text-foreground shadow-sm"
          >
            <t.icon className="size-4" aria-hidden />
            {t.label}
          </NavLink>
        ))}
      </nav>
      {children}
    </>
  );
}

function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: 'bad' | 'good';
}) {
  return (
    <Card>
      <CardContent className="grid gap-1 p-4">
        <div className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {label}
        </div>
        <div
          className={cn(
            'text-2xl font-semibold tabular-nums',
            tone === 'bad' && 'text-destructive',
            tone === 'good' && 'text-success',
          )}
        >
          {value}
        </div>
        {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
      </CardContent>
    </Card>
  );
}

function SloBadge({ slo }: { slo: Slo }) {
  if (slo.failing) return <Badge tone="destructive">SLO failing</Badge>;
  if (slo.plans < 3) return <Badge>Not enough plans to judge</Badge>;
  return <Badge tone="success">SLO met</Badge>;
}

/** Plans per hour (bars, good in colour) and the hour's p90 against the 60 s line. */
function HourlyChart({ hourly, threshold }: { hourly: Metrics['hourly']; threshold: number }) {
  const W = 720;
  const H = 160;
  const maxPlans = Math.max(1, ...hourly.map((h) => h.plans));
  const maxSec = Math.max(threshold * 1.5, ...hourly.map((h) => h.p90Seconds ?? 0));
  const bw = W / hourly.length;
  const y = (s: number) => H - (s / maxSec) * H;
  const line = hourly
    .map((h, i) => (h.p90Seconds === null ? null : `${i * bw + bw / 2},${y(h.p90Seconds)}`))
    .filter(Boolean)
    .join(' ');
  return (
    <svg
      viewBox={`0 0 ${W} ${H + 18}`}
      className="h-48 w-full"
      role="img"
      aria-label="Plans per hour and p90 plan time"
    >
      {hourly.map((h, i) => {
        const total = (h.plans / maxPlans) * H;
        const good = (h.good / maxPlans) * H;
        return (
          <g key={h.hour}>
            <title>{`${time(h.hour)}: ${h.plans} plans, ${h.good} within ${threshold} s, p90 ${h.p90Seconds?.toFixed(1) ?? '–'} s`}</title>
            <rect
              x={i * bw + 1}
              y={H - total}
              width={Math.max(1, bw - 2)}
              height={total}
              className="fill-destructive/40"
            />
            <rect
              x={i * bw + 1}
              y={H - good}
              width={Math.max(1, bw - 2)}
              height={good}
              className="fill-primary/70"
            />
          </g>
        );
      })}
      <line
        x1={0}
        x2={W}
        y1={y(threshold)}
        y2={y(threshold)}
        className="stroke-warning"
        strokeDasharray="4 4"
      />
      <text x={4} y={y(threshold) - 4} className="fill-warning text-[10px]">
        {threshold} s
      </text>
      {line && (
        <polyline points={line} fill="none" className="stroke-foreground" strokeWidth={1.5} />
      )}
      <text x={0} y={H + 14} className="fill-muted-foreground text-[10px]">
        {hourly[0] && time(hourly[0].hour)}
      </text>
      <text x={W} y={H + 14} textAnchor="end" className="fill-muted-foreground text-[10px]">
        now
      </text>
    </svg>
  );
}

export function OpsDashboard() {
  const [window, setWindow] = useState<'24h' | '7d'>('24h');
  const q = useQuery({
    queryKey: ['ops', 'metrics', window],
    queryFn: () => api<Metrics>('GET', `/v1/ops/metrics?window=${window}`),
    refetchInterval: 30_000,
  });
  return (
    <OpsFrame
      title="Dashboard"
      description="Every number comes from the spans of real agent runs; it refreshes every 30 s."
    >
      <div className="mb-4 flex items-center gap-3">
        <Select
          value={window}
          onChange={(e) => setWindow(e.target.value as '24h' | '7d')}
          aria-label="Window"
          className="w-32"
        >
          <option value="24h">Last 24 h</option>
          <option value="7d">Last 7 days</option>
        </Select>
        {q.data && <SloBadge slo={q.data.slo} />}
      </div>
      <ErrorBox error={q.error} />
      {q.isPending ? (
        <PageSkeleton />
      ) : q.data ? (
        <div className="grid gap-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat
              label="Plans"
              value={q.data.plans}
              hint={`${q.data.plansPerHour.toFixed(2)} per hour`}
            />
            <Stat
              label="Within 60 s"
              value={pct(q.data.plans ? q.data.plansGood / q.data.plans : null)}
              hint={`${q.data.plansGood}/${q.data.plans}; failures and ${q.data.plansRejected} rejected count as misses`}
              tone={q.data.plans && q.data.plansGood / q.data.plans < 0.9 ? 'bad' : 'good'}
            />
            <Stat
              label="Plan time p50 / p90"
              value={`${q.data.planSeconds.p50?.toFixed(1) ?? '–'} / ${q.data.planSeconds.p90?.toFixed(1) ?? '–'} s`}
              hint="propose + build, agent time only"
            />
            <Stat
              label="Planning spend this month"
              value={usd(q.data.spendMonthUsd)}
              hint={
                q.data.spendCapUsd
                  ? `of $${q.data.spendCapUsd} cap (${pct(q.data.spendMonthUsd / q.data.spendCapUsd)})`
                  : 'no cap set'
              }
              tone={
                q.data.spendCapUsd && q.data.spendMonthUsd > q.data.spendCapUsd * 0.8
                  ? 'bad'
                  : undefined
              }
            />
            <Stat
              label="Tool calls well-formed"
              value={pct(q.data.toolStructureOkShare)}
              hint={`${q.data.toolCalls} tool calls`}
            />
            <Stat label="Repair rounds" value={q.data.repairs} />
            <Stat
              label="Stopped by a limit"
              value={q.data.limitStops}
              hint="12 tool calls, 90 s or 2 repairs"
            />
            <Stat
              label="Model errors"
              value={q.data.modelErrors}
              tone={q.data.modelErrors > 0 ? 'bad' : undefined}
            />
            <Stat label="Saves blocked by the validator" value={q.data.violationsBlocked} />
          </div>
          <Card>
            <CardHeader
              title="Plans per hour"
              description={`Bars: plans (coloured part within ${q.data.slo.thresholdSeconds} s). Line: p90 plan time that hour.`}
            />
            <CardContent>
              <HourlyChart hourly={q.data.hourly} threshold={q.data.slo.thresholdSeconds} />
            </CardContent>
          </Card>
        </div>
      ) : null}
    </OpsFrame>
  );
}

export function OpsRuns() {
  const initial = new URLSearchParams(location.search).get('q') ?? '';
  const [input, setInput] = useState(initial);
  const [q, setQ] = useState(initial);
  const runs = useQuery({
    queryKey: ['ops', 'runs', q],
    queryFn: () =>
      api<{ runs: RunRow[] }>('GET', `/v1/ops/runs${q ? `?q=${encodeURIComponent(q)}` : ''}`),
    refetchInterval: 15_000,
  });
  return (
    <OpsFrame
      title="Agent runs"
      description="Newest first. Search by run id (run_…) or by the X-Request-Id of a request."
    >
      <form
        className="mb-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(input.trim());
        }}
      >
        <Input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="run_… or req_…"
          aria-label="Run or request id"
          className="max-w-sm"
        />
        <Button type="submit" variant="secondary">
          <Search className="size-4" aria-hidden /> Search
        </Button>
      </form>
      <ErrorBox error={runs.error} />
      {runs.isPending ? (
        <PageSkeleton />
      ) : runs.data && runs.data.runs.length === 0 ? (
        <EmptyState icon={Activity} title="No runs">
          {q ? 'Nothing matches that id.' : 'No agent run has been traced yet.'}
        </EmptyState>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Started</Th>
              <Th>Run</Th>
              <Th>Outcome</Th>
              <Th className="text-right">Agent time</Th>
              <Th className="text-right">Model / tools</Th>
              <Th className="text-right">Cost</Th>
              <Th>User / group</Th>
            </tr>
          </thead>
          <tbody>
            {runs.data?.runs.map((r) => (
              <tr
                key={r.runId}
                className="cursor-pointer hover:bg-muted/50"
                onClick={() => navigate(`/ops/runs/${r.runId}`)}
              >
                <Td className="whitespace-nowrap">{time(r.startedAt)}</Td>
                <Td>
                  <Link
                    to={`/ops/runs/${r.runId}`}
                    className="font-mono text-xs underline-offset-2 hover:underline"
                  >
                    {r.runId.slice(0, 16)}…
                  </Link>
                </Td>
                <Td>
                  <RunOutcome run={r} />
                </Td>
                <Td className={cn('text-right tabular-nums', r.ms > 60_000 && 'text-destructive')}>
                  {secs(r.ms)}
                </Td>
                <Td className="text-right tabular-nums">
                  {r.modelCalls} / {r.toolCalls}
                </Td>
                <Td className="text-right tabular-nums">{usd(r.costUsd)}</Td>
                <Td className="text-xs text-muted-foreground">
                  #{r.userId ?? '?'} / #{r.groupId ?? '?'}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </OpsFrame>
  );
}

function RunOutcome({
  run,
}: {
  run: Pick<RunRow, 'ok' | 'built' | 'saved' | 'limitReached' | 'error'>;
}) {
  return (
    <span className="flex flex-wrap gap-1">
      {!run.ok && (
        <Badge tone="destructive">{run.error === 'model' ? 'model error' : 'failed'}</Badge>
      )}
      {run.saved ? (
        <Badge tone="success">saved</Badge>
      ) : run.built ? (
        <Badge tone="primary">built</Badge>
      ) : (
        run.ok && <Badge>proposed</Badge>
      )}
      {run.limitReached && <Badge tone="warning">limit: {run.limitReached}</Badge>}
    </span>
  );
}

const KIND_TONE: Record<SpanView['kind'], string> = {
  run: 'bg-primary/70',
  model: 'bg-accent/70',
  tool: 'bg-success/70',
  repair: 'bg-warning/80',
  validator: 'bg-primary/40',
  save: 'bg-foreground/60',
};

function spanDetail(s: SpanView): string {
  const a = s.attrs;
  switch (s.kind) {
    case 'model':
      return `${String(a.inputTokens)} in / ${String(a.outputTokens)} out tokens · ${usd(Number(a.costUsd ?? 0))}`;
    case 'tool':
      return a.structureOk ? 'well-formed' : `error: ${String(a.error ?? '')}`;
    case 'repair':
      return Array.isArray(a.problems) ? a.problems.join('; ') : '';
    case 'validator':
      return `${String(a.violations)} violations${Array.isArray(a.rules) && a.rules.length ? ` (${a.rules.join(', ')})` : ''}`;
    case 'run':
      return a.error
        ? `error: ${String(a.message ?? a.error)}`
        : `${String(a.modelCalls)} model calls, ${String(a.toolCalls)} tool calls, ${String(a.repairs)} repairs${a.limitReached ? `, limit ${String(a.limitReached)}` : ''}`;
    case 'save':
      return a.blocked ? 'blocked by the validator' : `plan #${String(a.planId)}`;
  }
}

/**
 * The waterfall. Each phase is drawn on its own time axis (propose, then
 * build after the user's confirmation), so the wait for the user does not
 * squash the bars.
 */
function Waterfall({ spans }: { spans: SpanView[] }) {
  const roots = spans.filter(
    (s) => s.parentId === null || !spans.some((p) => p.spanId === s.parentId),
  );
  return (
    <div className="grid gap-4">
      {roots.map((root) => {
        const children = spans.filter((s) => s.parentId === root.spanId);
        const start = Date.parse(root.startedAt);
        const end = Math.max(
          start + root.ms,
          ...children.map((c) => Date.parse(c.startedAt) + c.ms),
        );
        const total = Math.max(1, end - start);
        const rows = [root, ...children];
        return (
          <div key={root.spanId} className="overflow-x-auto rounded-lg border">
            <div className="min-w-[640px]">
              {rows.map((s) => {
                const left = ((Date.parse(s.startedAt) - start) / total) * 100;
                const width = Math.max(0.6, (s.ms / total) * 100);
                return (
                  <div
                    key={s.spanId}
                    className="grid grid-cols-[220px_1fr] items-center gap-3 border-t px-3 py-1.5 text-xs first:border-t-0"
                  >
                    <div className={cn('flex min-w-0 items-center gap-2', s !== root && 'pl-4')}>
                      <span className={cn('size-2 shrink-0 rounded-full', KIND_TONE[s.kind])} />
                      <span className="truncate font-medium">
                        {s.kind === 'run' ? `${s.name} phase` : s.kind === 'save' ? 'save' : s.name}
                      </span>
                      {!s.ok && s.kind !== 'repair' && <Badge tone="destructive">fail</Badge>}
                    </div>
                    <div className="grid gap-0.5">
                      <div className="relative h-4 rounded bg-muted">
                        <div
                          className={cn('absolute top-0 h-4 rounded', KIND_TONE[s.kind])}
                          style={{
                            left: `${Math.min(99.4, left)}%`,
                            width: `${Math.min(100 - left, width)}%`,
                          }}
                          title={`${s.kind} ${s.name}: ${s.ms} ms`}
                        />
                      </div>
                      <div className="flex justify-between gap-2 text-muted-foreground">
                        <span className="truncate">{spanDetail(s)}</span>
                        <span className="shrink-0 tabular-nums">{s.ms} ms</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function LogTable({ logs }: { logs: LogLine[] }) {
  if (logs.length === 0) return <EmptyState icon={ScrollText} title="No log lines" />;
  return (
    <Table>
      <thead>
        <tr>
          <Th>Time</Th>
          <Th>Level</Th>
          <Th>Event</Th>
          <Th>Request / run</Th>
          <Th>Fields</Th>
        </tr>
      </thead>
      <tbody>
        {logs.map((l) => (
          <tr key={l.id}>
            <Td className="whitespace-nowrap tabular-nums">{time(l.time)}</Td>
            <Td>
              <Badge
                tone={
                  l.level === 'error' ? 'destructive' : l.level === 'warn' ? 'warning' : 'neutral'
                }
              >
                {l.level}
              </Badge>
            </Td>
            <Td className="font-mono text-xs">{l.event}</Td>
            <Td className="font-mono text-[11px] text-muted-foreground">
              {l.requestId}
              {l.runId && (
                <>
                  <br />
                  <Link to={`/ops/runs/${l.runId}`} className="hover:underline">
                    {l.runId.slice(0, 16)}…
                  </Link>
                </>
              )}
            </Td>
            <Td>
              <code className="block max-w-md text-[11px] break-all text-muted-foreground">
                {JSON.stringify(l.fields)}
              </code>
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

export function OpsRun({ runId }: { runId: string }) {
  const q = useQuery({
    queryKey: ['ops', 'run', runId],
    queryFn: () =>
      api<{ runId: string; spans: SpanView[]; logs: LogLine[] }>(
        'GET',
        `/v1/ops/runs/${encodeURIComponent(runId)}`,
      ),
  });
  const phases = q.data?.spans.filter((s) => s.kind === 'run') ?? [];
  const cost =
    q.data?.spans
      .filter((s) => s.kind === 'model')
      .reduce((sum, s) => sum + Number(s.attrs.costUsd ?? 0), 0) ?? 0;
  return (
    <OpsFrame title="Run" description={runId}>
      <ErrorBox error={q.error} />
      {q.isPending ? (
        <PageSkeleton />
      ) : q.data ? (
        <div className="grid gap-6">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat
              label="Agent time"
              value={secs(phases.reduce((s, p) => s + p.ms, 0))}
              hint={phases.map((p) => `${p.name} ${secs(p.ms)}`).join(' · ')}
            />
            <Stat
              label="Model calls"
              value={q.data.spans.filter((s) => s.kind === 'model').length}
            />
            <Stat label="Tool calls" value={q.data.spans.filter((s) => s.kind === 'tool').length} />
            <Stat label="Cost" value={usd(cost)} />
          </div>
          <Card>
            <CardHeader
              title="Trace"
              description="One block per phase; the user's time between the confirmations is not drawn."
            />
            <CardContent>
              <Waterfall spans={q.data.spans} />
            </CardContent>
          </Card>
          <div>
            <h2 className="mb-3 text-base font-semibold">Log lines</h2>
            <LogTable logs={q.data.logs} />
          </div>
        </div>
      ) : null}
    </OpsFrame>
  );
}

export function OpsAlerts() {
  const q = useQuery({
    queryKey: ['ops', 'alerts'],
    queryFn: () => api<{ slo: Slo; history: AlertRow[] }>('GET', '/v1/ops/alerts'),
    refetchInterval: 30_000,
  });
  return (
    <OpsFrame
      title="SLO and alerts"
      description="SLO: 90% of plans built and valid within 60 s over a rolling hour; failures, limit stops with no proposal and drafts that break a rule count as misses. Spend counts the planning agent only (companion scoring is not traced). The alert fires on a failing SLO (3+ plans) or 2+ model errors in 10 min, and posts to Discord."
    >
      <ErrorBox error={q.error} />
      {q.data && (
        <div className="grid gap-6">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Now" value={<SloBadge slo={q.data.slo} />} />
            <Stat
              label="Last hour"
              value={pct(q.data.slo.ratio)}
              hint={`${q.data.slo.good}/${q.data.slo.plans} within ${q.data.slo.thresholdSeconds} s`}
              tone={q.data.slo.failing ? 'bad' : undefined}
            />
            <Stat label="Target" value={pct(q.data.slo.target)} />
            <Stat label="Alerts so far" value={q.data.history.length} />
          </div>
          {q.data.history.length === 0 ? (
            <EmptyState icon={BellRing} title="No alert has fired yet" />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Rule</Th>
                  <Th>Fired</Th>
                  <Th>Resolved</Th>
                  <Th>Detail</Th>
                  <Th>Notified</Th>
                </tr>
              </thead>
              <tbody>
                {q.data.history.map((a) => (
                  <tr key={a.id}>
                    <Td>
                      <Badge tone={a.resolvedAt ? 'neutral' : 'destructive'}>
                        {a.rule === 'slo' ? 'SLO' : 'model errors'}
                      </Badge>
                    </Td>
                    <Td className="whitespace-nowrap tabular-nums">{time(a.firedAt)}</Td>
                    <Td className="whitespace-nowrap tabular-nums">
                      {a.resolvedAt ? time(a.resolvedAt) : <Badge tone="destructive">firing</Badge>}
                    </Td>
                    <Td className="text-xs">{a.detail}</Td>
                    <Td className="tabular-nums">{a.notified}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>
      )}
    </OpsFrame>
  );
}

export function OpsLogs() {
  const initial = new URLSearchParams(location.search).get('q') ?? '';
  const [input, setInput] = useState(initial);
  const [filter, setFilter] = useState({ q: initial, event: '' });
  const [event, setEvent] = useState('');
  const q = useQuery({
    queryKey: ['ops', 'logs', filter],
    queryFn: () =>
      api<{ logs: LogLine[] }>(
        'GET',
        `/v1/ops/logs?q=${encodeURIComponent(filter.q)}&event=${encodeURIComponent(filter.event)}`,
      ),
    refetchInterval: 15_000,
  });
  return (
    <OpsFrame
      title="Log lines"
      description="The newest 500, as written to stdout. Filter by request or run id, or by event prefix (plan., agent., alert., http.)."
    >
      <form
        className="mb-4 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setFilter({ q: input.trim(), event: event.trim() });
        }}
      >
        <Input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="req_… or run_…"
          aria-label="Request or run id"
          className="max-w-xs"
        />
        <Input
          value={event}
          onChange={(e) => setEvent(e.target.value)}
          placeholder="event, e.g. plan."
          aria-label="Event prefix"
          className="max-w-xs"
        />
        <Button type="submit" variant="secondary">
          <Search className="size-4" aria-hidden /> Filter
        </Button>
      </form>
      <ErrorBox error={q.error} />
      {q.isPending ? <PageSkeleton /> : <LogTable logs={q.data?.logs ?? []} />}
    </OpsFrame>
  );
}

interface PlanSession {
  runId: string;
  mode: 'agent' | 'manual';
  userId: number;
  groupId: number;
  date: string;
  openedAt: string;
  savedAt: string | null;
  planId: number | null;
  edits: number;
  violationsBlocked: number;
  saved: boolean;
  /** An agent attempt whose propose failed (its draft is gone). */
  failed: boolean;
  seconds: number | null;
}

/** Each plan from plan.opened to plan.saved, per mode: the numbers behind docs/manual-vs-agent.md. */
export function OpsPlans() {
  const [mode, setMode] = useState<'all' | 'agent' | 'manual'>('all');
  const q = useQuery({
    queryKey: ['ops', 'plan-sessions'],
    queryFn: () => api<{ sessions: PlanSession[] }>('GET', '/v1/ops/plan-sessions'),
    refetchInterval: 15_000,
  });
  const rows = (q.data?.sessions ?? []).filter((s) => mode === 'all' || s.mode === mode);
  const median = (m: 'agent' | 'manual') => {
    const xs = (q.data?.sessions ?? [])
      .filter((s) => s.mode === m && s.seconds !== null)
      .map((s) => s.seconds!)
      .sort((a, b) => a - b);
    if (xs.length === 0) return null;
    const mid = Math.floor(xs.length / 2);
    return xs.length % 2 ? xs[mid]! : (xs[mid - 1]! + xs[mid]!) / 2;
  };
  const agent = median('agent');
  const manual = median('manual');
  return (
    <OpsFrame
      title="Plans, agent and manual"
      description="From the request (plan.opened) to Save (plan.saved), as the person lived it, waits for the model included. An edit is one change sent to be checked, the same in both modes. Agent attempts that failed are listed and count in the failed figure; a retry starts a new clock."
    >
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Median, agent" value={agent === null ? '–' : secs(agent * 1000)} />
        <Stat label="Median, manual" value={manual === null ? '–' : secs(manual * 1000)} />
        <Stat
          label="Agent / manual"
          value={agent !== null && manual ? (agent / manual).toFixed(2) : '–'}
          hint="medians over all saved plans; the write-up pairs them per request"
        />
        <Stat label="Saved plans" value={(q.data?.sessions ?? []).filter((s) => s.saved).length} />
        <Stat
          label="Failed agent attempts"
          value={(q.data?.sessions ?? []).filter((s) => s.failed).length}
        />
      </div>
      <div className="mb-4">
        <Select
          value={mode}
          onChange={(e) => setMode(e.target.value as 'all' | 'agent' | 'manual')}
          aria-label="Mode"
          className="w-40"
        >
          <option value="all">Both modes</option>
          <option value="agent">Agent</option>
          <option value="manual">Manual</option>
        </Select>
      </div>
      <ErrorBox error={q.error} />
      {q.isPending ? (
        <PageSkeleton />
      ) : rows.length === 0 ? (
        <EmptyState icon={Timer} title="No plans yet" />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Opened</Th>
              <Th>Mode</Th>
              <Th>Run</Th>
              <Th className="text-right">Opened → saved</Th>
              <Th className="text-right">Edits</Th>
              <Th className="text-right">Saves blocked</Th>
              <Th>User / group</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.runId}>
                <Td className="whitespace-nowrap tabular-nums">{time(s.openedAt)}</Td>
                <Td>
                  <Badge tone={s.mode === 'agent' ? 'primary' : 'accent'}>{s.mode}</Badge>
                </Td>
                <Td>
                  <Link
                    to={`/ops/logs?q=${s.runId}`}
                    className="font-mono text-xs underline-offset-2 hover:underline"
                  >
                    {s.runId.slice(0, 16)}…
                  </Link>
                </Td>
                <Td className="text-right tabular-nums">
                  {s.failed ? (
                    <Badge tone="destructive">failed</Badge>
                  ) : s.seconds === null ? (
                    <Badge>not saved</Badge>
                  ) : (
                    secs(s.seconds * 1000)
                  )}
                </Td>
                <Td className="text-right tabular-nums">{s.edits}</Td>
                <Td className="text-right tabular-nums">{s.violationsBlocked}</Td>
                <Td className="text-xs text-muted-foreground">
                  #{s.userId} / #{s.groupId}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </OpsFrame>
  );
}
