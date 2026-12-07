import {
  AutoMappingLevel,
  CellCoordinate,
  CellIcon,
  CellIconKind,
  CellRect,
  CellState,
  EdgeCoordinate,
  EdgeEditIntent,
  EdgeIcon,
  EdgeIconKind,
  EdgeState,
  EditTool,
  Facing,
  FloorState,
  FloorStats,
  GridDimensions,
  PlayerState,
} from '../types/map';

const UNKNOWN_CELL: CellState = 'unknown';
const UNKNOWN_EDGE: EdgeState = 'unknown';

type CellBounds = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
};

export function createEmptyFloorState(
  id: string,
  name: string,
  dimensions: GridDimensions,
): FloorState {
  return {
    id,
    name,
    edgeWrapEnabled: false,
    darkZones: [],
    width: dimensions.width,
    height: dimensions.height,
    player: {
      x: Math.floor(dimensions.width / 2),
      y: Math.floor(dimensions.height / 2),
      facing: 'north',
    },
    cells: createMatrix(dimensions.height, dimensions.width, UNKNOWN_CELL),
    // WHY: 壁はセル内部ではなく境界線に乗るため、水平・垂直を別配列で持つ。
    hEdges: createMatrix(dimensions.height + 1, dimensions.width, UNKNOWN_EDGE),
    vEdges: createMatrix(dimensions.height, dimensions.width + 1, UNKNOWN_EDGE),
    cellIcons: [],
    edgeIcons: [],
  };
}

export function createExploreSeedFloorState(
  id: string,
  name: string,
  dimensions: GridDimensions,
  autoMapping: AutoMappingLevel,
): FloorState {
  let floor = createEmptyFloorState(id, name, dimensions);
  const start = {
    x: floor.player.x,
    y: floor.player.y,
  };

  floor = updateFloorCellState(floor, start, 'floor');

  if (autoMapping !== 'off') {
    floor = applyBasicAutoMapping(floor, start);
  }

  return floor;
}

export function expandFloorGrid(
  floor: FloorState,
  expansion: {
    left?: number;
    up?: number;
    right?: number;
    down?: number;
  },
): FloorState {
  const left = Math.max(0, Math.floor(expansion.left ?? 0));
  const up = Math.max(0, Math.floor(expansion.up ?? 0));
  const right = Math.max(0, Math.floor(expansion.right ?? 0));
  const down = Math.max(0, Math.floor(expansion.down ?? 0));

  if (left === 0 && up === 0 && right === 0 && down === 0) {
    return floor;
  }

  const width = floor.width + left + right;
  const height = floor.height + up + down;

  return {
    ...floor,
    width,
    height,
    cells: [
      ...Array.from({ length: up }, () => createRow(width, UNKNOWN_CELL)),
      ...floor.cells.map((row) => [
        ...createRow(left, UNKNOWN_CELL),
        ...row,
        ...createRow(right, UNKNOWN_CELL),
      ]),
      ...Array.from({ length: down }, () => createRow(width, UNKNOWN_CELL)),
    ],
    // WHY: 上 / 左方向拡張では既存セルが新しい座標系へ平行移動するため、境界線とアイコンも同量だけずらして整合を保つ。
    hEdges: [
      ...Array.from({ length: up }, () => createRow(width, UNKNOWN_EDGE)),
      ...floor.hEdges.map((row) => [
        ...createRow(left, UNKNOWN_EDGE),
        ...row,
        ...createRow(right, UNKNOWN_EDGE),
      ]),
      ...Array.from({ length: down }, () => createRow(width, UNKNOWN_EDGE)),
    ],
    vEdges: [
      ...Array.from({ length: up }, () => createRow(width + 1, UNKNOWN_EDGE)),
      ...floor.vEdges.map((row) => [
        ...createRow(left, UNKNOWN_EDGE),
        ...row,
        ...createRow(right, UNKNOWN_EDGE),
      ]),
      ...Array.from({ length: down }, () => createRow(width + 1, UNKNOWN_EDGE)),
    ],
    player: {
      ...floor.player,
      x: floor.player.x + left,
      y: floor.player.y + up,
    },
    darkZones: (floor.darkZones ?? []).map(({ x, y }) => ({ x: x + left, y: y + up })),
    cellIcons: floor.cellIcons.map((icon) => {
      const position = {
        x: icon.position.x + left,
        y: icon.position.y + up,
      };

      return {
        ...icon,
        id: createCellIconId(icon.kind, position),
        position,
      };
    }),
    edgeIcons: floor.edgeIcons.map((icon) => {
      const edge = {
        ...icon.edge,
        x: icon.edge.x + left,
        y: icon.edge.y + up,
      };

      return {
        ...icon,
        id: createEdgeIconId(icon.kind, edge),
        edge,
      };
    }),
  };
}

