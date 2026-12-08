import { describe, expect, it } from 'vitest';

import { MAPS } from '../maps';
import { buildPassGrid, mapHeight, mapWidth } from '../maps/tiles';
import { CHUNK_TILES, isOpen } from '../movement/motion';
import { boundaryEdges, boundaryMaterialAt, boundaryNameAt, type BoundaryMaterial } from './boundary-edges';

describe('boundary edges', () => {
  it('marks exactly the blocked neighbours of every walkable tile, including chunk and map edges', () => {
    for (const map of Object.values(MAPS)) {
      const grid = { cells: buildPassGrid(map), width: mapWidth(map), height: mapHeight(map) };
      const drawn = new Map<string, boolean[]>();
      for (let cy = 0; cy < Math.ceil(grid.height / CHUNK_TILES); cy += 1) {
        for (let cx = 0; cx < Math.ceil(grid.width / CHUNK_TILES); cx += 1) {
          for (const edge of boundaryEdges(grid, cx, cy, CHUNK_TILES)) {
            for (let y = edge.y; y < edge.y + edge.height; y += 1) {
              for (let x = edge.x; x < edge.x + edge.length; x += 1) {
                expect(drawn.has(`${x},${y}`)).toBe(false);
                drawn.set(`${x},${y}`, [edge.top, edge.bottom, edge.left, edge.right].map(Boolean));
              }
            }
          }
        }
      }
      for (let y = 0; y < grid.height; y += 1) for (let x = 0; x < grid.width; x += 1) {
        if (!isOpen(grid, x, y)) continue;
        const expected = [!isOpen(grid, x, y - 1), !isOpen(grid, x, y + 1), !isOpen(grid, x - 1, y), !isOpen(grid, x + 1, y)];
        expect(drawn.get(`${x},${y}`) ?? [false, false, false, false], `${map.id}:${x},${y}`).toEqual(expected);
      }
    }
  });

  it('combines a straight shoreline without merging its corners', () => {
    const grid = { width: 6, height: 3, cells: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] };
    const shoreline = boundaryEdges(grid, 0, 0, 8).filter((edge) => edge.y === 1);
    expect(shoreline.map((edge) => edge.length)).toEqual([1, 4, 1]);
    expect(shoreline.every((edge) => edge.top)).toBe(true);
  });

  it('marks water only on blocked sides and keeps mixed shore and wall segments distinct', () => {
    const grid = { width: 6, height: 3, cells: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] };
    const edges = boundaryEdges(grid, 0, 0, 8, (x, y) => y === 0 && x < 3 ? 'water' : 'wall').filter((edge) => edge.y === 1);
    const top = new Map<number, BoundaryMaterial | null>();
    for (const edge of edges) for (let x = edge.x; x < edge.x + edge.length; x += 1) top.set(x, edge.top);
    expect([...top.values()]).toEqual(['water', 'water', 'water', 'wall', 'wall', 'wall']);
    expect(edges.every((edge) => edge.bottom !== 'water' && edge.left !== 'water' && edge.right !== 'water')).toBe(true);
    expect(edges.some((edge) => edge.x === 1 && edge.length === 2)).toBe(true);
    expect(edges.some((edge) => edge.x === 3 && edge.length === 2)).toBe(true);
  });

  it('keeps the dark and pale parts of the same edge separate', () => {
    const grid = { width: 6, height: 3, cells: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1] };
    const top = boundaryEdges(grid, 0, 0, 8, () => 'plants', (x) => x < 3).filter((edge) => edge.y === 1);
    expect(top.map(({ x, length, onLightGround }) => [x, length, onLightGround]))
      .toEqual([[0, 1, true], [1, 2, true], [3, 2, false], [5, 1, false]]);
  });

  it('combines vertical shoreline runs without covering a gap where the player can pass', () => {
    const grid = {
      width: 3, height: 8,
      cells: [
        0, 1, 1,
        0, 1, 1,
        0, 1, 1,
        1, 1, 1,
        0, 1, 1,
        0, 1, 1,
        0, 1, 1,
        0, 1, 1,
      ],
    };
    const edges = boundaryEdges(grid, 0, 0, 8, (x) => x === 0 ? 'water' : 'stone');
    expect(edges.filter((edge) => edge.x === 1 && edge.left === 'water').map(({ y, height }) => [y, height]))
      .toEqual([[0, 1], [1, 2], [4, 3], [7, 1]]);
  });

  it('classifies the boundary using the actual tile and keeps the approach to the house door open', () => {
    const map = MAPS.field;
    const home = map.buildings.find(({ id }) => id === 'home')!;
    const { x, y } = home.door;
    const grid = { cells: buildPassGrid(map), width: mapWidth(map), height: mapHeight(map) };
    const list = boundaryEdges(grid, Math.floor(x / CHUNK_TILES), Math.floor(y / CHUNK_TILES), CHUNK_TILES,
      (column, row) => boundaryMaterialAt(map, column, row));
    const door = list.find((edge) => edge.x <= x && x < edge.x + edge.length && edge.y <= y && y < edge.y + edge.height);
    expect(door?.top).toBe('wall');
    expect(door?.bottom).toBeNull();
    expect(boundaryNameAt(map, home.x, home.y)).toBe(`${home.name} 벽`);
    expect(boundaryMaterialAt(map, 0, 0)).toBe('plants');
    expect(boundaryNameAt(map, 0, 0)).toBe('소나무');
    expect(boundaryNameAt(map, -1, 0)).toBe('마을 가장자리');
  });
});
