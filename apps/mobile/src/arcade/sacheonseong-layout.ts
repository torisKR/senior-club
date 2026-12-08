export const TILE_WIDTH = 50;
export const TILE_HEIGHT = 64;
export const TILE_GAP = 4;
export const TILE_PATH_GUTTER = 18;
export const BOARD_BORDER_WIDTH = 4;
const TILE_MIN_WIDTH = 44;

type CellPoint = { row: number; col: number };

export function sacheonseongBoardLayout(cols: number, viewportWidth: number, keepFullSize: boolean) {
  const frameWidth = 2 * (TILE_PATH_GUTTER + BOARD_BORDER_WIDTH) + (cols - 1) * TILE_GAP;
  const fittedWidth = Math.floor((viewportWidth - frameWidth) / cols);
  const tileWidth = keepFullSize ? TILE_WIDTH : Math.max(TILE_MIN_WIDTH, Math.min(TILE_WIDTH, fittedWidth));
  return { tileWidth, scrollable: frameWidth + tileWidth * cols > viewportWidth };
}

function tileCenter(index: number, size: number) {
  return TILE_PATH_GUTTER + index * (size + TILE_GAP) + size / 2;
}

export function sacheonseongTileCenter({ row, col }: CellPoint, tileWidth: number) {
  return { left: tileCenter(col, tileWidth), top: tileCenter(row, TILE_HEIGHT) };
}

/** Map the pathfinder's padded border cells to the visible gutter around the grid. */
export function sacheonseongPathSegments(path: readonly CellPoint[], rows: number, cols: number, tileWidth = TILE_WIDTH) {
  const x = (col: number) => col < 0 ? TILE_PATH_GUTTER / 2
    : col >= cols ? TILE_PATH_GUTTER + cols * tileWidth + (cols - 1) * TILE_GAP + TILE_PATH_GUTTER / 2
      : tileCenter(col, tileWidth);
  const y = (row: number) => row < 0 ? TILE_PATH_GUTTER / 2
    : row >= rows ? TILE_PATH_GUTTER + rows * TILE_HEIGHT + (rows - 1) * TILE_GAP + TILE_PATH_GUTTER / 2
      : tileCenter(row, TILE_HEIGHT);
  return path.slice(1).map((point, index) => {
    const previous = path[index];
    const x1 = x(previous.col), x2 = x(point.col), y1 = y(previous.row), y2 = y(point.row);
    return {
      left: Math.min(x1, x2) - 3,
      top: Math.min(y1, y2) - 3,
      width: Math.abs(x2 - x1) + 6,
      height: Math.abs(y2 - y1) + 6,
    };
  });
}
