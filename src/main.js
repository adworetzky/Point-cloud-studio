import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { PointCloud, COLOR_THEMES } from './pointCloud.js'
import { initUI } from './ui.js'

// ─── Scene setup ───────────────────────────────────────────────────────────

const canvas = document.getElementById('canvas')

// Bail out with a readable message when the browser can't do 3D
function hasWebGL() {
  try {
    const c = document.createElement('canvas')
    return !!(c.getContext('webgl2') || c.getContext('webgl'))
  } catch { return false }
}
if (!hasWebGL()) {
  const msg = document.getElementById('no-webgl')
  if (msg) msg.style.display = 'flex'
  document.getElementById('sidebar')?.style.setProperty('display', 'none')
  document.getElementById('panel-toggle')?.style.setProperty('display', 'none')
  throw new Error('WebGL is not available')
}

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: false,
  preserveDrawingBuffer: true, // needed for screenshot
})
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
renderer.setClearColor(0x020a08, 1)

const scene = new THREE.Scene()
scene.fog = new THREE.FogExp2(0x020a08, 0.008)

// ─── Cameras ──────────────────────────────────────────────────────────────

const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000)
camera.position.set(0, 0, 70)

// Orthographic camera — toggled with [O] / ortho button
const orthoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000)
orthoCamera.position.set(0, 0, 70)
let useOrtho = false
let activeCamera = camera

// ─── Post-processing (bloom) ──────────────────────────────────────────────

const renderPass  = new RenderPass(scene, camera)  // camera ref updated in animate
const bloomPass   = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.8, 0.4, 0.2)
const outputPass  = new OutputPass()
const composer    = new EffectComposer(renderer)
composer.addPass(renderPass)
composer.addPass(bloomPass)
composer.addPass(outputPass)
let bloomEnabled  = false

const controls = new OrbitControls(camera, canvas)
controls.enableDamping = true
controls.dampingFactor = 0.06
controls.rotateSpeed = 0.6
controls.panSpeed = 0.5
controls.zoomSpeed = 0.8
controls.minDistance = 5
controls.maxDistance = 300

// Subtle ambient grid — adds to the terminal feel
function addGrid() {
  const grid = new THREE.GridHelper(200, 40, 0x003322, 0x001a11)
  grid.position.y = -40
  grid.material.opacity = 0.3
  grid.material.transparent = true
  scene.add(grid)
}
addGrid()

// ─── Parameters ───────────────────────────────────────────────────────────

const params = {
  seed: 42,
  cloudStyle: 'organic',    // 'organic' | 'structural' | 'image' | 'crystal' | 'terrain' | 'fractal' | 'galaxy'
  colorTheme: 'cityscan',   // 'cityscan' | 'cosmic' | 'bio' | 'infrared' | 'mono' | 'sunset'
  pointCount: 800,
  cloudRadius: 30,
  noiseScale: 0.35,
  noiseStrength: 0.55,
  pointSize: 0.8,
  connectionsEnabled: true,
  connectionDist: 8,
  lineOpacity: 0.85,
  driftEnabled: true,
  driftSpeed: 0.08,
  driftAmp: 1.2,
  // Animation
  autoSpin:  false,
  spinSpeed: 0.4,
  // Style-specific
  galaxyArms:    3,
  terrainStrata: 5,
  // Positional hue shift
  colorMode:  'theme',  // 'theme' | 'positional'
  hueAxis:    'y',      // 'y' | 'radial' | 'x' | 'z'
  hueRange:   120,      // degrees of hue sweep (0–360)
  hueOffset:  0,        // base hue rotation (0–360)
  // Image-driven mode
  imageData:    null,        // Uint8ClampedArray | null
  imageWidth:   0,
  imageHeight:  0,
  imageMapMode: 'height',   // 'height' | 'density'
}

// ─── URL param sharing ────────────────────────────────────────────────────

const SHAREABLE    = ['seed','cloudStyle','colorTheme','pointCount','cloudRadius',
  'noiseScale','noiseStrength','pointSize','connectionsEnabled','connectionDist',
  'lineOpacity','driftEnabled','driftSpeed','driftAmp','imageMapMode',
  'autoSpin','spinSpeed','galaxyArms','terrainStrata',
  'colorMode','hueAxis','hueRange','hueOffset']
