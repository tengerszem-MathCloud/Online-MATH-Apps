/**
 * VoxelModel - Pure integer-grid data model for 3D polycubes and square prisms.
 * Handles exact 1x1x1 integer grid occupancy, Lego-style face snapping,
 * collision detection, and undo/redo history.
 */

export const WORKSPACE_BOUNDS = {
  minX: -12,
  maxX: 12,
  minY: 0,
  maxY: 16,
  minZ: -12,
  maxZ: 12,
};

/**
 * Convert (mode, ratio, orientation) to integer (sx, sy, sz) dimensions.
 */
export function getBlockDimensions(mode, ratio = 1, orientation = 'Y') {
  if (mode === 'cube') {
    return { sx: 1, sy: 1, sz: 1 };
  }
  const len = ratio === 3 ? 3 : 2;
  switch (orientation) {
    case 'X':
      return { sx: len, sy: 1, sz: 1 };
    case 'Z':
      return { sx: 1, sy: 1, sz: len };
    case 'Y':
    default:
      return { sx: 1, sy: len, sz: 1 };
  }
}

export function cellKey(x, y, z) {
  return `${x},${y},${z}`;
}

export class VoxelModel {
  constructor() {
    /** @type {Array<{id:number, x:number, y:number, z:number, sx:number, sy:number, sz:number, kind:string, ratio:number, orientation:string}>} */
    this.blocks = [];
    /** @type {Map<string, number>} */
    this.occupancy = new Map();
    this._nextId = 1;
    this._undoStack = [];
    this._redoStack = [];
    this._listeners = new Set();
  }

  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _notify() {
    for (const fn of this._listeners) {
      fn(this);
    }
  }

  _rebuildOccupancy() {
    this.occupancy.clear();
    for (const b of this.blocks) {
      for (let ix = b.x; ix < b.x + b.sx; ix++) {
        for (let iy = b.y; iy < b.y + b.sy; iy++) {
          for (let iz = b.z; iz < b.z + b.sz; iz++) {
            this.occupancy.set(cellKey(ix, iy, iz), b.id);
          }
        }
      }
    }
  }

  _pushUndoSnapshot() {
    this._undoStack.push(this.blocks.map((b) => ({ ...b })));
    if (this._undoStack.length > 100) {
      this._undoStack.shift();
    }
    this._redoStack = [];
  }

  get canUndo() {
    return this._undoStack.length > 0;
  }

  get canRedo() {
    return this._redoStack.length > 0;
  }

  isOccupied(x, y, z) {
    return this.occupancy.has(cellKey(x, y, z));
  }

  getBlockIdAt(x, y, z) {
    return this.occupancy.get(cellKey(x, y, z)) ?? null;
  }

  getBlockById(id) {
    return this.blocks.find((b) => b.id === id) ?? null;
  }

  /**
   * Compute exact snapped integer placement from a raycast hit.
   * @param {{ type: 'block'|'ground', cell: {x:number,y:number,z:number}, normal?: {x:number,y:number,z:number} }} hit
   * @param {{ sx:number, sy:number, sz:number }} dims
   */
  computePlacement(hit, dims) {
    const { sx, sy, sz } = dims;
    let x, y, z;

    if (hit.type === 'block') {
      const nx = Math.round(hit.normal.x);
      const ny = Math.round(hit.normal.y);
      const nz = Math.round(hit.normal.z);

      const tx = hit.cell.x + nx;
      const ty = hit.cell.y + ny;
      const tz = hit.cell.z + nz;

      x = nx < 0 ? tx - (sx - 1) : tx;
      y = ny < 0 ? ty - (sy - 1) : ty;
      z = nz < 0 ? tz - (sz - 1) : tz;
    } else {
      x = hit.cell.x;
      y = 0;
      z = hit.cell.z;
    }

    const valid = this.canPlace(x, y, z, sx, sy, sz);
    return { x, y, z, sx, sy, sz, valid };
  }

