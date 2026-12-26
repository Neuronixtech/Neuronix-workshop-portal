// 3D scenes for the portal (three.js). Loaded lazily by fx.js; if WebGL is missing the portal still works without it.
import * as THREE from '/vendor/three/three.module.js';

const ORANGE = 0xff741f, SKY = 0x6fc3ff, LIME = 0xb6f36b;

function makeRenderer(canvas) {
  try {
    const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    return r;
  } catch { return null; }
}

// Runs a draw function only while the canvas is on screen and the tab is visible.
function loop(el, draw) {
  let raf = 0, onScreen = true, dead = false;
  const t0 = performance.now();
  const frame = () => {
    raf = 0;
    if (dead || !onScreen || document.hidden) return;
    draw((performance.now() - t0) / 1000);
    raf = requestAnimationFrame(frame);
  };
  const kick = () => { if (!raf && !dead && onScreen && !document.hidden) raf = requestAnimationFrame(frame); };
  const io = new IntersectionObserver(es => { onScreen = es[0].isIntersecting; kick(); }, { threshold: 0.01 });
  io.observe(el);
  document.addEventListener('visibilitychange', kick);
  kick();
  return () => { dead = true; cancelAnimationFrame(raf); io.disconnect(); document.removeEventListener('visibilitychange', kick); };
}

function disposeScene(scene, renderer) {
  scene.traverse(o => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m.map) m.map.dispose(); m.dispose(); }); }
  });
  renderer.dispose();
  try { renderer.forceContextLoss(); } catch {}
}

// ------------------------------------------------------------------ login background: a glowing neural network
export function mountNetwork(canvas, { motion = true } = {}) {
  const renderer = makeRenderer(canvas);
  if (!renderer) return null;
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(55, 1, 0.1, 100);
  cam.position.z = 15;

  const N = 80, pts = [], pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const p = new THREE.Vector3((Math.random() - 0.5) * 24, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 12);
    pts.push(p); pos.set([p.x, p.y, p.z], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const points = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.34, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));

  const seg = [];
  for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) if (pts[i].distanceTo(pts[j]) < 4.6) seg.push(pts[i].x, pts[i].y, pts[i].z, pts[j].x, pts[j].y, pts[j].z);
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(seg), 3));
  const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x4aa8e8, transparent: true, opacity: 0.2, depthWrite: false }));

  const group = new THREE.Group(); group.add(points, lines); scene.add(group);
  const cO = new THREE.Color(ORANGE), cS = new THREE.Color(SKY);
  let mx = 0, my = 0, tx = 0, ty = 0;
  const onMove = e => { tx = (e.clientX / innerWidth - 0.5) * 2; ty = (e.clientY / innerHeight - 0.5) * 2; };
  addEventListener('pointermove', onMove);
  const size = () => { renderer.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); };
  size(); addEventListener('resize', size);

  const stop = loop(canvas, t => {
    const m = motion ? 1 : 0;
    mx += (tx - mx) * 0.04; my += (ty - my) * 0.04;
    group.rotation.y = t * 0.05 * m + mx * 0.25;
    group.rotation.x = my * 0.12;
    for (let i = 0; i < N; i++) {
      const c = i % 6 === 0 ? cO : cS, k = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 1.4 * m + i * 1.7));
      col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k;
    }
    geo.attributes.color.needsUpdate = true;
    renderer.render(scene, cam);
  });
  return { dispose() { stop(); removeEventListener('pointermove', onMove); removeEventListener('resize', size); disposeScene(scene, renderer); } };
}

// ------------------------------------------------------------------ dashboard: the 17-day journey as a 3D helix
function numberSprite(text, color = '#ffffff') {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = color; g.font = '700 34px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(String(text), 32, 34);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false }));
  s.scale.set(0.62, 0.62, 1); s.renderOrder = 10;
  return s;
}