const BOOL_PARAMS  = new Set(['connectionsEnabled','driftEnabled','autoSpin'])
const STRING_PARAMS = new Set(['cloudStyle','colorTheme','imageMapMode','colorMode','hueAxis'])

const urlP = new URLSearchParams(window.location.search)
for (const key of SHAREABLE) {
  if (!urlP.has(key)) continue
  const raw = urlP.get(key)
  if (BOOL_PARAMS.has(key))    params[key] = raw === 'true'
  else if (STRING_PARAMS.has(key)) params[key] = raw
  else {
    let v = parseFloat(raw)
    if (isNaN(v)) continue
    // Clamp to the slider's range so a hand-edited link can't hang the page
    const el = document.getElementById(key)
    if (el && el.type === 'range') v = Math.min(parseFloat(el.max), Math.max(parseFloat(el.min), v))
    params[key] = v
  }
}

// Apply theme-dependent renderer settings if loaded from URL
{
  const theme = COLOR_THEMES[params.colorTheme] || COLOR_THEMES.cityscan
  renderer.setClearColor(theme.bg, 1)
  scene.fog.color.setHex(theme.fog)
}

// ─── Point cloud ──────────────────────────────────────────────────────────

let cloud = new PointCloud(scene, params)

// ─── Hover / raycasting ───────────────────────────────────────────────────

const raycaster = new THREE.Raycaster()
raycaster.params.Points.threshold = 1.5
const mouse = new THREE.Vector2(-9999, -9999)
const tooltip = document.getElementById('hover-tooltip')

canvas.addEventListener('mousemove', e => {
  const rect = canvas.getBoundingClientRect()
  mouse.x =  ((e.clientX - rect.left) / rect.width)  * 2 - 1
  mouse.y = -((e.clientY - rect.top)  / rect.height) * 2 + 1

  tooltip.style.left = (e.clientX + 14) + 'px'
  tooltip.style.top  = (e.clientY - 10) + 'px'
})

canvas.addEventListener('mouseleave', () => {
  mouse.set(-9999, -9999)
  cloud.setHovered(-1)
  tooltip.style.display = 'none'
  cloud.gravityTarget = null
})

// ─── Gravity cursor ───────────────────────────────────────────────────────

let gravityActive = false
const gravityPlane     = new THREE.Plane()
const gravityIntersect = new THREE.Vector3()

// Shift + left-drag pulls points toward the cursor. Plain left-drag only orbits.
// Capture phase on window runs before OrbitControls' own pointerdown handler,
// so orbiting can be switched off for the duration of the pull.
let downX = 0, downY = 0
window.addEventListener('pointerdown', e => {
  if (e.target !== canvas) return
  downX = e.clientX; downY = e.clientY
  if (e.button === 0 && e.shiftKey) {
    gravityActive = true
    controls.enabled = false
  }
}, true)
function endGravity() {
  if (!gravityActive) return
  gravityActive = false
  cloud.gravityTarget = null
  controls.enabled = true
}
window.addEventListener('pointerup', endGravity)
window.addEventListener('pointercancel', endGravity)

function updateGravityTarget() {
  if (!gravityActive) return
  gravityPlane.setFromNormalAndCoplanarPoint(
    activeCamera.position.clone().normalize(),
    new THREE.Vector3(0, 0, 0)
  )
  raycaster.setFromCamera(mouse, activeCamera)
  if (raycaster.ray.intersectPlane(gravityPlane, gravityIntersect)) {
    cloud.gravityTarget = cloud.group.worldToLocal(gravityIntersect.clone())
  }
}

// ─── Click-to-explode ─────────────────────────────────────────────────────

canvas.addEventListener('click', e => {
  if (!cloud.pointsMesh) return
  // Only explode on a real click, not at the end of an orbit drag or a pull
  if (e.shiftKey || Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return
  const rect = canvas.getBoundingClientRect()
  const clickMouse = new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width)  * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1
  )
  raycaster.setFromCamera(clickMouse, activeCamera)
  const hits = raycaster.intersectObject(cloud.pointsMesh)
  if (hits.length > 0) {
    const localPt = cloud.group.worldToLocal(hits[0].point.clone())
    cloud.explode(localPt)
  }
})

