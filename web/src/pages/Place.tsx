import { useEffect, useState } from 'react';
import { api, ApiError, vnd, WEEKDAYS, type MenuItem, type Place } from '../api';
import { ErrorBox } from './common';

export function Hours({ place }: { place: Place }) {
  return (
    <table className="hours">
      <tbody>
        {WEEKDAYS.map((d) => {
          const periods = place.opening_hours[d] ?? [];
          return (
            <tr key={d}>
              <th>{d}</th>
              <td>{periods.length ? periods.map(([o, c]) => `${o}–${c}`).join(', ') : 'closed'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function PlacePage({ id }: { id: string }) {
  const [data, setData] = useState<{ place: Place; menu: MenuItem[] } | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  useEffect(() => {
    api<{ place: Place; menu: MenuItem[] }>('GET', `/v1/places/${encodeURIComponent(id)}`)
      .then(setData)
      .catch((e: ApiError) => setError(e));
  }, [id]);
  if (error) return <ErrorBox error={error} />;
  if (!data) return <p>Loading…</p>;
  const { place, menu } = data;
  const osm =
    place.lat !== undefined && place.lon !== undefined
      ? `https://www.openstreetmap.org/?mlat=${place.lat}&mlon=${place.lon}#map=18/${place.lat}/${place.lon}`
      : null;
  return (
    <section className="card">
      <h1>{place.name}</h1>
      {place.name_en && <p className="muted">{place.name_en}</p>}
      <p>
        {place.category_vi} · {place.district} · {place.indoor_outdoor} · about{' '}
        {place.typical_duration_min} min
      </p>
      <p>{place.description}</p>
      <p>
        {place.address}
        {osm && (
          <>
            {' · '}
            <a href={osm} target="_blank" rel="noreferrer">
              Map (OpenStreetMap)
            </a>
          </>
        )}
      </p>
      <p>Ticket: {place.ticket_price_vnd ? vnd(place.ticket_price_vnd) : 'free'}</p>
      <h2>Opening hours (Vietnam time)</h2>
      <Hours place={place} />
      {place.opening_hours_note && <p className="muted">{place.opening_hours_note}</p>}
      <h2>Menu</h2>
      <table>
        <tbody>
          {menu.map((m) => (
            <tr key={m.item_id}>
              <td>{m.name}</td>
              <td className="muted">{m.kind}</td>
              <td className="num">{vnd(m.price_vnd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
