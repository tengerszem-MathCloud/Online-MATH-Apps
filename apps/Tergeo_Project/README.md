# 3D Polycube & Square Prism Builder

Modular, browser-based 3D geometric building sandbox and textbook diagram creator for Hungarian mathematics students and teachers, designed for direct static hosting on **GitHub Pages** (no build step required).

## Standalone Pages

- **[index.html](index.html)** — Landing page linking to both builders.
- **[kocka-epito.html](kocka-epito.html)** — Unit Cube Builder (`1×1×1` cubes).
- **[oszlop-epito.html](oszlop-epito.html)** — Square Prism Builder (`1×1×2` and `1×1×3` prisms, upright `Y` or lying flat along `X`/`Z`).

## Shared Core Engine (`core/`)

- `core/voxel-model.js` — Integer-grid voxel occupancy model, exact face snapping, collision detection, and undo/redo history.
- `core/geometry-builder.js` — Exposed-face surface mesh generator with per-triangle raycast metadata and collinear-merged edge builder (supports both individual block seams and unified composite solid silhouettes).
- `core/scene-engine.js` — Three.js orthographic 3D viewport, `OrbitControls`, translucent snapping ghost preview, depth-tested dashed hidden edges (`THREE.GreaterDepth`), textbook camera presets, and crisp white-background, UI-free high-DPI PNG export.
- `core/ui-controller.js` — Feature-flag-driven Hungarian UI controller; disabled flags in `window.BUILDER_CONFIG` render zero DOM elements and attach zero event listeners.
- `core/builder.css` — Clean, light studio styling.
- `core/main.js` — Shared bootstrap entry point.

## GitHub Pages Deployment

Push the repository root to GitHub and enable **Settings → Pages → Deploy from a branch** (`main` / `/ (root)`). Both `kocka-epito.html` and `oszlop-epito.html` work directly via relative module imports and an ES import map for Three.js.
