// A course's day-by-day syllabus: read it, replace it, stretch or squeeze it to a new length,
// build it from a topic list, or ask Claude to write it.
const D = require('./db');
const { db, getCourse, syncBatches, courseHasWork, FINAL_DAY } = D;

const MIN_DAYS = 3, MAX_DAYS = 200;
const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const days = v => Math.max(MIN_DAYS, Math.min(MAX_DAYS, Math.floor(Number(v)) || 17));
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Lessons are shown as HTML, so keep only plain formatting tags and drop every attribute.
const TAGS = new Set(['h3', 'h4', 'p', 'ul', 'ol', 'li', 'pre', 'code', 'b', 'i', 'em', 'strong', 'br', 'table', 'tr', 'th', 'td']);
function clean(html) {
  return String(html ?? '').slice(0, 60000).split(/(<\/?[a-zA-Z][^<>]*>)/).map((part, i) => {
    if (i % 2 === 0) return part.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const m = part.match(/^<(\/?)([a-zA-Z0-9]+)/), tag = m[2].toLowerCase();
    return TAGS.has(tag) ? `<${m[1]}${tag}>` : '';
  }).join('');
}

const blank = n => ({ track: 'General', title: `Day ${n}`, summary: '', lesson: '', challenges: [], questions: [], assignments: [] });

function read(courseId) {
  const all = sql => db.prepare(sql).all(courseId);
  const chs = all('SELECT * FROM challenges WHERE course_id = ? ORDER BY id'), qs = all('SELECT * FROM questions WHERE course_id = ? ORDER BY id'), as = all('SELECT * FROM assignments WHERE course_id = ? ORDER BY id');
  return all('SELECT * FROM course_days WHERE course_id = ? ORDER BY day').map(d => ({
    track: d.track, title: d.title, summary: d.summary, lesson: d.lesson,
    challenges: chs.filter(x => x.day === d.day), questions: qs.filter(x => x.day === d.day), assignments: as.filter(x => x.day === d.day),
  }));
}

// Replaces the whole syllabus (the final test is kept). Refused once students have submitted work.
function replace(courseId, list) {
  if (courseHasWork(courseId)) throw new Error('Students have already submitted work in this course, so its syllabus cannot be replaced. Create a new course instead.');
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM course_days WHERE course_id = ?').run(courseId);
    db.prepare('DELETE FROM challenges WHERE course_id = ?').run(courseId);
    db.prepare('DELETE FROM batch_due WHERE assignment_id IN (SELECT id FROM assignments WHERE course_id = ?)').run(courseId);
    db.prepare('DELETE FROM assignments WHERE course_id = ?').run(courseId);
    db.prepare('DELETE FROM questions WHERE course_id = ? AND day <> ?').run(courseId, FINAL_DAY);
    const insDay = db.prepare('INSERT INTO course_days (course_id, day, track, title, summary, lesson) VALUES (?,?,?,?,?,?)');
    const insCh = db.prepare('INSERT INTO challenges (course_id, day, title, prompt, lang, starter, tests, marks) VALUES (?,?,?,?,?,?,?,?)');
    const insQ = db.prepare('INSERT INTO questions (course_id, day, text, options, answer, marks) VALUES (?,?,?,?,?,?)');
    const insA = db.prepare('INSERT INTO assignments (course_id, day, title, description, due_date, marks, kind) VALUES (?,?,?,?,NULL,?,?)');
    list.forEach((d, i) => {
      const n = i + 1;
      insDay.run(courseId, n, clip(d.track, 40) || 'General', clip(d.title, 150) || `Day ${n}`, clip(d.summary, 300), clean(d.lesson));
      d.challenges.forEach(c => insCh.run(courseId, n, clip(c.title, 150), clip(c.prompt, 3000), c.lang === 'javascript' ? 'javascript' : 'python', String(c.starter || ''), c.tests, c.marks || 10));
      d.questions.forEach(q => insQ.run(courseId, n, clip(q.text, 500), q.options, q.answer, q.marks || 2));
      d.assignments.forEach(a => insA.run(courseId, n, clip(a.title, 150), clip(a.description, 3000), a.marks || 20, a.kind === 'text' ? 'text' : 'link'));
    });
    db.prepare('UPDATE courses SET duration = ? WHERE id = ?').run(list.length, courseId);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  syncBatches(courseId);
}