export function trimFloorGridToContent(floor: FloorState): FloorState {
  let bounds: CellBounds | null = null;

  if (isCellInBounds(floor, floor.player)) {
    bounds = includeCellInBounds(bounds, floor.player);
  }

  for (let y = 0; y < floor.height; y += 1) {
    for (let x = 0; x < floor.width; x += 1) {
      if (floor.cells[y][x] === 'floor') {
        bounds = includeCellInBounds(bounds, { x, y });
      }
    }
  }

  for (let y = 0; y < floor.hEdges.length; y += 1) {
    for (let x = 0; x < floor.hEdges[y].length; x += 1) {
      if (floor.hEdges[y][x] !== 'unknown') {
        bounds = includeEdgeAdjacentCellsInBounds(bounds, floor, {
          axis: 'horizontal',
          x,
          y,
        });
      }
    }
  }

  for (let y = 0; y < floor.vEdges.length; y += 1) {
    for (let x = 0; x < floor.vEdges[y].length; x += 1) {
      if (floor.vEdges[y][x] !== 'unknown') {
        bounds = includeEdgeAdjacentCellsInBounds(bounds, floor, {
          axis: 'vertical',
          x,
          y,
        });
      }
    }
  }

  for (const icon of floor.cellIcons) {
    if (isCellInBounds(floor, icon.position)) {
      bounds = includeCellInBounds(bounds, icon.position);
    }
  }

  for (const coordinate of floor.darkZones ?? []) {
    if (isCellInBounds(floor, coordinate)) {
      bounds = includeCellInBounds(bounds, coordinate);
    }
  }

  for (const icon of floor.edgeIcons) {
    bounds = includeEdgeAdjacentCellsInBounds(bounds, floor, icon.edge);
  }

  if (!bounds) {
    return floor;
  }

  const width = bounds.maxX - bounds.minX + 1;
  const height = bounds.maxY - bounds.minY + 1;

  if (bounds.minX === 0 && bounds.minY === 0 && width === floor.width && height === floor.height) {
    return floor;
  }

  return {
    ...floor,
    width,
    height,
    cells: floor.cells
      .slice(bounds.minY, bounds.maxY + 1)
      .map((row) => row.slice(bounds.minX, bounds.maxX + 1)),
    // WHY: Edge は Cell 境界にあるため、Cell の bounding box より下端/右端を1本多く残す。
    hEdges: floor.hEdges
      .slice(bounds.minY, bounds.maxY + 2)
      .map((row) => row.slice(bounds.minX, bounds.maxX + 1)),
    vEdges: floor.vEdges
      .slice(bounds.minY, bounds.maxY + 1)
      .map((row) => row.slice(bounds.minX, bounds.maxX + 2)),
    player: {
      ...floor.player,
      x: floor.player.x - bounds.minX,
      y: floor.player.y - bounds.minY,
    },
    darkZones: (floor.darkZones ?? [])
      .filter((coordinate) => isCellInCellBounds(coordinate, bounds))
      .map(({ x, y }) => ({ x: x - bounds.minX, y: y - bounds.minY })),
    cellIcons: floor.cellIcons
      .filter((icon) => isCellInCellBounds(icon.position, bounds))
      .map((icon) => {
        const position = {
          x: icon.position.x - bounds.minX,
          y: icon.position.y - bounds.minY,
        };

        return {
          ...icon,
          id: createCellIconId(icon.kind, position),
          position,
        };
      }),
    edgeIcons: floor.edgeIcons
      .filter((icon) => isEdgeInCellBounds(icon.edge, bounds))
      .map((icon) => {
        const edge = {
          ...icon.edge,
          x: icon.edge.x - bounds.minX,
          y: icon.edge.y - bounds.minY,
        };

        return {
          ...icon,
          id: createEdgeIconId(icon.kind, edge),
          edge,
        };
      }),
  };
}

