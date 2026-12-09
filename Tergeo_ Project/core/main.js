/**
 * Shared Core Engine Bootstrap
 * Reads window.BUILDER_CONFIG and initializes VoxelModel, SceneEngine, and UIController.
 */

import { VoxelModel, getBlockDimensions } from './voxel-model.js';
import { SceneEngine } from './scene-engine.js';
import { UIController } from './ui-controller.js';

const DEFAULT_CONFIG = {
  core_3d_sandbox: true,
  cube_mode: true,
  prism_mode: false,
  prism_ratio_selector: false,
  orientation_controls: false,
  dashed_hidden_edges_toggle: true,
  internal_edges_toggle: true,
  camera_presets: true,
  clean_png_export: true,
  volume_surface_panel: false,
  hangos_magyarazat: false,
  feladatbank_sorsolas: false,
  idozito: false,
  begepeles_teszt: false,
  adaptiv_fading: false,
  classroom_kod: false,
};

function initBuilder() {
  const config = Object.assign({}, DEFAULT_CONFIG, window.BUILDER_CONFIG || {});
  if (!config.core_3d_sandbox) {
    return;
  }

  const viewport = document.getElementById('builder-viewport');
  const uiRoot = document.getElementById('builder-ui');

  if (!viewport || !uiRoot) {
    console.error('Missing #builder-viewport or #builder-ui container.');
    return;
  }

  const model = new VoxelModel();

  // Place one clean starter block at the origin so students can immediately snap onto its faces
  const mode = config.prism_mode ? 'prism' : 'cube';
  const ratio = mode === 'prism' ? 2 : 1;
  const orientation = 'Y';
  const dims = getBlockDimensions(mode, ratio, orientation);

  model.addBlock(
    {
      x: 0,
      y: 0,
      z: 0,
      ...dims,
      kind: mode,
      ratio,
      orientation,
    },
    false
  );

  const engine = new SceneEngine(viewport, model, config);
  const ui = new UIController(uiRoot, model, engine, config);

  window.__BUILDER__ = { config, model, engine, ui };
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initBuilder);
} else {
  initBuilder();
}
