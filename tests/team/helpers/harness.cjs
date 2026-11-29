'use strict';
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../../..');
let instance;

async function createHarness() {
  if (instance) return instance;
  // The upstream test environment is MySQL. Configure an isolated SQLite database
  // before loading any production module; never point tests at the demo database.
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sqe-team-'));
  const config = require('../../../config/db.json');
  const env = process.env.NODE_ENV || 'development';
  config[env] = {dialect: 'sqlite', storage: path.join(temp, 'team.sqlite'), logging: false};
  const app = require('../../../app');
  app.set('views', path.join(root, 'views'));
  const db = app.get('db_model');
  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, process.env.SQE_ZAP_PROXY||process.env.SQE_NETWORK_BIND==='1'?'0.0.0.0':'127.0.0.1', () => resolve(listener));
    listener.on('error', reject);
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const password = 'SQE-Test-2026!';
  const state = {app, db, base, password, temp, server, users: {}, type: null};
  state.browserBase = process.env.SQE_ZAP_PROXY ? base.replace('127.0.0.1','host.docker.internal') : base;
  state.reset = async () => {
    await db.sequelize.sync({force: true});
    const admin = await db.User.register_new_admin_user({
      email: 'admin@team.test', password, name: 'SQE', lastname: 'Admin', activated: true,
      start_date: '2025-01-01', company_name: 'SQE Isolated Tests', country_code: 'gb', timezone: 'Asia/Karachi'
    });
    const common = {password: db.User.hashify_password(password), activated: true, admin: false,
      auto_approve: false, start_date: '2025-01-01', companyId: admin.companyId, DepartmentId: admin.DepartmentId};
    const supervisor = await db.User.create({...common, email: 'supervisor@team.test', name: 'SQE', lastname: 'Supervisor'});
    const employee = await db.User.create({...common, email: 'employee@team.test', name: 'SQE', lastname: 'Employee'});
    const secondary = await db.User.create({...common, email: 'secondary@team.test', name: 'SQE', lastname: 'Secondary'});
    await db.Department.update({bossId: supervisor.id, allowance: 20}, {where: {id: admin.DepartmentId}});
    await db.DepartmentSupervisor.create({department_id: admin.DepartmentId, user_id: secondary.id});
    const otherDept = await db.Department.create({name: 'Unrelated department', companyId: admin.companyId, allowance: 20});
    const outsider = await db.User.create({...common, DepartmentId: otherDept.id,
      email: 'outsider@team.test', name: 'SQE', lastname: 'Outsider'});
    await otherDept.update({bossId: outsider.id});
    // Explicit calendar fixture: deterministic public holiday and weekdays.
    await db.BankHoliday.destroy({where: {companyId: admin.companyId}});
    await db.BankHoliday.create({name: 'Synthetic public holiday', date: '2026-12-25', companyId: admin.companyId});
    state.users = {admin, supervisor, employee, secondary, outsider};
    state.type = await db.LeaveType.findOne({where: {companyId: admin.companyId, name: 'Holiday'}});
    state.sick = await db.LeaveType.findOne({where: {companyId: admin.companyId, name: 'Sick Leave'}});
    state.department = await db.Department.findById(admin.DepartmentId);
    return state;
  };
  state.form = overrides => ({leave_type: String(state.type.id), from_date: '2026-12-07',
    to_date: '2026-12-07', from_date_part: '1', to_date_part: '1', reason: 'Team synthetic request',
    redirect_back_to: '/calendar/?year=2026', ...overrides});
  state.formForDays = (days, overrides = {}) => {
    assert(days > 0 && Number.isInteger(days * 2), 'Positive half-day increments required');
    const start = new Date('2026-12-07T00:00:00Z');
    const end = new Date(start);
    let count = 1;
    while (count < Math.ceil(days)) {
      end.setUTCDate(end.getUTCDate() + 1);
      if (![0,6].includes(end.getUTCDay()) && end.toISOString().slice(0,10) !== '2026-12-25') count++;
    }
    return state.form({to_date:end.toISOString().slice(0,10),
      ...(days===0.5?{from_date_part:'2',to_date_part:'2'}:days%1?{to_date_part:'2'}:{}),...overrides});
  };
  state.csrf = async cookie => {
    const page=await fetch(base+'/login',{headers:cookie?{cookie}:{}});
    const html=await page.text();
    const token=/name="_csrf" value="([^"]+)"/.exec(html)?.[1];
    assert(token,'CSRF form token missing');
    const responseCookie=page.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ');
    return {token,cookie:responseCookie||cookie};
  };
  state.login = async role => {
    const initial=await state.csrf();
    const response = await fetch(base + '/login', {method: 'POST',
      headers:{cookie:initial.cookie},
      body: new URLSearchParams({username: state.users[role].email, password,_csrf:initial.token}), redirect: 'manual'});
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), '/');
    const cookie = response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
    assert(cookie, 'Expected authenticated session');
    return cookie;
  };
  state.request = async (cookie, endpoint, form) => {
    if(form&&(cookie||['/login','/register','/forgot-password/','/reset-password/'].includes(endpoint))){
      const csrf=await state.csrf(cookie);cookie=csrf.cookie;
      form={...form,_csrf:csrf.token};
    }
    const response = await fetch(base + endpoint, {method: form ? 'POST' : 'GET',
      headers: cookie ? {cookie} : {}, body: form ? new URLSearchParams(form) : undefined, redirect: 'manual'});
    const location = response.headers.get('location');
    let html = await response.text();
    if (location && response.status >= 300 && response.status < 400) {
      const next = await fetch(new URL(location, base + endpoint), {headers: cookie ? {cookie} : {}, redirect: 'manual'});
      html = await next.text();
    }
    return {status: response.status, location, html};
  };
  state.book = async (cookie, overrides) => state.request(cookie, '/calendar/bookleave/', state.form(overrides));
  state.leave = async (status = 1, overrides = {}) => db.Leave.create({
    userId: state.users.employee.id, approverId: state.users.supervisor.id,
    leaveTypeId: state.type.id, status, date_start: '2026-12-07', date_end: '2026-12-07',
    day_part_start: 1, day_part_end: 1, ...overrides});
  state.close = async () => {
    await new Promise(resolve => server.close(resolve));
    // Test worker shutdown terminates the legacy session cleanup interval;
    // explicitly close owned HTTP and cached SQLite resources first.
    await require('../../../scripts/demo-db.cjs').closeDatabase(db);
    for (const file of fs.readdirSync(temp)) fs.unlinkSync(path.join(temp, file));
    fs.rmdirSync(temp);
    // Playwright reuses one Node worker across spec files. Native CommonJS
    // caches otherwise retain a closed Sequelize instance and Passport callbacks.
    for (const key of Object.keys(require.cache)) {
      if (key === path.join(root,'app.js') || key.startsWith(path.join(root,'lib') + path.sep) ||
          key.includes(path.sep+'node_modules'+path.sep+'passport'+path.sep)) delete require.cache[key];
    }
    instance = undefined;
  };
  instance = state;
  await state.reset();
  return state;
}
module.exports = {createHarness};