export function updateFloorCellState(
  floor: FloorState,
  coordinate: CellCoordinate,
  nextState: CellState,
): FloorState {
  if (!isCellInBounds(floor, coordinate)) {
    return floor;
  }

  const cells = floor.cells.map((row, rowIndex) =>
    rowIndex === coordinate.y
      ? row.map((value, columnIndex) => (columnIndex === coordinate.x ? nextState : value))
      : [...row],
  );

  let nextFloor: FloorState = {
    ...floor,
    cells,
  };

  if (nextState === 'unknown') {
    nextFloor = removeCellIconAt(nextFloor, coordinate);
    // NOTE: 床自体を消す場合だけ暗闇も消す。アイコン単体の削除では暗闇を保持する。
    nextFloor.darkZones = (floor.darkZones ?? []).filter((cell) => !isSameCell(cell, coordinate));
  }

  return nextFloor;
}

export function updateFloorEdgeState(
  floor: FloorState,
  coordinate: EdgeCoordinate,
  nextState: EdgeState,
): FloorState {
  if (!isEdgeInBounds(floor, coordinate)) {
    return floor;
  }

  let nextFloor: FloorState;

  if (coordinate.axis === 'horizontal') {
    const hEdges = floor.hEdges.map((row, rowIndex) =>
      rowIndex === coordinate.y
        ? row.map((value, columnIndex) => (columnIndex === coordinate.x ? nextState : value))
        : [...row],
    );

    nextFloor = {
      ...floor,
      hEdges,
    };
  } else {
    const vEdges = floor.vEdges.map((row, rowIndex) =>
      rowIndex === coordinate.y
        ? row.map((value, columnIndex) => (columnIndex === coordinate.x ? nextState : value))
        : [...row],
    );

    nextFloor = {
      ...floor,
      vEdges,
    };
  }

  if (nextState !== 'open') {
    nextFloor = removeEdgeIconsAt(nextFloor, coordinate);
  }

  return nextFloor;
}

export function updateFloorPlayer(
  floor: FloorState,
  patch: Partial<PlayerState>,
): FloorState {
  const nextX = patch.x ?? floor.player.x;
  const nextY = patch.y ?? floor.player.y;

  if (!isCellInBounds(floor, { x: nextX, y: nextY })) {
    return floor;
  }

  return {
    ...floor,
    player: {
      ...floor.player,
      ...patch,
      x: nextX,
      y: nextY,
    },
  };
}

export function updateFloorCellIcons(floor: FloorState, icons: CellIcon[]): FloorState {
  return {
    ...floor,
    cellIcons: icons.filter((icon) => isCellInBounds(floor, icon.position)),
  };
}

export function updateFloorEdgeIcons(floor: FloorState, icons: EdgeIcon[]): FloorState {
  return {
    ...floor,
    edgeIcons: icons.filter((icon) => isEdgeInBounds(floor, icon.edge)),
  };
}

export function movePlayerInExploreMode(
  floor: FloorState,
  facing: Facing,
  autoMapping: AutoMappingLevel,
): FloorState {
  const origin = {
    x: floor.player.x,
    y: floor.player.y,
  };
  const nextPosition = getCoordinateInDirection(origin, facing);
  let nextFloor = updateFloorPlayer(floor, { facing });

  if (!isCellInBounds(nextFloor, nextPosition)) {
    return floor.edgeWrapEnabled
      ? movePlayerAcrossMapEdge(nextFloor, facing, autoMapping)
      : nextFloor;
  }

  nextFloor = updateFloorCellState(nextFloor, origin, 'floor');
  nextFloor = updateFloorCellState(nextFloor, nextPosition, 'floor');
  nextFloor = updateFloorEdgeState(nextFloor, getEdgeBetweenCells(origin, nextPosition), 'open');
  nextFloor = updateFloorPlayer(nextFloor, {
    x: nextPosition.x,
    y: nextPosition.y,
    facing,
  });

  if (autoMapping === 'basic' || autoMapping === 'corridor') {
    nextFloor = applyBasicAutoMapping(nextFloor, nextPosition);
  }

  if (autoMapping === 'corridor') {
    nextFloor = applyCorridorAutoMapping(nextFloor, origin, nextPosition);
  }

  return nextFloor;
}

