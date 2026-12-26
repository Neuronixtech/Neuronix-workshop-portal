'use strict';
// Set a new admin password without touching any other data:  node reset-admin.js
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const readline = require('readline');
const { DatabaseSync } = require('node:sqlite');

const file = path.join(process.env.DATA_DIR || path.join(__dirname, 'data'), 'workshop.db');
if (!fs.existsSync(file)) { console.error('No database found at ' + file); process.exit(1); }
const db = new DatabaseSync(file);
const admins = db.prepare("SELECT id, email FROM users WHERE role = 'admin' ORDER BY id").all();
if (!admins.length) { console.error('There is no admin account in this database.'); process.exit(1); }
const admin = admins[0];

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });
let hide = false;
rl._writeToOutput = s => { if (!hide) process.stdout.write(s); }; // do not show the password while typing
const lines = rl[Symbol.asyncIterator]();
async function ask(question) {
  process.stdout.write(question);
  hide = true;
  const { value } = await lines.next();
  hide = false;
  process.stdout.write('\n');
  return String(value || '');
}

(async () => {
  console.log('Admin email: ' + admin.email);
  const first = await ask('New password (8 characters or more): ');
  if (first.length < 8) throw new Error('Too short. Nothing was changed.');
  if ((await ask('Type it again: ')) !== first) throw new Error('The two passwords are different. Nothing was changed.');
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = `${salt}:${crypto.scryptSync(first, salt, 64).toString('hex')}`; // same format as db.js
  db.prepare('UPDATE users SET pass_hash = ?, active = 1, must_change = 0 WHERE id = ?').run(hash, admin.id);
  console.log('Password changed. Log in with ' + admin.email + ' and the new password.');
})().catch(e => { console.error(e.message); process.exitCode = 1; }).finally(() => rl.close());
