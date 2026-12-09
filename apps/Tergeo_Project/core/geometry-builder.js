/**
 * GeometryBuilder - Generates exposed outer-face meshes, raycast metadata,
 * and merged collinear edge geometries (both unified-solid and block-seam modes)
 * for crisp textbook solid + dashed hidden edge rendering.
 */

import * as THREE from 'three';

const FACE_DEFS = [
  // +X
  {
    dir: [1, 0, 0],
    corners: [
      [1, 0, 1],
      [1, 0, 0],
      [1, 1, 0],
      [1, 1, 1],
    ],
  },
  // -X
  {
    dir: [-1, 0, 0],
    corners: [
      [0, 0, 0],
      [0, 0, 1],
      [0, 1, 1],
      [0, 1, 0],
    ],
  },
  // +Y
  {
    dir: [0, 1, 0],
    corners: [
      [0, 1, 1],
      [1, 1, 1],
      [1, 1, 0],
      [0, 1, 0],
    ],
  },
  // -Y
  {
    dir: [0, -1, 0],
    corners: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 1],
      [0, 0, 1],
    ],
  },
  // +Z
  {
    dir: [0, 0, 1],
    corners: [
      [0, 0, 1],
      [1, 0, 1],
      [1, 1, 1],
      [0, 1, 1],
    ],
  },
  // -Z
  {
    dir: [0, 0, -1],
    corners: [
      [1, 0, 0],
      [0, 0, 0],
      [0, 1, 0],
      [1, 1, 0],
    ],
  },
];

/**
 * Build exposed outer-face BufferGeometry and per-triangle metadata for exact raycasting.
 * @param {import('./voxel-model.js').VoxelModel} model
 */
