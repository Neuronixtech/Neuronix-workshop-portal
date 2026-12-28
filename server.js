const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const D = require('./db');
const { db, hashPasswordAsync, verifyPasswordAsync, getSetting, setSetting, maxScores, studentScores, milestones, undertaking, DATA_DIR,
  todayIST, istNow, addDays, toMin, generateClassDates, unlockedDay, streakInfo, touch, filledDays, restoresLeft, missedDays, restoreStreak, levelFor, badgesFor,
  getBatch, firstBatch, batchState, fillBatch, holidaysOf, addHoliday, removeHoliday, getCourse, milestonesFor, courseHasWork, syncBatches, blankDays } = D;
const Syl = require('./syllabus');
const { answer: botAnswer, hasAI } = require('./bot');
const zlib = require('zlib');
const compression = require('compression');
const { renderReport } = require('./report');

const PORT = process.env.PORT || 3000;
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
// the undertaking and other wording follow the student's own course and its length
const forCourse = (c, text) => (c.id === db.prepare('SELECT MIN(id) m FROM courses').get().m && c.duration === 17 ? text
  : text.replace(/17-day Python to AI\/ML/gi, `${c.duration}-day ${D.plainName(c)}`).replace(/17-day/gi, `${c.duration}-day`));
// the saved workshop name belongs to the first course at its original length
const workshopTitle = c => D.courseTitle(c);
function undertakingFor(user) {
  const c = getCourse((getBatch(user.batch_id) || firstBatch()).course_id);
  return { title: undertaking.title, intro: forCourse(c, undertaking.intro), clauses: undertaking.clauses.map(x => x.map(t => forCourse(c, t))) };
}

// ---------- session cookie (signed, stateless) ----------
let SECRET = process.env.SESSION_SECRET;
if (!SECRET) {
  const f = path.join(DATA_DIR, 'secret.key');
  if (fs.existsSync(f)) SECRET = fs.readFileSync(f, 'utf8');
  else { SECRET = crypto.randomBytes(32).toString('hex'); fs.writeFileSync(f, SECRET, { mode: 0o600 }); }
}
const sign = s => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
function makeToken(id) {
  const body = Buffer.from(JSON.stringify({ id, exp: Date.now() + 1000 * 60 * 60 * 12 })).toString('base64url');
  return body + '.' + sign(body);
}
function readToken(tok) {
  if (!tok) return null;
  const [body, sig] = tok.split('.');
  if (!body || !sig) return null;
  const good = sign(body);
  if (sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > Date.now() ? p : null;
  } catch { return null; }
}
function cookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  const p = readToken(cookies(req).nxs);
  req.user = p ? db.prepare('SELECT * FROM users WHERE id = ? AND active = 1').get(p.id) : null;
  if (req.method !== 'GET' && req.path.startsWith('/api/') && !req.is('application/json'))
    return res.status(415).json({ error: 'JSON required' });
  next();
});

const wrap = fn => async (req, res) => {
  try { await fn(req, res); } catch (e) { console.error(e); if (!res.headersSent) res.status(500).json({ error: 'Server error' }); }
};
// scoreboard numbers are shared by many screens; keep them for a few seconds and drop them after any write
const scoreCache = new Map();
const scores = batchId => {
  let c = scoreCache.get(batchId);
  if (!c || Date.now() - c.t > 5000) scoreCache.set(batchId, c = { t: Date.now(), v: studentScores({ engagement: true, batchId }) });
  return c.v;
};
app.use((req, res, next) => { if (req.method !== 'GET') res.on('finish', () => scoreCache.clear()); next(); });
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const needLogin = (req, res, next) => (req.user ? next() : bad(res, 'Please log in', 401));
const needAdmin = (req, res, next) => (req.user && req.user.role === 'admin' ? next() : bad(res, 'Admin only', 403));
function needStudent(req, res, next) {
  if (!req.user) return bad(res, 'Please log in', 401);
  if (req.user.role !== 'student') return bad(res, 'Students only', 403);
  if (!req.user.approved) return bad(res, 'pending', 403);
  if (req.user.must_change) return bad(res, 'password', 403);
  if (!req.user.undertaking_at) return bad(res, 'undertaking', 403);
  req.batch = getBatch(req.user.batch_id);
  if (!req.batch) return bad(res, 'nobatch', 403);
  const state = batchState(req.batch);
  if (state === 'upcoming') return bad(res, 'notstarted', 403);
  req.ended = state === 'ended';
  if (req.ended && req.method !== 'GET' && !/^\/api\/(chat|paste-blocked)/.test(req.path))
    return bad(res, 'Your batch has ended. You can view your work but not submit.', 403);
  next();
}
const pasteBlock = () => getSetting('paste_block', '1') === '1';
const publicUser = u => u && ({
  id: u.id, role: u.role, name: u.name, email: u.email, usn: u.usn, branch: u.branch,
  must_change: !!u.must_change, undertaking: !!u.undertaking_at, approved: !!u.approved,
});

// ---------- login rate limit ----------
const attempts = new Map();
function limited(key) {
  const now = Date.now();
  const a = (attempts.get(key) || []).filter(t => now - t < 15 * 60 * 1000);
  attempts.set(key, a);
  return a.length >= 10;
}

app.post('/api/login', wrap(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const key = req.ip + '|' + email;
  if (limited(key)) return bad(res, 'Too many attempts. Try again in 15 minutes.', 429);
  const u = db.prepare('SELECT * FROM users WHERE email = ? AND active = 1').get(email);
  if (!u || !(await verifyPasswordAsync(password, u.pass_hash))) {
    attempts.get(key).push(Date.now());
    return bad(res, 'Wrong email or password', 401);
  }
  attempts.delete(key);
  const secure = req.secure ? '; Secure' : '';
  res.setHeader('Set-Cookie', `nxs=${makeToken(u.id)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=43200${secure}`);
  res.json({ user: publicUser(u) });
}));
// every new or reset student login starts with this password; students may change it under Account
const STUDENT_PASSWORD = process.env.STUDENT_PASSWORD || 'Neuronix@2026';
// Student self-registration: creates the account as "pending"; an admin must approve it before the student can use the portal.
const regAttempts = new Map();
app.post('/api/register', wrap(async (req, res) => {
  const now = Date.now();
  const hits = (regAttempts.get(req.ip) || []).filter(t => now - t < 60 * 60 * 1000);
  if (hits.length >= 10) return bad(res, 'Too many registrations from this network. Try again later.', 429);
  const clip = (v, n) => String(v || '').trim().slice(0, n);
  const name = clip(req.body.name, 100), email = clip(req.body.email, 150).toLowerCase();
  if (!name) return bad(res, 'Please enter your full name');
  if (!/^\S+@\S+\.\S+$/.test(email)) return bad(res, 'Please enter a valid email');
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) return bad(res, 'This email is already registered. Try logging in.');
  hits.push(now); regAttempts.set(req.ip, hits);
  db.prepare("INSERT INTO users (role, name, usn, email, branch, mobile, pass_hash, must_change, approved) VALUES ('student', ?, ?, ?, ?, ?, ?, 0, 0)")
    .run(name, clip(req.body.usn, 30), email, clip(req.body.branch, 60), clip(req.body.mobile, 20), await hashPasswordAsync(STUDENT_PASSWORD));
  res.json({ ok: true });
}));
app.post('/api/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'nxs=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
  res.json({ ok: true });
});
app.get('/api/me', needLogin, wrap((req, res) => {
  const batch = req.user.role === 'student' ? getBatch(req.user.batch_id) : null;
  res.json({
    user: publicUser(req.user),
    batch: batch && { name: batch.name, course: batch.course, duration: getCourse(batch.course_id).duration, start_date: batch.start_date, end_date: batch.end_date, state: batchState(batch) },
    settings: {
      paste_block: pasteBlock(),
      unlocked_day: unlockedDay(batch),
      start_date: batch ? batch.start_date : getSetting('start_date'),
      workshop_name: workshopTitle(getCourse((batch || firstBatch()).course_id)),
      college: getSetting('college'),
    },
    milestones: milestonesFor((batch || firstBatch()).course_id),
  });
}));
app.post('/api/password', needLogin, wrap(async (req, res) => {
  const { current, next } = req.body;
  if (!(await verifyPasswordAsync(String(current || ''), req.user.pass_hash))) return bad(res, 'Current password is wrong');
  if (String(next || '').length < 8) return bad(res, 'New password must be at least 8 characters');
  if (next === current) return bad(res, 'Choose a different password');
  db.prepare('UPDATE users SET pass_hash = ?, must_change = 0 WHERE id = ?').run(await hashPasswordAsync(next), req.user.id);
  res.json({ ok: true });
}));

// ---------- undertaking ----------
app.get('/api/undertaking', needLogin, (req, res) => {
  // the admin prints a particular student's copy
  const who = req.user.role === 'admin' && req.query.student ? db.prepare('SELECT * FROM users WHERE id = ?').get(Number(req.query.student)) || req.user : req.user;
  res.json({ text: undertakingFor(who), accepted_at: req.user.undertaking_at });
});
app.post('/api/undertaking', needLogin, wrap((req, res) => {
  if (req.user.role !== 'student') return bad(res, 'Students only', 403);
  if (!req.user.approved) return bad(res, 'pending', 403);
  if (req.user.must_change) return bad(res, 'password', 403);
  const norm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!req.body.agree) return bad(res, 'Please tick the box to agree');
  if (norm(req.body.name) !== norm(req.user.name)) return bad(res, 'Type your full name exactly as shown above to sign');
  db.prepare("UPDATE users SET undertaking_at = datetime('now'), undertaking_name = ?, undertaking_ip = ? WHERE id = ? AND undertaking_at IS NULL")
    .run(String(req.body.name).trim(), req.ip, req.user.id);
  res.json({ ok: true });
}));

