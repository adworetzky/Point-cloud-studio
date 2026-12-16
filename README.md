# Point Cloud Studio

An interactive 3D point cloud generator built with [Three.js](https://threejs.org/) and [Vite](https://vitejs.dev/). Live at **https://adworetzky.github.io/Point-cloud-studio/**.

## Features

- **Ten cloud styles**: Organic (Perlin noise sphere), Structural (procedural city scan), Image (height or density map from an uploaded picture), Crystal (BCC lattice), Terrain (heightfield with strata), Fractal (Sierpinski tetrahedron), Galaxy (spiral arms), Reaction-diffusion, Fluid (curl-noise streamlines) and L-system (branching tree)
- **Color**: six themes (City, Cosmic, Bio, Heat, Mono, Sunset), plus a Positional mode that sweeps hue along Y, X, Z or radius
- **Network lines** between nearby points, with distance and opacity controls. Distance scales with the cloud's size, and very dense settings are capped so the page stays responsive
- **Animation**: drift (noise wander), auto-spin, and audio-reactive drift from the microphone
- **Interaction**: hover a point to light up its neighbours, click a point to explode the cloud outward, Shift-drag to pull points toward the cursor
- **Look**: bloom glow, scanline overlay, orthographic camera
- **Seeds and sharing**: every cloud is reproducible from its seed; Share URL and Embed copy a link or iframe with all settings
- **Presets**: save up to 12 named setups in the browser
- **Export**: PNG screenshot (includes bloom and scanlines when on), PLY point cloud, STL (each point as a small cube, for Blender or 3D printing)

## Controls

| Input | Action |
|---|---|
| Left-drag | Orbit |
| Right-drag | Pan |
| Scroll / pinch | Zoom |
| Click a point | Explode from that point |
| Shift + left-drag | Pull points toward the cursor |
| `1`-`0` | Switch cloud style |
| `R` | New random seed |
| `C` | Screenshot |
| `U` | Copy share URL |
| `P` / `N` / `D` | Toggle auto-spin / network / drift |
| `O` | Toggle orthographic camera |
| `K` | Toggle scanlines |
| `X` | Explode from center |
| `/` | Show all shortcuts |

On phones, the ≡ button opens the controls as a bottom sheet.

The app needs WebGL. If the browser has it turned off, the page says so instead of showing a blank screen.

## Getting started

Requires Node.js 20+.

```bash
npm install
npm run dev       # http://localhost:5173/Point-cloud-studio/
npm run build     # outputs to ./dist
npm run preview   # serve the production build locally
```

## Deployment

`.github/workflows/deploy.yml` builds and publishes to GitHub Pages (the `gh-pages` branch) on every push to `Main`.

## Tech

| Library | Version | Purpose |
|---|---|---|
| [Three.js](https://threejs.org/) | ^0.169 | 3D rendering, OrbitControls, bloom post-processing |
| [Vite](https://vitejs.dev/) | ^5.4 | Build tool and dev server |

## License

MIT
