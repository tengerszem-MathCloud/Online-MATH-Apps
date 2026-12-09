/**
 * UIController - Feature-flag-driven UI generator and event controller.
 * Strictly respects window.BUILDER_CONFIG: disabled features do not render
 * DOM elements or attach event listeners.
 */

import { getBlockDimensions } from './voxel-model.js';

const ICONS = {
  home: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 10v10h14V10"/></svg>`,
  plus: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  trash: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>`,
  orbit: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="9" ry="4"/></svg>`,
  undo: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>`,
  redo: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13"/></svg>`,
  reset: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>`,
  camera: `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
};

function createEl(tag, className, html) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (html !== undefined) el.innerHTML = html;
  return el;
}

export class UIController {
  /**
   * @param {HTMLElement} uiRoot
   * @param {import('./voxel-model.js').VoxelModel} model
   * @param {import('./scene-engine.js').SceneEngine} engine
   * @param {object} config - window.BUILDER_CONFIG
   */
  constructor(uiRoot, model, engine, config) {
    this.uiRoot = uiRoot;
    this.model = model;
    this.engine = engine;
    this.config = config;

    this._refs = {};
    this._cleanupFns = [];

    if (!config.core_3d_sandbox) {
      return;
    }

    this._buildPanel();

    if (config.camera_presets) {
      this._buildCameraBar();
    }

    this._buildHintPill();
    this._bindKeyboardShortcuts();

    // Sync UI state with model & engine
    this._cleanupFns.push(this.model.subscribe(() => this._syncUI()));
    this._cleanupFns.push(this.engine.onStateChange(() => this._syncUI()));
    this._syncUI();
  }