// ---------- student: days, practice, quiz ----------

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const prettyDate = d => { const x = new Date(d + 'T00:00:00Z'); return `${WD[x.getUTCDay()]} ${x.getUTCDate()} ${x.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })}`; };
function nextClass(bid) {
  const n = istNow();
  const rows = db.prepare('SELECT * FROM batch_classes WHERE batch_id = ? AND class_date >= ? ORDER BY class_date, day LIMIT 2').all(bid, n.date);
  const c = rows.find(x => x.class_date > n.date || toMin(x.end_time) > n.minutes);
  return c ? { ...c, today: c.class_date === n.date, live: c.class_date === n.date && toMin(c.start_time) <= n.minutes, label: prettyDate(c.class_date) } : null;
}
function availability(bid) {
  const n = istNow();
  const oh = db.prepare('SELECT * FROM office_hours ORDER BY weekday, start_time').all();
  const cls = db.prepare('SELECT * FROM batch_classes WHERE batch_id = ? AND class_date = ?').get(bid, n.date);
  let now = null;
  if (cls && n.minutes >= toMin(cls.start_time) && n.minutes < toMin(cls.end_time))
    now = { kind: 'class', start_time: cls.start_time, end_time: cls.end_time, topic: 'Live class: Day ' + cls.day, trainer: cls.trainer };
  if (!now) {
    const s = oh.find(o => o.weekday === n.weekday && n.minutes >= toMin(o.start_time) && n.minutes < toMin(o.end_time));
    if (s) now = { kind: 'office', start_time: s.start_time, end_time: s.end_time, topic: s.topic, trainer: s.trainer };
  }
  let next = null;
  for (let i = 0; i < 8 && !next; i++) {
    const date = addDays(n.date, i), wd = new Date(date + 'T00:00:00Z').getUTCDay();
    const cands = oh.filter(o => o.weekday === wd).map(o => ({ start: o.start_time, end: o.end_time, topic: o.topic }));
    const c = db.prepare('SELECT * FROM batch_classes WHERE batch_id = ? AND class_date = ?').get(bid, date);
    if (c) cands.push({ start: c.start_time, end: c.end_time, topic: 'Live class: Day ' + c.day });
    const f = cands.filter(x => i > 0 || toMin(x.start) > n.minutes).sort((a, b) => toMin(a.start) - toMin(b.start))[0];
    if (f) next = { ...f, date, label: `${i === 0 ? 'Today' : prettyDate(date)} ${f.start} to ${f.end} IST` };
  }
  return { now, next, slots: oh, nowIST: { minutes: n.minutes, weekday: n.weekday, date: n.date } };
}
function missionFor(userId, u, bid) {
  const cid = getBatch(bid).course_id;
  for (let d = u; d >= 1; d--) {
    const unsolved = db.prepare(`SELECT COUNT(*) c FROM challenges c WHERE c.course_id = ? AND c.day = ? AND NOT EXISTS
      (SELECT 1 FROM challenge_subs s WHERE s.challenge_id = c.id AND s.user_id = ? AND s.total > 0 AND s.passed = s.total)`).get(cid, d, userId).c;
    if (unsolved) return { text: `Solve ${unsolved} coding challenge${unsolved > 1 ? 's' : ''} on Day ${d}`, route: `#/day/${d}/code`, day: d };
    const hasQ = db.prepare('SELECT COUNT(*) c FROM questions WHERE course_id = ? AND day = ?').get(cid, d).c;
    if (hasQ && !db.prepare('SELECT 1 FROM quiz_subs WHERE user_id = ? AND day = ?').get(userId, d))
      return { text: `Take the Day ${d} quiz`, route: `#/day/${d}/quiz`, day: d };
  }
  const a = pendingAssignments(userId, u, bid)[0];
  if (a) return { text: `Submit assignment: ${a.title}`, route: '#/assignments' };
  return { text: 'You are all caught up! Revise a lesson or ask Nex a question.', route: '#/chat' };
}
// deadlines are kept per batch
const dueOf = (aid, bid) => (db.prepare('SELECT due_date FROM batch_due WHERE batch_id = ? AND assignment_id = ?').get(bid, aid) || {}).due_date || null;
function pendingAssignments(userId, u, bid) {
  return db.prepare(`SELECT a.id, a.day, a.title, d.due_date FROM assignments a LEFT JOIN batch_due d ON d.assignment_id = a.id AND d.batch_id = ? WHERE a.course_id = ? AND a.day <= ? AND NOT EXISTS
    (SELECT 1 FROM assignment_subs s WHERE s.assignment_id = a.id AND s.user_id = ?) ORDER BY (d.due_date IS NULL), d.due_date`).all(bid, getBatch(bid).course_id, u, userId);
}
// announcements for one batch, or for everyone
const newsFor = (bid, n) => db.prepare('SELECT id, text, created_at, batch_id FROM announcements WHERE batch_id IS NULL OR batch_id = ? ORDER BY id DESC LIMIT ?').all(bid, n);

app.get('/api/dashboard', needStudent, wrap((req, res) => {
  const bid = req.batch.id, sc = scores(bid);
  const me = sc.rows.find(r => r.id === req.user.id);
  const cid = req.batch.course_id;
  const days = db.prepare(`SELECT d.day, d.track, d.title, d.summary, c.class_date, c.start_time, c.end_time FROM course_days d LEFT JOIN batch_classes c ON c.day = d.day AND c.batch_id = ? WHERE d.course_id = ? ORDER BY d.day`).all(bid, cid);
  const ch = db.prepare('SELECT day, COUNT(*) n FROM challenges WHERE course_id = ? GROUP BY day').all(cid);
  const solved = db.prepare(`SELECT c.day, COUNT(*) n FROM challenge_subs s JOIN challenges c ON c.id = s.challenge_id
    WHERE s.user_id = ? AND s.total > 0 AND s.passed = s.total GROUP BY c.day`).all(req.user.id);
  const qz = db.prepare('SELECT day, score, max FROM quiz_subs WHERE user_id = ?').all(req.user.id);
  const hasQ = db.prepare('SELECT day, COUNT(*) n FROM questions WHERE course_id = ? GROUP BY day').all(cid);
  const u = unlockedDay(req.batch);
  days.forEach(d => {
    d.open = d.day <= u;
    d.challenges = (ch.find(x => x.day === d.day) || {}).n || 0;
    d.solved = (solved.find(x => x.day === d.day) || {}).n || 0;
    d.questions = (hasQ.find(x => x.day === d.day) || {}).n || 0;
    const z = qz.find(x => x.day === d.day);
    d.quiz = z ? { score: z.score, max: z.max } : null;
    d.done = d.open && (d.challenges === 0 || d.solved >= d.challenges) && (d.questions === 0 || !!d.quiz);
  });
  const prj = db.prepare('SELECT milestone, marks FROM projects WHERE user_id = ?').all(req.user.id);
  const streak = streakInfo(req.user.id);
  const twoLangs = db.prepare('SELECT COUNT(DISTINCT lang) c FROM challenges WHERE course_id = ?').get(cid).c > 1;
  const badges = badgesFor(req.user.id, streak, me.rank, me.total).filter(b => b.id !== 'polyglot' || twoLangs || b.earned);
  const pend = pendingAssignments(req.user.id, u, bid);
  // every day the student was active, for the streak map
  const activeDates = [...new Set([...db.prepare('SELECT day FROM activity WHERE user_id = ?').all(req.user.id).map(r => r.day), ...filledDays(req.user.id)])].sort();
  const today = todayIST();
  const mapFrom = activeDates[0] && activeDates[0] < req.batch.start_date ? activeDates[0] : req.batch.start_date;
  const mapTo = req.batch.end_date && req.batch.end_date < today ? req.batch.end_date : today;
  const sunday = req.ended ? null : sundayFor(req.user.id, req.batch);
  res.json({
    streak_map: { from: mapFrom, to: mapTo, today, days: activeDates },
    me: { coding: me.coding, quiz: me.quiz, assign: me.assign, project: me.project, total: me.total, pct: me.pct, rank: me.rank, xp: me.xp },
    level: levelFor(me.xp), streak, badges,
    students: sc.rows.length, maxSoFar: sc.maxSoFar, maxAll: sc.maxAll, unlocked: u, days, projects: prj,
    announcements: newsFor(bid, 4),
    nextClass: nextClass(bid), availability: availability(bid), mission: sunday && !sunday.done ? { text: 'No class today: solve the coding challenge', route: '#/sunday' } : missionFor(req.user.id, u, bid),
    pendingAssignments: pend.slice(0, 5), pendingCount: pend.length,
    start_date: req.batch.start_date, ai: hasAI(), sunday,
  });
}));

app.get('/api/schedule', needStudent, wrap((req, res) => {
  const n = istNow(), u = unlockedDay(req.batch), bid = req.batch.id;
  const rows = db.prepare(`SELECT c.*, d.title, d.track, d.summary FROM batch_classes c JOIN course_days d ON d.day = c.day AND d.course_id = ? WHERE c.batch_id = ? ORDER BY c.day`).all(req.batch.course_id, bid).map(c => ({
    ...c, label: c.class_date ? prettyDate(c.class_date) : '',
    state: !c.class_date ? 'upcoming' : c.class_date < n.date || (c.class_date === n.date && toMin(c.end_time) <= n.minutes) ? 'done' : c.class_date === n.date ? 'today' : 'upcoming',
    open: c.day <= u,
  }));
  res.json({ classes: rows, availability: availability(bid), nextClass: nextClass(bid), today: n.date });
}));

app.get('/api/leaderboard', needStudent, wrap((req, res) => {
  const type = req.query.type === 'streak' ? 'streak' : 'marks';
  const sc = scores(req.batch.id);
  const list = sc.rows.filter(r => r.active).map(r => ({ id: r.id, name: r.name, branch: r.branch, total: r.total, pct: r.pct, streak: r.streak, longest: r.longest, xp: r.xp, level: r.level }));
  list.sort(type === 'streak' ? (a, b) => b.streak - a.streak || b.longest - a.longest || b.total - a.total : (a, b) => b.total - a.total || b.streak - a.streak);
  const rows = list.map((r, i) => ({ ...r, rank: i + 1, me: r.id === req.user.id }));
  res.json({ type, maxSoFar: sc.maxSoFar, total: rows.length, rows: rows.slice(0, 25).map(({ id, ...r }) => r), me: rows.find(r => r.me) ? (({ id, ...r }) => r)(rows.find(r => r.me)) : null });
}));

