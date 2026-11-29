const {test,expect}=require('@playwright/test');
const {createHarness}=require('../helpers/harness.cjs');
const fs=require('node:fs');
const path=require('node:path');
const output=process.env.SQE_SECURITY_OUTPUT||'evidence/runs/security';
let h,record;
test.beforeAll(async()=>{h=await createHarness();});
test.afterAll(async()=>{await h?.close();});
test.beforeEach(async()=>{await h.reset();record={};});
test.afterEach(async({page},info)=>{
  const destination=path.join(output,'ui-access');fs.mkdirSync(destination,{recursive:true});
  const id=info.title.split(' ')[0],screenshot=path.join(destination,id+'.png');
  await page.screenshot({path:screenshot,fullPage:true}).catch(()=>{});
  fs.writeFileSync(path.join(destination,id+'.json'),JSON.stringify({...record,id,test:info.title,
    actual:record.actual||'Assertion did not complete; inspect error and Playwright report',
    passed:info.status==='passed',errors:info.errors.map(e=>e.message),screenshot,
    capturedAt:new Date().toISOString(),method:'Normal browser navigation and visible controls; no crafted requests'},null,2));
});
async function login(page,role){
  const response=await page.goto(h.browserBase+'/login');
  record.responseHeaders=Object.fromEntries(['x-powered-by','x-frame-options','content-security-policy',
    'x-content-type-options','referrer-policy','strict-transport-security'].map(name=>[name,response.headers()[name]||null]));
  await page.locator('#email_inp').fill(h.users[role].email);await page.locator('#pass_inp').fill(h.password);
  const [loginResponse]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/login'),
    page.locator('#submit_login').click()]);
  await page.waitForURL('**/calendar/');
  const cookie=(await loginResponse.headersArray()).filter(x=>x.name.toLowerCase()==='set-cookie').map(x=>x.value).join(';');
  record.cookieAttributes={serverHttpOnly:/;\s*HttpOnly/i.test(cookie),serverSecure:/;\s*Secure/i.test(cookie),
    serverSameSite:/;\s*SameSite=([^;]+)/i.exec(cookie)?.[1]||'absent',
    browser:(await page.context().cookies()).map(({name,httpOnly,secure,sameSite})=>({name,httpOnly,secure,sameSite}))};
}
async function persisted(leave,status){await leave.reload();expect(leave.status).toBe(status);expect(await h.db.Leave.count()).toBe(1);}
for(const role of ['employee','supervisor'])test(`SEC-UI-${role==='employee'?'01':'02'} ${role} submits own leave`,async({page})=>{
  record={role,workflow:'A',action:'Submit own valid leave through booking form',expected:'Allow; exactly one own pending record'};
  await login(page,role);await page.locator('[data-target="#book_leave_modal"]').first().click();
  const form=page.locator('#book_leave_modal');await expect(form).toBeFocused();
  // A supervisor's form permits managed-employee booking; explicitly select self.
  const selector=form.locator('select[name="user"]');
  if(await selector.count()){
    const option=selector.locator('option').filter({hasText:h.users[role].full_name()});
    if(await option.count()===1)await selector.selectOption(await option.getAttribute('value'));
  }
  await form.locator('[name="leave_type"]').selectOption(String(h.type.id));
  for(const field of ['from_date','to_date']){const input=form.locator(`[name="${field}"]`);
    await input.fill('2026-12-07');await input.press('End');await input.press('Tab');await expect(input).toHaveValue('2026-12-07');}
  await form.locator('[name="reason"]').fill('Section 4 synthetic security assessment');
  await Promise.all([page.waitForNavigation(),form.locator('button[type="submit"]').click()]);
  await expect(page.locator('body')).toContainText('New leave request was added');
  const leave=await h.db.Leave.findOne();expect(leave.userId).toBe(h.users[role].id);await persisted(leave,1);
  record.actual='Allowed; confirmation visible; exactly one own pending record';record.recordId=leave.id;
});
test('SEC-UI-03 employee cannot decide pending requests',async({page})=>{
  record={role:'employee',workflow:'B',action:'Open own requests and inspect decision controls',expected:'Deny; no approve/reject controls and original request unchanged'};
  const leave=await h.leave();await login(page,'employee');await page.goto(h.browserBase+'/requests/');
  await expect(page.locator('form[action="/requests/approve/"]')).toHaveCount(0);
  await expect(page.locator('form[action="/requests/reject/"]')).toHaveCount(0);
  await expect(page.locator('body')).toContainText('There are no leave requests to decide on');await persisted(leave,1);
  record.actual='Denied in normal UI; decision controls absent and row remains pending';record.recordId=leave.id;
});
test('SEC-UI-04 employee cannot open company settings',async({page})=>{
  record={role:'employee',workflow:'A+B',action:'Navigate to company settings',expected:'Deny; redirect to calendar; company unchanged'};
  const company=await h.db.Company.findById(h.users.employee.companyId),before=company.name;
  await login(page,'employee');await page.goto(h.browserBase+'/settings/');await expect(page).toHaveURL(/\/calendar\//);
  await company.reload();expect(company.name).toBe(before);expect(await h.db.Leave.count()).toBe(0);
  record.actual='Denied; calendar shown and company name unchanged';
});
for(const action of ['approve','reject'])test(`SEC-UI-${action==='approve'?'05':'06'} supervisor ${action}s supervised leave`,async({page})=>{
  record={role:'supervisor',workflow:'B',action:`${action} supervised pending request using visible button`,expected:`Allow; same record becomes ${action==='approve'?'approved':'rejected'}`};
  const leave=await h.leave();await login(page,'supervisor');await page.goto(h.browserBase+'/requests/');
  const form=page.locator(`form[action="/requests/${action}/"]`).filter({has:page.locator(`input[name="request"][value="${leave.id}"]`)});
  await expect(form).toBeVisible();await Promise.all([page.waitForNavigation(),form.locator('[type="submit"]').click()]);
  await expect(page.locator('body')).toContainText('was processed');await persisted(leave,action==='approve'?2:3);
  expect(leave.approverId).toBe(h.users.supervisor.id);
  record.actual=`Allowed; same record persisted as ${action==='approve'?'approved':'rejected'} with supervisor ID`;record.recordId=leave.id;
});