function movePlayerAcrossMapEdge(
  floor: FloorState,
  facing: Facing,
  autoMapping: AutoMappingLevel,
): FloorState {
  const origin = { x: floor.player.x, y: floor.player.y };
  const exit = getCoordinateInDirection(origin, facing);
  const destination = {
    x: (exit.x + floor.width) % floor.width,
    y: (exit.y + floor.height) % floor.height,
  };
  const vector = getVectorForFacing(facing);
  const entry = {
    x: destination.x - vector.x,
    y: destination.y - vector.y,
  };

  let nextFloor = updateFloorCellState(floor, origin, 'floor');
  nextFloor = updateFloorCellState(nextFloor, destination, 'floor');
  // WHY: 反対端は配列上の隣接セルではないため、両側の外周を開き、途中の境界には触れない。
  nextFloor = updateFloorEdgeState(nextFloor, getEdgeBetweenCells(origin, exit), 'open');
  nextFloor = updateFloorEdgeState(nextFloor, getEdgeBetweenCells(entry, destination), 'open');
  nextFloor = updateFloorPlayer(nextFloor, { ...destination, facing });

  if (autoMapping === 'basic' || autoMapping === 'corridor') {
    nextFloor = applyBasicAutoMapping(nextFloor, destination);
  }

  if (autoMapping === 'corridor') {
    // WHY: 幅・高さが1でも移動軸を保つため、外周の仮想隣接セルを使う。範囲外の辺は既存処理が除外する。
    nextFloor = applyCorridorAutoMapping(nextFloor, origin, exit);
    nextFloor = applyCorridorAutoMapping(nextFloor, entry, destination);
  }

  return nextFloor;
}

export function movePlayerInMapMode(floor: FloorState, facing: Facing): FloorState {
  const origin = {
    x: floor.player.x,
    y: floor.player.y,
  };
  const destination = getCoordinateInDirection(origin, facing);
  const edge = getEdgeBetweenCells(origin, destination);
  let nextFloor = updateFloorPlayer(floor, { facing });

  if (!isCellInBounds(nextFloor, destination)) {
    return nextFloor;
  }

  if (getEdgeState(nextFloor, edge) === 'wall') {
    return nextFloor;
  }

  // WHY: 通路状態は両方向で共有するため、一方通行は境界の絶対方向を別途確認する。
  const oneWayDoor = nextFloor.edgeIcons.find(
    (icon) => icon.kind === 'one-way' && isSameEdge(icon.edge, edge),
  );
  if (oneWayDoor?.kind === 'one-way' && oneWayDoor.direction !== facing) {
    return nextFloor;
  }

  if (nextFloor.cells[destination.y][destination.x] !== 'floor') {
    return nextFloor;
  }

  return updateFloorPlayer(nextFloor, {
    x: destination.x,
    y: destination.y,
  });
}

export function applyForwardEdgeEdit(
  floor: FloorState,
  intent: EdgeEditIntent,
): FloorState {
  return applyEdgeEditIntent(floor, getFrontEdgeCoordinate(floor), intent);
}

export function applyEdgeEditIntent(
  floor: FloorState,
  coordinate: EdgeCoordinate,
  intent: EdgeEditIntent,
): FloorState {
  switch (intent) {
    case 'wall':
      return updateFloorEdgeState(floor, coordinate, 'wall');
    case 'open':
      return removeEdgeIconsAt(updateFloorEdgeState(floor, coordinate, 'open'), coordinate);
    case 'unknown':
      return removeEdgeIconsAt(updateFloorEdgeState(floor, coordinate, 'unknown'), coordinate);
    case 'door':
      return upsertEdgeIconAt(updateFloorEdgeState(floor, coordinate, 'open'), coordinate, 'door');
    case 'closed-door':
      return upsertEdgeIconAt(
        updateFloorEdgeState(floor, coordinate, 'wall'),
        coordinate,
        'closed-door',
      );
  }
}

export function placeCellIconAt(
  floor: FloorState,
  coordinate: CellCoordinate,
  kind: CellIconKind,
): FloorState {
  if (!isCellInBounds(floor, coordinate)) {
    return floor;
  }

  const nextFloor = updateFloorCellState(floor, coordinate, 'floor');

  return {
    ...nextFloor,
    cellIcons: [
      ...nextFloor.cellIcons.filter((icon) => !isSameCell(icon.position, coordinate)),
      {
        id: createCellIconId(kind, coordinate),
        kind,
        position: coordinate,
      },
    ],
  };
}

export function removeCellIconAt(
  floor: FloorState,
  coordinate: CellCoordinate,
): FloorState {
  return {
    ...floor,
    cellIcons: floor.cellIcons.filter((icon) => !isSameCell(icon.position, coordinate)),
  };
}

export function placeSelectedCellIconAtPlayer(
  floor: FloorState,
  kind: CellIconKind,
): FloorState {
  return placeCellIconAt(floor, { x: floor.player.x, y: floor.player.y }, kind);
}

