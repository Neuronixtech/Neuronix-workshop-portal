const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const D = require('./db');
const { db, hashPasswordAsync, verifyPasswordAsync, getSetting, setSetting, maxScores, studentScores, milestones, undertaking, DATA_DIR,
  todayIST, istNow, addDays, toMin, generateClassDates, unlockedDay, streakInfo, touch, levelFor, badgesFor } = D;
const { answer: botAnswer, hasAI } = require('./bot');
const zlib = require('zlib');
const compression = require('compression');
const { renderReport } = require('./report');

const PORT = process.env.PORT || 3000;
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '300kb' }));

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
let scoreCache = null;
const scores = () => {
  if (!scoreCache || Date.now() - scoreCache.t > 5000) scoreCache = { t: Date.now(), v: studentScores({ engagement: true }) };
  return scoreCache.v;
};
app.use((req, res, next) => { if (req.method !== 'GET') res.on('finish', () => { scoreCache = null; }); next(); });
const bad = (res, msg, code = 400) => res.status(code).json({ error: msg });
const needLogin = (req, res, next) => (req.user ? next() : bad(res, 'Please log in', 401));
const needAdmin = (req, res, next) => (req.user && req.user.role === 'admin' ? next() : bad(res, 'Admin only', 403));
function needStudent(req, res, next) {
  if (!req.user) return bad(res, 'Please log in', 401);
  if (req.user.role !== 'student') return bad(res, 'Students only', 403);
  if (!req.user.approved) return bad(res, 'pending', 403);
  if (req.user.must_change) return bad(res, 'password', 403);
  if (!req.user.undertaking_at) return bad(res, 'undertaking', 403);
  next();
}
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
// Student self-registration: creates the account as "pending"; an admin must approve it before the student can use the portal.
const regAttempts = new Map();
app.post('/api/register', wrap(async (req, res) => {
  const now = Date.now();
  const hits = (regAttempts.get(req.ip) || []).filter(t => now - t < 60 * 60 * 1000);
  if (hits.length >= 10) return bad(res, 'Too many registrations from this network. Try again later.', 429);
  const clip = (v, n) => String(v || '').trim().slice(0, n);
  const name = clip(req.body.name, 100), email = clip(req.body.email, 150).toLowerCase();
  const password = String(req.body.password || '');
  if (!name) return bad(res, 'Please enter your full name');
  if (!/^\S+@\S+\.\S+$/.test(email)) return bad(res, 'Please enter a valid email');
  if (password.length < 8) return bad(res, 'Password must be at least 8 characters');
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) return bad(res, 'This email is already registered. Try logging in.');
  hits.push(now); regAttempts.set(req.ip, hits);
  db.prepare("INSERT INTO users (role, name, usn, email, branch, mobile, pass_hash, must_change, approved) VALUES ('student', ?, ?, ?, ?, ?, ?, 0, 0)")
    .run(name, clip(req.body.usn, 30), email, clip(req.body.branch, 60), clip(req.body.mobile, 20), await hashPasswordAsync(password));
  res.json({ ok: true });
}));
app.post('/api/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'nxs=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
  res.json({ ok: true });
});
app.get('/api/me', needLogin, wrap((req, res) => {
  res.json({
    user: publicUser(req.user),
    settings: {
      unlocked_day: unlockedDay(),
      start_date: getSetting('start_date'),
      workshop_name: getSetting('workshop_name'),
      college: getSetting('college'),
    },
    milestones,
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
app.get('/api/undertaking', needLogin, (req, res) => res.json({ text: undertaking, accepted_at: req.user.undertaking_at }));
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
function nextClass() {
  const n = istNow();
  const rows = db.prepare('SELECT * FROM classes WHERE class_date >= ? ORDER BY class_date, day LIMIT 2').all(n.date);
  const c = rows.find(x => x.class_date > n.date || toMin(x.end_time) > n.minutes);
  return c ? { ...c, today: c.class_date === n.date, live: c.class_date === n.date && toMin(c.start_time) <= n.minutes, label: prettyDate(c.class_date) } : null;
}
function availability() {
  const n = istNow();
  const oh = db.prepare('SELECT * FROM office_hours ORDER BY weekday, start_time').all();
  const cls = db.prepare('SELECT * FROM classes WHERE class_date = ?').get(n.date);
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
    const c = db.prepare('SELECT * FROM classes WHERE class_date = ?').get(date);
    if (c) cands.push({ start: c.start_time, end: c.end_time, topic: 'Live class: Day ' + c.day });
    const f = cands.filter(x => i > 0 || toMin(x.start) > n.minutes).sort((a, b) => toMin(a.start) - toMin(b.start))[0];
    if (f) next = { ...f, date, label: `${i === 0 ? 'Today' : prettyDate(date)} ${f.start} to ${f.end} IST` };
  }
  return { now, next, slots: oh, nowIST: { minutes: n.minutes, weekday: n.weekday, date: n.date } };
}
function missionFor(userId, u) {
  for (let d = u; d >= 1; d--) {
    const unsolved = db.prepare(`SELECT COUNT(*) c FROM challenges c WHERE c.day = ? AND NOT EXISTS
      (SELECT 1 FROM challenge_subs s WHERE s.challenge_id = c.id AND s.user_id = ? AND s.total > 0 AND s.passed = s.total)`).get(d, userId).c;
    if (unsolved) return { text: `Solve ${unsolved} coding challenge${unsolved > 1 ? 's' : ''} on Day ${d}`, route: `#/day/${d}/code`, day: d };
    const hasQ = db.prepare('SELECT COUNT(*) c FROM questions WHERE day = ?').get(d).c;
    if (hasQ && !db.prepare('SELECT 1 FROM quiz_subs WHERE user_id = ? AND day = ?').get(userId, d))
      return { text: `Take the Day ${d} quiz`, route: `#/day/${d}/quiz`, day: d };
  }
  const a = db.prepare(`SELECT a.* FROM assignments a WHERE a.day <= ? AND NOT EXISTS
    (SELECT 1 FROM assignment_subs s WHERE s.assignment_id = a.id AND s.user_id = ?) ORDER BY a.due_date LIMIT 1`).get(u, userId);
  if (a) return { text: `Submit assignment: ${a.title}`, route: '#/assignments' };
  return { text: 'You are all caught up! Revise a lesson or ask Nex a question.', route: '#/chat' };
}
function pendingAssignments(userId, u) {
  return db.prepare(`SELECT a.id, a.day, a.title, a.due_date FROM assignments a WHERE a.day <= ? AND NOT EXISTS
    (SELECT 1 FROM assignment_subs s WHERE s.assignment_id = a.id AND s.user_id = ?) ORDER BY (a.due_date IS NULL), a.due_date`).all(u, userId);
}

app.get('/api/dashboard', needStudent, wrap((req, res) => {
  const sc = scores();
  const me = sc.rows.find(r => r.id === req.user.id);
  const days = db.prepare(`SELECT d.day, d.track, d.title, d.summary, c.class_date, c.start_time, c.end_time FROM days d LEFT JOIN classes c ON c.day = d.day ORDER BY d.day`).all();
  const ch = db.prepare('SELECT day, COUNT(*) n FROM challenges GROUP BY day').all();
  const solved = db.prepare(`SELECT c.day, COUNT(*) n FROM challenge_subs s JOIN challenges c ON c.id = s.challenge_id
    WHERE s.user_id = ? AND s.total > 0 AND s.passed = s.total GROUP BY c.day`).all(req.user.id);
  const qz = db.prepare('SELECT day, score, max FROM quiz_subs WHERE user_id = ?').all(req.user.id);
  const hasQ = db.prepare('SELECT day, COUNT(*) n FROM questions GROUP BY day').all();
  const u = unlockedDay();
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
  const badges = badgesFor(req.user.id, streak, me.rank, me.total);
  const pend = pendingAssignments(req.user.id, u);
  res.json({
    me: { coding: me.coding, quiz: me.quiz, assign: me.assign, project: me.project, total: me.total, pct: me.pct, rank: me.rank, xp: me.xp },
    level: levelFor(me.xp), streak, badges,
    students: sc.rows.length, maxSoFar: sc.maxSoFar, maxAll: sc.maxAll, unlocked: u, days, projects: prj,
    announcements: db.prepare('SELECT id, text, created_at FROM announcements ORDER BY id DESC LIMIT 4').all(),
    nextClass: nextClass(), availability: availability(), mission: missionFor(req.user.id, u),
    pendingAssignments: pend.slice(0, 5), pendingCount: pend.length,
    start_date: getSetting('start_date'), ai: hasAI(),
  });
}));

app.get('/api/schedule', needStudent, wrap((req, res) => {
  const n = istNow(), u = unlockedDay();
  const rows = db.prepare(`SELECT c.*, d.title, d.track, d.summary FROM classes c JOIN days d ON d.day = c.day ORDER BY c.day`).all().map(c => ({
    ...c, label: c.class_date ? prettyDate(c.class_date) : '',
    state: !c.class_date ? 'upcoming' : c.class_date < n.date || (c.class_date === n.date && toMin(c.end_time) <= n.minutes) ? 'done' : c.class_date === n.date ? 'today' : 'upcoming',
    open: c.day <= u,
  }));
  res.json({ classes: rows, availability: availability(), nextClass: nextClass(), today: n.date });
}));

app.get('/api/leaderboard', needStudent, wrap((req, res) => {
  const type = req.query.type === 'streak' ? 'streak' : 'marks';
  const sc = scores();
  const list = sc.rows.filter(r => r.active).map(r => ({ id: r.id, name: r.name, branch: r.branch, total: r.total, pct: r.pct, streak: r.streak, longest: r.longest, xp: r.xp, level: r.level }));
  list.sort(type === 'streak' ? (a, b) => b.streak - a.streak || b.longest - a.longest || b.total - a.total : (a, b) => b.total - a.total || b.streak - a.streak);
  const rows = list.map((r, i) => ({ ...r, rank: i + 1, me: r.id === req.user.id }));
  res.json({ type, maxSoFar: sc.maxSoFar, total: rows.length, rows: rows.slice(0, 25).map(({ id, ...r }) => r), me: rows.find(r => r.me) ? (({ id, ...r }) => r)(rows.find(r => r.me)) : null });
}));

// ---------- assignments ----------
app.get('/api/assignments', needStudent, wrap((req, res) => {
  const u = unlockedDay(), today = todayIST();
  const rows = db.prepare('SELECT * FROM assignments WHERE day <= ? ORDER BY day, id').all(u).map(a => {
    const s = db.prepare('SELECT link, content, submitted_at, late, marks, feedback, graded_at FROM assignment_subs WHERE user_id = ? AND assignment_id = ?').get(req.user.id, a.id);
    return { ...a, mine: s || null, overdue: !s && !!a.due_date && a.due_date < today, dueSoon: !s && !!a.due_date && a.due_date >= today && a.due_date <= addDays(today, 1) };
  });
  res.json(rows);
}));
app.post('/api/assignments/:id', needStudent, wrap((req, res) => {
  const a = db.prepare('SELECT * FROM assignments WHERE id = ?').get(Number(req.params.id));
  if (!a) return bad(res, 'No such assignment', 404);
  if (a.day > unlockedDay()) return bad(res, 'Not open yet', 403);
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
  const sc = scores(), me = sc.rows.find(r => r.id === u.id) || { total: 0, pct: 0, rank: 0, xp: 0 };
  const unlocked = unlockedDay();
  return {
    name: u.name, page, total: me.total, pct: me.pct, rank: me.rank, students: sc.rows.length, level: levelFor(me.xp || 0),
    streak: streakInfo(u.id), nextClass: nextClass(), availability: availability(), assignmentsDue: pendingAssignments(u.id, unlocked).slice(0, 5),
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
  const day = db.prepare('SELECT * FROM days WHERE day = ?').get(n);
  if (!day) return bad(res, 'No such day', 404);
  if (n > unlockedDay()) return bad(res, 'This day is not unlocked yet', 403);
  touch(req.user.id);
  const chs = db.prepare('SELECT * FROM challenges WHERE day = ? ORDER BY id').all(n).map(c => {
    const s = db.prepare('SELECT code, passed, total, score, attempts FROM challenge_subs WHERE user_id = ? AND challenge_id = ?').get(req.user.id, c.id);
    return { id: c.id, title: c.title, prompt: c.prompt, lang: c.lang, starter: c.starter, marks: c.marks, tests: JSON.parse(c.tests), mine: s || null };
  });
  const sub = db.prepare('SELECT * FROM quiz_subs WHERE user_id = ? AND day = ?').get(req.user.id, n);
  const qs = db.prepare('SELECT * FROM questions WHERE day = ? ORDER BY id').all(n);
  const mine = sub ? JSON.parse(sub.answers) : null;
  const quiz = {
    submitted: !!sub, score: sub ? sub.score : null, max: sub ? sub.max : qs.reduce((a, x) => a + x.marks, 0),
    questions: qs.map((x, i) => ({
      id: x.id, text: x.text, options: JSON.parse(x.options), marks: x.marks,
      ...(sub ? { answer: x.answer, mine: mine[x.id] ?? null } : {}),
    })),
  };
  res.json({ day: { day: day.day, track: day.track, title: day.title, summary: day.summary, lesson: day.lesson }, challenges: chs, quiz, class: db.prepare('SELECT class_date, start_time, end_time, mode, venue, trainer, notes, materials FROM classes WHERE day = ?').get(n) || null });
}));

app.post('/api/challenges/:id/submit', needStudent, wrap((req, res) => {
  const c = db.prepare('SELECT * FROM challenges WHERE id = ?').get(Number(req.params.id));
  if (!c) return bad(res, 'No such challenge', 404);
  if (c.day > unlockedDay()) return bad(res, 'Not unlocked', 403);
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
  if (n > unlockedDay()) return bad(res, 'Not unlocked', 403);
  if (db.prepare('SELECT 1 FROM quiz_subs WHERE user_id = ? AND day = ?').get(req.user.id, n)) return bad(res, 'You have already submitted this quiz');
  const qs = db.prepare('SELECT * FROM questions WHERE day = ?').all(n);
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
  const u = unlockedDay();
  const mine = db.prepare('SELECT * FROM projects WHERE user_id = ?').all(req.user.id);
  res.json(milestones.map(m => ({ ...m, open: m.day <= u, mine: mine.find(p => p.milestone === m.id) || null })));
}));
app.post('/api/projects/:m', needStudent, wrap((req, res) => {
  const m = milestones.find(x => x.id === Number(req.params.m));
  if (!m) return bad(res, 'No such project', 404);
  if (m.day > unlockedDay()) return bad(res, 'Not open yet', 403);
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
  const sc = scores();
  res.json({
    maxSoFar: sc.maxSoFar, unlocked: sc.unlocked,
    rows: sc.rows.filter(r => r.active).map(r => ({ rank: r.rank, name: r.name, branch: r.branch, total: r.total, pct: r.pct, me: r.id === req.user.id })),
  });
}));

// ---------- final test (quiz questions stored with day = 18) ----------
const FD = D.FINAL_DAY;
const finalMinutes = () => Math.max(5, Math.min(240, Number(getSetting('final_minutes', 30)) || 30));
const finalTitle = () => String(getSetting('final_title', '') || '').trim() || 'Final test';
const finalWarn = () => Math.max(0, Math.min(60, Number(getSetting('final_warn', 5)) || 0));
// scheduled start is entered by the admin as IST local time, e.g. 2026-12-30T10:00
const finalStartMs = () => { const v = String(getSetting('final_start', '') || ''); if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null; const t = new Date(v + ':00+05:30').getTime(); return Number.isNaN(t) ? null : t; };
const finalOpen = () => getSetting('final_open') === '1' || (finalStartMs() !== null && Date.now() >= finalStartMs());
const finalMeta = () => ({ title: finalTitle(), warn: finalWarn(), startsAt: finalStartMs(), now: Date.now() });
const finalQs = () => db.prepare('SELECT * FROM questions WHERE day = ? ORDER BY id').all(FD);
function finalState(userId) {
  const qs = finalQs(), max = qs.reduce((a, x) => a + x.marks, 0);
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
  const out = { ...finalMeta(), open: finalOpen(), minutes: finalMinutes(), count: s.qs.length, max: s.max, submitted: !!s.sub, started: s.started, remaining: s.remaining };
  if (s.sub) { out.score = s.sub.score; out.submitted_at = s.sub.submitted_at; out.questions = finalQuestionsOut(s.qs, true, JSON.parse(s.sub.answers)); }
  res.json(out);
}));
app.post('/api/final/start', needStudent, wrap((req, res) => {
  if (!finalOpen()) return bad(res, 'The final test is not open yet');
  const s = finalState(req.user.id);
  if (!s.qs.length) return bad(res, 'The final test has no questions yet');
  if (s.sub) return bad(res, 'You have already submitted the final test');
  if (!s.started) db.prepare('INSERT OR IGNORE INTO final_starts (user_id) VALUES (?)').run(req.user.id);
  touch(req.user.id);
  const n = finalState(req.user.id);
  res.json({ ...finalMeta(), remaining: n.remaining, minutes: finalMinutes(), max: n.max, questions: finalQuestionsOut(n.qs, false) });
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

// Every student gets the same default password; they must change it at first login (must_change = 1).
const DEFAULT_PASSWORD = 'Neuronix@2026';
function genPassword() { return DEFAULT_PASSWORD; }
async function addStudent({ name, usn, email, branch, mobile }) {
  name = String(name || '').trim(); email = String(email || '').trim().toLowerCase();
  if (!name || !/^\S+@\S+\.\S+$/.test(email)) throw new Error('Name and a valid email are required');
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw new Error('Email already exists: ' + email);
  const pw = genPassword();
  db.prepare("INSERT INTO users (role, name, usn, email, branch, mobile, pass_hash, must_change) VALUES ('student', ?, ?, ?, ?, ?, ?, 1)")
    .run(name, String(usn || '').trim(), email, String(branch || '').trim(), String(mobile || '').trim(), await hashPasswordAsync(pw));
  return { name, usn: String(usn || '').trim(), email, password: pw };
}

A.get('/overview', wrap((req, res) => {
  const sc = scores();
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
    pendingProjects: db.prepare('SELECT COUNT(*) c FROM projects WHERE marks IS NULL').get().c,
    pendingAssignments: db.prepare('SELECT COUNT(*) c FROM assignment_subs WHERE marks IS NULL').get().c,
    openDoubts: openDoubts().length,
    last7: Array.from({ length: 7 }, (_, i) => { const d = addDays(today, i - 6); return { date: d, n: db.prepare('SELECT COUNT(*) c FROM activity WHERE day = ?').get(d).c }; }),
    auto_release: getSetting('auto_release') === '1', manual_day: Number(getSetting('unlocked_day', 1)),
    start_date: getSetting('start_date'), workshop_name: getSetting('workshop_name'), college: getSetting('college'), ai: hasAI(),
    top: students.slice(0, 5),
  });
}));
A.post('/settings', wrap((req, res) => {
  if (req.body.unlocked_day !== undefined) {
    const d = Math.max(1, Math.min(17, Math.floor(Number(req.body.unlocked_day))));
    setSetting('unlocked_day', d);
  }
  if (req.body.auto_release !== undefined) setSetting('auto_release', req.body.auto_release ? 1 : 0);
  ['start_date', 'workshop_name', 'college'].forEach(k => { if (typeof req.body[k] === 'string' && req.body[k].trim()) setSetting(k, req.body[k].trim().slice(0, 200)); });
  res.json({ ok: true });
}));

A.get('/pending', wrap((req, res) => res.json(db.prepare("SELECT id, name, usn, email, branch, mobile, created_at FROM users WHERE role = 'student' AND approved = 0 ORDER BY id").all())));
A.post('/students/:id/approve', wrap((req, res) => {
  const r = db.prepare("UPDATE users SET approved = 1 WHERE id = ? AND role = 'student'").run(Number(req.params.id));
  r.changes ? res.json({ ok: true }) : bad(res, 'Not found', 404);
}));
A.post('/students/:id/reject', wrap((req, res) => {
  db.prepare("DELETE FROM users WHERE id = ? AND role = 'student' AND approved = 0").run(Number(req.params.id));
  res.json({ ok: true });
}));
A.get('/students', wrap((req, res) => res.json(scores().rows)));
A.post('/students', wrap(async (req, res) => {
  try { res.json(await addStudent(req.body)); } catch (e) { bad(res, e.message); }
}));
A.post('/students/bulk', wrap(async (req, res) => {
  const lines = String(req.body.text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const created = [], errors = [];
  for (const [i, l] of lines.entries()) {
    const p = l.split(/\t|,/).map(x => x.trim());
    if (i === 0 && /email/i.test(l) && /name/i.test(l)) continue;
    try { created.push(await addStudent({ name: p[0], usn: p[1], email: p[2], branch: p[3], mobile: p[4] })); }
    catch (e) { errors.push(`Line ${i + 1}: ${e.message}`); }
  }
  res.json({ created, errors });
}));
A.get('/students/:id', wrap((req, res) => {
  const u = db.prepare("SELECT id, name, usn, email, branch, mobile, active, undertaking_at, undertaking_name, undertaking_ip, created_at FROM users WHERE id = ? AND role = 'student'").get(Number(req.params.id));
  if (!u) return bad(res, 'Not found', 404);
  const days = db.prepare(`SELECT d.day, d.title,
    (SELECT COALESCE(SUM(s.score),0) FROM challenge_subs s JOIN challenges c ON c.id = s.challenge_id WHERE s.user_id = ? AND c.day = d.day) AS coding,
    (SELECT COALESCE(SUM(marks),0) FROM challenges WHERE day = d.day) AS coding_max,
    (SELECT score FROM quiz_subs WHERE user_id = ? AND day = d.day) AS quiz,
    (SELECT COALESCE(SUM(marks),0) FROM questions WHERE day = d.day) AS quiz_max
    FROM days d ORDER BY d.day`).all(u.id, u.id);
  const projects = db.prepare('SELECT * FROM projects WHERE user_id = ?').all(u.id);
  const assignments = db.prepare(`SELECT a.id, a.title, a.day, a.marks AS max, s.submitted_at, s.late, s.marks, s.link FROM assignments a LEFT JOIN assignment_subs s ON s.assignment_id = a.id AND s.user_id = ? ORDER BY a.day, a.id`).all(u.id);
  const row = scores().rows.find(r => r.id === u.id) || {};
  const fin = db.prepare('SELECT score, max FROM quiz_subs WHERE user_id = ? AND day = ?').get(u.id, FD) || null;
  res.json({ user: u, final: fin, finalMax: finalQs().reduce((a, x) => a + x.marks, 0), days, projects, assignments, streak: streakInfo(u.id), xp: row.xp, level: row.level, rank: row.rank, total: row.total, chats: db.prepare("SELECT COUNT(*) c FROM chat_messages WHERE user_id = ? AND role = 'student'").get(u.id).c });
}));
A.post('/students/:id/reset-password', wrap(async (req, res) => {
  const pw = genPassword();
  const r = db.prepare("UPDATE users SET pass_hash = ?, must_change = 1 WHERE id = ? AND role = 'student'").run(await hashPasswordAsync(pw), Number(req.params.id));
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
  const qs = finalQs(), max = qs.reduce((a, x) => a + x.marks, 0);
  const students = db.prepare("SELECT id, name, usn, branch FROM users WHERE role = 'student' AND approved = 1 ORDER BY name").all().map(u => {
    const s = db.prepare('SELECT score, max, submitted_at FROM quiz_subs WHERE user_id = ? AND day = ?').get(u.id, FD);
    const st = db.prepare('SELECT started_at FROM final_starts WHERE user_id = ?').get(u.id);
    return { ...u, score: s ? s.score : null, submitted_at: s ? s.submitted_at : null, started: !!st };
  });
  res.json({ open: finalOpen(), manualOpen: getSetting('final_open') === '1', minutes: finalMinutes(), title: finalTitle(), warn: finalWarn(), start: String(getSetting('final_start', '') || ''), count: qs.length, max, students,
    questions: qs.map(x => ({ id: x.id, text: x.text, options: JSON.parse(x.options), answer: x.answer, marks: x.marks })) });
}));
A.post('/final', wrap((req, res) => {
  if (req.body.open !== undefined) {
    setSetting('final_open', req.body.open ? 1 : 0);
    if (!req.body.open) setSetting('final_start', ''); // closing also cancels a scheduled start
  }
  if (req.body.title !== undefined) setSetting('final_title', String(req.body.title).trim().slice(0, 80));
  if (req.body.warn !== undefined) setSetting('final_warn', Math.max(0, Math.min(60, Math.floor(Number(req.body.warn)) || 0)));
  if (req.body.start !== undefined) {
    const v = String(req.body.start || '');
    if (v && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return bad(res, 'Start time must look like 2026-12-30T10:00');
    setSetting('final_start', v);
  }
  if (req.body.minutes !== undefined) setSetting('final_minutes', Math.max(5, Math.min(240, Math.floor(Number(req.body.minutes)) || 30)));
  res.json({ ok: true });
}));
A.get('/final/results.csv', wrap((req, res) => {
  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = db.prepare("SELECT u.name, u.usn, u.branch, u.email, s.score, s.max, s.submitted_at FROM users u LEFT JOIN quiz_subs s ON s.user_id = u.id AND s.day = ? WHERE u.role = 'student' ORDER BY s.score DESC, u.name").all(FD);
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="final-test-results.csv"' });
  res.send(['Name,USN,Branch,Email,Score,Out of,Percent,Submitted at', ...rows.map(r => [r.name, r.usn, r.branch, r.email, r.score ?? 'Not taken', r.max ?? '', r.max ? Math.round(r.score * 1000 / r.max) / 10 : '', r.submitted_at || ''].map(esc).join(','))].join('\n'));
}));
A.post('/students/:id/reset-quiz', wrap((req, res) => {
  if (Number(req.body.day) === FD) db.prepare('DELETE FROM final_starts WHERE user_id = ?').run(Number(req.params.id));
  db.prepare('DELETE FROM quiz_subs WHERE user_id = ? AND day = ?').run(Number(req.params.id), Number(req.body.day));
  res.json({ ok: true });
}));

// content: questions
const parseQuestion = b => {
  const options = (b.options || []).map(o => String(o).trim()).filter(Boolean);
  const day = Number(b.day), answer = Number(b.answer), marks = Number(b.marks) || 2;
  if (!String(b.text || '').trim() || options.length < 2 || !(answer >= 0 && answer < options.length) || !(day >= 1 && day <= D.FINAL_DAY)) throw new Error('Check the day, question, options and correct answer');
  return [day, String(b.text).trim(), JSON.stringify(options), answer, marks];
};
A.get('/questions', wrap((req, res) => res.json(db.prepare('SELECT * FROM questions ORDER BY day, id').all().map(q => ({ ...q, options: JSON.parse(q.options) })))));
A.post('/questions', wrap((req, res) => {
  try { const r = db.prepare('INSERT INTO questions (day, text, options, answer, marks) VALUES (?,?,?,?,?)').run(...parseQuestion(req.body)); res.json({ id: r.lastInsertRowid }); }
  catch (e) { bad(res, e.message); }
}));
A.put('/questions/:id', wrap((req, res) => {
  try { db.prepare('UPDATE questions SET day=?, text=?, options=?, answer=?, marks=? WHERE id=?').run(...parseQuestion(req.body), Number(req.params.id)); res.json({ ok: true }); }
  catch (e) { bad(res, e.message); }
}));
A.delete('/questions/:id', wrap((req, res) => { db.prepare('DELETE FROM questions WHERE id = ?').run(Number(req.params.id)); res.json({ ok: true }); }));

// content: coding challenges
const parseChallenge = b => {
  const day = Number(b.day), marks = Number(b.marks) || 10;
  const lang = b.lang === 'javascript' ? 'javascript' : 'python';
  const tests = (b.tests || []).filter(t => Array.isArray(t) && String(t[0]).trim() && String(t[1]).trim()).map(t => [String(t[0]).trim(), String(t[1]).trim(), ...(t[2] ? [String(t[2]).trim()] : [])]);
  if (!String(b.title || '').trim() || !tests.length || !(day >= 1 && day <= 17)) throw new Error('Check the day, title and at least one test');
  return [day, String(b.title).trim(), String(b.prompt || ''), lang, String(b.starter || ''), JSON.stringify(tests), marks];
};
A.get('/challenges', wrap((req, res) => res.json(db.prepare('SELECT * FROM challenges ORDER BY day, id').all().map(c => ({ ...c, tests: JSON.parse(c.tests) })))));
A.post('/challenges', wrap((req, res) => {
  try { const r = db.prepare('INSERT INTO challenges (day, title, prompt, lang, starter, tests, marks) VALUES (?,?,?,?,?,?,?)').run(...parseChallenge(req.body)); res.json({ id: r.lastInsertRowid }); }
  catch (e) { bad(res, e.message); }
}));
A.put('/challenges/:id', wrap((req, res) => {
  try { db.prepare('UPDATE challenges SET day=?, title=?, prompt=?, lang=?, starter=?, tests=?, marks=? WHERE id=?').run(...parseChallenge(req.body), Number(req.params.id)); res.json({ ok: true }); }
  catch (e) { bad(res, e.message); }
}));
A.delete('/challenges/:id', wrap((req, res) => { db.prepare('DELETE FROM challenges WHERE id = ?').run(Number(req.params.id)); res.json({ ok: true }); }));

// projects review
A.get('/projects', wrap((req, res) => {
  const rows = db.prepare(`SELECT p.*, u.name, u.usn, u.branch FROM projects p JOIN users u ON u.id = p.user_id ORDER BY (p.marks IS NOT NULL), p.submitted_at DESC`).all();
  res.json(rows.map(r => ({ ...r, milestone_title: (milestones.find(m => m.id === r.milestone) || {}).title, max: (milestones.find(m => m.id === r.milestone) || {}).max })));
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
  const sc = scores();
  const esc = v => { let t = String(v ?? ''); if (/^[=+\-@]/.test(t)) t = "'" + t; return `"${t.replace(/"/g, '""')}"`; };
  const head = ['Rank', 'Name', 'USN', 'Branch', 'Email', 'Undertaking signed', 'Coding', 'Quizzes', 'Assignments', 'Projects', 'Total', 'Percent', 'Current streak', 'Longest streak', 'Active days', 'Last active'];
  const lines = [head.map(esc).join(',')].concat(sc.rows.map(r =>
    [r.rank, r.name, r.usn, r.branch, r.email, r.undertaking_at ? 'Yes' : 'No', r.coding, r.quiz, r.assign, r.project, r.total, r.pct, r.streak, r.longest, r.activeDays, r.lastActive || ''].map(esc).join(',')));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="workshop-scoreboard.csv"');
  res.send('﻿' + lines.join('\r\n'));
}));
A.get('/report.html', wrap((req, res) => res.type('html').send(renderReport({ shared: false }))));
A.get('/share', wrap((req, res) => res.json(db.prepare('SELECT * FROM share_tokens ORDER BY created_at DESC').all())));
A.post('/share', wrap((req, res) => {
  const token = crypto.randomBytes(16).toString('hex');
  db.prepare('INSERT INTO share_tokens (token, label) VALUES (?, ?)').run(token, String(req.body.label || 'Management report').slice(0, 100));
  res.json({ token });
}));
A.delete('/share/:token', wrap((req, res) => { db.prepare('UPDATE share_tokens SET revoked = 1 WHERE token = ?').run(req.params.token); res.json({ ok: true }); }));

// ---------- admin: assignments ----------
const parseAssignment = b => {
  const day = Number(b.day), marks = Number(b.marks) || 20, kind = b.kind === 'text' ? 'text' : 'link';
  const due = String(b.due_date || '').trim();
  if (!String(b.title || '').trim() || !(day >= 1 && day <= 17)) throw new Error('Check the day and title');
  if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) throw new Error('Due date must look like 2026-12-20');
  return [day, String(b.title).trim().slice(0, 150), String(b.description || '').slice(0, 3000), due || null, Math.max(1, Math.min(200, marks)), kind];
};
A.get('/assignments', wrap((req, res) => res.json(db.prepare(`SELECT a.*, (SELECT COUNT(*) FROM assignment_subs s WHERE s.assignment_id = a.id) AS submitted,
  (SELECT COUNT(*) FROM assignment_subs s WHERE s.assignment_id = a.id AND s.marks IS NULL) AS pending FROM assignments a ORDER BY a.day, a.id`).all())));
A.post('/assignments', wrap((req, res) => {
  try { const r = db.prepare('INSERT INTO assignments (day, title, description, due_date, marks, kind) VALUES (?,?,?,?,?,?)').run(...parseAssignment(req.body)); res.json({ id: Number(r.lastInsertRowid) }); }
  catch (e) { bad(res, e.message); }
}));
A.put('/assignments/:id', wrap((req, res) => {
  try { db.prepare('UPDATE assignments SET day=?, title=?, description=?, due_date=?, marks=?, kind=? WHERE id=?').run(...parseAssignment(req.body), Number(req.params.id)); res.json({ ok: true }); }
  catch (e) { bad(res, e.message); }
}));
A.delete('/assignments/:id', wrap((req, res) => { db.prepare('DELETE FROM assignments WHERE id = ?').run(Number(req.params.id)); res.json({ ok: true }); }));
A.get('/assignment-subs', wrap((req, res) => res.json(db.prepare(`SELECT s.*, u.name, u.usn, u.branch, a.title, a.day, a.marks AS max, a.kind, a.due_date
  FROM assignment_subs s JOIN users u ON u.id = s.user_id JOIN assignments a ON a.id = s.assignment_id ORDER BY (s.marks IS NOT NULL), s.submitted_at DESC`).all())));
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
  classes: db.prepare('SELECT c.*, d.title FROM classes c JOIN days d ON d.day = c.day ORDER BY c.day').all(),
  officeHours: db.prepare('SELECT * FROM office_hours ORDER BY weekday, start_time').all(),
  auto_release: getSetting('auto_release') === '1', manual_day: Number(getSetting('unlocked_day', 1)), unlocked: unlockedDay(), start_date: getSetting('start_date'),
})));
A.put('/classes/:day', wrap((req, res) => {
  const b = req.body;
  if (b.class_date && !isDate(b.class_date)) return bad(res, 'Date must look like 2026-12-17');
  if (!isTime(b.start_time) || !isTime(b.end_time) || toMin(b.end_time) <= toMin(b.start_time)) return bad(res, 'Check the start and end time (24-hour, like 10:00 and 16:00)');
  const t = (v, n) => String(v || '').trim().slice(0, n);
  const r = db.prepare('UPDATE classes SET class_date=?, start_time=?, end_time=?, mode=?, venue=?, trainer=?, notes=?, materials=? WHERE day=?')
    .run(b.class_date || null, b.start_time, b.end_time, b.mode === 'Online' ? 'Online' : 'Offline', t(b.venue, 200), t(b.trainer, 100), t(b.notes, 500), t(b.materials, 500), Number(req.params.day));
  r.changes ? res.json({ ok: true }) : bad(res, 'No such day', 404);
}));
A.post('/classes/generate', wrap((req, res) => {
  const start = String(req.body.start_date || '');
  if (!isDate(start)) return bad(res, 'Pick a start date');
  const dates = generateClassDates(start, req.body.skip_sundays !== false);
  const up = db.prepare('UPDATE classes SET class_date = ? WHERE day = ?');
  dates.forEach((d, i) => up.run(d, i + 1));
  setSetting('start_date', start);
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
A.get('/announcements', wrap((req, res) => res.json(db.prepare('SELECT * FROM announcements ORDER BY id DESC LIMIT 50').all())));
A.post('/announcements', wrap((req, res) => {
  const text = String(req.body.text || '').trim().slice(0, 400);
  if (!text) return bad(res, 'Write the announcement first');
  db.prepare('INSERT INTO announcements (text) VALUES (?)').run(text);
  res.json({ ok: true });
}));
A.delete('/announcements/:id', wrap((req, res) => { db.prepare('DELETE FROM announcements WHERE id = ?').run(Number(req.params.id)); res.json({ ok: true }); }));

function openDoubts() {
  return db.prepare(`SELECT m.id, m.user_id, m.content, m.created_at, u.name, u.usn FROM chat_messages m JOIN users u ON u.id = m.user_id
    WHERE m.doubt = 1 AND m.role = 'student' AND NOT EXISTS (SELECT 1 FROM chat_messages t WHERE t.user_id = m.user_id AND t.role = 'trainer' AND t.id > m.id) ORDER BY m.id`).all();
}
A.get('/doubts', wrap((req, res) => {
  const open = openDoubts().map(d => ({ ...d, context: db.prepare('SELECT role, content FROM chat_messages WHERE user_id = ? AND id < ? ORDER BY id DESC LIMIT 4').all(d.user_id, d.id).reverse() }));
  const answered = db.prepare(`SELECT t.id, t.user_id, t.content AS reply, t.created_at, u.name,
    (SELECT content FROM chat_messages m WHERE m.user_id = t.user_id AND m.doubt = 1 AND m.role = 'student' AND m.id < t.id ORDER BY m.id DESC LIMIT 1) AS question
    FROM chat_messages t JOIN users u ON u.id = t.user_id WHERE t.role = 'trainer' ORDER BY t.id DESC LIMIT 20`).all();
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
  res.type('html').send(renderReport({ shared: true }));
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
