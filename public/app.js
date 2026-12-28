'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const view = () => $('#view');
let me = null, settings = {}, milestones = [];

// ---------------------------------------------------------------- helpers
async function api(path, method = 'GET', body) {
  const opt = { method, credentials: 'same-origin' };
  if (method !== 'GET') { opt.headers = { 'Content-Type': 'application/json' }; opt.body = JSON.stringify(body || {}); }
  if (path.startsWith('/admin/')) opt.headers = { ...opt.headers, 'X-Batch': String(batchId()), ...(location.hash === '#/admin/content' && contentSel.id ? { 'X-Course': String(contentSel.id) } : {}) };
  const r = await fetch('/api' + path, opt);
  let data = {};
  try { data = await r.json(); } catch {}
  if (!r.ok) {
    if (r.status === 401 && path !== '/login') { me = null; location.hash = '#/login'; }
    if (r.status === 403 && data.error === 'pending') { me.approved = false; route(); }
    if (r.status === 403 && (data.error === 'nobatch' || data.error === 'notstarted')) loadMe().then(route).catch(() => {});
    if (r.status === 403 && data.error === 'password') { me.must_change = true; location.hash = '#/password'; }
    if (r.status === 403 && data.error === 'undertaking') { me.undertaking = false; location.hash = '#/undertaking'; }
    throw new Error(data.error || 'Something went wrong');
  }
  return data;
}
let toastT;
function toast(msg, bad) {
  const t = $('#toast'); t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '');
  clearTimeout(toastT); toastT = setTimeout(() => (t.className = ''), 3200);
}
const fail = e => toast(e.message, true);
const fmtDate = s => (s ? new Date(s.replace(' ', 'T') + 'Z').toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '');
const pctBar = p => `<div class="bar"><i style="width:${Math.max(0, Math.min(100, p || 0))}%"></i></div>`;
const trackColor = t => ({ Python: '#ff741f', 'Full Stack': '#4aa8e8', 'AI / ML': '#7bc043' }[t] || ['#8b6fd6', '#2bb3a3', '#d9668f', '#c99a2e'][[...String(t)].reduce((a, c) => a + c.charCodeAt(0), 0) % 4]);
const flameSvg = (cls = '') => `<svg class="flame ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2c1 3.5-1.5 5-3 7.2C7.2 11.7 6 13.5 6 16a6 6 0 0 0 12 0c0-2.4-1-4-2.2-5.4-.4 1.6-1.3 2.4-2.3 2.9.6-3.6-.2-8.2-1.5-11.5z" fill="#ff741f"/><path d="M12 22a3.5 3.5 0 0 0 3.5-3.5c0-1.9-1.4-2.7-2.3-4.2-.6 1-2.2 2-2.9 3.3A3.5 3.5 0 0 0 12 22z" fill="#ffd166"/></svg>`;
const linkify = t => esc(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
const WDN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const fmtClassDate = d => { if (!d) return 'Date to be announced'; const x = new Date(d + 'T00:00:00Z'); return `${WDN[x.getUTCDay()]} ${x.getUTCDate()} ${x.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })} ${x.getUTCFullYear()}`; };
const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const ago = d => { if (!d) return 'never'; const n = Math.round((new Date(todayIST()) - new Date(d)) / 86400000); return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n + ' days ago'; };
function download(name, text, type = 'text/csv') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + text], { type })); a.download = name; a.click();
}

// ---------------------------------------------------------------- code runner (web workers)
const runners = {};
function getRunner(lang) {
  if (runners[lang]) return runners[lang];
  const w = lang === 'python' ? new Worker('/pyworker.js', { type: 'module' }) : new Worker('/jsworker.js');
  const r = { w, id: 0, pending: new Map() };
  r.ready = new Promise((res, rej) => {
    w.onmessage = e => {
      if (e.data.type === 'ready') return res();
      const p = r.pending.get(e.data.id);
      if (p) { clearTimeout(p.t); r.pending.delete(e.data.id); p.res(e.data); }
    };
    w.onerror = () => rej(new Error('The code engine failed to load'));
    setTimeout(() => rej(new Error('The code engine took too long to load. Check your internet and reload.')), 120000);
  });
  runners[lang] = r;
  return r;
}
async function runCode(lang, mode, code, tests) {
  const r = getRunner(lang);
  try { await r.ready; } catch (e) { delete runners[lang]; return { error: e.message }; }
  return new Promise(res => {
    const id = ++r.id;
    const t = setTimeout(() => { r.w.terminate(); delete runners[lang]; res({ error: 'Stopped: your code ran for more than 8 seconds. Check for an infinite loop.' }); }, 8000);
    r.pending.set(id, { res, t });
    r.w.postMessage({ id, mode, code, tests });
  });
}

// ---------------------------------------------------------------- layout
function renderTop() {
  const ready = isReady();
  const nav = !me ? [] : me.role === 'admin'
    ? [['#/admin', 'Overview'], ['#/admin/students', 'Students'], ['#/admin/schedule', 'Schedule'], ['#/admin/content', 'Content'], ['#/admin/assignments', 'Assignments'], ['#/admin/reviews', 'Reviews'], ['#/admin/final', 'Final test'], ['#/admin/doubts', 'Doubts'], ['#/admin/report', 'Report'], ['#/admin/settings', 'Settings']]
    : !ready ? [] : [['#/', 'Home'], ['#/classes', 'Classes'], ['#/practice', 'Practice'], ['#/assignments', 'Assignments'], ['#/playground', 'Playground'], ['#/projects', 'Projects'], ['#/final', 'Final test'], ['#/leaderboard', 'Leaderboard']];
  const cur = location.hash || '#/';
  const on = h => cur === h || (h === '#/' && cur.startsWith('#/day/')) || (h === '#/admin/students' && cur.startsWith('#/admin/student/')) || (!['#/', '#/admin'].includes(h) && cur.startsWith(h));
  $('#top').classList.remove('open');
  $('#top').innerHTML = `<a class="logo" href="#/"><img src="/logo.png" alt="Neuronix Technology"></a>
  ${nav.length ? '<button type="button" id="menu-btn" class="ghost sm" data-act="menu" aria-expanded="false">&#9776; Menu</button>' : ''}
  <nav>${nav.map(([h, t]) => `<a href="${h}" class="${on(h) ? 'on' : ''}">${t}</a>`).join('')}</nav>
  ${me ? `<div class="who">${me.role === 'admin' ? batchPicker() + (me.must_change ? '' : bellHtml()) : ''}${ready ? `<span class="flamechip ${me.streak ? '' : 'off'}" id="flame" title="Your learning streak">${flameSvg(me.streak ? '' : 'off')}<b>${me.streak || 0}</b></span>` : ''}
  <span class="uname">${esc(me.name)}</span> ${me.role === 'admin' ? '<span class="pill">Admin</span>' : ''}
  ${me.must_change ? '' : '<a href="#/account" style="color:#cfd8ee">Account</a>'}<button class="ghost sm" data-act="motion" title="Turn animations on or off">${fx.reduced ? 'Motion off' : 'Motion on'}</button><button class="ghost sm" data-act="logout">Log out</button></div>` : ''}${ready && me.batch.state === 'ended' ? '<div class="ended" style="flex-basis:100%">Your batch has ended. You can view your work but not submit anything new.</div>' : ''}`;
  if (me && me.role === 'admin') drawBell();
}
const isReady = () => !!(me && me.role === 'student' && me.approved && !me.must_change && me.undertaking && me.batch && me.batch.state !== 'upcoming');
async function loadMe() {
  const d = await api('/me');
  me = d.user; me.batch = d.batch; settings = d.settings; milestones = d.milestones;
  return me;
}

