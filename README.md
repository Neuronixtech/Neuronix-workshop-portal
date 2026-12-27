# Neuronix Workshop Portal

A web portal for the 17-day Python to AI/ML workshop run by Neuronix Technology.
One app for trainers (admin panel) and students.

**Students can:** log in, sign the undertaking online, follow the 17-day plan, write and check Python and JavaScript code in the browser, take daily quizzes, submit projects, and see the scoreboard.

**Admin can:** create student logins (one by one or paste many), release days, add or edit quiz questions and coding challenges, review projects and give marks, see the live scoreboard, download a CSV, and create a private link to share the management report.

## 1. Run it on your computer

You need Node.js 22.13 or newer (https://nodejs.org).

```
npm install
ADMIN_EMAIL=you@neuronix.cloud ADMIN_PASSWORD=ChooseAStrongOne npm start
```

On Windows PowerShell:

```
npm install
$env:ADMIN_EMAIL="you@neuronix.cloud"; $env:ADMIN_PASSWORD="ChooseAStrongOne"; npm start
```

Open http://localhost:3000 and log in with that email and password.
If you do not set ADMIN_PASSWORD, one is created and printed in the terminal the first time.

The Python engine (Pyodide) is bundled, so coding works even when the college internet is slow.
On a college lab network, students can open `http://<your-computer-ip>:3000`.

## 2. Run the workshop

1. **Add students.** Admin > Students. Paste lines like `Asha Patil, 2SB23CS001, asha@college.edu, CSE`. The page shows each login once. Download the CSV and give each student their own email and password.
2. **First login.** Every new or reset student login uses the same default password (set `STUDENT_PASSWORD` to use another one). Students can change it under Account. They must sign the undertaking before they can start. Their signature (typed name, time, IP) is saved. The signed time shows on the Students page.
3. **Release days.** Admin > Overview > "Release next day" each morning. Students can only open days you have released.
4. **During the day.** Students read the lesson, solve coding challenges (Check and save), and take the quiz (one attempt). You can allow a quiz again from the student's page.
5. **Project days (Day 6, 11, 17).** Students submit their GitHub link on the Projects page. Admin > Projects: open the links and give marks and feedback.
6. **Report.** Admin > Scoreboard and Report. "Open report" gives a printable page (Print > Save as PDF). "Create private share link" gives management a live read-only link with no login. Withdraw the link any time.

## 3. Marks

| Part | Marks |
|---|---|
| Coding challenges | 10 each, in proportion to tests passed (best attempt counts) |
| Daily quiz | 2 per question, one attempt, checked on the server |
| Day 6 project | 50 |
| Day 11 project | 100 |
| Day 17 capstone | 100 |

Percentages on the scoreboard are out of the marks available up to the day you have released, so they stay fair during the workshop.
Quizzes and coding challenges are edited in Admin > Content. The starting content is in `content.js`; it only loads when the database is empty.

## 4. Put it online

The app needs a place to keep its database file (SQLite), so use a host with a disk that is not wiped.

**A small server (recommended, about 300 to 500 rupees a month).**
Any Ubuntu server with Node 22.13+: copy the folder, run `npm install --omit=dev`, set the environment variables from `.env.example`, start it with `pm2 start server.js`, and put Caddy or Nginx in front for HTTPS.

**Docker.**
```
docker build -t neuronix-portal .
docker run -d -p 3000:3000 -v nxdata:/data -e ADMIN_EMAIL=you@neuronix.cloud -e ADMIN_PASSWORD=ChooseAStrongOne neuronix-portal
```

**Render, Railway or similar.** Use the Dockerfile or `npm install` / `npm start`, and attach a persistent disk. Set DATA_DIR to the disk path (for example `/data`). Free plans that erase the disk on restart will lose your students and scores.

Always use HTTPS when students log in over the internet.

## 5. Back up

Copy the `data/workshop.db` file (stop the server first, or copy `workshop.db`, `workshop.db-wal` and `workshop.db-shm` together). Do this at the end of every day.

## 6. Good to know

- **Coding scores are checked in the student's browser.** This keeps your server safe because student code never runs on it. A determined student could tamper with their own coding score. Quiz and project marks cannot be tampered with. If you need strict coding scores, review submitted code (it is saved) or ask for the answers on the project days.
- **Share links are secret links.** Anyone who has one can read the report, which includes student names and USNs. Share it only with management and withdraw it after the review.
- **The online signature** records agreement, but students under 18 still need the parent or guardian to sign the printed undertaking. Have the undertaking reviewed by a lawyer before use.
- **Forgot the admin password?** Stop the server, set a new `ADMIN_PASSWORD`, and delete the admin row: `sqlite3 data/workshop.db "delete from users where role='admin'"`, then start again.
- Logins are blocked for 15 minutes after 10 wrong passwords from the same address.

## Courses, batches and practice

- **Admin > Settings** holds batches, courses, practice questions, workshop details, the no-paste switch and a database backup.
- A **batch** has a course, a from date and an optional to date. It has its own students, timetable, released days, deadlines, leaderboard, final test and report. Pick the batch you are managing from the list in the top bar. After the to date students can view but not submit.
- On the first start after this update, existing students, the timetable and released days become **Batch 1**.
- **Practice** has Easy, Medium and Hard questions for the batch course. It counts towards the streak, not marks.
- **No pasting:** students cannot paste or drag text into code and answer boxes (link boxes still accept it). Blocked tries are counted on the Students page. It deters copying but a determined student can get around it.
- New and reset student logins use the default student password; ask students to change it.
- Each **course** has its own length (3 to 90 days), lessons, quizzes, coding tasks, assignments, final test and project days. With `ANTHROPIC_API_KEY` set, adding a course makes Claude write its syllabus, final test and practice questions from the course name; without it the course starts empty. Only Python and JavaScript code can be run and checked in the portal.
- Without an API key, the syllabus page gives a ready-made request to paste into any AI chat; pasting the reply back fills 5 days at a time.
- On the syllabus page you can edit each day, build the days from a topic list, copy another course, or **Generate with Claude**. Generating needs `ANTHROPIC_API_KEY` on the server, is billed to that key, and uses `claude-opus-5-6` (change with `CLAUDE_COURSE_MODEL`). Check the lessons and answers before students see them.
- Changing the length stretches or squeezes the syllabus and every batch timetable. Once students have submitted work, days can only be added at the end.

## Files

- `server.js` web server and API
- `db.js` database, passwords and scoring
- `content.js` starting lessons, challenges, quizzes and the undertaking text
- `report.js` management report page
- `public/` the student and admin screens, Python and JavaScript runners

Neuronix Technology · web.neuronixtech.cloud · neuronixtechnologies@gmail.com · +91 91873 76646

## Version 2 additions

- **Student home**: animated dashboard with a 3D 17-day journey (drag to spin, click a day), today's mission, class countdown, trainer availability, streak, XP levels and 12 badges.
- **Classes page**: full 17-day timetable (date, time, venue, trainer, materials) and trainer office hours. All times are IST.
- **Assignments** with deadlines, submissions, late flag, grading and feedback. **Playground**: free Python/JavaScript compiler in the browser. Quizzes and graded coding challenges as before.
- **Nex study assistant** (chat bubble). Answers from a built-in knowledge base and the live portal data (class timing, deadlines, streak, score). Set `ANTHROPIC_API_KEY` to let Claude answer study questions (`CLAUDE_MODEL`, default `claude-haiku-5-5`). Students can press "Ask a trainer"; you answer on the **Doubts** page.
- **Admin**: students list with streak, level and last active (filter inactive 2+ days), Schedule editor (dates, times, venue, office hours, auto-release of days), Assignments, Reviews (assignments + projects), Doubts, announcements, richer report and CSV.
- **Motion switch** in the top bar turns animations and 3D off (also follows the device's reduced-motion setting).

### Before the workshop, please set
Venue, trainer name and class times for each day, and the office-hour slots, under **Admin > Schedule**. The defaults (10:00 to 16:00, Mon to Sat office hours 16:00 to 17:00, Sundays skipped) are placeholders.

### Capacity
Tested with 100 students logging in and working at the same time on one small server (2 CPU cores): no errors, normal pages answer in about 0.1 to 0.25 s. Each student downloads the Python engine (about 15 MB, served compressed and cached) the first time they run Python, so use a decent connection or serve it from the same college network.