// ---------- assignments ----------
app.get('/api/assignments', needStudent, wrap((req, res) => {
  const u = unlockedDay(req.batch), today = todayIST();
  const rows = db.prepare('SELECT * FROM assignments WHERE course_id = ? AND day <= ? ORDER BY day, id').all(req.batch.course_id, u).map(a => {
    a.due_date = dueOf(a.id, req.batch.id);
    const s = db.prepare('SELECT link, content, submitted_at, late, marks, feedback, graded_at FROM assignment_subs WHERE user_id = ? AND assignment_id = ?').get(req.user.id, a.id);
    return { ...a, mine: s || null, overdue: !s && !!a.due_date && a.due_date < today, dueSoon: !s && !!a.due_date && a.due_date >= today && a.due_date <= addDays(today, 1) };
  });
  res.json(rows);
}));
app.post('/api/assignments/:id', needStudent, wrap((req, res) => {
  const a = db.prepare('SELECT * FROM assignments WHERE id = ? AND course_id = ?').get(Number(req.params.id), req.batch.course_id);
  if (!a) return bad(res, 'No such assignment', 404);
  if (a.day > unlockedDay(req.batch)) return bad(res, 'Not open yet', 403);
  a.due_date = dueOf(a.id, req.batch.id);
  const old = db.prepare('SELECT marks FROM assignment_subs WHERE user_id = ? AND assignment_id = ?').get(req.user.id, a.id);
  if (old && old.marks !== null) return bad(res, 'This assignment has already been graded');
  const link = String(req.body.link || '').trim().slice(0, 500), content = String(req.body.content || '').trim().slice(0, 4000);
  if (a.kind === 'link' && !link) return bad(res, 'Paste your link (GitHub, notebook or live page)');
  if (a.kind === 'text' && content.length < 20) return bad(res, 'Write your answer (at least 20 characters)');
  if (link && !/^https?:\/\//i.test(link)) return bad(res, 'Links must start with http:// or https://');
  const late = a.due_date && todayIST() > a.due_date ? 1 : 0;
  db.prepare(`INSERT INTO assignment_subs (user_id, assignment_id, link, content, late) VALUES (?,?,?,?,?)
    ON CONFLICT(user_id, assignment_id) DO UPDATE SET link = excluded.link, content = excluded.content, late = excluded.late, submitted_at = datetime('now')`)
    .run(req.user.id, a.id, link, content, late);
  touch(req.user.id);
  res.json({ ok: true, late: !!late });
}));

// ---------- chat with Nex ----------
const chatHits = new Map();
function chatLimited(uid) {
  const now = Date.now(), a = (chatHits.get(uid) || []).filter(t => now - t < 10 * 60 * 1000);
  chatHits.set(uid, a);
  if (a.length >= 15) return true;
  a.push(now); return false;
}
setInterval(() => { const now = Date.now(); for (const [k, v] of chatHits) if (!v.some(t => now - t < 600000)) chatHits.delete(k); }, 600000).unref();
function botCtx(u, page) {
  const batch = getBatch(u.batch_id), sc = scores(batch.id), me = sc.rows.find(r => r.id === u.id) || { total: 0, pct: 0, rank: 0, xp: 0 };
  const unlocked = unlockedDay(batch);
  return {
    course: batch && getCourse(batch.course_id).name, days: getCourse(batch.course_id).duration,
    topics: db.prepare('SELECT title FROM course_days WHERE course_id = ? ORDER BY day').all(batch.course_id).map(d => d.title).join('; ').slice(0, 1500),
    name: u.name, page, total: me.total, pct: me.pct, rank: me.rank, students: sc.rows.length, level: levelFor(me.xp || 0),
    streak: streakInfo(u.id), nextClass: nextClass(batch.id), availability: availability(batch.id), assignmentsDue: pendingAssignments(u.id, unlocked, batch.id).slice(0, 5),
  };
}
app.get('/api/chat', needStudent, wrap((req, res) => {
  const after = Number(req.query.after) || 0;
  const rows = after
    ? db.prepare('SELECT id, role, content, source, doubt, created_at FROM chat_messages WHERE user_id = ? AND id > ? ORDER BY id LIMIT 50').all(req.user.id, after)
    : db.prepare('SELECT * FROM (SELECT id, role, content, source, doubt, created_at FROM chat_messages WHERE user_id = ? ORDER BY id DESC LIMIT 40) ORDER BY id').all(req.user.id);
  res.json({ messages: rows, ai: hasAI() });
}));
app.post('/api/chat', needStudent, wrap(async (req, res) => {
  const text = String(req.body.message || '').trim().slice(0, 1500);
  const code = String(req.body.code || '').slice(0, 4000);
  if (!text) return bad(res, 'Type a question first');
  if (chatLimited(req.user.id)) return bad(res, 'You are asking very fast. Please wait a few minutes, or use "Ask a trainer".', 429);
  const asDoubt = !!req.body.doubt;
  const full = code ? `${text}\n\nMy code:\n\`\`\`\n${code}\n\`\`\`` : text;
  const mine = db.prepare("INSERT INTO chat_messages (user_id, role, content, doubt) VALUES (?, 'student', ?, ?)").run(req.user.id, full, asDoubt ? 1 : 0);
  touch(req.user.id);
  let reply;
  if (asDoubt) reply = { text: 'Your question has been sent to the trainer. Their answer will appear here, so check back soon.', source: 'system' };
  else {
    const recent = db.prepare('SELECT role, content FROM chat_messages WHERE user_id = ? ORDER BY id DESC LIMIT 10').all(req.user.id).reverse();
    const hist = [];
    recent.forEach(m => {
      const role = m.role === 'student' ? 'user' : 'assistant', c = m.content.slice(0, 2500);
      if (hist.length && hist[hist.length - 1].role === role) hist[hist.length - 1].content += '\n\n' + c;
      else hist.push({ role, content: c });
    });
    while (hist.length && hist[0].role !== 'user') hist.shift();
    reply = await botAnswer(hist, botCtx(req.user, String(req.body.page || '').slice(0, 60)));
  }
  const src = reply.unsure ? 'unsure' : reply.source;
  const bot = db.prepare("INSERT INTO chat_messages (user_id, role, content, source) VALUES (?, 'bot', ?, ?)").run(req.user.id, reply.text, src);
  res.json({ id: Number(mine.lastInsertRowid), reply: { id: Number(bot.lastInsertRowid), role: 'bot', content: reply.text, source: src } });
}));
app.post('/api/chat/doubt', needStudent, wrap((req, res) => {
  const m = db.prepare("SELECT id FROM chat_messages WHERE id = ? AND user_id = ? AND role = 'student'").get(Number(req.body.message_id), req.user.id);
  if (!m) return bad(res, 'Message not found', 404);
  db.prepare('UPDATE chat_messages SET doubt = 1 WHERE id = ?').run(m.id);
  const r = db.prepare("INSERT INTO chat_messages (user_id, role, content, source) VALUES (?, 'bot', ?, 'system')").run(req.user.id, 'Done! Your question is with the trainer. Their answer will appear here.');
  res.json({ reply: { id: Number(r.lastInsertRowid), role: 'bot', content: 'Done! Your question is with the trainer. Their answer will appear here.', source: 'system' } });
}));

app.get('/api/days/:n', needStudent, wrap((req, res) => {
  const n = Number(req.params.n);
  const cid = req.batch.course_id;
  const day = db.prepare('SELECT * FROM course_days WHERE course_id = ? AND day = ?').get(cid, n);
  if (!day) return bad(res, 'No such day', 404);
  if (n > unlockedDay(req.batch)) return bad(res, 'This day is not unlocked yet', 403);
  if (!req.ended) touch(req.user.id);
  const chs = db.prepare('SELECT * FROM challenges WHERE course_id = ? AND day = ? ORDER BY id').all(cid, n).map(c => {
    const s = db.prepare('SELECT code, passed, total, score, attempts FROM challenge_subs WHERE user_id = ? AND challenge_id = ?').get(req.user.id, c.id);
    return { id: c.id, title: c.title, prompt: c.prompt, lang: c.lang, starter: c.starter, marks: c.marks, tests: JSON.parse(c.tests), mine: s || null };
  });
  const sub = db.prepare('SELECT * FROM quiz_subs WHERE user_id = ? AND day = ?').get(req.user.id, n);
  const qs = db.prepare('SELECT * FROM questions WHERE course_id = ? AND day = ? ORDER BY id').all(cid, n);
  const mine = sub ? JSON.parse(sub.answers) : null;
  const quiz = {
    submitted: !!sub, score: sub ? sub.score : null, max: sub ? sub.max : qs.reduce((a, x) => a + x.marks, 0),
    questions: qs.map((x, i) => ({
      id: x.id, text: x.text, options: JSON.parse(x.options), marks: x.marks,
      ...(sub ? { answer: x.answer, mine: mine[x.id] ?? null } : {}),
    })),
  };
  res.json({ day: { day: day.day, track: day.track, title: day.title, summary: day.summary, lesson: day.lesson }, challenges: chs, quiz, class: db.prepare('SELECT class_date, start_time, end_time, mode, venue, trainer, notes, materials FROM batch_classes WHERE batch_id = ? AND day = ?').get(req.batch.id, n) || null });
}));

app.post('/api/challenges/:id/submit', needStudent, wrap((req, res) => {
  const c = db.prepare('SELECT * FROM challenges WHERE id = ? AND course_id = ?').get(Number(req.params.id), req.batch.course_id);
  if (!c) return bad(res, 'No such challenge', 404);
  if (c.day > unlockedDay(req.batch)) return bad(res, 'Not unlocked', 403);
  const total = JSON.parse(c.tests).length;
  const passed = Math.max(0, Math.min(total, Math.floor(Number(req.body.passed) || 0)));
  if (Number(req.body.total) !== total) return bad(res, 'Test count mismatch. Reload the page.');
  const score = Math.round((c.marks * passed) / total);
  const code = String(req.body.code || '').slice(0, 20000);
  const old = db.prepare('SELECT * FROM challenge_subs WHERE user_id = ? AND challenge_id = ?').get(req.user.id, c.id);
  if (!old) {
    db.prepare('INSERT INTO challenge_subs (user_id, challenge_id, code, passed, total, score, attempts) VALUES (?,?,?,?,?,?,1)')
      .run(req.user.id, c.id, code, passed, total, score);
  } else {
    const better = score > old.score;
    db.prepare("UPDATE challenge_subs SET code = ?, passed = ?, total = ?, score = ?, attempts = attempts + 1, updated_at = datetime('now') WHERE user_id = ? AND challenge_id = ?")
      .run(code, better ? passed : old.passed, total, better ? score : old.score, req.user.id, c.id);
  }
  const now = db.prepare('SELECT passed, total, score, attempts FROM challenge_subs WHERE user_id = ? AND challenge_id = ?').get(req.user.id, c.id);
  touch(req.user.id);
  res.json({ best: now });
}));

app.post('/api/days/:n/quiz', needStudent, wrap((req, res) => {
  const n = Number(req.params.n);
  if (n > unlockedDay(req.batch)) return bad(res, 'Not unlocked', 403);
  if (db.prepare('SELECT 1 FROM quiz_subs WHERE user_id = ? AND day = ?').get(req.user.id, n)) return bad(res, 'You have already submitted this quiz');
  const qs = db.prepare('SELECT * FROM questions WHERE course_id = ? AND day = ?').all(req.batch.course_id, n);
  if (!qs.length) return bad(res, 'No quiz for this day');
  const given = req.body.answers || {};
  let score = 0, max = 0;
  const store = {};
  qs.forEach(x => {
    max += x.marks;
    const a = given[x.id];
    store[x.id] = Number.isInteger(a) ? a : null;
    if (a === x.answer) score += x.marks;
  });
  db.prepare('INSERT INTO quiz_subs (user_id, day, answers, score, max) VALUES (?,?,?,?,?)').run(req.user.id, n, JSON.stringify(store), score, max);
  touch(req.user.id);
  res.json({ score, max });
}));

// ---------- student: projects and scoreboard ----------
app.get('/api/projects', needStudent, wrap((req, res) => {
  const u = unlockedDay(req.batch);
  const mine = db.prepare('SELECT * FROM projects WHERE user_id = ?').all(req.user.id);
  res.json(milestonesFor(req.batch.course_id).map(m => ({ ...m, open: m.day <= u, mine: mine.find(p => p.milestone === m.id) || null })));
}));
app.post('/api/projects/:m', needStudent, wrap((req, res) => {
  const m = milestonesFor(req.batch.course_id).find(x => x.id === Number(req.params.m));
  if (!m) return bad(res, 'No such project', 404);
  if (m.day > unlockedDay(req.batch)) return bad(res, 'Not open yet', 403);
  const old = db.prepare('SELECT marks FROM projects WHERE user_id = ? AND milestone = ?').get(req.user.id, m.id);
  if (old && old.marks !== null) return bad(res, 'This project has already been graded');
  const title = String(req.body.title || '').trim().slice(0, 150);
  const description = String(req.body.description || '').trim().slice(0, 3000);
  const link = String(req.body.link || '').trim().slice(0, 500);
  const link2 = String(req.body.link2 || '').trim().slice(0, 500);
  if (!title || !link) return bad(res, 'Project title and a GitHub link are required');
  if (![link, link2].every(l => !l || /^https?:\/\//i.test(l))) return bad(res, 'Links must start with http:// or https://');
  db.prepare(`INSERT INTO projects (user_id, milestone, title, description, link, link2) VALUES (?,?,?,?,?,?)
    ON CONFLICT(user_id, milestone) DO UPDATE SET title = excluded.title, description = excluded.description,
    link = excluded.link, link2 = excluded.link2, submitted_at = datetime('now')`)
    .run(req.user.id, m.id, title, description, link, link2);
  res.json({ ok: true });
}));
app.get('/api/scoreboard', needStudent, wrap((req, res) => {
  const sc = scores(req.batch.id);
  res.json({
    maxSoFar: sc.maxSoFar, unlocked: sc.unlocked,
    rows: sc.rows.filter(r => r.active).map(r => ({ rank: r.rank, name: r.name, branch: r.branch, total: r.total, pct: r.pct, me: r.id === req.user.id })),
  });
}));

// ---------- final test (quiz questions stored on the FINAL_DAY marker, one test per course) ----------
const FD = D.FINAL_DAY;
const finalMinutes = () => Math.max(5, Math.min(240, Number(getSetting('final_minutes', 30)) || 30));
const finalTitle = () => String(getSetting('final_title', '') || '').trim() || 'Final test';
const finalWarn = () => Math.max(0, Math.min(60, Number(getSetting('final_warn', 5)) || 0));
// scheduled start is entered by the admin as IST local time, e.g. 2026-12-30T10:00
const finalStartMs = b => { const v = String(b.final_start || ''); if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null; const t = new Date(v + ':00+05:30').getTime(); return Number.isNaN(t) ? null : t; };
const finalOpen = b => !!b.final_open || (finalStartMs(b) !== null && Date.now() >= finalStartMs(b));
const finalMeta = b => ({ title: finalTitle(), warn: finalWarn(), startsAt: finalStartMs(b), now: Date.now() });

// ---------- student: practice and paste attempts ----------
const LEVELS = ['easy', 'medium', 'hard'];
app.get('/api/practice', needStudent, wrap((req, res) => {
  const rows = db.prepare(`SELECT q.*, s.code, s.solved FROM practice_questions q LEFT JOIN practice_subs s ON s.question_id = q.id AND s.user_id = ?
    WHERE q.course_id = ? ORDER BY q.id`).all(req.user.id, req.batch.course_id);
  res.json({ course: req.batch.course, questions: rows.map(q => ({ ...q, tests: JSON.parse(q.tests), solved: !!q.solved })) });
}));
app.post('/api/practice/:id/submit', needStudent, wrap((req, res) => {
  const q = db.prepare('SELECT * FROM practice_questions WHERE id = ? AND course_id = ?').get(Number(req.params.id), req.batch.course_id);
  if (!q) return bad(res, 'No such question', 404);
  const total = JSON.parse(q.tests).length;
  if (Number(req.body.total) !== total) return bad(res, 'Test count mismatch. Reload the page.');
  const passed = Math.max(0, Math.min(total, Math.floor(Number(req.body.passed) || 0)));
  db.prepare(`INSERT INTO practice_subs (user_id, question_id, code, passed, total, solved) VALUES (?,?,?,?,?,?)
    ON CONFLICT(user_id, question_id) DO UPDATE SET code = excluded.code, passed = excluded.passed, total = excluded.total,
    solved = MAX(solved, excluded.solved), updated_at = datetime('now')`)
    .run(req.user.id, q.id, String(req.body.code || '').slice(0, 20000), passed, total, passed === total ? 1 : 0);
  touch(req.user.id);
  res.json({ ok: true, solved: passed === total });
}));
// ---------- student: weekend coding challenge (keeps the streak going on days without a class) ----------
db.exec(`CREATE TABLE IF NOT EXISTS sunday_subs (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL, code TEXT, PRIMARY KEY (user_id, day)
)`);
const isWeekend = day => new Date(day + 'T00:00:00Z').getUTCDay() % 6 === 0;
// shown on a holiday, or a Saturday or Sunday with no class for the batch; a different question each time, from the course's practice questions, or its daily coding tasks if it has none
function sundayFor(userId, batch) {
  const day = todayIST(), courseId = batch.course_id;
  if (!(isWeekend(day) || holidaysOf(batch.id).includes(day)) || db.prepare('SELECT 1 FROM batch_classes WHERE batch_id = ? AND class_date = ?').get(batch.id, day)) return null;
  const pick = sql => db.prepare(sql).all(courseId);
  let pool = pick('SELECT title, prompt, lang, starter, tests FROM practice_questions WHERE course_id = ? ORDER BY id');
  if (!pool.length) pool = pick('SELECT title, prompt, lang, starter, tests FROM challenges WHERE course_id = ? ORDER BY day, id');
  if (!pool.length) return null;
  const q = pool[(Math.floor(Date.parse(day) / 6048e5) * 2 + (new Date(day).getUTCDay() === 0 ? 1 : 0)) % pool.length];
  return { ...q, tests: JSON.parse(q.tests), day, done: !!db.prepare('SELECT 1 FROM sunday_subs WHERE user_id = ? AND day = ?').get(userId, day) };
}
app.get('/api/sunday', needStudent, wrap((req, res) => res.json({ challenge: req.ended ? null : sundayFor(req.user.id, req.batch) })));
app.post('/api/sunday', needStudent, wrap((req, res) => {
  const q = req.ended ? null : sundayFor(req.user.id, req.batch);
  if (!q) return bad(res, 'There is no daily challenge right now', 403);
  if (Number(req.body.total) !== q.tests.length) return bad(res, 'Test count mismatch. Reload the page.');
  const solved = Number(req.body.passed) === q.tests.length;
  if (solved) {
    db.prepare('INSERT OR REPLACE INTO sunday_subs (user_id, day, code) VALUES (?,?,?)').run(req.user.id, q.day, String(req.body.code || '').slice(0, 20000));
    touch(req.user.id);
  }
  res.json({ solved });
}));

app.post('/api/paste-blocked', needStudent, wrap((req, res) => {
  db.prepare('UPDATE users SET paste_blocks = paste_blocks + 1 WHERE id = ?').run(req.user.id);
  res.json({ ok: true });
}));
const finalQs = courseId => db.prepare('SELECT * FROM questions WHERE course_id = ? AND day = ? ORDER BY id').all(courseId, FD);
function finalState(userId) {
  const qs = finalQs(getBatch(db.prepare('SELECT batch_id FROM users WHERE id = ?').get(userId).batch_id).course_id), max = qs.reduce((a, x) => a + x.marks, 0);
  const sub = db.prepare('SELECT * FROM quiz_subs WHERE user_id = ? AND day = ?').get(userId, FD);
  const st = db.prepare('SELECT started_at FROM final_starts WHERE user_id = ?').get(userId);
  const total = finalMinutes() * 60;
  let remaining = null;
  if (st && !sub) remaining = Math.max(0, total - Math.floor((Date.now() - new Date(st.started_at.replace(' ', 'T') + 'Z').getTime()) / 1000));
  return { qs, max, sub, started: !!st, remaining, total };
}
const finalQuestionsOut = (qs, withAnswers, mine) => qs.map(x => ({ id: x.id, text: x.text, options: JSON.parse(x.options), marks: x.marks, ...(withAnswers ? { answer: x.answer, mine: mine[x.id] ?? null } : {}) }));

app.get('/api/final', needStudent, wrap((req, res) => {
  const s = finalState(req.user.id);
  const out = { ...finalMeta(req.batch), open: finalOpen(req.batch), minutes: finalMinutes(), count: s.qs.length, max: s.max, submitted: !!s.sub, started: s.started, remaining: s.remaining };
  if (s.sub) { out.score = s.sub.score; out.submitted_at = s.sub.submitted_at; out.questions = finalQuestionsOut(s.qs, true, JSON.parse(s.sub.answers)); }
  res.json(out);
}));
app.post('/api/final/start', needStudent, wrap((req, res) => {
  if (!finalOpen(req.batch)) return bad(res, 'The final test is not open yet');
  const s = finalState(req.user.id);
  if (!s.qs.length) return bad(res, 'The final test has no questions yet');
  if (s.sub) return bad(res, 'You have already submitted the final test');
  if (!s.started) db.prepare('INSERT OR IGNORE INTO final_starts (user_id) VALUES (?)').run(req.user.id);
  touch(req.user.id);
  const n = finalState(req.user.id);
  res.json({ ...finalMeta(req.batch), remaining: n.remaining, minutes: finalMinutes(), max: n.max, questions: finalQuestionsOut(n.qs, false) });
}));
app.post('/api/final/submit', needStudent, wrap((req, res) => {
  const s = finalState(req.user.id);
  if (s.sub) return bad(res, 'You have already submitted the final test');
  if (!s.started) return bad(res, 'Start the test first');
  // a small grace period for slow networks; answers sent much later than the time limit are ignored
  const late = s.remaining === 0 && (Date.now() - new Date(db.prepare('SELECT started_at FROM final_starts WHERE user_id = ?').get(req.user.id).started_at.replace(' ', 'T') + 'Z').getTime()) / 1000 > s.total + 90;
  const given = late ? {} : (req.body.answers || {});
  let score = 0; const store = {};
  s.qs.forEach(x => { const a = given[x.id]; store[x.id] = Number.isInteger(a) ? a : null; if (a === x.answer) score += x.marks; });
  db.prepare('INSERT INTO quiz_subs (user_id, day, answers, score, max) VALUES (?,?,?,?,?)').run(req.user.id, FD, JSON.stringify(store), score, s.max);
  touch(req.user.id);
  res.json({ score, max: s.max, late });
}));

// ---------- admin ----------
const A = express.Router();
A.use(needAdmin);
// the batch the admin is looking at: header from the app, ?batch= on download links
A.use((req, res, next) => {
  req.batch = getBatch(Number(req.headers['x-batch'] || req.query.batch)) || firstBatch();
  // the Content page may pick another course than the selected batch's
  req.course = getCourse(Number(req.headers['x-course']) || req.batch.course_id);
  next();
});

async function addStudent({ name, usn, email, branch, mobile }, batchId) {
  name = String(name || '').trim(); email = String(email || '').trim().toLowerCase();
  if (!name || !/^\S+@\S+\.\S+$/.test(email)) throw new Error('Name and a valid email are required');
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw new Error('Email already exists: ' + email);
  const pw = STUDENT_PASSWORD;
  db.prepare("INSERT INTO users (role, name, usn, email, branch, mobile, pass_hash, must_change, batch_id) VALUES ('student', ?, ?, ?, ?, ?, ?, 0, ?)")
    .run(name, String(usn || '').trim(), email, String(branch || '').trim(), String(mobile || '').trim(), await hashPasswordAsync(pw), batchId);
  return { name, usn: String(usn || '').trim(), email, password: pw };
}

A.get('/overview', wrap((req, res) => {
  const b = req.batch, sc = scores(b.id);
  const students = sc.rows;
  const avg = students.length ? Math.round((students.reduce((a, r) => a + r.pct, 0) / students.length) * 10) / 10 : 0;
  const today = todayIST();
  res.json({
    pendingApprovals: db.prepare("SELECT COUNT(*) c FROM users WHERE role = 'student' AND approved = 0").get().c,
    students: students.length, signed: students.filter(r => r.undertaking_at).length,
    avgPct: avg, unlocked: sc.unlocked, maxSoFar: sc.maxSoFar, maxAll: sc.maxAll,
    activeToday: students.filter(r => r.lastActive === today).length,
    atRisk: students.filter(r => r.active && (r.daysAway === null || r.daysAway >= 2)).length,
    avgStreak: students.length ? Math.round(students.reduce((a, r) => a + r.streak, 0) / students.length * 10) / 10 : 0,
    pendingProjects: db.prepare('SELECT COUNT(*) c FROM projects p JOIN users u ON u.id = p.user_id WHERE p.marks IS NULL AND u.batch_id = ?').get(b.id).c,
    pendingAssignments: db.prepare('SELECT COUNT(*) c FROM assignment_subs s JOIN users u ON u.id = s.user_id WHERE s.marks IS NULL AND u.batch_id = ?').get(b.id).c,
    openDoubts: openDoubts(b.id).length,
    last7: Array.from({ length: 7 }, (_, i) => { const d = addDays(today, i - 6); return { date: d, n: db.prepare('SELECT COUNT(*) c FROM activity a JOIN users u ON u.id = a.user_id WHERE a.day = ? AND u.batch_id = ?').get(d, b.id).c }; }),
    auto_release: !!b.auto_release, manual_day: Number(b.unlocked_day), batch_name: b.name, ai: hasAI(),
    top: students.slice(0, 5),
  });
}));
A.post('/settings', wrap((req, res) => {
  if (req.body.unlocked_day !== undefined) {
    const d = Math.max(1, Math.min(getCourse(req.batch.course_id).duration, Math.floor(Number(req.body.unlocked_day)) || 1));
    db.prepare('UPDATE batches SET unlocked_day = ? WHERE id = ?').run(d, req.batch.id);
  }
  if (req.body.auto_release !== undefined) db.prepare('UPDATE batches SET auto_release = ? WHERE id = ?').run(req.body.auto_release ? 1 : 0, req.batch.id);
  if (req.body.paste_block !== undefined) setSetting('paste_block', req.body.paste_block ? 1 : 0);
  ['workshop_name', 'college'].forEach(k => { if (typeof req.body[k] === 'string' && req.body[k].trim()) setSetting(k, req.body[k].trim().slice(0, 200)); });
  res.json({ ok: true });
}));
A.get('/settings', wrap((req, res) => res.json({
  workshop_name: getSetting('workshop_name'), college: getSetting('college'), paste_block: pasteBlock(), ai: !!process.env.ANTHROPIC_API_KEY,
})));

// ---------- admin: courses and batches ----------
A.get('/courses', wrap((req, res) => res.json(db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM batches WHERE course_id = c.id) AS batches,
  (SELECT COUNT(*) FROM practice_questions WHERE course_id = c.id) AS questions FROM courses c ORDER BY c.id`).all())));
// ---------- admin: one course's syllabus ----------
const courseView = id => {
  const c = db.prepare('SELECT * FROM courses WHERE id = ?').get(id);
  return c && {
    course: c, chat: Syl.chatRequest(c.id), locked: courseHasWork(c.id), lastWork: Syl.lastWorkDay(c.id), job: Syl.jobs.get(c.id) || null, ai: !!process.env.ANTHROPIC_API_KEY,
    // batches whose end date now falls before the last class: students would be locked out early
    short: db.prepare(`SELECT b.name, b.end_date, MAX(x.class_date) AS last FROM batches b JOIN batch_classes x ON x.batch_id = b.id
      WHERE b.course_id = ? AND b.end_date IS NOT NULL GROUP BY b.id HAVING MAX(x.class_date) > b.end_date`).all(c.id),
    days: db.prepare(`SELECT d.day, d.track, d.title, d.summary, d.lesson,
      (SELECT COUNT(*) FROM questions q WHERE q.course_id = d.course_id AND q.day = d.day) AS questions,
      (SELECT COUNT(*) FROM challenges x WHERE x.course_id = d.course_id AND x.day = d.day) AS challenges,
      (SELECT COUNT(*) FROM assignments a WHERE a.course_id = d.course_id AND a.day = d.day) AS assignments
      FROM course_days d WHERE d.course_id = ? ORDER BY d.day`).all(c.id),
  };
};
A.get('/courses/:id', wrap((req, res) => { const v = courseView(Number(req.params.id)); v ? res.json(v) : bad(res, 'No such course', 404); }));
A.get('/courses/:id/days/:day', wrap((req, res) => { const d = Syl.readDay(Number(req.params.id), Number(req.params.day)); d ? res.json(d) : bad(res, 'No such day', 404); }));
A.post('/courses/:id/arrange', wrap((req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM courses WHERE id = ?').get(id)) return bad(res, 'No such course', 404);
  if ((Syl.jobs.get(id) || {}).state === 'running') return bad(res, 'Claude is still writing this course. Wait for it to finish.');
  if (!['up', 'down', 'add', 'remove'].includes(req.body.op)) return bad(res, 'Unknown change');
  try { Syl.arrange(id, req.body.op, Number(req.body.day)); res.json({ ok: true }); } catch (e) { bad(res, e.message); }
}));
A.put('/courses/:id/days/:day', wrap((req, res) => {
  const t = (v, n) => String(v || '').trim().slice(0, n);
  if (!t(req.body.title, 150)) return bad(res, 'Write a title for the day');
  if (!db.prepare('SELECT 1 FROM course_days WHERE course_id = ? AND day = ?').get(Number(req.params.id), Number(req.params.day))) return bad(res, 'No such day', 404);
  // quiz, coding tasks and assignments come only from the "Arrange syllabus" editor
  if (req.body.questions || req.body.challenges || req.body.assignments) {
    try { Syl.saveDayTasks(Number(req.params.id), Number(req.params.day), req.body); } catch (e) { return bad(res, e.message); }
  }
  const r = db.prepare('UPDATE course_days SET track = ?, title = ?, summary = ?, lesson = ? WHERE course_id = ? AND day = ?')
    .run(t(req.body.track, 40) || 'General', t(req.body.title, 150), t(req.body.summary, 300), Syl.clean(req.body.lesson), Number(req.params.id), Number(req.params.day));
  r.changes ? res.json({ ok: true }) : bad(res, 'No such day', 404);
}));
A.post('/courses/:id/import', wrap((req, res) => {
  const c = db.prepare('SELECT id FROM courses WHERE id = ?').get(Number(req.params.id));
  if (!c) return bad(res, 'No such course', 404);
  if (c.id === db.prepare('SELECT MIN(id) m FROM courses').get().m) return bad(res, 'The first course already has its syllabus. Edit its days one by one.');
  if ((Syl.jobs.get(c.id) || {}).state === 'running') return bad(res, 'Claude is still writing this course. Wait for it to finish.');
  try { res.json(Syl.importText(c.id, req.body.text)); } catch (e) { bad(res, e.message); }
}));
A.post('/courses/:id/build', wrap((req, res) => {
  const c = db.prepare('SELECT * FROM courses WHERE id = ?').get(Number(req.params.id));
  if (!c) return bad(res, 'No such course', 404);
  if ((Syl.jobs.get(c.id) || {}).state === 'running') return bad(res, 'Claude is still writing this course. Wait for it to finish.');
  const n = Syl.days(req.body.duration), how = req.body.how;
  try {
    if (how === 'ai') Syl.startGeneration(c.id, n, String(req.body.about || '').trim().slice(0, 2000));
    else if (how === 'topics') Syl.replace(c.id, Syl.fromTopics(req.body.topics, n));
    else if (how === 'copy') {
      const from = db.prepare('SELECT id FROM courses WHERE id = ?').get(Number(req.body.from));
      if (!from || from.id === c.id) return bad(res, 'Choose another course to copy');
      Syl.replace(c.id, Syl.fit(Syl.read(from.id), n));
      // bring the final test too, if this course has none
      if (!db.prepare('SELECT 1 FROM questions WHERE course_id = ? AND day = ?').get(c.id, D.FINAL_DAY))
        db.prepare('INSERT INTO questions (course_id, day, text, options, answer, marks) SELECT ?, day, text, options, answer, marks FROM questions WHERE course_id = ? AND day = ?').run(c.id, from.id, D.FINAL_DAY);
    } else if (how === 'clear') {
      if (c.id === db.prepare('SELECT MIN(id) m FROM courses').get().m) return bad(res, 'The first course cannot be emptied');
      Syl.clear(c.id);
    } else Syl.resize(c.id, n);
    res.json({ ok: true });
  } catch (e) { bad(res, e.message); }
}));
const saveCourse = (req, res, id) => {
  const name = String(req.body.name || '').trim().slice(0, 80);
  if (!name) return bad(res, 'Write the course name');
  if (db.prepare('SELECT 1 FROM courses WHERE lower(name) = lower(?) AND id <> ?').get(name, id || 0)) return bad(res, 'That course already exists');
  if (id) db.prepare('UPDATE courses SET name = ? WHERE id = ?').run(name, id);
  else {
    const n = Syl.days(req.body.duration);
    id = Number(db.prepare('INSERT INTO courses (name, duration) VALUES (?,?)').run(name, n).lastInsertRowid);
    blankDays(id, n); // a new course starts empty, never with another course's lessons
    // and Claude starts writing its own syllabus straight away when a key is set
    if (process.env.ANTHROPIC_API_KEY) Syl.startGeneration(id, n, String(req.body.about || '').trim().slice(0, 2000));
  }
  res.json({ ok: true, id });
};
A.post('/courses', wrap((req, res) => saveCourse(req, res)));
A.put('/courses/:id', wrap((req, res) => saveCourse(req, res, Number(req.params.id))));
A.delete('/courses/:id', wrap((req, res) => {
  const id = Number(req.params.id);
  if (db.prepare('SELECT 1 FROM batches WHERE course_id = ?').get(id)) return bad(res, 'This course has batches. Move or delete those first.');
  if (db.prepare('SELECT COUNT(*) c FROM courses').get().c < 2 || id === db.prepare('SELECT MIN(id) m FROM courses').get().m) return bad(res, 'The first course cannot be deleted');
  db.prepare('DELETE FROM practice_subs WHERE question_id IN (SELECT id FROM practice_questions WHERE course_id = ?)').run(id);
  ['challenges', 'questions', 'assignments', 'practice_questions'].forEach(t => db.prepare(`DELETE FROM ${t} WHERE course_id = ?`).run(id));
  db.prepare('DELETE FROM courses WHERE id = ?').run(id);
  Syl.jobs.delete(id);
  res.json({ ok: true });
}));
A.get('/batches', wrap((req, res) => res.json(db.prepare(`SELECT b.*, c.name AS course, (SELECT COUNT(*) FROM users WHERE batch_id = b.id AND role = 'student') AS students
  FROM batches b JOIN courses c ON c.id = b.course_id ORDER BY b.id`).all().map(b => ({ ...b, state: batchState(b) })))));
// class days (Monday to Saturday) from the first date to the last
const classDays = (start, end) => { let n = 0; for (let d = start; d <= end && n < 1000; d = addDays(d, 1)) if (new Date(d + 'T00:00:00Z').getUTCDay() !== 0) n++; return n; };
const familyOf = id => (db.prepare('SELECT COALESCE(base_id, id) f FROM courses WHERE id = ?').get(id) || {}).f;
const batchHasWork = bid => ['quiz_subs', 'projects', 'challenge_subs', 'assignment_subs'].some(t => db.prepare(`SELECT 1 FROM ${t} s JOIN users u ON u.id = s.user_id WHERE u.batch_id = ?`).get(bid));
const saveBatch = (req, res, id) => {
  const name = String(req.body.name || '').trim().slice(0, 80);
  let course = Number(req.body.course_id), note = '';
  const start = String(req.body.start_date || ''), end = String(req.body.end_date || '');
  if (!name) return bad(res, 'Write the batch name');
  if (!db.prepare('SELECT 1 FROM courses WHERE id = ?').get(course)) return bad(res, 'Choose a course');
  if (!isDate(start) || (end && !isDate(end))) return bad(res, 'Pick the start and end dates');
  if (end && end < start) return bad(res, 'The end date is before the start date');
  if (db.prepare('SELECT 1 FROM batches WHERE lower(name) = lower(?) AND id <> ?').get(name, id || 0)) return bad(res, 'That batch name already exists');
  const old = id ? getBatch(id) : null;
  if (id && !old) return bad(res, 'No such batch', 404);
  // make the syllabus as long as the batch: only for a new batch, or when its course or dates change
  if (req.body.fit_syllabus && end && (!old || old.course_id !== course || old.start_date !== start || (old.end_date || '') !== end)) {
    const n = classDays(start, end);
    if (n < Syl.MIN_DAYS) return bad(res, `Choose dates with at least ${Syl.MIN_DAYS} class days`);
    if (old && batchHasWork(id)) note = 'Students have already submitted work, so the syllabus was left as it is.';
    else if (old && familyOf(old.course_id) !== familyOf(course) && db.prepare('SELECT 1 FROM users WHERE batch_id = ?').get(id)) return bad(res, 'This batch already has students, so its course cannot be changed. Start a new batch.');
    else {
      try { course = Syl.sized(course, Math.min(n, Syl.MAX_DAYS)); } catch (e) { return bad(res, e.message); }
      if (n > Syl.MAX_DAYS) note = `The syllabus stops at ${Syl.MAX_DAYS} days.`;
    }
    if (old && note && familyOf(old.course_id) === familyOf(course)) course = old.course_id;
  }
  const done = bid => res.json({ ok: true, id: bid, days: getCourse(course).duration, note });
  if (id) {
    if (old.course_id !== course && familyOf(old.course_id) !== familyOf(course) && db.prepare('SELECT 1 FROM users WHERE batch_id = ?').get(id)) return bad(res, 'This batch already has students, so its course cannot be changed. Start a new batch.');
    db.prepare('UPDATE batches SET name = ?, course_id = ?, start_date = ?, end_date = ? WHERE id = ?').run(name, course, start, end || null, id);
    if (old.course_id !== course) {
      db.prepare('DELETE FROM batch_classes WHERE batch_id = ?').run(id);
      db.prepare('DELETE FROM batch_due WHERE batch_id = ?').run(id);
      fillBatch({ id, course_id: course, start_date: start });
    }
    return done(id);
  }
  const newId = Number(db.prepare('INSERT INTO batches (name, course_id, start_date, end_date) VALUES (?,?,?,?)').run(name, course, start, end || null).lastInsertRowid);
  fillBatch({ id: newId, course_id: course, start_date: start });
  done(newId);
};
A.post('/batches', wrap((req, res) => saveBatch(req, res)));
A.put('/batches/:id', wrap((req, res) => saveBatch(req, res, Number(req.params.id))));
A.delete('/batches/:id', wrap((req, res) => {
  const id = Number(req.params.id);
  if (db.prepare('SELECT 1 FROM users WHERE batch_id = ?').get(id)) return bad(res, 'Move the students to another batch first');
  if (db.prepare('SELECT COUNT(*) c FROM batches').get().c < 2) return bad(res, 'You need at least one batch');
  db.prepare('DELETE FROM batches WHERE id = ?').run(id);
  db.prepare('DELETE FROM announcements WHERE batch_id = ?').run(id);
  db.prepare('UPDATE share_tokens SET revoked = 1 WHERE batch_id = ?').run(id);
  res.json({ ok: true });
}));
A.post('/students/:id/batch', wrap((req, res) => {
  const b = getBatch(Number(req.body.batch_id));
  if (!b) return bad(res, 'Choose a batch');
  const uid = Number(req.params.id), from = getBatch((db.prepare('SELECT batch_id FROM users WHERE id = ?').get(uid) || {}).batch_id);
  if (from && from.course_id !== b.course_id && ['quiz_subs', 'projects', 'challenge_subs', 'assignment_subs'].some(t => db.prepare(`SELECT 1 FROM ${t} WHERE user_id = ?`).get(uid)))
    return bad(res, 'This student has already done work in another course, so they cannot move to this one. Create a new login for them.');
  const r = db.prepare("UPDATE users SET batch_id = ? WHERE id = ? AND role = 'student'").run(b.id, Number(req.params.id));
  r.changes ? res.json({ ok: true }) : bad(res, 'Not found', 404);
}));
A.get('/unassigned', wrap((req, res) => res.json(db.prepare("SELECT id, name, usn, email FROM users WHERE role = 'student' AND approved = 1 AND batch_id IS NULL ORDER BY name").all())));

// ---------- admin: practice questions ----------
const parsePractice = b => {
  const course = Number(b.course_id), level = String(b.level);
  const tests = (b.tests || []).filter(t => Array.isArray(t) && String(t[0]).trim() && String(t[1]).trim()).map(t => [String(t[0]).trim(), String(t[1]).trim(), ...(t[2] ? [String(t[2]).trim()] : [])]);
  if (!db.prepare('SELECT 1 FROM courses WHERE id = ?').get(course) || !LEVELS.includes(level) || !String(b.title || '').trim() || !tests.length) throw new Error('Check the course, level, title and at least one test');
  return [course, level, String(b.title).trim().slice(0, 150), String(b.prompt || ''), b.lang === 'javascript' ? 'javascript' : 'python', String(b.starter || ''), JSON.stringify(tests)];
};
A.get('/practice', wrap((req, res) => res.json(db.prepare('SELECT * FROM practice_questions ORDER BY course_id, id').all().map(q => ({ ...q, tests: JSON.parse(q.tests) })))));
A.post('/practice', wrap((req, res) => {
  try { db.prepare('INSERT INTO practice_questions (course_id, level, title, prompt, lang, starter, tests) VALUES (?,?,?,?,?,?,?)').run(...parsePractice(req.body)); res.json({ ok: true }); }
  catch (e) { bad(res, e.message); }
}));
A.put('/practice/:id', wrap((req, res) => {
  try { db.prepare('UPDATE practice_questions SET course_id=?, level=?, title=?, prompt=?, lang=?, starter=?, tests=? WHERE id=?').run(...parsePractice(req.body), Number(req.params.id)); res.json({ ok: true }); }
  catch (e) { bad(res, e.message); }
}));
A.delete('/practice/:id', wrap((req, res) => { db.prepare('DELETE FROM practice_questions WHERE id = ?').run(Number(req.params.id)); res.json({ ok: true }); }));

// ---------- admin: database backup ----------
A.get('/backup', wrap((req, res) => {
  const out = path.join(DATA_DIR, `backup-${Date.now()}.db`);
  db.prepare('VACUUM INTO ?').run(out);
  res.download(out, `workshop-backup-${todayIST()}.db`, () => fs.unlink(out, () => {}));
}));

A.get('/pending', wrap((req, res) => res.json(db.prepare("SELECT id, name, usn, email, branch, mobile, created_at FROM users WHERE role = 'student' AND approved = 0 ORDER BY id").all())));
A.post('/students/:id/approve', wrap((req, res) => {
  const b = getBatch(Number(req.body.batch_id)) || req.batch;
  const r = db.prepare("UPDATE users SET approved = 1, batch_id = ? WHERE id = ? AND role = 'student'").run(b.id, Number(req.params.id));
  r.changes ? res.json({ ok: true }) : bad(res, 'Not found', 404);
}));
A.post('/students/:id/reject', wrap((req, res) => {
  db.prepare("DELETE FROM users WHERE id = ? AND role = 'student' AND approved = 0").run(Number(req.params.id));
  res.json({ ok: true });
}));
A.get('/students', wrap((req, res) => res.json(scores(req.batch.id).rows)));
A.post('/students', wrap(async (req, res) => {
  try { res.json(await addStudent(req.body, (getBatch(Number(req.body.batch_id)) || req.batch).id)); } catch (e) { bad(res, e.message); }
}));
A.post('/students/bulk', wrap(async (req, res) => {
  const lines = String(req.body.text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const created = [], errors = [];
  for (const [i, l] of lines.entries()) {
    const p = l.split(/\t|,/).map(x => x.trim());
    if (i === 0 && /email/i.test(l) && /name/i.test(l)) continue;
    try { created.push(await addStudent({ name: p[0], usn: p[1], email: p[2], branch: p[3], mobile: p[4] }, req.batch.id)); }
    catch (e) { errors.push(`Line ${i + 1}: ${e.message}`); }
  }
  res.json({ created, errors });
}));
A.get('/students/:id', wrap((req, res) => {
  const u = db.prepare("SELECT id, name, usn, email, branch, mobile, active, batch_id, paste_blocks, undertaking_at, undertaking_name, undertaking_ip, created_at FROM users WHERE id = ? AND role = 'student'").get(Number(req.params.id));
  if (!u) return bad(res, 'Not found', 404);
  const cid = (getBatch(u.batch_id) || req.batch).course_id;
  const days = db.prepare(`SELECT d.day, d.title,
    (SELECT COALESCE(SUM(s.score),0) FROM challenge_subs s JOIN challenges c ON c.id = s.challenge_id WHERE s.user_id = ? AND c.day = d.day) AS coding,
    (SELECT COALESCE(SUM(marks),0) FROM challenges WHERE course_id = d.course_id AND day = d.day) AS coding_max,
    (SELECT score FROM quiz_subs WHERE user_id = ? AND day = d.day) AS quiz,
    (SELECT COALESCE(SUM(marks),0) FROM questions WHERE course_id = d.course_id AND day = d.day) AS quiz_max
    FROM course_days d WHERE d.course_id = ? ORDER BY d.day`).all(u.id, u.id, cid);
  const projects = db.prepare('SELECT * FROM projects WHERE user_id = ?').all(u.id);
  const assignments = db.prepare(`SELECT a.id, a.title, a.day, a.marks AS max, s.submitted_at, s.late, s.marks, s.link FROM assignments a LEFT JOIN assignment_subs s ON s.assignment_id = a.id AND s.user_id = ? WHERE a.course_id = ? ORDER BY a.day, a.id`).all(u.id, cid);
  const row = u.batch_id ? scores(u.batch_id).rows.find(r => r.id === u.id) || {} : {};
  const fin = db.prepare('SELECT score, max FROM quiz_subs WHERE user_id = ? AND day = ?').get(u.id, FD) || null;
  res.json({ user: u, final: fin, finalMax: finalQs(cid).reduce((a, x) => a + x.marks, 0), days, projects, assignments, streak: streakInfo(u.id), restoresLeft: restoresLeft(u.id), canRestore: restoresLeft(u.id) > 0 && missedDays(u.id).length > 0, xp: row.xp, level: row.level, rank: row.rank, total: row.total, chats: db.prepare("SELECT COUNT(*) c FROM chat_messages WHERE user_id = ? AND role = 'student'").get(u.id).c });
}));
A.post('/students/:id/restore-streak', wrap((req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare("SELECT 1 FROM users WHERE id = ? AND role = 'student'").get(id)) return bad(res, 'Not found', 404);
  try { res.json(restoreStreak(id)); } catch (e) { bad(res, e.message); }
}));
A.post('/students/:id/reset-password', wrap(async (req, res) => {
  const pw = STUDENT_PASSWORD;
  const r = db.prepare("UPDATE users SET pass_hash = ?, must_change = 0 WHERE id = ? AND role = 'student'").run(await hashPasswordAsync(pw), Number(req.params.id));
  r.changes ? res.json({ password: pw }) : bad(res, 'Not found', 404);
}));
A.post('/students/:id/active', wrap((req, res) => {
  db.prepare("UPDATE users SET active = ? WHERE id = ? AND role = 'student'").run(req.body.active ? 1 : 0, Number(req.params.id));
  res.json({ ok: true });
}));
A.delete('/students/:id', wrap((req, res) => {
  db.prepare("DELETE FROM users WHERE id = ? AND role = 'student'").run(Number(req.params.id));
  res.json({ ok: true });
}));
A.get('/final', wrap((req, res) => {
  const qs = finalQs(req.batch.course_id), max = qs.reduce((a, x) => a + x.marks, 0);
  const b = req.batch;
  const students = db.prepare("SELECT id, name, usn, branch FROM users WHERE role = 'student' AND approved = 1 AND batch_id = ? ORDER BY name").all(b.id).map(u => {
    const s = db.prepare('SELECT score, max, submitted_at FROM quiz_subs WHERE user_id = ? AND day = ?').get(u.id, FD);
    const st = db.prepare('SELECT started_at FROM final_starts WHERE user_id = ?').get(u.id);
    return { ...u, score: s ? s.score : null, submitted_at: s ? s.submitted_at : null, started: !!st };
  });
  res.json({ open: finalOpen(b), manualOpen: !!b.final_open, minutes: finalMinutes(), title: finalTitle(), warn: finalWarn(), start: String(b.final_start || ''), count: qs.length, max, students,
    questions: qs.map(x => ({ id: x.id, text: x.text, options: JSON.parse(x.options), answer: x.answer, marks: x.marks })) });
}));
A.post('/final', wrap((req, res) => {
  if (req.body.open !== undefined) {
    db.prepare('UPDATE batches SET final_open = ? WHERE id = ?').run(req.body.open ? 1 : 0, req.batch.id);
    if (!req.body.open) db.prepare("UPDATE batches SET final_start = '' WHERE id = ?").run(req.batch.id); // closing also cancels a scheduled start
  }
  if (req.body.title !== undefined) setSetting('final_title', String(req.body.title).trim().slice(0, 80));
  if (req.body.warn !== undefined) setSetting('final_warn', Math.max(0, Math.min(60, Math.floor(Number(req.body.warn)) || 0)));
  if (req.body.start !== undefined) {
    const v = String(req.body.start || '');
    if (v && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return bad(res, 'Start time must look like 2026-12-30T10:00');
    db.prepare('UPDATE batches SET final_start = ? WHERE id = ?').run(v, req.batch.id);
  }
  if (req.body.minutes !== undefined) setSetting('final_minutes', Math.max(5, Math.min(240, Math.floor(Number(req.body.minutes)) || 30)));
  res.json({ ok: true });
}));
A.get('/final/results.csv', wrap((req, res) => {
  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = db.prepare("SELECT u.name, u.usn, u.branch, u.email, s.score, s.max, s.submitted_at FROM users u LEFT JOIN quiz_subs s ON s.user_id = u.id AND s.day = ? WHERE u.role = 'student' AND u.batch_id = ? ORDER BY s.score DESC, u.name").all(FD, req.batch.id);
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="final-test-results.csv"' });
  res.send(['Name,USN,Branch,Email,Score,Out of,Percent,Submitted at', ...rows.map(r => [r.name, r.usn, r.branch, r.email, r.score ?? 'Not taken', r.max ?? '', r.max ? Math.round(r.score * 1000 / r.max) / 10 : '', r.submitted_at || ''].map(esc).join(','))].join('\n'));
}));
A.post('/students/:id/reset-quiz', wrap((req, res) => {
  if (Number(req.body.day) === FD) db.prepare('DELETE FROM final_starts WHERE user_id = ?').run(Number(req.params.id));
  db.prepare('DELETE FROM quiz_subs WHERE user_id = ? AND day = ?').run(Number(req.params.id), Number(req.body.day));
  res.json({ ok: true });
}));

// content: questions
const parseQuestion = (b, c) => {
  const options = (b.options || []).map(o => String(o).trim()).filter(Boolean);
  const day = Number(b.day), answer = Number(b.answer), marks = Number(b.marks) || 2;
  if (!String(b.text || '').trim() || options.length < 2 || !(answer >= 0 && answer < options.length) || !(day === D.FINAL_DAY || (day >= 1 && day <= c.duration))) throw new Error('Check the day, question, options and correct answer');
  return [day, String(b.text).trim(), JSON.stringify(options), answer, marks];
};
A.get('/questions', wrap((req, res) => res.json(db.prepare('SELECT * FROM questions WHERE course_id = ? ORDER BY day, id').all(req.course.id).map(q => ({ ...q, options: JSON.parse(q.options) })))));
A.post('/questions', wrap((req, res) => {
  try { const r = db.prepare('INSERT INTO questions (day, text, options, answer, marks, course_id) VALUES (?,?,?,?,?,?)').run(...parseQuestion(req.body, req.course), req.course.id); res.json({ id: r.lastInsertRowid }); }
  catch (e) { bad(res, e.message); }
}));
A.put('/questions/:id', wrap((req, res) => {
  try { db.prepare('UPDATE questions SET day=?, text=?, options=?, answer=?, marks=? WHERE id=?').run(...parseQuestion(req.body, req.course), Number(req.params.id)); res.json({ ok: true }); }
  catch (e) { bad(res, e.message); }
}));
A.delete('/questions/:id', wrap((req, res) => { db.prepare('DELETE FROM questions WHERE id = ?').run(Number(req.params.id)); res.json({ ok: true }); }));

// content: coding challenges
const parseChallenge = (b, c) => {
  const day = Number(b.day), marks = Number(b.marks) || 10;
  const lang = b.lang === 'javascript' ? 'javascript' : 'python';
  const tests = (b.tests || []).filter(t => Array.isArray(t) && String(t[0]).trim() && String(t[1]).trim()).map(t => [String(t[0]).trim(), String(t[1]).trim(), ...(t[2] ? [String(t[2]).trim()] : [])]);
  if (!String(b.title || '').trim() || !tests.length || !(day >= 1 && day <= c.duration)) throw new Error('Check the day, title and at least one test');
  return [day, String(b.title).trim(), String(b.prompt || ''), lang, String(b.starter || ''), JSON.stringify(tests), marks];
};
A.get('/challenges', wrap((req, res) => res.json(db.prepare('SELECT * FROM challenges WHERE course_id = ? ORDER BY day, id').all(req.course.id).map(c => ({ ...c, tests: JSON.parse(c.tests) })))));
A.post('/challenges', wrap((req, res) => {
  try { const r = db.prepare('INSERT INTO challenges (day, title, prompt, lang, starter, tests, marks, course_id) VALUES (?,?,?,?,?,?,?,?)').run(...parseChallenge(req.body, req.course), req.course.id); res.json({ id: r.lastInsertRowid }); }
  catch (e) { bad(res, e.message); }
}));
A.put('/challenges/:id', wrap((req, res) => {
  try { db.prepare('UPDATE challenges SET day=?, title=?, prompt=?, lang=?, starter=?, tests=?, marks=? WHERE id=?').run(...parseChallenge(req.body, req.course), Number(req.params.id)); res.json({ ok: true }); }
  catch (e) { bad(res, e.message); }
}));
A.delete('/challenges/:id', wrap((req, res) => { db.prepare('DELETE FROM challenges WHERE id = ?').run(Number(req.params.id)); res.json({ ok: true }); }));

// projects review
A.get('/projects', wrap((req, res) => {
  const rows = db.prepare(`SELECT p.*, u.name, u.usn, u.branch FROM projects p JOIN users u ON u.id = p.user_id WHERE u.batch_id = ? ORDER BY (p.marks IS NOT NULL), p.submitted_at DESC`).all(req.batch.id);
  const ms = milestonesFor(req.batch.course_id);
  res.json(rows.map(r => ({ ...r, milestone_title: (ms.find(m => m.id === r.milestone) || {}).title, max: (ms.find(m => m.id === r.milestone) || {}).max })));
}));
A.post('/projects/:uid/:m/grade', wrap((req, res) => {
  const m = milestones.find(x => x.id === Number(req.params.m));
  if (!m) return bad(res, 'No such project', 404);
  const marks = Number(req.body.marks);
  if (!Number.isFinite(marks) || marks < 0 || marks > m.max) return bad(res, `Marks must be between 0 and ${m.max}`);
  const r = db.prepare("UPDATE projects SET marks = ?, feedback = ?, graded_at = datetime('now') WHERE user_id = ? AND milestone = ?")
    .run(Math.round(marks), String(req.body.feedback || '').slice(0, 1000), Number(req.params.uid), m.id);
  r.changes ? res.json({ ok: true }) : bad(res, 'Not found', 404);
}));
A.post('/projects/:uid/:m/reopen', wrap((req, res) => {
  db.prepare('UPDATE projects SET marks = NULL, graded_at = NULL WHERE user_id = ? AND milestone = ?').run(Number(req.params.uid), Number(req.params.m));
  res.json({ ok: true });
}));

// report + share links
A.get('/report.csv', wrap((req, res) => {
  const sc = scores(req.batch.id);
  const esc = v => { let t = String(v ?? ''); if (/^[=+\-@]/.test(t)) t = "'" + t; return `"${t.replace(/"/g, '""')}"`; };
  const head = ['Rank', 'Name', 'USN', 'Branch', 'Email', 'Undertaking signed', 'Coding', 'Quizzes', 'Assignments', 'Projects', 'Total', 'Percent', 'Current streak', 'Longest streak', 'Active days', 'Last active'];
  const lines = [head.map(esc).join(',')].concat(sc.rows.map(r =>
    [r.rank, r.name, r.usn, r.branch, r.email, r.undertaking_at ? 'Yes' : 'No', r.coding, r.quiz, r.assign, r.project, r.total, r.pct, r.streak, r.longest, r.activeDays, r.lastActive || ''].map(esc).join(',')));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="workshop-scoreboard.csv"');
  res.send('﻿' + lines.join('\r\n'));
}));
A.get('/report.html', wrap((req, res) => res.type('html').send(renderReport({ shared: false, batchId: req.batch.id }))));
A.get('/share', wrap((req, res) => res.json(db.prepare('SELECT * FROM share_tokens ORDER BY created_at DESC').all())));
A.post('/share', wrap((req, res) => {
  const token = crypto.randomBytes(16).toString('hex');
  db.prepare('INSERT INTO share_tokens (token, label, batch_id) VALUES (?, ?, ?)').run(token, String(req.body.label || 'Management report').slice(0, 100), req.batch.id);
  res.json({ token });
}));
A.delete('/share/:token', wrap((req, res) => { db.prepare('UPDATE share_tokens SET revoked = 1 WHERE token = ?').run(req.params.token); res.json({ ok: true }); }));

