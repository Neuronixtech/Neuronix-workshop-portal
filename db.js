const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { promisify } = require('util');
const { DatabaseSync } = require('node:sqlite'); // built into Node 22.13+, no extra install needed
const content = require('./content');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'workshop.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role TEXT NOT NULL DEFAULT 'student',
  name TEXT NOT NULL,
  usn TEXT,
  email TEXT NOT NULL UNIQUE,
  branch TEXT,
  mobile TEXT,
  pass_hash TEXT NOT NULL,
  must_change INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  undertaking_at TEXT,
  undertaking_name TEXT,
  undertaking_ip TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS days (
  day INTEGER PRIMARY KEY, track TEXT, title TEXT, summary TEXT, lesson TEXT
);
CREATE TABLE IF NOT EXISTS challenges (
  id INTEGER PRIMARY KEY AUTOINCREMENT, day INTEGER NOT NULL, title TEXT NOT NULL,
  prompt TEXT, lang TEXT NOT NULL DEFAULT 'python', starter TEXT,
  tests TEXT NOT NULL, marks INTEGER NOT NULL DEFAULT 10
);
CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, day INTEGER NOT NULL, text TEXT NOT NULL,
  options TEXT NOT NULL, answer INTEGER NOT NULL, marks INTEGER NOT NULL DEFAULT 2
);
CREATE TABLE IF NOT EXISTS challenge_subs (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  code TEXT, passed INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0,
  score INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, challenge_id)
);
CREATE TABLE IF NOT EXISTS quiz_subs (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day INTEGER NOT NULL, answers TEXT NOT NULL, score INTEGER NOT NULL, max INTEGER NOT NULL,
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, day)
);
CREATE TABLE IF NOT EXISTS final_starts (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  started_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS projects (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  milestone INTEGER NOT NULL, title TEXT, description TEXT, link TEXT, link2 TEXT,
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  marks INTEGER, feedback TEXT, graded_at TEXT,
  PRIMARY KEY (user_id, milestone)
);
CREATE TABLE IF NOT EXISTS share_tokens (
  token TEXT PRIMARY KEY, label TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), revoked INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS classes (
  day INTEGER PRIMARY KEY, class_date TEXT, start_time TEXT, end_time TEXT,
  mode TEXT, venue TEXT, trainer TEXT, notes TEXT, materials TEXT
);
CREATE TABLE IF NOT EXISTS office_hours (
  id INTEGER PRIMARY KEY AUTOINCREMENT, weekday INTEGER NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL,
  trainer TEXT, topic TEXT, mode TEXT
);
CREATE TABLE IF NOT EXISTS assignments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, day INTEGER NOT NULL, title TEXT NOT NULL, description TEXT,
  due_date TEXT, marks INTEGER NOT NULL DEFAULT 20, kind TEXT NOT NULL DEFAULT 'link'
);
CREATE TABLE IF NOT EXISTS assignment_subs (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assignment_id INTEGER NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  link TEXT, content TEXT, submitted_at TEXT NOT NULL DEFAULT (datetime('now')), late INTEGER NOT NULL DEFAULT 0,
  marks INTEGER, feedback TEXT, graded_at TEXT,
  PRIMARY KEY (user_id, assignment_id)
);
CREATE TABLE IF NOT EXISTS activity (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL, hits INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, day)
);
CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL, content TEXT NOT NULL, source TEXT, doubt INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_chat_user ON chat_messages (user_id, id);
CREATE INDEX IF NOT EXISTS idx_sub_user ON challenge_subs (user_id);
`);
// self-registration: students who register themselves wait here (approved = 0) until an admin approves them.
// Existing accounts and accounts the admin creates are approved automatically (default 1).
if (!db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'approved'").get())
  db.exec('ALTER TABLE users ADD COLUMN approved INTEGER NOT NULL DEFAULT 1');

// ---------- password hashing (built-in scrypt, no extra packages) ----------
const scryptAsync = promisify(crypto.scrypt);
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
async function hashPasswordAsync(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${(await scryptAsync(pw, salt, 64)).toString('hex')}`;
}
async function verifyPasswordAsync(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const test = await scryptAsync(pw, salt, 64);
  const real = Buffer.from(hash, 'hex');
  return real.length === test.length && crypto.timingSafeEqual(real, test);
}

// ---------- settings ----------
const getSetting = (k, d = null) => {
  const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(k);
  return r ? r.value : d;
};
const setSetting = (k, v) =>
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, String(v));

