// Visual effects: reduced-motion switch, confetti, count-up numbers, reveal animation, and lazy loading of the 3D scenes.
window.fx = (() => {
  const KEY = 'nx_reduce';
  let reduced = false;
  try {
    const saved = localStorage.getItem(KEY);
    reduced = saved === '1' || (saved === null && matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch {}
  const apply = () => document.body.classList.toggle('reduced', reduced);
  document.addEventListener('DOMContentLoaded', apply);
  if (document.body) apply();

  const webglOK = (() => {
    try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
  })();

  let mod = null;
  const load = async () => { if (!webglOK) return null; if (!mod) mod = import('/scene.js').catch(e => { console.warn('3D unavailable', e); return null; }); return mod; };

  let net = null, journey = null;
  function bgCanvas() {
    let c = document.getElementById('bg3d');
    if (!c) { c = document.createElement('canvas'); c.id = 'bg3d'; document.body.prepend(c); }
    return c;
  }

  function confetti() {
    if (reduced) return;
    const c = document.createElement('canvas');
    c.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:99';
    c.width = innerWidth; c.height = innerHeight; document.body.appendChild(c);
    const g = c.getContext('2d'), cols = ['#ff741f', '#6fc3ff', '#b6f36b', '#ffffff', '#ffd166'];
    const ps = Array.from({ length: 130 }, () => ({
      x: innerWidth / 2 + (Math.random() - 0.5) * 160, y: innerHeight * 0.55, vx: (Math.random() - 0.5) * 15, vy: -Math.random() * 16 - 5,
      s: Math.random() * 7 + 4, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4, c: cols[(Math.random() * cols.length) | 0],
    }));
    const t0 = performance.now();
    (function tick(now) {
      const dt = now - t0;
      g.clearRect(0, 0, c.width, c.height);
      ps.forEach(p => { p.vy += 0.45; p.x += p.vx; p.y += p.vy; p.vx *= 0.99; p.r += p.vr; g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c; g.globalAlpha = Math.max(0, 1 - dt / 2600); g.fillRect(-p.s / 2, -p.s / 3, p.s, p.s / 1.6); g.restore(); });
      if (dt < 2600) requestAnimationFrame(tick); else c.remove();
    })(t0);
  }

  function countUp(root = document) {
    root.querySelectorAll('[data-count]').forEach(el => {
      if (el.dataset.done) return; el.dataset.done = 1;
      const end = Number(el.dataset.count) || 0, suf = el.dataset.suffix || '', pre = el.dataset.prefix || '';
      if (reduced || !end) { el.textContent = pre + end + suf; return; }
      const t0 = performance.now(), dur = 800;
      (function step(now) {
        const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
        el.textContent = pre + Math.round(end * e) + suf;
        if (k < 1) requestAnimationFrame(step);
      })(t0);
    });
  }

  // fade-and-rise for cards as a screen appears
  let idx = 0, tReset = 0;
  function reveal(root) {
    const els = root.querySelectorAll('.card:not([data-r]),.kpi:not([data-r]),.day:not([data-r]),.hero:not([data-r]),.badge:not([data-r]),.podium>div:not([data-r])');
    els.forEach(el => { el.dataset.r = 1; el.classList.add('rise'); el.style.setProperty('--i', Math.min(idx++, 14)); });
    clearTimeout(tReset); tReset = setTimeout(() => { idx = 0; }, 120);
    countUp(root);
  }
  document.addEventListener('DOMContentLoaded', () => {
    const v = document.getElementById('view');
    if (v) new MutationObserver(() => requestAnimationFrame(() => reveal(v))).observe(v, { childList: true, subtree: true });
  });

  return {
    get reduced() { return reduced; }, webglOK, confetti, countUp, reveal,
    toggle() { reduced = !reduced; try { localStorage.setItem(KEY, reduced ? '1' : '0'); } catch {} apply(); this.dispose(); return reduced; },
    async network() {
      this.stopNetwork();
      document.body.classList.add('has3d');
      const m = await load(); if (!m) return;
      net = m.mountNetwork(bgCanvas(), { motion: !reduced });
    },
    stopNetwork() { if (net) { net.dispose(); net = null; } const c = document.getElementById('bg3d'); if (c) c.remove(); document.body.classList.remove('has3d'); },
    async journey(wrap, days, opts) {
      this.stopJourney();
      const m = await load();
      if (!m || !wrap.isConnected) { wrap.classList.add('no3d'); return false; }
      journey = m.mountJourney(wrap, days, { ...opts, motion: !reduced });
      if (!journey) wrap.classList.add('no3d');
      return !!journey;
    },
    stopJourney() { if (journey) { journey.dispose(); journey = null; } },
    dispose() { this.stopJourney(); },
  };
})();