// ---------- admin: assignments ----------
const parseAssignment = (b, c) => {
  const day = Number(b.day), marks = Number(b.marks) || 20, kind = b.kind === 'text' ? 'text' : 'link';
  const due = String(b.due_date || '').trim();
  if (!String(b.title || '').trim() || !(day >= 1 && day <= c.duration)) throw new Error('Check the day and title');
  if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) throw new Error('Due date must look like 2026-12-20');
  return [day, String(b.title).trim().slice(0, 150), String(b.description || '').slice(0, 3000), due || null, Math.max(1, Math.min(200, marks)), kind];
};
A.get('/assignments', wrap((req, res) => res.json(db.prepare(`SELECT a.*, (SELECT COUNT(*) FROM assignment_subs s JOIN users u ON u.id = s.user_id WHERE s.assignment_id = a.id AND u.batch_id = ?) AS submitted,
  (SELECT COUNT(*) FROM assignment_subs s JOIN users u ON u.id = s.user_id WHERE s.assignment_id = a.id AND s.marks IS NULL AND u.batch_id = ?) AS pending FROM assignments a WHERE a.course_id = ? ORDER BY a.day, a.id`)
  .all(req.batch.id, req.batch.id, req.batch.course_id).map(a => ({ ...a, due_date: dueOf(a.id, req.batch.id) })))));