export function buildSolidFaceGeometry(model) {
  const positions = [];
  const normals = [];
  /** @type {Array<{blockId:number, cell:{x:number,y:number,z:number}, normal:{x:number,y:number,z:number}}>} */
  const faceMeta = [];

  for (const b of model.blocks) {
    for (let ix = b.x; ix < b.x + b.sx; ix++) {
      for (let iy = b.y; iy < b.y + b.sy; iy++) {
        for (let iz = b.z; iz < b.z + b.sz; iz++) {
          for (const face of FACE_DEFS) {
            const [dx, dy, dz] = face.dir;
            if (model.isOccupied(ix + dx, iy + dy, iz + dz)) {
              continue; // internal shared face -> culled
            }

            const c = face.corners;
            const v0 = [ix + c[0][0], iy + c[0][1], iz + c[0][2]];
            const v1 = [ix + c[1][0], iy + c[1][1], iz + c[1][2]];
            const v2 = [ix + c[2][0], iy + c[2][1], iz + c[2][2]];
            const v3 = [ix + c[3][0], iy + c[3][1], iz + c[3][2]];

            // Triangle 1: v0, v1, v2
            positions.push(...v0, ...v1, ...v2);
            normals.push(dx, dy, dz, dx, dy, dz, dx, dy, dz);

            // Triangle 2: v0, v2, v3
            positions.push(...v0, ...v2, ...v3);
            normals.push(dx, dy, dz, dx, dy, dz, dx, dy, dz);

            const meta = {
              blockId: b.id,
              cell: { x: ix, y: iy, z: iz },
              normal: { x: dx, y: dy, z: dz },
            };
            faceMeta.push(meta, meta);
          }
        }
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.computeBoundingSphere();

  return { geometry, faceMeta };
}

/**
 * Determine whether a 4-cell cyclic occupancy pattern around a unit grid edge
 * forms a true silhouette/feature edge of the unified composite solid.
 */
function isUnifiedFeatureEdge(a, b, c, d) {
  const count = (a ? 1 : 0) + (b ? 1 : 0) + (c ? 1 : 0) + (d ? 1 : 0);
  if (count === 0 || count === 4) return false;
  if (count === 1 || count === 3) return true;
  // count === 2: edge only if diagonally opposite (not a flat coplanar face)
  return (a && c) || (b && d);
}

/**
 * Merge collinear unit edge runs along an axis into continuous line segments.
 * This ensures dashed hidden lines have smooth, unbroken dash spacing.
 */
function mergeCollinearRuns(edgeMap, axis, outPositions) {
  for (const [key, coordsSet] of edgeMap.entries()) {
    const [u, v] = key.split(',').map(Number);
    const sorted = Array.from(coordsSet).sort((a, b) => a - b);

    let runStart = sorted[0];
    let runEnd = sorted[0] + 1;

    for (let i = 1; i <= sorted.length; i++) {
      if (i < sorted.length && sorted[i] === runEnd) {
        runEnd = sorted[i] + 1;
      } else {
        if (axis === 'X') {
          outPositions.push(runStart, u, v, runEnd, u, v);
        } else if (axis === 'Y') {
          outPositions.push(u, runStart, v, u, runEnd, v);
        } else {
          outPositions.push(u, v, runStart, u, v, runEnd);
        }
        if (i < sorted.length) {
          runStart = sorted[i];
          runEnd = sorted[i] + 1;
        }
      }
    }
  }
}

function addEdgeToMap(map, key, coord) {
  let set = map.get(key);
  if (!set) {
    set = new Set();
    map.set(key, set);
  }
  set.add(coord);
}

/**
 * Build merged LineSegments BufferGeometry (with lineDistances computed for dashing).
 * @param {import('./voxel-model.js').VoxelModel} model
 * @param {boolean} showInternalEdges
 */
export function buildEdgeGeometry(model, showInternalEdges) {
  const xEdges = new Map(); // key "y,z" -> Set<x>
  const yEdges = new Map(); // key "x,z" -> Set<y>
  const zEdges = new Map(); // key "x,y" -> Set<z>

  if (showInternalEdges) {
    // Draw the 12 bounding edges of every placed block (preserves prism vs cube boundaries)
    for (const b of model.blocks) {
      const x0 = b.x;
      const x1 = b.x + b.sx;
      const y0 = b.y;
      const y1 = b.y + b.sy;
      const z0 = b.z;
      const z1 = b.z + b.sz;

      for (let ix = x0; ix < x1; ix++) {
        addEdgeToMap(xEdges, `${y0},${z0}`, ix);
        addEdgeToMap(xEdges, `${y0},${z1}`, ix);
        addEdgeToMap(xEdges, `${y1},${z0}`, ix);
        addEdgeToMap(xEdges, `${y1},${z1}`, ix);
      }
      for (let iy = y0; iy < y1; iy++) {
        addEdgeToMap(yEdges, `${x0},${z0}`, iy);
        addEdgeToMap(yEdges, `${x0},${z1}`, iy);
        addEdgeToMap(yEdges, `${x1},${z0}`, iy);
        addEdgeToMap(yEdges, `${x1},${z1}`, iy);
      }
      for (let iz = z0; iz < z1; iz++) {
        addEdgeToMap(zEdges, `${x0},${y0}`, iz);
        addEdgeToMap(zEdges, `${x0},${y1}`, iz);
        addEdgeToMap(zEdges, `${x1},${y0}`, iz);
        addEdgeToMap(zEdges, `${x1},${y1}`, iz);
      }
    }
  } else {
    // Unified composite solid: evaluate 4-cell occupancy around all candidate unit edges
    const visitedX = new Set();
    const visitedY = new Set();
    const visitedZ = new Set();

    for (const b of model.blocks) {
      for (let ix = b.x; ix < b.x + b.sx; ix++) {
        for (let iy = b.y; iy < b.y + b.sy; iy++) {
          for (let iz = b.z; iz < b.z + b.sz; iz++) {
            // 4 X-edges of this cell
            for (const dy of [0, 1]) {
              for (const dz of [0, 1]) {
                const ey = iy + dy;
                const ez = iz + dz;
                const id = `${ix},${ey},${ez}`;
                if (visitedX.has(id)) continue;
                visitedX.add(id);

                const a = model.isOccupied(ix, ey, ez);
                const bCell = model.isOccupied(ix, ey - 1, ez);
                const c = model.isOccupied(ix, ey - 1, ez - 1);
                const d = model.isOccupied(ix, ey, ez - 1);
                if (isUnifiedFeatureEdge(a, bCell, c, d)) {
                  addEdgeToMap(xEdges, `${ey},${ez}`, ix);
                }
              }
            }

            // 4 Y-edges of this cell
            for (const dx of [0, 1]) {
              for (const dz of [0, 1]) {
                const ex = ix + dx;
                const ez = iz + dz;
                const id = `${ex},${iy},${ez}`;
                if (visitedY.has(id)) continue;
                visitedY.add(id);

                const a = model.isOccupied(ex, iy, ez);
                const bCell = model.isOccupied(ex - 1, iy, ez);
                const c = model.isOccupied(ex - 1, iy, ez - 1);
                const d = model.isOccupied(ex, iy, ez - 1);
                if (isUnifiedFeatureEdge(a, bCell, c, d)) {
                  addEdgeToMap(yEdges, `${ex},${ez}`, iy);
                }
              }
            }

            // 4 Z-edges of this cell
            for (const dx of [0, 1]) {
              for (const dy of [0, 1]) {
                const ex = ix + dx;
                const ey = iy + dy;
                const id = `${ex},${ey},${iz}`;
                if (visitedZ.has(id)) continue;
                visitedZ.add(id);

                const a = model.isOccupied(ex, ey, iz);
                const bCell = model.isOccupied(ex - 1, ey, iz);
                const c = model.isOccupied(ex - 1, ey - 1, iz);
                const d = model.isOccupied(ex, ey - 1, iz);
                if (isUnifiedFeatureEdge(a, bCell, c, d)) {
                  addEdgeToMap(zEdges, `${ex},${ey}`, iz);
                }
              }
            }
          }
        }
      }
    }
  }

  const linePositions = [];
  mergeCollinearRuns(xEdges, 'X', linePositions);
  mergeCollinearRuns(yEdges, 'Y', linePositions);
  mergeCollinearRuns(zEdges, 'Z', linePositions);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
  geometry.computeBoundingSphere();

  return geometry;
}

/**
 * Build a highlight wireframe geometry around a specific block (used for delete hover).
 */
export function buildBlockHighlightGeometry(block) {
  const box = new THREE.BoxGeometry(block.sx + 0.02, block.sy + 0.02, block.sz + 0.02);
  box.translate(block.x + block.sx / 2, block.y + block.sy / 2, block.z + block.sz / 2);
  return box;
}
