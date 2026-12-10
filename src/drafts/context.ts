// The agent's ToolContext for one caller and one group, built from the
// session and the database, never from the model. Members are in a fixed
// order (joined, then user id), so member_n means the same in phase A, phase B
// and at Save.
import type { ToolContext } from '../agent/tools/context.js';
import type { PlaceData } from '../data/types.js';
import type { Db } from '../db.js';
import type { GroupsRepo } from '../groups/repo.js';
import { searchPlaces } from '../places/search.js';
import type { WeatherSource } from '../plan/context.js';

export function buildToolContext(
  db: Db,
  groups: GroupsRepo,
  data: PlaceData,
  weather: WeatherSource,
  groupId: number,
  userId: number,
): ToolContext {
  const group = groups.group(groupId)!;
  const members = groups.members(groupId).map((m) => {
    const row = db
      .prepare('SELECT email, interests, visited_place_ids FROM users WHERE id = ?')
      .get(m.userId) as { email: string; interests: string; visited_place_ids: string };
    return {
      userId: String(m.userId),
      name: m.name,
      email: row.email,
      interests: JSON.parse(row.interests) as string[],
      visitedPlaceIds: JSON.parse(row.visited_place_ids) as string[],
      amountVnd: null,
      capVnd: m.capVnd,
    };
  });
  return {
    userId: String(userId),
    groupId: String(groupId),
    members,
    groupTotalVnd: group.totalVnd,
    data,
    weather,
    searchPlaces: (filters) => searchPlaces(data, filters),
  };
}
