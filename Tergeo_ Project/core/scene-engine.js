/**
 * SceneEngine - Three.js 3D viewport, Orthographic/Perspective camera,
 * OrbitControls, Lego-style face raycasting, translucent ghost preview,
 * dashed hidden edge rendering, camera presets, and crisp white PNG export.
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  buildSolidFaceGeometry,
  buildEdgeGeometry,
  buildBlockHighlightGeometry,
} from './geometry-builder.js';
import { getBlockDimensions } from './voxel-model.js';

const FRUSTUM_SIZE = 9;
const CAMERA_DISTANCE = 32;

const PRESET_VECTORS = {
  // Exact textbook isometric angle: azimuth 45 deg, elevation arctan(1/sqrt(2)) ~ 35.264 deg
  iso: new THREE.Vector3(1, Math.SQRT1_2 * Math.SQRT2 * 0.81649658, 1).normalize(),
  front: new THREE.Vector3(0, 0, 1),
  top: new THREE.Vector3(0, 1, 0.0005).normalize(),
  right: new THREE.Vector3(1, 0, 0),
  left: new THREE.Vector3(-1, 0, 0),
};

export class SceneEngine {
  /**
   * @param {HTMLElement} container
   * @param {import('./voxel-model.js').VoxelModel} model
   * @param {object} config - window.BUILDER_CONFIG
   */
  constructor(container, model, config) {
    this.container = container;
    this.model = model;
    this.config = config;

    // Interactive state
    this.tool = 'add'; // 'add' | 'delete' | 'orbit'
    this.mode = config.prism_mode ? 'prism' : 'cube';
    this.prismRatio = 2; // 2 or 3
    this.orientation = 'Y'; // 'Y' | 'X' | 'Z'
    this.showDashedHiddenEdges = true;
    this.showInternalEdges = true;
    this.showGrid = true;

    this._faceMeta = [];
    this._currentPlacement = null;
    this._hoveredDeleteBlockId = null;
    this._pointerDownPos = null;
    this._disposed = false;
    this._stateListeners = new Set();

    this._initScene();
    this._initLighting();
    this._initGroundGrid();
    this._initSolidMeshes();
    this._initGhostAndHighlight();
    this._initEvents();

    // Subscribe to voxel model changes
    this._unsubscribeModel = this.model.subscribe(() => {
      this.rebuildGeometry();
    });

    this.rebuildGeometry();
    this.setCameraPreset('iso', true);
    this._animate();
  }

  onStateChange(fn) {
    this._stateListeners.add(fn);
    return () => this._stateListeners.delete(fn);
  }

  _emitState() {
    for (const fn of this._stateListeners) {
      fn(this);
    }
  }

  _initScene() {
    this.scene = new THREE.Scene();
    this.viewportBgColor = new THREE.Color(0xf8fafc);
    this.scene.background = this.viewportBgColor.clone();

    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    const aspect = width / height;

    this.camera = new THREE.OrthographicCamera(
      (-FRUSTUM_SIZE * aspect) / 2,
      (FRUSTUM_SIZE * aspect) / 2,
      FRUSTUM_SIZE / 2,
      -FRUSTUM_SIZE / 2,
      0.1,
      200
    );
    this.camera.position.set(16, 13, 16);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minZoom = 0.35;
    this.controls.maxZoom = 4.5;
    this.controls.target.set(0.5, 0.5, 0.5);
    this.controls.update();

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
  }

  _initLighting() {
    // Three.js r155+ uses physically-scaled light intensities (~PI scale)
    const ambient = new THREE.AmbientLight(0xffffff, 1.75);
    this.scene.add(ambient);

    // Classic textbook upper-left-front directional illumination
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
    keyLight.position.set(12, 22, 16);
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xeef6ff, 0.65);
    fillLight.position.set(-14, 8, -10);
    this.scene.add(fillLight);

    const bottomLight = new THREE.DirectionalLight(0xf1f5f9, 0.35);
    bottomLight.position.set(0, -15, 0);
    this.scene.add(bottomLight);
  }

  _initGroundGrid() {
    this.gridGroup = new THREE.Group();

    // Exact 1x1 unit grid aligned to integer coordinates (-12..12)
    const size = 24;
    const divisions = 24;
    const gridHelper = new THREE.GridHelper(size, divisions, 0x94a3b8, 0xdbe4ee);
    gridHelper.position.set(0, -0.002, 0);
    this.gridGroup.add(gridHelper);

    // Subtle colored X (red) and Z (blue) reference axes along y=0
    const axisLen = 4;
    const xGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.003, 0),
      new THREE.Vector3(axisLen, 0.003, 0),
    ]);
    const xLine = new THREE.Line(
      xGeo,
      new THREE.LineBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.55 })
    );
    this.gridGroup.add(xLine);

    const zGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.003, 0),
      new THREE.Vector3(0, 0.003, axisLen),
    ]);
    const zLine = new THREE.Line(
      zGeo,
      new THREE.LineBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.55 })
    );
    this.gridGroup.add(zLine);

    this.scene.add(this.gridGroup);

    // Invisible ground plane for raycasting placement on y = 0
    const planeGeo = new THREE.PlaneGeometry(24, 24);
    planeGeo.rotateX(-Math.PI / 2);
    this.groundPlane = new THREE.Mesh(
      planeGeo,
      new THREE.MeshBasicMaterial({ visible: false })
    );
    this.scene.add(this.groundPlane);
  }

  _initSolidMeshes() {
    this.solidGroup = new THREE.Group();

    // Clean, textbook-grade pastel light-blue matte faces
    this.solidMaterial = new THREE.MeshLambertMaterial({
      color: 0xe6f2fd,
      polygonOffset: true,
      polygonOffsetFactor: 1.5,
      polygonOffsetUnits: 1.5,
      side: THREE.FrontSide,
    });

    this.solidMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.solidMaterial);
    this.solidMesh.renderOrder = 1;
    this.solidGroup.add(this.solidMesh);

    // Crisp visible edges (drawn wherever depth <= solid surface)
    this.visibleEdgeMaterial = new THREE.LineBasicMaterial({
      color: 0x0f172a,
      depthTest: true,
      depthFunc: THREE.LessEqualDepth,
      depthWrite: false,
    });
    this.visibleEdgeLines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      this.visibleEdgeMaterial
    );
    this.visibleEdgeLines.renderOrder = 2;
    this.solidGroup.add(this.visibleEdgeLines);

    // Textbook dashed hidden (occluded) edges (drawn ONLY where depth > solid surface)
    this.hiddenEdgeMaterial = new THREE.LineDashedMaterial({
      color: 0x334155,
      dashSize: 0.14,
      gapSize: 0.1,
      transparent: true,
      opacity: 0.52,
      depthTest: true,
      depthFunc: THREE.GreaterDepth,
      depthWrite: false,
    });
    this.hiddenEdgeLines = new THREE.LineSegments(
      new THREE.BufferGeometry(),
      this.hiddenEdgeMaterial
    );
    this.hiddenEdgeLines.renderOrder = 3;
    this.solidGroup.add(this.hiddenEdgeLines);

    this.scene.add(this.solidGroup);
  }

  _initGhostAndHighlight() {
    // Translucent snapping ghost preview
    this.ghostGroup = new THREE.Group();
    this.ghostGroup.visible = false;

    this.ghostValidMat = new THREE.MeshLambertMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.ghostInvalidMat = new THREE.MeshLambertMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    this.ghostEdgeValidMat = new THREE.LineBasicMaterial({
      color: 0x0284c7,
      transparent: true,
      opacity: 0.9,
    });
    this.ghostEdgeInvalidMat = new THREE.LineBasicMaterial({
      color: 0xdc2626,
      transparent: true,
      opacity: 0.9,
    });

    this.ghostMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), this.ghostValidMat);
    this.ghostMesh.renderOrder = 10;
    this.ghostEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
      this.ghostEdgeValidMat
    );
    this.ghostEdges.renderOrder = 11;
    this.ghostGroup.add(this.ghostMesh);
    this.ghostGroup.add(this.ghostEdges);
    this.scene.add(this.ghostGroup);

    // Delete hover highlight
    this.deleteHighlightMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    this.deleteHighlightMesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      this.deleteHighlightMat
    );
    this.deleteHighlightMesh.visible = false;
    this.deleteHighlightMesh.renderOrder = 12;
    this.scene.add(this.deleteHighlightMesh);
  }

  rebuildGeometry() {
    // Rebuild exposed solid faces
    const { geometry: faceGeo, faceMeta } = buildSolidFaceGeometry(this.model);
    this.solidMesh.geometry.dispose();
    this.solidMesh.geometry = faceGeo;
    this._faceMeta = faceMeta;

    // Rebuild edges (unified or with internal seams)
    const edgeGeo = buildEdgeGeometry(this.model, this.showInternalEdges);
    this.visibleEdgeLines.geometry.dispose();
    this.visibleEdgeLines.geometry = edgeGeo;

    // Clone geometry for dashed lines so computeLineDistances doesn't conflict
    const dashedGeo = edgeGeo.clone();
    this.hiddenEdgeLines.geometry.dispose();
    this.hiddenEdgeLines.geometry = dashedGeo;
    this.hiddenEdgeLines.computeLineDistances();

    this.hiddenEdgeLines.visible =
      Boolean(this.config.dashed_hidden_edges_toggle) && this.showDashedHiddenEdges;

    this._clearHoverVisuals();
    this._emitState();
  }

  // ---- Public setters & actions ----

  setTool(tool) {
    this.tool = tool;
    this._clearHoverVisuals();
    this.renderer.domElement.style.cursor =
      tool === 'add' ? 'crosshair' : tool === 'delete' ? 'pointer' : 'grab';
    this._emitState();
  }

  setPrismRatio(ratio) {
    if (!this.config.prism_ratio_selector) return;
    this.prismRatio = ratio === 3 ? 3 : 2;
    this._emitState();
  }

  setOrientation(orientation) {
    if (!this.config.orientation_controls) return;
    if (['Y', 'X', 'Z'].includes(orientation)) {
      this.orientation = orientation;
      this._emitState();
    }
  }

  cycleOrientation() {
    if (!this.config.orientation_controls) return;
    const order = ['Y', 'X', 'Z'];
    const idx = order.indexOf(this.orientation);
    this.orientation = order[(idx + 1) % order.length];
    this._emitState();
  }

  setShowDashedHiddenEdges(show) {
    if (!this.config.dashed_hidden_edges_toggle) return;
    this.showDashedHiddenEdges = Boolean(show);
    this.hiddenEdgeLines.visible = this.showDashedHiddenEdges;
    this._emitState();
  }

  setShowInternalEdges(show) {
    if (!this.config.internal_edges_toggle) return;
    this.showInternalEdges = Boolean(show);
    this.rebuildGeometry();
  }

  setShowGrid(show) {
    this.showGrid = Boolean(show);
    this.gridGroup.visible = this.showGrid;
    this._emitState();
  }

  setCameraPreset(presetName, fit = false) {
    const dir = PRESET_VECTORS[presetName] || PRESET_VECTORS.iso;
    const bbox = this.model.getBoundingBox();
    const target = new THREE.Vector3(bbox.center.x, bbox.center.y, bbox.center.z);

    this.controls.target.copy(target);
    this.camera.position.copy(target).addScaledVector(dir, CAMERA_DISTANCE);
    this.camera.lookAt(target);

    if (fit) {
      const maxDim = Math.max(bbox.size.x, bbox.size.y, bbox.size.z, 3);
      const desiredZoom = Math.min(1.25, Math.max(0.55, FRUSTUM_SIZE / (maxDim * 2.4)));
      this.camera.zoom = desiredZoom;
    }

    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  fitToModel() {
    const bbox = this.model.getBoundingBox();
    const target = new THREE.Vector3(bbox.center.x, bbox.center.y, bbox.center.z);
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    if (dir.lengthSq() < 0.001) {
      dir.copy(PRESET_VECTORS.iso);
    }

    this.controls.target.copy(target);
    this.camera.position.copy(target).addScaledVector(dir, CAMERA_DISTANCE);

    const maxDim = Math.max(bbox.size.x, bbox.size.y, bbox.size.z, 3);
    this.camera.zoom = Math.min(1.35, Math.max(0.55, FRUSTUM_SIZE / (maxDim * 2.3)));
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  /**
   * Export a crisp, white-background, UI-free high-DPI PNG of the current 3D view.
   */
  exportCleanPNG(filename = 'abra.png') {
    if (!this.config.clean_png_export) return;

    const prevBg = this.scene.background;
    const prevGridVis = this.gridGroup.visible;
    const prevGhostVis = this.ghostGroup.visible;
    const prevDeleteVis = this.deleteHighlightMesh.visible;
    const prevPixelRatio = this.renderer.getPixelRatio();

    try {
      // Hide all viewport helpers and set pure white background
      this.scene.background = new THREE.Color(0xffffff);
      this.gridGroup.visible = false;
      this.ghostGroup.visible = false;
      this.deleteHighlightMesh.visible = false;

      // Render at high resolution (at least 2.5x pixel ratio) for print/worksheet clarity
      const exportPixelRatio = Math.max(prevPixelRatio, 2.5);
      this.renderer.setPixelRatio(exportPixelRatio);
      this.renderer.render(this.scene, this.camera);

      const dataUrl = this.renderer.domElement.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = filename;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } finally {
      // Restore interactive viewport state
      this.scene.background = prevBg;
      this.gridGroup.visible = prevGridVis;
      this.ghostGroup.visible = prevGhostVis;
      this.deleteHighlightMesh.visible = prevDeleteVis;
      this.renderer.setPixelRatio(prevPixelRatio);
      this.renderer.render(this.scene, this.camera);
    }
  }

  // ---- Pointer & Raycast Interaction ----

  _initEvents() {
    const dom = this.renderer.domElement;

    this._onPointerDown = (e) => {
      this._pointerDownPos = { x: e.clientX, y: e.clientY, button: e.button };
    };

    this._onPointerMove = (e) => {
      this._updatePointerNDC(e);
      if (this.tool === 'add') {
        this._updateAddHover();
      } else if (this.tool === 'delete') {
        this._updateDeleteHover();
      }
    };

    this._onPointerUp = (e) => {
      if (!this._pointerDownPos) return;
      const dx = e.clientX - this._pointerDownPos.x;
      const dy = e.clientY - this._pointerDownPos.y;
      const moved = Math.hypot(dx, dy);
      const button = this._pointerDownPos.button;
      this._pointerDownPos = null;

      // Ignore drags (camera orbiting/panning)
      if (moved > 6 || button !== 0) return;

      this._updatePointerNDC(e);

      // Shift+Click quick delete from any mode
      if (e.shiftKey) {
        const hit = this._raycastBlockFace();
        if (hit) {
          this.model.removeBlock(hit.blockId);
        }
        return;
      }

      if (this.tool === 'add') {
        this._updateAddHover();
        if (this._currentPlacement && this._currentPlacement.valid) {
          const p = this._currentPlacement;
          this.model.addBlock({
            x: p.x,
            y: p.y,
            z: p.z,
            sx: p.sx,
            sy: p.sy,
            sz: p.sz,
            kind: this.mode,
            ratio: this.mode === 'prism' ? this.prismRatio : 1,
            orientation: this.mode === 'prism' ? this.orientation : 'Y',
          });
          // Immediately refresh hover preview for continuous Lego snapping
          this._updateAddHover();
        }
      } else if (this.tool === 'delete') {
        this._updateDeleteHover();
        if (this._hoveredDeleteBlockId !== null) {
          this.model.removeBlock(this._hoveredDeleteBlockId);
          this._updateDeleteHover();
        }
      }
    };

    this._onPointerLeave = () => {
      this._clearHoverVisuals();
    };

    this._onResize = () => {
      const width = this.container.clientWidth || window.innerWidth;
      const height = this.container.clientHeight || window.innerHeight;
      const aspect = width / height;

      this.camera.left = (-FRUSTUM_SIZE * aspect) / 2;
      this.camera.right = (FRUSTUM_SIZE * aspect) / 2;
      this.camera.top = FRUSTUM_SIZE / 2;
      this.camera.bottom = -FRUSTUM_SIZE / 2;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(width, height);
    };

    dom.addEventListener('pointerdown', this._onPointerDown);
    dom.addEventListener('pointermove', this._onPointerMove);
    dom.addEventListener('pointerup', this._onPointerUp);
    dom.addEventListener('pointerleave', this._onPointerLeave);
    window.addEventListener('resize', this._onResize);

    // Initial cursor
    dom.style.cursor = 'crosshair';
  }

  _updatePointerNDC(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  _raycastBlockFace() {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    if (this._faceMeta.length === 0) return null;

    const hits = this.raycaster.intersectObject(this.solidMesh, false);
    if (hits.length === 0) return null;

    const hit = hits[0];
    const meta = this._faceMeta[hit.faceIndex];
    if (!meta) return null;

    return {
      type: 'block',
      blockId: meta.blockId,
      cell: meta.cell,
      normal: meta.normal,
    };
  }

  _raycastGround() {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObject(this.groundPlane, false);
    if (hits.length === 0) return null;

    const pt = hits[0].point;
    const gx = Math.floor(pt.x);
    const gz = Math.floor(pt.z);
    return {
      type: 'ground',
      cell: { x: gx, y: 0, z: gz },
    };
  }

  _updateAddHover() {
    this.deleteHighlightMesh.visible = false;
    this._hoveredDeleteBlockId = null;

    const hit = this._raycastBlockFace() || this._raycastGround();
    if (!hit) {
      this.ghostGroup.visible = false;
      this._currentPlacement = null;
      return;
    }

    const dims = getBlockDimensions(this.mode, this.prismRatio, this.orientation);
    const placement = this.model.computePlacement(hit, dims);
    this._currentPlacement = placement;

    // Update ghost geometry scale & position cleanly
    this.ghostMesh.scale.set(placement.sx, placement.sy, placement.sz);
    this.ghostEdges.scale.set(placement.sx, placement.sy, placement.sz);
    this.ghostGroup.position.set(
      placement.x + placement.sx / 2,
      placement.y + placement.sy / 2,
      placement.z + placement.sz / 2
    );

    this.ghostMesh.material = placement.valid ? this.ghostValidMat : this.ghostInvalidMat;
    this.ghostEdges.material = placement.valid
      ? this.ghostEdgeValidMat
      : this.ghostEdgeInvalidMat;

    this.ghostGroup.visible = true;
  }

  _updateDeleteHover() {
    this.ghostGroup.visible = false;
    this._currentPlacement = null;

    const hit = this._raycastBlockFace();
    if (!hit) {
      this.deleteHighlightMesh.visible = false;
      this._hoveredDeleteBlockId = null;
      return;
    }

    if (this._hoveredDeleteBlockId !== hit.blockId) {
      const block = this.model.getBlockById(hit.blockId);
      if (!block) {
        this.deleteHighlightMesh.visible = false;
        this._hoveredDeleteBlockId = null;
        return;
      }
      this._hoveredDeleteBlockId = hit.blockId;
      this.deleteHighlightMesh.geometry.dispose();
      this.deleteHighlightMesh.geometry = buildBlockHighlightGeometry(block);
    }
    this.deleteHighlightMesh.visible = true;
  }

  _clearHoverVisuals() {
    this.ghostGroup.visible = false;
    this.deleteHighlightMesh.visible = false;
    this._currentPlacement = null;
    this._hoveredDeleteBlockId = null;
  }

  _animate() {
    if (this._disposed) return;
    requestAnimationFrame(() => this._animate());
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this._disposed = true;
    this._unsubscribeModel?.();
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this._onPointerDown);
    dom.removeEventListener('pointermove', this._onPointerMove);
    dom.removeEventListener('pointerup', this._onPointerUp);
    dom.removeEventListener('pointerleave', this._onPointerLeave);
    window.removeEventListener('resize', this._onResize);
    this.controls.dispose();
    this.renderer.dispose();
  }
}
