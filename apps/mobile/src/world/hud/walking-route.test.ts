import { describe, expect, it } from 'vitest';

import { getMap } from '../maps';
import { isWalkable } from '../maps/tiles';
import { walkingDirection, walkingRoute } from './walking-route';

describe('제기차기 좌판 길 안내', () => {
  const map = getMap('market');
  const door = map.buildings.find((building) => building.facilityRoute === '/jegi')!.door;

  it('follows the market collision map from the bus for 37 adjacent steps', () => {
    const route = walkingRoute(map, map.arrival, door);
    expect(route).toHaveLength(38);
    expect(route[0]).toEqual(map.arrival);
    expect(route.at(-1)).toEqual(door);
    expect(walkingDirection(route)).toMatch(/남은 길 37칸/);
    expect(route.every(({ x, y }, index) => isWalkable(map, x, y) &&
      (!index || Math.abs(x - route[index - 1].x) + Math.abs(y - route[index - 1].y) === 1))).toBe(true);
    expect(route.some(({ x }) => x === 20)).toBe(true);
  });

  it('recalculates from another walkable tile and describes arrival or a missing route', () => {
    const offRoute = { x: 5, y: 5 };
    expect(walkingRoute(map, offRoute, door)[0]).toEqual(offRoute);
    expect(walkingDirection(walkingRoute(map, door, door))).toBe('입구에 도착했어요.');
    expect(walkingDirection(walkingRoute(map, { x: -1, y: 0 }, door))).toContain('찾지 못했어요');
  });
});
