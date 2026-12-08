import { describe, expect, it } from 'vitest';

import { todayKey } from '@/rpg/daily-reset';
import { FARM_PLOTS } from '@/rpg/rpg-logic';

import { DEX, forageSpawns } from '../explore';
import { CROPS, createLife, plantCrop } from '../life';
import { getMap, MAP_IDS } from '../maps';
import { isWalkable, tileAt } from '../maps/tiles';
import { discoveryGuide } from './discovery-goal';
import { routeCorners } from './minimap-runs';
import { gardenActionId, walkingDestinations } from './walking-destinations';
import { adjacentTiles, walkingDirection, walkingDistancesFrom, walkingRoute, walkingRoutesTo } from './walking-route';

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

describe('도감의 다음 발견 안내', () => {
  const now = new Date(2026, 10, 29, 12).getTime();

  it('suggests a harvest ready now and guides to the matching crop action', () => {
    const life = plantCrop(createLife(), 0, 'lettuce', now - CROPS.lettuce.growMs)!;
    const next = discoveryGuide({ life, mapId: 'field', player: getMap('field').arrival, nowMs: now });
    expect(next?.hint).toContain('수확');
    expect(next?.goal).toMatchObject({ mapId: 'field', destination: { id: 'garden', actionIds: [gardenActionId(FARM_PLOTS[0])] } });
  });

  it('guides to a local sandy area with a new find and skips it once picked', () => {
    const map = getMap('seaside');
    const day = todayKey(new Date(now));
    const life = {
      ...createLife(),
      discovered: DEX.filter(({ id }) => id !== 'scallop_shell' && id !== 'goby').map(({ id }) => id),
    };
    const beach = discoveryGuide({ life, mapId: 'seaside', player: map.arrival, nowMs: now })?.goal;
    expect(beach?.destination.name).toBe('바닷가 모래밭');
    expect(beach?.destination.actionIds).toBeUndefined();
    expect(beach?.destination.tiles.every(({ x, y }) => tileAt(map, x, y).variant === 'sand')).toBe(true);
    const keys = forageSpawns(map, day).map((spot) => `seaside:${spot.key}`);
    const after = { ...life, foraged: { day, keys } };
    expect(discoveryGuide({ life: after, mapId: 'seaside', player: map.arrival, nowMs: now })?.goal)
      .toMatchObject({ mapId: 'seaside', destination: { id: 'fishing' } });
  });

  it('offers another village when the only missing find is on its beach', () => {
    const life = { ...createLife(), discovered: DEX.filter(({ id }) => id !== 'scallop_shell').map(({ id }) => id) };
    expect(discoveryGuide({ life, mapId: 'field', player: getMap('field').arrival, nowMs: now })?.goal)
      .toMatchObject({ mapId: 'seaside', destination: { name: '바닷가 모래밭' } });
    expect(discoveryGuide({ life, mapId: 'field', player: { x: -1, y: 0 }, nowMs: now })).toBeNull();
  });
});

describe('마을 생활 목적지 길 안내', () => {
  it('keeps only the corners and endpoints of a route drawn on the small map', () => {
    const path = [{ x: 2, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 }, { x: 0, y: 2 }];
    expect(routeCorners(path)).toEqual([path[0], path[2], path[4]]);
    expect(routeCorners(path.slice(0, 1))).toEqual([path[0]]);
    expect(routeCorners([])).toEqual([]);
  });
  it('chooses a reachable destination when the geometrically closer tile is behind a closed wall', () => {
    const map = { ...getMap('field'), buildings: [], layout: ['..#.', '..#.', '..#.'] };
    const from = { x: 1, y: 1 };
    const unreachable = { x: 3, y: 1 };
    const reachable = { x: 0, y: 2 };
    const routeFrom = walkingRoutesTo(map, [unreachable, reachable]);
    expect(routeFrom(from)).toEqual([from, { x: 1, y: 2 }, reachable]);
    expect(routeFrom(reachable)).toEqual([reachable]);
    expect(routeFrom({ x: 2, y: 1 })).toEqual([]);
    const distance = walkingDistancesFrom(map, from);
    expect(distance(unreachable)).toBe(Infinity);
    expect(distance(reachable)).toBe(2);
  });

  it('offers only destinations with a walkable arrival tile reachable from the bus', () => {
    for (const mapId of MAP_IDS) {
      const map = getMap(mapId);
      for (const destination of walkingDestinations(map)) {
        const route = walkingRoutesTo(map, destination.tiles)(map.arrival);
        expect(destination.tiles, destination.name).toContainEqual(route.at(-1));
        expect(route.every(({ x, y }) => isWalkable(map, x, y)), destination.name).toBe(true);
      }
    }
  });

  it('routes to a tile beside the garden where the activity is available', () => {
    const map = getMap('field');
    const garden = walkingDestinations(map).find(({ id }) => id === 'garden');
    const end = walkingRoutesTo(map, garden?.tiles ?? [])(map.arrival).at(-1);
    expect(end).toBeDefined();
    expect(end && adjacentTiles(end).some(({ x, y }) => tileAt(map, x, y).type === 'farm')).toBe(true);
  });
});