const setDue = (bid, aid, due) => db.prepare('INSERT INTO batch_due VALUES (?,?,?) ON CONFLICT(batch_id, assignment_id) DO UPDATE SET due_date = excluded.due_date').run(bid, aid, due);
A.post('/assignments', wrap((req, res) => {
  try {
    const cid = req.batch.course_id, v = parseAssignment(req.body, getCourse(cid));
    const id = Number(db.prepare('INSERT INTO assignments (day, title, description, due_date, marks, kind, course_id) VALUES (?,?,?,?,?,?,?)').run(...v, cid).lastInsertRowid);
    // the typed deadline is for this batch; other batches of the course get the day after their class
    db.prepare('SELECT c.batch_id, c.class_date FROM batch_classes c JOIN batches b ON b.id = c.batch_id WHERE c.day = ? AND b.course_id = ?').all(v[0], cid).forEach(c => setDue(c.batch_id, id, c.class_date ? addDays(c.class_date, 1) : null));
    setDue(req.batch.id, id, v[3]);
    res.json({ id });
  } catch (e) { bad(res, e.message); }
}));
A.put('/assignments/:id', wrap((req, res) => {
  try {
    const [day, title, description, due, marks, kind] = parseAssignment(req.body, getCourse(req.batch.course_id)), id = Number(req.params.id);
    const r = db.prepare('UPDATE assignments SET day=?, title=?, description=?, marks=?, kind=? WHERE id=?').run(day, title, description, marks, kind, id);
    if (r.changes) setDue(req.batch.id, id, due);
    res.json({ ok: true });
  } catch (e) { bad(res, e.message); }
}));
A.delete('/assignments/:id', wrap((req, res) => { db.prepare('DELETE FROM assignments WHERE id = ?').run(Number(req.params.id)); res.json({ ok: true }); }));
A.get('/assignment-subs', wrap((req, res) => res.json(db.prepare(`SELECT s.*, u.name, u.usn, u.branch, a.title, a.day, a.marks AS max, a.kind, d.due_date
  FROM assignment_subs s JOIN users u ON u.id = s.user_id JOIN assignments a ON a.id = s.assignment_id LEFT JOIN batch_due d ON d.assignment_id = a.id AND d.batch_id = u.batch_id
  WHERE u.batch_id = ? ORDER BY (s.marks IS NOT NULL), s.submitted_at DESC`).all(req.batch.id))));