function doRaycast() {
  if (!cloud.pointsMesh) return
  raycaster.setFromCamera(mouse, activeCamera)
  const hits = raycaster.intersectObject(cloud.pointsMesh)
  if (hits.length > 0) {
    const idx = hits[0].index
    cloud.setHovered(idx)
    const pos = cloud.pointsMesh.geometry.attributes.position
    tooltip.textContent = `PT ${idx.toString().padStart(4,'0')}  [${pos.getX(idx).toFixed(2)}, ${pos.getY(idx).toFixed(2)}, ${pos.getZ(idx).toFixed(2)}]`
    tooltip.style.display = 'block'
  } else {
    cloud.setHovered(-1)
    tooltip.style.display = 'none'
  }
}

// ─── Resize ───────────────────────────────────────────────────────────────

function resize() {
  const isMobile = window.innerWidth <= 768
  const sidebar = document.getElementById('sidebar')
  const sw = (!isMobile && sidebar) ? sidebar.offsetWidth : 0
  const w = window.innerWidth - sw
  const h = window.innerHeight
  renderer.setSize(w, h)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  // Sync ortho frustum to match current view distance
  const dist = orthoCamera.position.distanceTo(controls.target)
  const halfH = Math.tan(THREE.MathUtils.degToRad(30)) * dist
  const halfW = halfH * (w / h)
  orthoCamera.left   = -halfW; orthoCamera.right  = halfW
  orthoCamera.top    =  halfH; orthoCamera.bottom = -halfH
  orthoCamera.updateProjectionMatrix()
  // Keep shader size-attenuation in sync with physical canvas height
  updatePointScale()
  composer.setSize(w, h)
  bloomPass.resolution.set(w, h)
}

// Point size follows ortho zoom (the shader only knows camera distance)
function updatePointScale() {
  const zoom = useOrtho ? orthoCamera.zoom : 1
  cloud.setRendererScale(renderer.domElement.height / 2 * zoom)
}

function toggleOrtho() {
  useOrtho = !useOrtho
  if (useOrtho) {
    orthoCamera.position.copy(camera.position)
    orthoCamera.quaternion.copy(camera.quaternion)
    orthoCamera.zoom = 1
    orthoCamera.updateProjectionMatrix()
  } else {
    // Carry the ortho view back, turning ortho zoom into camera distance
    const offset = orthoCamera.position.clone().sub(controls.target).divideScalar(orthoCamera.zoom || 1)
    camera.position.copy(controls.target).add(offset)
    camera.quaternion.copy(orthoCamera.quaternion)
  }
  activeCamera = useOrtho ? orthoCamera : camera
  controls.object = activeCamera
  controls.update()
  const btn = document.getElementById('btn-ortho')
  if (btn) btn.classList.toggle('mode-active', useOrtho)
  resize()
}
window.addEventListener('resize', resize)
resize()

// ─── FPS counter ──────────────────────────────────────────────────────────

let fpsFrames = 0, fpsLast = performance.now()
const statFps = document.getElementById('stat-fps')

// ─── Rebuild helper ───────────────────────────────────────────────────────

function rebuildCloud() {
  const prevRotY = cloud.group.rotation.y   // preserve spin angle across rebuilds
  cloud.dispose()
  cloud = new PointCloud(scene, params)
  cloud.group.rotation.y = prevRotY
  updatePointScale()
  updateStats()
}

function updateStats() {
  const s = cloud.stats
  document.getElementById('stat-points').textContent = s.points
  document.getElementById('stat-edges').textContent  = cloud.edgesCapped ? `${s.edges} MAX` : s.edges
  document.getElementById('stat-seed').textContent   = params.seed
}

// ─── UI ───────────────────────────────────────────────────────────────────

