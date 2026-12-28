'use strict';
// Admin screens: overview, students, schedule, assignments, reviews, doubts.
const dayName = d => WDN[d];

// ------------------------------------------------------------------ overview
async function adminOverview() {
  const [o, news] = await Promise.all([api('/admin/overview'), api('/admin/announcements')]);
  settings.unlocked_day = o.unlocked;
  const max = Math.max(1, ...o.last7.map(x => x.n));
  view().innerHTML = `<h1>Admin overview <span class="muted" style="font-size:16px">${esc(o.batch_name)}</span></h1>
  ${batchBoard()}
  ${o.pendingApprovals ? `<div class="card"><b>${o.pendingApprovals} student${o.pendingApprovals > 1 ? 's are' : ' is'} waiting for approval.</b> <a href="#/admin/students">Review now</a></div>` : ''}
  <div class="grid g3"><div class="kpi"><b data-count="${o.students}">0</b><span>Students enrolled (${o.signed} signed the undertaking)</span></div>
  <div class="kpi"><b data-count="${o.activeToday}">0</b><span>Learning today</span></div>
  <div class="kpi"><b data-count="${o.atRisk}">0</b><span>Not active for 2+ days</span></div>
  <div class="kpi"><b>${o.avgPct}%</b><span>Average score so far</span></div>
  <div class="kpi"><b>${o.avgStreak}</b><span>Average streak (days)</span></div>
  <div class="kpi"><b data-count="${o.pendingProjects + o.pendingAssignments + o.openDoubts}">0</b><span>Waiting for you: ${o.pendingProjects} projects, ${o.pendingAssignments} assignments, ${o.openDoubts} doubts</span></div></div>
  <div class="grid g2" style="margin-top:18px"><div class="card"><h3>Students active, last 7 days</h3><div class="bars7">${o.last7.map(x => `<div><i style="height:${Math.round((x.n / max) * 70) + 3}px"></i>${x.n}<br>${dayName(new Date(x.date + 'T00:00:00Z').getUTCDay())}</div>`).join('')}</div>
  <p class="small muted">A student counts as active when they solve a challenge, take a quiz, submit an assignment or ask Nex.</p>
  ${o.atRisk ? '<a href="#/admin/students">See who needs a nudge</a>' : ''}</div>
  <div class="card"><h3>Release days to students</h3><p class="muted small">Students can open Day 1 up to the day you release. Turn on automatic release to open each day on its class date.</p>
  <div class="row"><label style="margin:0">Open up to day</label><select id="ud" style="width:90px">${Array.from({ length: courseLength() }, (_, i) => `<option ${i + 1 === o.manual_day ? 'selected' : ''}>${i + 1}</option>`).join('')}</select>
  <button data-act="setday">Save</button><button class="ghost" data-act="nextday">Release next day</button></div>
  <label class="opt" style="margin-top:10px"><input type="checkbox" id="ar" ${o.auto_release ? 'checked' : ''}> Open each day automatically on its class date (see Schedule)</label>
  <p class="small">Right now students can open up to <b>Day ${o.unlocked}</b>.</p></div></div>
  <div class="card"><h3>Announcement</h3><p class="muted small">Shown on the home page of students in ${esc(o.batch_name)}.</p>
  <form data-act="postnews" class="row"><div class="grow"><input name="text" maxlength="400" placeholder="For example: Tomorrow's class starts at 9:30. Bring your laptop charger." required></div><label class="opt" style="margin:0"><input type="checkbox" name="all"> All batches</label><button>Post</button></form>
  ${news.slice(0, 5).map(a => `<div class="row" style="justify-content:space-between;margin-top:8px"><span>${esc(a.text)} <span class="small muted">&middot; ${esc(fmtDate(a.created_at))}</span></span><button class="sm danger" data-act="delnews" data-id="${a.id}">Remove</button></div>`).join('')}</div>
  <p class="small muted">Workshop details, batches and courses are under <a href="#/admin/settings">Settings</a>. Study assistant: ${o.ai ? 'Claude AI is switched on.' : 'running in built-in mode (set ANTHROPIC_API_KEY on the server to switch on the AI).'}</p>
  <div class="card flat tableWrap"><table><tr><th colspan="3">Top 5 right now</th></tr>${o.top.map(r => `<tr><td>${r.rank}</td><td>${esc(r.name)}</td><td class="n">${r.total} marks</td></tr>`).join('') || '<tr><td class="muted">No scores yet.</td></tr>'}</table></div>`;
}

