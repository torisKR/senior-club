import type { LetterActivity } from '@/rpg/slow-letter';

import { getMap, type MapId } from '../maps';
import type { TilePoint } from './walking-route';
import { walkingDestinations, type WalkingGoal } from './walking-destinations';

const activityDestination = { walk: 'bench', fishing: 'fishing', garden: 'garden' } as const;
export const LETTER_WALK_ACTION = 'slow-letter-walk';

export function letterWalkingGoal(activity: LetterActivity | 'home', mapId: MapId): WalkingGoal | null {
  const id = activity === 'home' ? 'home' : activityDestination[activity];
  const start = activity === 'garden' || activity === 'home' ? 'field' : mapId;
  for (const target of new Set<MapId>([start, 'field'])) {
    const destination = walkingDestinations(getMap(target)).find((item) => item.id === id);
    if (destination) return { mapId: target, destination: activity === 'walk'
      ? { ...destination, actionIds: [LETTER_WALK_ACTION] }
      : destination };
  }
  return null;
}

export function canRecordLetterWalk(mapId: MapId, point: TilePoint): boolean {
  const goal = letterWalkingGoal('walk', mapId);
  return goal?.mapId === mapId && goal.destination.tiles.some(({ x, y }) => x === point.x && y === point.y);
}