// Squeeze: neighbouring days are merged. Stretch: extra practice and revision days follow each topic.
function fit(list, n) {
  const m = list.length;
  if (!m) return Array.from({ length: n }, (_, i) => blank(i + 1));
  if (n === m) return list;
  if (n < m) return Array.from({ length: n }, (_, i) => {
    const g = list.slice(Math.floor(i * m / n), Math.floor((i + 1) * m / n));
    return {
      track: g[0].track, title: g.map(d => d.title).join(' + '), summary: g.map(d => d.summary).filter(Boolean).join(' '),
      lesson: g.map(d => (g.length > 1 ? `<h3>${esc(d.title)}</h3>` : '') + (d.lesson || '')).join(''),
      challenges: g.flatMap(d => d.challenges), questions: g.flatMap(d => d.questions), assignments: g.flatMap(d => d.assignments),
    };
  });
  return list.flatMap((d, i) => {
    const slots = Math.floor((i + 1) * n / m) - Math.floor(i * n / m);
    return [d, ...Array.from({ length: slots - 1 }, (_, k) => ({
      // practice days repeat the topic's quiz and coding tasks, and the first one sets an assignment
      ...blank(0), questions: d.questions, challenges: d.challenges, track: d.track,
      assignments: k === 0 && d.lesson ? [{ title: `Practice: ${d.title}`, description: `Write your own small example or program on "${d.title}" and explain it in your own words.`, marks: 20, kind: 'text' }] : [], title: `${d.title}: practice ${k + 1}`, summary: `Revise and practise: ${d.title}.`,
      lesson: `<h3>Practice and revision</h3><p>Go through the lesson again, type each example yourself and then change it. Note what you still find difficult and ask your trainer.</p>${d.lesson || ''}`,
    }))];
  });
}

function resize(courseId, n) {
  const list = read(courseId);
  if (!courseHasWork(courseId)) return replace(courseId, fit(list, n));
  // students have work: only add days at the end, never move or remove existing ones
  if (n < list.length) throw new Error('Students have already submitted work in this course, so it cannot be made shorter. Create a new course instead.');
  const ins = db.prepare('INSERT INTO course_days (course_id, day, track, title, summary, lesson) VALUES (?,?,?,?,?,?)');
  for (let d = list.length + 1; d <= n; d++) ins.run(courseId, d, list[list.length - 1].track, `Day ${d}: practice and revision`, '', '<h3>Practice and revision</h3><p>Revise the earlier days and finish any open work.</p>');
  db.prepare('UPDATE courses SET duration = ? WHERE id = ?').run(n, courseId);
  syncBatches(courseId);
}

// The same course at another length, for a batch with its own dates. Returns the course id to use.
function sized(courseId, n) {
  const picked = getCourse(courseId);
  const base = (picked.base_id && db.prepare('SELECT * FROM courses WHERE id = ?').get(picked.base_id)) || picked;
  if (base.duration === n) return base.id;
  const made = db.prepare('SELECT id FROM courses WHERE base_id = ? AND duration = ? ORDER BY id').get(base.id, n);
  if (made) return made.id;
  let name = `${base.name} - ${n} days`;
  while (db.prepare('SELECT 1 FROM courses WHERE lower(name) = lower(?)').get(name)) name += ' (new)';
  const id = Number(db.prepare('INSERT INTO courses (name, duration, base_id) VALUES (?,?,?)').run(name, n, base.id).lastInsertRowid);
  replace(id, fit(read(base.id), n));
  db.prepare('INSERT INTO questions (course_id, day, text, options, answer, marks) SELECT ?, day, text, options, answer, marks FROM questions WHERE course_id = ? AND day = ?').run(id, base.id, FINAL_DAY);
  db.prepare('INSERT INTO practice_questions (course_id, level, title, prompt, lang, starter, tests) SELECT ?, level, title, prompt, lang, starter, tests FROM practice_questions WHERE course_id = ?').run(id, base.id);
  // with a key, Claude then writes new lessons for this length in place of the practice days
  if (process.env.ANTHROPIC_API_KEY) startGeneration(id, n, '');
  return id;
}