A.post('/assignment-subs/:uid/:aid/grade', wrap((req, res) => {
  const a = db.prepare('SELECT marks FROM assignments WHERE id = ?').get(Number(req.params.aid));
  if (!a) return bad(res, 'No such assignment', 404);
  const marks = Number(req.body.marks);
  if (!Number.isFinite(marks) || marks < 0 || marks > a.marks) return bad(res, `Marks must be between 0 and ${a.marks}`);
  const r = db.prepare("UPDATE assignment_subs SET marks = ?, feedback = ?, graded_at = datetime('now') WHERE user_id = ? AND assignment_id = ?")
    .run(Math.round(marks), String(req.body.feedback || '').slice(0, 1000), Number(req.params.uid), Number(req.params.aid));
  r.changes ? res.json({ ok: true }) : bad(res, 'Not found', 404);
}));
A.post('/assignment-subs/:uid/:aid/reopen', wrap((req, res) => {
  db.prepare('UPDATE assignment_subs SET marks = NULL, graded_at = NULL WHERE user_id = ? AND assignment_id = ?').run(Number(req.params.uid), Number(req.params.aid));
  res.json({ ok: true });
}));

// ---------- admin: schedule ----------
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v), isTime = v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
A.get('/schedule', wrap((req, res) => res.json({
  classes: db.prepare('SELECT c.*, d.title FROM batch_classes c JOIN course_days d ON d.day = c.day AND d.course_id = ? WHERE c.batch_id = ? ORDER BY c.day').all(req.batch.course_id, req.batch.id),
  officeHours: db.prepare('SELECT * FROM office_hours ORDER BY weekday, start_time').all(),
  holidays: holidaysOf(req.batch.id),
  auto_release: !!req.batch.auto_release, manual_day: Number(req.batch.unlocked_day), unlocked: unlockedDay(req.batch), start_date: req.batch.start_date, batch_name: req.batch.name,
})));
A.put('/classes/:day', wrap((req, res) => {
  const b = req.body;
  if (b.class_date && !isDate(b.class_date)) return bad(res, 'Date must look like 2026-12-17');
  if (!isTime(b.start_time) || !isTime(b.end_time) || toMin(b.end_time) <= toMin(b.start_time)) return bad(res, 'Check the start and end time (24-hour, like 10:00 and 16:00)');
  const t = (v, n) => String(v || '').trim().slice(0, n);
  const r = db.prepare('UPDATE batch_classes SET class_date=?, start_time=?, end_time=?, mode=?, venue=?, trainer=?, notes=?, materials=? WHERE day=? AND batch_id=?')
    .run(b.class_date || null, b.start_time, b.end_time, b.mode === 'Online' ? 'Online' : 'Offline', t(b.venue, 200), t(b.trainer, 100), t(b.notes, 500), t(b.materials, 500), Number(req.params.day), req.batch.id);
  r.changes ? res.json({ ok: true }) : bad(res, 'No such day', 404);
}));
A.post('/holidays', wrap((req, res) => {
  const date = String(req.body.date || '');
  if (!isDate(date)) return bad(res, 'Pick the holiday date');
  if (holidaysOf(req.batch.id).includes(date)) return bad(res, 'That date is already a holiday');
  try { res.json(addHoliday(req.batch, date)); } catch (e) { bad(res, e.message); }
}));
A.delete('/holidays/:date', wrap((req, res) => {
  try { res.json(removeHoliday(req.batch, req.params.date)); } catch (e) { bad(res, e.message); }
}));
A.post('/classes/generate', wrap((req, res) => {
  const start = String(req.body.start_date || '');
  if (!isDate(start)) return bad(res, 'Pick a start date');
  const n = getCourse(req.batch.course_id).duration, off = new Set(holidaysOf(req.batch.id));
  const dates = generateClassDates(start, req.body.skip_sundays !== false, n + off.size).filter(d => !off.has(d)).slice(0, n);
  const up = db.prepare('UPDATE batch_classes SET class_date = ? WHERE day = ? AND batch_id = ?');
  dates.forEach((d, i) => up.run(d, i + 1, req.batch.id));
  db.prepare('UPDATE batches SET start_date = ? WHERE id = ?').run(start, req.batch.id);
  res.json({ ok: true, dates });
}));
const parseOH = b => {
  const wd = Number(b.weekday);
  if (!(wd >= 0 && wd <= 6) || !isTime(b.start_time) || !isTime(b.end_time) || toMin(b.end_time) <= toMin(b.start_time)) throw new Error('Check the weekday and the times (24-hour)');
  const t = (v, n) => String(v || '').trim().slice(0, n);
  return [wd, b.start_time, b.end_time, t(b.trainer, 100), t(b.topic, 150), b.mode === 'Online' ? 'Online' : 'Offline'];
};
A.post('/office-hours', wrap((req, res) => {
  try { const r = db.prepare('INSERT INTO office_hours (weekday, start_time, end_time, trainer, topic, mode) VALUES (?,?,?,?,?,?)').run(...parseOH(req.body)); res.json({ id: Number(r.lastInsertRowid) }); }
  catch (e) { bad(res, e.message); }
}));
A.put('/office-hours/:id', wrap((req, res) => {
  try { db.prepare('UPDATE office_hours SET weekday=?, start_time=?, end_time=?, trainer=?, topic=?, mode=? WHERE id=?').run(...parseOH(req.body), Number(req.params.id)); res.json({ ok: true }); }
  catch (e) { bad(res, e.message); }
}));
A.delete('/office-hours/:id', wrap((req, res) => { db.prepare('DELETE FROM office_hours WHERE id = ?').run(Number(req.params.id)); res.json({ ok: true }); }));