  canPlace(x, y, z, sx, sy, sz) {
    if (
      x < WORKSPACE_BOUNDS.minX ||
      x + sx - 1 > WORKSPACE_BOUNDS.maxX ||
      y < WORKSPACE_BOUNDS.minY ||
      y + sy - 1 > WORKSPACE_BOUNDS.maxY ||
      z < WORKSPACE_BOUNDS.minZ ||
      z + sz - 1 > WORKSPACE_BOUNDS.maxZ
    ) {
      return false;
    }

    for (let ix = x; ix < x + sx; ix++) {
      for (let iy = y; iy < y + sy; iy++) {
        for (let iz = z; iz < z + sz; iz++) {
          if (this.occupancy.has(cellKey(ix, iy, iz))) {
            return false;
          }
        }
      }
    }
    return true;
  }

  addBlock({ x, y, z, sx, sy, sz, kind = 'cube', ratio = 1, orientation = 'Y' }, recordHistory = true) {
    if (!this.canPlace(x, y, z, sx, sy, sz)) {
      return null;
    }
    if (recordHistory) {
      this._pushUndoSnapshot();
    }
    const block = {
      id: this._nextId++,
      x,
      y,
      z,
      sx,
      sy,
      sz,
      kind,
      ratio,
      orientation,
    };
    this.blocks.push(block);
    for (let ix = x; ix < x + sx; ix++) {
      for (let iy = y; iy < y + sy; iy++) {
        for (let iz = z; iz < z + sz; iz++) {
          this.occupancy.set(cellKey(ix, iy, iz), block.id);
        }
      }
    }
    this._notify();
    return block;
  }

  removeBlock(blockId, recordHistory = true) {
    const idx = this.blocks.findIndex((b) => b.id === blockId);
    if (idx === -1) return false;
    if (recordHistory) {
      this._pushUndoSnapshot();
    }
    this.blocks.splice(idx, 1);
    this._rebuildOccupancy();
    this._notify();
    return true;
  }

  clear(starterBlock = null) {
    this._pushUndoSnapshot();
    this.blocks = [];
    this.occupancy.clear();
    if (starterBlock) {
      this.addBlock(starterBlock, false);
    } else {
      this._notify();
    }
  }

  undo() {
    if (!this.canUndo) return false;
    this._redoStack.push(this.blocks.map((b) => ({ ...b })));
    this.blocks = this._undoStack.pop();
    this._rebuildOccupancy();
    this._notify();
    return true;
  }

  redo() {
    if (!this.canRedo) return false;
    this._undoStack.push(this.blocks.map((b) => ({ ...b })));
    this.blocks = this._redoStack.pop();
    this._rebuildOccupancy();
    this._notify();
    return true;
  }

  getBoundingBox() {
    if (this.blocks.length === 0) {
      return {
        minX: 0,
        minY: 0,
        minZ: 0,
        maxX: 1,
        maxY: 1,
        maxZ: 1,
        center: { x: 0.5, y: 0.5, z: 0.5 },
        size: { x: 1, y: 1, z: 1 },
      };
    }

    let minX = Infinity,
      minY = Infinity,
      minZ = Infinity;
    let maxX = -Infinity,
      maxY = -Infinity,
      maxZ = -Infinity;

    for (const b of this.blocks) {
      if (b.x < minX) minX = b.x;
      if (b.y < minY) minY = b.y;
      if (b.z < minZ) minZ = b.z;
      if (b.x + b.sx > maxX) maxX = b.x + b.sx;
      if (b.y + b.sy > maxY) maxY = b.y + b.sy;
      if (b.z + b.sz > maxZ) maxZ = b.z + b.sz;
    }

    return {
      minX,
      minY,
      minZ,
      maxX,
      maxY,
      maxZ,
      center: {
        x: (minX + maxX) / 2,
        y: (minY + maxY) / 2,
        z: (minZ + maxZ) / 2,
      },
      size: {
        x: maxX - minX,
        y: maxY - minY,
        z: maxZ - minZ,
      },
    };
  }
}