// ------------------------------------------------------------------ students
let lastCreds = [];
const stu = { q: '', risk: false, rows: [] };
const lastSeen = r => (r.lastActive ? `<span class="${r.daysAway >= 2 ? 'stale' : ''}">${esc(ago(r.lastActive))}</span>` : '<span class="stale">never</span>');
function studentRows() {
  const q = stu.q.toLowerCase();
  const rows = stu.rows.filter(r => (!q || (r.name + ' ' + (r.usn || '') + ' ' + r.email + ' ' + (r.branch || '')).toLowerCase().includes(q)) && (!stu.risk || (r.active && (r.daysAway === null || r.daysAway >= 2))));
  return rows.map(r => `<tr><td><a href="#/admin/student/${r.id}">${esc(r.name)}</a>${r.active ? '' : ' <span class="chip bad">Off</span>'}<div class="small muted">${esc(r.branch)}</div></td><td>${esc(r.usn)}</td>
  <td>${r.undertaking_at ? '<span class="chip ok">Signed</span>' : '<span class="chip warn">Pending</span>'}</td><td class="n">${r.total}</td>
  <td class="n"><span class="flameN">${flameSvg(r.streak ? '' : 'off')}${r.streak}</span></td><td>${esc(r.level)}</td><td>${lastSeen(r)}</td>
  <td class="nowrap">${r.paste_blocks ? `<span class="chip warn" title="Blocked paste attempts">${r.paste_blocks} paste tries</span> ` : ''}<button class="sm ghost" data-act="restorestreak" data-id="${r.id}" data-name="${esc(r.name)}" ${r.canRestore ? '' : 'disabled'} title="Give back the missed days">Restore streak (${r.restoresLeft} of 5 left)</button> <button class="sm ghost" data-act="resetpw" data-id="${r.id}" data-name="${esc(r.name)}">Reset password</button> <button class="sm ghost" data-act="toggle" data-id="${r.id}" data-on="${r.active ? 1 : 0}">${r.active ? 'Turn off' : 'Turn on'}</button></td></tr>`).join('')
    || '<tr><td colspan="8" class="muted">No students match.</td></tr>';
}
async function adminStudents() {
  const [rows, pending, loose] = await Promise.all([api('/admin/students'), api('/admin/pending'), api('/admin/unassigned')]);
  stu.rows = rows;
  const cur = currentBatch().id;
  view().innerHTML = `<h1>Students <span class="muted" style="font-size:16px">(${stu.rows.length})</span></h1>
  ${pending.length ? `<div class="card"><h3>Waiting for approval (${pending.length})</h3><div class="tableWrap"><table><tr><th>Name</th><th>USN</th><th>Email</th><th>Branch</th><th>Mobile</th><th>Registered</th><th></th></tr>${pending.map(p => `<tr><td>${esc(p.name)}</td><td>${esc(p.usn)}</td><td>${esc(p.email)}</td><td>${esc(p.branch)}</td><td>${esc(p.mobile)}</td><td>${esc(fmtDate(p.created_at))}</td>
  <td class="nowrap"><select id="ap${p.id}" aria-label="Batch" style="width:auto;margin:0">${batchOpts(cur)}</select> <button class="sm" data-act="approve" data-id="${p.id}">Approve</button> <button class="sm danger" data-act="reject" data-id="${p.id}" data-name="${esc(p.name)}">Reject</button></td></tr>`).join('')}</table></div></div>` : ''}
  ${loose.length ? `<div class="card"><h3>Not in any batch (${loose.length})</h3>${loose.map(p => `<div class="row" style="margin-top:8px"><span class="grow">${esc(p.name)} <span class="small muted">${esc(p.email)}</span></span><select id="mv${p.id}" aria-label="Batch" style="width:auto;margin:0">${batchOpts(cur)}</select><button class="sm" data-act="movebatch" data-id="${p.id}">Add to batch</button></div>`).join('')}</div>` : ''}
  <p class="muted">New logins go into <b>${esc(currentBatch().name)}</b>. Change the batch at the top of the page.</p>
  <div class="grid g2"><div class="card"><h3>Add one student</h3><form data-act="addstudent"><div class="grid g2"><div><label>Full name</label><input name="name" required></div><div><label>USN</label><input name="usn"></div>
  <div><label>Email (used to log in)</label><input name="email" type="email" required></div><div><label>Branch</label><input name="branch"></div></div><label>Mobile</label><input name="mobile"><button style="margin-top:12px">Create login</button></form></div>
  <div class="card"><h3>Add many students</h3><p class="muted small">One student per line: Name, USN, Email, Branch, Mobile. You can paste straight from Excel.</p><form data-act="bulk"><textarea name="text" rows="6" placeholder="Asha Patil, 2SB23CS001, asha@example.com, CSE, 9876543210"></textarea><button style="margin-top:12px">Create logins</button></form></div></div>
  ${lastCreds.length ? `<div class="card"><h3>New logins (shown only now, please save them)</h3><div class="row noprint"><button class="sm" data-act="printack">Print acknowledgment</button><button class="sm ghost" data-act="credcsv">Download CSV</button><button class="sm ghost" data-act="credcopy">Copy all</button></div>
  <div class="tableWrap"><table><tr><th>Name</th><th>USN</th><th>Email</th><th>Password</th></tr>${lastCreds.map(c => `<tr><td>${esc(c.name)}</td><td>${esc(c.usn)}</td><td>${esc(c.email)}</td><td class="mono"><b>${esc(c.password)}</b></td></tr>`).join('')}</table></div></div>` : ''}
  <div class="row" style="margin-bottom:12px"><input id="stq" class="search" placeholder="Search name, USN, email..." value="${esc(stu.q)}" aria-label="Search students"><label class="opt" style="margin:0"><input type="checkbox" id="strisk" ${stu.risk ? 'checked' : ''}> Only students inactive for 2+ days</label>
  <a class="btn ghost" href="/api/admin/report.csv?batch=${cur}">Download CSV</a></div>
  <div class="card flat tableWrap"><table><tr><th>Name</th><th>USN</th><th>Undertaking</th><th class="n">Marks</th><th class="n">Streak</th><th>Level</th><th>Last active</th><th></th></tr><tbody id="strows">${studentRows()}</tbody></table></div>`;
  $('#stq').oninput = e => { stu.q = e.target.value; $('#strows').innerHTML = studentRows(); };
  $('#strisk').onchange = e => { stu.risk = e.target.checked; $('#strows').innerHTML = studentRows(); };
}
async function adminStudent(id) {
  const d = await api('/admin/students/' + id), u = d.user, s = d.streak;
  view().innerHTML = `<p><a href="#/admin/students">&larr; All students</a></p><h1>${esc(u.name)}</h1>
  <div class="card"><div class="grid g3"><div><b>USN</b><br>${esc(u.usn) || '-'}</div><div><b>Email</b><br>${esc(u.email)}</div><div><b>Branch</b><br>${esc(u.branch) || '-'}</div>
  <div><b>Mobile</b><br>${esc(u.mobile) || '-'}</div><div><b>Undertaking</b><br>${u.undertaking_at ? `Signed ${esc(fmtDate(u.undertaking_at))}<br><span class="small muted">as "${esc(u.undertaking_name)}" from ${esc(u.undertaking_ip)}</span>` : '<span class="chip warn">Not signed yet</span>'}</div>
  <div><b>Account</b><br>${u.active ? 'Active' : 'Turned off'}</div><div><b>Blocked paste tries</b><br>${u.paste_blocks}</div></div>
  <div class="row" style="margin-top:14px"><b>Batch</b><select id="mv${u.id}" style="width:auto;margin:0">${batchOpts(u.batch_id)}</select><button class="sm" data-act="movebatch" data-id="${u.id}">Change batch</button></div>
  <div class="row" style="margin-top:14px"><button class="sm ghost" data-act="restorestreak" data-id="${u.id}" data-name="${esc(u.name)}" ${d.canRestore ? '' : 'disabled'} title="Give back the missed days">Restore streak (${d.restoresLeft} of 5 left)</button><button class="sm ghost" data-act="resetpw" data-id="${u.id}" data-name="${esc(u.name)}">Reset password</button><button class="sm danger" data-act="delstudent" data-id="${u.id}" data-name="${esc(u.name)}">Delete student</button></div></div>
  <div class="card"><h3 style="margin-top:0">Signed undertaking (acknowledgment letter)</h3>${u.undertaking_at ? `<p class="small muted">Signed by ${esc(u.undertaking_name)} on ${esc(fmtDate(u.undertaking_at))}. Choose "Save as PDF" in the print window.</p><button class="sm" data-act="dlundertaking" data-id="${u.id}">Download PDF</button>` : '<p class="muted" style="margin:0">Available once the student signs the undertaking.</p>'}</div>
  <div class="grid g4"><div class="kpi"><b>#${d.rank || '-'}</b><span>Rank &middot; ${d.total || 0} marks</span></div><div class="kpi"><b>${s.current}</b><span>Day streak (best ${s.longest})</span></div>
  <div class="kpi"><b>${esc(d.level || '-')}</b><span>${d.xp || 0} XP</span></div><div class="kpi"><b>${d.chats}</b><span>Questions asked to Nex &middot; last active ${esc(ago(s.last))}</span></div></div>
  <h3 style="margin-top:18px">Day by day</h3><div class="card flat tableWrap"><table><tr><th>Day</th><th>Topic</th><th class="n">Coding</th><th class="n">Quiz</th><th></th></tr>
  ${d.days.map(x => `<tr><td>${x.day}</td><td>${esc(x.title)}</td><td class="n">${x.coding_max ? `${x.coding}/${x.coding_max}` : '-'}</td><td class="n">${x.quiz_max ? (x.quiz === null ? 'Not taken' : `${x.quiz}/${x.quiz_max}`) : '-'}</td>
  <td>${x.quiz !== null && x.quiz_max ? `<button class="sm ghost" data-act="resetquiz" data-id="${u.id}" data-day="${x.day}">Allow retake</button>` : ''}</td></tr>`).join('')}</table></div>
  <p><b>Final test:</b> ${d.final ? `${d.final.score}/${d.final.max}` : '<span class="muted">Not taken</span>'}</p>
  <h3>Assignments</h3><div class="card flat tableWrap"><table><tr><th>Assignment</th><th>Submitted</th><th class="n">Marks</th></tr>${d.assignments.map(a => `<tr><td>Day ${a.day}: ${esc(a.title)}</td><td>${a.submitted_at ? `${esc(fmtDate(a.submitted_at))}${a.late ? ' <span class="chip warn">late</span>' : ''}` : '<span class="muted">Not submitted</span>'}</td><td class="n">${a.marks === null || a.marks === undefined ? '-' : `${a.marks}/${a.max}`}</td></tr>`).join('')}</table></div>
  <h3>Projects</h3><div class="card flat tableWrap"><table><tr><th>Project</th><th>Links</th><th class="n">Marks</th></tr>${d.projects.map(p => `<tr><td>${esc(p.title)}<div class="small muted">Milestone Day ${p.milestone}</div></td><td><a href="${esc(p.link)}" target="_blank" rel="noopener noreferrer">Code</a>${p.link2 ? ` &middot; <a href="${esc(p.link2)}" target="_blank" rel="noopener noreferrer">Live</a>` : ''}</td><td class="n">${p.marks === null ? 'Waiting' : p.marks}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">Nothing submitted yet.</td></tr>'}</table></div>
  <div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">Chat with Nex</h3><button class="sm ghost" data-act="showchat" data-id="${u.id}">Show conversation</button></div><div id="chatlog"></div></div>`;
}

