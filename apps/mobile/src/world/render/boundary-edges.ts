import type { MapDef } from '../maps/map-types';
import { mapHeight, mapWidth, tileAt } from '../maps/tiles';
import { isOpen, type PassGrid } from '../movement/motion';

export type BoundaryMaterial = 'water' | 'wall' | 'stone' | 'plants' | 'soil' | 'obstacle';

export interface BoundaryEdge {
  x: number;
  y: number;
  length: number;
  height: number;
  onLightGround: boolean;
  top: BoundaryMaterial | null;
  bottom: BoundaryMaterial | null;
  left: BoundaryMaterial | null;
  right: BoundaryMaterial | null;
}

const outsideMap = (map: MapDef, x: number, y: number) =>
  x < 0 || y < 0 || x >= mapWidth(map) || y >= mapHeight(map);

export function boundaryMaterialAt(map: MapDef, x: number, y: number): BoundaryMaterial {
  if (outsideMap(map, x, y)) return 'stone';
  switch (tileAt(map, x, y).type) {
    case 'water': return 'water';
    case 'building': return 'wall';
    case 'fence':
    case 'rock': return 'stone';
    case 'tree':
    case 'bush':
    case 'flower': return 'plants';
    case 'farm': return 'soil';
    default: return 'obstacle';
  }
}

export function boundaryNameAt(map: MapDef, x: number, y: number): string {
  if (outsideMap(map, x, y)) return '마을 가장자리';
  const tile = tileAt(map, x, y);
  const name = tile.name ?? '장애물';
  return tile.type === 'building' ? `${name} 벽` : name;
}

/** 충돌 격자와 같은 경계를 쓰며, 직선 경계는 이어서 하나의 뷰로 그립니다. */
export function boundaryEdges(
  grid: PassGrid, cx: number, cy: number, chunkSize: number,
  materialAt: (x: number, y: number) => BoundaryMaterial = () => 'obstacle',
  isLightGround: (x: number, y: number) => boolean = () => false,
): BoundaryEdge[] {
  const edges: BoundaryEdge[] = [];
  const verticalRuns = new Map<number, BoundaryEdge>();
  const endX = Math.min(grid.width, (cx + 1) * chunkSize);
  const endY = Math.min(grid.height, (cy + 1) * chunkSize);
  const blockedBy = (x: number, y: number) => isOpen(grid, x, y) ? null : materialAt(x, y);
  for (let y = cy * chunkSize; y < endY; y += 1) {
    for (let x = cx * chunkSize; x < endX; x += 1) {
      if (!isOpen(grid, x, y)) continue;
      const top = blockedBy(x, y - 1);
      const bottom = blockedBy(x, y + 1);
      const left = blockedBy(x - 1, y);
      const right = blockedBy(x + 1, y);
      if (!top && !bottom && !left && !right) continue;
      const onLightGround = isLightGround(x, y);
      const previous = edges[edges.length - 1];
      if (!left && !right && previous && !previous.left && !previous.right &&
          previous.y === y && previous.x + previous.length === x && previous.top === top && previous.bottom === bottom &&
          previous.onLightGround === onLightGround) {
        previous.length += 1;
        continue;
      }

      const above = verticalRuns.get(x);
      if (!top && !bottom && above && above.y + above.height === y &&
          above.left === left && above.right === right && above.onLightGround === onLightGround) {
        above.height += 1;
        continue;
      }

      const edge = { x, y, length: 1, height: 1, onLightGround, top, bottom, left, right };
      edges.push(edge);
      if (!top && !bottom) verticalRuns.set(x, edge);
    }
  }
  return edges;
}
