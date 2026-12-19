// 3D views for the Home Aware Atlas card: a cut-away dollhouse of the measured layout and a
// photographic Gaussian splat view, both with live projected device markers.
//
//   const view = mountScene(host, 'dollhouse' | 'photo', options);
//   view.update(partialOptions);   // atlas, story, states, layer, selected, splat, onRoom, onEntity
//   view.destroy();                // frees GPU resources, listeners and DOM
//
// The host is sized and positioned by the card; this module fills it.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Building } from './scene/building.js';
import { VIEWS, boxCorners, ease, framePoints, projectPoint } from './scene/camera.js';
import { litLights, markersFor, roomTints } from './scene/layers.js';
import { buildLayout, roomPoints } from './scene/layout.js';
import { MarkerLayer } from './scene/markers.js';
import { parseSplat } from './scene/splat.js';
import { SplatLayer } from './scene/splatMesh.js';
import { CSS, icon, resolveTones } from './scene/style.js';

const MODES = new Set(['dollhouse', 'photo']);
const LIGHT_POOL = 6;
const FLY_MS = 520;
const DAMPING = 0.12;
const TOOL_RESERVE = 56;

/** True when the browser can create a WebGL 2 context. */
export function supportsWebGL2(doc = globalThis.document) {
  try {
    const canvas = doc.createElement('canvas');
    const gl = canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false });
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function mountFallback(root, message) {
  const el = document.createElement('div');
  el.className = 'has3d-fallback';
  el.setAttribute('role', 'status');
  el.textContent = message;
  root.appendChild(el);
  return el;
}

const UNSUPPORTED = '3D needs WebGL 2, which is not available in this browser. The floor plan still works.';