export function placeSelectedCellIconInFront(
  floor: FloorState,
  kind: CellIconKind,
): FloorState {
  return placeCellIconAt(
    floor,
    getCoordinateInDirection(
      {
        x: floor.player.x,
        y: floor.player.y,
      },
      floor.player.facing,
    ),
    kind,
  );
}

export function updateCellIconMessageAt(
  floor: FloorState,
  coordinate: CellCoordinate,
  message: string,
): FloorState {
  let changed = false;
  const normalizedMessage = normalizeCellIconMessage(message);

  const cellIcons = floor.cellIcons.map((icon) => {
    if (!isSameCell(icon.position, coordinate)) {
      return icon;
    }

    const nextIcon = normalizedMessage
      ? { ...icon, message: normalizedMessage }
      : { ...icon, message: undefined };

    if (nextIcon.message === icon.message) {
      return icon;
    }

    changed = true;
    return nextIcon;
  });

  return changed
    ? {
        ...floor,
        cellIcons,
      }
    : floor;
}

function updateFloorDarkZone(
  floor: FloorState,
  coordinate: CellCoordinate,
  enabled: boolean,
): FloorState {
  if (!isCellInBounds(floor, coordinate)) {
    return floor;
  }

  const darkZones = floor.darkZones ?? [];
  if (darkZones.some((cell) => isSameCell(cell, coordinate)) === enabled) {
    return floor;
  }

  const nextFloor = enabled ? updateFloorCellState(floor, coordinate, 'floor') : floor;
  return {
    ...nextFloor,
    darkZones: enabled
      ? [...darkZones, { ...coordinate }]
      : darkZones.filter((cell) => !isSameCell(cell, coordinate)),
  };
}

function placeOneWayDoorAt(
  floor: FloorState,
  coordinate: EdgeCoordinate,
  positive: boolean,
): FloorState {
  if (!isEdgeInBounds(floor, coordinate)) {
    return floor;
  }

  // WHY: 方向はプレイヤーの向きではなく地図に固定し、コピーや座標移動でも反転させない。
  const direction: Facing = coordinate.axis === 'horizontal'
    ? (positive ? 'south' : 'north')
    : (positive ? 'east' : 'west');
  const nextFloor = updateFloorEdgeState(floor, coordinate, 'open');
  return {
    ...nextFloor,
    edgeIcons: [
      ...nextFloor.edgeIcons.filter((icon) => !isSameEdge(icon.edge, coordinate)),
      {
        id: createEdgeIconId('one-way', coordinate),
        kind: 'one-way',
        edge: { ...coordinate },
        direction,
      },
    ],
  };
}

export function applyCanvasPrimaryEdit(
  floor: FloorState,
  tool: EditTool,
  selectedCellIconKind: CellIconKind,
  target:
    | {
        kind: 'cell';
        coordinate: CellCoordinate;
      }
    | {
        kind: 'edge';
        coordinate: EdgeCoordinate;
      },
): FloorState {
  if (target.kind === 'cell') {
    if (tool === 'cell-floor') {
      return updateFloorCellState(floor, target.coordinate, 'floor');
    }

    if (tool === 'cell-unknown') {
      return updateFloorCellState(floor, target.coordinate, 'unknown');
    }

    if (tool === 'cell-dark-zone') {
      return updateFloorDarkZone(floor, target.coordinate, true);
    }

    if (tool === 'cell-icon') {
      return placeCellIconAt(floor, target.coordinate, selectedCellIconKind);
    }

    return floor;
  }

  switch (tool) {
    case 'edge-wall':
      return applyEdgeEditIntent(floor, target.coordinate, 'wall');
    case 'edge-door':
      return applyEdgeEditIntent(floor, target.coordinate, 'door');
    case 'edge-closed-door':
      return applyEdgeEditIntent(floor, target.coordinate, 'closed-door');
    case 'edge-one-way-positive':
    case 'edge-one-way-negative':
      return placeOneWayDoorAt(floor, target.coordinate, tool === 'edge-one-way-positive');
    case 'edge-open':
      return applyEdgeEditIntent(floor, target.coordinate, 'open');
    case 'edge-unknown':
      return applyEdgeEditIntent(floor, target.coordinate, 'unknown');
    default:
      return floor;
  }
}

