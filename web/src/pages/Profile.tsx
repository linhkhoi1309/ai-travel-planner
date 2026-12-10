import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { ErrorBox, INTERESTS } from './common';

export function ProfilePage() {
  const [interests, setInterests] = useState<string[]>([]);
  const [visited, setVisited] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  useEffect(() => {
    api<{ interests: string[]; visitedPlaceIds: string[] }>('GET', '/v1/me/profile')
      .then((p) => {
        setInterests(p.interests);
        setVisited(p.visitedPlaceIds);
      })
      .catch((e: ApiError) => setError(e));
  }, []);
  const toggle = (i: string) =>
    setInterests((cur) => (cur.includes(i) ? cur.filter((x) => x !== i) : [...cur, i]));
  const save = async () => {
    setError(null);
    try {
      await api('PUT', '/v1/me/profile', { interests, visitedPlaceIds: visited });
      setSaved(true);
    } catch (e) {
      setError(e as ApiError);
    }
  };
  return (
    <section className="card">
      <h1>My interests</h1>
      <p className="muted">
        The planner sees these as member_n with your interests, never your name or email.
      </p>
      <div className="chips">
        {INTERESTS.map((i) => (
          <label key={i} className={interests.includes(i) ? 'chip on' : 'chip'}>
            <input
              type="checkbox"
              checked={interests.includes(i)}
              onChange={() => {
                toggle(i);
                setSaved(false);
              }}
            />
            {i}
          </label>
        ))}
      </div>
      <button onClick={() => void save()}>Save</button> {saved && <span>Saved.</span>}
      <ErrorBox error={error} />
    </section>
  );
}
