// A signed-in group of two for the agent tests, with enough complete places
// (f01–f10) for a proposal of 8–12 candidates.
import type { MenuItem, Place } from '../../src/data/types.js';
import type { SessionMember, ToolContext } from '../../src/agent/tools/context.js';
import { MENU, MINUTES, PLACES, fixedWeather, makePlaceData } from './placeData.js';

export const ALICE: SessionMember = {
  userId: 'u_alice',
  name: 'Alice Nguyen',
  email: 'alice@example.com',
  interests: ['history', 'food'],
  visitedPlaceIds: ['f05'],
  amountVnd: null,
  capVnd: 300_000,
};

export const BINH: SessionMember = {
  userId: 'u_binh',
  name: 'Binh Tran',
  email: 'binh@example.com',
  interests: ['nightlife'],
  visitedPlaceIds: [],
  amountVnd: null,
  capVnd: 150_000,
};

/** Five more indoor cafés, 08:00–17:00 every day, each with one 30,000 item. */
const EXTRA_PLACES: Place[] = ['f06', 'f07', 'f08', 'f09', 'f10'].map((id) => ({
  ...PLACES[4]!,
  id,
  name: `Place ${id}`,
}));

const EXTRA_MENU: MenuItem[] = EXTRA_PLACES.map((p) => ({
  item_id: `${p.id}-m1`,
  place_id: p.id,
  name: 'Trà đá',
  kind: 'drink',
  price_vnd: 30_000,
}));

export function makeToolContext(overrides: Partial<ToolContext> = {}): ToolContext {
  const places = [...PLACES, ...EXTRA_PLACES];
  return {
    userId: ALICE.userId,
    groupId: 'g_1',
    members: [ALICE, BINH],
    groupTotalVnd: 1_000_000,
    data: makePlaceData(places, [...MENU, ...EXTRA_MENU], MINUTES),
    weather: fixedWeather(),
    searchPlaces: () => places,
    ...overrides,
  };
}