  _buildPanel() {
    const isPrism = Boolean(this.config.prism_mode);
    const title = isPrism ? 'Négyzetes oszlop-építő' : 'Egységkocka-építő';
    const subtitle = isPrism
      ? '1×1×2 és 1×1×3 négyzetes hasábok'
      : '1×1×1 egységkockák 3D rácson';

    const panel = createEl('aside', 'builder-panel');
    panel.setAttribute('aria-label', title);

    // Header
    const header = createEl('div', 'panel-header');
    const titleWrap = createEl('div', 'panel-title-wrap');
    titleWrap.appendChild(createEl('h1', 'panel-title', title));
    titleWrap.appendChild(createEl('span', 'panel-subtitle', subtitle));
    header.appendChild(titleWrap);

    const homeLink = createEl('a', 'home-link', ICONS.home);
    homeLink.href = 'index.html';
    homeLink.title = 'Vissza a választóhoz';
    homeLink.setAttribute('aria-label', 'Vissza a választóhoz');
    header.appendChild(homeLink);
    panel.appendChild(header);

    // Section 1: Building Tools
    const buildSection = createEl('div', 'panel-section');
    buildSection.appendChild(createEl('div', 'section-label', 'Építés'));

    const addBtn = createEl(
      'button',
      'btn btn-add-active',
      `${ICONS.plus}<span>Új elem hozzáadása</span>`
    );
    addBtn.type = 'button';
    addBtn.addEventListener('click', () => this.engine.setTool('add'));
    buildSection.appendChild(addBtn);
    this._refs.addBtn = addBtn;

    const toolRow = createEl('div', 'btn-row');
    const deleteBtn = createEl('button', 'btn btn-sm', `${ICONS.trash}<span>Törlés</span>`);
    deleteBtn.type = 'button';
    deleteBtn.addEventListener('click', () => this.engine.setTool('delete'));

    const orbitBtn = createEl('button', 'btn btn-sm', `${ICONS.orbit}<span>Forgatás</span>`);
    orbitBtn.type = 'button';
    orbitBtn.addEventListener('click', () => this.engine.setTool('orbit'));

    toolRow.appendChild(deleteBtn);
    toolRow.appendChild(orbitBtn);
    buildSection.appendChild(toolRow);
    this._refs.deleteBtn = deleteBtn;
    this._refs.orbitBtn = orbitBtn;

    // History row: Undo, Redo, Reset
    const histRow = createEl('div', 'btn-row-3');
    const undoBtn = createEl('button', 'btn btn-sm', `${ICONS.undo}<span>Vissza</span>`);
    undoBtn.type = 'button';
    undoBtn.title = 'Visszavonás (Ctrl+Z)';
    undoBtn.addEventListener('click', () => this.model.undo());

    const redoBtn = createEl('button', 'btn btn-sm', `${ICONS.redo}<span>Újra</span>`);
    redoBtn.type = 'button';
    redoBtn.title = 'Újra (Ctrl+Y)';
    redoBtn.addEventListener('click', () => this.model.redo());

    const resetBtn = createEl('button', 'btn btn-sm', `${ICONS.reset}<span>Alap</span>`);
    resetBtn.type = 'button';
    resetBtn.title = 'Újrakezdés 1 alapelemmel';
    resetBtn.addEventListener('click', () => {
      const mode = this.config.prism_mode ? 'prism' : 'cube';
      const ratio = mode === 'prism' ? this.engine.prismRatio : 1;
      const orientation = 'Y';
      const dims = getBlockDimensions(mode, ratio, orientation);
      this.model.clear({
        x: 0,
        y: 0,
        z: 0,
        ...dims,
        kind: mode,
        ratio,
        orientation,
      });
      this.engine.setCameraPreset('iso', true);
    });

    histRow.appendChild(undoBtn);
    histRow.appendChild(redoBtn);
    histRow.appendChild(resetBtn);
    buildSection.appendChild(histRow);
    this._refs.undoBtn = undoBtn;
    this._refs.redoBtn = redoBtn;

    panel.appendChild(buildSection);

    // Section 2 (Feature-flagged): Prism Ratio Selector
    if (this.config.prism_ratio_selector) {
      const ratioSection = createEl('div', 'panel-section');
      ratioSection.appendChild(createEl('div', 'section-label', 'Oszlop mérete'));

      const seg = createEl('div', 'segmented');
      const btn2 = createEl('button', 'is-active', '1 × 1 × 2');
      btn2.type = 'button';
      btn2.addEventListener('click', () => this.engine.setPrismRatio(2));

      const btn3 = createEl('button', '', '1 × 1 × 3');
      btn3.type = 'button';
      btn3.addEventListener('click', () => this.engine.setPrismRatio(3));

      seg.appendChild(btn2);
      seg.appendChild(btn3);
      ratioSection.appendChild(seg);
      panel.appendChild(ratioSection);

      this._refs.ratio2Btn = btn2;
      this._refs.ratio3Btn = btn3;
    }

    // Section 3 (Feature-flagged): Orientation Controls
    if (this.config.orientation_controls) {
      const orientSection = createEl('div', 'panel-section');
      const label = createEl('div', 'section-label');
      label.appendChild(createEl('span', '', 'Elhelyezés'));
      label.appendChild(createEl('span', 'section-hint', 'R: forgatás'));
      orientSection.appendChild(label);

      const seg = createEl('div', 'segmented');
      const btnY = createEl('button', 'is-active', 'Álló (Y)');
      btnY.type = 'button';
      btnY.addEventListener('click', () => this.engine.setOrientation('Y'));

      const btnX = createEl('button', '', 'Fekvő (X)');
      btnX.type = 'button';
      btnX.addEventListener('click', () => this.engine.setOrientation('X'));

      const btnZ = createEl('button', '', 'Fekvő (Z)');
      btnZ.type = 'button';
      btnZ.addEventListener('click', () => this.engine.setOrientation('Z'));

      seg.appendChild(btnY);
      seg.appendChild(btnX);
      seg.appendChild(btnZ);
      orientSection.appendChild(seg);
      panel.appendChild(orientSection);

      this._refs.orientBtns = { Y: btnY, X: btnX, Z: btnZ };
    }

    // Section 4: Display Toggles (dashed hidden edges, internal edges, viewport grid)
    const displaySection = createEl('div', 'panel-section');
    displaySection.appendChild(createEl('div', 'section-label', 'Ábrázolás'));

    if (this.config.dashed_hidden_edges_toggle) {
      const { row, input } = this._createToggle(
        'Szaggatott láthatatlan élek',
        this.engine.showDashedHiddenEdges,
        (checked) => this.engine.setShowDashedHiddenEdges(checked)
      );
      displaySection.appendChild(row);
      this._refs.dashedToggle = input;
    }

    if (this.config.internal_edges_toggle) {
      const { row, input } = this._createToggle(
        'Belső élek (illesztések)',
        this.engine.showInternalEdges,
        (checked) => this.engine.setShowInternalEdges(checked)
      );
      displaySection.appendChild(row);
      this._refs.internalToggle = input;
    }

    const { row: gridRow, input: gridInput } = this._createToggle(
      'Alaprács mutatása',
      this.engine.showGrid,
      (checked) => this.engine.setShowGrid(checked)
    );
    displaySection.appendChild(gridRow);
    this._refs.gridToggle = gridInput;

    panel.appendChild(displaySection);

    // Section 5 (Feature-flagged): Clean PNG Export
    if (this.config.clean_png_export) {
      const exportSection = createEl('div', 'panel-section');
      exportSection.appendChild(createEl('div', 'section-label', 'Exportálás'));

      const exportBtn = createEl(
        'button',
        'btn btn-export',
        `${ICONS.camera}<span>Tiszta PNG mentése</span>`
      );
      exportBtn.type = 'button';
      exportBtn.title = 'Fehér hátterű, felület nélküli PNG feladatlapokhoz';
      exportBtn.addEventListener('click', () => {
        const prefix = this.config.prism_mode ? 'oszlop-epito' : 'kocka-epito';
        const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
        this.engine.exportCleanPNG(`${prefix}-${stamp}.png`);
      });
      exportSection.appendChild(exportBtn);
      panel.appendChild(exportSection);
    }

    this.uiRoot.appendChild(panel);
  }

