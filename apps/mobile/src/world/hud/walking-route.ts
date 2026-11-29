import type { MapDef } from '../maps/map-types';
import { isWalkable } from '../maps/tiles';

interface TilePoint { x: number; y: number }

const STEPS = [
  { dx: 1, dy: 0, label: '동쪽' },
  { dx: 0, dy: 1, label: '남쪽' },
  { dx: -1, dy: 0, label: '서쪽' },
  { dx: 0, dy: -1, label: '북쪽' },
];

export function walkingRoute(map: MapDef, from: TilePoint, to: TilePoint): TilePoint[] {
  if (!isWalkable(map, from.x, from.y) || !isWalkable(map, to.x, to.y)) return [];
  const key = ({ x, y }: TilePoint) => `${x},${y}`;
  const queue = [from];
  const parents = new Map<string, TilePoint | null>([[key(from), null]]);
  for (const point of queue) {
    if (point.x === to.x && point.y === to.y) {
      const path = [point];
      for (let parent = parents.get(key(point)); parent; parent = parents.get(key(parent))) path.push(parent);
      return path.reverse();
    }
    for (const { dx, dy } of STEPS) {
      const next = { x: point.x + dx, y: point.y + dy };
      if (parents.has(key(next)) || !isWalkable(map, next.x, next.y)) continue;
      parents.set(key(next), point);
      queue.push(next);
    }
  }
  return [];
}

export function walkingDirection(path: readonly TilePoint[]): string {
  const [first, second] = path;
  if (!first) return '걸어갈 수 있는 길을 찾지 못했어요.';
  if (!second) return '입구에 도착했어요.';
  const step = STEPS.find(({ dx, dy }) => dx === second.x - first.x && dy === second.y - first.y);
  if (!step) return '걸어갈 수 있는 길을 찾지 못했어요.';
  let count = 1;
  while (count + 1 < path.length && path[count + 1].x - path[count].x === step.dx && path[count + 1].y - path[count].y === step.dy) count += 1;
  return `${step.label}으로 ${count}칸 가세요 · 남은 길 ${path.length - 1}칸`;
}
