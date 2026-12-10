import { useEffect, useState } from 'react';
import { api, ApiError, vietnamNow, WEEKDAYS, type Place, type Weekday } from '../api';
import { Link } from '../App';
import { CATEGORIES, ErrorBox } from './common';

const DISTRICTS = [
  'Quận 1',
  'Quận 3',
  'Quận 4',
  'Quận 5',
  'Quận 6',
  'Quận 7',
  'Quận 8',
  'Quận 10',
  'Quận 11',
  'Bình Thạnh',
  'Phú Nhuận',
  'Tân Bình',
  'Tân Phú',
  'Bình Tân',
  'Gò Vấp',
  'Thủ Đức',
  'Thủ Đức (Quận 2)',
  'Thủ Đức (Quận 9)',
  'Củ Chi',
  'Cần Giờ',
];

export function SearchPage() {
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [district, setDistrict] = useState('');
  const [priceLevel, setPriceLevel] = useState('');
  const [weekday, setWeekday] = useState<Weekday | ''>('');
  const [time, setTime] = useState('');
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  useEffect(() => {
    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (category) params.set('category', category);
    if (district) params.set('district', district);
    if (priceLevel) params.set('price_level', priceLevel);
    if (weekday && time) {
      params.set('open_weekday', weekday);
      params.set('open_time', time);
    }
    const t = setTimeout(() => {
      api<{ places: Place[] }>('GET', `/v1/places?${params}`)
        .then((r) => {
          setPlaces(r.places);
          setError(null);
        })
        .catch((e: ApiError) => setError(e));
    }, 200);
    return () => clearTimeout(t);
  }, [q, category, district, priceLevel, weekday, time]);

  const openNow = () => {
    const now = vietnamNow();
    setWeekday(now.weekday);
    setTime(now.time);
  };

  return (
    <section>
      <h1>Find places in Ho Chi Minh City</h1>
      <div className="filters">
        <input placeholder="Name" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Type">
          <option value="">Any type</option>
          {CATEGORIES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <select
          value={district}
          onChange={(e) => setDistrict(e.target.value)}
          aria-label="District"
        >
          <option value="">Any district</option>
          {DISTRICTS.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
        <select
          value={priceLevel}
          onChange={(e) => setPriceLevel(e.target.value)}
          aria-label="Price level"
        >
          <option value="">Any price</option>
          <option value="1">1 · under 50k</option>
          <option value="2">2 · 50–150k</option>
          <option value="3">3 · 150–400k</option>
          <option value="4">4 · over 400k</option>
        </select>
        <span className="open-at">
          Open on
          <select
            value={weekday}
            onChange={(e) => setWeekday(e.target.value as Weekday | '')}
            aria-label="Weekday"
          >
            <option value="">any day</option>
            {WEEKDAYS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          at{' '}
          <input
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            aria-label="Time"
          />
          <button type="button" onClick={openNow}>
            Open now
          </button>
          {(weekday || time) && (
            <button
              type="button"
              className="linkish"
              onClick={() => {
                setWeekday('');
                setTime('');
              }}
            >
              clear
            </button>
          )}
        </span>
      </div>
      {weekday && !time && <p className="hint">Pick a time too.</p>}
      <ErrorBox error={error} />
      {places && <p>{places.length} places</p>}
      <ul className="places">
        {places?.map((p) => (
          <li key={p.id}>
            <Link to={`/places/${p.id}`}>{p.name}</Link>
            {p.name_en && <span className="muted"> · {p.name_en}</span>}
            <div className="muted">
              {p.category_vi ?? p.category} · {p.district} · price {'₫'.repeat(p.price_level)} ·{' '}
              {p.indoor_outdoor}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