// ---------- admin: announcements and doubts ----------
A.get('/announcements', wrap((req, res) => res.json(newsFor(req.batch.id, 50))));
A.post('/announcements', wrap((req, res) => {
  const text = String(req.body.text || '').trim().slice(0, 400);
  if (!text) return bad(res, 'Write the announcement first');
  db.prepare('INSERT INTO announcements (text, batch_id) VALUES (?, ?)').run(text, req.body.all ? null : req.batch.id);
  res.json({ ok: true });
}));
A.delete('/announcements/:id', wrap((req, res) => { db.prepare('DELETE FROM announcements WHERE id = ?').run(Number(req.params.id)); res.json({ ok: true }); }));

function openDoubts(batchId) {
  return db.prepare(`SELECT m.id, m.user_id, m.content, m.created_at, u.name, u.usn FROM chat_messages m JOIN users u ON u.id = m.user_id
    WHERE u.batch_id = ? AND m.doubt = 1 AND m.role = 'student' AND NOT EXISTS (SELECT 1 FROM chat_messages t WHERE t.user_id = m.user_id AND t.role = 'trainer' AND t.id > m.id) ORDER BY m.id`).all(batchId);
}
A.get('/doubts/notify', wrap((req, res) => {
  const open = openDoubts(req.batch.id);
  res.json({ count: open.length, items: open.slice(-10).reverse().map(d => ({ id: d.id, name: d.name, text: d.content.slice(0, 120), created_at: d.created_at })) });
}));
A.get('/doubts', wrap((req, res) => {
  const open = openDoubts(req.batch.id).map(d => ({ ...d, context: db.prepare('SELECT role, content FROM chat_messages WHERE user_id = ? AND id < ? ORDER BY id DESC LIMIT 4').all(d.user_id, d.id).reverse() }));
  const answered = db.prepare(`SELECT t.id, t.user_id, t.content AS reply, t.created_at, u.name,
    (SELECT content FROM chat_messages m WHERE m.user_id = t.user_id AND m.doubt = 1 AND m.role = 'student' AND m.id < t.id ORDER BY m.id DESC LIMIT 1) AS question
    FROM chat_messages t JOIN users u ON u.id = t.user_id WHERE t.role = 'trainer' AND u.batch_id = ? ORDER BY t.id DESC LIMIT 20`).all(req.batch.id);
  res.json({ open, answered });
}));
A.post('/doubts/:id/reply', wrap((req, res) => {
  const d = db.prepare("SELECT user_id FROM chat_messages WHERE id = ? AND role = 'student'").get(Number(req.params.id));
  const text = String(req.body.text || '').trim().slice(0, 3000);
  if (!d) return bad(res, 'Not found', 404);
  if (!text) return bad(res, 'Write a reply first');
  db.prepare("INSERT INTO chat_messages (user_id, role, content, source) VALUES (?, 'trainer', ?, 'trainer')").run(d.user_id, text);
  res.json({ ok: true });
}));
A.get('/chats/:uid', wrap((req, res) => res.json(db.prepare('SELECT id, role, content, source, doubt, created_at FROM chat_messages WHERE user_id = ? ORDER BY id DESC LIMIT 100').all(Number(req.params.uid)).reverse())));