// One topic per line, spread over the chosen number of days, with a lesson outline to fill in.
function fromTopics(text, n) {
  const topics = String(text || '').split(/\r?\n/).map(t => clip(t, 100)).filter(Boolean);
  if (!topics.length) throw new Error('Write at least one topic, one per line');
  const outline = t => `<h3>What you will learn</h3><ul><li>${esc(t)}</li></ul><h3>Explanation</h3><p>Your trainer will add the explanation here.</p><h3>Try it</h3><p>Write a small example of your own.</p>`;
  return fit(topics.map(t => ({ ...blank(0), title: t, summary: `Learn ${t}.`, lesson: outline(t) })), n);
}

// ---------- arranging by hand ----------
// The last day any student has submitted something for (0 if none). Days after it can be removed safely.
function lastWorkDay(courseId) {
  const max = sql => db.prepare(sql).get(courseId).d || 0;
  return Math.max(
    max('SELECT MAX(c.day) d FROM challenge_subs s JOIN challenges c ON c.id = s.challenge_id WHERE c.course_id = ?'),
    max('SELECT MAX(a.day) d FROM assignment_subs s JOIN assignments a ON a.id = s.assignment_id WHERE a.course_id = ?'),
    max(`SELECT MAX(s.day) d FROM quiz_subs s JOIN users u ON u.id = s.user_id JOIN batches b ON b.id = u.batch_id WHERE b.course_id = ? AND s.day <> ${FINAL_DAY}`));
}

// Removes one day of a started course in place, so every other day keeps its ids and students' work.
function removeDay(courseId, day, count) {
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM batch_due WHERE assignment_id IN (SELECT id FROM assignments WHERE course_id = ? AND day = ?)').run(courseId, day);
    for (const t of ['challenges', 'questions', 'assignments', 'course_days']) db.prepare(`DELETE FROM ${t} WHERE course_id = ? AND day = ?`).run(courseId, day);
    // later days move up one, in order, so no two days share a number
    for (let d = day + 1; d <= count; d++)
      for (const t of ['challenges', 'questions', 'assignments', 'course_days']) db.prepare(`UPDATE ${t} SET day = ? WHERE course_id = ? AND day = ?`).run(d - 1, courseId, d);
    db.prepare('UPDATE courses SET duration = ? WHERE id = ?').run(count - 1, courseId);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  syncBatches(courseId);
}
// Move, add or remove one day. Once students have submitted work, days can only be added at the end.
function arrange(courseId, op, day) {
  const list = read(courseId), i = day - 1;
  if (op === 'add') {
    if (list.length >= MAX_DAYS) throw new Error(`A course can have at most ${MAX_DAYS} days`);
    return resize(courseId, list.length + 1);
  }
  if (courseHasWork(courseId)) {
    if (op !== 'remove') throw new Error('Students have already submitted work in this course, so days cannot be moved. You can still edit them.');
    if (!list[i]) throw new Error('No such day');
    if (day <= lastWorkDay(courseId)) throw new Error('Students have submitted work on this day or a later one, so it cannot be removed.');
    if (list.length <= MIN_DAYS) throw new Error(`A course needs at least ${MIN_DAYS} days`);
    return removeDay(courseId, day, list.length);
  }
  if (!list[i]) throw new Error('No such day');
  if (op === 'remove') {
    if (list.length <= MIN_DAYS) throw new Error(`A course needs at least ${MIN_DAYS} days`);
    list.splice(i, 1);
  } else {
    const j = op === 'up' ? i - 1 : i + 1;
    if (!list[j]) return;
    [list[i], list[j]] = [list[j], list[i]];
  }
  replace(courseId, list);
}