  _createToggle(labelText, initialChecked, onChange) {
    const row = createEl('label', 'toggle-row');
    row.appendChild(createEl('span', 'toggle-text', labelText));

    const sw = createEl('span', 'toggle-switch');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = Boolean(initialChecked);
    input.addEventListener('change', () => onChange(input.checked));

    sw.appendChild(input);
    sw.appendChild(createEl('span', 'toggle-track'));
    row.appendChild(sw);

    return { row, input };
  }

  _buildCameraBar() {
    const bar = createEl('nav', 'camera-bar');
    bar.setAttribute('aria-label', 'Nézetek');

    const presets = [
      { id: 'iso', label: 'Izometrikus' },
      { id: 'front', label: 'Elölnézet' },
      { id: 'top', label: 'Felülnézet' },
      { id: 'right', label: 'Jobb oldal' },
      { id: 'left', label: 'Bal oldal' },
    ];

    for (const p of presets) {
      const btn = createEl('button', '', p.label);
      btn.type = 'button';
      btn.addEventListener('click', () => this.engine.setCameraPreset(p.id, false));
      bar.appendChild(btn);
    }

    bar.appendChild(createEl('span', 'camera-divider'));

    const fitBtn = createEl('button', '', 'Középre');
    fitBtn.type = 'button';
    fitBtn.title = 'Test középre igazítása';
    fitBtn.addEventListener('click', () => this.engine.fitToModel());
    bar.appendChild(fitBtn);

    this.uiRoot.appendChild(bar);
  }

  _buildHintPill() {
    const parts = [
      'Húzás: forgatás',
      'Görgő: nagyítás',
      'Shift + kattintás: törlés',
    ];
    if (this.config.orientation_controls) {
      parts.push('R: elem forgatása');
    }
    const pill = createEl('div', 'hint-pill', parts.join('  •  '));
    this.uiRoot.appendChild(pill);
  }

  _bindKeyboardShortcuts() {
    const onKeyDown = (e) => {
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          this.model.redo();
        } else {
          this.model.undo();
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        this.model.redo();
        return;
      }

      if (this.config.orientation_controls && e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        this.engine.cycleOrientation();
        return;
      }

      if (e.key === 'Escape') {
        this.engine.setTool('orbit');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    this._cleanupFns.push(() => window.removeEventListener('keydown', onKeyDown));
  }

  _syncUI() {
    const { addBtn, deleteBtn, orbitBtn, undoBtn, redoBtn } = this._refs;

    if (addBtn) {
      addBtn.className = this.engine.tool === 'add' ? 'btn btn-add-active' : 'btn';
    }
    if (deleteBtn) {
      deleteBtn.className =
        this.engine.tool === 'delete' ? 'btn btn-sm btn-danger-active' : 'btn btn-sm';
    }
    if (orbitBtn) {
      orbitBtn.className =
        this.engine.tool === 'orbit' ? 'btn btn-sm btn-active' : 'btn btn-sm';
    }
    if (undoBtn) {
      undoBtn.disabled = !this.model.canUndo;
    }
    if (redoBtn) {
      redoBtn.disabled = !this.model.canRedo;
    }

    if (this.config.prism_ratio_selector && this._refs.ratio2Btn && this._refs.ratio3Btn) {
      this._refs.ratio2Btn.classList.toggle('is-active', this.engine.prismRatio === 2);
      this._refs.ratio3Btn.classList.toggle('is-active', this.engine.prismRatio === 3);
    }

    if (this.config.orientation_controls && this._refs.orientBtns) {
      for (const axis of ['Y', 'X', 'Z']) {
        this._refs.orientBtns[axis].classList.toggle(
          'is-active',
          this.engine.orientation === axis
        );
      }
    }

    if (this._refs.dashedToggle) {
      this._refs.dashedToggle.checked = this.engine.showDashedHiddenEdges;
    }
    if (this._refs.internalToggle) {
      this._refs.internalToggle.checked = this.engine.showInternalEdges;
    }
    if (this._refs.gridToggle) {
      this._refs.gridToggle.checked = this.engine.showGrid;
    }
  }

  dispose() {
    for (const fn of this._cleanupFns) {
      fn();
    }
    this._cleanupFns = [];
  }
}