app.use('/api/admin', A);

// public, read-only management report (needs the secret link)
app.get('/r/:token', wrap((req, res) => {
  const t = db.prepare('SELECT * FROM share_tokens WHERE token = ? AND revoked = 0').get(req.params.token);
  if (!t) return res.status(404).type('html').send('<p style="font-family:sans-serif;padding:40px">This report link is not valid or has been withdrawn.</p>');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.type('html').send(renderReport({ shared: true, batchId: t.batch_id }));
}));

// ---------- static files ----------
// Pyodide is big (~15 MB). Serve a gzip copy that is made once, so 100 students do not each cost CPU.
const PY_DIR = path.join(__dirname, 'node_modules', 'pyodide');
const GZ_DIR = path.join(DATA_DIR, 'gz');
fs.mkdirSync(GZ_DIR, { recursive: true });
const MIME = { '.wasm': 'application/wasm', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.zip': 'application/zip' };
const gzJobs = new Map();
function gzFor(file) {
  const out = path.join(GZ_DIR, file.replace(/[^\w.-]/g, '_') + '.gz');
  if (fs.existsSync(out) && fs.statSync(out).mtimeMs >= fs.statSync(path.join(PY_DIR, file)).mtimeMs) return Promise.resolve(out);
  if (!gzJobs.has(out)) gzJobs.set(out, new Promise((ok, no) => {
    zlib.gzip(fs.readFileSync(path.join(PY_DIR, file)), { level: 6 }, (e, buf) => { if (e) return no(e); fs.writeFileSync(out + '.tmp', buf); fs.renameSync(out + '.tmp', out); gzJobs.delete(out); ok(out); });
  }));
  return gzJobs.get(out);
}
app.use('/pyodide', (req, res, next) => {
  const file = decodeURIComponent(req.path).replace(/^\/+/, '');
  const ext = path.extname(file);
  if (!MIME[ext] || file.includes('..') || file.includes('/') || !req.acceptsEncodings('gzip') || !fs.existsSync(path.join(PY_DIR, file))) return next();
  gzFor(file).then(out => {
    res.set({ 'Content-Type': MIME[ext], 'Content-Encoding': 'gzip', 'Cache-Control': 'public, max-age=604800', Vary: 'Accept-Encoding' });
    res.sendFile(out, { headers: {} }, () => {});
  }).catch(() => next());
});
app.use('/pyodide', express.static(PY_DIR, { maxAge: '7d' }));
app.use('/vendor/three', express.static(path.join(__dirname, 'node_modules', 'three', 'build'), { maxAge: '7d' }));
app.use(compression());
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '5m', etag: true }));
app.use((req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.listen(PORT, () => console.log(`Neuronix workshop portal running on http://localhost:${PORT}`));