export function applyEditToolToRect(
  floor: FloorState,
  rect: CellRect,
  tool: EditTool,
  selectedCellIconKind: CellIconKind,
): FloorState {
  const { x, y, width, height } = rect;
  if (
    ![x, y, width, height].every(Number.isInteger) ||
    x < 0 || y < 0 || width <= 0 || height <= 0 ||
    x + width > floor.width || y + height > floor.height
  ) {
    throw new RangeError('Selection must contain whole cells within the floor.');
  }

  let nextFloor = floor;
  // NOTE: 通常配置と同じ置換・削除ルールを使い、アイコンやメッセージの扱いを統一する。
  if (tool.startsWith('cell-')) {
    for (let row = y; row < y + height; row += 1) {
      for (let column = x; column < x + width; column += 1) {
        nextFloor = applyCanvasPrimaryEdit(nextFloor, tool, selectedCellIconKind, {
          kind: 'cell',
          coordinate: { x: column, y: row },
        });
      }
    }
    return nextFloor;
  }

  // NOTE: 外周も対象に含む。境界を共有する範囲外セルの通行可否にも影響する。
  for (let row = y; row <= y + height; row += 1) {
    for (let column = x; column < x + width; column += 1) {
      nextFloor = applyCanvasPrimaryEdit(nextFloor, tool, selectedCellIconKind, {
        kind: 'edge',
        coordinate: { axis: 'horizontal', x: column, y: row },
      });
    }
  }
  for (let row = y; row < y + height; row += 1) {
    for (let column = x; column <= x + width; column += 1) {
      nextFloor = applyCanvasPrimaryEdit(nextFloor, tool, selectedCellIconKind, {
        kind: 'edge',
        coordinate: { axis: 'vertical', x: column, y: row },
      });
    }
  }
  return nextFloor;
}

export function applyCanvasSecondaryEdit(
  floor: FloorState,
  target:
    | {
        kind: 'cell';
        coordinate: CellCoordinate;
      }
    | {
        kind: 'edge';
        coordinate: EdgeCoordinate;
      },
  tool: EditTool,
): FloorState {
  if (target.kind === 'cell') {
    if (tool === 'cell-dark-zone') {
      // NOTE: 暗闇の解除は、床・宝箱・階段・メッセージを消さない。
      return updateFloorDarkZone(floor, target.coordinate, false);
    }
    return removeCellIconAt(updateFloorCellState(floor, target.coordinate, 'unknown'), target.coordinate);
  }

  return applyEdgeEditIntent(floor, target.coordinate, 'unknown');
}

export function reconcileEdgesFromCells(floor: FloorState): FloorState {
  let nextFloor = {
    ...floor,
    hEdges: createMatrix(floor.height + 1, floor.width, UNKNOWN_EDGE),
    vEdges: createMatrix(floor.height, floor.width + 1, UNKNOWN_EDGE),
  };

  for (let y = 0; y < floor.height; y += 1) {
    for (let x = 0; x < floor.width; x += 1) {
      if (floor.cells[y][x] !== 'floor') {
        continue;
      }

      const left = x > 0 ? floor.cells[y][x - 1] : null;
      const right = x < floor.width - 1 ? floor.cells[y][x + 1] : null;
      const top = y > 0 ? floor.cells[y - 1][x] : null;
      const bottom = y < floor.height - 1 ? floor.cells[y + 1][x] : null;

      nextFloor = updateFloorEdgeState(
        nextFloor,
        { axis: 'vertical', x, y },
        left === 'floor' ? 'open' : 'wall',
      );
      nextFloor = updateFloorEdgeState(
        nextFloor,
        { axis: 'vertical', x: x + 1, y },
        right === 'floor' ? 'open' : 'wall',
      );
      nextFloor = updateFloorEdgeState(
        nextFloor,
        { axis: 'horizontal', x, y },
        top === 'floor' ? 'open' : 'wall',
      );
      nextFloor = updateFloorEdgeState(
        nextFloor,
        { axis: 'horizontal', x, y: y + 1 },
        bottom === 'floor' ? 'open' : 'wall',
      );
    }
  }

  return nextFloor;
}

export function getFloorStats(floor: FloorState): FloorStats {
  return {
    knownCells: floor.cells.flat().filter((state) => state === 'floor').length,
    openEdges: [...floor.hEdges.flat(), ...floor.vEdges.flat()].filter((state) => state === 'open')
      .length,
    wallEdges: [...floor.hEdges.flat(), ...floor.vEdges.flat()].filter((state) => state === 'wall')
      .length,
    cellIcons: floor.cellIcons.length,
    edgeIcons: floor.edgeIcons.length,
  };
}

export function getCoordinateInDirection(
  coordinate: CellCoordinate,
  facing: Facing,
): CellCoordinate {
  const vector = getVectorForFacing(facing);

  return {
    x: coordinate.x + vector.x,
    y: coordinate.y + vector.y,
  };
}

