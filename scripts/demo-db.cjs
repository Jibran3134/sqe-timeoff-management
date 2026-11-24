'use strict';

const path = require('node:path');
const root = path.resolve(__dirname, '..');
const databasePath = path.join(root, 'db.sqe.sqlite');
const password = 'SQE-Demo-2026!';
const emails = ['admin@sqe.test', 'supervisor@sqe.test', 'employee@sqe.test'];

function assertDemoEnvironment() {
  if (process.env.NODE_ENV && process.env.NODE_ENV !== 'development') {
    throw new Error('Demo database commands require NODE_ENV=development (or unset).');
  }
  const config = require('../config/db.json').development;
  if (config.dialect !== 'sqlite' || path.resolve(root, config.storage) !== databasePath) {
    throw new Error('Demo database commands only operate on the project db.sqe.sqlite file.');
  }
  process.chdir(root);
}

async function seed(db) {
  await db.sequelize.sync();
  const existing = await db.User.findAll({where: {email: {$in: emails}}});
  if (existing.length) {
    if (existing.length === emails.length && new Set(existing.map(user => user.email)).size === 3 &&
        new Set(existing.map(user => user.companyId)).size === 1) {
      console.log('Demo accounts already exist; existing data preserved. Use db:reset for a fresh fixture.');
      return;
    }
    throw new Error('Partial/conflicting demo accounts found. Use db:reset to recreate the local fixture.');
  }
  if (await db.Company.count()) {
    throw new Error('Database contains another company. Use db:reset to recreate the local fixture.');
  }

  const admin = await db.User.register_new_admin_user({
    email: emails[0], password, name: 'Demo', lastname: 'Administrator',
    activated: true, start_date: '2026-01-01',
    company_name: 'SQE Demo Company', country_code: 'gb', timezone: 'Asia/Karachi'
  });
  const common = {
    password: db.User.hashify_password(password), activated: true, admin: false,
    auto_approve: false, start_date: '2026-01-01',
    companyId: admin.companyId, DepartmentId: admin.DepartmentId
  };
  // Keep fixture writes atomic after the upstream company-registration helper.
  await db.sequelize.transaction(async transaction => {
    const supervisor = await db.User.create({
      ...common, email: emails[1], name: 'Demo', lastname: 'Supervisor'
    }, {transaction});
    const employee = await db.User.create({
      ...common, email: emails[2], name: 'Demo', lastname: 'Employee'
    }, {transaction});
    await db.Department.update({bossId: supervisor.id}, {
      where: {id: admin.DepartmentId}, transaction
    });
    const types = await db.LeaveType.findAll({where: {companyId: admin.companyId}, transaction});
    const holiday = types.find(type => type.use_allowance && !type.auto_approve);
    if (!holiday) throw new Error('Default allowance-consuming leave type is missing.');
    await db.Leave.create({
      userId: employee.id, approverId: supervisor.id, leaveTypeId: holiday.id,
      status: db.Leave.status_new(), date_start: '2026-12-07', date_end: '2026-12-07',
      day_part_start: db.Leave.leave_day_part_all(), day_part_end: db.Leave.leave_day_part_all(),
      employee_comment: 'SQE demo pending request'
    }, {transaction});
  });
  console.log('Seeded SQE Demo Company, three roles, and one pending request (2026-12-07).');
}

async function closeDatabase(db) {
  // Sequelize 3's SQLite manager does not close its cached default connection.
  const manager = db.sequelize.connectionManager;
  await Promise.all(Object.values(manager.connections).map(connection =>
    new Promise((resolve, reject) => connection.close(error => error ? reject(error) : resolve()))
  ));
  manager.connections = {};
  await db.sequelize.close();
}

async function reset(db) {
  // Sessions are registered by app startup, outside lib/model/db. Include the
  // same pinned store model so old logins cannot survive a fixture reset.
  db.sequelize.import(require.resolve('connect-session-sequelize/lib/model'));
  await db.sequelize.sync({force: true});
  await seed(db);
}

async function main() {
  const action = process.argv[2];
  if (!['seed', 'reset'].includes(action)) throw new Error('Usage: node scripts/demo-db.cjs seed|reset');
  assertDemoEnvironment();
  const db = require('../lib/model/db');
  try {
    if (action === 'reset') {
      console.log('Resetting local demo database: ' + databasePath);
      await reset(db);
    } else {
      await seed(db);
    }
    console.log('Demo logins: ' + emails.join(', ') + '\nDemo password: ' + password);
  } finally {
    await closeDatabase(db);
  }
}

if (require.main === module) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = {assertDemoEnvironment, seed, reset, closeDatabase, emails, password};