// everything on one day, for the editor
function readDay(courseId, day) {
  const d = db.prepare('SELECT day, track, title, summary, lesson FROM course_days WHERE course_id = ? AND day = ?').get(courseId, day);
  if (!d) return null;
  const all = t => db.prepare(`SELECT * FROM ${t} WHERE course_id = ? AND day = ? ORDER BY id`).all(courseId, day);
  return { ...d, questions: all('questions').map(q => ({ ...q, options: JSON.parse(q.options) })), challenges: all('challenges').map(x => ({ ...x, tests: JSON.parse(x.tests) })), assignments: all('assignments') };
}

// Saves a day's quiz, coding tasks and assignments. Items keep their id, so students' work stays attached.
function saveDayTasks(courseId, day, body) {
  const marks = (v, d) => Math.max(1, Math.min(100, Math.floor(Number(v)) || d));
  const rows = {
    questions: (body.questions || []).map((q, n) => {
      const text = clip(q.text, 500), options = (q.options || []).map(o => clip(o, 300)), answer = Number(q.answer);
      const filled = options.filter(Boolean);
      if (!text || filled.length < 2 || !options[answer]) throw new Error(`Quiz question ${n + 1}: write the question, at least two options, and choose a correct option that is not empty`);
      return { id: q.id, v: [text, JSON.stringify(filled), filled.indexOf(options[answer]), marks(q.marks, 2)] };
    }),
    challenges: (body.challenges || []).map((x, n) => {
      const tests = (x.tests || []).filter(t => String(t[0] || '').trim() && String(t[1] || '').trim());
      if (!clip(x.title, 150) || !tests.length) throw new Error(`Coding task ${n + 1}: write a title and at least one test`);
      return { id: x.id, v: [clip(x.title, 150), clip(x.prompt, 3000), x.lang === 'javascript' ? 'javascript' : 'python', String(x.starter || '').slice(0, 20000), JSON.stringify(tests), marks(x.marks, 10)] };
    }),
    assignments: (body.assignments || []).map((a, n) => {
      if (!clip(a.title, 150)) throw new Error(`Assignment ${n + 1}: write a title`);
      return { id: a.id, v: [clip(a.title, 150), clip(a.description, 3000), marks(a.marks, 20), a.kind === 'link' ? 'link' : 'text'] };
    }),
  };
  const cols = { questions: ['text', 'options', 'answer', 'marks'], challenges: ['title', 'prompt', 'lang', 'starter', 'tests', 'marks'], assignments: ['title', 'description', 'marks', 'kind'] };
  const subs = { challenges: 'SELECT 1 FROM challenge_subs WHERE challenge_id = ?', assignments: 'SELECT 1 FROM assignment_subs WHERE assignment_id = ?' };
  db.exec('BEGIN');
  try {
    for (const t of Object.keys(cols)) {
      if (!body[t]) continue;
      const keep = new Set(rows[t].map(r => Number(r.id)));
      for (const old of db.prepare(`SELECT id FROM ${t} WHERE course_id = ? AND day = ?`).all(courseId, day)) {
        if (keep.has(old.id)) continue;
        if (subs[t] && db.prepare(subs[t]).get(old.id)) throw new Error('Students have already submitted work for an item you removed, so it cannot be deleted');
        if (t === 'assignments') db.prepare('DELETE FROM batch_due WHERE assignment_id = ?').run(old.id);
        db.prepare(`DELETE FROM ${t} WHERE id = ?`).run(old.id);
      }
      for (const r of rows[t]) {
        if (r.id) db.prepare(`UPDATE ${t} SET ${cols[t].map(k => k + ' = ?').join(', ')} WHERE id = ? AND course_id = ? AND day = ?`).run(...r.v, Number(r.id), courseId, day);
        else db.prepare(`INSERT INTO ${t} (course_id, day, ${cols[t].join(', ')}) VALUES (?, ?, ${cols[t].map(() => '?').join(', ')})`).run(courseId, day, ...r.v);
      }
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  syncBatches(courseId); // new assignments get a deadline in every batch
}

// ---------- any AI chat, by copy and paste (no API key, no cost) ----------
const PART = 5; // days per request: small enough that a chat reply is not cut off
const written = d => d.lesson && !d.lesson.includes('Your trainer will add the explanation here.');

// the next request to copy: the first unwritten days, then the final test
function chatRequest(courseId) {
  const course = getCourse(courseId), n = course.duration;
  const list = db.prepare('SELECT day, title, lesson FROM course_days WHERE course_id = ? ORDER BY day').all(courseId);
  const done = list.filter(written), first = list.find(d => !written(d));
  const hasFinal = !!db.prepare('SELECT 1 FROM questions WHERE course_id = ? AND day = ?').get(courseId, FINAL_DAY);
  const info = { written: done.length, total: n, hasFinal };
  if (!first && hasFinal) return info;
  const from = first && first.day, to = first && Math.min(n, from + PART - 1);
  const wantFinal = !hasFinal && (!first || to === n);
  const dayShape = `=== DAY <number> ===
TITLE: <topic of the day>
MODULE: <short module name>
SUMMARY: <one sentence>
LESSON:
<a clear explanation for beginners in plain text, with worked examples. Start list items with "- ". Put code between a line CODE and a line ENDCODE>
QUIZ:
Q: <question>
A) <option>
B) <option>
C) <option>
D) <option>
ANSWER: <A, B, C or D>
(5 questions in this shape)
ASSIGNMENT: <one short practical task>`;
  const finalShape = `=== FINAL TEST ===
(10 questions covering the whole course, in the same Q / A) B) C) D) / ANSWER shape)`;
  info.label = first ? `days ${from} to ${to}${wantFinal ? ' and the final test' : ''}` : 'the final test';
  info.text = [
    `I am writing a ${n}-day training course called "${course.name}" for college students in India. Pace the whole course to exactly ${n} days.`,
    done.length ? `Days already written (continue from them, do not repeat them):\n${done.map(d => `${d.day}. ${d.title}`).join('\n')}` : '',
    first ? `Write days ${from} to ${to}${wantFinal ? ', then the final test' : ''}.` : 'Write the final test.',
    'Reply with only one code block, in exactly this format and nothing else. Do not use ``` anywhere inside it.',
    [first ? dayShape : '', wantFinal ? finalShape : ''].filter(Boolean).join('\n\n'),
  ].filter(Boolean).join('\n\n');
  return info;
}

function readQuiz(lines) {
  const out = [];
  let q = null;
  for (const line of lines) {
    const t = line.trim().replace(/\*\*/g, '');
    let m;
    if ((m = t.match(/^Q\s*\d*\s*[:.)]\s*(.+)/i))) out.push(q = { text: clip(m[1], 500), options: [], answer: -1 });
    else if (q && (m = t.match(/^\(?([A-F])[).]\s*(.+)/i))) q.options.push(clip(m[2], 300));
    else if (q && (m = t.match(/^ANSWER\s*[:\-]\s*\(?([A-F])/i))) q.answer = m[1].toUpperCase().charCodeAt(0) - 65;
  }
  return out.filter(x => x.options.length >= 2 && x.answer >= 0 && x.answer < x.options.length);
}

function lessonHtml(lines) {
  let html = '', para = [], items = [], code = null;
  const flush = () => {
    if (para.length) html += `<p>${para.map(esc).join('<br>')}</p>`;
    if (items.length) html += `<ul>${items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    para = []; items = [];
  };
  for (const line of lines) {
    const t = line.trim();
    if (code) { if (/^END\s?CODE$/i.test(t)) { html += `<pre><code>${esc(code.join('\n'))}</code></pre>`; code = null; } else code.push(line); }
    else if (/^CODE:?$/i.test(t)) { flush(); code = []; }
    else if (!t) flush();
    else if (/^[-*•]\s+/.test(t)) { if (para.length) flush(); items.push(t.replace(/^[-*•]\s+/, '')); }
    else { if (items.length) flush(); para.push(t.replace(/\*\*/g, '').replace(/^#+\s*/, '')); }
  }
  flush();
  if (code) html += `<pre><code>${esc(code.join('\n'))}</code></pre>`;
  return html;
}

// Reads a pasted reply. Only the days it contains are changed.
function importText(courseId, text) {
  if (courseHasWork(courseId)) throw new Error('Students have already submitted work in this course, so its days cannot be replaced.');
  const course = getCourse(courseId), blocks = [];
  let block = null;
  for (const line of String(text || '').replace(/\r/g, '').split('\n')) {
    if (/^\s*```/.test(line)) continue;
    const m = line.match(/^[\s#*]*={2,}\s*(?:DAY\s+(\d+)|(FINAL\s+TEST))\b/i);
    if (m) blocks.push(block = { day: m[2] ? FINAL_DAY : Number(m[1]), lines: [] });
    else if (block) block.lines.push(line);
  }
  const days = [], skipped = [];
  let final = null;
  for (const b of blocks) {
    if (b.day === FINAL_DAY) { final = readQuiz(b.lines); continue; }
    const d = { day: b.day, title: '', module: '', summary: '', lesson: [], quiz: [], assignment: [] };
    let part = null;
    for (const line of b.lines) {
      const m = line.match(/^[\s#*]*(TITLE|MODULE|SUMMARY|LESSON|QUIZ|ASSIGNMENT)\**\s*:\**\s*(.*)$/);
      if (m) {
        const key = m[1].toLowerCase();
        if (key === 'title' || key === 'module' || key === 'summary') { d[key] = m[2].trim(); part = null; }
        else { part = key; if (m[2].trim()) d[part].push(m[2]); }
      } else if (part) d[part].push(line);
    }
    const lesson = lessonHtml(d.lesson);
    // a reply cut off half way leaves a day with no lesson: it stays unwritten and is asked for again
    if (b.day < 1 || b.day > course.duration || !d.title || !lesson) { skipped.push(b.day); continue; }
    days.push({ ...d, lesson, quiz: readQuiz(d.quiz), assignment: d.assignment.join('\n').trim() });
  }
  if (!days.length && !(final && final.length)) throw new Error('No days were found in that text. Paste the whole reply, including the "=== DAY 1 ===" lines.');
  db.exec('BEGIN');
  try {
    const insQ = db.prepare('INSERT INTO questions (course_id, day, text, options, answer, marks) VALUES (?,?,?,?,?,2)');
    const wipeQ = db.prepare('DELETE FROM questions WHERE course_id = ? AND day = ?');
    days.forEach(d => {
      db.prepare('UPDATE course_days SET track = ?, title = ?, summary = ?, lesson = ? WHERE course_id = ? AND day = ?')
        .run(clip(d.module, 40) || 'General', clip(d.title, 150), clip(d.summary, 300), clean(d.lesson), courseId, d.day);
      wipeQ.run(courseId, d.day);
      db.prepare('DELETE FROM challenges WHERE course_id = ? AND day = ?').run(courseId, d.day);
      db.prepare('DELETE FROM batch_due WHERE assignment_id IN (SELECT id FROM assignments WHERE course_id = ? AND day = ?)').run(courseId, d.day);
      db.prepare('DELETE FROM assignments WHERE course_id = ? AND day = ?').run(courseId, d.day);
      d.quiz.forEach(q => insQ.run(courseId, d.day, q.text, JSON.stringify(q.options), q.answer));
      // one assignment every third day keeps the marking load sensible
      if (d.assignment && d.day % 3 === 0) db.prepare("INSERT INTO assignments (course_id, day, title, description, due_date, marks, kind) VALUES (?,?,?,?,NULL,20,'text')")
        .run(courseId, d.day, clip(`Day ${d.day}: ${d.title}`, 150), clip(d.assignment, 3000));
    });
    if (final && final.length) {
      wipeQ.run(courseId, FINAL_DAY);
      final.forEach(q => insQ.run(courseId, FINAL_DAY, q.text, JSON.stringify(q.options), q.answer));
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  syncBatches(courseId);
  return { days: days.length, final: final ? final.length : 0, skipped };
}

// ---------- writing the syllabus with Claude ----------
const obj = properties => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
const str = { type: 'string' }, int = { type: 'integer' }, arr = items => ({ type: 'array', items });
const OUTLINE = obj({ days: arr(obj({ track: str, title: str, summary: str })) });
const DETAIL = obj({ days: arr(obj({
  lesson: str,
  questions: arr(obj({ text: str, options: arr(str), answer: int })),
  challenges: arr(obj({ title: str, prompt: str, lang: { type: 'string', enum: ['python', 'javascript'] }, starter: str, tests: arr(obj({ expression: str, expected: str })) })),
  assignment: obj({ title: str, description: str }),
})) });

const testsOf = c => JSON.stringify(c.tests.map(t => [t.expression, t.expected]));
const okQuestion = q => q.options.length >= 2 && q.answer >= 0 && q.answer < q.options.length;
const EXTRAS = obj({
  final: arr(obj({ text: str, options: arr(str), answer: int })),
  practice: arr(obj({ level: { type: 'string', enum: ['easy', 'medium', 'hard'] }, title: str, prompt: str, lang: { type: 'string', enum: ['python', 'javascript'] }, starter: str, tests: arr(obj({ expression: str, expected: str })) })),
});

// one retry, so a single bad reply does not throw away a long run
const ask = (prompt, schema) => askClaude(prompt, schema).catch(() => askClaude(prompt, schema));
async function askClaude(prompt, schema) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST', signal: AbortSignal.timeout(280000),
    headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'anthropic-beta': 'server-side-fallback-2026-07-01' },
    body: JSON.stringify({
      model: process.env.CLAUDE_COURSE_MODEL || 'claude-opus-5-6', max_tokens: 16000, fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema } },
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  if (!r.ok) throw new Error(`Claude API error ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  if (j.stop_reason !== 'end_turn') throw new Error('Claude could not finish this part (' + j.stop_reason + '). Try again.');
  return JSON.parse(j.content.filter(b => b.type === 'text').map(b => b.text).join(''));
}

const jobs = new Map();
async function generate(courseId, n, about, job) {
  const course = getCourse(courseId);
  const intro = `You are writing a ${n}-day training course called "${course.name}" for college students in India.${about ? ` The trainer asks: ${about}` : ''}
Pace the content to exactly ${n} days: a short course keeps only the essentials, a long course goes deeper with fuller explanations, more practice and revision days.`;
  const outline = (await ask(`${intro}\nList all ${n} days in teaching order. For each give a track (a short module name, at most 4 different names), a title and a one-sentence summary.`, OUTLINE)).days.slice(0, n);
  if (outline.length !== n) throw new Error('Claude returned the wrong number of days. Try again.');
  const plan = outline.map((d, i) => `${i + 1}. ${d.title}`).join('\n');
  const out = [];
  for (let i = 0; i < n; i += 2) {
    const part = outline.slice(i, i + 2);
    const got = (await ask(`${intro}\nThe full plan is:\n${plan}\n\nWrite days ${i + 1} to ${i + part.length}, in order.
For each day:
- lesson: a clear explanation for beginners with worked examples, as HTML using only h3, p, ul, ol, li, pre, code and b tags.
- questions: 5 multiple-choice questions with 4 options; answer is the index (0 to 3) of the correct one.
- challenges: up to 2 small coding tasks, only if the day involves Python or JavaScript, otherwise an empty list. Each test is an expression and the exact value it must equal, written in that language (a Python literal, or JSON for JavaScript). Check that every expected value is correct.
- assignment: one short practical assignment.`, DETAIL)).days;
    if (got.length < part.length) throw new Error('Claude returned fewer days than asked. Try again.');
    part.forEach((d, k) => {
      const g = got[k];
      out.push({
        ...d, lesson: g.lesson,
        questions: g.questions.filter(okQuestion).map(q => ({ text: q.text, options: JSON.stringify(q.options), answer: q.answer })),
        challenges: g.challenges.filter(c => c.tests.length).map(c => ({ ...c, tests: testsOf(c) })),
        // one assignment every third day keeps the marking load sensible
        assignments: (i + k) % 3 === 2 && g.assignment.title ? [{ ...g.assignment, kind: 'text' }] : [],
      });
    });
    job.done = out.length;
  }
  const extra = await ask(`${intro}\nThe full plan is:\n${plan}\n\nWrite:
- final: 10 multiple-choice questions for the final test, covering the whole course, 4 options each; answer is the index (0 to 3).
- practice: extra coding questions, 2 easy, 2 medium and 2 hard, only if this course teaches Python or JavaScript, otherwise an empty list. Each test is an expression and the exact value it must equal, written in that language. Check that every expected value is correct.`, EXTRAS);
  replace(courseId, out);
  // the final test belongs to this course, so anything left over from before goes
  db.prepare('DELETE FROM questions WHERE course_id = ? AND day = ?').run(courseId, FINAL_DAY);
  const insQ = db.prepare('INSERT INTO questions (course_id, day, text, options, answer, marks) VALUES (?,?,?,?,?,2)');
  extra.final.filter(okQuestion).forEach(q => insQ.run(courseId, FINAL_DAY, clip(q.text, 500), JSON.stringify(q.options), q.answer));
  if (!db.prepare('SELECT 1 FROM practice_questions WHERE course_id = ?').get(courseId)) {
    const insP = db.prepare('INSERT INTO practice_questions (course_id, level, title, prompt, lang, starter, tests) VALUES (?,?,?,?,?,?,?)');
    extra.practice.filter(p => p.tests.length).forEach(p => insP.run(courseId, p.level, clip(p.title, 150), clip(p.prompt, 3000), p.lang, p.starter, testsOf(p)));
  }
}
// empties a course: blank days, no quizzes, tasks or final test
function clear(courseId) {
  replace(courseId, Array.from({ length: getCourse(courseId).duration }, (_, i) => blank(i + 1)));
  db.prepare('DELETE FROM questions WHERE course_id = ? AND day = ?').run(courseId, FINAL_DAY);
}
function startGeneration(courseId, n, about) {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('Set ANTHROPIC_API_KEY on the server to generate with Claude. You can still use a topic list or write the days yourself.');
  if (courseHasWork(courseId)) throw new Error('Students have already submitted work in this course. Create a new course instead.');
  if ((jobs.get(courseId) || {}).state === 'running') throw new Error('This course is already being written');
  const job = { state: 'running', done: 0, total: n };
  jobs.set(courseId, job);
  generate(courseId, n, about, job).then(() => { job.state = 'finished'; })
    .catch(e => { console.error('Course generation failed:', e.message); job.state = 'failed'; job.error = e.message; });
}

module.exports = {
  lastWorkDay, MIN_DAYS, MAX_DAYS, days, clean, read, replace, fit, sized, arrange, readDay, saveDayTasks, resize, fromTopics, clear, chatRequest, importText, startGeneration, jobs };
