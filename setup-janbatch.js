// One-time setup: a 45-day syllabus (Monday to Friday from 28 December 2026) for Jan Batch only.
//   node setup-janbatch.js <path to workshop.db>           only checks, changes nothing
//   node setup-janbatch.js <path to workshop.db> --apply   saves a backup, then applies
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const BATCH = 2, COURSE = 5, DAYS = 45, START = '2026-12-28', NAME = 'Python to AI/ML - 45 days';
const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'courses', 'jan-batch-45-days.json'), 'utf8'));

const file = process.argv[2], apply = process.argv.includes('--apply');
const stop = msg => { console.error('STOPPED, nothing was changed: ' + msg); process.exit(1); };
if (!file || !fs.existsSync(file)) stop('give the path to workshop.db');

const db = new DatabaseSync(file);
db.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON');
const count = sql => db.prepare(sql).get().c;

// Monday to Friday, starting on START
const dates = [];
for (const d = new Date(START + 'T00:00:00Z'); dates.length < DAYS; d.setUTCDate(d.getUTCDate() + 1))
  if (d.getUTCDay() % 6 !== 0) dates.push(d.toISOString().slice(0, 10));
const nextDay = s => new Date(Date.parse(s) + 864e5).toISOString().slice(0, 10);

function check() {
  const batch = db.prepare('SELECT * FROM batches WHERE id = ?').get(BATCH);
  const course = db.prepare('SELECT * FROM courses WHERE id = ?').get(COURSE);
  if (!batch || batch.name !== 'Jan Batch' || batch.course_id !== COURSE) stop('Jan Batch is not on the expected course');
  if (!course) stop('the Jan Batch course is missing');
  if (course.name === NAME && course.duration === DAYS) stop('this syllabus is already applied');
  if (count(`SELECT COUNT(*) c FROM batches WHERE course_id = ${COURSE}`) !== 1) stop('another batch also uses this course');
  const later = [
    `SELECT COUNT(*) c FROM challenge_subs s JOIN challenges x ON x.id = s.challenge_id WHERE x.course_id = ${COURSE} AND x.day > 1`,
    `SELECT COUNT(*) c FROM assignment_subs s JOIN assignments x ON x.id = s.assignment_id WHERE x.course_id = ${COURSE}`,
    `SELECT COUNT(*) c FROM quiz_subs s JOIN users u ON u.id = s.user_id WHERE u.batch_id = ${BATCH} AND s.day > 1 AND s.day <> 1000`,
    `SELECT COUNT(*) c FROM projects p JOIN users u ON u.id = p.user_id WHERE u.batch_id = ${BATCH}`,
  ];
  if (later.some(count)) stop('a Jan Batch student has already submitted work after Day 1');
  if (count(`SELECT COUNT(*) c FROM batch_classes WHERE batch_id = ${BATCH} AND day > ${DAYS} AND (COALESCE(notes,'') <> '' OR COALESCE(materials,'') <> '')`))
    stop(`a class after Day ${DAYS} has notes or materials`);
}

check();
console.log('Checks passed. Will change Jan Batch only:');
console.log(`  syllabus: Day 1 kept, Days 2-${DAYS} replaced`);
console.log(`  class dates: Monday to Friday, ${dates[0]} to ${dates[DAYS - 1]}`);
console.log(`  practice questions added: ${data.practice.length}`);
if (!apply) { console.log('Check only. Nothing was changed. Run again with --apply.'); process.exit(0); }

const backup = `${file}.before-janbatch-${Date.now()}`;
db.exec(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
console.log('Backup saved:', backup);

db.exec('BEGIN IMMEDIATE');
try {
  check();
  db.exec(`DELETE FROM batch_due WHERE assignment_id IN (SELECT id FROM assignments WHERE course_id = ${COURSE} AND day > 1)`);
  for (const t of ['challenges', 'assignments', 'course_days']) db.exec(`DELETE FROM ${t} WHERE course_id = ${COURSE} AND day > 1`);
  db.exec(`DELETE FROM questions WHERE course_id = ${COURSE} AND day > 1 AND day <> 1000`);

  const insDay = db.prepare('INSERT INTO course_days (course_id, day, track, title, summary, lesson) VALUES (?,?,?,?,?,?)');
  const insQ = db.prepare('INSERT INTO questions (course_id, day, text, options, answer, marks) VALUES (?,?,?,?,?,2)');
  const insC = db.prepare('INSERT INTO challenges (course_id, day, title, prompt, lang, starter, tests, marks) VALUES (?,?,?,?,?,?,?,10)');
  const insA = db.prepare('INSERT INTO assignments (course_id, day, title, description, due_date, marks, kind) VALUES (?,?,?,?,NULL,20,?)');
  for (const d of data.days) {
    insDay.run(COURSE, d.day, d.track, d.title, d.summary, d.lesson);
    d.questions.forEach(q => insQ.run(COURSE, d.day, q.text, JSON.stringify(q.options), q.answer));
    d.challenges.forEach(c => insC.run(COURSE, d.day, c.title, c.prompt, c.lang, c.starter, JSON.stringify(c.tests)));
    if (d.assignment) insA.run(COURSE, d.day, d.assignment.title, d.assignment.description, d.assignment.kind);
  }

  db.prepare('UPDATE courses SET name = ?, duration = ? WHERE id = ?').run(NAME, DAYS, COURSE);

  db.exec(`DELETE FROM batch_classes WHERE batch_id = ${BATCH} AND day > ${DAYS}`);
  const first = db.prepare('SELECT * FROM batch_classes WHERE batch_id = ? AND day = 1').get(BATCH) || { start_time: '10:00', end_time: '16:00', mode: 'Offline', trainer: 'Neuronix trainer' };
  const setDate = db.prepare('UPDATE batch_classes SET class_date = ? WHERE batch_id = ? AND day = ?');
  const insClass = db.prepare("INSERT INTO batch_classes (batch_id, day, class_date, start_time, end_time, mode, venue, trainer, notes, materials) VALUES (?,?,?,?,?,?,'',?,'','')");
  dates.forEach((date, i) => {
    if (!setDate.run(date, BATCH, i + 1).changes) insClass.run(BATCH, i + 1, date, first.start_time, first.end_time, first.mode, first.trainer);
  });
  for (const a of db.prepare('SELECT id, day FROM assignments WHERE course_id = ?').all(COURSE))
    db.prepare('INSERT OR REPLACE INTO batch_due VALUES (?,?,?)').run(BATCH, a.id, nextDay(dates[a.day - 1]));

  const insP = db.prepare('INSERT INTO practice_questions (course_id, level, title, prompt, lang, starter, tests) VALUES (?,?,?,?,?,?,?)');
  const has = db.prepare('SELECT 1 FROM practice_questions WHERE course_id = ? AND title = ?');
  for (const p of data.practice) if (!has.get(COURSE, p.title)) insP.run(COURSE, p.level, p.title, p.prompt, 'python', p.starter, JSON.stringify(p.tests));
  db.exec('COMMIT');
} catch (e) { db.exec('ROLLBACK'); stop(e.message); }
console.log(`Done. Jan Batch now has ${DAYS} days.`);