async function boot() {
  try { await loadMe(); } catch { me = null; }
  route();
  checkDoubts();
}
window.addEventListener('hashchange', route);

const timers = [];
const every = (fn, ms) => { fn(); timers.push(setInterval(fn, ms)); };
function clearTimers() { while (timers.length) clearInterval(timers.pop()); } // also cancels timeouts

async function route() {
  const h = location.hash || '#/';
  clearTimers(); fx.dispose();
  if (h !== '#/login' && h !== '#/register') fx.stopNetwork();
  const ready = isReady();
  ready ? mountChat() : unmountChat();
  if (!me) { renderTop(); return h === '#/register' ? renderRegister() : h === '#/login' ? renderLogin() : (location.hash = '#/login'); }
  if (h === '#/login' || h === '#/register') return (location.hash = me.role === 'admin' ? '#/admin' : '#/');
  renderTop();
  window.scrollTo(0, 0);
  try {
    if (me.role === 'admin') {
      await loadBatches(); renderTop(); checkDoubts();
      if (h === '#/account') return await renderAccount();
      if (h === '#/admin/settings') return await adminSettings();
      if (h.startsWith('#/admin/course/')) return await adminCourse(h.split('/').pop());
      if (h === '#/admin/students') return await adminStudents();
      if (h.startsWith('#/admin/student/')) return await adminStudent(h.split('/').pop());
      if (h === '#/admin/schedule') return await adminSchedule();
      if (h === '#/admin/content') return await adminContent();
      if (h === '#/admin/assignments') return await adminAssignments();
      if (h === '#/admin/reviews') return await adminReviews();
      if (h === '#/admin/doubts') return await adminDoubts();
      if (h === '#/admin/final') return await adminFinal();
      if (h === '#/admin/report') return await adminReport();
      if (h !== '#/admin') return (location.hash = '#/admin');
      return await adminOverview();
    }
    if (!me.approved) return renderPending();
    if (me.must_change) return h === '#/password' ? renderPassword(true) : (location.hash = '#/password');
    if (!me.undertaking) return h === '#/undertaking' ? await renderUndertaking() : (location.hash = '#/undertaking');
    if (h === '#/password' || h === '#/undertaking') return (location.hash = '#/');
    if (h === '#/account') return await renderAccount();
    if (!isReady()) return renderNoBatch();
    if (h === '#/practice') return await renderPractice();
    if (h === '#/sunday') return await renderSunday();
    if (h.startsWith('#/day/')) { const p = h.split('/'); return await renderDay(Number(p[2]), p[3]); }
    if (h === '#/final') return await renderFinal();
    if (h === '#/classes') return await renderClasses();
    if (h === '#/assignments') return await renderAssignments();
    if (h === '#/playground') return renderPlayground();
    if (h === '#/projects') return await renderProjects();
    if (h === '#/leaderboard' || h === '#/scoreboard') return await renderLeaderboard();
    return await renderDashboard();
  } catch (e) { if (e.message !== 'password' && e.message !== 'undertaking') view().innerHTML = `<div class="card"><b>${esc(e.message)}</b></div>`; }
}

// ---------------------------------------------------------------- login / password / undertaking
function renderLogin() {
  view().innerHTML = `<div class="loginHead"><h1>Learn. Build. Level up.</h1><p>${esc(settings.workshop_name || '17-Day Python to AI/ML Workshop')}</p></div>
  <div class="card login" style="margin-top:22px"><img src="/logo.png" alt="Neuronix Technology">
  <h2 style="text-align:center">Workshop Portal</h2>
  <form id="lf"><label for="em">Email</label><input id="em" type="email" autocomplete="username" required>
  <label for="pw">Password</label><input id="pw" type="password" autocomplete="current-password" required>
  <div class="err" id="le"></div><button style="width:100%;margin-top:8px">Log in</button></form>
  <p class="muted small" style="text-align:center;margin-bottom:0">New student? <a href="#/register">Register here</a>. An admin will approve your account before you can start.</p></div>`;
  fx.network();
  $('#lf').onsubmit = async e => {
    e.preventDefault();
    try {
      const d = await api('/login', 'POST', { email: $('#em').value, password: $('#pw').value });
      await loadMe();
      location.hash = d.user.role === 'admin' ? '#/admin' : '#/'; route();
    } catch (err) { $('#le').textContent = err.message; }
  };
}

function renderRegister() {
  view().innerHTML = `<div class="card login"><img src="/logo.png" alt="Neuronix Technology"><h2 style="text-align:center">Student registration</h2>
  <p class="muted small" style="text-align:center">Register now. You can use the portal after an admin approves your account.</p>
  <form id="rf"><label for="rn">Full name</label><input id="rn" required maxlength="100">
  <div class="grid g2"><div><label for="ru">USN</label><input id="ru" maxlength="30"></div><div><label for="rb">Branch</label><input id="rb" maxlength="60"></div></div>
  <label for="rm">Mobile</label><input id="rm" type="tel" maxlength="20">
  <label for="re">Email (used to log in)</label><input id="re" type="email" autocomplete="username" required>
  <div class="err" id="rerr"></div><button style="width:100%;margin-top:8px">Register</button></form>
  <p class="muted small" style="text-align:center;margin-bottom:0">Already registered? <a href="#/login">Log in</a></p></div>`;
  fx.network();
  $('#rf').onsubmit = async e => {
    e.preventDefault();
    try {
      await api('/register', 'POST', { name: $('#rn').value, usn: $('#ru').value, branch: $('#rb').value, mobile: $('#rm').value, email: $('#re').value });
      view().innerHTML = `<div class="card login"><h2>Registration sent</h2><p>Thank you! Your account is waiting for admin approval. Once approved, log in with <b>${esc($('#re').value)}</b> and the default password given by your trainer. You can change it any time under Account.</p><a class="btn" href="#/login">Go to login</a></div>`;
    } catch (err) { $('#rerr').textContent = err.message; }
  };
}
function renderPending() {
  view().innerHTML = `<div class="card login"><h2>Waiting for approval</h2>
  <p>Hi ${esc(me.name)}, your registration has been received. An admin needs to approve it before you can open the workshop. Please check back soon.</p>
  <button id="chk">Check again</button></div>`;
  $('#chk').onclick = async () => {
    try { await loadMe(); if (me.approved) { toast('Approved! Welcome.'); route(); } else toast('Still waiting for approval'); }
    catch (err) { fail(err); }
  };
}