export function mountScene(host, mode, options = {}) {
  if (!host || typeof host.appendChild !== 'function') throw new TypeError('mountScene needs a host element');
  if (!MODES.has(mode)) throw new TypeError(`unknown scene mode: ${mode}`);

  const root = document.createElement('div');
  root.className = 'has3d';
  root.dataset.mode = mode;
  const style = document.createElement('style');
  style.textContent = CSS;
  root.appendChild(style);
  host.appendChild(root);

  let opts = { ...options };
  let destroyed = false;

  const unsupported = () => {
    root.dataset.state = 'unsupported';
    mountFallback(root, UNSUPPORTED);
    return {
      update(next) { opts = { ...opts, ...next }; },
      destroy() { if (!destroyed) { destroyed = true; root.remove(); } },
      get debug() { return { state: 'unsupported' }; },
    };
  };

  if (!supportsWebGL2()) return unsupported();

  let renderer;
  try {
    // Multisampling multiplies the blended fragment work of splats and adds nothing to soft
    // Gaussians, so the photographic view renders without it.
    renderer = new THREE.WebGLRenderer({ antialias: mode !== 'photo', alpha: true, powerPreference: 'high-performance' });
  } catch {
    return unsupported();
  }
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  canvas.setAttribute('aria-roledescription', '3D view');
  root.appendChild(canvas);

  const tones = resolveTones(host);
  const scene = new THREE.Scene();
  const view = mode === 'photo' ? VIEWS.photo : VIEWS.dollhouse;
  const camera = new THREE.PerspectiveCamera(view.fov, 1, 0.05, 600);
  camera.position.set(6, 6, 6);

  const hemi = new THREE.HemisphereLight('#ffffff', '#b9ad9c', 1.9);
  const sun = new THREE.DirectionalLight('#fff4e5', 1.6);
  sun.position.set(-4, 10, 6);
  scene.add(hemi, sun);
  const lightPool = [];
  for (let i = 0; i < LIGHT_POOL; i++) {
    const p = new THREE.PointLight('#ffc978', 0, 7, 2);
    lightPool.push(p);
    scene.add(p);
  }

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = DAMPING;
  controls.screenSpacePanning = true;
  controls.minDistance = 0.4;
  controls.maxDistance = 120;
  controls.maxPolarAngle = mode === 'photo' ? Math.PI * 0.95 : Math.PI * 0.49;

  const markers = new MarkerLayer(root, { onEntity: (id) => opts.onEntity?.(id) });

  const note = document.createElement('div');
  note.className = 'has3d-note';
  note.setAttribute('role', 'status');
  root.appendChild(note);

  const hint = document.createElement('div');
  hint.className = 'has3d-hint';
  hint.textContent = 'Drag to turn. Pinch or scroll to zoom, two fingers or right-drag to move.';
  root.appendChild(hint);

  const tools = document.createElement('div');
  tools.className = 'has3d-tools';
  const toolButton = (name, label, onClick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = icon(name, 20);
    b.setAttribute('aria-label', label);
    b.title = label;
    b.dataset.action = name;
    b.addEventListener('click', (ev) => { ev.stopPropagation(); onClick(); });
    b.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    tools.appendChild(b);
    return b;
  };
  let topView = false;
  const topButton = toolButton('top', 'Top-down view', () => setTop(!topView));
  topButton.setAttribute('aria-pressed', 'false');
  toolButton('zoomIn', 'Zoom in', () => zoom(1 / 1.3));
  toolButton('zoomOut', 'Zoom out', () => zoom(1.3));
  toolButton('fit', 'Fit to view', () => fit(true));
  root.appendChild(tools);

  // --- State -----------------------------------------------------------------------------
  let layout = buildLayout(null);
  let building = null;
  let splat = null;
  let splatSource = null;
  let splatError = null;
  let width = 1, height = 1, drawW = 1, drawH = 1;
  let raf = 0;
  let frames = 0;
  let anim = null;
  let hasFramed = false;
  let lastMemory = null;
  // Resolution adapts while the view moves: slow frames lower the render scale, a still view
  // is redrawn once at full resolution.
  let scale = 1;
  let motionScale = 1;
  let lastFrameAt = 0;
  let wasMoving = false;
  let refineTimer = 0;
  let frameMs = 0;
  const lastEye = new THREE.Vector3(NaN, NaN, NaN);
  const lastTarget = new THREE.Vector3(NaN, NaN, NaN);
  const viewProj = new THREE.Matrix4();
  const tmpV = new THREE.Vector3();
  const sizeV = new THREE.Vector2();
  const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  const photoActive = () => mode === 'photo' && splat !== null;

  function request() {
    if (!raf && !destroyed) raf = requestAnimationFrame(frame);
  }

  function frame(now) {
    raf = 0;
    if (destroyed) return;
    frames++;
    let again = false;
    if (anim) {
      const t = reducedMotion ? 1 : Math.min(1, (now - anim.start) / FLY_MS);
      const k = ease(t);
      camera.position.lerpVectors(anim.fromPos, anim.toPos, k);
      controls.target.lerpVectors(anim.fromTarget, anim.toTarget, k);
      if (t >= 1) anim = null; else again = true;
    }
    // Damping is tuned per 60 Hz frame; slow frames get proportionally stronger damping so a
    // flick settles in the same wall time on a software renderer.
    const dt = wasMoving && lastFrameAt ? Math.min(250, now - lastFrameAt) : 16.7;
    controls.dampingFactor = 1 - Math.pow(1 - DAMPING, dt / 16.7);
    controls.update();
    // Damping tails below a millimeter are not worth another frame.
    const moved = !(camera.position.distanceToSquared(lastEye) + controls.target.distanceToSquared(lastTarget) < 1e-6);
    if (moved) again = true;
    lastEye.copy(camera.position);
    lastTarget.copy(controls.target);
    if (wasMoving && lastFrameAt) {
      frameMs = frameMs ? frameMs * 0.7 + dt * 0.3 : dt;
      if (frameMs > 55 && motionScale > 0.45) motionScale = Math.max(0.45, motionScale * 0.8);
      else if (frameMs < 24 && motionScale < 1) motionScale = Math.min(1, motionScale * 1.1);
    }
    if (again) {
      if (refineTimer) { clearTimeout(refineTimer); refineTimer = 0; }
      setScale(motionScale);
    }
    camera.updateMatrixWorld();
    if (building && !photoActive()) building.updateCutaway(camera.position);
    if (splat && photoActive()) {
      splat.prepare(camera, drawW, drawH);
      if (splat.stale) again = true;
    }
    renderer.render(scene, camera);
    viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    markers.layout(viewProj.elements, width, height);
    lastFrameAt = now;
    wasMoving = again;
    if (again) request();
    else if (scale < 1 && !refineTimer) {
      refineTimer = setTimeout(() => { refineTimer = 0; setScale(1); request(); }, 180);
    }
  }

  function setScale(s) {
    if (Math.abs(s - scale) < 0.02) return;
    scale = s;
    applySize();
  }

  function applySize() {
    const dpr = Math.min(globalThis.devicePixelRatio || 1, photoActive() ? 1.5 : 2) * scale;
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    renderer.getDrawingBufferSize(sizeV);
    drawW = sizeV.x; drawH = sizeV.y;
  }

  function resize() {
    const r = root.getBoundingClientRect();
    width = Math.max(1, Math.round(r.width));
    height = Math.max(1, Math.round(r.height));
    applySize();
    camera.aspect = width / height;
    // Keep the framed model clear of the tool column on the right.
    camera.setViewOffset(width, height, TOOL_RESERVE / 2, 0, width, height);
    camera.updateProjectionMatrix();
    if (!hasFramed && (layout.rooms.length || splat)) fit(false);
    request();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(root);

  // --- Camera ------------------------------------------------------------------------------
  function flyTo(position, target, animate) {
    if (!animate || reducedMotion) {
      anim = null;
      camera.position.fromArray(position);
      controls.target.fromArray(target);
    } else {
      anim = {
        start: performance.now(),
        fromPos: camera.position.clone(), toPos: new THREE.Vector3().fromArray(position),
        fromTarget: controls.target.clone(), toTarget: new THREE.Vector3().fromArray(target),
      };
    }
    request();
  }

  function currentAngles() {
    tmpV.subVectors(camera.position, controls.target);
    const r = tmpV.length() || 1;
    return {
      azimuth: (Math.atan2(tmpV.x, tmpV.z) * 180) / Math.PI,
      elevation: (Math.asin(Math.max(-1, Math.min(1, tmpV.y / r))) * 180) / Math.PI,
    };
  }

  function sceneBounds() {
    if (layout.bounds) return layout.bounds;
    if (splat?.parsed.bounds) return splat.parsed.bounds;
    return { min: [-2, 0, -2], max: [2, 2.5, 2] };
  }

  function fit(animate, keepAngles = false) {
    const preset = topView ? { ...VIEWS.top, fov: view.fov } : view;
    const angles = keepAngles ? { ...currentAngles(), fov: view.fov } : preset;
    const room = opts.selected ? layout.roomById.get(opts.selected) : null;
    const points = room ? roomPoints([room]) : layout.rooms.length ? roomPoints(layout.rooms) : boxCorners(sceneBounds());
    const f = framePoints(points, { ...angles, elevation: topView ? 89 : angles.elevation }, Math.max(0.2, (width - TOOL_RESERVE) / height), room ? 1.15 : 1.05);
    camera.near = Math.max(0.02, f.distance / 400);
    camera.far = f.distance * 20 + 50;
    camera.updateProjectionMatrix();
    flyTo(f.position, f.target, animate);
    hasFramed = true;
  }

  function setTop(on) {
    topView = on;
    topButton.setAttribute('aria-pressed', String(on));
    topButton.innerHTML = icon(on ? 'angled' : 'top', 20);
    const label = on ? 'Angled view' : 'Top-down view';
    topButton.setAttribute('aria-label', label);
    topButton.title = label;
    fit(true);
  }

  function zoom(factor) {
    tmpV.subVectors(camera.position, controls.target).multiplyScalar(factor);
    const d = Math.min(controls.maxDistance, Math.max(controls.minDistance, tmpV.length()));
    tmpV.setLength(d);
    flyTo(controls.target.clone().add(tmpV).toArray(), controls.target.toArray(), true);
  }

  function orbit(dAzimuth, dElevation) {
    const a = currentAngles();
    const r = camera.position.distanceTo(controls.target);
    const az = ((a.azimuth + dAzimuth) * Math.PI) / 180;
    const maxEl = (90 - (controls.maxPolarAngle * 180) / Math.PI);
    const el = (Math.max(maxEl + 0.5, Math.min(89, a.elevation + dElevation)) * Math.PI) / 180;
    camera.position.set(
      controls.target.x + r * Math.cos(el) * Math.sin(az),
      controls.target.y + r * Math.sin(el),
      controls.target.z + r * Math.cos(el) * Math.cos(az),
    );
    request();
  }

  // --- Content -----------------------------------------------------------------------------
  function rebuildLayout() {
    if (building) { scene.remove(building.group); building.dispose(); building = null; }
    layout = buildLayout(opts.atlas, opts.story);
    if (layout.rooms.length) {
      building = new Building(layout, tones);
      building.setMode(photoActive() ? 'photo' : 'dollhouse');
      building.setSelected(opts.selected ?? null);
      scene.add(building.group);
    }
    splat?.setClip(layout.clipY);
    const n = layout.rooms.length;
    canvas.setAttribute('aria-label', `${mode === 'photo' ? 'Photographic' : 'Dollhouse'} view of ${n} room${n === 1 ? '' : 's'}${layout.story != null ? ` on story ${layout.story}` : ''}. Drag or use the arrow keys to turn, plus and minus to zoom, F to fit.`);
    root.dataset.rooms = String(n);
  }

  function rebuildSplat() {
    if (splat) { scene.remove(splat.mesh); splat.dispose(); splat = null; }
    splatError = null;
    splatSource = opts.splat ?? null;
    if (mode !== 'photo' || !splatSource) return;
    try {
      const parsed = parseSplat(splatSource);
      if (!parsed.count) throw new RangeError('no visible splats');
      splat = new SplatLayer(parsed, renderer.capabilities.maxTextureSize);
      splat.setClip(layout.clipY);
      scene.add(splat.mesh);
    } catch (err) {
      splat = null;
      splatError = err;
    }
    building?.setMode(photoActive() ? 'photo' : 'dollhouse');
    resize();
  }

  function updateNote() {
    let text = '';
    if (!opts.atlas?.model) text = 'No Atlas import yet.';
    else if (!layout.rooms.length) text = 'This import has no rooms to show.';
    else if (mode === 'photo' && !splat) {
      if (splatError) text = `The photographic scene could not be read (${splatError.message}). Showing the measured layout.`;
      else if (opts.atlas.splat_url) text = 'Loading the photographic scene. Showing the measured layout until it arrives.';
      else text = 'This import has no photographic scene. Showing the measured layout.';
    }
    note.textContent = text;
    root.dataset.state = splatError ? 'splat-error' : layout.rooms.length ? 'ready' : 'empty';
  }

  function refreshLive() {
    const layer = opts.layer ?? 'lights';
    const states = opts.states ?? {};
    markers.set(markersFor(layer, opts.atlas, layout, states), tones, opts.selected ?? null);
    if (building) {
      building.setTints(roomTints(layer, opts.atlas, layout, states));
      building.setLinksVisible(layer === 'openings');
    }
    const lit = layer === 'lights' && !photoActive() ? litLights(opts.atlas, layout, states, LIGHT_POOL) : [];
    lightPool.forEach((light, i) => {
      const l = lit[i];
      light.intensity = l ? 2.5 + 6 * l.level : 0;
      if (l) light.position.set(l.position[0], l.position[1], l.position[2]);
    });
    request();
  }

  function selectRoom(id) {
    if (!layout.roomById.has(id)) return;
    opts.selected = id;
    building?.setSelected(id);
    refreshLive();
    fit(true, true);
    opts.onRoom?.(id);
  }

  // --- Input -------------------------------------------------------------------------------
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let down = null;
  const onPointerDown = (ev) => {
    down = { x: ev.clientX, y: ev.clientY, t: performance.now() };
    hint.hidden = true;
    anim = null;
  };
  const onPointerUp = (ev) => {
    if (!down || !building) { down = null; return; }
    const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y);
    const quick = performance.now() - down.t < 600;
    down = null;
    if (moved > 6 || !quick || ev.button > 0) return;
    const r = canvas.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects(building.pickables, false)[0];
    if (hit) selectRoom(hit.object.userData.roomId);
  };
  const onKey = (ev) => {
    const k = ev.key;
    if (k === 'ArrowLeft') orbit(-10, 0);
    else if (k === 'ArrowRight') orbit(10, 0);
    else if (k === 'ArrowUp') orbit(0, 6);
    else if (k === 'ArrowDown') orbit(0, -6);
    else if (k === '+' || k === '=') zoom(1 / 1.3);
    else if (k === '-' || k === '_') zoom(1.3);
    else if (k === 'f' || k === 'F' || k === '0') fit(true);
    else return;
    ev.preventDefault();
    hint.hidden = true;
  };
  const onContextLost = (ev) => { ev.preventDefault(); note.textContent = 'The 3D view paused because the graphics context was lost.'; };
  const onContextRestored = () => { updateNote(); request(); };
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('keydown', onKey);
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);
  controls.addEventListener('change', request);

  // --- Initial build -------------------------------------------------------------------------
  rebuildLayout();
  rebuildSplat();
  updateNote();
  refreshLive();
  resize();

  return {
    update(next = {}) {
      if (destroyed) return;
      const prev = opts;
      opts = { ...opts, ...next };
      const atlasChanged = 'atlas' in next && (next.atlas !== prev.atlas || next.atlas?.revision !== prev.atlas?.revision);
      const storyChanged = 'story' in next && next.story !== prev.story;
      const splatChanged = 'splat' in next && next.splat !== splatSource;
      const selectedChanged = 'selected' in next && (next.selected ?? null) !== (prev.selected ?? null);
      const modelChanged = atlasChanged && next.atlas?.model !== prev.atlas?.model;
      if (atlasChanged || storyChanged) rebuildLayout();
      if (splatChanged) rebuildSplat();
      if (atlasChanged || storyChanged || splatChanged) updateNote();
      if (selectedChanged) building?.setSelected(opts.selected ?? null);
      refreshLive();
      if (storyChanged || (modelChanged && !hasFramed) || (modelChanged && prev.atlas?.model == null)) fit(true);
      else if (selectedChanged) fit(true, true);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      clearTimeout(refineTimer);
      ro.disconnect();
      controls.removeEventListener('change', request);
      controls.dispose();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('keydown', onKey);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      if (building) { scene.remove(building.group); building.dispose(); building = null; }
      if (splat) { scene.remove(splat.mesh); splat.dispose(); splat = null; }
      markers.dispose();
      scene.clear();
      renderer.renderLists.dispose();
      lastMemory = { ...renderer.info.memory };
      renderer.dispose();
      renderer.forceContextLoss();
      root.remove();
    },
    get debug() {
      return {
        state: destroyed ? 'destroyed' : root.dataset.state,
        frames,
        rooms: layout.rooms.length,
        story: layout.story,
        splats: splat?.count ?? 0,
        drawnSplats: splat?.drawn ?? 0,
        sorts: splat?.sortCount ?? 0,
        sortMs: splat?.lastSortMs ?? 0,
        markers: markers.items.size,
        memory: destroyed ? lastMemory : { ...renderer.info.memory },
        calls: renderer.info.render.calls,
        camera: { position: camera.position.toArray(), target: controls.target.toArray() },
        topView,
        scale,
        motionScale,
        frameMs,
        /** CSS-pixel position of a world point in the current view, or null. */
        project(p) {
          camera.updateMatrixWorld();
          viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
          return projectPoint(p, viewProj.elements, width, height);
        },
      };
    },
  };
}
