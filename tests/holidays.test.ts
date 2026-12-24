// Public holidays (brief section 4, part 5; PA#5 criterion 2): on a fixed-date
// Vietnamese public holiday the agent is told so (both phases), and the draft
// shows a notice for every stop whose place has a note about holidays, so the
// user can check it before Save. A notice is not a violation: Save still runs
// the validator only. An ordinary day changes nothing in the prompt.
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  buildMessage,
  proposeMessage,
  SYSTEM_BUILD,
  SYSTEM_PROPOSE,
} from '../src/agent/prompts.js';
import { holidayNotices } from '../src/plan/holidays.js';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { makePlaceData, PLACES } from './fixtures/placeData.js';

const budget = { tool_calls_left: 12, seconds_left: 90 };

describe('the prompt on a public holiday', () => {
  it('names the holiday dates in the propose and build messages', () => {
    const msg = JSON.parse(
      proposeMessage({ date: '2027-01-01', start: '08:00', end: '20:00' }, 2, budget),
    );
    expect(msg.public_holidays).toEqual(['2027-01-01']);
    const multi = JSON.parse(
      proposeMessage(
        {
          date: '2027-04-29',
          dates: ['2027-04-29', '2027-04-30', '2027-05-01'],
          start: '08:00',
          end: '20:00',
        },
        2,
        budget,
      ),
    );
    expect(multi.public_holidays).toEqual(['2027-04-30', '2027-05-01']);
    const built = JSON.parse(
      buildMessage(
        { date: '2027-09-02', start: '08:00', end: '20:00' },
        { candidates: [], frame: [] },
        [],
        [],
        { members: [], per_person_limit_vnd: null } as never,
        null,
        budget,
        { place: () => ({}), travelMinutes: [] },
      ),
    );
    expect(built.public_holidays).toEqual(['2027-09-02']);
  });

  it('adds nothing on an ordinary day', () => {
    const msg = JSON.parse(
      proposeMessage({ date: '2027-01-04', start: '08:00', end: '20:00' }, 2, budget),
    );
    expect(msg).not.toHaveProperty('public_holidays');
  });

  it('tells the model what a holiday means, in both phases', () => {
    for (const system of [SYSTEM_PROPOSE, SYSTEM_BUILD]) {
      expect(system).toMatch(/public_holidays/);
      expect(system).toMatch(/opening_hours_note/);
    }
  });
});

describe('holiday notices on a schedule', () => {
  const data = makePlaceData([
    ...PLACES.slice(0, 2),
    { ...PLACES[2]!, opening_hours_note: 'Ngày lễ, Tết mở đến 22:00.' },
    { ...PLACES[3]!, opening_hours_note: 'Nghỉ trưa 11:30–13:00.' },
    { ...PLACES[4]!, opening_hours_note: 'Closed on public holidays.' },
  ]);
  const stop = (place_id: string, date: string) => ({
    date,
    place_id,
    start: '18:00',
    end: '19:00',
    item_ids: [],
  });

  it('lists each stop on a holiday whose place note mentions holidays, with the note', () => {
    const notices = holidayNotices(
      {
        stops: [
          stop('f01', '2027-01-01'),
          stop('f03', '2027-01-01'),
          stop('f04', '2027-01-01'),
          stop('f05', '2027-01-01'),
        ],
      },
      data,
    );
    expect(notices).toEqual([
      { stopIndex: 1, date: '2027-01-01', placeId: 'f03', note: 'Ngày lễ, Tết mở đến 22:00.' },
      { stopIndex: 3, date: '2027-01-01', placeId: 'f05', note: 'Closed on public holidays.' },
    ]);
  });

  // Notes as they are in data/places.json: "lễ" next to a space, a comma or
  // the end, where an ASCII-only \b never matches.
  it.each([
    'Ngày thường 10:00–22:00; cuối tuần và lễ 09:00–22:00 (mia.vn 07/2025).',
    'hằng ngày 8:30, 11:00, 14:30; thêm 9:30, 13:00, 15:00 vào T7, CN, lễ. Chuyến cuối 22:32.',
    '09:00–21:00 hằng ngày; có thể thay đổi dịp lễ (Xanh SM, mia.vn, VinWonders).',
  ])('a note that says "lễ" gets a notice: %s', (note) => {
    const real = makePlaceData([{ ...PLACES[0]!, opening_hours_note: note }, ...PLACES.slice(1)]);
    expect(holidayNotices({ stops: [stop('f01', '2027-01-01')] }, real)).toEqual([
      { stopIndex: 0, date: '2027-01-01', placeId: 'f01', note },
    ]);
  });

  it('"giờ lễ" (church service times) is not about holidays', () => {
    const note = 'Giờ lễ (Greensm): ngày thường 05:30 (Việt), 17:30 (Hoa); thứ Bảy 05:30, 18:30.';
    const church = makePlaceData([{ ...PLACES[0]!, opening_hours_note: note }, ...PLACES.slice(1)]);
    expect(holidayNotices({ stops: [stop('f01', '2027-01-01')] }, church)).toEqual([]);
  });

  it('lists nothing on an ordinary day, even for the same places', () => {
    expect(
      holidayNotices({ stops: [stop('f03', '2027-01-04'), stop('f05', '2027-01-04')] }, data),
    ).toEqual([]);
  });
});

describe('GET /v1/drafts/:id on a holiday', () => {
  it('answers the holiday dates and the notices of the schedule', async () => {
    const data = makePlaceData([
      ...PLACES.slice(0, 2),
      { ...PLACES[2]!, opening_hours_note: 'Ngày lễ, Tết mở đến 22:00.' },
      ...PLACES.slice(3),
    ]);
    const db = openDb();
    const app = createApp({ db, data, sessionSecret: 'test-secret' });
    const reg = await request(app)
      .post('/v1/auth/register')
      .send({ email: 'an@example.com', password: 'password-123', name: 'An' });
    const auth = `Bearer ${reg.body.token as string}`;
    const g = await request(app)
      .post('/v1/groups')
      .set('Authorization', auth)
      .send({ name: 'G', totalVnd: 1_000_000 });
    const draftId = 'a'.padEnd(32, '0'); // draft ids are 32 hex digits
    const schedule = { stops: [stop2('f01', '2027-01-01'), stop2('f03', '2027-01-01')] };
    db.prepare(
      `INSERT INTO drafts (id, owner_id, group_id, status, request, schedule, budget, created_at, updated_at)
       VALUES (?, ?, ?, 'built', ?, ?, ?, 'x', 'x')`,
    ).run(
      draftId,
      reg.body.user.id,
      g.body.id,
      JSON.stringify({ date: '2027-01-01', start: '08:00', end: '22:00' }),
      JSON.stringify(schedule),
      JSON.stringify({ toolCallsUsed: 0, secondsUsed: 0, repairRounds: 0 }),
    );
    const res = await request(app).get(`/v1/drafts/${draftId}`).set('Authorization', auth);
    expect(res.status).toBe(200);
    expect(res.body.holidays).toEqual(['2027-01-01']);
    expect(res.body.holidayNotices).toEqual([
      { stopIndex: 1, date: '2027-01-01', placeId: 'f03', note: 'Ngày lễ, Tết mở đến 22:00.' },
    ]);
  });
});

function stop2(place_id: string, date: string) {
  return { date, place_id, start: '18:00', end: '19:00', item_ids: [] as string[] };
}