// ---------- dates in India time (the workshop runs in IST) ----------
const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
function istNow() {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(new Date());
  const get = t => parts.find(p => p.type === t).value;
  const wd = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[get('weekday')];
  return { date: todayIST(), minutes: Number(get('hour')) * 60 + Number(get('minute')), weekday: wd };
}
function addDays(str, n) {
  const d = new Date(str + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const toMin = t => { const [h, m] = String(t || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };

// ---------- first-run seeding ----------
function generateClassDates(start, skipSundays = true) {
  const out = []; let d = start;
  while (out.length < 17) {
    if (!(skipSundays && new Date(d + 'T00:00:00Z').getUTCDay() === 0)) out.push(d);
    d = addDays(d, 1);
  }
  return out;
}
function seed() {
  if (db.prepare('SELECT COUNT(*) c FROM days').get().c === 0) {
    const insDay = db.prepare('INSERT INTO days (day, track, title, summary, lesson) VALUES (?,?,?,?,?)');
    const insCh = db.prepare('INSERT INTO challenges (day, title, prompt, lang, starter, tests, marks) VALUES (?,?,?,?,?,?,?)');
    const insQ = db.prepare('INSERT INTO questions (day, text, options, answer, marks) VALUES (?,?,?,?,?)');
    db.exec('BEGIN');
    try {
      content.days.forEach(d => insDay.run(d.day, d.track, d.title, d.summary, d.lesson));
      content.challenges.forEach(c => insCh.run(c.day, c.title, c.prompt, c.lang, c.starter, JSON.stringify(c.tests), c.marks));
      content.questions.forEach(x => insQ.run(x.day, x.text, JSON.stringify(x.options), x.answer, x.marks));
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  if (getSetting('unlocked_day') === null) setSetting('unlocked_day', 1);
  if (getSetting('start_date') === null) setSetting('start_date', '2026-12-17');
  if (getSetting('workshop_name') === null) setSetting('workshop_name', '17-Day Python to AI/ML Workshop');
  if (getSetting('college') === null) setSetting('college', 'SECAB Institute of Business Administration (SIBA), Vijayapura');
  if (getSetting('auto_release') === null) setSetting('auto_release', 0);

  if (db.prepare('SELECT COUNT(*) c FROM classes').get().c === 0) {
    const dates = generateClassDates(getSetting('start_date'));
    const ins = db.prepare('INSERT INTO classes (day, class_date, start_time, end_time, mode, venue, trainer, notes, materials) VALUES (?,?,?,?,?,?,?,?,?)');
    dates.forEach((dt, i) => ins.run(i + 1, dt, content.defaults.startTime, content.defaults.endTime, content.defaults.mode, '', content.defaults.trainer, '', ''));
  }
  if (db.prepare('SELECT COUNT(*) c FROM office_hours').get().c === 0) {
    const ins = db.prepare('INSERT INTO office_hours (weekday, start_time, end_time, trainer, topic, mode) VALUES (?,?,?,?,?,?)');
    content.officeHours.forEach(o => ins.run(o.weekday, o.start, o.end, o.trainer, o.topic, o.mode));
  }
  if (db.prepare('SELECT COUNT(*) c FROM assignments').get().c === 0) {
    const ins = db.prepare('INSERT INTO assignments (day, title, description, due_date, marks, kind) VALUES (?,?,?,?,?,?)');
    content.assignments.forEach(a => {
      const c = db.prepare('SELECT class_date FROM classes WHERE day = ?').get(a.day);
      ins.run(a.day, a.title, a.description, c ? addDays(c.class_date, a.dueOffset) : null, a.marks, a.kind);
    });
  }

  // Final test: seeded once (stored as quiz questions with day = 18); the admin can edit them afterwards.
  if (getSetting('final_seeded') === null) {
    const insQ = db.prepare('INSERT INTO questions (day, text, options, answer, marks) VALUES (?,?,?,?,?)');
    content.finalQuestions.forEach(x => insQ.run(x.day, x.text, JSON.stringify(x.options), x.answer, x.marks));
    setSetting('final_seeded', 1);
  }
  if (getSetting('final_open') === null) setSetting('final_open', 0);
  if (getSetting('final_minutes') === null) setSetting('final_minutes', 30);

  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@neuronix.local').toLowerCase();
  if (!db.prepare("SELECT 1 FROM users WHERE role = 'admin'").get()) {
    const pw = process.env.ADMIN_PASSWORD || crypto.randomBytes(6).toString('base64url');
    db.prepare("INSERT INTO users (role, name, email, pass_hash, must_change) VALUES ('admin', 'Administrator', ?, ?, 0)")
      .run(adminEmail, hashPassword(pw));
    console.log(`\nAdmin account created.\n  Email:    ${adminEmail}\n  Password: ${pw}\n  (change it after logging in)\n`);
  }
}
seed();

// ---------- which day is open ----------
function unlockedDay() {
  let u = Number(getSetting('unlocked_day', 1));
  if (getSetting('auto_release') === '1') {
    const r = db.prepare('SELECT MAX(day) d FROM classes WHERE class_date IS NOT NULL AND class_date <= ?').get(todayIST());
    if (r && r.d) u = Math.max(u, r.d);
  }
  return Math.max(1, Math.min(17, u));
}

// ---------- scoring ----------
function maxScores(uptoDay) {
  const d = uptoDay == null ? 999 : uptoDay;
  const coding = db.prepare('SELECT COALESCE(SUM(marks),0) s FROM challenges WHERE day <= ?').get(d).s;
  // the final test (day 18) counts once Day 17 is open
  const quiz = db.prepare('SELECT COALESCE(SUM(marks),0) s FROM questions WHERE day <= ?').get(d >= 17 ? content.FINAL_DAY : d).s;
  const assign = db.prepare('SELECT COALESCE(SUM(marks),0) s FROM assignments WHERE day <= ?').get(d).s;
  const project = content.milestones.filter(m => m.day <= d).reduce((a, m) => a + m.max, 0);
  return { coding, quiz, assign, project, total: coding + quiz + assign + project };
}

// ---------- streaks, XP, badges ----------
function streakFromDates(list, today) {
  const set = new Set(list);
  let cur = 0, d = set.has(today) ? today : addDays(today, -1);
  while (set.has(d)) { cur++; d = addDays(d, -1); }
  const sorted = [...set].sort();
  let longest = 0, run = 0, prev = null;
  for (const x of sorted) { run = prev && addDays(prev, 1) === x ? run + 1 : 1; longest = Math.max(longest, run); prev = x; }
  const last14 = [];
  for (let i = 13; i >= 0; i--) { const dd = addDays(today, -i); last14.push({ date: dd, on: set.has(dd) }); }
  return { current: cur, longest, activeDays: set.size, last: sorted[sorted.length - 1] || null, todayDone: set.has(today), last14 };
}
function streakInfo(userId) {
  const rows = db.prepare('SELECT day FROM activity WHERE user_id = ?').all(userId);
  return streakFromDates(rows.map(r => r.day), todayIST());
}
const touchStmt = db.prepare('INSERT INTO activity (user_id, day, hits) VALUES (?, ?, 1) ON CONFLICT(user_id, day) DO UPDATE SET hits = hits + 1');
function touch(userId) { touchStmt.run(userId, todayIST()); }

function levelFor(xp) {
  let i = 0;
  content.levels.forEach((l, idx) => { if (xp >= l.xp) i = idx; });
  const cur = content.levels[i], next = content.levels[i + 1] || null;
  return { index: i + 1, name: cur.name, xp, from: cur.xp, to: next ? next.xp : null, nextName: next ? next.name : null };
}

const BADGES = [
  { id: 'first_steps', name: 'First Steps', desc: 'Start learning on the portal', code: 'FS' },
  { id: 'bug_squasher', name: 'Bug Squasher', desc: 'Pass every test of a coding challenge', code: 'BS' },
  { id: 'code_ninja', name: 'Code Ninja', desc: 'Fully solve 10 coding challenges', code: 'CN' },
  { id: 'polyglot', name: 'Polyglot', desc: 'Solve a Python and a JavaScript challenge', code: 'PG' },
  { id: 'quiz_ace', name: 'Quiz Ace', desc: 'Score 90% or more in a quiz', code: 'QA' },
  { id: 'on_fire', name: 'On Fire', desc: 'Learn 3 days in a row', code: '3D' },
  { id: 'week_warrior', name: 'Week Warrior', desc: 'Learn 7 days in a row', code: '7D' },
  { id: 'unstoppable', name: 'Unstoppable', desc: 'Learn 14 days in a row', code: '14' },
  { id: 'hand_in_hero', name: 'Hand-in Hero', desc: 'Submit 3 assignments', code: 'HH' },
  { id: 'project_pro', name: 'Project Pro', desc: 'Get 80% or more in a project', code: 'PP' },
  { id: 'curious_mind', name: 'Curious Mind', desc: 'Ask Nex 5 questions', code: 'CM' },
  { id: 'top_three', name: 'Podium', desc: 'Reach the top 3 on the scoreboard', code: 'T3' },
];
function badgesFor(userId, streak, rank, total) {
  const one = (sql, ...a) => db.prepare(sql).get(...a).c;
  const solved = one('SELECT COUNT(*) c FROM challenge_subs WHERE user_id = ? AND total > 0 AND passed = total', userId);
  const langs = db.prepare(`SELECT DISTINCT c.lang FROM challenge_subs s JOIN challenges c ON c.id = s.challenge_id WHERE s.user_id = ? AND s.total > 0 AND s.passed = s.total`).all(userId).map(r => r.lang);
  const earned = {
    first_steps: streak.activeDays > 0,
    bug_squasher: solved >= 1,
    code_ninja: solved >= 10,
    polyglot: langs.includes('python') && langs.includes('javascript'),
    quiz_ace: one('SELECT COUNT(*) c FROM quiz_subs WHERE user_id = ? AND max > 0 AND score * 10 >= max * 9', userId) >= 1,
    on_fire: streak.longest >= 3,
    week_warrior: streak.longest >= 7,
    unstoppable: streak.longest >= 14,
    hand_in_hero: one('SELECT COUNT(*) c FROM assignment_subs WHERE user_id = ?', userId) >= 3,
    project_pro: content.milestones.some(m => one('SELECT COUNT(*) c FROM projects WHERE user_id = ? AND milestone = ? AND marks IS NOT NULL AND marks * 10 >= ? * 8', userId, m.id, m.max) >= 1),
    curious_mind: one("SELECT COUNT(*) c FROM chat_messages WHERE user_id = ? AND role = 'student'", userId) >= 5,
    top_three: total > 0 && rank <= 3,
  };
  return BADGES.map(b => ({ ...b, earned: !!earned[b.id] }));
}

// ---------- scoreboard rows ----------
function studentScores({ engagement = false } = {}) {
  const unlocked = unlockedDay();
  const maxSoFar = maxScores(unlocked).total || 1;
  const maxAll = maxScores().total;
  const rows = db.prepare(`
    SELECT u.id, u.name, u.usn, u.email, u.branch, u.mobile, u.active, u.approved, u.undertaking_at, u.must_change,
      COALESCE((SELECT SUM(score) FROM challenge_subs WHERE user_id = u.id), 0) AS coding,
      COALESCE((SELECT SUM(score) FROM quiz_subs WHERE user_id = u.id), 0) AS quiz,
      COALESCE((SELECT SUM(marks) FROM assignment_subs WHERE user_id = u.id), 0) AS assign,
      COALESCE((SELECT SUM(marks) FROM projects WHERE user_id = u.id), 0) AS project,
      (SELECT COUNT(*) FROM projects WHERE user_id = u.id) AS projects_submitted
    FROM users u WHERE u.role = 'student' AND u.approved = 1 ORDER BY u.name`).all().map(r => ({ ...r }));
  rows.forEach(r => {
    r.total = r.coding + r.quiz + r.assign + r.project;
    r.pct = Math.round((r.total / maxSoFar) * 1000) / 10;
  });
  const ranked = [...rows].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  let rank = 0, prev = null, i = 0;
  ranked.forEach(r => { i++; if (r.total !== prev) { rank = i; prev = r.total; } r.rank = rank; });
  if (engagement) {
    const today = todayIST(), by = new Map();
    db.prepare('SELECT user_id, day FROM activity').all().forEach(a => { if (!by.has(a.user_id)) by.set(a.user_id, []); by.get(a.user_id).push(a.day); });
    ranked.forEach(r => {
      const s = streakFromDates(by.get(r.id) || [], today);
      r.streak = s.current; r.longest = s.longest; r.activeDays = s.activeDays; r.lastActive = s.last;
      r.xp = r.total + 10 * s.activeDays;
      r.level = levelFor(r.xp).name;
      r.daysAway = s.last ? Math.round((new Date(today) - new Date(s.last)) / 86400000) : null;
    });
  }
  return { rows: ranked, maxSoFar, maxAll, unlocked };
}

module.exports = {
  db, hashPassword, hashPasswordAsync, verifyPasswordAsync, verifyPassword: (pw, s) => { const [salt, hash] = String(s).split(':'); if (!salt || !hash) return false; const t = crypto.scryptSync(pw, salt, 64), r = Buffer.from(hash, 'hex'); return r.length === t.length && crypto.timingSafeEqual(r, t); },
  getSetting, setSetting, maxScores, studentScores,
  milestones: content.milestones, undertaking: content.undertaking, DATA_DIR,
  todayIST, istNow, addDays, toMin, generateClassDates, unlockedDay, streakInfo, streakFromDates, touch,
  levelFor, badgesFor, BADGES, FINAL_DAY: content.FINAL_DAY,
};