function renderPassword(forced) {
  view().innerHTML = `<div class="card login"><h2>${forced ? 'Set your own password' : 'Change password'}</h2>
  ${forced ? '<p class="muted">For safety, please replace the password your trainer gave you.</p>' : ''}
  <form id="pf"><label>Current password</label><input id="cp" type="password" autocomplete="current-password" required>
  <label>New password (at least 8 characters)</label><input id="np" type="password" minlength="8" autocomplete="new-password" required>
  <div class="err" id="pe"></div><button style="margin-top:8px">Save password</button></form></div>`;
  $('#pf').onsubmit = async e => {
    e.preventDefault();
    try { await api('/password', 'POST', { current: $('#cp').value, next: $('#np').value }); me.must_change = false; toast('Password changed'); location.hash = me.role === 'admin' ? '#/admin' : '#/'; route(); }
    catch (err) { $('#pe').textContent = err.message; }
  };
}
const renderAccount = () => renderPassword(false);

async function renderUndertaking() {
  const d = await api('/undertaking');
  const u = d.text;
  view().innerHTML = `<div class="card"><h1>${esc(u.title)}</h1>
  <p class="muted">Please read this carefully. You must accept it once before you can start the workshop.</p>
  <p><b>To,</b> The Chief Executive Officer, Neuronix Technology, Raghavendra Colony, Bagalkot Road, Bijapur 586101</p>
  <div class="clauses"><p>${esc(u.intro)}</p>${u.clauses.map((c, i) => `<p><b>${i + 1}. ${esc(c[0])}.</b> ${esc(c[1])}</p>`).join('')}</div>
  <h3 style="margin-top:20px">Sign online</h3>
  <p class="small muted">Name on file: <b>${esc(me.name)}</b>${me.usn ? ' · USN ' + esc(me.usn) : ''}. If you are under 18, your parent or guardian must also sign the printed copy that your college collects.</p>
  <label for="sn">Type your full name to sign</label><input id="sn" placeholder="${esc(me.name)}">
  <label class="opt" style="margin-top:12px"><input type="checkbox" id="ag"> I have read and understood this undertaking and I agree to it voluntarily.</label>
  <div class="err" id="ue"></div><button id="ub">I agree and sign</button></div>`;
  $('#ub').onclick = async () => {
    try { await api('/undertaking', 'POST', { name: $('#sn').value, agree: $('#ag').checked }); await loadMe(); toast('Undertaking signed. Welcome!'); location.hash = '#/'; route(); }
    catch (err) { $('#ue').textContent = err.message; }
  };
}

// ---------------------------------------------------------------- student: a day
let dayState = { n: 0, tab: 'lesson', data: null };
async function renderDay(n, tab) {
  if (dayState.n !== n) dayState = { n, tab: 'lesson', data: null };
  if (['lesson', 'code', 'quiz'].includes(tab)) dayState.tab = tab;
  dayState.data = await api('/days/' + n);
  drawDay();
}
function drawDay() {
  const { day, challenges, quiz } = dayState.data, tab = dayState.tab;
  const tabs = [['lesson', 'Lesson'], ['code', `Coding (${challenges.length})`], ['quiz', `Quiz (${quiz.questions.length})`]];
  view().innerHTML = `<p><a href="#/">&larr; All days</a></p><div class="row"><span class="pill" style="background:${trackColor(day.track)}">${esc(day.track)}</span><span class="muted">Day ${day.day} of ${courseLength()}</span></div>
  <h1 style="margin-top:8px">${esc(day.title)}</h1><p class="muted">${esc(day.summary)}</p>
  <div class="tabs">${tabs.map(([k, t]) => `<button data-act="tab" data-k="${k}" class="${tab === k ? 'on' : ''}">${t}</button>`).join('')}</div>
  <div id="pane"></div>`;
  const pane = $('#pane');
  const cl = dayState.data.class;
  const classInfo = cl && cl.class_date ? `<div class="card lift"><div class="eyebrow">Class details</div><div class="big">${fmtClassDate(cl.class_date)} &middot; ${esc(cl.start_time)} to ${esc(cl.end_time)} IST</div>
    <div class="small muted">${esc(cl.mode)}${cl.venue ? ' &middot; ' + esc(cl.venue) : ''}${cl.trainer ? ' &middot; Trainer: ' + esc(cl.trainer) : ''}</div>${cl.notes ? `<p>${esc(cl.notes)}</p>` : ''}${cl.materials ? `<p><b>Materials:</b> ${linkify(cl.materials)}</p>` : ''}</div>` : '';
  if (tab === 'lesson') pane.innerHTML = `${classInfo}<div class="card lesson">${day.lesson}</div><button class="ghost" data-act="asknex" data-topic="${esc(day.title)}">Ask Nex about this lesson</button>`;
  if (tab === 'code') pane.innerHTML = challenges.length ? challenges.map(challengeCard).join('') : '<div class="card muted">There are no coding challenges for this day.</div>';
  if (tab === 'quiz') pane.innerHTML = quizCard(quiz);
}
// Messages for Run and Check, shared by day tasks, practice and the weekend challenge.
const runText = r => r.error
  ? (r.output ? r.output + '\n' : '') + 'Error: ' + r.error
  : (r.output ? r.output + '\n\n' : '') + 'Your code ran without errors. Press "Check and save" to run the tests.';
// Old pass/fail marks describe the old code, so a new run puts the list back to plain.
const idleTests = tests => tests.map(t => `<div class="test"><span class="ic">&bull;</span><span>${esc(t[2] || t[0])}${t[2] ? '' : ' &rarr; ' + esc(t[1])}</span></div>`).join('');
// Every test failing with the same error means the student's own code stops before any test can run.
const crashText = results => {
  const got = results[0] && results[0].got;
  return /^\w*Error\b/.test(got || '') && results.every(x => !x.ok && x.got === got)
    ? 'Your code has an error, so no test can pass:\n' + got + '\nCheck the spelling of names in your whole code, including any extra lines below your function.' : '';
};
function challengeCard(c) {
  const m = c.mine;
  return `<div class="card" id="ch${c.id}"><div class="row" style="justify-content:space-between"><h3 style="margin:0">${esc(c.title)}</h3>
  <span><span class="chip">${c.lang === 'python' ? 'Python' : 'JavaScript'}</span> <span class="chip ${m && m.passed === m.total ? 'ok' : ''}" id="best${c.id}">${m ? `Best ${m.score}/${c.marks} marks` : `${c.marks} marks`}</span></span></div>
  <p>${esc(c.prompt)}</p>
  <textarea class="code" id="code${c.id}" spellcheck="false">${esc(m && m.code ? m.code : c.starter)}</textarea>
  <div class="row" style="margin-top:10px"><button data-act="run" data-id="${c.id}" class="ghost">Run code</button><button data-act="check" data-id="${c.id}">Check and save</button><button class="ghost" data-act="asknex" data-id="${c.id}">Ask Nex</button><span class="muted small" id="st${c.id}">${m ? `${m.attempts} attempt${m.attempts === 1 ? '' : 's'}` : ''}</span></div>
  <div class="out" id="out${c.id}" hidden></div>
  <div style="margin-top:10px" id="tests${c.id}">${idleTests(c.tests)}</div></div>`;
}
function quizCard(q) {
  if (!q.questions.length) return '<div class="card muted">There is no quiz for this day.</div>';
  const done = q.submitted;
  return `<div class="card">${done ? `<div class="box"><b>Your score: ${q.score} / ${q.max}.</b> Correct answers are shown below. You can take each quiz only once.</div>` : `<p class="muted">${q.questions.length} questions, ${q.max} marks. You can submit only once, so check your answers first.</p>`}
  ${q.questions.map((x, i) => `<div style="margin:18px 0"><b>${i + 1}. ${esc(x.text)}</b>
  ${x.options.map((o, j) => `<label class="opt ${done ? (j === x.answer ? 'right' : j === x.mine ? 'wrong' : '') : ''}"><input type="radio" name="q${x.id}" value="${j}" ${done ? 'disabled' : ''} ${done && x.mine === j ? 'checked' : ''}> ${esc(o)}</label>`).join('')}</div>`).join('')}
  ${done ? '' : '<button data-act="quiz">Submit quiz</button>'}</div>`;
}

