import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, ApiError, vietnamNow, vnd, type GroupView, type SavedPlan } from '../api';
import { Link } from '../App';
import { navigate } from '../router';
import { ErrorBox } from './common';
import { ScheduleTable } from './Draft';

export function GroupsPage() {
  const [groups, setGroups] = useState<{ id: number; name: string; totalVnd: number }[]>([]);
  const [name, setName] = useState('');
  const [total, setTotal] = useState('2000000');
  const [error, setError] = useState<ApiError | null>(null);
  useEffect(() => {
    api<{ groups: typeof groups }>('GET', '/v1/groups')
      .then((r) => setGroups(r.groups))
      .catch((e: ApiError) => setError(e));
  }, []);
  const create = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const g = await api<GroupView>('POST', '/v1/groups', { name, totalVnd: Number(total) });
      navigate(`/groups/${g.id}`);
    } catch (err) {
      setError(err as ApiError);
    }
  };
  return (
    <section>
      <h1>My groups</h1>
      <ul>
        {groups.map((g) => (
          <li key={g.id}>
            <Link to={`/groups/${g.id}`}>{g.name}</Link> · total {vnd(g.totalVnd)}
          </li>
        ))}
        {groups.length === 0 && (
          <li className="muted">No group yet. Create one, or open an invite link.</li>
        )}
      </ul>
      <form className="card narrow" onSubmit={(e) => void create(e)}>
        <h2>New group</h2>
        <label>
          Name <input value={name} onChange={(e) => setName(e.target.value)} required />
        </label>
        <label>
          Group total (VND){' '}
          <input
            type="number"
            min={1000}
            step={1000}
            value={total}
            onChange={(e) => setTotal(e.target.value)}
            required
          />
        </label>
        <button type="submit">Create</button>
      </form>
      <ErrorBox error={error} />
    </section>
  );
}

