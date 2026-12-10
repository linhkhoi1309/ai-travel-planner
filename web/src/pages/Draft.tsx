// The plan wizard: candidates → pin / remove / confirm (confirmation 1) →
// schedule with spending per person, hand edits → Save (confirmation 2).
// Everything here is the owner's private draft until Save.
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, vnd, type Draft, type Place, type Stop, type Violation } from '../api';
import { Link } from '../App';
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
}: {
  stops: Stop[];
  places: Record<string, Place | null>;
}) {
  return (
    <table className="schedule">
      <thead>
        <tr>
          <th>When</th>
          <th>Place</th>
          <th>Items</th>
        </tr>
      </thead>
      <tbody>
        {stops.map((s, i) => {
          const p = places[s.place_id];
          return (
            <tr key={i}>
              <td>
                {s.date} {s.start}–{s.end}
              </td>
              <td>{p ? <Link to={`/places/${p.id}`}>{p.name}</Link> : s.place_id}</td>
              <td>
                {s.item_ids
                  .map((id) => p?.menu?.find((m) => m.item_id === id)?.name ?? id)
                  .join(', ')}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

type Mark = 'pin' | 'remove' | undefined;

export function DraftPage({ id }: { id: string }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [stops, setStops] = useState<Stop[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [saveViolations, setSaveViolations] = useState<Violation[] | null>(null);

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

  if (!draft) return error ? <ErrorBox error={error} /> : <p>Loading…</p>;

  const pinned = Object.keys(marks).filter((k) => marks[k] === 'pin');
  const removed = Object.keys(marks).filter((k) => marks[k] === 'remove');

  const confirmAndBuild = () =>
    run('Building the schedule…', async () => {
      await api<Draft>('POST', `/v1/drafts/${id}/confirm-places`, { pinned, removed });
      show(await api<Draft>('POST', `/v1/drafts/${id}/build`));
    });
  const rebuild = () =>
    run('Building the schedule…', async () =>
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

  return (
    <section>
      <p>
        <Link to={`/groups/${draft.groupId}`}>← back to the group</Link>
      </p>
      <h1>
        Draft for {draft.request.date}, {draft.request.start}–{draft.request.end}
      </h1>
      <p className="private">Private draft: the other members see nothing until you press Save.</p>
      {draft.limitReached && (
        <div className="limit" role="alert">
          <strong>Limit reached:</strong> {LIMIT_TEXT[draft.limitReached]}. This is the best draft
          so far
          {draft.problems.length > 0 && ', and it still has problems'}. Check it, fix it by hand,
          and Save only if the checks pass.
          {draft.problems.length > 0 && (
            <ul>
              {draft.problems.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {busy && <p className="busy">{busy}</p>}
      <ErrorBox error={error} />

      {draft.proposal && (
        <details open={draft.status !== 'built'}>
          <summary>
            <h2>
              1 · Candidates: pin the places you want, remove the ones you don't, then confirm
            </h2>
          </summary>
          <ul className="candidates">
            {draft.proposal.candidates.map((c) => {
              const mark = marks[c.place_id];
              const locked = draft.status === 'built';
              return (
                <li key={c.place_id} className={mark ?? ''}>
                  <div>
                    <strong>
                      {c.place ? (
                        <Link to={`/places/${c.place_id}`}>{c.place.name}</Link>
                      ) : (
                        c.place_id
                      )}
                    </strong>
                    <span className="muted">
                      {' '}
                      · {c.place?.category} · {c.place?.district}
                    </span>
                  </div>
                  <div>{c.reason}</div>
                  <div className="muted">
                    Scores: {c.scores.map((s) => `${s.member} ${s.score}/10`).join(', ')}
                  </div>
                  <div className="marks">
                    <button
                      disabled={locked}
                      className={mark === 'pin' ? 'on' : ''}
                      onClick={() =>
                        setMarks({ ...marks, [c.place_id]: mark === 'pin' ? undefined : 'pin' })
                      }
                    >
                      📌 Pin
                    </button>
                    <button
                      disabled={locked}
                      className={mark === 'remove' ? 'on' : ''}
                      onClick={() =>
                        setMarks({
                          ...marks,
                          [c.place_id]: mark === 'remove' ? undefined : 'remove',
                        })
                      }
                    >
                      ✕ Remove
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          {draft.status !== 'built' && (
            <button disabled={!!busy} onClick={() => void confirmAndBuild()}>
              Confirm places ({pinned.length} pinned, {removed.length} removed) and build the
              schedule
            </button>
          )}
          {draft.status === 'built' && (
            <p className="muted">
              Confirmed: pinned {draft.pinned.join(', ') || 'none'}; removed{' '}
              {draft.removed.join(', ') || 'none'}.
            </p>
          )}
        </details>
      )}
      {!draft.proposal && (
        <p>
          The agent stopped before it could propose places. Start a new plan from the group page.
        </p>
      )}
      {draft.status === 'confirmed' && !draft.schedule && (
        <button disabled={!!busy} onClick={() => void rebuild()}>
          Try building the schedule again
        </button>
      )}

      {draft.status === 'built' && (
        <>
          <h2>2 · Review the schedule, change it if you like, then Save</h2>
          <table className="schedule edit">
            <thead>
              <tr>
                <th>Date</th>
                <th>Start</th>
                <th>End</th>
                <th>Place</th>
                <th>Items (one member's)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {stops.map((s, i) => {
                const p = draft.places[s.place_id];
                return (
                  <tr key={i}>
                    <td>
                      <input
                        type="date"
                        value={s.date}
                        onChange={(e) => setStop(i, { date: e.target.value })}
                      />
                    </td>
                    <td>
                      <input
                        type="time"
                        value={s.start}
                        onChange={(e) => setStop(i, { start: e.target.value })}
                      />
                    </td>
                    <td>
                      <input
                        type="time"
                        value={s.end}
                        onChange={(e) => setStop(i, { end: e.target.value })}
                      />
                    </td>
                    <td>
                      {p?.name ?? s.place_id}
                      <div className="muted">{p?.indoor_outdoor}</div>
                    </td>
                    <td>
                      {(p?.menu ?? []).map((m) => (
                        <label key={m.item_id} className="item">
                          <input
                            type="checkbox"
                            checked={s.item_ids.includes(m.item_id)}
                            onChange={() => toggleItem(i, m.item_id)}
                          />
                          {m.name} <span className="muted">{vnd(m.price_vnd)}</span>
                        </label>
                      ))}
                    </td>
                    <td>
                      <button
                        className="linkish"
                        onClick={() => {
                          setStops(stops.filter((_, j) => j !== i));
                          setDirty(true);
                        }}
                      >
                        remove stop
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {dirty && (
            <button disabled={!!busy} onClick={() => void saveEdits()}>
              Check my changes
            </button>
          )}

          {draft.validation &&
            !dirty &&
            (draft.validation.ok ? (
              <p className="ok">
                ✓ All five checks pass (places and items exist, opening hours, travel time,
                spending, rain).
              </p>
            ) : (
              <div className="error">
                <strong>This schedule breaks the rules:</strong>
                <Violations items={draft.validation.violations} />
              </div>
            ))}

          {draft.cost && !dirty && (
            <>
              <h3>Spending per person (from compute_cost)</h3>
              <table>
                <thead>
                  <tr>
                    <th>Member</th>
                    <th>Spends</th>
                    <th>Limit (lowest cap)</th>
                  </tr>
                </thead>
                <tbody>
                  {draft.cost.members.map((m) => (
                    <tr
                      key={m.userId}
                      className={m.limitVnd !== null && m.spentVnd > m.limitVnd ? 'over' : ''}
                    >
                      <td>{m.name}</td>
                      <td className="num">{vnd(m.spentVnd)}</td>
                      <td className="num">{vnd(m.limitVnd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p>
                Group: {vnd(draft.cost.groupVnd)} of {vnd(draft.cost.groupTotalVnd)}
              </p>
            </>
          )}

          {saveViolations && (
            <div className="error">
              <strong>Save refused by the validator:</strong>
              <Violations items={saveViolations} />
            </div>
          )}
          <button
            className="primary"
            disabled={!!busy || stops.length === 0}
            onClick={() => void save()}
          >
            Save and share with the group
          </button>
        </>
      )}
    </section>
  );
}
