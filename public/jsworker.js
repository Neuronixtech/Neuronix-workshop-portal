// Runs student JavaScript in a separate thread so an infinite loop cannot freeze the page.
postMessage({ type: 'ready' });
onmessage = (ev) => {
  const { id, mode, code, tests } = ev.data;
  const out = [];
  const log = (...a) => out.push(a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
  const con = { log, error: log, warn: log, info: log };
  try {
    if (mode === 'run') { new Function('console', code)(con); postMessage({ id, output: out.join('\n') }); return; }
    const results = tests.map(t => {
      try {
        const r = new Function('console', code + '\n;return (' + t[0] + ');')(con);
        const got = JSON.stringify(r === undefined ? null : r);
        const exp = JSON.stringify(JSON.parse(t[1]));
        return { ok: got === exp, got };
      } catch (e) { return { ok: false, got: String(e) }; }
    });
    postMessage({ id, results, output: out.join('\n') });
  } catch (e) { postMessage({ id, error: String(e), output: out.join('\n') }); }
};
