# Point Cloud Studio

Interactive 3D point cloud visualizer built with Three.js + Vite. Cyberpunk terminal aesthetic. Deployed to GitHub Pages.

## Commands

```bash
npm run dev       # Dev server (http://localhost:5173/Point-cloud-studio/)
npm run build     # Production build → dist/
npm run preview   # Preview production build locally
```

No test suite. Visual verification only — run `npm run dev` and interact in browser.

## Architecture

```
index.html         # Sidebar UI + canvas. All control IDs live here.
src/
  main.js          # Scene setup, params object, animation loop, raycasting, UI wiring,
                   #   post-processing, gravity cursor, audio, presets, export handlers
  pointCloud.js    # All Three.js geometry, shaders, generation algorithms, per-frame update,
                   #   gravity/explode physics, positional hue shift post-pass
  ui.js            # Pure DOM binder — reads HTML IDs, calls back via onRebuild/onParamChange
  noise.js         # Seeded Perlin noise + FBM (Fractal Brownian Motion)
  style.css        # Cyberpunk terminal theme, CRT overlay, preset list
vite.config.js     # base: '/Point-cloud-studio/' for GitHub Pages
```

## Key Patterns

**Params object** (`main.js`): Single source of truth for all state. Passed by reference to `PointCloud` and `initUI`. `PointCloud` is constructed with the direct `params` reference (`new PointCloud(scene, params)`), NOT a spread copy, so live slider changes are read straight from it. Audio-reactive mode does NOT write to params (see Audio below).

**Rebuild vs. live params** — critical distinction:
- **Rebuild** (destroys + recreates geometry): `cloudStyle`, `pointCount`, `cloudRadius`, `noiseScale`, `noiseStrength`, `seed`, `colorMode`, `hueAxis`, `hueRange`, `hueOffset`
- **Live** (no rebuild, uniform/material update only): `pointSize`, `lineOpacity`, `driftSpeed`, `driftAmp`, `driftEnabled`
- **Reconnect** (rebuild edges only): `connectionsEnabled`, `connectionDist` (slider debounced 120ms)

**Connection distance** is relative: effective distance = `connectionDist × cloudRadius / 30`, so the network keeps its density when the cloud is resized. Edges are capped at `PointCloud.MAX_EDGES` (150k); if a pass would exceed it, `_buildConnections()` shrinks the distance evenly and retries, sets `edgesCapped`, and the EDGES stat shows `MAX`.

**Cloud styles** (`params.cloudStyle`):
- `'organic'` — spherical random distribution + Perlin FBM displacement
- `'structural'` — procedural cityscape with CDF-weighted building placement + LiDAR scan ring banding
- `'image'` — image upload drives height map or density map; falls back to Lissajous pattern if no image loaded
- `'crystal'` — BCC crystal lattice
- `'terrain'` — FBM heightfield with strata banding
- `'fractal'` — Sierpinski tetrahedron IFS
- `'galaxy'` — logarithmic spiral galaxy with configurable arms
- `'reactiondiffusion'` — Gray-Scott reaction-diffusion surface
- `'fluid'` — curl-noise fluid streamlines
- `'lsystem'` — 3D recursive branching tree

**Color themes** (`params.colorTheme`): `'cityscan'` (teal), `'cosmic'` (purple), `'bio'` (green), `'infrared'` (heat), `'mono'` (monochrome), `'sunset'` (pink). Theme changes update renderer clear color, fog, and trigger rebuild to bake new point colors. Line colors are also rebuilt from endpoint point colors.

**Color modes** (`params.colorMode`):
- `'theme'` — default; each style bakes brightness-only gradients using the active theme
- `'positional'` — runs `_applyPositionalHue()` post-pass after any style builder; rotates each point's hue based on position along `params.hueAxis` (`'y'`, `'radial'`, `'x'`, `'z'`). `hueRange` (0–360°) sets sweep width; `hueOffset` rotates the palette. Preserves brightness from the style builder. All four params are URL-shareable and trigger rebuild.