// ---------------------------------------------------------------- student: final test
const finalRun = { qs: [], timer: null, busy: false };
async function renderFinal() {
  const f = await api('/final');
  const head = `<h1>${esc(f.title)}</h1>`;
  if (f.submitted) {
    const pct = f.max ? Math.round((f.score / f.max) * 100) : 0;
    view().innerHTML = `${head}<div class="card"><div class="box"><b>Your score: ${f.score} / ${f.max} (${pct}%).</b> Submitted ${esc(fmtDate(f.submitted_at))}. Correct answers are shown below.</div>
    ${f.questions.map((x, i) => `<div style="margin:18px 0"><b>${i + 1}. ${esc(x.text)}</b>${x.options.map((o, j) => `<label class="opt ${j === x.answer ? 'right' : j === x.mine ? 'wrong' : ''}"><input type="radio" disabled ${x.mine === j ? 'checked' : ''}> ${esc(o)}</label>`).join('')}</div>`).join('')}</div>`;
    return;
  }
  if (!f.open) {
    const off = f.now - Date.now(), wait = f.startsAt ? Math.max(0, Math.floor((f.startsAt - (Date.now() + off)) / 1000)) : null;
    view().innerHTML = `<h1>${esc(f.title)}</h1><div class="card">${wait !== null ? `<p>The test starts in</p><div class="chip warn" id="fstartcd" style="font-size:28px;padding:10px 18px">--:--:--</div><p class="small muted">Starts ${esc(new Date(f.startsAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }))}. This page opens the test by itself when the countdown ends.</p>` : '<p>The test is not open yet. Your trainer will open it on the last day of the workshop.</p>'}
    <p>${f.count} questions, ${f.max} marks, ${f.minutes} minutes, one attempt.</p><p class="muted small">It covers everything you learned in ${esc(me.batch.course)}. Keep your notes handy and revise before it opens.</p><a href="#/">Back to home</a></div>`;
    if (wait !== null) {
      const fmt = n => String(n).padStart(2, '0');
      const tick = () => {
        const left = Math.max(0, Math.floor((f.startsAt - (Date.now() + off)) / 1000)), el = $('#fstartcd');
        if (!el) { clearInterval(finalRun.timer); return; }
        const d = Math.floor(left / 86400), h = Math.floor(left % 86400 / 3600);
        el.textContent = `${d ? d + 'd ' : ''}${fmt(h)}:${fmt(Math.floor(left % 3600 / 60))}:${fmt(left % 60)}`;
        if (left <= 0) { clearInterval(finalRun.timer); renderFinal(); }
      };
      clearInterval(finalRun.timer); finalRun.timer = setInterval(tick, 1000); timers.push(finalRun.timer); tick();
    }
    return;
  }
  if (!f.started) {
    view().innerHTML = `${head}<div class="card"><p>Show what you learned in this internship. Please read before you begin:</p>
    <ul><li><b>${f.count} questions</b>, ${f.max} marks in total.</li><li>Time limit: <b>${f.minutes} minutes</b>. The clock starts when you click Start and keeps running even if you close the page.</li><li>You can submit <b>only once</b>. The test is submitted automatically when time runs out.</li><li>Do not refresh or leave the page while you take the test.</li></ul>
    <button data-act="finalstart">Start the test</button></div>`;
    return;
  }
  return startFinal(); // already started (page was reloaded): resume with the remaining time
}
async function startFinal() {
  let r;
  try { r = await api('/final/start', 'POST'); } catch (e) { return fail(e); }
  finalRun.qs = r.questions; finalRun.busy = false;
  let left = r.remaining;
  view().innerHTML = `<div class="row" style="justify-content:space-between;position:sticky;top:0;background:var(--bg,#f2f5fb);z-index:5;padding:8px 0"><h1 style="margin:0">${esc(r.title)}</h1><span class="chip warn" id="ftimer" style="font-size:18px">--:--</span></div>
  <div class="card"><p class="muted">${r.questions.length} questions, ${r.max} marks. Choose one answer for each question, then submit.</p>
  ${r.questions.map((x, i) => `<div style="margin:18px 0"><b>${i + 1}. ${esc(x.text)}</b>${x.options.map((o, j) => `<label class="opt"><input type="radio" name="q${x.id}" value="${j}"> ${esc(o)}</label>`).join('')}</div>`).join('')}
  <button data-act="finalsubmit">Submit final test</button></div>`;
  const tick = () => {
    const m = String(Math.floor(left / 60)).padStart(2, '0'), s = String(left % 60).padStart(2, '0');
    const el = $('#ftimer'); if (el) { el.textContent = `${m}:${s}`; el.className = 'chip ' + (left <= Math.max(60, r.warn * 60) ? 'bad' : 'warn'); if (r.warn && left === r.warn * 60) toast(`${r.warn} minutes left`); }
    if (left <= 0) { clearInterval(finalRun.timer); toast('Time is up. Submitting your answers...'); submitFinal(true); }
    left--;
  };
  clearInterval(finalRun.timer); finalRun.timer = setInterval(tick, 1000); timers.push(finalRun.timer); tick();
}
async function submitFinal(auto) {
  if (finalRun.busy) return;
  const answers = {};
  finalRun.qs.forEach(q => { const el = document.querySelector(`input[name=q${q.id}]:checked`); if (el) answers[q.id] = Number(el.value); });
  const n = Object.keys(answers).length, tot = finalRun.qs.length;
  if (!auto && n < tot && !confirm(`You have answered ${n} of ${tot} questions. Submit anyway?`)) return;
  if (!auto && n === tot && !confirm('Submit the final test? You cannot change your answers after this.')) return;
  finalRun.busy = true;
  try {
    const r = await api('/final/submit', 'POST', { answers });
    clearInterval(finalRun.timer);
    if (r.score / r.max >= 0.8) fx.confetti();
    afterAction(); toast(`Final test submitted: ${r.score}/${r.max}`); renderFinal();
  } catch (e) { finalRun.busy = false; fail(e); }
}