export function getFrontEdgeCoordinate(floor: FloorState): EdgeCoordinate {
  switch (floor.player.facing) {
    case 'north':
      return { axis: 'horizontal', x: floor.player.x, y: floor.player.y };
    case 'east':
      return { axis: 'vertical', x: floor.player.x + 1, y: floor.player.y };
    case 'south':
      return { axis: 'horizontal', x: floor.player.x, y: floor.player.y + 1 };
    case 'west':
      return { axis: 'vertical', x: floor.player.x, y: floor.player.y };
  }
}

function applyBasicAutoMapping(floor: FloorState, coordinate: CellCoordinate): FloorState {
  let nextFloor = floor;

  for (const edge of getEdgesAroundCell(coordinate)) {
    nextFloor = updateUnknownEdge(nextFloor, edge, 'wall');
  }

  return nextFloor;
}

function applyCorridorAutoMapping(
  floor: FloorState,
  origin: CellCoordinate,
  destination: CellCoordinate,
): FloorState {
  let nextFloor = floor;

  for (const edge of getCorridorSideEdges(origin, destination)) {
    nextFloor = updateUnknownEdge(nextFloor, edge, 'wall');
  }

  return nextFloor;
}

function updateUnknownEdge(
  floor: FloorState,
  coordinate: EdgeCoordinate,
  nextState: EdgeState,
): FloorState {
  const currentState = getEdgeState(floor, coordinate);

  if (currentState !== 'unknown') {
    return floor;
  }

  return updateFloorEdgeState(floor, coordinate, nextState);
}

function getEdgesAroundCell(coordinate: CellCoordinate): EdgeCoordinate[] {
  return [
    { axis: 'horizontal', x: coordinate.x, y: coordinate.y },
    { axis: 'horizontal', x: coordinate.x, y: coordinate.y + 1 },
    { axis: 'vertical', x: coordinate.x, y: coordinate.y },
    { axis: 'vertical', x: coordinate.x + 1, y: coordinate.y },
  ];
}

function getCorridorSideEdges(
  origin: CellCoordinate,
  destination: CellCoordinate,
): EdgeCoordinate[] {
  const horizontalMove = destination.x !== origin.x;

  if (horizontalMove) {
    return [
      { axis: 'horizontal', x: origin.x, y: origin.y },
      { axis: 'horizontal', x: origin.x, y: origin.y + 1 },
      { axis: 'horizontal', x: destination.x, y: destination.y },
      { axis: 'horizontal', x: destination.x, y: destination.y + 1 },
    ];
  }

  return [
    { axis: 'vertical', x: origin.x, y: origin.y },
    { axis: 'vertical', x: origin.x + 1, y: origin.y },
    { axis: 'vertical', x: destination.x, y: destination.y },
    { axis: 'vertical', x: destination.x + 1, y: destination.y },
  ];
}

function getEdgeBetweenCells(from: CellCoordinate, to: CellCoordinate): EdgeCoordinate {
  if (from.x !== to.x) {
    return {
      axis: 'vertical',
      x: Math.max(from.x, to.x),
      y: from.y,
    };
  }

  return {
    axis: 'horizontal',
    x: from.x,
    y: Math.max(from.y, to.y),
  };
}

function getEdgeState(floor: FloorState, coordinate: EdgeCoordinate): EdgeState | null {
  if (!isEdgeInBounds(floor, coordinate)) {
    return null;
  }

  return coordinate.axis === 'horizontal'
    ? floor.hEdges[coordinate.y][coordinate.x]
    : floor.vEdges[coordinate.y][coordinate.x];
}

function upsertEdgeIconAt(
  floor: FloorState,
  coordinate: EdgeCoordinate,
  kind: Exclude<EdgeIconKind, 'one-way'>,
): FloorState {
  return {
    ...floor,
    edgeIcons: [
      ...floor.edgeIcons.filter((icon) => !isSameEdge(icon.edge, coordinate)),
      {
        id: createEdgeIconId(kind, coordinate),
        kind,
        edge: coordinate,
      },
    ],
  };
}

function createCellIconId(kind: CellIconKind, position: CellCoordinate): string {
  return `cell-${kind}-${position.x}-${position.y}`;
}

function createEdgeIconId(kind: EdgeIconKind, edge: EdgeCoordinate): string {
  return `edge-${kind}-${edge.axis}-${edge.x}-${edge.y}`;
}