const ui = initUI(params, {
  onRebuild: rebuildCloud,
  onParamChange: (key, value) => {
    params[key] = value
    if (key === 'colorTheme') {
      const theme = COLOR_THEMES[value] || COLOR_THEMES.cityscan
      renderer.setClearColor(theme.bg, 1)
      scene.fog.color.setHex(theme.fog)
      cloud.applyTheme(value)
    } else {
      cloud.applyParam(key, value)
    }
    updateStats()
  },
  onScreenshot: () => {
    // Render exactly what's on screen (bloom included), then copy to a 2D canvas
    renderPass.camera = activeCamera
    if (bloomEnabled) composer.render()
    else renderer.render(scene, activeCamera)
    const out = document.createElement('canvas')
    out.width  = canvas.width
    out.height = canvas.height
    const ctx = out.getContext('2d')
    ctx.drawImage(canvas, 0, 0)
    // Bake in the scanline overlay when it's on (mirrors #crt-overlay CSS)
    if (document.getElementById('crt-overlay')?.classList.contains('crt-active')) {
      const px = out.height / canvas.clientHeight   // device pixels per CSS pixel
      ctx.fillStyle = 'rgba(0,0,0,0.18)'
      for (let y = 3 * px; y < out.height; y += 4 * px) ctx.fillRect(0, y, out.width, px)
      const cx = out.width / 2, cy = out.height / 2
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(cx, cy))
      g.addColorStop(0.55, 'rgba(0,0,0,0)')
      g.addColorStop(1, 'rgba(0,0,0,0.55)')
      ctx.fillStyle = g
      ctx.fillRect(0, 0, out.width, out.height)
    }
    const link = document.createElement('a')
    link.download = `pcs_${params.seed}_${Date.now()}.png`
    link.href = out.toDataURL('image/png')
    link.click()
  },
  onExportPLY: () => {
    const pos = cloud.pointsMesh.geometry.attributes.position.array
    const n   = cloud.pointCount
    const lines = [
      'ply', 'format ascii 1.0',
      `element vertex ${n}`,
      'property float x', 'property float y', 'property float z',
      'end_header',
    ]
    for (let i = 0; i < n; i++) {
      lines.push(`${pos[i*3].toFixed(4)} ${pos[i*3+1].toFixed(4)} ${pos[i*3+2].toFixed(4)}`)
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/plain' })
    const link = document.createElement('a')
    link.download = `pcs_${params.seed}.ply`
    link.href = URL.createObjectURL(blob)
    link.click()
    URL.revokeObjectURL(link.href)
  },
  onExportSTL: () => {
    const pos   = cloud.pointsMesh.geometry.attributes.position.array
    const n     = cloud.pointCount
    // Half-size of each cube, scaled to cloud density
    const r     = Math.max(0.15, params.cloudRadius / Math.pow(n, 1 / 3) * 0.30)
    const nTris = n * 12  // 12 triangles per axis-aligned cube
    const buf   = new ArrayBuffer(80 + 4 + nTris * 50)
    const view  = new DataView(buf)

    // 80-byte ASCII header
    const hdr = `PCS STL seed=${params.seed} r=${r.toFixed(3)}`
    for (let i = 0; i < Math.min(hdr.length, 80); i++) view.setUint8(i, hdr.charCodeAt(i))
    view.setUint32(80, nTris, true)

    let off = 84
    function writeTri(nx, ny, nz, ax, ay, az, bx, by, bz, cx, cy, cz) {
      view.setFloat32(off, nx, true); off += 4
      view.setFloat32(off, ny, true); off += 4
      view.setFloat32(off, nz, true); off += 4
      view.setFloat32(off, ax, true); off += 4
      view.setFloat32(off, ay, true); off += 4
      view.setFloat32(off, az, true); off += 4
      view.setFloat32(off, bx, true); off += 4
      view.setFloat32(off, by, true); off += 4
      view.setFloat32(off, bz, true); off += 4
      view.setFloat32(off, cx, true); off += 4
      view.setFloat32(off, cy, true); off += 4
      view.setFloat32(off, cz, true); off += 4
      view.setUint16(off, 0, true);  off += 2
    }

    for (let i = 0; i < n; i++) {
      const cx = pos[i*3], cy = pos[i*3+1], cz = pos[i*3+2]
      const x0 = cx-r, x1 = cx+r
      const y0 = cy-r, y1 = cy+r
      const z0 = cz-r, z1 = cz+r
      // -Z face  (normal 0, 0,-1)  verts: v0,v2,v1 then v0,v3,v2
      writeTri( 0, 0,-1,  x0,y0,z0,  x1,y1,z0,  x1,y0,z0)
      writeTri( 0, 0,-1,  x0,y0,z0,  x0,y1,z0,  x1,y1,z0)
      // +Z face  (normal 0, 0,+1)  v4,v5,v6 then v4,v6,v7
      writeTri( 0, 0,+1,  x0,y0,z1,  x1,y0,z1,  x1,y1,z1)
      writeTri( 0, 0,+1,  x0,y0,z1,  x1,y1,z1,  x0,y1,z1)
      // +X face  (normal+1, 0, 0)  v1,v2,v6 then v1,v6,v5
      writeTri(+1, 0, 0,  x1,y0,z0,  x1,y1,z0,  x1,y1,z1)
      writeTri(+1, 0, 0,  x1,y0,z0,  x1,y1,z1,  x1,y0,z1)
      // -X face  (normal-1, 0, 0)  v0,v4,v3 then v3,v4,v7
      writeTri(-1, 0, 0,  x0,y0,z0,  x0,y0,z1,  x0,y1,z0)
      writeTri(-1, 0, 0,  x0,y1,z0,  x0,y0,z1,  x0,y1,z1)
      // -Y face  (normal 0,-1, 0)  v0,v1,v5 then v0,v5,v4
      writeTri( 0,-1, 0,  x0,y0,z0,  x1,y0,z0,  x1,y0,z1)
      writeTri( 0,-1, 0,  x0,y0,z0,  x1,y0,z1,  x0,y0,z1)
      // +Y face  (normal 0,+1, 0)  v2,v3,v7 then v2,v7,v6
      writeTri( 0,+1, 0,  x1,y1,z0,  x0,y1,z0,  x0,y1,z1)
      writeTri( 0,+1, 0,  x1,y1,z0,  x0,y1,z1,  x1,y1,z1)
    }

    const blob = new Blob([buf], { type: 'application/octet-stream' })
    const link = document.createElement('a')
    link.download = `pcs_${params.seed}.stl`
    link.href = URL.createObjectURL(blob)
    link.click()
    URL.revokeObjectURL(link.href)
  },
  onEmbed: () => {
    const sp = new URLSearchParams()
    for (const key of SHAREABLE) sp.set(key, String(params[key]))
    const url  = `${location.origin}${location.pathname}?${sp.toString()}`
    const html = `<iframe src="${url}" width="900" height="600" style="border:none;display:block;"></iframe>`
    navigator.clipboard.writeText(html).then(() => {
      const btn = document.getElementById('btn-embed')
      if (!btn) return
      const orig = btn.textContent
      btn.textContent = '✓ COPIED'
      setTimeout(() => { btn.textContent = orig }, 1500)
    }).catch(() => { prompt('Copy this embed code:', html) })
  },
  onShare: () => {
    const sp = new URLSearchParams()
    for (const key of SHAREABLE) sp.set(key, String(params[key]))
    const url = `${location.origin}${location.pathname}?${sp.toString()}`
    navigator.clipboard.writeText(url).then(() => {
      const btn = document.getElementById('btn-share')
      if (!btn) return
      const orig = btn.textContent
      btn.textContent = '✓ COPIED'
      setTimeout(() => { btn.textContent = orig }, 1500)
    }).catch(() => { prompt('Copy this URL:', url) })
  },
})