// ------------------------------------------------------------------ final test
const fin = { data: null, editing: null };
async function adminFinal() { fin.data = await api('/admin/final'); fin.editing = null; drawFinal(); }
function finalForm() {
  const x = fin.editing, o = x.options || ['', '', '', ''];
  return `<div class="card"><h3>${x.id ? 'Edit' : 'New'} question</h3><form data-act="savefq"><div class="grid g3"><div><label>Marks</label><input name="marks" type="number" min="1" value="${x.marks || 2}"></div>
  <div><label>Correct option</label><select name="answer">${[0, 1, 2, 3].map(i => `<option value="${i}" ${x.answer === i ? 'selected' : ''}>Option ${'ABCD'[i]}</option>`).join('')}</select></div></div>
  <label>Question</label><input name="text" value="${esc(x.text)}" required>${[0, 1, 2, 3].map(i => `<label>Option ${'ABCD'[i]}</label><input name="o${i}" value="${esc(o[i])}" ${i < 2 ? 'required' : ''}>`).join('')}
  <div class="row" style="margin-top:12px"><button>Save question</button><button type="button" class="ghost" data-act="fqcancel">Cancel</button></div></form></div>`;
}
function drawFinal() {
  const f = fin.data;
  const done = f.students.filter(s => s.submitted_at), scored = done.map(s => s.score);
  const avg = scored.length && f.max ? Math.round((scored.reduce((a, b) => a + b, 0) / scored.length / f.max) * 1000) / 10 : 0;
  const sched = f.start && !f.manualOpen && !f.open;
  view().innerHTML = `<h1>${esc(f.title)}</h1><p class="muted">One test for the last day, based on everything students learned. Students take it once, against a countdown. Set the countdown and edit the questions below.</p>
  <div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">Status: ${f.open ? '<span class="chip ok">Open to students</span>' : sched ? '<span class="chip warn">Scheduled</span>' : '<span class="chip warn">Closed</span>'}</h3>
  <button data-act="finalopen" data-open="${f.open ? 0 : 1}" class="${f.open ? 'danger' : ''}">${f.open ? 'Close the test' : 'Open the test now'}</button></div>
  <h3 style="margin-top:18px">Countdown settings</h3>
  <div class="grid g3"><div><label>Test name</label><input id="ftitle" value="${esc(f.title)}" maxlength="80"></div>
  <div><label>Time limit (minutes)</label><input id="fmin" type="number" min="5" max="240" value="${f.minutes}"></div>
  <div><label>Warn when this many minutes are left</label><input id="fwarn" type="number" min="0" max="60" value="${f.warn}"></div></div>
  <label>Start automatically at (India time, optional). Students see a countdown to this moment and the test opens by itself.</label>
  <div class="row"><input id="fstart" type="datetime-local" value="${esc(f.start)}" style="max-width:240px"><button class="sm ghost" data-act="fclearstart">Clear</button></div>
  <div class="row" style="margin-top:12px"><button data-act="finsave">Save settings</button></div></div>
  <div class="grid g3"><div class="kpi"><b>${done.length}/${f.students.length}</b><span>Students submitted</span></div><div class="kpi"><b>${f.students.filter(s => s.started && !s.submitted_at).length}</b><span>Taking it right now</span></div><div class="kpi"><b>${avg}%</b><span>Average score</span></div></div>
  <div class="row" style="justify-content:space-between;margin:22px 0 10px"><h3 style="margin:0">Questions (${f.count}, ${f.max} marks)</h3><button data-act="fqnew">Add question</button></div>
  <div id="editor">${fin.editing ? finalForm() : ''}</div>
  <div class="card flat tableWrap"><table><tr><th>#</th><th>Question</th><th class="n">Marks</th><th></th></tr>
  ${f.questions.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.text)}<div class="small muted">${x.options.map((o, j) => (j === x.answer ? '<b>' + esc(o) + '</b>' : esc(o))).join(' · ')}</div></td><td class="n">${x.marks}</td>
  <td class="nowrap"><button class="sm ghost" data-act="fqedit" data-id="${x.id}">Edit</button> <button class="sm danger" data-act="fqdel" data-id="${x.id}">Delete</button></td></tr>`).join('') || '<tr><td colspan="4" class="muted">No questions yet. Click "Add question".</td></tr>'}</table></div>
  <div class="row" style="margin:14px 0"><a class="btn ghost" href="/api/admin/final/results.csv?batch=${batchId()}">Download results (CSV)</a></div>
  <div class="card flat tableWrap"><table><tr><th>Name</th><th>USN</th><th class="n">Score</th><th>Status</th><th></th></tr>
  ${f.students.map(s => `<tr><td><a href="#/admin/student/${s.id}">${esc(s.name)}</a></td><td>${esc(s.usn)}</td><td class="n">${s.submitted_at ? `${s.score}/${f.max}` : '-'}</td>
  <td>${s.submitted_at ? `<span class="chip ok">Submitted</span> <span class="small muted">${esc(fmtDate(s.submitted_at))}</span>` : s.started ? '<span class="chip warn">In progress</span>' : '<span class="muted">Not started</span>'}</td>
  <td>${s.started || s.submitted_at ? `<button class="sm ghost" data-act="resetquiz" data-id="${s.id}" data-day="${FINAL}">Allow retake</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No students yet.</td></tr>'}</table></div>`;
}

// ------------------------------------------------------------------ schedule
const sch ={ data: null, editing: null };
async function adminSchedule() { sch.data = await api('/admin/schedule'); drawSchedule(); }
function drawSchedule() {
  const d = sch.data, e = sch.editing && d.classes.find(c => c.day === sch.editing);
  view().innerHTML = `<h1>Schedule and trainer availability</h1><p class="muted">Everything here is shown to students on the Classes page and on their home page. Times are in IST (24-hour).</p>
  <div class="card"><h3>Start date</h3><form data-act="gendates" class="row"><div><label style="margin-top:0">First class date</label><input type="date" name="start_date" value="${esc(d.start_date)}" required></div>
  <label class="opt" style="margin:18px 0 0"><input type="checkbox" name="skip" checked> Skip Sundays</label><div><label style="margin-top:0">&nbsp;</label><button>Fill all ${courseLength()} class dates</button></div></form>
  <p class="small muted" style="margin-bottom:0">This replaces the date of every day. You can still change single days below. Automatic release of days is ${d.auto_release ? '<b>on</b>' : 'off'} (change it on the Overview page).</p></div>
  <div class="card"><h3>Holidays</h3><p class="muted small">Pick a class date. That class and all later ones move forward, with their assignment deadlines and the batch end date. Students get a coding challenge on the holiday to keep their streak.</p>
  <form data-act="addholiday" class="row" style="align-items:flex-end"><div><label style="margin-top:0">Holiday date</label><input type="date" name="date" required></div><button>Mark holiday</button></form>
  ${d.holidays.map(h => `<div class="row" style="margin-top:8px"><div class="grow">${esc(shortDate(h))}</div><button class="sm danger" data-act="delholiday" data-date="${h}">Remove</button></div>`).join('')}</div>
  ${e ? `<div class="card"><h3>Day ${e.day}: ${esc(e.title)}</h3><form data-act="saveclass" data-day="${e.day}"><div class="grid g3"><div><label>Date</label><input type="date" name="class_date" value="${esc(e.class_date)}"></div>
  <div><label>Start</label><input type="time" name="start_time" value="${esc(e.start_time)}" required></div><div><label>End</label><input type="time" name="end_time" value="${esc(e.end_time)}" required></div>
  <div><label>Mode</label><select name="mode"><option ${e.mode === 'Offline' ? 'selected' : ''}>Offline</option><option ${e.mode === 'Online' ? 'selected' : ''}>Online</option></select></div>
  <div><label>Venue or meeting link</label><input name="venue" value="${esc(e.venue)}" placeholder="Room / hall / link"></div><div><label>Trainer</label><input name="trainer" value="${esc(e.trainer)}"></div></div>
  <label>Note for students (optional)</label><input name="notes" value="${esc(e.notes)}" placeholder="Bring your laptop and charger"><label>Materials (link or text, optional)</label><input name="materials" value="${esc(e.materials)}" placeholder="https://drive.google.com/...">
  <div class="row" style="margin-top:12px"><button>Save</button><button type="button" class="ghost" data-act="canceledit">Cancel</button></div></form></div>` : ''}
  <div class="card flat tableWrap"><table><tr><th>Day</th><th>Topic</th><th>Date</th><th>Time</th><th>Mode and venue</th><th>Trainer</th><th></th></tr>
  ${d.classes.map(c => `<tr><td>${c.day}</td><td>${esc(c.title)}</td><td class="nowrap">${c.class_date ? esc(shortDate(c.class_date)) : '<span class="stale">not set</span>'}</td><td class="nowrap">${esc(c.start_time)} to ${esc(c.end_time)}</td><td>${esc(c.mode)}${c.venue ? ' &middot; ' + esc(c.venue) : ' <span class="small muted">(venue not set)</span>'}</td><td>${esc(c.trainer)}</td><td><button class="sm ghost" data-act="edclass" data-day="${c.day}">Edit</button></td></tr>`).join('')}</table></div>
  <div class="card"><h3>Trainer availability (office hours)</h3><p class="muted small">Students see "Available now" during these slots and during a live class, and the next slot otherwise.</p>
  <div class="tableWrap"><table><tr><th>Day</th><th>Time</th><th>Topic</th><th>Trainer</th><th></th></tr>${d.officeHours.map(o => `<tr><td>${WDN[o.weekday]}</td><td>${esc(o.start_time)} to ${esc(o.end_time)}</td><td>${esc(o.topic)}</td><td>${esc(o.trainer)}</td><td><button class="sm danger" data-act="deloh" data-id="${o.id}">Remove</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">No slots yet.</td></tr>'}</table></div>
  <form data-act="addoh" class="row" style="margin-top:12px;align-items:flex-end"><div><label style="margin-top:0">Day</label><select name="weekday">${[1, 2, 3, 4, 5, 6, 0].map(i => `<option value="${i}">${WDN[i]}</option>`).join('')}</select></div>
  <div><label style="margin-top:0">From</label><input type="time" name="start_time" value="16:00" required></div><div><label style="margin-top:0">To</label><input type="time" name="end_time" value="17:00" required></div>
  <div class="grow"><label style="margin-top:0">Topic</label><input name="topic" value="Doubt clearing"></div><div><label style="margin-top:0">Trainer</label><input name="trainer" value="Neuronix trainer"></div><button>Add slot</button></form></div>`;
}

// ------------------------------------------------------------------ assignments (manage)
const asg = { rows: [], editing: null };
async function adminAssignments() { asg.rows = await api('/admin/assignments'); drawAssignments(); }
function drawAssignments() {
  const x = asg.editing;
  view().innerHTML = `<h1>Assignments</h1><div class="row" style="margin-bottom:14px"><button data-act="asgnew">Add assignment</button><span class="muted small">Students see an assignment once its day is released. Marks are given on the Reviews page.</span></div>
  ${x ? `<div class="card"><h3>${x.id ? 'Edit' : 'New'} assignment</h3><form data-act="saveasg"><div class="grid g3"><div><label>Day</label><select name="day">${dayOpts(x.day || 1, false)}</select></div>
  <div><label>Marks</label><input name="marks" type="number" min="1" max="200" value="${x.marks || 20}"></div><div><label>Deadline</label><input name="due_date" type="date" value="${esc(x.due_date)}"></div></div>
  <div class="grid g2"><div><label>Title</label><input name="title" value="${esc(x.title)}" required></div><div><label>What students submit</label><select name="kind"><option value="link" ${x.kind !== 'text' ? 'selected' : ''}>A link (GitHub, notebook, live page)</option><option value="text" ${x.kind === 'text' ? 'selected' : ''}>A written answer</option></select></div></div>
  <label>Instructions</label><textarea name="description" rows="4">${esc(x.description)}</textarea><div class="row" style="margin-top:12px"><button>Save</button><button type="button" class="ghost" data-act="canceledit">Cancel</button></div></form></div>` : ''}
  <div class="card flat tableWrap"><table><tr><th>Day</th><th>Assignment</th><th>Deadline</th><th class="n">Marks</th><th class="n">Submitted</th><th></th></tr>
  ${asg.rows.map(a => `<tr><td>${a.day}</td><td>${esc(a.title)}<div class="small muted">${a.kind === 'text' ? 'Written answer' : 'Link'}</div></td><td>${a.due_date ? esc(shortDate(a.due_date)) : '-'}</td><td class="n">${a.marks}</td><td class="n">${a.submitted}${a.pending ? ` <span class="chip warn">${a.pending} to mark</span>` : ''}</td>
  <td class="nowrap"><button class="sm ghost" data-act="asgedit" data-id="${a.id}">Edit</button> <button class="sm danger" data-act="asgdel" data-id="${a.id}">Delete</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">No assignments yet.</td></tr>'}</table></div>`;
}

// ------------------------------------------------------------------ reviews: assignments and projects
const rv = { tab: 'a', pending: true };
async function adminReviews() {
  const [subs, projects] = await Promise.all([api('/admin/assignment-subs'), api('/admin/projects')]);
  const pa = subs.filter(s => s.marks === null).length, pp = projects.filter(p => p.marks === null).length;
  const list = rv.tab === 'a' ? subs : projects;
  const shown = list.filter(x => !rv.pending || x.marks === null);
  const gradeForm = (kind, x, max, extra) => `<form data-act="${kind === 'a' ? 'gradeasg' : 'grade'}" data-uid="${x.user_id}" data-m="${kind === 'a' ? x.assignment_id : x.milestone}" class="row"><div><label style="margin-top:0">Marks (max ${max})</label><input name="marks" type="number" min="0" max="${max}" value="${x.marks ?? ''}" style="width:110px" required></div>
    <div class="grow"><label style="margin-top:0">Feedback</label><input name="feedback" value="${esc(x.feedback)}" maxlength="1000"></div><div><label style="margin-top:0">&nbsp;</label><button>Save marks</button></div>${x.marks !== null ? `<div><label style="margin-top:0">&nbsp;</label><button type="button" class="ghost" data-act="reopen" data-kind="${kind}" data-uid="${x.user_id}" data-id="${kind === 'a' ? x.assignment_id : x.milestone}">Reopen</button></div>` : ''}</form>`;
  view().innerHTML = `<h1>Reviews</h1><div class="tabs"><button data-act="rvtab" data-k="a" class="${rv.tab === 'a' ? 'on' : ''}">Assignments${pa ? ` (${pa} to mark)` : ''}</button><button data-act="rvtab" data-k="p" class="${rv.tab === 'p' ? 'on' : ''}">Projects${pp ? ` (${pp} to mark)` : ''}</button></div>
  <label class="opt" style="max-width:280px"><input type="checkbox" id="rvp" ${rv.pending ? 'checked' : ''}> Only show waiting for marks</label>
  ${shown.map(x => rv.tab === 'a' ? `<div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">${esc(x.title)}</h3><span class="chip ${x.marks === null ? 'warn' : 'ok'}">${x.marks === null ? 'Waiting for marks' : `Graded ${x.marks}/${x.max}`}</span></div>
    <p class="small muted">${esc(x.name)} &middot; ${esc(x.usn)} &middot; Day ${x.day} &middot; Submitted ${esc(fmtDate(x.submitted_at))}${x.late ? ' <span class="chip warn">late</span>' : ''}${x.due_date ? ' &middot; deadline ' + esc(shortDate(x.due_date)) : ''}</p>
    ${x.link ? `<p><a href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">Open submission</a></p>` : ''}${x.content ? `<p style="white-space:pre-wrap;background:#f6f8fc;border-radius:8px;padding:10px">${esc(x.content)}</p>` : ''}${gradeForm('a', x, x.max)}</div>`
    : `<div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">${esc(x.title)}</h3><span class="chip ${x.marks === null ? 'warn' : 'ok'}">${x.marks === null ? 'Waiting for marks' : `Graded ${x.marks}/${x.max}`}</span></div>
    <p class="small muted">${esc(x.name)} &middot; ${esc(x.usn)} &middot; Day ${x.milestone}: ${esc(x.milestone_title)} &middot; Submitted ${esc(fmtDate(x.submitted_at))}</p><p>${esc(x.description)}</p>
    <p><a href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">Open code</a>${x.link2 ? ` &middot; <a href="${esc(x.link2)}" target="_blank" rel="noopener noreferrer">Open live app</a>` : ''}</p>${gradeForm('p', x, x.max)}</div>`).join('') || '<div class="card muted">Nothing to review here.</div>'}`;
  $('#rvp').onchange = e => { rv.pending = e.target.checked; adminReviews(); };
}
function adminProjects() { rv.tab = 'p'; return adminReviews(); }

// ------------------------------------------------------------------ doubts
async function adminDoubts() {
  const d = await api('/admin/doubts');
  view().innerHTML = `<h1>Student doubts <span class="small muted">${esc((currentBatch() || {}).name || '')}</span></h1><p class="muted">Questions students sent with "Ask a trainer". Your answer appears in their Nex chat.</p>
  ${d.open.map(x => `<div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">${esc(x.name)}</h3><span class="small muted">${esc(x.usn)} &middot; ${esc(fmtDate(x.created_at))}</span></div>
  ${x.context.length ? `<details><summary class="small muted">Earlier messages</summary>${x.context.map(c => `<p class="small"><b>${c.role === 'student' ? 'Student' : 'Nex'}:</b> ${esc(c.content).slice(0, 400).replace(/\n/g, '<br>')}</p>`).join('')}</details>` : ''}
  <div class="box" style="white-space:pre-wrap">${esc(x.content)}</div>
  <form data-act="replydoubt" data-id="${x.id}"><textarea name="text" rows="3" placeholder="Write your answer..." required></textarea><button style="margin-top:10px">Send answer</button></form></div>`).join('') || '<div class="card"><b>No open doubts.</b><p class="muted">Everything has been answered.</p></div>'}
  ${d.answered.length ? `<h3 style="margin-top:22px">Recently answered</h3><div class="card flat tableWrap"><table><tr><th>Student</th><th>Question</th><th>Your answer</th></tr>${d.answered.map(a => `<tr><td>${esc(a.name)}<div class="small muted">${esc(fmtDate(a.created_at))}</div></td><td>${esc((a.question || '').slice(0, 160))}</td><td>${esc(a.reply.slice(0, 200))}</td></tr>`).join('')}</table></div>` : ''}`;
}

// ------------------------------------------------------------------ actions and forms
Object.assign(actions, {
  async setday() { try { await api('/admin/settings', 'POST', { unlocked_day: Number($('#ud').value), auto_release: $('#ar').checked }); toast('Saved'); adminOverview(); } catch (e) { fail(e); } },
  async nextday() { try { await api('/admin/settings', 'POST', { unlocked_day: Number($('#ud').value) + 1, auto_release: $('#ar').checked }); toast('Next day released'); adminOverview(); } catch (e) { fail(e); } },
  async delnews(el) { try { await api('/admin/announcements/' + el.dataset.id, 'DELETE'); adminOverview(); } catch (e) { fail(e); } },
  async showchat(el) {
    try {
      const m = await api('/admin/chats/' + el.dataset.id);
      $('#chatlog').innerHTML = m.length ? m.map(x => `<p class="small"><b>${x.role === 'student' ? 'Student' : x.role === 'trainer' ? 'Trainer' : 'Nex'}${x.doubt ? ' (doubt)' : ''}:</b> ${esc(x.content).slice(0, 600).replace(/\n/g, '<br>')}</p>`).join('') : '<p class="muted">No messages yet.</p>';
    } catch (e) { fail(e); }
  },
  edclass(el) { sch.editing = Number(el.dataset.day); drawSchedule(); window.scrollTo(0, 0); },
  canceledit() { sch.editing = null; asg.editing = null; if (location.hash === '#/admin/schedule') drawSchedule(); else drawAssignments(); },
  async delholiday(el) {
    if (!confirm('Remove this holiday? The later classes move back.')) return;
    try { await api('/admin/holidays/' + el.dataset.date, 'DELETE'); toast('Holiday removed'); adminSchedule(); } catch (e) { fail(e); }
  },
  async deloh(el) { try { await api('/admin/office-hours/' + el.dataset.id, 'DELETE'); adminSchedule(); } catch (e) { fail(e); } },
  asgnew() { asg.editing = { kind: 'link', marks: 20 }; drawAssignments(); window.scrollTo(0, 0); },
  asgedit(el) { asg.editing = { ...asg.rows.find(a => a.id == el.dataset.id) }; drawAssignments(); window.scrollTo(0, 0); },
  async asgdel(el) { if (!confirm('Delete this assignment and all submissions for it?')) return; try { await api('/admin/assignments/' + el.dataset.id, 'DELETE'); adminAssignments(); } catch (e) { fail(e); } },
  rvtab(el) { rv.tab = el.dataset.k; adminReviews(); },
  async reopen(el) {
    try { await api(el.dataset.kind === 'a' ? `/admin/assignment-subs/${el.dataset.uid}/${el.dataset.id}/reopen` : `/admin/projects/${el.dataset.uid}/${el.dataset.id}/reopen`, 'POST'); adminReviews(); } catch (e) { fail(e); }
  },
});
Object.assign(forms, {
  async postnews(f) { try { const v = Object.fromEntries(new FormData(f)); await api('/admin/announcements', 'POST', { text: v.text, all: !!v.all }); toast('Announcement posted'); adminOverview(); } catch (e) { fail(e); } },
  async gendates(f) {
    if (!confirm('Replace all class dates?')) return;
    const v = Object.fromEntries(new FormData(f));
    try { await api('/admin/classes/generate', 'POST', { start_date: v.start_date, skip_sundays: !!v.skip }); toast('Dates updated'); adminSchedule(); } catch (e) { fail(e); }
  },
  async addholiday(f) {
    const { date } = Object.fromEntries(new FormData(f));
    if (!confirm(`Mark ${shortDate(date)} as a holiday? That class and all later ones move forward.`)) return;
    try { const r = await api('/admin/holidays', 'POST', { date }); toast(`Holiday saved. Last class is now ${shortDate(r.last)}.`); adminSchedule(); } catch (e) { fail(e); }
  },
  async saveclass(f) { try { await api('/admin/classes/' + f.dataset.day, 'PUT', Object.fromEntries(new FormData(f))); sch.editing = null; toast('Class saved'); adminSchedule(); } catch (e) { fail(e); } },
  async addoh(f) { try { await api('/admin/office-hours', 'POST', Object.fromEntries(new FormData(f))); toast('Slot added'); adminSchedule(); } catch (e) { fail(e); } },
  async saveasg(f) {
    const id = asg.editing.id;
    try { await api(id ? '/admin/assignments/' + id : '/admin/assignments', id ? 'PUT' : 'POST', Object.fromEntries(new FormData(f))); asg.editing = null; toast('Saved'); adminAssignments(); } catch (e) { fail(e); }
  },
  async gradeasg(f) { try { await api(`/admin/assignment-subs/${f.dataset.uid}/${f.dataset.m}/grade`, 'POST', Object.fromEntries(new FormData(f))); toast('Marks saved'); adminReviews(); } catch (e) { fail(e); } },
  async replydoubt(f) { try { await api(`/admin/doubts/${f.dataset.id}/reply`, 'POST', Object.fromEntries(new FormData(f))); toast('Answer sent'); adminDoubts(); checkDoubts(); } catch (e) { fail(e); } },
});

// ------------------------------------------------------------------ doubt notifications
const bell = { count: 0, items: [], seen: {}, open: false }; // seen: newest doubt per batch
const bellHtml = () => '<div class="bellbox"><button type="button" class="ghost sm" id="bell" data-act="bell" aria-expanded="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg><span id="bellcount"></span></button><div id="bellpanel" hidden></div></div>';
function drawBell() {
  const btn = $('#bell'); if (!btn) return;
  const label = bell.count ? `${bell.count} unanswered doubt${bell.count > 1 ? 's' : ''}` : 'No new doubts';
  btn.title = label; btn.setAttribute('aria-label', label); btn.setAttribute('aria-expanded', String(bell.open));
  $('#bellcount').textContent = bell.count || '';
  const p = $('#bellpanel'); p.hidden = !bell.open;
  p.innerHTML = `<b>${label}</b>${bell.items.map(x => `<a href="#/admin/doubts" data-act="belldoubt"><strong>${esc(x.name)}</strong><span>${esc(x.text)}</span><small>${esc(fmtDate(x.created_at))}</small></a>`).join('')}`;
}
async function checkDoubts() {
  if (!me || me.role !== 'admin' || me.must_change) { bell.seen = {}; bell.count = 0; bell.items = []; bell.open = false; document.title = document.title.replace(/^\(\d+\) /, ''); return; }
  let d;
  const batch = batchId();
  try { d = await api('/admin/doubts/notify'); } catch { return; }
  if (batch !== batchId()) return; // the admin switched batch while this was loading
  const newest = d.items.length ? d.items[0].id : 0;
  if (bell.seen[batch] !== undefined && newest > bell.seen[batch]) toast(`New doubt from ${d.items[0].name}`);
  bell.seen[batch] = Math.max(bell.seen[batch] || 0, newest);
  bell.count = d.count; bell.items = d.items;
  document.title = (d.count ? `(${d.count}) ` : '') + document.title.replace(/^\(\d+\) /, '');
  drawBell();
}
setInterval(checkDoubts, 15000);
window.addEventListener('hashchange', () => { bell.open = false; checkDoubts(); });
document.addEventListener('click', e => { if (bell.open && !e.target.closest('.bellbox')) { bell.open = false; drawBell(); } });
Object.assign(actions, {
  bell() { bell.open = !bell.open; drawBell(); if (bell.open) checkDoubts(); },
  belldoubt() { bell.open = false; drawBell(); if (location.hash === '#/admin/doubts') route(); },
});
