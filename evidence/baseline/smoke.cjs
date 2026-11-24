const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
require('./preload.cjs');
const db = require('../timeoff-management-application/lib/model/db');
const { chromium } = require('playwright');
const base = 'http://127.0.0.1:3107';
const results = [];
let browser;
async function check(name, task) {
  try { const observed = await task(); results.push({name, status:'PASS', observed}); }
  catch (e) { results.push({name, status:'FAIL', observed:e.message}); }
  console.log(JSON.stringify(results.at(-1)));
}
async function main() {
  const tag = Date.now();
  const password = 'Synthetic-Test-2026!';
  const boss = await db.User.register_new_admin_user({email:`boss${tag}@example.test`,password,name:'Test',lastname:'Supervisor',company_name:'SQE Synthetic Assessment',country_code:'gb',timezone:'Asia/Karachi'});
  const employee = await db.User.create({email:`employee${tag}@example.test`,password:db.User.hashify_password(password),name:'Test',lastname:'Employee',activated:true,admin:false,auto_approve:false,start_date:'2026-01-01',companyId:boss.companyId,DepartmentId:boss.DepartmentId});
  const types = await db.LeaveType.findAll({where:{companyId:boss.companyId}});
  const type = types.find(t=>t.use_allowance && !t.auto_approve);
  assert(type, 'Need a default allowance-consuming leave type');
  browser = await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const emp = await browser.newContext();
  const admin = await browser.newContext();
  async function login(ctx, user) {
    const page = await ctx.newPage();
    await page.goto(base+'/login');
    await page.locator('#email_inp').fill(user.email);
    await page.locator('#pass_inp').fill(password);
    await Promise.all([page.waitForURL('**/calendar/'),page.locator('#submit_login').click()]);
    assert.match(await page.locator('body').innerText(),/Calendar/);
    return page;
  }
  let ep, ap;
  await check('Browser login and calendar render for employee and supervisor',async()=>{ep=await login(emp,employee);ap=await login(admin,boss);return 'Both authenticated calendars rendered';});
  const data = {leave_type:String(type.id),from_date:'2026-11-23',to_date:'2026-11-23',from_date_part:'1',to_date_part:'1',reason:'Synthetic assessment',redirect_back_to:'/calendar/'};
  const count = ()=>db.Leave.count({where:{userId:employee.id}});
  await check('Allowance rejection leaves persistent records unchanged',async()=>{
    const before=await count();
    const r=await emp.request.post(base+'/calendar/bookleave/',{form:{...data,to_date:'2026-12-31'}});
    assert.match(await r.text(),/longer than remaining allowance/);
    assert.equal(await count(),before);
    return 'Over-limit booking rejected; no new leave row';
  });
  let leave;
  await check('Browser employee submits leave; persistent pending record created',async()=>{
    await ep.locator('[data-target="#book_leave_modal"]').first().click();
    const form=ep.locator('#book_leave_modal');
    await form.locator('[name="leave_type"]').selectOption(String(type.id));
    for (const [name,value] of [['from_date',data.from_date],['to_date',data.to_date]]) {
      const input=form.locator(`[name="${name}"]`);
      await input.fill('');
      await input.pressSequentially(value);
      await input.press('Tab');
      assert.equal(await input.inputValue(),value);
    }
    await form.locator('[name="reason"]').fill(data.reason);
    await Promise.all([ep.waitForNavigation(),form.locator('button[type="submit"]').click()]);
    assert.match(await ep.locator('body').innerText(),/New leave request was added/);
    leave=await db.Leave.findOne({where:{userId:employee.id}});
    assert(leave);assert.equal(leave.status,1);
    assert.equal(new Date(leave.date_start).toISOString().slice(0,10),data.from_date);
    return {leaveId:leave.id,status:leave.status};
  });
  // If a UI selector fails, retain independent HTTP checks and report the UI failure honestly.
  if (!leave) {
    await emp.request.post(base+'/calendar/bookleave/',{form:data});
    leave=await db.Leave.findOne({where:{userId:employee.id}});
  }
  assert(leave,'Could not create a pending leave');
  await check('Repeated overlapping booking creates no duplicate',async()=>{const before=await count();await emp.request.post(base+'/calendar/bookleave/',{form:data});assert.equal(await count(),before);return 'Leave row count unchanged';});
  await check('Employee denied supervisor approval; state unchanged',async()=>{await emp.request.post(base+'/requests/approve/',{form:{request:String(leave.id)}});await leave.reload();assert.equal(leave.status,1);return 'Still pending after employee attempted approval';});
  await check('Supervisor browser approval changes the same persisted record',async()=>{
    await ap.goto(base+'/requests/');
    const form=ap.locator('form[action="/requests/approve/"]').filter({has:ap.locator(`input[value="${leave.id}"]`)});
    await Promise.all([ap.waitForNavigation(),form.locator('input[type="submit"]').click()]);
    assert.match(await ap.locator('body').innerText(),/was processed/);
    await leave.reload();assert.equal(leave.status,2);
    return {leaveId:leave.id,status:leave.status};
  });
  await check('Employee browser reads supervisor decision',async()=>{await ep.goto(base+'/requests/');assert.match(await ep.locator('.leave-request-row').filter({has:ep.locator(`[data-leave-id="${leave.id}"]`)}).innerText(),/Approved/);return 'Approved shown to employee';});
  await check('Repeated supervisor approval preserves state and row count',async()=>{const before=await count();await admin.request.post(base+'/requests/approve/',{form:{request:String(leave.id)}});await leave.reload();assert.equal(leave.status,2);assert.equal(await count(),before);return 'Approved; no duplicate';});
  await check('Unknown leave type rejected without writing a row',async()=>{const before=await count();await emp.request.post(base+'/calendar/bookleave/',{form:{...data,leave_type:'999999',from_date:'2026-11-24',to_date:'2026-11-24'}});assert.equal(await count(),before);return 'No new row';});
  await check('Auto-approval Boolean decision: all four condition combinations',async()=>{
    for(const user of [false,true]) for(const type of [false,true]) assert.equal(db.Leave.does_skip_approval({is_auto_approve:()=>user},{is_auto_approve:()=>type}),user||type);
    return '00=false; 01=true; 10=true; 11=true';
  });
  await check('Employee denied company settings; supervisor allowed',async()=>{const denied=await emp.request.get(base+'/settings/');const allowed=await admin.request.get(base+'/settings/');assert(!denied.url().includes('/settings/'));assert(allowed.url().includes('/settings/'));return {employee:denied.url(),supervisor:allowed.status()};});
  await check('Canceled leave cannot be revoked (invalid state transition)',async()=>{
    await emp.request.post(base+'/calendar/bookleave/',{form:{...data,from_date:'2026-11-24',to_date:'2026-11-24'}});
    const canceled=await db.Leave.findOne({where:{userId:employee.id},order:[['id','DESC']]});
    assert(canceled,'Second leave exists');
    await emp.request.post(base+'/requests/cancel/',{form:{request:String(canceled.id)}});
    await canceled.reload();assert.equal(canceled.status,5);
    await emp.request.post(base+'/requests/revoke/',{form:{request:String(canceled.id)}});
    await canceled.reload();assert.equal(canceled.status,5,`Expected canceled (5) to remain unchanged; observed ${canceled.status}`);
    return 'Canceled state preserved';
  });
  await ep.screenshot({path:path.join(__dirname,'employee-requests.png'),fullPage:true});
  await ap.screenshot({path:path.join(__dirname,'supervisor-requests.png'),fullPage:true});
  const cookies=await emp.cookies();
  results.push({name:'Session cookie observation on local HTTP',status:'OBSERVATION',observed:cookies.map(({name,httpOnly,secure,sameSite})=>({name,httpOnly,secure,sameSite}))});
}
main().catch(e=>{results.push({name:'Smoke harness setup/runtime',status:'ERROR',observed:e.stack});console.error(e);process.exitCode=1;}).finally(async()=>{
  fs.writeFileSync(path.join(__dirname,'smoke-results.json'),JSON.stringify({adaptation:'SQLite 5.1.7 injected; original app source unchanged; isolated synthetic database',results},null,2));
  if(results.some(r=>r.status==='FAIL'||r.status==='ERROR'))process.exitCode=1;
  if(browser)await browser.close();
  await db.sequelize.close();
});