**Image mode** (`params.imageData/imageWidth/imageHeight/imageMapMode`): Raw `Uint8ClampedArray` from offscreen canvas (max 256×256). Height map = Y from brightness; density map = rejection sampling clusters points in bright areas.

**Seeded RNG**: LCG (`srnd()`) seeded from `params.seed`. All generation must use `srnd()`, not `Math.random()`, for reproducibility.

**Point rendering**: Custom WebGL shader (not Three.js default square points). Fragment shader discards pixels outside unit circle (`dot(uv,uv) > 1.0`) and soft anti-aliases the edge. Points are always circular.

**Adjacency / hover**: `setHovered(index)` runs 3-hop BFS cascade using `this._adjacency` (built in `_buildConnections()`). Both point colors and line vertex colors are updated. Points: white → hop colors; non-adjacent points dim their own baked color (`_basePointColors` ×0.35). `setHovered(-1)` restores `_basePointColors` exactly (never write flat theme colors over the baked ones). Lines: hop colors for adjacent edges; non-adjacent edges dim their `_lineBaseColors` by ×0.15.

**Edge colors**: Lines use a per-vertex `color` attribute (not a flat uniform). Colors are baked from the two endpoint point colors at build time, capturing theme gradients and positional hue. Stored as `_lineBaseColors` (Float32Array). `setHovered(-1)` restores from `_lineBaseColors`. `applyTheme()` updates both the live buffer and `_lineBaseColors`. Line positions are synced from point positions every frame in `update()` via `_edgePairs` (Int32Array of [i,j] pairs) — this keeps drift, gravity, and explode physics reflected in the network.

**Cameras**: Two cameras exist simultaneously — `camera` (PerspectiveCamera, FOV 60) and `orthoCamera` (OrthographicCamera). `activeCamera` points to whichever is active. `toggleOrtho()` syncs position/quaternion and updates OrbitControls. `resize()` updates both frustums; composer uses `renderPass.camera = activeCamera` each frame.

**Post-processing (bloom)**: `EffectComposer` with `RenderPass → UnrealBloomPass → OutputPass`. When `bloomEnabled` is false, `renderer.render()` is called directly (avoids composer overhead). On resize: both `composer.setSize(w, h)` AND `bloomPass.resolution.set(w, h)` must be called. Bloom params: `bloomPass.strength`, `.radius`, `.threshold`.

**Gravity cursor**: Shift + left-drag (plain left-drag only orbits). A capture-phase `pointerdown` on `window` runs before OrbitControls and sets `controls.enabled = false` for the pull; `pointerup`/`pointercancel` re-enable it. Holding sets `cloud.gravityTarget` (a `THREE.Vector3` in cloud local space). Mouse ray is intersected with a `THREE.Plane` at the scene origin facing the camera. Each frame in `_applyGravity()` (called from `update()`), points within `cloudRadius` spring toward the target (lerp 10%/frame); all spring back on release (decay ×0.92/frame). Displacement stored in `this.gravityPerturb` (Float32Array, reset on rebuild).

**Explode on click**: A real click (pointer moved ≤5px since `pointerdown`, no Shift) on a point calls `cloud.explode(localPoint)` which sets initial outward velocities in `this.explodeVels`. Each frame, `explodeDisp` integrates velocity with stiffness-0.055 spring restoring force and damping-0.87. Both arrays are nulled when all displacements settle below threshold. `[X]` key explodes from center `(0,0,0)`.

**Audio-reactive mode**: Web Audio API. `getUserMedia` → `AudioContext` → `AnalyserNode` (fftSize 64). Bass bins (0–25%) set `cloud.audioAmpMul`; treble bins (60–100%) set `cloud.audioSpeedMul` (both 1 when off). Params are never touched, so sliders, presets and share links keep the user's values. Turning audio off stops the stream's tracks (releases the mic) and resets the multipliers. `tickAudio()` is called each frame before `cloud.update()`.

