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

// ---------- courses, batches and practice (added later; only ever adds tables and columns) ----------
db.exec(`
CREATE TABLE IF NOT EXISTS courses (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, course_id INTEGER NOT NULL REFERENCES courses(id),
  start_date TEXT NOT NULL, end_date TEXT, unlocked_day INTEGER NOT NULL DEFAULT 1, auto_release INTEGER NOT NULL DEFAULT 0,
  final_open INTEGER NOT NULL DEFAULT 0, final_start TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS batch_classes (
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE, day INTEGER NOT NULL, class_date TEXT, start_time TEXT, end_time TEXT,
  mode TEXT, venue TEXT, trainer TEXT, notes TEXT, materials TEXT, PRIMARY KEY (batch_id, day)
);
CREATE TABLE IF NOT EXISTS batch_due (
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  assignment_id INTEGER NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  due_date TEXT, PRIMARY KEY (batch_id, assignment_id)
);
CREATE TABLE IF NOT EXISTS practice_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, course_id INTEGER NOT NULL REFERENCES courses(id), level TEXT NOT NULL, title TEXT NOT NULL,
  prompt TEXT, lang TEXT NOT NULL DEFAULT 'python', starter TEXT, tests TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS practice_subs (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_id INTEGER NOT NULL REFERENCES practice_questions(id) ON DELETE CASCADE,
  code TEXT, passed INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0, solved INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (user_id, question_id)
);
`);
function addColumn(table, name, def) {
  if (!db.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = ?`).get(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`);
}
addColumn('users', 'batch_id', 'INTEGER');
addColumn('users', 'paste_blocks', 'INTEGER NOT NULL DEFAULT 0');
addColumn('announcements', 'batch_id', 'INTEGER');
addColumn('share_tokens', 'batch_id', 'INTEGER');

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
function generateClassDates(start, skipSundays = true, count = 17) {
  const out = []; let d = start;
  while (out.length < count) {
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

  // students are never forced to change their password
  db.prepare("UPDATE users SET must_change = 0 WHERE role = 'student' AND must_change = 1").run();

  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@neuronix.local').toLowerCase();
  if (!db.prepare("SELECT 1 FROM users WHERE role = 'admin'").get()) {
    const pw = process.env.ADMIN_PASSWORD || crypto.randomBytes(6).toString('base64url');
    db.prepare("INSERT INTO users (role, name, email, pass_hash, must_change) VALUES ('admin', 'Administrator', ?, ?, 0)")
      .run(adminEmail, hashPassword(pw));
    console.log(`\nAdmin account created.\n  Email:    ${adminEmail}\n  Password: ${pw}\n  (change it after logging in)\n`);
  }
}
seed();

// First start after batches were added: everything that exists today becomes "Batch 1".
function seedBatches() {
  if (db.prepare('SELECT 1 FROM batches').get()) return;
  db.exec('BEGIN');
  try {
    db.prepare('INSERT OR IGNORE INTO courses (name) VALUES (?)').run('Python to AI/ML');
    const course = db.prepare('SELECT id FROM courses ORDER BY id').get().id;
    // no end date, so nobody who is studying now gets locked out
    const bid = Number(db.prepare('INSERT INTO batches (name, course_id, start_date, unlocked_day, auto_release, final_open, final_start) VALUES (?,?,?,?,?,?,?)')
      .run('Batch 1', course, getSetting('start_date'), Number(getSetting('unlocked_day', 1)), Number(getSetting('auto_release', 0)),
        Number(getSetting('final_open', 0)), String(getSetting('final_start', '') || '')).lastInsertRowid);
    db.prepare('INSERT INTO batch_classes SELECT ?, day, class_date, start_time, end_time, mode, venue, trainer, notes, materials FROM classes').run(bid);
    db.prepare('INSERT INTO batch_due SELECT ?, id, due_date FROM assignments').run(bid);
    db.prepare("UPDATE users SET batch_id = ? WHERE role = 'student' AND approved = 1").run(bid);
    const ins = db.prepare('INSERT INTO practice_questions (course_id, level, title, prompt, lang, starter, tests) VALUES (?,?,?,?,?,?,?)');
    content.practice.forEach(p => ins.run(course, p.level, p.title, p.prompt, 'python', p.starter, JSON.stringify(p.tests)));
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
seedBatches();

// ---------- one syllabus per course ----------
db.exec(`CREATE TABLE IF NOT EXISTS course_days (
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE, day INTEGER NOT NULL,
  track TEXT, title TEXT, summary TEXT, lesson TEXT, PRIMARY KEY (course_id, day)
)`);
addColumn('courses', 'duration', 'INTEGER NOT NULL DEFAULT 17');
addColumn('courses', 'base_id', 'INTEGER');
['challenges', 'questions', 'assignments'].forEach(t => addColumn(t, 'course_id', 'INTEGER'));
function seedCourses() {
  db.exec('BEGIN');
  try {
    const first = db.prepare('SELECT id FROM courses ORDER BY id').get().id;
    // everything written before courses had their own syllabus belongs to the first course
    ['challenges', 'questions', 'assignments'].forEach(t => db.prepare(`UPDATE ${t} SET course_id = ? WHERE course_id IS NULL`).run(first));
    if (!db.prepare('SELECT 1 FROM course_days WHERE course_id = ?').get(first))
      db.prepare('INSERT INTO course_days SELECT ?, day, track, title, summary, lesson FROM days').run(first);
    // the final test used to be stored as "day 18", which a longer course needs for a real day
    if (getSetting('final_day_moved') === null) {
      db.prepare('UPDATE questions SET day = ? WHERE day = 18').run(content.FINAL_DAY);
      db.prepare('UPDATE quiz_subs SET day = ? WHERE day = 18').run(content.FINAL_DAY);
      setSetting('final_day_moved', 1);
    }
    db.prepare('SELECT id, duration FROM courses c WHERE NOT EXISTS (SELECT 1 FROM course_days d WHERE d.course_id = c.id)').all().forEach(c => blankDays(c.id, c.duration));
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
function blankDays(courseId, n) {
  const ins = db.prepare("INSERT OR IGNORE INTO course_days (course_id, day, track, title, summary, lesson) VALUES (?,?,'General',?,'','')");
  for (let d = 1; d <= n; d++) ins.run(courseId, d, `Day ${d}`);
}
seedCourses();

const getCourse = id => db.prepare('SELECT * FROM courses WHERE id = ?').get(id) || db.prepare('SELECT * FROM courses ORDER BY id').get();
// project days sit about a third, two thirds and the end of the course (6, 11 and 17 for 17 days)
function milestonesFor(courseId) {
  const c = getCourse(courseId), n = c.duration, original = (c.base_id || c.id) === db.prepare('SELECT MIN(id) m FROM courses').get().m;
  const generic = { 6: 'Mini project', 11: 'Main project', 17: 'Capstone project' };
  return content.milestones.map(m => ({
    ...m, day: m.id === 17 ? n : Math.max(1, Math.round((n * m.id) / 17)),
    ...(original ? {} : { title: generic[m.id], brief: `Build a project using what you have learned in ${c.name} so far, and share the GitHub link.` }),
  }));
}
const courseTitle = c => (c.id === db.prepare('SELECT MIN(id) m FROM courses').get().m && c.duration === 17
  ? getSetting('workshop_name') : `${c.duration}-Day ${plainName(c)} Workshop`);
// without the " - 78 days" that tells course copies apart in the admin's lists
const plainName = c => (c.base_id ? c.name.replace(/ - \d+ days$/, '') : c.name);
// students' work pins a course's existing days in place
const courseHasWork = courseId => !!(
  db.prepare('SELECT 1 FROM challenge_subs s JOIN challenges c ON c.id = s.challenge_id WHERE c.course_id = ?').get(courseId) ||
  db.prepare('SELECT 1 FROM assignment_subs s JOIN assignments a ON a.id = s.assignment_id WHERE a.course_id = ?').get(courseId) ||
  ['quiz_subs', 'projects'].some(t => db.prepare(`SELECT 1 FROM ${t} s JOIN users u ON u.id = s.user_id JOIN batches b ON b.id = u.batch_id WHERE b.course_id = ?`).get(courseId)));
// give every batch of a course exactly one class per day, and a deadline for every assignment
function syncBatches(courseId) {
  db.prepare('SELECT * FROM batches WHERE course_id = ?').all(courseId).forEach(fillBatch);
}

const getBatch = id => (id ? db.prepare('SELECT b.*, c.name AS course FROM batches b JOIN courses c ON c.id = b.course_id WHERE b.id = ?').get(id) : null);
const firstBatch = () => db.prepare('SELECT b.*, c.name AS course FROM batches b JOIN courses c ON c.id = b.course_id ORDER BY b.id').get();
const batchState = b => (b.start_date > todayIST() ? 'upcoming' : b.end_date && b.end_date < todayIST() ? 'ended' : 'active');

// A batch gets one class date per course day, counted from its start date, and a deadline per assignment.
function fillBatch(b) {
  const count = db.prepare('SELECT duration FROM courses WHERE id = ?').get(b.course_id).duration;
  db.prepare('DELETE FROM batch_classes WHERE batch_id = ? AND day > ?').run(b.id, count);
  const have = new Map(db.prepare('SELECT day, class_date FROM batch_classes WHERE batch_id = ?').all(b.id).map(r => [r.day, r.class_date]));
  const fresh = generateClassDates(b.start_date, true, count);
  const ins = db.prepare('INSERT INTO batch_classes (batch_id, day, class_date, start_time, end_time, mode, venue, trainer, notes, materials) VALUES (?,?,?,?,?,?,?,?,?,?)');
  const dates = [];
  for (let day = 1; day <= count; day++) {
    if (!have.has(day)) {
      // added days carry on after the previous class, so dates the admin changed are respected
      const prev = dates[day - 2];
      const dt = have.size && prev ? generateClassDates(addDays(prev, 1), true, 1)[0] : fresh[day - 1];
      ins.run(b.id, day, dt, content.defaults.startTime, content.defaults.endTime, content.defaults.mode, '', content.defaults.trainer, '', '');
      dates.push(dt);
    } else dates.push(have.get(day) || fresh[day - 1]);
  }
  db.prepare('SELECT id, day FROM assignments WHERE course_id = ?').all(b.course_id).forEach(a =>
    db.prepare('INSERT OR IGNORE INTO batch_due VALUES (?,?,?)').run(b.id, a.id, addDays(dates[Math.min(a.day, count) - 1], 1)));
}

// ---------- holidays ----------
// Classes keep their order and move along the batch's own class weekdays, so a Monday to Friday
// batch stays Monday to Friday. Deadlines and the batch end date move with them.
const holidaysOf = bid => db.prepare('SELECT date FROM batch_holidays WHERE batch_id = ? ORDER BY date').all(bid).map(r => r.date);
const datedClasses = bid => db.prepare('SELECT day, class_date FROM batch_classes WHERE batch_id = ? AND class_date IS NOT NULL ORDER BY day').all(bid);
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
function moveClasses(b, moved) { // moved: [{ day, from, to }]
  const setDate = db.prepare('UPDATE batch_classes SET class_date = ? WHERE batch_id = ? AND day = ?');
  for (const m of moved) {
    setDate.run(m.to, b.id, m.day);
    for (const a of db.prepare('SELECT d.assignment_id, d.due_date FROM batch_due d JOIN assignments a ON a.id = d.assignment_id WHERE d.batch_id = ? AND a.course_id = ? AND a.day = ? AND d.due_date IS NOT NULL').all(b.id, b.course_id, m.day))
      db.prepare('UPDATE batch_due SET due_date = ? WHERE batch_id = ? AND assignment_id = ?').run(addDays(a.due_date, daysBetween(m.from, m.to)), b.id, a.assignment_id);
  }
}
const lastDate = list => list.reduce((m, c) => (c.class_date > m ? c.class_date : m), '');
function inTransaction(work) {
  db.exec('BEGIN');
  try { const out = work(); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
function addHoliday(b, date) {
  if (date < todayIST()) throw new Error('Pick today or a later date');
  const all = datedClasses(b.id);
  const later = all.filter(c => c.class_date >= date);
  if (!later.some(c => c.class_date === date)) throw new Error('There is no class on that date, so there is nothing to move');
  const weekdays = new Set(all.map(c => new Date(c.class_date + 'T00:00:00Z').getUTCDay()));
  const off = new Set([...holidaysOf(b.id), date]);
  let next = addDays(lastDate(all), 1);
  while (!weekdays.has(new Date(next + 'T00:00:00Z').getUTCDay()) || off.has(next)) next = addDays(next, 1);
  const moved = later.map((c, i) => ({ day: c.day, from: c.class_date, to: i + 1 < later.length ? later[i + 1].class_date : next }));
  return inTransaction(() => {
    db.prepare('INSERT INTO batch_holidays VALUES (?,?)').run(b.id, date);
    moveClasses(b, moved);
    if (b.end_date) db.prepare('UPDATE batches SET end_date = ? WHERE id = ?').run(addDays(b.end_date, daysBetween(lastDate(all), next)), b.id);
    return { moved: moved.length, last: next };
  });
}
function removeHoliday(b, date) {
  if (!holidaysOf(b.id).includes(date)) throw new Error('That date is not marked as a holiday');
  if (date < todayIST()) throw new Error('A holiday that has passed cannot be removed');
  const all = datedClasses(b.id);
  const later = all.filter(c => c.class_date > date);
  const moved = later.map((c, i) => ({ day: c.day, from: c.class_date, to: i ? later[i - 1].class_date : date }));
  return inTransaction(() => {
    db.prepare('DELETE FROM batch_holidays WHERE batch_id = ? AND date = ?').run(b.id, date);
    moveClasses(b, moved);
    const last = lastDate(datedClasses(b.id));
    if (b.end_date && moved.length) db.prepare('UPDATE batches SET end_date = ? WHERE id = ?').run(addDays(b.end_date, daysBetween(lastDate(all), last)), b.id);
    return { moved: moved.length, last };
  });
}

// ---------- which day is open ----------
function unlockedDay(b) {
  if (!b) return 1;
  let u = Number(b.unlocked_day) || 1;
  if (b.auto_release) {
    const r = db.prepare('SELECT MAX(day) d FROM batch_classes WHERE batch_id = ? AND class_date IS NOT NULL AND class_date <= ?').get(b.id, todayIST());
    if (r && r.d) u = Math.max(u, r.d);
  }
  return Math.max(1, Math.min(getCourse(b.course_id).duration, u));
}

// ---------- scoring ----------
function maxScores(uptoDay, courseId) {
  const course = getCourse(courseId), d = uptoDay == null ? course.duration : uptoDay;
  const sum = (table, upto) => db.prepare(`SELECT COALESCE(SUM(marks),0) s FROM ${table} WHERE course_id = ? AND day <= ?`).get(course.id, upto).s;
  const coding = sum('challenges', d);
  // the final test counts once the last day is open
  const quiz = sum('questions', d >= course.duration ? content.FINAL_DAY : d);
  const assign = sum('assignments', d);
  const project = milestonesFor(course.id).filter(m => m.day <= d).reduce((a, m) => a + m.max, 0);
  return { coding, quiz, assign, project, total: coding + quiz + assign + project };
}

// ---------- streaks, XP, badges ----------
// Days an admin gave back keep the streak joined, but do not count as active days (no extra XP).
db.exec(`CREATE TABLE IF NOT EXISTS streak_fills (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, day TEXT NOT NULL, PRIMARY KEY (user_id, day)
);
CREATE TABLE IF NOT EXISTS streak_restores (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS batch_holidays (
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE, date TEXT NOT NULL, PRIMARY KEY (batch_id, date)
)`);
const RESTORE_LIMIT = 5;
const filledDays = userId => db.prepare('SELECT day FROM streak_fills WHERE user_id = ?').all(userId).map(r => r.day);
const restoresLeft = userId => Math.max(0, RESTORE_LIMIT - db.prepare('SELECT COUNT(*) c FROM streak_restores WHERE user_id = ?').get(userId).c);
// the missed days behind the most recent break: empty when there is nothing to restore
function missedDays(userId) {
  const set = new Set([...db.prepare('SELECT day FROM activity WHERE user_id = ?').all(userId).map(r => r.day), ...filledDays(userId)]);
  const today = todayIST();
  let d = set.has(today) ? today : addDays(today, -1);
  while (set.has(d)) d = addDays(d, -1);
  const before = [...set].filter(x => x < d).sort().pop();
  const days = [];
  if (before) for (let x = addDays(before, 1); x <= d; x = addDays(x, 1)) days.push(x);
  return days;
}
function restoreStreak(userId) {
  if (!restoresLeft(userId)) throw new Error(`All ${RESTORE_LIMIT} streak restores are used for this student`);
  const days = missedDays(userId);
  if (!days.length) throw new Error('There is no broken streak to restore');
  const ins = db.prepare('INSERT OR IGNORE INTO streak_fills (user_id, day) VALUES (?, ?)');
  db.exec('BEGIN');
  try {
    days.forEach(x => ins.run(userId, x));
    db.prepare('INSERT INTO streak_restores (user_id) VALUES (?)').run(userId);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return { days: days.length, left: restoresLeft(userId), streak: streakInfo(userId).current };
}
function streakFromDates(list, today, filled = []) {
  const set = new Set([...list, ...filled]), real = [...new Set(list)].sort();
  let cur = 0, d = set.has(today) ? today : addDays(today, -1);
  while (set.has(d)) { cur++; d = addDays(d, -1); }
  const sorted = [...set].sort();
  let longest = 0, run = 0, prev = null;
  for (const x of sorted) { run = prev && addDays(prev, 1) === x ? run + 1 : 1; longest = Math.max(longest, run); prev = x; }
  const last14 = [];
  for (let i = 13; i >= 0; i--) { const dd = addDays(today, -i); last14.push({ date: dd, on: set.has(dd) }); }
  return { current: cur, longest, activeDays: real.length, last: real[real.length - 1] || null, todayDone: set.has(today), last14 };
}
function streakInfo(userId) {
  const rows = db.prepare('SELECT day FROM activity WHERE user_id = ?').all(userId);
  return streakFromDates(rows.map(r => r.day), todayIST(), filledDays(userId));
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
function studentScores({ engagement = false, batchId = null } = {}) {
  const batch = getBatch(batchId) || firstBatch();
  const unlocked = unlockedDay(batch);
  const maxSoFar = maxScores(unlocked, batch.course_id).total || 1;
  const maxAll = maxScores(null, batch.course_id).total;
  const rows = db.prepare(`
    SELECT u.id, u.name, u.usn, u.email, u.branch, u.mobile, u.active, u.approved, u.undertaking_at, u.must_change, u.batch_id, u.paste_blocks,
      COALESCE((SELECT SUM(score) FROM challenge_subs WHERE user_id = u.id), 0) AS coding,
      COALESCE((SELECT SUM(score) FROM quiz_subs WHERE user_id = u.id), 0) AS quiz,
      COALESCE((SELECT SUM(marks) FROM assignment_subs WHERE user_id = u.id), 0) AS assign,
      COALESCE((SELECT SUM(marks) FROM projects WHERE user_id = u.id), 0) AS project,
      (SELECT COUNT(*) FROM projects WHERE user_id = u.id) AS projects_submitted
    FROM users u WHERE u.role = 'student' AND u.approved = 1 AND u.batch_id = ? ORDER BY u.name`).all(batch.id).map(r => ({ ...r }));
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
      const s = streakFromDates(by.get(r.id) || [], today, filledDays(r.id));
      r.restoresLeft = restoresLeft(r.id); r.canRestore = r.restoresLeft > 0 && missedDays(r.id).length > 0;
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
  todayIST, istNow, addDays, toMin, generateClassDates, unlockedDay, streakInfo, streakFromDates, touch, filledDays, restoresLeft, missedDays, restoreStreak,
  getBatch, firstBatch, batchState, fillBatch, holidaysOf, addHoliday, removeHoliday, courseTitle, plainName, getCourse, milestonesFor, courseHasWork, syncBatches, blankDays,
  levelFor, badgesFor, BADGES, FINAL_DAY: content.FINAL_DAY,
};
