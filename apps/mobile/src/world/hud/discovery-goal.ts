import { todayKey } from '@/rpg/daily-reset';
import { FARM_PLOTS } from '@/rpg/rpg-logic';

import { forageSpawns } from '../explore';
import { withObjectParticle } from '../josa';
import { CROP_IDS, cropStage, FISHING_WATER_NAMES, fishInWater, hasDiscovered, isForaged, type LifeState } from '../life';
import { busDestinations, getMap, regionName, type MapId } from '../maps';
import { fishingWaterForMap } from '../play/fishing';
import { forageAreaDestination, gardenDestination, walkingDestinations, type WalkingDestination, type WalkingGoal } from './walking-destinations';
import { walkingDistancesFrom, type TilePoint } from './walking-route';

interface DiscoveryGuide {
  goal: WalkingGoal;
  hint: string;
}

/** 현재 마을부터 둘러보고, 갈 수 있는 구역만 안내합니다. */
export function discoveryGuide({ life, mapId: currentMapId, player, nowMs }: {
  life: LifeState;
  mapId: MapId;
  player: TilePoint;
  nowMs: number;
}): DiscoveryGuide | null {
  const map = getMap(currentMapId);
  const localDistance = walkingDistancesFrom(map, player);
  const canTakeBus = map.buildings.some((building) => building.busStop && Number.isFinite(localDistance(building.door)));
  const maps = canTakeBus ? [map, ...busDestinations(currentMapId)] : [map];
  const day = todayKey(new Date(nowMs));
  const plots = FARM_PLOTS.flatMap((tile, index) => {
    const plot = life.garden[index];
    return plot ? [{ tile, plot }] : [];
  });
  const undiscoveredCrop = CROP_IDS.some((id) => !hasDiscovered(life, id));
  const growing = plots.filter(({ plot }) => plot.cropId && !hasDiscovered(life, plot.cropId));
  const ripe = growing.filter(({ plot }) => cropStage(plot, nowMs) === 2);
  const empty = plots.filter(({ plot }) => plot.cropId === null);

  for (const candidate of maps) {
    const mapId = candidate.id;
    const distance = candidate === map ? localDistance : walkingDistancesFrom(candidate, candidate.arrival);
    const stepsTo = ({ tiles }: WalkingDestination) => Math.min(...tiles.map(distance));
    if (mapId === 'field' && ripe.length > 0) {
      const destination = gardenDestination(ripe.map(({ tile }) => tile));
      if (Number.isFinite(stepsTo(destination))) return {
        goal: { mapId, destination },
        hint: '도감에 처음 넣을 작물이 수확을 기다리고 있어요.',
      };
    }

    const regions = new Set<string>();
    for (const spot of forageSpawns(candidate, day)) {
      if (hasDiscovered(life, spot.itemId) || isForaged(life, day, `${mapId}:${spot.key}`) || !Number.isFinite(distance(spot))) continue;
      regions.add(regionName(mapId, spot.x, spot.y));
    }
    let nearest: WalkingDestination | null = null;
    let fewestSteps = Infinity;
    for (const region of regions) {
      const destination = forageAreaDestination(candidate, region);
      if (!destination) continue;
      const steps = stepsTo(destination);
      if (steps >= fewestSteps) continue;
      nearest = destination;
      fewestSteps = steps;
    }
    if (nearest) return {
      goal: { mapId, destination: nearest },
      hint: `${withObjectParticle(nearest.name)} 둘러보면 아직 기록하지 못한 채집물을 만날 수 있어요.`,
    };

    const water = fishingWaterForMap(mapId);
    if (fishInWater(water).some(({ id }) => !hasDiscovered(life, id))) {
      const destination = walkingDestinations(candidate).find(({ id }) => id === 'fishing');
      if (destination && Number.isFinite(stepsTo(destination))) return {
        goal: { mapId, destination },
        hint: `${FISHING_WATER_NAMES[water]}에서 아직 기록하지 못한 물고기를 만날 수 있어요.`,
      };
    }

    if (mapId === 'field' && undiscoveredCrop) {
      const tending = growing.filter(({ plot }) => plot.wateredDay !== day);
      const tasks = tending.length ? tending : empty;
      const destination = gardenDestination(tasks.map(({ tile }) => tile));
      if (Number.isFinite(stepsTo(destination))) return {
        goal: { mapId, destination },
        hint: tending.length ? '도감에 처음 넣을 작물이 물을 기다려요.' : '빈 밭에 아직 수확해 보지 않은 씨앗을 심어 보세요.',
      };
    }
  }
  return null;
}