// ---------------------------------------------------------------- student: projects / scoreboard
async function renderProjects() {
  const list = await api('/projects');
  view().innerHTML = `<h1>My projects</h1><p class="muted">Submit your GitHub link for each project. Your trainer will give marks and feedback. You can edit a submission until it is graded.</p>
  ${list.map(p => {
    const s = p.mine, graded = s && s.marks !== null;
    return `<div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">Day ${p.day}: ${esc(p.title)}</h3>
    <span class="chip ${graded ? 'ok' : s ? 'warn' : ''}">${graded ? `Graded ${s.marks}/${p.max}` : s ? 'Submitted, waiting for marks' : p.open ? 'Not submitted' : 'Opens on Day ' + p.day}</span></div>
    <p>${esc(p.brief)}</p>
    ${graded && s.feedback ? `<div class="box"><b>Trainer feedback:</b> ${esc(s.feedback)}</div>` : ''}
    ${p.open ? `<form data-act="saveproject" data-m="${p.id}"><div class="grid g2"><div><label>Project title</label><input name="title" value="${esc(s && s.title)}" required ${graded ? 'disabled' : ''}></div>
    <div><label>GitHub link</label><input name="link" type="url" placeholder="https://github.com/you/project" value="${esc(s && s.link)}" required ${graded ? 'disabled' : ''}></div></div>
    <label>Live or demo link (if any)</label><input name="link2" type="url" value="${esc(s && s.link2)}" ${graded ? 'disabled' : ''}>
    <label>Short description</label><textarea name="description" rows="3" ${graded ? 'disabled' : ''}>${esc(s && s.description)}</textarea>
    ${graded ? '' : `<button style="margin-top:12px">${s ? 'Update submission' : 'Submit project'}</button>`}</form>` : ''}</div>`;
  }).join('')}`;
}
// ---------------------------------------------------------------- admin: students
// ---------------------------------------------------------------- admin: content
let content = { tab: 'q', day: 0, editing: null, qs: [], cs: [] };
async function adminContent() {
  [content.qs, content.cs] = await Promise.all([api('/admin/questions'), api('/admin/challenges')]);
  drawContent();
}
const dayOpts = (sel, withFinal = true) => [...Array.from({ length: courseLength() }, (_, i) => i + 1), ...(withFinal ? [FINAL] : [])].map(d => `<option value="${d}" ${Number(sel) === d ? 'selected' : ''}>${d === FINAL ? 'Final test' : 'Day ' + d}</option>`).join('');
function drawContent() {
  const c = content, list = (c.tab === 'q' ? c.qs : c.cs).filter(x => !c.day || x.day === c.day);
  view().innerHTML = `<h1>Content</h1><div class="row"><label style="margin:0" for="ccourse">Course</label><select id="ccourse" style="width:260px">${courseOpts(shownCourse().id)}</select><a href="#/admin/course/${shownCourse().id}">Open its syllabus</a></div><div class="tabs"><button data-act="ctab" data-k="q" class="${c.tab === 'q' ? 'on' : ''}">Quiz questions (${c.qs.length})</button><button data-act="ctab" data-k="c" class="${c.tab === 'c' ? 'on' : ''}">Coding challenges (${c.cs.length})</button></div>
  <div class="row" style="margin-bottom:14px"><select id="cday" style="width:140px"><option value="0">All days</option>${dayOpts(c.day)}</select><button data-act="cnew">Add ${c.tab === 'q' ? 'question' : 'challenge'}</button></div>
  <div id="editor">${c.editing ? editorForm() : ''}</div>
  <div class="card flat tableWrap"><table><tr><th>Day</th><th>${c.tab === 'q' ? 'Question' : 'Challenge'}</th><th class="n">Marks</th><th></th></tr>
  ${list.map(x => `<tr><td>${x.day}</td><td>${esc(c.tab === 'q' ? x.text : x.title)}<div class="small muted">${c.tab === 'q' ? x.options.map((o, i) => (i === x.answer ? '<b>' + esc(o) + '</b>' : esc(o))).join(' · ') : (x.lang === 'python' ? 'Python' : 'JavaScript') + ' · ' + x.tests.length + ' tests'}</div></td><td class="n">${x.marks}</td>
  <td class="nowrap"><button class="sm ghost" data-act="cedit" data-id="${x.id}">Edit</button> <button class="sm danger" data-act="cdel" data-id="${x.id}">Delete</button></td></tr>`).join('') || '<tr><td colspan="4" class="muted">Nothing here yet.</td></tr>'}</table></div>`;
  $('#cday').onchange = e => { content.day = Number(e.target.value); drawContent(); };
  $('#ccourse').onchange = e => { contentSel.id = Number(e.target.value); content.day = 0; content.editing = null; adminContent().catch(fail); };
}
function editorForm() {
  const c = content, x = c.editing;
  if (c.tab === 'q') {
    const o = x.options || ['', '', '', ''];
    return `<div class="card"><h3>${x.id ? 'Edit' : 'New'} question</h3><form data-act="saveq"><div class="grid g3"><div><label>Day</label><select name="day">${dayOpts(x.day || c.day || 1)}</select></div><div><label>Marks</label><input name="marks" type="number" min="1" value="${x.marks || 2}"></div>
    <div><label>Correct option</label><select name="answer">${[0, 1, 2, 3].map(i => `<option value="${i}" ${x.answer === i ? 'selected' : ''}>Option ${'ABCD'[i]}</option>`).join('')}</select></div></div>
    <label>Question</label><input name="text" value="${esc(x.text)}" required>${[0, 1, 2, 3].map(i => `<label>Option ${'ABCD'[i]}</label><input name="o${i}" value="${esc(o[i])}" ${i < 2 ? 'required' : ''}>`).join('')}
    <div class="row" style="margin-top:12px"><button>Save</button><button type="button" class="ghost" data-act="cancel">Cancel</button></div></form></div>`;
  }
  const tests = (x.tests || []).map(t => `${t[0]} -> ${t[1]}${t[2] ? ' @@ ' + t[2] : ''}`).join('\n');
  return `<div class="card"><h3>${x.id ? 'Edit' : 'New'} coding challenge</h3><form data-act="savec"><div class="grid g3"><div><label>Day</label><select name="day">${dayOpts(x.day || (c.day && c.day !== FINAL ? c.day : 1), false)}</select></div>
  <div><label>Language</label><select name="lang"><option value="python" ${x.lang !== 'javascript' ? 'selected' : ''}>Python</option><option value="javascript" ${x.lang === 'javascript' ? 'selected' : ''}>JavaScript</option></select></div><div><label>Marks</label><input name="marks" type="number" min="1" value="${x.marks || 10}"></div></div>
  <label>Title</label><input name="title" value="${esc(x.title)}" required><label>Task for the student</label><textarea name="prompt" rows="3">${esc(x.prompt)}</textarea>
  <label>Starter code</label><textarea name="starter" class="code" style="min-height:110px">${esc(x.starter)}</textarea>
  <label>Tests, one per line: <span class="mono">expression -&gt; expected value</span> (Python literal, or JSON for JavaScript). Optional label: <span class="mono">@@ label</span></label>
  <textarea name="tests" rows="5" class="mono" required>${esc(tests)}</textarea>
  <div class="row" style="margin-top:12px"><button>Save</button><button type="button" class="ghost" data-act="cancel">Cancel</button></div></form></div>`;
}