updateStats()

// ─── Mobile panel toggle ──────────────────────────────────────────────────

const panelToggle = document.getElementById('panel-toggle')
const sidebarEl   = document.getElementById('sidebar')

panelToggle?.addEventListener('click', () => {
  const isOpen = sidebarEl.classList.toggle('panel-open')
  panelToggle.textContent = isOpen ? '×' : '≡'
})

// ─── Named presets ────────────────────────────────────────────────────────

const PRESET_KEY = 'pcs_presets'

function getPresets() {
  try { return JSON.parse(localStorage.getItem(PRESET_KEY) || '[]') } catch { return [] }
}

function savePreset() {
  const nameEl = document.getElementById('preset-name')
  const name   = nameEl?.value.trim() || `Preset ${getPresets().length + 1}`
  const snap    = {}
  for (const key of SHAREABLE) snap[key] = params[key]
  const list = getPresets()
  list.unshift({ name, snap, ts: Date.now() })
  if (list.length > 12) list.length = 12  // cap at 12
  localStorage.setItem(PRESET_KEY, JSON.stringify(list))
  if (nameEl) nameEl.value = ''
  renderPresets()
}

function loadPreset(snap) {
  for (const key of SHAREABLE) {
    if (snap[key] !== undefined) params[key] = snap[key]
  }
  const theme = COLOR_THEMES[params.colorTheme] || COLOR_THEMES.cityscan
  renderer.setClearColor(theme.bg, 1)
  scene.fog.color.setHex(theme.fog)
  rebuildCloud()
  // Re-sync every slider, toggle, button group and panel
  ui.sync()
}

function deletePreset(index) {
  const list = getPresets()
  list.splice(index, 1)
  localStorage.setItem(PRESET_KEY, JSON.stringify(list))
  renderPresets()
}

