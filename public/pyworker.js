// Runs student Python in a separate thread using Pyodide (served from this app, works offline).
// Loaded as a module worker.
import { loadPyodide } from '/pyodide/pyodide.mjs';
let py;
const ready = (async () => {
  py = await loadPyodide({ indexURL: '/pyodide/' });
  py.runPython(`
def _check(expr, expected, ns):
    try:
        r = eval(expr, ns)
        e = eval(expected, {})
        return [bool(r == e), repr(r)]
    except BaseException as ex:
        return [False, type(ex).__name__ + ': ' + str(ex)]
`);
  postMessage({ type: 'ready' });
})();

onmessage = async (ev) => {
  await ready;
  const { id, mode, code, tests } = ev.data;
  const out = [];
  py.setStdout({ batched: s => out.push(s) });
  py.setStderr({ batched: s => out.push(s) });
  const ns = py.globals.get('dict')();
  try {
    py.runPython(code, { globals: ns });
  } catch (e) {
    const msg = String(e.message || e).trim().split('\n').slice(-3).join('\n');
    postMessage({ id, error: msg, output: out.join('\n') });
    return;
  }
  if (mode === 'run') { postMessage({ id, output: out.join('\n') }); return; }
  const check = py.globals.get('_check');
  const results = tests.map(t => {
    const r = check(t[0], t[1], ns).toJs();
    return { ok: !!r[0], got: String(r[1]) };
  });
  postMessage({ id, results, output: out.join('\n') });
};
