import { FARM_PLOTS } from '@/rpg/rpg-logic';

import { PHOTO_SPOTS, photoSpotAt, type PhotoSpot } from '../explore';
import { getMap, MAP_REGIONS, regionName } from '../maps';
import type { MapDef, MapId } from '../maps/map-types';
import { isWalkable, tileAt } from '../maps/tiles';
import { fishingMarkers } from '../play/fishing-spots';
import { adjacentTiles, type TilePoint } from './walking-route';

export interface WalkingDestination {
  id: string;
  name: string;
  tiles: readonly TilePoint[];
  /** 도착했을 때 이 목적지에 해당하는 행동. 지역 안내에는 없습니다. */
  actionIds?: readonly string[];
}

export interface WalkingGoal {
  mapId: MapId;
  destination: WalkingDestination;
}

export interface MapDestination extends WalkingDestination {
  category: 'place' | 'activity' | 'photo';
}

const destinationCache = new WeakMap<MapDef, readonly MapDestination[]>();

/** 채집물 좌표 대신 지도에 적힌 지역의 중심부로 안내합니다. */
export function forageAreaDestination(map: MapDef, region: string): WalkingDestination | null {
  const center = MAP_REGIONS[map.id].find(({ name }) => name === region);
  if (!center) return null;
  const tiles: TilePoint[] = [];
  for (let dy = -3; dy <= 3; dy += 1) {
    for (let dx = -3; dx <= 3; dx += 1) {
      if (Math.abs(dx) + Math.abs(dy) > 3) continue;
      const x = center.x + dx;
      const y = center.y + dy;
      const sandy = map.id !== 'seaside' || tileAt(map, x, y).variant === 'sand';
      if (sandy && regionName(map.id, x, y) === region && isWalkable(map, x, y)) tiles.push({ x, y });
    }
  }
  if (!tiles.length) return null;
  return { id: `forage-area-${region}`, name: map.id === 'seaside' ? '바닷가 모래밭' : region, tiles };
}

export function gardenDestination(plots: readonly TilePoint[]): WalkingDestination {
  return { id: 'garden', name: '내 텃밭', tiles: plots.flatMap(adjacentTiles), actionIds: plots.map(gardenActionId) };
}

export function gardenActionId({ x, y }: TilePoint): string {
  return `garden-${x}-${y}`;
}

export function photoWalkingGoal(spot: PhotoSpot): WalkingGoal | null {
  const destination = walkingDestinations(getMap(spot.mapId)).find(({ id }) => id === `photo-${spot.id}`);
  return destination ? { mapId: spot.mapId, destination } : null;
}

export function walkingDestinations(map: MapDef): readonly MapDestination[] {
  const cached = destinationCache.get(map);
  if (cached) return cached;
  const destinations: MapDestination[] = [];
  const add = (category: MapDestination['category'], id: string, name: string, candidates: readonly TilePoint[], actionIds: readonly string[] = [id]) => {
    const tiles = candidates.filter(({ x, y }) => isWalkable(map, x, y));
    if (tiles.length) destinations.push({ category, id, name, tiles, actionIds });
  };

  for (const building of map.buildings) {
    if (building.facilityRoute || building.busStop || building.id === 'pavilion') {
      const rest = building.id === 'pavilion';
      add(rest ? 'activity' : 'place', building.id, building.name, [building.door], rest ? ['rest'] : [building.id]);
    }
  }
  if (map.id === 'field') {
    const garden = gardenDestination(FARM_PLOTS);
    add('activity', garden.id, garden.name, garden.tiles, garden.actionIds);
  }

  const benches: TilePoint[] = [];
  map.layout.forEach((row, y) => {
    [...row].forEach((symbol, x) => {
      if (symbol === 'b' && tileAt(map, x, y).type === 'bench' && regionName(map.id, x, y) !== '뒷골목 쉼터') {
        benches.push({ x, y });
      }
    });
  });
  const { docks, shore } = fishingMarkers(map);
  add('activity', 'fishing', '낚시 자리', [...docks, ...shore]);
  add('activity', 'bench', '쉼터 벤치', benches.flatMap(adjacentTiles), ['rest']);

  for (const spot of PHOTO_SPOTS) {
    if (spot.mapId !== map.id) continue;
    const tiles = [spot, ...adjacentTiles(spot)].filter(({ x, y }) => photoSpotAt(map.id, x, y)?.id === spot.id);
    add('photo', `photo-${spot.id}`, `${spot.name} (사진)`, tiles);
  }
  destinationCache.set(map, destinations);
  return destinations;
}