// ---------------------------------------------------------------- admin: report
async function adminReport() {
  const [rows, links] = await Promise.all([api('/admin/students'), api('/admin/share')]);
  const live = links.filter(l => !l.revoked);
  view().innerHTML = `<h1>Scoreboard and management report</h1>
  <div class="card"><h3>Share with management</h3><p class="muted">Create a private link that shows the live report without a login. Anyone with the link can read it, so send it only to the management team. You can withdraw a link at any time.</p>
  <div class="row"><a class="btn ghost" href="/api/admin/report.html?batch=${batchId()}" target="_blank">Open report (print or save as PDF)</a><a class="btn ghost" href="/api/admin/report.csv?batch=${batchId()}">Download CSV</a><button data-act="newshare">Create private share link</button></div>
  ${live.map(l => { const url = location.origin + '/r/' + l.token; return `<div class="box"><div class="row"><div class="grow mono small" style="word-break:break-all">${esc(url)}</div><button class="sm" data-act="copy" data-url="${esc(url)}">Copy</button><button class="sm danger" data-act="revoke" data-t="${l.token}">Withdraw</button></div><div class="small muted">Created ${esc(fmtDate(l.created_at))}</div></div>`; }).join('')}</div>
  <div class="card flat tableWrap"><table><tr><th>Rank</th><th>Name</th><th>USN</th><th class="n">Coding</th><th class="n">Quizzes</th><th class="n">Assign.</th><th class="n">Projects</th><th class="n">Streak</th><th class="n">Total</th><th class="n">%</th></tr>
  ${rows.map(r => `<tr><td>${r.rank}</td><td><a href="#/admin/student/${r.id}">${esc(r.name)}</a></td><td>${esc(r.usn)}</td><td class="n">${r.coding}</td><td class="n">${r.quiz}</td><td class="n">${r.assign}</td><td class="n">${r.project}</td><td class="n">${r.streak}</td><td class="n"><b>${r.total}</b></td><td class="n">${r.pct}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">No students yet.</td></tr>'}</table></div>`;
}

