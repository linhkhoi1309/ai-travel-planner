// The API, same origin: the session is the httpOnly cookie, so the browser
// never holds a token or a key. Errors are RFC 9457 problem details.

export interface Problem {
  type: string;
  title: string;
  status: number;
  detail: string;
  errors?: { pointer: string; detail: string }[];
  violations?: Violation[];
  /** 409 plan-conflict: the plan as it is now. */
  current?: SavedPlan;
}

export class ApiError extends Error {
  constructor(readonly problem: Problem) {
    super(problem.detail || problem.title);
  }
  get slug(): string {
    return this.problem.type.split('/').pop() ?? '';
  }
}

export async function api<T>(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? headers : { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as unknown;
  if (!res.ok) {
    const p = data as Partial<Problem>;
    throw new ApiError({
      type: p.type ?? 'about:blank',
      title: p.title ?? res.statusText,
      status: res.status,
      detail: p.detail ?? `HTTP ${res.status}`,
      errors: p.errors,
      violations: p.violations,
      current: p.current,
    });
  }
  return data as T;
}

export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export interface Place {
  id: string;
  name: string;
  name_en: string | null;
  category: string;
  category_vi?: string;
  district: string;
  address?: string;
  lat?: number;
  lon?: number;
  description?: string;
  indoor_outdoor: 'indoor' | 'outdoor';
  ticket_price_vnd?: number | null;
  price_level: number;
  typical_duration_min: number;
  opening_hours: Partial<Record<Weekday, [string, string][]>>;
  opening_hours_note?: string | null;
  interests?: string[];
  images?: PlaceImage[];
  sources?: { url: string; covers: string[] }[];
  checked_at?: string;
  menu?: MenuItem[];
}

/** A photo's credit, as the shared data gives it (the image itself is on Wikimedia Commons). */
export interface PlaceImage {
  file: string;
  author: string;
  license: string;
  license_url?: string;
  page: string;
}

export interface MenuItem {
  item_id: string;
  place_id?: string;
  name: string;
  kind: string;
  price_vnd: number;
}

export type Role = 'member' | 'business' | 'admin' | 'observer';

export interface User {
  id: number;
  email: string;
  name: string;
  role?: Role;
}

/** A place in the caller's lists (GET /v1/me/places). */
export interface MyPlace {
  placeId: string;
  name: string;
  category: string | null;
  district: string | null;
  lat: number | null;
  lon: number | null;
}

export interface MyPlaces {
  wantToGo: (MyPlace & { addedAt: string })[];
  visited: (MyPlace & { checkins: number; lastAt: string })[];
}

/** What the caller did at one place (GET /v1/me/places/:id). */
export interface MyPlaceState {
  wantToGo: boolean;
  checkins: number;
  lastCheckinAt: string | null;
  review: { rating: number; text: string; updatedAt: string } | null;
}

export interface Review {
  id: number;
  author: string;
  rating: number;
  text: string;
  createdAt: string;
  updatedAt: string;
  mine: boolean;
}

export interface Reviews {
  count: number;
  average: number | null;
  reviews: Review[];
}

/** GET /version: the commit the deployment runs. */
export interface Version {
  commit: string;
  startedAt: string;
}

export interface GroupView {
  id: number;
  name: string;
  totalVnd: number;
  lowestCapVnd: number | null;
  /** True for the member who created the group, the only one who may change the total. */
  canEditTotal?: boolean;
  members: { userId: number; name: string; capVnd: number | null; isMe: boolean }[];
}

export interface Stop {
  date: string;
  place_id: string;
  start: string;
  end: string;
  item_ids: string[];
}

export interface Violation {
  rule: string;
  stop: number | null;
  detail: string;
}

export interface Draft {
  id: string;
  groupId: number;
  /** Built by the agent, or by hand (manual mode, brief part 6). */
  mode: 'agent' | 'manual';
  status: 'proposed' | 'confirmed' | 'built';
  request: { date: string; start: string; end: string; note?: string };
  proposal: {
    candidates: {
      place_id: string;
      scores: { member: string; score: number }[];
      reason: string;
      place: Place | null;
    }[];
    frame: { slot: string; place_ids: string[] }[];
  } | null;
  pinned: string[];
  removed: string[];
  schedule: { stops: Stop[] } | null;
  validation: { ok: boolean; violations: Violation[] } | null;
  cost: {
    perPersonVnd: number;
    groupVnd: number;
    lowestCapVnd: number | null;
    groupTotalVnd: number | null;
    members: { userId: number; name: string; spentVnd: number; limitVnd: number | null }[];
  } | null;
  places: Record<string, Place | null>;
  limitReached: 'tool_calls' | 'time' | 'repairs' | null;
  problems: string[];
  /** The requested dates that are public holidays (part 5). */
  holidays?: string[];
  /** Stops whose place has a note about holidays, on a holiday. */
  holidayNotices?: { stopIndex: number; date: string; placeId: string; note: string }[];
}

export interface SavedPlan {
  planId: number;
  groupId?: number;
  mode?: 'agent' | 'manual';
  /** Sent back in If-Match when editing together. */
  version?: number;
  updatedAt?: string | null;
  updatedBy?: { userId: number; name: string } | null;
  status: string;
  savedAt: string;
  savedBy: { userId: number; name: string };
  schedule: { stops: Stop[] };
  perPersonVnd: number;
  groupVnd: number;
  places: Record<string, Place | null>;
}

export const vnd = (n: number | null | undefined): string =>
  n === null || n === undefined ? '—' : `${n.toLocaleString('vi-VN')} ₫`;

export const WEEKDAYS: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/** Weekday and HH:MM now, in Vietnam time (UTC+7), for "open now". */
export function vietnamNow(): { weekday: Weekday; time: string; date: string } {
  const d = new Date(Date.now() + 7 * 3600_000);
  const weekday = (['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const)[d.getUTCDay()]!;
  const time = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  return { weekday, time, date: d.toISOString().slice(0, 10) };
}

/** A post in the feed (GET /v1/posts). */
export interface Post {
  id: number;
  author: string;
  authorRole: Role;
  kind: 'moment' | 'promo';
  status: 'published' | 'pending' | 'approved' | 'rejected';
  text: string;
  placeId: string | null;
  placeName: string | null;
  createdAt: string;
  likes: number;
  likedByMe: boolean;
  comments: number;
}

export interface PostComment {
  id: number;
  author: string;
  text: string;
  createdAt: string;
}

/** Another opted-in traveller (GET /v1/companions). */
export interface CompanionMatch {
  userId: number;
  name: string;
  interests: string[];
  score: number;
  reason: string;
  source: 'model' | 'fallback';
}

/** A reported stop (GET /v1/reports). */
export interface StopReport {
  id: number;
  planId: number;
  groupId: number;
  groupName: string;
  stopIndex: number;
  placeId: string;
  placeName: string;
  kind: 'closed' | 'wrong_price' | 'too_far' | 'bad_fit';
  note: string;
  runId: string | null;
  reporter: string;
  createdAt: string;
}

/** Fixed-date Vietnamese public holidays (as src/weather/holidays.ts). */
export function isPublicHoliday(date: string): boolean {
  return ['01-01', '04-30', '05-01', '09-02'].includes(date.slice(5));
}
