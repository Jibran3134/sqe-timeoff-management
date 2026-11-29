const {test,expect}=require('@playwright/test');
const {createHarness}=require('../helpers/harness.cjs');
const fs=require('node:fs');
let h;
test.beforeAll(async()=>{h=await createHarness();});test.afterAll(async()=>{await h?.close();});
test.beforeEach(async()=>{await h.reset();});
for(const role of ['employee','supervisor','outsider','secondary'])test(`SEC-ROLE ${role} approval decision`,async({page})=>{
  const leave=await h.leave();await page.goto(h.browserBase+'/login');
  await page.locator('#email_inp').fill(h.users[role].email);await page.locator('#pass_inp').fill(h.password);
  await Promise.all([page.waitForURL('**/calendar/'),page.locator('#submit_login').click()]);
  const csrf=await page.locator('input[name="_csrf"]').first().inputValue();
  const response=await page.context().request.post(h.browserBase+'/requests/approve/',{form:{request:String(leave.id),_csrf:csrf}});
  expect(response.ok()).toBeTruthy();await leave.reload();
  const allowed=['supervisor','secondary'].includes(role);
  expect(leave.status).toBe(allowed?2:1);expect(await h.db.Leave.count()).toBe(1);
  const text=await response.text();expect(text).toContain(allowed?'was processed':'Failed to approve');
  const output=process.env.SQE_SECURITY_OUTPUT||'evidence/runs/security';
  fs.mkdirSync(`${output}/role-decisions`,{recursive:true});
  fs.writeFileSync(`${output}/role-decisions/${role}.json`,JSON.stringify({role,action:'approve employee leave',
    expected:allowed?'allow':'deny',observedState:leave.status,recordId:leave.id,responseStatus:response.status,
    passed:true,cookies:(await page.context().cookies()).map(({name,httpOnly,secure,sameSite})=>({name,httpOnly,secure,sameSite}))},null,2));
});
