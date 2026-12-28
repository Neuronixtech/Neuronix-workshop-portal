'use strict';
// Courses and batches, admin Settings, practice page, streak map and the no-paste rule.

// ------------------------------------------------------------------ admin: which batch am I looking at
const adm = { batches: [], courses: [] };
const batchId = () => { try { return Number(localStorage.getItem('nx_batch')) || 0; } catch { return 0; } };
const setBatchId = n => { try { localStorage.setItem('nx_batch', n); } catch {} };
const currentBatch = () => adm.batches.find(b => b.id === batchId()) || adm.batches[0];
async function loadBatches() {
  [adm.batches, adm.courses] = await Promise.all([api('/admin/batches'), api('/admin/courses')]);
  const b = currentBatch(); if (b) setBatchId(b.id);
}
const batchOpts = sel => adm.batches.map(b => `<option value="${b.id}" ${b.id === sel ? 'selected' : ''}>${esc(b.name)}</option>`).join('');
const courseOpts = sel => adm.courses.map(c => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
const batchPicker = () => (currentBatch() ? `<select id="batchpick" aria-label="Batch you are managing" style="width:auto;margin:0">${batchOpts(currentBatch().id)}</select>` : '');
document.addEventListener('change', e => { if (e.target.id === 'batchpick') { setBatchId(Number(e.target.value)); route(); } });

// ------------------------------------------------------------------ student: waiting for a batch
function renderNoBatch() {
  const b = me.batch;
  view().innerHTML = `<div class="card login"><h2>${b ? 'Your batch has not started yet' : 'Waiting for your batch'}</h2>
  <p>${b ? `<b>${esc(b.name)}</b> (${esc(b.course)}) starts on <b>${esc(fmtClassDate(b.start_date))}</b>. Come back then.` : 'Your admin has not put you in a batch yet. Please check back soon.'}</p>
  <button data-act="recheck">Check again</button></div>`;
}

// ------------------------------------------------------------------ no pasting for students
let pasteTold = 0;
function blockPaste(e) {
  if (!me || me.role !== 'student' || !settings.paste_block) return;
  if (e.type === 'beforeinput' && !/^insertFrom(Paste|Drop|Yank)/.test(e.inputType || '')) return;
  const t = e.target;
  // link, email and password boxes still accept paste
  if (!t || !(t.tagName === 'TEXTAREA' || t.isContentEditable || (t.tagName === 'INPUT' && !['url', 'email', 'password'].includes(t.type)))) return;
  e.preventDefault();
  if (Date.now() - pasteTold < 1000) return;
  pasteTold = Date.now();
  toast('Pasting is turned off. Please type it yourself.', true);
  api('/paste-blocked', 'POST').catch(() => {});
}
['paste', 'drop', 'beforeinput'].forEach(n => document.addEventListener(n, blockPaste, true));

// ------------------------------------------------------------------ streak map
function streakMap(m) {
  const on = new Set(m.days), iso = d => d.toISOString().slice(0, 10), day = s => new Date(s + 'T00:00:00Z');
  if (m.from > m.to) return '';
  const months = [];
  for (let d = day(m.from.slice(0, 7) + '-01'); iso(d) <= m.to; d.setUTCMonth(d.getUTCMonth() + 1)) months.push(new Date(d));
  return `<div class="smap">${months.slice(-4).map(first => {
    const y = first.getUTCFullYear(), mo = first.getUTCMonth(), count = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
    let cells = '<i class="blank"></i>'.repeat((first.getUTCDay() + 6) % 7);
    for (let n = 1; n <= count; n++) {
      const key = iso(new Date(Date.UTC(y, mo, n))), prev = iso(new Date(Date.UTC(y, mo, n - 1)));
      const inRange = key >= m.from && key <= m.to;
      const cls = on.has(key) ? `on${on.has(prev) ? ' link' : ''}` : inRange && key < m.today ? 'gap' : inRange ? 'wait' : 'off';
      const label = on.has(key) ? 'Active' : cls === 'gap' ? 'Missed' : '';
      cells += `<i class="${cls}${key === m.today ? ' today' : ''}" title="${key}${label ? ': ' + label : ''}">${n}</i>`;
    }
    return `<div class="smonth"><b>${first.toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</b>
      <div class="sgrid">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(w => `<em>${w}</em>`).join('')}${cells}</div></div>`;
  }).join('')}</div>
  <div class="slegend small muted"><span><i class="on"></i>Active</span><span><i class="gap"></i>Missed (streak broke)</span><span><i class="wait"></i>Today</span></div>`;
}

// ------------------------------------------------------------------ student: practice
const prac = { level: 'easy', data: null };
async function renderPractice() { prac.data = await api('/practice'); drawPractice(); }
function drawPractice() {
  const all = prac.data.questions, list = all.filter(q => q.level === prac.level);
  const names = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
  view().innerHTML = `<h1>Practice</h1><p class="muted">${esc(prac.data.course)} questions. Practice keeps your streak going but does not change your marks.</p>
  <div class="row" style="margin-bottom:14px"><label for="plevel" style="margin:0">Difficulty</label>
  <select id="plevel" style="width:220px">${Object.entries(names).map(([k, n]) => { const x = all.filter(q => q.level === k); return `<option value="${k}" ${k === prac.level ? 'selected' : ''}>${n} (${x.filter(q => q.solved).length}/${x.length} solved)</option>`; }).join('')}</select></div>
  ${list.map(q => `<div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">${esc(q.title)}</h3>
  <span><span class="chip">${q.lang === 'python' ? 'Python' : 'JavaScript'}</span> <span class="chip ${q.solved ? 'ok' : ''}" id="ps${q.id}">${q.solved ? 'Solved' : names[q.level]}</span></span></div>
  <p>${esc(q.prompt)}</p><textarea class="code" id="pc${q.id}" spellcheck="false">${esc(q.code || q.starter)}</textarea>
  <div class="row" style="margin-top:10px"><button data-act="prun" data-id="${q.id}" class="ghost">Run code</button><button data-act="pcheck" data-id="${q.id}">Check and save</button></div>
  <div class="out" id="po${q.id}" hidden></div>
  <div style="margin-top:10px" id="pt${q.id}">${q.tests.map(t => `<div class="test"><span class="ic">&bull;</span><span>${esc(t[2] || t[0])}${t[2] ? '' : ' &rarr; ' + esc(t[1])}</span></div>`).join('')}</div></div>`).join('') || '<div class="card muted">No questions at this level yet.</div>'}`;
  $('#plevel').onchange = e => { prac.level = e.target.value; drawPractice(); };
}
const pracQ = el => prac.data.questions.find(x => x.id == el.dataset.id);

// ------------------------------------------------------------------ admin: restore a broken streak
Object.assign(actions, {
  async restorestreak(el) {
    if (!confirm(`Restore the streak of ${el.dataset.name}? This uses 1 of their 5 restores.`)) return;
    el.disabled = true;
    try {
      const r = await api(`/admin/students/${el.dataset.id}/restore-streak`, 'POST');
      toast(`Restored ${r.days} missed day${r.days === 1 ? '' : 's'}. Streak is now ${r.streak}. ${r.left} restore${r.left === 1 ? '' : 's'} left.`); route();
    } catch (e) { el.disabled = false; fail(e); }
  },
});

// ------------------------------------------------------------------ student: coding challenge on days without a class
let sun = null;
async function renderSunday() {
  sun = (await api('/sunday')).challenge;
  if (!sun) { view().innerHTML = '<h1>Daily challenge</h1><div class="card muted">This challenge opens on weekends and holidays without a class.</div>'; return; }
  view().innerHTML = `<h1>Daily challenge</h1><p class="muted">Pass every test today to keep your streak going. It does not change your marks.</p>
  <div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">${esc(sun.title)}</h3>
  <span><span class="chip">${sun.lang === 'python' ? 'Python' : 'JavaScript'}</span> <span class="chip ${sun.done ? 'ok' : 'warn'}" id="suns">${sun.done ? 'Done' : 'Not done'}</span></span></div>
  <p>${esc(sun.prompt)}</p><textarea class="code" id="sunc" spellcheck="false">${esc(sun.starter)}</textarea>
  <div class="row" style="margin-top:10px"><button data-act="sunrun" class="ghost">Run code</button><button data-act="suncheck">Check and save</button></div>
  <div class="out" id="suno" hidden></div>
  <div style="margin-top:10px" id="sunt">${sun.tests.map(t => `<div class="test"><span class="ic">&bull;</span><span>${esc(t[2] || t[0])}${t[2] ? '' : ' &rarr; ' + esc(t[1])}</span></div>`).join('')}</div></div>`;
}
Object.assign(actions, {
  async sunrun(el) {
    const out = $('#suno');
    el.disabled = true; out.hidden = false; out.textContent = 'Running...';
    const r = await runCode(sun.lang, 'run', $('#sunc').value);
    out.textContent = runText(r);
    $('#sunt').innerHTML = idleTests(sun.tests);
    el.disabled = false;
  },
  async suncheck(el) {
    const out = $('#suno'), code = $('#sunc').value;
    el.disabled = true; out.hidden = false; out.textContent = 'Checking...';
    const r = await runCode(sun.lang, 'test', code, sun.tests);
    el.disabled = false;
    if (r.error) { out.textContent = 'Error: ' + r.error; return; }
    const crash = crashText(r.results);
    out.hidden = !(r.output || crash); out.textContent = [crash, r.output].filter(Boolean).join('\n\n');
    const passed = r.results.filter(x => x.ok).length;
    $('#sunt').innerHTML = sun.tests.map((t, i) => `<div class="test ${r.results[i].ok ? 'pass' : 'fail'}"><span class="ic">${r.results[i].ok ? '&#10003;' : '&#10007;'}</span><span>${esc(t[2] || t[0])} ${r.results[i].ok ? '' : `<br>expected ${esc(t[1])}, got ${esc(r.results[i].got)}`}</span></div>`).join('');
    try {
      const s = await api('/sunday', 'POST', { code, passed, total: sun.tests.length });
      if (s.solved) { $('#suns').textContent = 'Done'; $('#suns').className = 'chip ok'; fx.confetti(); }
      afterAction(); toast(s.solved ? 'All tests passed. Your streak is safe!' : `${passed} of ${sun.tests.length} tests passed. Pass them all to count today.`);
    } catch (e) { fail(e); }
  },
});

// ------------------------------------------------------------------ admin: settings
const set = { tab: 'batches', general: null, practice: [], editing: null };
async function adminSettings() {
  await loadBatches();
  [set.general, set.practice] = await Promise.all([api('/admin/settings'), api('/admin/practice')]);
  renderTop(); drawSettings();
}
function drawSettings() {
  const e = set.editing;
  const tabs = [['batches', 'Batches'], ['courses', 'Courses'], ['practice', 'Practice questions'], ['arrange', 'Arrange syllabus'], ['general', 'General']];
  let body = '';
  if (set.tab === 'batches') body = `<p class="muted">Each batch has its own students, timetable, released days, deadlines, leaderboard and final test. Use the batch list at the top to choose which one you are managing.</p>
    <div class="card"><h3>${e ? 'Edit batch' : 'New batch'}</h3><form data-act="savebatch"><div class="grid g2"><div><label>Batch name</label><input name="name" required maxlength="80" value="${esc(e && e.name)}" placeholder="January 2027"></div>
    <div><label>Course</label><select name="course_id">${courseOpts(e && e.course_id)}</select></div><div><label>From date</label><input type="date" name="start_date" required value="${esc(e && e.start_date)}"></div>
    <div><label>To date (blank means no end)</label><input type="date" name="end_date" value="${esc(e && e.end_date)}"></div></div>
    <label class="opt" style="margin-top:12px"><input type="checkbox" name="fit_syllabus" checked> Make the syllabus fit these dates (one day for each class, Monday to Saturday)</label>
    <p class="small muted">Students can start from the "from" date. After the "to" date they can view their work but not submit.</p>
    <div class="row"><button>${e ? 'Save batch' : 'Create batch'}</button>${e ? '<button type="button" class="ghost" data-act="setcancel">Cancel</button>' : ''}</div></form></div>
    <div class="card flat tableWrap"><table><tr><th>Batch</th><th>Course</th><th>From</th><th>To</th><th class="n">Students</th><th></th></tr>
    ${adm.batches.map(b => `<tr><td>${esc(b.name)} <span class="chip ${b.state === 'active' ? 'ok' : 'warn'}">${b.state}</span></td><td>${esc(b.course)}</td><td>${esc(shortDate(b.start_date))}</td><td>${b.end_date ? esc(shortDate(b.end_date)) : '-'}</td><td class="n">${b.students}</td>
    <td class="nowrap"><button class="sm ghost" data-act="batchedit" data-id="${b.id}">Edit</button> <button class="sm danger" data-act="batchdel" data-id="${b.id}">Delete</button></td></tr>`).join('')}</table></div>`;
  if (set.tab === 'courses') body = `<div class="card"><h3>${e ? 'Rename course' : 'Add a course'}</h3><form data-act="savecourse" class="row"><div class="grow"><input name="name" required maxlength="80" value="${esc(e && e.name)}" placeholder="Web Development" aria-label="Course name"></div>${e ? '' : '<input type="number" name="duration" min="3" max="200" value="17" aria-label="Number of days" style="width:90px"> <span class="muted">days</span>'}${!e && set.general.ai ? '<input name="about" style="flex-basis:100%" placeholder="Anything it should cover? (optional)" aria-label="What the course should cover">' : ''}<button>${e ? 'Save' : 'Add course'}</button>${e ? '<button type="button" class="ghost" data-act="setcancel">Cancel</button>' : ''}</form>
    <p class="small muted" style="margin-bottom:0">Each course has its own length, lessons, quizzes and tasks. ${set.general.ai ? 'When you add a course, Claude writes its syllabus from the course name (each run is billed to your API key).' : '<b>Automatic syllabus writing is off</b>, so a new course starts empty. Set ANTHROPIC_API_KEY on the server to switch it on.'}</p></div>
    <div class="card flat tableWrap"><table><tr><th>Course</th><th class="n">Days</th><th class="n">Batches</th><th class="n">Practice questions</th><th></th></tr>
    ${adm.courses.map(c => `<tr><td><a href="#/admin/course/${c.id}">${esc(c.name)}</a></td><td class="n">${c.duration}</td><td class="n">${c.batches}</td><td class="n">${c.questions}</td><td class="nowrap"><a class="btn sm" href="#/admin/course/${c.id}">Syllabus</a> <button class="sm ghost" data-act="courseedit" data-id="${c.id}">Rename</button> <button class="sm danger" data-act="coursedel" data-id="${c.id}">Delete</button></td></tr>`).join('')}</table></div>`;
  if (set.tab === 'practice') {
    const x = e || {}, tests = (x.tests || []).map(t => `${t[0]} -> ${t[1]}${t[2] ? ' @@ ' + t[2] : ''}`).join('\n');
    body = `<div class="card"><h3>${x.id ? 'Edit question' : 'New practice question'}</h3><form data-act="savepractice"><div class="grid g3"><div><label>Course</label><select name="course_id">${courseOpts(x.course_id)}</select></div>
    <div><label>Difficulty</label><select name="level">${['easy', 'medium', 'hard'].map(l => `<option ${x.level === l ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div><label>Language</label><select name="lang"><option value="python">Python</option><option value="javascript" ${x.lang === 'javascript' ? 'selected' : ''}>JavaScript</option></select></div></div>
    <label>Title</label><input name="title" required value="${esc(x.title)}"><label>Task for the student</label><textarea name="prompt" rows="3">${esc(x.prompt)}</textarea>
    <label>Starter code</label><textarea name="starter" class="code" style="min-height:90px">${esc(x.starter)}</textarea>
    <label>Tests, one per line: <span class="mono">expression -&gt; expected value</span></label><textarea name="tests" rows="4" class="mono" required>${esc(tests)}</textarea>
    <div class="row" style="margin-top:12px"><button>Save question</button>${x.id ? '<button type="button" class="ghost" data-act="setcancel">Cancel</button>' : ''}</div></form></div>
    <div class="card flat tableWrap"><table><tr><th>Question</th><th>Course</th><th>Difficulty</th><th></th></tr>
    ${set.practice.map(q => `<tr><td>${esc(q.title)}</td><td>${esc((adm.courses.find(c => c.id === q.course_id) || {}).name)}</td><td>${q.level}</td><td class="nowrap"><button class="sm ghost" data-act="pracedit" data-id="${q.id}">Edit</button> <button class="sm danger" data-act="pracdel" data-id="${q.id}">Delete</button></td></tr>`).join('') || '<tr><td colspan="4" class="muted">No questions yet.</td></tr>'}</table></div>`;
  }
  if (set.tab === 'arrange') body = arrangeBody();
  if (set.tab === 'general') {
    const g = set.general;
    body = `<div class="card"><h3>Workshop details</h3><form data-act="savegeneral"><div class="grid g2"><div><label>Workshop name</label><input name="workshop_name" value="${esc(g.workshop_name)}"></div><div><label>College</label><input name="college" value="${esc(g.college)}"></div></div>
    <label class="opt" style="margin-top:12px"><input type="checkbox" name="paste_block" ${g.paste_block ? 'checked' : ''}> Students cannot paste or drag text into code and answer boxes (link boxes still accept paste)</label>
    <button style="margin-top:12px">Save</button></form></div>
    <div class="card"><h3>Backup</h3><p class="muted">Download a copy of the whole database. Do this before big changes, and keep the file private: it holds student details.</p><a class="btn ghost" href="/api/admin/backup">Download backup</a></div>`;
  }
  view().innerHTML = `<h1>Settings</h1><div class="tabs">${tabs.map(([k, t]) => `<button data-act="settab" data-k="${k}" class="${set.tab === k ? 'on' : ''}">${t}</button>`).join('')}</div>${body}`;
  if (set.tab === 'arrange') wireArrange();
}
const editSet = item => { set.editing = JSON.parse(JSON.stringify(item)); drawSettings(); window.scrollTo(0, 0); };
async function saveSet(path, id, body, msg) {
  try { await api(id ? `${path}/${id}` : path, id ? 'PUT' : 'POST', body); set.editing = null; toast(msg); await adminSettings(); } catch (e) { fail(e); }
}
async function delSet(path, ask) {
  if (!confirm(ask)) return;
  try { await api(path, 'DELETE'); set.editing = null; await adminSettings(); } catch (e) { fail(e); }
}

Object.assign(actions, {
  async recheck() { try { await loadMe(); route(); if (!me.batch || me.batch.state === 'upcoming') toast('Still waiting'); } catch (e) { fail(e); } },
  async prun(el) {
    const q = pracQ(el), out = $('#po' + q.id);
    el.disabled = true; out.hidden = false; out.textContent = 'Running...';
    const r = await runCode(q.lang, 'run', $('#pc' + q.id).value);
    out.textContent = runText(r);
    $('#pt' + q.id).innerHTML = idleTests(q.tests);
    el.disabled = false;
  },
  async pcheck(el) {
    const q = pracQ(el), out = $('#po' + q.id), code = $('#pc' + q.id).value;
    el.disabled = true; out.hidden = false; out.textContent = 'Checking...';
    const r = await runCode(q.lang, 'test', code, q.tests);
    el.disabled = false;
    if (r.error) { out.textContent = 'Error: ' + r.error; return; }
    const crash = crashText(r.results);
    out.hidden = !(r.output || crash); out.textContent = [crash, r.output].filter(Boolean).join('\n\n');
    const passed = r.results.filter(x => x.ok).length;
    $('#pt' + q.id).innerHTML = q.tests.map((t, i) => `<div class="test ${r.results[i].ok ? 'pass' : 'fail'}"><span class="ic">${r.results[i].ok ? '&#10003;' : '&#10007;'}</span><span>${esc(t[2] || t[0])} ${r.results[i].ok ? '' : `<br>expected ${esc(t[1])}, got ${esc(r.results[i].got)}`}</span></div>`).join('');
    try {
      const s = await api(`/practice/${q.id}/submit`, 'POST', { code, passed, total: q.tests.length });
      q.code = code;
      if (s.solved) { q.solved = true; $('#ps' + q.id).textContent = 'Solved'; $('#ps' + q.id).className = 'chip ok'; fx.confetti(); }
      afterAction(); toast(s.solved ? 'All tests passed. Saved!' : `${passed} of ${q.tests.length} tests passed. Saved.`);
    } catch (e) { fail(e); }
  },
  settab(el) { set.tab = el.dataset.k; set.editing = null; drawSettings(); },
  setcancel() { set.editing = null; drawSettings(); },
  batchedit(el) { editSet(adm.batches.find(x => x.id == el.dataset.id)); },
  courseedit(el) { editSet(adm.courses.find(x => x.id == el.dataset.id)); },
  pracedit(el) { editSet(set.practice.find(x => x.id == el.dataset.id)); },
  batchdel(el) { delSet('/admin/batches/' + el.dataset.id, 'Delete this batch and its timetable?'); },
  coursedel(el) { delSet('/admin/courses/' + el.dataset.id, 'Delete this course?'); },
  pracdel(el) { delSet('/admin/practice/' + el.dataset.id, 'Delete this practice question?'); },
});
Object.assign(forms, {
  async savebatch(f) {
    const id = set.editing && set.editing.id;
    try {
      const r = await api('/admin/batches' + (id ? '/' + id : ''), id ? 'PUT' : 'POST', Object.fromEntries(new FormData(f)));
      set.editing = null; toast(`Batch saved with a ${r.days}-day syllabus. ${r.note}`); await loadBatches(); route();
    } catch (e) { fail(e); }
  },
  async savecourse(f) {
    const v = Object.fromEntries(new FormData(f));
    if (set.editing) return saveSet('/admin/courses', set.editing.id, v, 'Course saved');
    try { const r = await api('/admin/courses', 'POST', v); toast('Course created'); await loadBatches(); location.hash = '#/admin/course/' + r.id; } catch (e) { fail(e); }
  },
  savepractice(f) { const v = Object.fromEntries(new FormData(f)); saveSet('/admin/practice', set.editing && set.editing.id, { ...v, tests: parseTests(v.tests) }, 'Question saved'); },
  async savegeneral(f) {
    const v = Object.fromEntries(new FormData(f));
    try { await api('/admin/settings', 'POST', { workshop_name: v.workshop_name, college: v.college, paste_block: !!v.paste_block }); settings.workshop_name = v.workshop_name; toast('Saved'); await adminSettings(); } catch (e) { fail(e); }
  },
});

// ------------------------------------------------------------------ admin overview: all batches, month by month
const newBatch = { open: false };
function batchBoard() {
  const cur = currentBatch(), months = new Map();
  [...adm.batches].sort((a, b) => b.start_date.localeCompare(a.start_date) || a.id - b.id).forEach(b => {
    const m = new Date(b.start_date + 'T00:00:00Z').toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    if (!months.has(m)) months.set(m, []);
    months.get(m).push(b);
  });
  const state = { active: ['ok', 'Running'], upcoming: ['warn', 'Upcoming'], ended: ['', 'Ended'] };
  return `<div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">Batches</h3><button data-act="nbopen">+ Start new batch</button></div>
  ${newBatch.open ? `<form data-act="startbatch" style="margin-top:14px"><div class="grid g2"><div><label>Batch name</label><input name="name" required maxlength="80" placeholder="December batch ${adm.batches.length + 1}"></div>
    <div><label>Course</label><select name="course_id">${courseOpts(cur && cur.course_id)}</select></div><div><label>From date</label><input type="date" name="start_date" required value="${todayIST()}"></div>
    <div><label>To date (blank means no end)</label><input type="date" name="end_date"></div></div>
    <label class="opt" style="margin-top:12px"><input type="checkbox" name="fit_syllabus" checked> Make the syllabus fit these dates (one day for each class, Monday to Saturday)</label>
    <div class="row" style="margin-top:12px"><button>Start batch</button><button type="button" class="ghost" data-act="nbclose">Cancel</button></div></form>` : ''}
  ${[...months].map(([m, list]) => `<h4 style="margin:16px 0 8px">${m} &middot; ${list.length} batch${list.length > 1 ? 'es' : ''}</h4>
    <div class="grid g3">${list.map(b => `<button type="button" class="bcard ${cur && b.id === cur.id ? 'on' : ''}" data-act="pickbatch" data-id="${b.id}">
      <b>${esc(b.name)}</b><span>${esc(b.course)}</span><span>${esc(shortDate(b.start_date))}${b.end_date ? ' to ' + esc(shortDate(b.end_date)) : ' onwards'}</span>
      <span>${b.students} student${b.students === 1 ? '' : 's'} <span class="chip ${state[b.state][0]}">${state[b.state][1]}</span></span></button>`).join('')}</div>`).join('')}
  <p class="small muted" style="margin-bottom:0">Click a batch to manage it. The details below are for <b>${esc(cur && cur.name)}</b>. Edit or delete batches under <a href="#/admin/settings">Settings</a>.</p></div>`;
}
Object.assign(actions, {
  nbopen() { newBatch.open = true; adminOverview(); },
  nbclose() { newBatch.open = false; adminOverview(); },
  pickbatch(el) { setBatchId(Number(el.dataset.id)); route(); },
});
forms.startbatch = async f => {
  try {
    const r = await api('/admin/batches', 'POST', Object.fromEntries(new FormData(f)));
    newBatch.open = false; setBatchId(r.id); toast(`New batch started with a ${r.days}-day syllabus. ${r.note}`); route();
  } catch (e) { fail(e); }
};

// ------------------------------------------------------------------ admin: one course's syllabus page
const FINAL = 1000; // the final test's "day" number
const contentSel = { id: 0 }; // course picked on the Content page
const batchCourse = () => adm.courses.find(c => c.id === (currentBatch() || {}).course_id) || adm.courses[0];
const shownCourse = () => (location.hash === '#/admin/content' && adm.courses.find(c => c.id === contentSel.id)) || batchCourse();
const courseLength = () => (me && me.role === 'admin' ? (shownCourse() || {}).duration : me && me.batch && me.batch.duration) || 17;
const syl = { data: null, edit: null };
async function adminCourse(id) {
  if (!syl.data || syl.data.course.id !== Number(id)) syl.edit = null;
  syl.data = await api('/admin/courses/' + Number(id));
  drawCourse();
}
function drawCourse() {
  const { course: c, days, locked, job, ai, short, chat } = syl.data;
  const first = c.id === Math.min(...adm.courses.map(x => x.id)), running = job && job.state === 'running';
  const e = syl.edit && days.find(d => d.day === syl.edit);
  const others = adm.courses.filter(x => x.id !== c.id);
  const length = `<div><label>Number of days (3 to 200)</label><input type="number" name="duration" min="3" max="200" value="${c.duration}" required style="width:130px"></div>`;
  view().innerHTML = `<p><a href="#/admin/settings">&larr; Settings</a></p><h1>${esc(c.name)} <span class="muted" style="font-size:16px">${c.duration} days</span></h1>
  ${short.map(b => `<div class="card"><b>${esc(b.name)} ends on ${esc(b.end_date)}, but its last class is on ${esc(b.last)}.</b><p class="muted small" style="margin-bottom:0">Change the batch end date in Settings, or students are locked out before the course finishes.</p></div>`).join('')}
  ${running ? `<div class="card"><b>Claude is writing this course: ${job.done} of ${job.total} days done.</b><p class="muted">This takes a few minutes. You can leave this page and come back.</p></div>` : ''}
  ${job && job.state === 'failed' ? `<div class="card"><b>Writing with Claude did not finish.</b><p class="err">${esc(job.error)}</p><p class="muted small">Nothing in the course was changed.</p></div>` : ''}
  ${e ? `<div class="card"><h3>Day ${e.day}</h3><form data-act="saveday" data-day="${e.day}"><div class="grid g2"><div><label>Title</label><input name="title" required value="${esc(e.title)}"></div><div><label>Module</label><input name="track" value="${esc(e.track)}"></div></div>
    <label>One-line summary</label><input name="summary" value="${esc(e.summary)}"><label>Lesson and explanation (plain text is fine)</label><textarea name="lesson" rows="14">${esc(e.lesson)}</textarea>
    <div class="row" style="margin-top:12px"><button>Save day</button><button type="button" class="ghost" data-act="daycancel">Cancel</button></div></form></div>` : ''}
  ${running ? '' : `<div class="card"><h3>Course length</h3><form data-act="build" data-how="resize" class="row" style="align-items:flex-end">${length}<button>Change length</button></form>
    <p class="small muted" style="margin-bottom:0">${locked ? 'Students have submitted work, so days can only be added at the end.' : 'A longer course gets practice and revision days after each topic. A shorter one merges neighbouring days. To get newly written explanations for the new length, use Claude below.'}</p></div>`}
  ${running || locked || first ? '' : `<div class="card"><h3>Fill the days with any AI chat (free, no API key)</h3>
    <p><b>${chat.written} of ${chat.total} days written.</b>${chat.text ? ` Next: ${chat.label}.` : ' The final test is ready too. Read through the days before students see them.'}</p>
    ${chat.text ? `<ol><li><button type="button" class="sm" data-act="copyask">Copy the request</button></li><li>Paste it into ChatGPT, Claude or Gemini and send it.</li><li>Copy the whole reply, paste it below and press Add. Repeat until all days are written.</li></ol>
    <details><summary class="small">See the request</summary><textarea id="askText" rows="8" readonly>${esc(chat.text)}</textarea></details>
    <form data-act="importchat"><label>Paste the reply here</label><textarea name="text" rows="6" required></textarea><button style="margin-top:10px">Add these days</button></form>` : ''}</div>`}
  ${running || locked ? '' : `<div class="card"><h3>Build the syllabus</h3><p class="muted small">Each of these replaces the days, quizzes, coding tasks and assignments of this course.</p>
    <details open><summary><b>Generate with Claude</b></summary>${ai ? `<form data-act="build" data-how="ai">${length}<label>What should it cover? (optional)</label><textarea name="about" rows="2" placeholder="Core Java for beginners, ending with a small console project"></textarea><button style="margin-top:10px">Generate syllabus</button></form><p class="small muted">Uses your Claude API key and costs money for each run. Read the lessons and check the quiz answers before students see them.</p>` : '<p>Claude cannot write lessons yet, because this server has no API key. Create a key at console.anthropic.com, set it as <code>ANTHROPIC_API_KEY</code> where the portal runs, and restart the portal. Then a Generate button appears here.</p>'}</details>
    <details><summary><b>Build from my topic list</b></summary><form data-act="build" data-how="topics">${length}<label>One topic per line, in teaching order</label><textarea name="topics" rows="6" required></textarea><button style="margin-top:10px">Create days</button></form><p class="small muted">Creates the day plan with a lesson outline. You add explanations, quizzes and tasks.</p></details>
    ${others.length ? `<details><summary><b>Copy another course</b></summary><form data-act="build" data-how="copy">${length}<label>Course to copy</label><select name="from">${courseOpts(others[0].id).replace(new RegExp(`<option value="${c.id}"[^<]*</option>`), '')}</select><button style="margin-top:10px">Copy and fit to length</button></form></details>` : ''}</div>`}
  ${running || locked || c.id === Math.min(...adm.courses.map(x => x.id)) ? '' : `<form data-act="build" data-how="clear" style="margin:0 0 14px"><button class="sm danger">Clear this syllabus</button> <span class="small muted">Empties every day, quiz, task and the final test, for example after copying the wrong course.</span></form>`}
  <div class="row" style="justify-content:space-between"><h3>Day by day</h3><button class="ghost" data-act="coursecontent" data-id="${c.id}">Edit quizzes and coding tasks</button></div>
  <div class="card flat tableWrap"><table><tr><th>Day</th><th>Topic</th><th class="n">Quiz</th><th class="n">Coding</th><th class="n">Assign.</th><th></th></tr>
  ${days.map(d => `<tr><td>${d.day}</td><td>${esc(d.title)}<div class="small muted">${esc(d.track)}${d.lesson ? '' : ' &middot; <span class="stale">no lesson yet</span>'}</div></td><td class="n">${d.questions}</td><td class="n">${d.challenges}</td><td class="n">${d.assignments}</td><td><button class="sm ghost" data-act="dayedit" data-day="${d.day}">Edit</button></td></tr>`).join('')}</table></div>`;
  if (running) timers.push(setTimeout(() => adminCourse(c.id).catch(fail), 4000));
}
Object.assign(actions, {
  async copyask() {
    const text = syl.data.chat.text;
    try { await navigator.clipboard.writeText(text); toast('Copied. Paste it into the AI chat.'); }
    catch { const t = $('#askText'); t.closest('details').open = true; t.select(); toast('Press Ctrl+C to copy'); }
  },
  dayedit(el) { syl.edit = Number(el.dataset.day); drawCourse(); window.scrollTo(0, 0); },
  daycancel() { syl.edit = null; drawCourse(); },
  coursecontent(el) { contentSel.id = Number(el.dataset.id); content.day = 0; content.editing = null; location.hash = '#/admin/content'; },
});
Object.assign(forms, {
  async saveday(f) {
    const v = Object.fromEntries(new FormData(f));
    // plain text becomes paragraphs
    if (v.lesson.trim() && !/<(p|h3|h4|ul|ol|pre|table)\b/i.test(v.lesson)) v.lesson = v.lesson.trim().split(/\n\s*\n/).map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
    try { await api(`/admin/courses/${syl.data.course.id}/days/${f.dataset.day}`, 'PUT', v); syl.edit = null; toast('Day saved'); await adminCourse(syl.data.course.id); } catch (e) { fail(e); }
  },
  async importchat(f) {
    try {
      const r = await api(`/admin/courses/${syl.data.course.id}/import`, 'POST', Object.fromEntries(new FormData(f)));
      toast(`Added ${r.days} days${r.final ? ' and the final test' : ''}${r.skipped.length ? `. Incomplete, ask again: day ${r.skipped.join(', ')}` : ''}`);
      await adminCourse(syl.data.course.id);
    } catch (e) { fail(e); }
  },
  async build(f) {
    const how = f.dataset.how, body = { ...Object.fromEntries(new FormData(f)), how };
    if (how === 'clear' && !confirm('Empty this course\'s syllabus?')) return;
    if (how !== 'resize' && how !== 'clear' && !confirm('Replace this course\'s days, quizzes, coding tasks and assignments?')) return;
    if (how === 'resize' && Number(body.duration) < syl.data.course.duration && !confirm('Shorten the course? Neighbouring days are merged.')) return;
    try { await api(`/admin/courses/${syl.data.course.id}/build`, 'POST', body); toast(how === 'ai' ? 'Claude has started writing' : 'Syllabus updated'); await loadBatches(); await adminCourse(syl.data.course.id); } catch (e) { fail(e); }
  },
});

// ------------------------------------------------------------------ settings: arrange a syllabus by hand
const arr = { id: 0, data: null, day: null };
function arrangeBody() {
  const pick = `<div class="card"><label for="arrcourse" style="margin-top:0">Course</label><select id="arrcourse">${courseOpts(arr.id)}</select>
    <p class="small muted" style="margin-bottom:0">Move days up or down, add or remove days, and change everything inside each day.</p></div>`;
  if (!arr.data || arr.data.course.id !== arr.id) return pick + '<p class="muted">Loading...</p>';
  if (arr.day) return dayForm(arr.day);
  const { days, locked, lastWork } = arr.data;
  const move = (op, d, label, off) => `<button class="sm ghost" data-act="arrop" data-op="${op}" data-day="${d}" title="${op === 'up' ? 'Move up' : 'Move down'}" ${off || locked ? 'disabled' : ''}>${label}</button>`;
  return `${pick}${locked ? '<div class="card"><b>Students have submitted work in this course.</b><p class="muted small" style="margin-bottom:0">You can edit any day and add days at the end. You can remove a day only if no student has work on it or on a later day. Days cannot be moved.</p></div>' : ''}
  <div class="card flat tableWrap"><table><tr><th>Day</th><th>Topic</th><th>Order</th><th></th></tr>
  ${days.map((d, i) => `<tr><td>${d.day}</td><td>${esc(d.title)}<div class="small muted">Quiz ${d.questions} &middot; Coding ${d.challenges} &middot; Assignments ${d.assignments}${d.lesson ? '' : ' &middot; no lesson yet'}</div></td>
    <td class="nowrap">${move('up', d.day, '&uarr;', i === 0)} ${move('down', d.day, '&darr;', i === days.length - 1)}</td>
    <td class="nowrap"><button class="sm" data-act="arredit" data-day="${d.day}">Edit</button> <button class="sm danger" data-act="arrop" data-op="remove" data-day="${d.day}" ${locked && d.day <= lastWork ? 'disabled title="Students have work on this day or a later one"' : ''}>Remove</button></td></tr>`).join('')}</table></div>
  <button data-act="arrop" data-op="add">+ Add a day at the end</button>`;
}
function wireArrange() {
  if (!adm.courses.some(c => c.id === arr.id)) arr.id = adm.courses[0].id;
  const sel = $('#arrcourse');
  if (sel) { sel.value = arr.id; sel.onchange = () => { arr.id = Number(sel.value); arr.day = null; loadArrange(); }; }
  if (!arr.day && (!arr.data || arr.data.course.id !== arr.id)) loadArrange();
}
async function loadArrange() {
  const id = arr.id;
  try { const data = await api('/admin/courses/' + id); if (id !== arr.id || set.tab !== 'arrange' || location.hash !== '#/admin/settings') return; arr.data = data; drawSettings(); } catch (e) { fail(e); }
}
const removeBtn = '<button type="button" class="sm danger" data-act="arrdrop" style="margin-top:10px">Remove</button>';
const pickList = (name, value, list) => `<select data-f="${name}">${list.map(([v, t]) => `<option value="${v}" ${String(value) === v ? 'selected' : ''}>${t}</option>`).join('')}</select>`;
const itemHtml = {
  questions: (q = {}) => `<div class="box item" data-id="${q.id || ''}"><label>Question</label><input data-f="text" value="${esc(q.text)}">
    <div class="grid g2">${[0, 1, 2, 3].map(i => `<div><label>Option ${'ABCD'[i]}</label><input data-f="o${i}" value="${esc((q.options || [])[i])}"></div>`).join('')}
    <div><label>Correct option</label>${pickList('answer', q.answer || 0, [['0', 'A'], ['1', 'B'], ['2', 'C'], ['3', 'D']])}</div><div><label>Marks</label><input data-f="marks" type="number" min="1" value="${q.marks || 2}"></div></div>${removeBtn}</div>`,
  challenges: (x = {}) => `<div class="box item" data-id="${x.id || ''}"><label>Title</label><input data-f="title" value="${esc(x.title)}">
    <label>Task for the student</label><textarea data-f="prompt" rows="3">${esc(x.prompt)}</textarea>
    <div class="grid g2"><div><label>Language</label>${pickList('lang', x.lang || 'python', [['python', 'Python'], ['javascript', 'JavaScript']])}</div><div><label>Marks</label><input data-f="marks" type="number" min="1" value="${x.marks || 10}"></div></div>
    <label>Starter code</label><textarea data-f="starter" class="code" style="min-height:90px">${esc(x.starter)}</textarea>
    <label>Tests, one per line: <span class="mono">expression -&gt; expected value</span></label><textarea data-f="tests" rows="3" class="mono">${esc((x.tests || []).map(t => `${t[0]} -> ${t[1]}${t[2] ? ' @@ ' + t[2] : ''}`).join('\n'))}</textarea>${removeBtn}</div>`,
  assignments: (a = {}) => `<div class="box item" data-id="${a.id || ''}"><label>Title</label><input data-f="title" value="${esc(a.title)}">
    <label>What the student must do</label><textarea data-f="description" rows="3">${esc(a.description)}</textarea>
    <div class="grid g2"><div><label>Student submits</label>${pickList('kind', a.kind || 'text', [['text', 'A written answer'], ['link', 'A link']])}</div><div><label>Marks</label><input data-f="marks" type="number" min="1" value="${a.marks || 20}"></div></div>${removeBtn}</div>`,
};
function dayForm(d) {
  const part = (key, title, add) => `<div class="card"><h3>${title}</h3><div data-list="${key}">${d[key].map(x => itemHtml[key](x)).join('')}</div>
    <button type="button" class="ghost" data-act="arradd" data-k="${key}" style="margin-top:10px">${add}</button></div>`;
  return `<p><button type="button" class="ghost" data-act="arrback">&larr; All days</button></p>
  <form data-act="arrsave" novalidate><div class="card"><h3>Day ${d.day}: ${esc(arr.data.course.name)}</h3><div class="grid g2"><div><label>Title</label><input name="title" value="${esc(d.title)}"></div><div><label>Module</label><input name="track" value="${esc(d.track)}"></div></div>
    <label>One-line summary</label><input name="summary" value="${esc(d.summary)}"><label>Lesson and explanation (plain text is fine)</label><textarea name="lesson" rows="14">${esc(d.lesson)}</textarea></div>
  ${part('questions', 'Quiz questions', '+ Add question')}${part('challenges', 'Coding practice', '+ Add coding task')}${part('assignments', 'Assignments', '+ Add assignment')}
  <div class="row"><button>Save day ${d.day}</button><button type="button" class="ghost" data-act="arrback">Cancel</button></div></form>`;
}
Object.assign(actions, {
  async arredit(el) {
    try { arr.day = await api(`/admin/courses/${arr.id}/days/${el.dataset.day}`); drawSettings(); window.scrollTo(0, 0); } catch (e) { fail(e); }
  },
  arrback() { arr.day = null; drawSettings(); },
  arradd(el) { document.querySelector(`[data-list="${el.dataset.k}"]`).insertAdjacentHTML('beforeend', itemHtml[el.dataset.k]()); },
  arrdrop(el) { el.closest('.item').remove(); },
  async arrop(el) {
    const { op, day } = el.dataset;
    if (op === 'remove' && !confirm(`Remove day ${day} with its lesson, quiz and tasks?`)) return;
    try { await api(`/admin/courses/${arr.id}/arrange`, 'POST', { op, day: Number(day) || 0 }); toast('Syllabus updated'); await loadBatches(); await loadArrange(); } catch (e) { fail(e); }
  },
});
forms.arrsave = async f => {
  const body = Object.fromEntries(new FormData(f));
  if (body.lesson.trim() && !/<(p|h3|h4|ul|ol|pre|table)\b/i.test(body.lesson)) body.lesson = body.lesson.trim().split(/\n\s*\n/).map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  for (const key of ['questions', 'challenges', 'assignments']) {
    body[key] = [...f.querySelectorAll(`[data-list="${key}"] .item`)].map(box => {
      const v = { id: Number(box.dataset.id) || null };
      box.querySelectorAll('[data-f]').forEach(i => { v[i.dataset.f] = i.value; });
      if (key === 'questions') { v.options = [v.o0, v.o1, v.o2, v.o3]; v.answer = Number(v.answer); }
      if (key === 'challenges') v.tests = parseTests(v.tests);
      return v;
    });
  }
  try { await api(`/admin/courses/${arr.id}/days/${arr.day.day}`, 'PUT', body); arr.day = null; toast('Day saved'); await loadArrange(); } catch (e) { fail(e); }
};