**Drift phase**: `update()` accumulates `_driftPhase += dt × driftSpeed × audioSpeedMul` instead of using `time × speed`, so speed changes don't jump the noise.

**Named presets**: Up to 12 entries in `localStorage` (key: `pcs_presets`). Each snapshot stores all `SHAREABLE` params. Loading calls `rebuildCloud()` then `ui.sync()` (returned by `initUI`) to re-sync every slider, toggle, button group and contextual panel. `renderPresets()` rebuilds the DOM list after every save/delete.

**Exports**:
- **PLY** (ASCII): positions from live position buffer → standard PLY point cloud. Importable in Blender, CloudCompare, MeshLab.
- **STL** (binary): each point → axis-aligned cube (12 triangles, 50 bytes/tri). Half-size `r = max(0.15, cloudRadius / n^(1/3) × 0.3)`. Correct outward normals via right-hand winding. Importable in Blender, slicers (Cura/PrusaSlicer), Fusion 360.
- **Embed**: generates `<iframe src="…">` with all SHAREABLE params encoded in the URL.

**Scanline/CRT overlay**: `#crt-overlay` — fixed, full-screen, `pointer-events:none` div. CSS `repeating-linear-gradient` for 4px scan bands; `::after` radial gradient for vignette. Toggled via `.crt-active` class. Zero GPU cost.

## Keyboard Shortcuts

| Key | Action |
|-----|--------|
| `1`–`0` | Switch cloud style |
| `R` | New random seed |
| `C` | Screenshot |
| `U` | Copy share URL |
| `P` | Toggle auto-spin |
| `N` | Toggle network/connections |
| `D` | Toggle drift |
| `O` | Toggle orthographic camera |
| `K` | Toggle scanline/CRT overlay |
| `X` | Explode from center |
| Click a point | Explode from that point |
| Shift-drag | Pull points toward cursor |
| `/` or `?` | Keyboard shortcuts help |

## Gotchas

- **No line width control**: WebGL ignores line width > 1px on most GPUs, so there is no line width slider. Thick lines would need `LineSegments2`.
- **No WebGL**: `main.js` checks for a WebGL context first; if none, it shows `#no-webgl`, hides the sidebar and throws to stop the module.
- **`lineOpacity` live update**: writes to `this._lineUniforms.uOpacity.value` (not `material.opacity`) because connections use a ShaderMaterial.
- **`preserveDrawingBuffer: true`** on renderer — required for screenshot functionality, slight perf cost.
- **Size attenuation**: Point size uniform = `uSize * uScale / -mvPosition.z`. `uScale` is `renderer.domElement.height / 2` and must be updated on resize via `cloud.setRendererScale()`.
- **Vite base path**: `base: '/Point-cloud-studio/'` in `vite.config.js` — needed for GitHub Pages. Do not remove.
- **Debounce on sliders**: 120ms debounce on rebuild-triggering sliders to avoid thrashing during drag.
- **`depthWrite: false`** on both points and lines — required for correct transparency blending.
- **`camera` declaration order**: `camera` const must be declared before `new RenderPass(scene, camera)` — `const` is not hoisted. Reversing this causes a silent `undefined` camera and a black screen.
- **Screenshot**: renders through the composer when bloom is on, copies the WebGL canvas to a 2D canvas, and bakes in the scanline + vignette when `#crt-overlay` is active (mirrors its CSS).
- **Ortho camera**: switching back to perspective converts ortho zoom into camera distance. In ortho, `updatePointScale()` multiplies `uScale` by `orthoCamera.zoom` every frame so points scale with zoom.
- **`renderPass.camera`** is updated every frame in the animation loop (`renderPass.camera = activeCamera`) to stay in sync with ortho/perspective toggle — do not set it once at init.
- **`gravityPerturb` and `explodeDisp/Vels`** are nulled in `_disposeAll()` and re-allocated in `_build()`, so rebuild always starts clean.
- **URL params** are clamped to their slider's min/max on load so a hand-edited link can't hang the page.