// ---------------------------------------------------------------- actions (click + submit)
const parseTests = text => text.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
  let label = ''; const li = l.indexOf(' @@ ');
  if (li >= 0) { label = l.slice(li + 4).trim(); l = l.slice(0, li); }
  const i = l.lastIndexOf(' -> ');
  return i < 0 ? [l, '', label] : [l.slice(0, i).trim(), l.slice(i + 4).trim(), label];
});
const reload = () => route();
const actions = {
  motion() { fx.toggle(); renderTop(); route(); toast(fx.reduced ? 'Animations turned off' : 'Animations turned on'); },
  menu(el) { el.setAttribute('aria-expanded', String($('#top').classList.toggle('open'))); },
  async logout() { await api('/logout', 'POST'); unmountChat(); me = null; settings = {}; location.hash = '#/login'; route(); },
  tab(el) { dayState.tab = el.dataset.k; drawDay(); },
  async run(el) {
    const c = dayState.data.challenges.find(x => x.id == el.dataset.id), out = $('#out' + c.id);
    el.disabled = true; out.hidden = false; out.textContent = 'Running...';
    const r = await runCode(c.lang, 'run', $('#code' + c.id).value);
    out.textContent = runText(r);
    $('#tests' + c.id).innerHTML = idleTests(c.tests);
    el.disabled = false;
  },
  async check(el) {
    const c = dayState.data.challenges.find(x => x.id == el.dataset.id), out = $('#out' + c.id);
    el.disabled = true; out.hidden = false; out.textContent = 'Checking...';
    const code = $('#code' + c.id).value;
    const r = await runCode(c.lang, 'test', code, c.tests);
    el.disabled = false;
    if (r.error) { out.textContent = 'Error: ' + r.error; return; }
    const crash = crashText(r.results);
    out.hidden = !(r.output || crash); out.textContent = [crash, r.output].filter(Boolean).join('\n\n');
    const passed = r.results.filter(x => x.ok).length;
    $('#tests' + c.id).innerHTML = c.tests.map((t, i) => `<div class="test ${r.results[i].ok ? 'pass' : 'fail'}"><span class="ic">${r.results[i].ok ? '&#10003;' : '&#10007;'}</span><span>${esc(t[2] || t[0])} ${r.results[i].ok ? '' : `<br>expected ${esc(t[1])}, got ${esc(r.results[i].got)}`}</span></div>`).join('');
    try {
      const s = await api(`/challenges/${c.id}/submit`, 'POST', { code, passed, total: c.tests.length });
      c.mine = { ...s.best, code };
      $('#best' + c.id).textContent = `Best ${s.best.score}/${c.marks} marks`;
      $('#best' + c.id).className = 'chip' + (s.best.passed === s.best.total ? ' ok' : '');
      $('#st' + c.id).textContent = `${passed}/${c.tests.length} tests passed · ${s.best.attempts} attempts`;
      if (passed === c.tests.length) fx.confetti(); afterAction(); toast(passed === c.tests.length ? 'All tests passed. Saved!' : `${passed} of ${c.tests.length} tests passed. Saved.`);
    } catch (e) { fail(e); }
  },
  finalstart() { startFinal(); },
  finalsubmit() { submitFinal(false); },
  async finalopen(el) { try { await api('/admin/final', 'POST', { open: el.dataset.open === '1' }); toast('Saved'); adminFinal(); } catch (e) { fail(e); } },
  async finsave() { try { await api('/admin/final', 'POST', { title: $('#ftitle').value, minutes: Number($('#fmin').value), warn: Number($('#fwarn').value), start: $('#fstart').value }); toast('Settings saved'); adminFinal(); } catch (e) { fail(e); } },
  fclearstart() { $('#fstart').value = ''; },
  fqnew() { fin.editing = { options: ['', '', '', ''], answer: 0 }; drawFinal(); window.scrollTo(0, 0); },
  fqedit(el) { fin.editing = JSON.parse(JSON.stringify(fin.data.questions.find(x => x.id == el.dataset.id))); drawFinal(); $('#editor').scrollIntoView(); },
  fqcancel() { fin.editing = null; drawFinal(); },
  async fqdel(el) { if (!confirm('Delete this question?')) return; try { await api('/admin/questions/' + el.dataset.id, 'DELETE'); adminFinal(); } catch (e) { fail(e); } },
  async quiz() {
    const answers = {};
    dayState.data.quiz.questions.forEach(q => { const el = document.querySelector(`input[name=q${q.id}]:checked`); if (el) answers[q.id] = Number(el.value); });
    const n = Object.keys(answers).length, tot = dayState.data.quiz.questions.length;
    if (n < tot && !confirm(`You have answered ${n} of ${tot} questions. Submit anyway?`)) return;
    try { const r = await api(`/days/${dayState.n}/quiz`, 'POST', { answers }); if (r.score / r.max >= 0.8) fx.confetti(); afterAction(); toast(`Quiz submitted: ${r.score}/${r.max}`); dayState.data = await api('/days/' + dayState.n); drawDay(); } catch (e) { fail(e); }
  },
  async setday() { try { await api('/admin/settings', 'POST', { unlocked_day: Number($('#ud').value) }); toast('Days released'); reload(); } catch (e) { fail(e); } },
  async nextday() { try { await api('/admin/settings', 'POST', { unlocked_day: Number($('#ud').value) + 1 }); toast('Next day released'); reload(); } catch (e) { fail(e); } },
  async movebatch(el) { try { await api(`/admin/students/${el.dataset.id}/batch`, 'POST', { batch_id: Number($('#mv' + el.dataset.id).value) }); toast('Batch changed'); reload(); } catch (e) { fail(e); } },
  async resetpw(el) { if (!confirm(`Reset the password for ${el.dataset.name}?`)) return; try { const r = await api(`/admin/students/${el.dataset.id}/reset-password`, 'POST'); prompt(`New password for ${el.dataset.name} (copy it now):`, r.password); } catch (e) { fail(e); } },
  async approve(el) { try { await api(`/admin/students/${el.dataset.id}/approve`, 'POST', { batch_id: Number($('#ap' + el.dataset.id).value) }); toast('Student approved'); reload(); } catch (e) { fail(e); } },
  async reject(el) { if (!confirm(`Reject and remove the registration of ${el.dataset.name}?`)) return; try { await api(`/admin/students/${el.dataset.id}/reject`, 'POST'); reload(); } catch (e) { fail(e); } },
  async toggle(el) { try { await api(`/admin/students/${el.dataset.id}/active`, 'POST', { active: el.dataset.on !== '1' }); reload(); } catch (e) { fail(e); } },
  async delstudent(el) { if (!confirm(`Delete ${el.dataset.name} and all their scores? This cannot be undone.`)) return; try { await api('/admin/students/' + el.dataset.id, 'DELETE'); reload(); } catch (e) { fail(e); } },
  async resetquiz(el) { if (!confirm('Let this student take this quiz again? Their old score is removed.')) return; try { await api(`/admin/students/${el.dataset.id}/reset-quiz`, 'POST', { day: Number(el.dataset.day) }); reload(); } catch (e) { fail(e); } },
  credcsv() { download('student-logins.csv', 'Name,USN,Email,Password\n' + lastCreds.map(c => [c.name, c.usn, c.email, c.password].map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n')); },
  async dlundertaking(el) {
    const w = window.open('', '_blank');
    if (!w) return toast('Allow pop-ups to download');
    try {
      const [d, t] = await Promise.all([api('/admin/students/' + el.dataset.id), api('/undertaking?student=' + el.dataset.id)]);
      const course = adm.courses.find(c => c.id === (adm.batches.find(b => b.id === d.user.batch_id) || currentBatch()).course_id);
      const u = d.user, x = t.text;
      const e = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      const logo = location.origin + '/logo.png';
      const css = `@page{size:A4;margin:0}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;font-family:'Segoe UI',Arial,sans-serif;font-size:11.5px;line-height:1.55;color:#1b2540}
table.pg{width:100%;border-collapse:collapse}.sp{height:14mm}.in{padding:0 16mm}
.top{display:flex;align-items:center;justify-content:space-between;border-bottom:3px solid #ff7a1a;padding-bottom:10px;margin-bottom:14px}
.top img{height:54px}.top .co{text-align:right;font-size:10px;color:#55607a;line-height:1.4}.top .co b{display:block;font-size:13px;color:#0a1a3a}
h1{margin:0 0 4px;text-align:center;font-size:19px;letter-spacing:.5px;color:#0a1a3a;text-transform:uppercase}
.sub{text-align:center;color:#55607a;font-size:10.5px;margin-bottom:12px}
.to{background:#f3f6fc;border-left:4px solid #ff7a1a;padding:8px 12px;margin-bottom:12px;border-radius:0 6px 6px 0}
.det{width:100%;border-collapse:separate;border-spacing:0;border:1px solid #cfd7e6;border-radius:8px;overflow:hidden;margin-bottom:14px}
.det th{width:15%;background:#0a1a3a;color:#fff;font-weight:600;text-align:left;padding:6px 10px;font-size:10.5px}
.det td{padding:6px 10px;border-bottom:1px solid #e3e8f2;width:35%}.det tr:last-child td,.det tr:last-child th{border-bottom:0}
p{margin:0 0 7px;text-align:justify}.cl{page-break-inside:avoid;padding-left:22px;position:relative}
.cl i{position:absolute;left:0;top:0;width:16px;height:16px;border-radius:50%;background:#ff7a1a;color:#fff;font:700 9px/16px Arial;text-align:center}
.cl b{color:#0a1a3a}
.sig{margin-top:16px;page-break-inside:avoid;border:1.5px solid #0a1a3a;border-radius:8px;overflow:hidden}
.sig .h{background:#0a1a3a;color:#fff;padding:6px 12px;font-weight:600;letter-spacing:.4px}
.sig .b{padding:10px 12px;display:grid;grid-template-columns:1fr 1fr;gap:4px 16px}.sig .b div:last-child{grid-column:1/3;color:#55607a;font-style:italic}
.sig span{color:#55607a}.stamp{display:inline-block;margin-top:2px;color:#0a8a4a;font-weight:700;border:1.5px solid #0a8a4a;border-radius:4px;padding:1px 8px}
.ft{border-top:1px solid #cfd7e6;padding-top:6px;font-size:9px;color:#7a849c;text-align:center}`;
      const head = `<div class="top"><img src="${logo}" alt="Neuronix Technology"><div class="co"><b>Neuronix Technology</b>Raghavendra Colony, Bagalkot Road<br>Bijapur 586101</div></div>`;
      w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Undertaking - ${e(u.name)}</title><style>${css}</style></head><body>
      <table class="pg"><thead><tr><td><div class="sp"></div></td></tr></thead><tfoot><tr><td><div class="in"><div class="ft">Neuronix Technology &middot; Undertaking by ${e(u.name)}${u.usn ? ' (' + e(u.usn) + ')' : ''} &middot; Digitally signed ${e(fmtDate(u.undertaking_at))}</div></div><div class="sp" style="height:8mm"></div></td></tr></tfoot>
      <tbody><tr><td><div class="in">${head}<h1>${e(x.title)}</h1><div class="sub">${e(course.duration)}-day ${e(course.name)} Internship and Training Workshop</div>
      <div class="to"><b>To,</b> The Chief Executive Officer, Neuronix Technology, Raghavendra Colony, Bagalkot Road, Bijapur 586101</div>
      <table class="det"><tr><th>Name</th><td>${e(u.name)}</td><th>USN</th><td>${e(u.usn) || '-'}</td></tr><tr><th>Email</th><td>${e(u.email)}</td><th>Branch</th><td>${e(u.branch) || '-'}</td></tr><tr><th>Mobile</th><td colspan="3">${e(u.mobile) || '-'}</td></tr></table>
      <p>${e(x.intro)}</p>${x.clauses.map((c, i) => `<p class="cl"><i>${i + 1}</i><b>${e(c[0])}.</b> ${e(c[1])}</p>`).join('')}
      <div class="sig"><div class="h">DIGITALLY SIGNED</div><div class="b"><div><span>Signed as:</span> <b>${e(u.undertaking_name)}</b></div><div><span>Date and time:</span> ${e(fmtDate(u.undertaking_at))}</div><div><span>IP address:</span> ${e(u.undertaking_ip)}</div><div><span class="stamp">ACCEPTED</span></div><div>"I have read and understood this undertaking and I agree to it voluntarily."</div></div></div>
      </div></td></tr></tbody></table></body></html>`);
      w.document.close(); w.focus();
      const img = w.document.images[0], go = () => setTimeout(() => w.print(), 200);
      if (img && !img.complete) { img.onload = go; img.onerror = go; } else go();
    } catch (err) { w.close(); fail(err); }
  },
  printack() {
    const e = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const w = window.open('', '_blank');
    if (!w) return toast('Allow pop-ups to print');
    const date = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
    const slips = lastCreds.map(c => `<section><h1>Neuronix Workshop Portal</h1><h2>Access Acknowledgment</h2>
      <p>Access to the workshop portal has been granted to the student below on ${e(date)}.</p>
      <table><tr><th>Name</th><td>${e(c.name)}</td></tr><tr><th>USN</th><td>${e(c.usn) || '-'}</td></tr><tr><th>Login email</th><td>${e(c.email)}</td></tr><tr><th>Password</th><td><b>${e(c.password)}</b></td></tr></table>
      <p>You can change this password any time under Account. Do not share it with anyone.</p>
      <div class="sig"><span>Student signature</span><span>Admin signature</span></div></section>`).join('');
    w.document.write(`<!doctype html><title>Access acknowledgment</title><style>body{font-family:Arial,sans-serif;margin:0}section{padding:40px;page-break-after:always;max-width:640px;margin:auto}h1{margin:0;font-size:22px}h2{margin:4px 0 20px;font-weight:normal;color:#444}table{border-collapse:collapse;width:100%;margin:16px 0}th,td{border:1px solid #999;padding:8px 10px;text-align:left}th{width:35%;background:#f2f2f2}.sig{display:flex;justify-content:space-between;margin-top:60px}.sig span{border-top:1px solid #000;padding-top:4px;width:40%;text-align:center;font-size:13px}</style>${slips}`);
    w.document.close(); w.focus(); setTimeout(() => w.print(), 300);
  },
  credcopy() { navigator.clipboard.writeText(lastCreds.map(c => `${c.name}\t${c.email}\t${c.password}`).join('\n')).then(() => toast('Copied')); },
  ctab(el) { content.tab = el.dataset.k; content.editing = null; drawContent(); },
  cnew() { content.editing = content.tab === 'q' ? { options: ['', '', '', ''], answer: 0 } : { tests: [] }; drawContent(); window.scrollTo(0, 0); },
  cedit(el) { const l = content.tab === 'q' ? content.qs : content.cs; content.editing = JSON.parse(JSON.stringify(l.find(x => x.id == el.dataset.id))); drawContent(); window.scrollTo(0, 0); },
  cancel() { content.editing = null; drawContent(); },
  async cdel(el) { if (!confirm('Delete this item? Students\' saved scores for it are removed too.')) return; try { await api(`/admin/${content.tab === 'q' ? 'questions' : 'challenges'}/${el.dataset.id}`, 'DELETE'); adminContent(); } catch (e) { fail(e); } },
  async newshare() { try { await api('/admin/share', 'POST', { label: 'Management report' }); adminReport(); } catch (e) { fail(e); } },
  async revoke(el) { if (!confirm('Withdraw this link? It will stop working immediately.')) return; try { await api('/admin/share/' + el.dataset.t, 'DELETE'); adminReport(); } catch (e) { fail(e); } },
  copy(el) { navigator.clipboard.writeText(el.dataset.url).then(() => toast('Link copied')); },
};
const forms = {
  async saveproject(f) { try { await api('/projects/' + f.dataset.m, 'POST', Object.fromEntries(new FormData(f))); toast('Project saved'); renderProjects(); } catch (e) { fail(e); } },
  async addstudent(f) { try { lastCreds = [await api('/admin/students', 'POST', Object.fromEntries(new FormData(f)))]; adminStudents(); } catch (e) { fail(e); } },
  async bulk(f) { try { const r = await api('/admin/students/bulk', 'POST', Object.fromEntries(new FormData(f))); lastCreds = r.created; if (r.errors.length) alert(r.errors.join('\n')); adminStudents(); } catch (e) { fail(e); } },
  async savefq(f) {
    const v = Object.fromEntries(new FormData(f)), id = fin.editing.id;
    const body = { day: FINAL, text: v.text, marks: v.marks, answer: Number(v.answer), options: [v.o0, v.o1, v.o2, v.o3] };
    try { await api(id ? '/admin/questions/' + id : '/admin/questions', id ? 'PUT' : 'POST', body); toast('Question saved'); adminFinal(); } catch (e) { fail(e); }
  },
  async saveq(f) {
    const v = Object.fromEntries(new FormData(f)), id = content.editing.id;
    const body = { day: v.day, text: v.text, marks: v.marks, answer: Number(v.answer), options: [v.o0, v.o1, v.o2, v.o3] };
    try { await api(id ? '/admin/questions/' + id : '/admin/questions', id ? 'PUT' : 'POST', body); content.editing = null; toast('Saved'); adminContent(); } catch (e) { fail(e); }
  },
  async savec(f) {
    const v = Object.fromEntries(new FormData(f)), id = content.editing.id;
    const body = { day: v.day, lang: v.lang, marks: v.marks, title: v.title, prompt: v.prompt, starter: v.starter, tests: parseTests(v.tests) };
    try { await api(id ? '/admin/challenges/' + id : '/admin/challenges', id ? 'PUT' : 'POST', body); content.editing = null; toast('Saved'); adminContent(); } catch (e) { fail(e); }
  },
  async grade(f) { try { await api(`/admin/projects/${f.dataset.uid}/${f.dataset.m}/grade`, 'POST', Object.fromEntries(new FormData(f))); toast('Marks saved'); adminProjects(); } catch (e) { fail(e); } },
};
document.addEventListener('click', e => { const el = e.target.closest('[data-act]'); if (el && el.tagName !== 'FORM' && actions[el.dataset.act]) actions[el.dataset.act](el); });
document.addEventListener('submit', e => { const f = e.target.closest('form[data-act]'); if (f && forms[f.dataset.act]) { e.preventDefault(); forms[f.dataset.act](f); } });
document.addEventListener('keydown', e => {
  if (e.key === 'Tab' && e.target.classList && e.target.classList.contains('code')) {
    e.preventDefault(); const t = e.target, s = t.selectionStart;
    t.value = t.value.slice(0, s) + '    ' + t.value.slice(t.selectionEnd); t.selectionStart = t.selectionEnd = s + 4;
  }
});

