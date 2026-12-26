const fs = require('fs');
const path = require('path');
const { db, getSetting, studentScores, getBatch, firstBatch, getCourse, milestonesFor, courseTitle } = require('./db');

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let logoData = '';
try { logoData = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, 'public', 'logo.png')).toString('base64'); } catch {}

function renderReport({ shared, batchId }) {
  const batch = getBatch(batchId) || firstBatch(), bid = Number(batch.id);
  const sc = studentScores({ engagement: true, batchId: bid });
  const inBatch = `user_id IN (SELECT id FROM users WHERE batch_id = ${bid})`;
  const course = getCourse(batch.course_id), cid = Number(course.id);
  const students = sc.rows;
  const unlocked = sc.unlocked;
  const n = students.length;
  const signed = students.filter(s => s.undertaking_at).length;
  const active = students.filter(s => s.total > 0).length;
  const avg = n ? Math.round(students.reduce((a, s) => a + s.pct, 0) / n * 10) / 10 : 0;
  const best = students[0];
  const activeWeek = students.filter(s => s.daysAway !== null && s.daysAway <= 2).length;
  const avgStreak = n ? Math.round(students.reduce((a, s) => a + s.streak, 0) / n * 10) / 10 : 0;
  const when = new Date().toLocaleString('en-IN', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Kolkata' });

  const days = db.prepare('SELECT day, track, title FROM course_days WHERE course_id = ? ORDER BY day').all(cid).filter(d => d.day <= unlocked).map(d => {
    const qs = db.prepare('SELECT COALESCE(SUM(marks),0) s FROM questions WHERE course_id = ? AND day = ?').get(cid, d.day).s;
    const q = db.prepare(`SELECT COUNT(*) c, COALESCE(SUM(score),0) s FROM quiz_subs WHERE day = ? AND ${inBatch}`).get(d.day);
    const chTotal = db.prepare('SELECT COUNT(*) c, COALESCE(SUM(marks),0) m FROM challenges WHERE course_id = ? AND day = ?').get(cid, d.day);
    const solved = db.prepare(`SELECT COUNT(*) c FROM challenge_subs s JOIN challenges c ON c.id = s.challenge_id WHERE c.day = ? AND s.total > 0 AND s.passed = s.total AND s.${inBatch}`).get(d.day).c;
    return {
      ...d,
      quizDone: q.c,
      quizAvg: q.c && qs ? Math.round(q.s / q.c / qs * 100) : null,
      codingSolved: chTotal.c ? Math.round(solved / (chTotal.c * Math.max(1, n)) * 100) : null,
    };
  });

  const mile = milestonesFor(cid).filter(m => m.day <= unlocked).map(m => {
    const r = db.prepare(`SELECT COUNT(*) sub, COUNT(marks) gr, COALESCE(AVG(marks),0) av FROM projects WHERE milestone = ? AND ${inBatch}`).get(m.id);
    return { ...m, sub: r.sub, gr: r.gr, avg: Math.round(r.av) };
  });

  const bar = p => `<div class="bar"><i style="width:${Math.max(0, Math.min(100, p || 0))}%"></i></div>`;
  const top = students.filter(s => s.total > 0).slice(0, 10);

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Workshop report - Neuronix Technology</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#eef1f7;font:15px/1.5 Inter,Segoe UI,Arial,sans-serif;color:#10213f}
.page{max-width:1000px;margin:24px auto;background:#fff;padding:40px;border-radius:14px}
header{display:flex;justify-content:space-between;align-items:center;gap:20px;border-bottom:4px solid #ff741f;padding-bottom:18px}
header img{height:70px}h1{font-size:26px;margin:0 0 4px}h2{font-size:18px;margin:32px 0 10px;color:#0a1b38;border-left:5px solid #ff741f;padding-left:10px}
.muted{color:#5b6b8a;font-size:13px}.kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:22px 0}
.kpi{background:#0a1b38;color:#fff;border-radius:12px;padding:16px}.kpi b{display:block;font-size:28px;color:#ff741f}
table{width:100%;border-collapse:collapse;font-size:13px}th,td{padding:7px 8px;border-bottom:1px solid #dfe5f1;text-align:left}th{background:#f3f6fb;font-size:12px;text-transform:uppercase;letter-spacing:.04em}
td.n,th.n{text-align:right}.bar{background:#e4e9f3;border-radius:6px;height:8px;min-width:80px}.bar i{display:block;height:8px;border-radius:6px;background:#ff741f}
.btns{display:flex;gap:10px;margin:16px 0}.btns button{background:#ff741f;color:#fff;border:0;border-radius:8px;padding:9px 16px;font-weight:600;cursor:pointer}
.note{font-size:12px;color:#5b6b8a;margin-top:28px;border-top:1px solid #dfe5f1;padding-top:12px}
@media(max-width:700px){.kpis{grid-template-columns:repeat(2,1fr)}.page{padding:18px}table{font-size:12px}}
@media print{body{background:#fff}.page{margin:0;padding:0;box-shadow:none}.btns{display:none}h2{break-after:avoid}tr{break-inside:avoid}}
</style></head><body><div class="page">
<header><div><h1>${esc(courseTitle(course))}</h1><div class="muted">Progress report for management · ${esc(batch.name)} (${esc(batch.course)}) · ${esc(getSetting('college'))}<br>Generated ${esc(when)} · Day ${unlocked} of ${course.duration} unlocked</div></div>${logoData ? `<img src="${logoData}" alt="Neuronix Technology">` : ''}</header>
<div class="btns"><button onclick="window.print()">Print or save as PDF</button></div>
<div class="kpis">
<div class="kpi"><b>${n}</b>Students enrolled</div>
<div class="kpi"><b>${signed}</b>Undertakings signed</div>
<div class="kpi"><b>${active}</b>Students scoring</div>
<div class="kpi"><b>${avg}%</b>Average score so far</div>
<div class="kpi"><b>${activeWeek}</b>Active in the last 2 days</div><div class="kpi"><b>${avgStreak}</b>Average learning streak (days)</div></div>
${best && best.total > 0 ? `<p><b>Current leader:</b> ${esc(best.name)}${best.branch ? ' (' + esc(best.branch) + ')' : ''} with ${best.total} marks (${best.pct}%).</p>` : ''}
<h2>Top performers</h2>
<table><tr><th>Rank</th><th>Name</th><th>Branch</th><th class="n">Coding</th><th class="n">Quizzes</th><th class="n">Assign.</th><th class="n">Projects</th><th class="n">Total</th><th>Score</th></tr>
${top.map(s => `<tr><td>${s.rank}</td><td>${esc(s.name)}</td><td>${esc(s.branch)}</td><td class="n">${s.coding}</td><td class="n">${s.quiz}</td><td class="n">${s.assign}</td><td class="n">${s.project}</td><td class="n"><b>${s.total}</b></td><td>${bar(s.pct)}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">No scores yet.</td></tr>'}</table>
<h2>Day-wise progress</h2>
<table><tr><th>Day</th><th>Topic</th><th class="n">Quizzes done</th><th class="n">Average quiz score</th><th class="n">Coding challenges solved</th></tr>
${days.map(d => `<tr><td>${d.day}</td><td>${esc(d.title)}<div class="muted">${esc(d.track)}</div></td><td class="n">${d.quizDone} / ${n}</td><td class="n">${d.quizAvg === null ? '-' : d.quizAvg + '%'}</td><td class="n">${d.codingSolved === null ? '-' : d.codingSolved + '%'}</td></tr>`).join('')}</table>
<h2>Projects</h2>
<table><tr><th>Project</th><th class="n">Max marks</th><th class="n">Submitted</th><th class="n">Graded</th><th class="n">Average marks</th></tr>
${mile.map(m => `<tr><td>Day ${m.day}: ${esc(m.title)}</td><td class="n">${m.max}</td><td class="n">${m.sub} / ${n}</td><td class="n">${m.gr}</td><td class="n">${m.gr ? m.avg : '-'}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">No project has opened yet.</td></tr>'}</table>
<h2>All students</h2>
<table><tr><th>Rank</th><th>Name</th><th>USN</th><th>Branch</th><th>Undertaking</th><th class="n">Coding</th><th class="n">Quizzes</th><th class="n">Assign.</th><th class="n">Projects</th><th class="n">Streak</th><th class="n">Total</th><th class="n">%</th></tr>
${students.map(s => `<tr><td>${s.rank}</td><td>${esc(s.name)}</td><td>${esc(s.usn)}</td><td>${esc(s.branch)}</td><td>${s.undertaking_at ? 'Signed' : 'Pending'}</td><td class="n">${s.coding}</td><td class="n">${s.quiz}</td><td class="n">${s.assign}</td><td class="n">${s.project}</td><td class="n">${s.streak}</td><td class="n"><b>${s.total}</b></td><td class="n">${s.pct}</td></tr>`).join('') || '<tr><td colspan="11" class="muted">No students yet.</td></tr>'}</table>
<p class="note">Scores out of ${sc.maxSoFar} marks available so far (${sc.maxAll} for the full workshop). Coding scores are checked in the student's browser; quiz scores are checked on the server; project marks are given by the trainer. Prepared by Neuronix Technology · web.neuronixtech.cloud · +91 91873 76646${shared ? '<br>This is a private link. Please do not forward it outside the management team.' : ''}</p>
</div></body></html>`;
}
module.exports = { renderReport };