function renderPresets() {
  const container = document.getElementById('preset-list')
  if (!container) return
  const list = getPresets()
  container.innerHTML = ''
  if (list.length === 0) {
    container.innerHTML = '<div class="preset-empty">NO PRESETS SAVED</div>'
    return
  }
  list.forEach((p, i) => {
    const row = document.createElement('div')
    row.className = 'preset-row'
    const nameBtn = document.createElement('button')
    nameBtn.className = 'btn btn-secondary preset-load'
    nameBtn.textContent = p.name
    nameBtn.title = `Load "${p.name}"`
    nameBtn.addEventListener('click', () => loadPreset(p.snap))
    const delBtn = document.createElement('button')
    delBtn.className = 'btn btn-ghost preset-del'
    delBtn.textContent = '✕'
    delBtn.title = 'Delete'
    delBtn.addEventListener('click', () => deletePreset(i))
    row.appendChild(nameBtn)
    row.appendChild(delBtn)
    container.appendChild(row)
  })
}

document.getElementById('btn-preset-save')?.addEventListener('click', savePreset)
renderPresets()

// ─── Audio-reactive mode ──────────────────────────────────────────────────

let audioCtx = null, audioAnalyser = null, audioData = null, audioStream = null
let audioEnabled = false, audioStarting = false

async function enableAudio() {
  if (audioStarting) return
  audioStarting = true
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
    audioStream   = stream
    audioCtx      = new AudioContext()
    const source  = audioCtx.createMediaStreamSource(stream)
    audioAnalyser = audioCtx.createAnalyser()
    audioAnalyser.fftSize = 64
    source.connect(audioAnalyser)
    audioData     = new Uint8Array(audioAnalyser.frequencyBinCount)
    audioEnabled  = true
    const btn = document.getElementById('btn-audio')
    if (btn) { btn.textContent = '⏹ AUDIO ON'; btn.classList.add('mode-active') }
  } catch {
    alert('Microphone access denied or unavailable.')
  } finally {
    audioStarting = false
  }
}

function disableAudio() {
  audioEnabled = false
  // Stop the mic itself, not just the analyser, so the browser's mic indicator goes off
  if (audioStream) { audioStream.getTracks().forEach(t => t.stop()); audioStream = null }
  if (audioCtx) { audioCtx.close(); audioCtx = null }
  audioAnalyser = null; audioData = null
  cloud.audioAmpMul = 1
  cloud.audioSpeedMul = 1
  const btn = document.getElementById('btn-audio')
  if (btn) { btn.textContent = '▶ AUDIO'; btn.classList.remove('mode-active') }
}

function tickAudio() {
  if (!audioEnabled || !audioAnalyser) return
  audioAnalyser.getByteFrequencyData(audioData)
  const len  = audioData.length
  // Bass: first 25% of bins
  let bass = 0
  const bassEnd = Math.floor(len * 0.25)
  for (let i = 0; i < bassEnd; i++) bass += audioData[i]
  bass = bass / (bassEnd * 255)  // 0–1
  // Treble: upper 40% of bins
  let treble = 0
  const trebStart = Math.floor(len * 0.6)
  for (let i = trebStart; i < len; i++) treble += audioData[i]
  treble = treble / ((len - trebStart) * 255)  // 0–1

  // Bass → drift amplitude; treble → drift speed. Applied as multipliers so the
  // sliders, presets and share links keep the user's own values.
  cloud.audioAmpMul   = 1 + bass   * 2.5
  cloud.audioSpeedMul = 1 + treble * 1.5
}

document.getElementById('btn-audio')?.addEventListener('click', () => {
  if (audioEnabled) disableAudio()
  else enableAudio()
})

// ─── Animation loop ───────────────────────────────────────────────────────

const clock = new THREE.Clock()
let prevTime = 0

function animate() {
  requestAnimationFrame(animate)

  const elapsed = clock.getElapsedTime()
  const dt      = elapsed - prevTime
  prevTime      = elapsed

  controls.update()
  if (useOrtho) updatePointScale()
  tickAudio()
  updateGravityTarget()
  doRaycast()
  cloud.update(elapsed)

  if (params.autoSpin) {
    cloud.group.rotation.y += params.spinSpeed * dt
  }

  renderPass.camera = activeCamera
  if (bloomEnabled) {
    composer.render()
  } else {
    renderer.render(scene, activeCamera)
  }

  // FPS
  fpsFrames++
  const now = performance.now()
  if (now - fpsLast >= 500) {
    statFps.textContent = Math.round(fpsFrames / ((now - fpsLast) / 1000))
    fpsFrames = 0
    fpsLast = now
  }
}

