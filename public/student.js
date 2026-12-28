'use strict';
// Student screens: home with 3D journey, classes, assignments, playground, leaderboard, and the Nex chat assistant.
const shortDate = d => fmtClassDate(d).replace(/ \d{4}$/, '');
const known = { badges: null };
function setFlame() {
  const f = $('#flame'); if (!f) return;
  f.innerHTML = flameSvg(me.streak ? '' : 'off') + `<b>${me.streak || 0}</b>`; f.classList.toggle('off', !me.streak);
}
async function afterAction() {
  try {
    const d = await api('/dashboard');
    me.streak = d.streak.current; setFlame();
    const now = new Set(d.badges.filter(b => b.earned).map(b => b.id));
    if (known.badges) d.badges.filter(b => b.earned && !known.badges.has(b.id)).forEach(b => { setTimeout(() => toast(`New badge unlocked: ${b.name}!`), 600); fx.confetti(); });
    known.badges = now;
  } catch {}
}
const greeting = () => { const h = Number(new Date().toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' })); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

let tipEl = null;
function showTip(d, x, y) {
  if (!tipEl) { tipEl = document.createElement('div'); tipEl.className = 'jtip'; document.body.appendChild(tipEl); }
  if (!d) { tipEl.style.display = 'none'; return; }
  tipEl.innerHTML = `<b>Day ${d.day}</b>: ${esc(d.title)}<small>${d.done ? 'Completed' : d.open ? 'Open. Click to start' : 'Locked until released'}</small>`;
  tipEl.style.display = 'block'; tipEl.style.left = Math.min(x + 14, innerWidth - 250) + 'px'; tipEl.style.top = y + 14 + 'px';
}

function availabilityCard(av, withLink = true) {
  return `<div class="card lift"><div class="eyebrow">Trainer availability (IST)</div>
  ${av.now ? `<div class="big"><span class="dot live"></span>Available now</div><div class="small muted">${esc(av.now.topic || '')} until ${esc(av.now.end_time)}${av.now.trainer ? ' &middot; ' + esc(av.now.trainer) : ''}</div>`
    : `<div class="big"><span class="dot"></span>Not available right now</div>${av.next ? `<div class="small muted">Next: ${esc(av.next.label)}${av.next.topic ? ' &middot; ' + esc(av.next.topic) : ''}</div>` : '<div class="small muted">No slots set yet</div>'}`}
  <div class="row" style="margin-top:10px"><button class="sm ghost" data-act="asktrainer">Ask a trainer</button>${withLink ? '<a class="small" href="#/classes">Full timetable</a>' : ''}</div></div>`;
}

// the portal's rules, as the server applies them
function rulesCard(fin) {
  const rules = [
    ['Daily streak', 'Do one activity every day: open a lesson, solve a coding or practice question, take a quiz, submit an assignment or ask Nex. <b>If you miss a day, your streak starts again from day 1.</b> Your best streak is still remembered.'],
    ['Weekends and holidays', 'On a holiday, or a Saturday or Sunday with no class, a coding challenge appears on your Home page. Pass all its tests to keep your streak going.'],
    ['No copy and paste', 'Type your code and answers yourself. Pasting is blocked, and your trainer can see how often it was tried.'],
    ['Lessons', 'A new day opens when your trainer releases it.'],
    ['Daily quiz', 'You can submit each quiz only once, so check your answers first.'],
    ['Coding challenges', 'You can try again as often as you like. Your best score is kept.'],
    ['Assignments and projects', 'Submit before the deadline. Late work is marked as late. You can update it until your trainer gives marks.'],
    ['Final test', `One attempt only${fin && fin.minutes ? `, ${fin.minutes} minutes` : ''}. The timer keeps running if you leave the page.`],
    ['Batch end date', 'After your batch ends you can view your work, but not submit anything new.'],
  ];
  return `<div class="card rules"><h3>Portal rules</h3><ol>${rules.map(([t, text]) => `<li><b>${t}:</b> ${text}</li>`).join('')}</ol></div>`;
}

// ------------------------------------------------------------------ home
async function renderDashboard() {
  const [d, fin] = await Promise.all([api('/dashboard'), api('/final').catch(() => null)]);
  me.streak = d.streak.current; setFlame(); known.badges = new Set(d.badges.filter(b => b.earned).map(b => b.id));
  const m = d.me, lv = d.level, nc = d.nextClass, s = d.streak;
  const lvPct = lv.to ? Math.round(((lv.xp - lv.from) / (lv.to - lv.from)) * 100) : 100;
  const tracks = [...new Set(d.days.map(x => x.track))];
  const mission = d.mission;
  const news = d.announcements.slice(0, 2);
  view().innerHTML = `<div class="hero fancy"><div><h1>${greeting()}, ${esc(me.name.split(' ')[0])}</h1>
    <div class="lvl"><span class="pill">Level ${lv.index} &middot; ${esc(lv.name)}</span><span class="small" style="color:#cfd8ee">${m.xp} XP${lv.nextName ? ` &middot; ${lv.to - lv.xp} XP to ${esc(lv.nextName)}` : ''}</span></div>
    <div style="max-width:330px;margin-top:10px">${pctBar(lvPct)}</div>
    <div class="small" style="color:#cfd8ee;margin-top:8px">${esc(settings.workshop_name)} &middot; Day ${d.unlocked} of ${d.days.length} open</div></div>
    <div style="text-align:center">${flameSvg(s.current ? 'big' : 'big off')}<div style="font-size:32px;font-weight:800;line-height:1" data-count="${s.current}">0</div>
    <div class="small" style="color:#cfd8ee">day streak &middot; best ${s.longest}</div></div></div>
  ${fin && fin.startsAt && !fin.open && !fin.submitted ? `<div class="card news"><div class="eyebrow">${esc(fin.title)}</div><p>Scheduled for <b>${esc(new Date(fin.startsAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }))}</b>. ${fin.count} questions, ${fin.minutes} minutes.</p><a class="btn ghost" href="#/final">See the countdown</a></div>` : ''}
  ${fin && (fin.open || fin.submitted) ? `<div class="card news"><div class="eyebrow">Final test</div>${fin.submitted ? `<p>You scored <b>${fin.score}/${fin.max}</b> in the final test.</p><a class="btn ghost" href="#/final">Review answers</a>` : `<p><b>The final test is open.</b> ${fin.count} questions, ${fin.minutes} minutes, one attempt.</p><a class="btn" href="#/final">${fin.started ? 'Continue the test' : 'Start the test'}</a>`}</div>` : ''}
  ${news.map(a => `<div class="card news"><div class="eyebrow">Announcement &middot; ${esc(fmtDate(a.created_at))}</div><p>${esc(a.text)}</p></div>`).join('')}
  ${d.sunday ? `<div class="card news"><div class="eyebrow">Today's coding challenge</div><p><b>${esc(d.sunday.title)}</b>: ${d.sunday.done ? 'done for today. Your streak is safe.' : 'solve it today to keep your streak going.'}</p><a class="btn ${d.sunday.done ? 'ghost' : ''}" href="#/sunday">${d.sunday.done ? 'View' : 'Solve now'}</a></div>` : ''}
  <div class="split"><div class="card" style="padding:0;margin:0"><div id="journey"><canvas></canvas>
    <div class="cap"><b>Your ${d.days.length}-day journey</b>Drag to spin &middot; click a day to open it</div>
    <div class="legend"><span><i style="background:#ff741f"></i>Done</span><span><i style="background:#6fc3ff"></i>Open</span><span><i style="background:#3a4f78"></i>Locked</span></div></div></div>
  <div class="side"><div class="card mission"><div class="eyebrow">Today's mission</div><div class="big">${esc(mission.text)}</div>
    <div class="small">${s.todayDone ? 'Today is counted in your streak. Nice!' : s.current ? `Do this today to keep your ${s.current}-day streak alive` : 'Do this today to start your streak'}</div>
    ${mission.route === '#/chat' ? '<button class="btn" data-act="openchat">Ask Nex</button>' : `<a class="btn" href="${mission.route}">Start</a>`}</div>
  <div class="card lift"><div class="eyebrow">Next class</div>${nc ? `<div class="big">Day ${nc.day} &middot; ${esc(nc.label)}</div>
    <div class="small muted">${esc(nc.start_time)} to ${esc(nc.end_time)} IST &middot; ${esc(nc.mode)}${nc.venue ? ' &middot; ' + esc(nc.venue) : ''}</div>
    <div class="big" id="cd" style="color:var(--orange);margin-top:6px">&nbsp;</div>` : '<div class="muted">No upcoming class on the timetable.</div>'}</div>
  ${availabilityCard(d.availability)}</div></div>
  <div class="grid g4" style="margin-bottom:18px"><div class="kpi"><b data-count="${m.total}">0</b><span>Total marks (of ${d.maxSoFar} so far)</span></div>
  <div class="kpi"><b data-count="${m.rank}" data-prefix="#">#0</b><span>Rank of ${d.students}</span></div>
  <div class="kpi"><b data-count="${d.pendingCount}">0</b><span>Assignments to submit</span></div>
  <div class="kpi"><b data-count="${m.coding + m.quiz}">0</b><span>Coding and quiz marks</span></div></div>
  ${rulesCard(fin)}
  <div class="card"><h3>Your streak map</h3>${streakMap(d.streak_map)}
    <div class="small muted">Solve a challenge or practice question, take a quiz, submit an assignment or ask Nex a question to keep the flame alive. Active ${s.activeDays} day${s.activeDays === 1 ? '' : 's'} so far.</div></div>
    <div class="card"><h3>To do</h3>${d.pendingAssignments.length ? d.pendingAssignments.map(a => `<div class="row" style="justify-content:space-between;margin:6px 0"><span>${esc(a.title)}</span><span class="deadline">${a.due_date ? 'due ' + esc(shortDate(a.due_date)) : 'no deadline'}</span></div>`).join('') + '<a href="#/assignments">Open assignments</a>' : '<p class="muted">You have submitted everything that is open. Great work!</p>'}</div>
  <div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">Badges</h3><span class="muted small">${d.badges.filter(b => b.earned).length} of ${d.badges.length} earned</span></div>
    <div class="badges" style="margin-top:12px">${d.badges.map(b => `<div class="badge ${b.earned ? 'on' : ''}" title="${esc(b.desc)}"><div class="m">${esc(b.code)}</div><b>${esc(b.name)}</b><small>${esc(b.desc)}</small></div>`).join('')}</div></div>
  ${tracks.map(t => `<div class="track"><span style="background:${trackColor(t)}"></span><h2 style="margin:0">${esc(t)}</h2></div>
  <div class="grid g3">${d.days.filter(x => x.track === t).map(x => `<a class="day ${x.open ? '' : 'locked'}" href="#/day/${x.day}">
    <div class="n">Day ${x.day}${x.class_date ? ' &middot; ' + esc(shortDate(x.class_date)) : ''}</div><h3>${esc(x.title)}</h3><div class="small muted">${esc(x.summary)}</div>
    <div style="margin-top:8px">${!x.open ? '<span class="chip">Locked</span>' : `${x.done ? '<span class="chip ok">Done</span> ' : ''}${x.challenges ? `<span class="chip ${x.solved === x.challenges ? 'ok' : ''}">Coding ${x.solved}/${x.challenges}</span> ` : ''}${x.questions ? (x.quiz ? `<span class="chip ok">Quiz ${x.quiz.score}/${x.quiz.max}</span>` : '<span class="chip warn">Quiz to take</span>') : ''}`}</div></a>`).join('')}</div>`).join('')}`;

  if (nc) {
    const start = new Date(`${nc.class_date}T${nc.start_time}:00+05:30`), end = new Date(`${nc.class_date}T${nc.end_time}:00+05:30`);
    every(() => {
      const el = $('#cd'); if (!el) return;
      const now = new Date();
      if (now >= start && now < end) { el.innerHTML = '<span class="dot live"></span>Live now'; return; }
      if (now >= end) { el.textContent = 'Class finished'; return; }
      let s = Math.floor((start - now) / 1000); const dd = Math.floor(s / 86400); s -= dd * 86400; const hh = Math.floor(s / 3600); s -= hh * 3600; const mm = Math.floor(s / 60);
      el.textContent = `Starts in ${dd ? dd + 'd ' : ''}${hh}h ${mm}m ${s - mm * 60}s`;
    }, 1000);
  }
  fx.journey($('#journey'), d.days.map(x => ({ day: x.day, title: x.title, open: x.open, done: x.done })), {
    streak: s.current,
    onPick: x => { if (x.open) location.hash = '#/day/' + x.day; else toast(`Day ${x.day} opens when your trainer releases it`, true); },
    onHover: (x, cx, cy) => showTip(x, cx, cy),
  });
}

// ------------------------------------------------------------------ classes
async function renderClasses() {
  const d = await api('/schedule'), av = d.availability, wd = av.nowIST.weekday;
  view().innerHTML = `<h1>Classes and timetable</h1><p class="muted">All times are Indian Standard Time (IST). Your trainer can change a date or time, so check back often.</p>
  <div class="split"><div class="tl">${d.classes.map(c => `<div class="tli ${c.state}"><span class="nd">${c.day}</span><div class="card lift"><div class="row" style="justify-content:space-between"><b>Day ${c.day}: ${esc(c.title)}</b>
    <span class="chip ${c.state === 'done' ? 'ok' : c.state === 'today' ? 'warn' : ''}">${c.state === 'done' ? 'Done' : c.state === 'today' ? 'Today' : 'Upcoming'}</span></div>
    <div class="small muted">${c.class_date ? esc(c.label) : 'Date to be announced'} &middot; ${esc(c.start_time)} to ${esc(c.end_time)} &middot; ${esc(c.mode)}${c.venue ? ' &middot; ' + esc(c.venue) : ''}${c.trainer ? ' &middot; ' + esc(c.trainer) : ''}</div>
    <div class="small" style="margin-top:4px">${esc(c.summary)}</div>${c.notes ? `<p class="small"><b>Note:</b> ${esc(c.notes)}</p>` : ''}${c.materials ? `<p class="small"><b>Materials:</b> ${linkify(c.materials)}</p>` : ''}
    <div style="margin-top:6px">${c.open ? `<a href="#/day/${c.day}">Open lesson</a>` : '<span class="muted small">Opens when your trainer releases it</span>'}</div></div></div>`).join('')}</div>
  <div class="side">${availabilityCard(av, false)}<div class="card"><h3>Trainer office hours</h3><div class="tableWrap"><table class="oh">${av.slots.map(o => `<tr><td ${o.weekday === wd ? 'class="now"' : ''}>${WDN[o.weekday]}</td><td ${o.weekday === wd ? 'class="now"' : ''}>${esc(o.start_time)} to ${esc(o.end_time)}</td><td ${o.weekday === wd ? 'class="now"' : ''}>${esc(o.topic || '')}</td></tr>`).join('') || '<tr><td class="muted">No office hours set yet.</td></tr>'}</table></div>
    <p class="small muted">Outside these hours, use "Ask a trainer" and your question waits for an answer here in the chat.</p></div></div></div>`;
  const t = document.querySelector('.tli.today') || [...document.querySelectorAll('.tli.upcoming')][0];
  if (t) setTimeout(() => t.scrollIntoView({ block: 'center', behavior: fx.reduced ? 'auto' : 'smooth' }), 400);
}

// ------------------------------------------------------------------ assignments
async function renderAssignments() {
  const list = await api('/assignments');
  const todo = list.filter(a => !a.mine).sort((a, b) => (a.due_date || '9') .localeCompare(b.due_date || '9')), sent = list.filter(a => a.mine);
  const card = a => {
    const s = a.mine, graded = s && s.marks !== null;
    const dl = a.due_date ? `<span class="deadline ${a.overdue ? 'over' : a.dueSoon ? 'soon' : ''}">${a.overdue ? 'Overdue &middot; ' : a.dueSoon ? 'Due soon &middot; ' : 'Due '}${esc(shortDate(a.due_date))}</span>` : '';
    return `<div class="card lift"><div class="row" style="justify-content:space-between"><h3 style="margin:0">Day ${a.day}: ${esc(a.title)}</h3><span class="row" style="gap:6px">${dl}<span class="chip ${graded ? 'ok' : s ? 'warn' : ''}">${graded ? `Graded ${s.marks}/${a.marks}` : s ? 'Submitted, waiting for marks' : a.marks + ' marks'}</span></span></div>
    <p style="white-space:pre-wrap">${esc(a.description)}</p>
    ${graded && s.feedback ? `<div class="fb"><b>Trainer feedback:</b> ${esc(s.feedback)}</div>` : ''}${s && s.late ? '<p class="small stale">This was submitted after the deadline.</p>' : ''}
    <form data-act="subassign" data-id="${a.id}">${a.kind === 'link' ? `<label>Link (GitHub, notebook or live page)</label><input name="link" type="url" placeholder="https://" value="${esc(s && s.link)}" required ${graded ? 'disabled' : ''}>` : ''}
    <label>${a.kind === 'text' ? 'Your answer' : 'Notes for the trainer (optional)'}</label><textarea name="content" rows="${a.kind === 'text' ? 6 : 2}" ${a.kind === 'text' ? 'required' : ''} ${graded ? 'disabled' : ''}>${esc(s && s.content)}</textarea>
    ${graded ? '' : `<button style="margin-top:10px">${s ? 'Update submission' : 'Submit assignment'}</button>`}</form></div>`;
  };
  view().innerHTML = `<h1>Assignments</h1><p class="muted">Submit before the deadline. You can update a submission until your trainer gives marks. Marks count towards the scoreboard.</p>
  ${todo.length ? `<h2>To do (${todo.length})</h2>${todo.map(card).join('')}` : '<div class="card"><b>You have no open assignments right now.</b><p class="muted">New ones appear as each day is released.</p></div>'}
  ${sent.length ? `<h2>Submitted (${sent.length})</h2>${sent.map(card).join('')}` : ''}`;
}

// ------------------------------------------------------------------ playground
const SAMPLE = {
  python: '# Try anything here. Nothing is saved or graded.\nnames = ["Asha", "Ravi", "Meena"]\nfor i, n in enumerate(names, start=1):\n    print(i, n.upper())\n',
  javascript: '// Try anything here. Nothing is saved or graded.\nconst names = ["Asha", "Ravi", "Meena"];\nnames.forEach((n, i) => console.log(i + 1, n.toUpperCase()));\n',
};
function renderPlayground() {
  let lang = 'python';
  try { lang = localStorage.getItem('nx_pglang') || 'python'; } catch {}
  const load = l => { try { return localStorage.getItem('nx_pg_' + l); } catch { return null; } };
  view().innerHTML = `<div class="pg"><h1>Code playground</h1><p class="muted">Run Python or JavaScript right here in your browser, like a mini compiler. Nothing here is graded. Your code is kept on this device.</p>
  <div class="card"><div class="row" style="margin-bottom:10px"><select id="pglang" style="width:160px"><option value="python">Python</option><option value="javascript">JavaScript</option></select>
  <button data-act="pgrun">Run code</button><button class="ghost" data-act="pgask">Ask Nex about this code</button><button class="ghost" data-act="pgreset">Reset</button></div>
  <textarea class="code" id="pgcode" spellcheck="false"></textarea><div class="out" id="pgout">Output appears here. The first Python run downloads the engine (about 15 MB), so please wait a little.</div>
  <p class="small muted">Tip: input() is not available here. Use variables instead. A program that runs for more than 8 seconds is stopped.</p></div></div>`;
  const sel = $('#pglang'), ta = $('#pgcode'); sel.value = lang; ta.value = load(lang) || SAMPLE[lang];
  const save = () => { try { localStorage.setItem('nx_pg_' + sel.value, ta.value); } catch {} };
  ta.addEventListener('input', save);
  sel.onchange = () => { try { localStorage.setItem('nx_pglang', sel.value); } catch {} ta.value = load(sel.value) || SAMPLE[sel.value]; };
}

// ------------------------------------------------------------------ leaderboard
let lb = { type: 'marks' };
async function renderLeaderboard() {
  const d = await api('/leaderboard?type=' + lb.type), streak = d.type === 'streak';
  const top = d.rows.slice(0, 3), val = r => (streak ? r.streak : r.total);
  const pod = top.length === 3 ? `<div class="podium">${[1, 0, 2].map(i => `<div class="p${i + 1}"><small>#${i + 1}</small><b>${esc(top[i].name)}</b><div class="num">${val(top[i])}</div><small>${streak ? 'day streak' : 'marks'}</small></div>`).join('')}</div>` : '';
  view().innerHTML = `<h1>Leaderboard</h1><div class="tabs"><button data-act="lbtab" data-k="marks" class="${streak ? '' : 'on'}">Top scores</button><button data-act="lbtab" data-k="streak" class="${streak ? 'on' : ''}">Longest streaks</button></div>
  <p class="muted">${streak ? 'Days in a row with learning activity. Come back every day to climb!' : `Scores out of ${d.maxSoFar} marks available so far.`}</p>${pod}
  <div class="card flat tableWrap"><table><tr><th>Rank</th><th>Name</th><th>Level</th><th class="n">${streak ? 'Streak' : 'Marks'}</th><th class="n">${streak ? 'Best' : 'Streak'}</th>${streak ? '' : '<th style="min-width:130px">Score</th>'}</tr>
  ${d.rows.map(r => `<tr class="${r.me ? 'me' : ''}"><td>${r.rank}</td><td>${esc(r.name)}${r.me ? ' (you)' : ''}<div class="small muted">${esc(r.branch)}</div></td><td>${esc(r.level)}</td><td class="n">${streak ? `<span class="flameN">${flameSvg()}${r.streak}</span>` : r.total}</td><td class="n">${streak ? r.longest : r.streak}</td>${streak ? '' : `<td>${pctBar(r.pct)}</td>`}</tr>`).join('')}
  ${d.me && !d.rows.some(r => r.me) ? `<tr class="me"><td>${d.me.rank}</td><td>${esc(d.me.name)} (you)</td><td>${esc(d.me.level)}</td><td class="n">${streak ? d.me.streak : d.me.total}</td><td class="n">${streak ? d.me.longest : d.me.streak}</td>${streak ? '' : `<td>${pctBar(d.me.pct)}</td>`}</tr>` : ''}</table></div>`;
}

// ------------------------------------------------------------------ Nex chat
const chat = { mounted: false, open: false, last: 0, seen: 0, msgs: [], busy: false, poll: null, ai: false, codeEl: null, loaded: false };
const fmtMsg = t => String(t).split(/```/).map((p, i) => i % 2
  ? `<pre>${esc(p.replace(/^[a-zA-Z]*\n/, ''))}</pre>`
  : esc(p).replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>')).join('');
const seenGet = () => { try { return Number(localStorage.getItem('nx_seen_' + me.id)) || 0; } catch { return 0; } };
const seenSet = n => { try { localStorage.setItem('nx_seen_' + me.id, n); } catch {} };

function msgHtml(m, i) {
  const who = m.role === 'trainer' ? 'Trainer' : m.role === 'bot' ? 'Nex' : '';
  let extra = '';
  if (m.role === 'bot' && m.source === 'unsure') {
    const prev = chat.msgs.slice(0, i).reverse().find(x => x.role === 'student');
    if (prev && prev.id && !prev.doubt) extra = `<div class="ask"><button class="sm" data-act="docdoubt" data-id="${prev.id}">Ask a trainer</button></div>`;
  }
  return `<div class="msg ${m.role}">${who ? `<span class="who">${who}${m.source === 'ai' ? ' &middot; AI' : ''}</span>` : ''}${fmtMsg(m.content)}${extra}</div>`;
}
function drawChat(typing) {
  const box = $('#nex-msgs'); if (!box) return;
  const welcome = `<div class="msg bot"><span class="who">Nex</span>Hi ${esc(me.name.split(' ')[0])}! I'm Nex, your study buddy. Ask me about ${esc(me.batch.course)}, paste an error, or ask about class timings, deadlines and your streak.</div>`;
  box.innerHTML = welcome + chat.msgs.map(msgHtml).join('') + (typing ? '<div class="msg bot typing"><span></span><span></span><span></span></div>' : '');
  box.scrollTop = box.scrollHeight;
}
function drawChips() {
  const onDay = location.hash.startsWith('#/day/') && dayState.data;
  const chips = [...(onDay ? [`Explain "${dayState.data.day.title}" simply`] : []), 'When is the next class?', 'Is the trainer available?', 'My streak and score', 'Assignments due'];
  $('#nex-chips').innerHTML = chips.map(c => `<button type="button" data-act="chip" data-t="${esc(c)}">${esc(c)}</button>`).join('');
}
function mountChat() {
  if (chat.mounted) return; chat.mounted = true;
  const fab = document.createElement('button'); fab.id = 'nex-fab'; fab.title = 'Ask Nex, your study assistant'; fab.setAttribute('aria-label', 'Open Nex study assistant');
  fab.dataset.act = 'togglechat'; fab.innerHTML = '<span style="font-weight:800;font-size:17px">Nex</span><span class="un"></span>';
  const panel = document.createElement('div'); panel.id = 'nex-panel'; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Nex study assistant');
  panel.innerHTML = `<header><div class="av">N</div><div><b>Nex</b><small id="nex-sub">Study assistant</small></div><button data-act="togglechat" aria-label="Close chat">&times;</button></header>
  <div id="nex-msgs"></div><div id="nex-chips"></div>
  <form id="nex-form" data-act="sendchat"><textarea id="nex-in" rows="1" maxlength="1500" placeholder="Ask a question or paste an error..." aria-label="Your question"></textarea><button>Send</button>
  <div class="opts"><label><input type="checkbox" id="nex-doubt"> Send to the trainer</label><label id="nex-codewrap" hidden><input type="checkbox" id="nex-code"> Include my code</label></div></form>`;
  document.body.append(fab, panel);
  $('#nex-in').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#nex-form').requestSubmit(); } });
  document.addEventListener('focusin', chat.onFocus = e => { if (e.target.matches && e.target.matches('textarea.code') && e.target.id !== 'nex-in') { chat.codeEl = e.target; const w = $('#nex-codewrap'); if (w) w.hidden = false; } });
  loadChat(true);
  api('/dashboard').then(d => { known.badges = new Set(d.badges.filter(b => b.earned).map(b => b.id)); me.streak = d.streak.current; setFlame(); chat.ai = d.ai; }).catch(() => {});
  chat.poll = setInterval(() => { if (!document.hidden && me) loadChat(false); }, 25000);
}
function unmountChat() {
  if (!chat.mounted) return;
  clearInterval(chat.poll); document.removeEventListener('focusin', chat.onFocus);
  ['nex-fab', 'nex-panel'].forEach(id => { const e = document.getElementById(id); if (e) e.remove(); });
  Object.assign(chat, { mounted: false, open: false, last: 0, msgs: [], loaded: false, codeEl: null });
}
async function loadChat(first) {
  try {
    const d = await api('/chat' + (first ? '' : '?after=' + chat.last));
    chat.ai = d.ai;
    if (first) { chat.msgs = d.messages; chat.loaded = true; } else if (d.messages.length) chat.msgs.push(...d.messages.filter(m => !chat.msgs.some(x => x.id === m.id)));
    chat.last = chat.msgs.reduce((a, m) => Math.max(a, m.id || 0), 0);
    const sub = $('#nex-sub'); if (sub) sub.textContent = chat.ai ? 'AI study assistant' : 'Study assistant';
    const fresh = chat.msgs.some(m => m.role === 'trainer' && m.id > seenGet());
    if (chat.open) { seenSet(chat.last); drawChat(); } else if (fresh) $('#nex-fab').classList.add('unread');
  } catch {}
}
function openChat() {
  if (!chat.mounted) mountChat();
  chat.open = true; $('#nex-panel').classList.add('open'); $('#nex-fab').classList.remove('unread');
  seenSet(chat.last); drawChat(); drawChips();
  const w = $('#nex-codewrap'); if (w) w.hidden = !(chat.codeEl && document.contains(chat.codeEl));
  setTimeout(() => $('#nex-in') && $('#nex-in').focus(), 60);
  loadChat(false);
}
const closeChat = () => { chat.open = false; const p = $('#nex-panel'); if (p) p.classList.remove('open'); };
async function sendChat(text, { doubt = false, code = '' } = {}) {
  text = text.trim(); if (!text || chat.busy) return;
  if (!chat.open) openChat();
  chat.busy = true;
  const mine = { role: 'student', content: code ? text + '\n\nMy code:\n```\n' + code + '\n```' : text, doubt: doubt ? 1 : 0 };
  chat.msgs.push(mine); drawChat(true);
  try {
    const r = await api('/chat', 'POST', { message: text, code, doubt, page: location.hash });
    mine.id = r.id; chat.msgs.push(r.reply); chat.last = Math.max(chat.last, r.reply.id); seenSet(chat.last);
    afterAction();
  } catch (e) { chat.msgs.push({ role: 'bot', source: 'system', content: e.message }); }
  chat.busy = false; drawChat();
}

Object.assign(actions, {
  togglechat() { chat.open ? closeChat() : openChat(); },
  openchat() { openChat(); },
  chip(el) { sendChat(el.dataset.t); },
  asktrainer() { openChat(); $('#nex-doubt').checked = true; $('#nex-in').placeholder = 'Type your question for the trainer...'; $('#nex-in').focus(); },
  async docdoubt(el) {
    try {
      const r = await api('/chat/doubt', 'POST', { message_id: Number(el.dataset.id) });
      const m = chat.msgs.find(x => x.id == el.dataset.id); if (m) m.doubt = 1;
      chat.msgs.push(r.reply); chat.last = Math.max(chat.last, r.reply.id); drawChat();
    } catch (e) { fail(e); }
  },
  asknex(el) {
    let text, code = '';
    if (el.dataset.id) { const c = dayState.data.challenges.find(x => x.id == el.dataset.id); text = `I'm stuck on the challenge "${c.title}". Can you give me a hint?`; code = $('#code' + c.id).value; }
    else text = `Can you explain "${el.dataset.topic}" in simple words?`;
    openChat(); sendChat(text, { code });
  },
  async pgrun(el) {
    const out = $('#pgout'), lang = $('#pglang').value; el.disabled = true; out.textContent = lang === 'python' ? 'Running... (the first Python run downloads the engine)' : 'Running...';
    const r = await runCode(lang, 'run', $('#pgcode').value);
    out.textContent = r.error ? (r.output ? r.output + '\n' : '') + 'Error: ' + r.error : r.output || '(no output. Use print() or console.log() to see values.)';
    el.disabled = false; afterAction();
  },
  pgask() { const code = $('#pgcode').value; openChat(); sendChat('Can you look at my code and tell me what it does or what could be wrong?', { code }); },
  pgreset() { const l = $('#pglang').value; $('#pgcode').value = SAMPLE[l]; try { localStorage.setItem('nx_pg_' + l, SAMPLE[l]); } catch {} },
  lbtab(el) { lb.type = el.dataset.k; renderLeaderboard(); },
});
Object.assign(forms, {
  async sendchat() {
    const ta = $('#nex-in'), doubt = $('#nex-doubt').checked, withCode = $('#nex-code') && $('#nex-code').checked && chat.codeEl && document.contains(chat.codeEl);
    const text = ta.value; if (!text.trim()) return;
    ta.value = ''; $('#nex-doubt').checked = false; ta.placeholder = 'Ask a question or paste an error...';
    await sendChat(text, { doubt, code: withCode ? chat.codeEl.value.slice(0, 4000) : '' });
  },
  async subassign(f) {
    try { const r = await api('/assignments/' + f.dataset.id, 'POST', Object.fromEntries(new FormData(f))); toast(r.late ? 'Submitted (after the deadline)' : 'Assignment submitted. Well done!'); if (!r.late) fx.confetti(); afterAction(); renderAssignments(); } catch (e) { fail(e); }
  },
});
