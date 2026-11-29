'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {assertDemoEnvironment, seed, reset, closeDatabase, emails, password} = require('./demo-db.cjs');

async function main() {
  assertDemoEnvironment();
  const originalEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    assert.throws(assertDemoEnvironment, /require NODE_ENV=development/);
  } finally {
    if (originalEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalEnv;
  }

  // Isolate verification from the actual demo database and assessment evidence.
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sqe-setup-'));
  require('../config/db.json').development.storage = path.join(temp, 'verify.sqlite');
  const db = require('../lib/model/db');
  let server;
  try {
    await seed(db);
    const counts = async () => Promise.all([db.Company.count(), db.User.count(), db.Leave.count()]);
    assert.deepEqual(await counts(), [1, 3, 1]);
    await seed(db);
    assert.deepEqual(await counts(), [1, 3, 1], 'Seeding twice must not duplicate records');
    await reset(db);
    assert.deepEqual(await counts(), [1, 3, 1], 'Reset must reproduce fixture counts');

    const users = await db.User.findAll({order: [['id', 'ASC']]});
    const [admin, supervisor, employee] = emails.map(email => users.find(user => user.email === email));
    assert.equal(admin.admin, true);
    assert.equal(supervisor.admin, false);
    assert.equal(employee.admin, false);
    assert.equal((await employee.promise_supervised_departments()).length, 0);
    assert((await supervisor.promise_supervised_users()).some(user => user.id === employee.id));
    const leave = await db.Leave.findOne();
    assert.equal(leave.userId, employee.id);
    assert.equal(leave.approverId, supervisor.id);
    assert.equal(leave.status, db.Leave.status_new());

    const app = require('../app');
    await db.sequelize.sync(); // Include the session model registered by app startup.
    server = await new Promise(resolve => {
      const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
    });
    const base = 'http://127.0.0.1:' + server.address().port;
    for (const email of emails) {
      const loginPage=await fetch(base+'/login');
      const initialCookie=loginPage.headers.getSetCookie().map(cookie=>cookie.split(';')[0]).join('; ');
      const token=/name="_csrf" value="([^"]+)"/.exec(await loginPage.text())[1];
      const response = await fetch(base + '/login', {
        method: 'POST',headers:{cookie:initialCookie}, body: new URLSearchParams({username: email, password,_csrf:token}), redirect: 'manual'
      });
      assert.equal(response.status, 302, email + ' login');
      assert.equal(response.headers.get('location'), '/');
      const cookies = response.headers.getSetCookie().map(cookie => cookie.split(';')[0]).join('; ');
      assert(cookies, 'Login must establish a session');
      const calendar = await fetch(base + '/calendar/', {headers: {cookie: cookies}, redirect: 'manual'});
      assert.equal(calendar.status, 200);
      assert.match(await calendar.text(), /Calendar/);
      const settings = await fetch(base + '/settings/', {headers: {cookie: cookies}, redirect: 'manual'});
      assert.equal(settings.status, email === emails[0] ? 200 : 303, email + ' settings permissions');
      if (email === emails[1]) {
        const requests = await fetch(base + '/requests/', {headers: {cookie: cookies}});
        assert.equal(requests.status, 200);
        const html = await requests.text();
        assert(html.includes('vpp="pending_for__employee@sqe.test"'), 'Supervisor must see employee pending row');
        assert(html.includes('data-leave-id="' + leave.id + '"'), 'Pending row must reference the seeded leave');
      }
    }
    assert.equal(await db.sequelize.models.Session.count(), 3, 'Three authenticated sessions must exist');
    await reset(db);
    assert.equal(await db.sequelize.models.Session.count(), 0, 'Reset must invalidate old login sessions');
    assert.deepEqual(await counts(), [1, 3, 1]);
    console.log('PASS: reset guard, isolated SQLite fixture, repeat seed/reset, session invalidation, distinct roles, all logins, calendars, settings access, supervisor pending request.');
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    await closeDatabase(db);
    for (const file of fs.readdirSync(temp)) fs.unlinkSync(path.join(temp, file));
    fs.rmdirSync(temp);
  }
}

// The legacy session store owns an interval with no application shutdown API.
// Exit after explicitly closing HTTP and SQLite resources.
main().then(() => process.exit(0), error => {console.error(error); process.exit(1);});