function removeEdgeIconsAt(
  floor: FloorState,
  coordinate: EdgeCoordinate,
): FloorState {
  return {
    ...floor,
    edgeIcons: floor.edgeIcons.filter((icon) => !isSameEdge(icon.edge, coordinate)),
  };
}

function getVectorForFacing(facing: Facing) {
  switch (facing) {
    case 'north':
      return { x: 0, y: -1 };
    case 'east':
      return { x: 1, y: 0 };
    case 'south':
      return { x: 0, y: 1 };
    case 'west':
      return { x: -1, y: 0 };
  }
}

function includeCellInBounds(bounds: CellBounds | null, coordinate: CellCoordinate): CellBounds {
  if (!bounds) {
    return {
      minX: coordinate.x,
      minY: coordinate.y,
      maxX: coordinate.x,
      maxY: coordinate.y,
    };
  }

  return {
    minX: Math.min(bounds.minX, coordinate.x),
    minY: Math.min(bounds.minY, coordinate.y),
    maxX: Math.max(bounds.maxX, coordinate.x),
    maxY: Math.max(bounds.maxY, coordinate.y),
  };
}

function includeEdgeAdjacentCellsInBounds(
  bounds: CellBounds | null,
  floor: FloorState,
  edge: EdgeCoordinate,
): CellBounds | null {
  if (!isEdgeInBounds(floor, edge)) {
    return bounds;
  }

  let nextBounds = bounds;

  if (edge.axis === 'horizontal') {
    nextBounds = includeCellInBounds(nextBounds, {
      x: edge.x,
      y: Math.max(0, edge.y - 1),
    });
    nextBounds = includeCellInBounds(nextBounds, {
      x: edge.x,
      y: Math.min(floor.height - 1, edge.y),
    });

    return nextBounds;
  }

  nextBounds = includeCellInBounds(nextBounds, {
    x: Math.max(0, edge.x - 1),
    y: edge.y,
  });
  nextBounds = includeCellInBounds(nextBounds, {
    x: Math.min(floor.width - 1, edge.x),
    y: edge.y,
  });

  return nextBounds;
}

function isCellInCellBounds(coordinate: CellCoordinate, bounds: CellBounds) {
  return (
    coordinate.x >= bounds.minX &&
    coordinate.x <= bounds.maxX &&
    coordinate.y >= bounds.minY &&
    coordinate.y <= bounds.maxY
  );
}

function isEdgeInCellBounds(edge: EdgeCoordinate, bounds: CellBounds) {
  if (edge.axis === 'horizontal') {
    return (
      edge.x >= bounds.minX &&
      edge.x <= bounds.maxX &&
      edge.y >= bounds.minY &&
      edge.y <= bounds.maxY + 1
    );
  }

  return (
    edge.x >= bounds.minX &&
    edge.x <= bounds.maxX + 1 &&
    edge.y >= bounds.minY &&
    edge.y <= bounds.maxY
  );
}

function createMatrix<T>(height: number, width: number, initialValue: T): T[][] {
  return Array.from({ length: height }, () => Array.from({ length: width }, () => initialValue));
}

function normalizeCellIconMessage(message: string): string | undefined {
  const normalized = message.replace(/\s+/g, ' ').trim().slice(0, 120);

  return normalized.length > 0 ? normalized : undefined;
}

function createRow<T>(width: number, initialValue: T): T[] {
  return Array.from({ length: width }, () => initialValue);
}

function isCellInBounds(floor: FloorState, coordinate: CellCoordinate): boolean {
  return (
    coordinate.x >= 0 &&
    coordinate.x < floor.width &&
    coordinate.y >= 0 &&
    coordinate.y < floor.height
  );
}

function isEdgeInBounds(floor: FloorState, coordinate: EdgeCoordinate): boolean {
  if (coordinate.axis === 'horizontal') {
    return (
      coordinate.x >= 0 &&
      coordinate.x < floor.width &&
      coordinate.y >= 0 &&
      coordinate.y <= floor.height
    );
  }

  return (
    coordinate.x >= 0 &&
    coordinate.x <= floor.width &&
    coordinate.y >= 0 &&
    coordinate.y < floor.height
  );
}

function isSameCell(left: CellCoordinate, right: CellCoordinate): boolean {
  return left.x === right.x && left.y === right.y;
}

function isSameEdge(left: EdgeCoordinate, right: EdgeCoordinate): boolean {
  return left.axis === right.axis && left.x === right.x && left.y === right.y;
}