export function GroupPage({ id }: { id: number }) {
  const [group, setGroup] = useState<GroupView | null>(null);
  const [plans, setPlans] = useState<SavedPlan[]>([]);
  const [drafts, setDrafts] = useState<
    {
      id: string;
      status: string;
      request: { date: string };
      planId: number | null;
      limitReached: string | null;
    }[]
  >([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [invite, setInvite] = useState<string | null>(null);
  const [cap, setCap] = useState('');
  const [capMsg, setCapMsg] = useState<string | null>(null);
  const today = vietnamNow();
  const [date, setDate] = useState(today.date);
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('20:00');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<GroupView>('GET', `/v1/groups/${id}`)
      .then((g) => {
        setGroup(g);
        const me = g.members.find((m) => m.isMe);
        if (me?.capVnd != null) setCap(String(me.capVnd));
      })
      .catch((e: ApiError) => setError(e));
    api<{ plans: SavedPlan[] }>('GET', `/v1/groups/${id}/plans`)
      .then((r) => setPlans(r.plans))
      .catch(() => undefined);
    api<{ drafts: typeof drafts }>('GET', `/v1/groups/${id}/drafts`)
      .then((r) => setDrafts(r.drafts))
      .catch(() => undefined);
  }, [id]);
  useEffect(load, [load]);

  if (error && !group) return <ErrorBox error={error} />;
  if (!group) return <p>Loading…</p>;
  const me = group.members.find((m) => m.isMe)!;

  const makeInvite = async () => {
    const r = await api<{ url: string }>('POST', `/v1/groups/${id}/invites`);
    setInvite(`${window.location.origin}${r.url}`);
  };
  const saveCap = async (e: FormEvent) => {
    e.preventDefault();
    setCapMsg(null);
    setError(null);
    try {
      const r = await api<{ affectedPlans: { planId: number }[] }>(
        'PUT',
        `/v1/groups/${id}/members/${me.userId}/spending-cap`,
        { capVnd: Number(cap) },
      );
      setCapMsg(
        r.affectedPlans.length
          ? `Saved. Plans that no longer fit: ${r.affectedPlans.map((p) => `#${p.planId}`).join(', ')}`
          : 'Saved.',
      );
      load();
    } catch (err) {
      setError(err as ApiError);
    }
  };
  const startPlan = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const d = await api<{ id: string }>('POST', `/v1/groups/${id}/agent/propose`, {
        date,
        start,
        end,
        ...(note.trim() ? { note } : {}),
      });
      navigate(`/drafts/${d.id}`);
    } catch (err) {
      setError(err as ApiError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <h1>{group.name}</h1>
      <p>
        Group total: <strong>{vnd(group.totalVnd)}</strong> · lowest cap:{' '}
        <strong>{vnd(group.lowestCapVnd)}</strong>
      </p>
      <table>
        <thead>
          <tr>
            <th>Member</th>
            <th>Spending cap</th>
          </tr>
        </thead>
        <tbody>
          {group.members.map((m) => (
            <tr key={m.userId}>
              <td>
                {m.name}
                {m.isMe && ' (me)'}
              </td>
              <td className="num">{vnd(m.capVnd)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="row">
        <form className="card" onSubmit={(e) => void saveCap(e)}>
          <h2>My spending cap</h2>
          <p className="muted">
            Only you can set your own cap; nobody can change another member's.
          </p>
          <input
            type="number"
            min={0}
            step={1000}
            max={group.totalVnd}
            value={cap}
            onChange={(e) => setCap(e.target.value)}
            required
          />{' '}
          ₫ <button type="submit">Save cap</button>
          {capMsg && <p>{capMsg}</p>}
        </form>
        <div className="card">
          <h2>Invite</h2>
          <button onClick={() => void makeInvite()}>Create invite link</button>
          {invite && (
            <p>
              <input readOnly value={invite} onFocus={(e) => e.target.select()} size={50} />
            </p>
          )}
        </div>
      </div>

      <form className="card" onSubmit={(e) => void startPlan(e)}>
        <h2>Plan a day</h2>
        <label>
          Date <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>{' '}
        <label>
          From{' '}
          <input type="time" value={start} onChange={(e) => setStart(e.target.value)} required />
        </label>{' '}
        <label>
          to <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} required />
        </label>
        <label>
          Note (optional){' '}
          <input
            value={note}
            maxLength={300}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. a slow morning, street food at night"
            size={50}
          />
        </label>
        <button type="submit" disabled={busy}>
          {busy ? 'The agent is proposing places…' : 'Propose places'}
        </button>
        <p className="muted">
          The draft is yours only. The group sees nothing until you press Save.
        </p>
      </form>
      <ErrorBox error={error} />

      {drafts.length > 0 && (
        <>
          <h2>My drafts (private)</h2>
          <ul>
            {drafts.map((d) => (
              <li key={d.id}>
                <Link to={`/drafts/${d.id}`}>{d.request.date}</Link> · {d.status}
                {d.planId && ` · saved as plan #${d.planId}`}
                {d.limitReached && <span className="warn"> · limit reached</span>}
              </li>
            ))}
          </ul>
        </>
      )}

      <h2>Saved plans</h2>
      {plans.length === 0 && <p className="muted">No saved plan yet.</p>}
      {plans.map((p) => (
        <div key={p.planId} className="card">
          <h3>
            Plan #{p.planId} · saved by {p.savedBy.name} · {vnd(p.perPersonVnd)} per person
            {p.status !== 'saved' && <span className="warn"> · {p.status}</span>}
          </h3>
          <ScheduleTable stops={p.schedule.stops} places={p.places} />
        </div>
      ))}
    </section>
  );
}

export function JoinPage({ token }: { token: string }) {
  const [info, setInfo] = useState<{
    groupName: string;
    totalVnd: number;
    memberCount: number;
    alreadyMember: boolean;
  } | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  useEffect(() => {
    api<typeof info>('GET', `/v1/invites/${encodeURIComponent(token)}`)
      .then(setInfo)
      .catch((e: ApiError) => setError(e));
  }, [token]);
  const accept = async () => {
    try {
      const g = await api<GroupView>('POST', `/v1/invites/${encodeURIComponent(token)}/accept`);
      navigate(`/groups/${g.id}`);
    } catch (e) {
      setError(e as ApiError);
    }
  };
  if (error) return <ErrorBox error={error} />;
  if (!info) return <p>Loading…</p>;
  return (
    <section className="card narrow">
      <h1>Join “{info.groupName}”</h1>
      <p>
        {info.memberCount} member(s) · group total {vnd(info.totalVnd)}
      </p>
      <button onClick={() => void accept()}>
        {info.alreadyMember ? 'Open the group' : 'Join the group'}
      </button>
    </section>
  );
}