// days: [{day, title, open, done}], opts: {streak, motion, onPick(day), onHover(day|null, x, y)}
export function mountJourney(wrap, days, opts = {}) {
  const canvas = wrap.querySelector('canvas');
  const renderer = makeRenderer(canvas);
  if (!renderer) return null;
  const { motion = true, streak = 0 } = opts;
  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
  cam.position.set(0, 0.5, 17);
  scene.add(new THREE.AmbientLight(0xffffff, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(5, 8, 10); scene.add(sun);

  const root = new THREE.Group(); scene.add(root);
  // long courses are packed tighter so the whole helix stays in view
  const n = days.length, R = 3.6, STEP = Math.min(0.62, 9.92 / Math.max(1, n - 1)), small = n > 30 ? 0.62 : 1;
  const spot = i => { const a = i * 0.66; return new THREE.Vector3(Math.cos(a) * R, (i - (n - 1) / 2) * STEP, Math.sin(a) * R); };
  const curve = new THREE.CatmullRomCurve3(days.map((_, i) => spot(i)));
  let lastDone = -1; days.forEach((d, i) => { if (d.done && lastDone === i - 1) lastDone = i; });
  root.add(new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(160, n * 8), 0.05, 8, false), new THREE.MeshBasicMaterial({ color: 0x2a4575 })));
  if (lastDone >= 0) {
    const part = new THREE.CatmullRomCurve3(days.slice(0, lastDone + 1).map((_, i) => spot(i)));
    if (lastDone >= 1) root.add(new THREE.Mesh(new THREE.TubeGeometry(part, 120, 0.075, 8, false), new THREE.MeshBasicMaterial({ color: ORANGE })));
  }
  const currentIdx = (() => { let c = -1; days.forEach((d, i) => { if (d.open && !d.done) c = i; }); return c; })();

  const nodes = days.map((d, i) => {
    const state = d.done ? 'done' : d.open ? 'open' : 'locked';
    const color = state === 'done' ? ORANGE : state === 'open' ? SKY : 0x3a4f78;
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.4 * small, 28, 28),
      new THREE.MeshStandardMaterial({ color, emissive: state === 'locked' ? 0x000000 : color, emissiveIntensity: state === 'locked' ? 0 : 0.55, roughness: 0.35, metalness: 0.15 }));
    m.position.copy(spot(i)); m.userData = { i, day: d.day, state };
    const s = numberSprite(d.day, state === 'locked' ? '#9fb3d9' : '#ffffff'); s.position.copy(m.position); s.scale.multiplyScalar(small);
    root.add(m, s);
    return m;
  });

  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial({ color: ORANGE, wireframe: true, transparent: true, opacity: 0.8 }));
  const coreScale = 0.7 + Math.min(streak, 14) * 0.06; core.scale.setScalar(coreScale);
  const core2 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 0), new THREE.MeshBasicMaterial({ color: SKY }));
  root.add(core, core2);

  const dustN = 220, dp = new Float32Array(dustN * 3);
  for (let i = 0; i < dustN; i++) { const a = Math.random() * 6.28, r = 2 + Math.random() * 6; dp.set([Math.cos(a) * r, (Math.random() - 0.5) * 11, Math.sin(a) * r], i * 3); }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
  const dust = new THREE.Points(dg, new THREE.PointsMaterial({ size: 0.06, color: 0x9fd2ff, transparent: true, opacity: 0.7, depthWrite: false }));
  root.add(dust);

  const size = () => {
    const w = wrap.clientWidth || 600, h = wrap.clientHeight || 380;
    renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
    cam.position.z = w < 520 ? 21 : 17;
  };
  size();
  const ro = new ResizeObserver(size); ro.observe(wrap);

  // drag to spin, hover to see, click to open a day
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  let hover = -1, drag = false, moved = 0, lastX = 0, vel = 0, spin = 0;
  const pick = e => {
    const r = canvas.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, cam);
    const h = ray.intersectObjects(nodes, false)[0];
    return h ? h.object.userData.i : -1;
  };
  const down = e => { drag = true; moved = 0; lastX = e.clientX; try { canvas.setPointerCapture(e.pointerId); } catch {} };
  const move = e => {
    if (drag) { const dx = e.clientX - lastX; lastX = e.clientX; moved += Math.abs(dx); vel = dx * 0.006; spin += vel; return; }
    const h = pick(e);
    if (h !== hover) { hover = h; canvas.style.cursor = h >= 0 ? 'pointer' : 'grab'; }
    opts.onHover && opts.onHover(h >= 0 ? days[h] : null, e.clientX, e.clientY);
  };
  const up = e => {
    const wasDrag = moved > 5; drag = false;
    if (!wasDrag) { const h = pick(e); if (h >= 0 && opts.onPick) opts.onPick(days[h]); }
  };
  const leave = () => { hover = -1; opts.onHover && opts.onHover(null); };
  canvas.addEventListener('pointerdown', down); canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointerleave', leave);
  canvas.style.cursor = 'grab';

  // start facing the current day
  const focus = currentIdx >= 0 ? currentIdx : Math.max(0, lastDone);
  spin = -(focus * 0.66) + Math.PI / 2;
  const stop = loop(wrap, t => {
    const m = motion ? 1 : 0;
    if (!drag) { spin += vel; vel *= 0.94; spin += 0.0035 * m; }
    root.rotation.y = spin;
    root.position.y = Math.sin(t * 0.8) * 0.12 * m;
    core.rotation.x = t * 0.6 * m; core.rotation.y = t * 0.8 * m;
    core2.scale.setScalar(1 + Math.sin(t * 2.2) * 0.12 * m);
    dust.rotation.y = -t * 0.05 * m;
    nodes.forEach((nd, i) => {
      const target = i === hover ? 1.4 : i === currentIdx ? 1.15 + 0.15 * Math.sin(t * 3.2) * m : 1;
      nd.scale.setScalar(nd.scale.x + (target - nd.scale.x) * 0.15);
    });
    renderer.render(scene, cam);
  });
  return {
    dispose() {
      stop(); ro.disconnect();
      canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointerleave', leave);
      disposeScene(scene, renderer);
    },
  };
}