animate()

// ─── Keyboard shortcuts ───────────────────────────────────────────────────

const STYLE_KEYS = {
  '1': 'organic', '2': 'structural',       '3': 'image',
  '4': 'crystal', '5': 'terrain',          '6': 'fractal', '7': 'galaxy',
  '8': 'reactiondiffusion', '9': 'fluid',  '0': 'lsystem',
}

function toggleShortcuts() {
  const el = document.getElementById('shortcuts-overlay')
  if (el) el.style.display = el.style.display === 'none' ? 'flex' : 'none'
}

document.getElementById('btn-help')?.addEventListener('click', toggleShortcuts)
document.getElementById('btn-ortho')?.addEventListener('click', toggleOrtho)

// Bloom controls
function setBloom(enabled) {
  bloomEnabled = enabled
  const btn = document.getElementById('btn-bloom')
  if (btn) { btn.classList.toggle('mode-active', enabled); btn.textContent = enabled ? 'ON' : 'OFF' }
  const ctrls = document.getElementById('bloom-controls')
  if (ctrls) ctrls.style.opacity = enabled ? '1' : '0.35'
}
document.getElementById('btn-bloom')?.addEventListener('click', () => setBloom(!bloomEnabled))

const bloomStrengthEl = document.getElementById('bloomStrength')
const bloomRadiusEl   = document.getElementById('bloomRadius')
const bloomThreshEl   = document.getElementById('bloomThreshold')

bloomStrengthEl?.addEventListener('input', () => {
  bloomPass.strength = parseFloat(bloomStrengthEl.value)
  const v = document.getElementById('bloomStrength-val')
  if (v) v.textContent = parseFloat(bloomStrengthEl.value).toFixed(1)
})
bloomRadiusEl?.addEventListener('input', () => {
  bloomPass.radius = parseFloat(bloomRadiusEl.value)
  const v = document.getElementById('bloomRadius-val')
  if (v) v.textContent = parseFloat(bloomRadiusEl.value).toFixed(2)
})
bloomThreshEl?.addEventListener('input', () => {
  bloomPass.threshold = parseFloat(bloomThreshEl.value)
  const v = document.getElementById('bloomThreshold-val')
  if (v) v.textContent = parseFloat(bloomThreshEl.value).toFixed(2)
})

// CRT overlay toggle
function toggleCRT() {
  const overlay = document.getElementById('crt-overlay')
  if (!overlay) return
  overlay.classList.toggle('crt-active')
  const btn = document.getElementById('btn-crt')
  if (btn) btn.classList.toggle('mode-active', overlay.classList.contains('crt-active'))
}
document.getElementById('btn-crt')?.addEventListener('click', toggleCRT)

document.getElementById('shortcuts-overlay')?.addEventListener('click', e => {
  if (e.target === e.currentTarget) toggleShortcuts()
})

document.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return
  if (e.ctrlKey || e.metaKey || e.altKey) return

  if (e.key === 'Escape') {
    const el = document.getElementById('shortcuts-overlay')
    if (el && el.style.display !== 'none') { el.style.display = 'none'; return }
  }

  if (e.key === '/' || e.key === '?') {
    e.preventDefault()
    toggleShortcuts()
    return
  }

  if (STYLE_KEYS[e.key]) {
    document.getElementById(`mode-${STYLE_KEYS[e.key]}`)?.click()
    return
  }

  switch (e.key.toLowerCase()) {
    case 'r': document.getElementById('btn-regenerate')?.click();       break
    case 'c': document.getElementById('btn-screenshot')?.click();       break
    case 'u': document.getElementById('btn-share')?.click();            break
    case 'p': document.getElementById('autoSpin')?.click();             break
    case 'n': document.getElementById('connectionsEnabled')?.click();   break
    case 'd': document.getElementById('driftEnabled')?.click();         break
    case 'o': toggleOrtho();                                            break
    case 'k': toggleCRT();                                              break
    case 'x': cloud.explode(new THREE.Vector3(0, 0, 0));               break
  }
})
