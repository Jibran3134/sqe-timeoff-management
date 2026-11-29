# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: workflows.spec.cjs >> UC01-A1 non-allowance type preserves vacation capacity
- Location: tests/team/e2e/workflows.spec.cjs:56:1

# Error details

```
TypeError: Cannot read properties of null (reading 'leaveTypeId')
```

# Test source

```ts
  1   | const {test,expect}=require('@playwright/test');
  2   | const {createHarness}=require('../helpers/harness.cjs');
  3   | let h;
  4   | test.beforeAll(async()=>{h=await createHarness();});
  5   | test.afterAll(async()=>{await h?.close();});
  6   | test.beforeEach(async()=>{await h.reset();});
  7   | async function login(page,role){
  8   |   await page.goto(h.browserBase+'/login');
  9   |   await page.locator('#email_inp').fill(h.users[role].email);
  10  |   await page.locator('#pass_inp').fill(h.password);
  11  |   await Promise.all([page.waitForURL('**/calendar/'),page.locator('#submit_login').click()]);
  12  | }
  13  | async function openForm(page,overrides={}){
  14  |   await page.locator('[data-target="#book_leave_modal"]').first().click();
  15  |   const form=page.locator('#book_leave_modal');
  16  |   const data=h.form(overrides);
  17  |   await form.locator('[name="leave_type"]').selectOption(data.leave_type);
  18  |   for(const field of ['from_date','to_date']){
  19  |     const input=form.locator(`[name="${field}"]`);
  20  |     await input.fill(''); await input.pressSequentially(data[field]); await input.press('Tab');
  21  |   }
  22  |   await form.locator('[name="from_date_part"]').selectOption(data.from_date_part);
  23  |   await form.locator('[name="to_date_part"]').selectOption(data.to_date_part);
  24  |   await form.locator('[name="reason"]').fill(data.reason);
  25  |   return form;
  26  | }
  27  | async function submit(page,form){await Promise.all([page.waitForNavigation(),form.locator('button[type="submit"]').click()]);}
  28  | function actionForm(page,action,id){return page.locator(`form[action="/requests/${action}/"]`)
  29  |   .filter({has:page.locator(`input[name="request"][value="${id}"]`)});}
  30  | async function clickAction(page,action,id){
  31  |   const form=actionForm(page,action,id);
  32  |   await Promise.all([page.waitForNavigation(),form.locator('[type="submit"]').click()]);
  33  | }
  34  | async function persisted(leave,status,count=1){await leave.reload(); expect(leave.status).toBe(status);expect(await h.db.Leave.count()).toBe(count);}
  35  | 
  36  | test('UC01-M ordinary request, keyboard task and pending persistence',async({page})=>{
  37  |   await login(page,'employee');
  38  |   await page.locator('[data-target="#book_leave_modal"]').first().click();
  39  |   const form=page.locator('#book_leave_modal');
  40  |   await expect(form).toBeFocused();
  41  |   const fields=['#leave_type','[name="from_date_part"]','#from','[name="to_date_part"]','#to','#leave_reason'];
  42  |   await page.keyboard.press('Tab'); await expect(form.locator('button.close')).toBeFocused();
  43  |   for(const selector of fields){
  44  |     await page.keyboard.press('Tab');await expect(form.locator(selector)).toBeFocused();
  45  |     if(selector==='#from'||selector==='#to'){
  46  |       await page.keyboard.press('ControlOrMeta+A');await page.keyboard.type('2026-12-07');
  47  |     }
  48  |     if(selector==='#leave_reason')await page.keyboard.type('Keyboard synthetic request');
  49  |   }
  50  |   await page.keyboard.press('Tab'); await expect(form.locator('button.btn-link')).toBeFocused();
  51  |   await page.keyboard.press('Tab'); await expect(form.locator('button[type="submit"]')).toBeFocused();
  52  |   await Promise.all([page.waitForNavigation(),page.keyboard.press('Enter')]);
  53  |   await expect(page.locator('body')).toContainText('New leave request was added');
  54  |   const leave=await h.db.Leave.findOne();expect(leave.userId).toBe(h.users.employee.id);await persisted(leave,1);
  55  | });
  56  | test('UC01-A1 non-allowance type preserves vacation capacity',async({page})=>{
  57  |   await login(page,'employee');await submit(page,await openForm(page,{leave_type:String(h.sick.id)}));
> 58  |   const leave=await h.db.Leave.findOne();expect(leave.leaveTypeId).toBe(h.sick.id);await persisted(leave,1);
      |                                                       ^ TypeError: Cannot read properties of null (reading 'leaveTypeId')
  59  |   expect(leave.get_deducted_days_number({user:h.users.employee,leave_type:h.sick,year:2026})).toBe(0);
  60  |   await expect(page.locator('body')).toContainText('New leave request was added');
  61  | });
  62  | test('UC01-A2 auto approval bypasses supervisor queue',async({page})=>{
  63  |   await h.users.employee.update({auto_approve:true}); await login(page,'employee');
  64  |   await submit(page,await openForm(page));await persisted(await h.db.Leave.findOne(),2);
  65  |   await expect(page.locator('body')).toContainText('New leave request was added');
  66  | });
  67  | test('UC01-E1 allowance rejection explains correction then success',async({page})=>{
  68  |   await h.department.update({allowance:0}); await login(page,'employee');
  69  |   await submit(page,await openForm(page));
  70  |   await expect(page.locator('body')).toContainText('longer than remaining allowance');
  71  |   expect(await h.db.Leave.count()).toBe(0);
  72  |   // Correct the rejected value to a non-allowance-consuming type, using the UI.
  73  |   await submit(page,await openForm(page,{leave_type:String(h.sick.id)}));
  74  |   await expect(page.locator('body')).toContainText('New leave request was added');
  75  |   const leave=await h.db.Leave.findOne();expect(leave.leaveTypeId).toBe(h.sick.id);await persisted(leave,1);
  76  | });
  77  | test('UC01-E2 overlap rejection preserves original record',async({page})=>{
  78  |   const leave=await h.leave();await login(page,'employee');await submit(page,await openForm(page));
  79  |   await expect(page.locator('body')).toContainText('Overlapping');await persisted(leave,1);
  80  | });
  81  | 
  82  | for(const scenario of [
  83  |   {id:'UC02-M',state:1,action:'cancel',expected:5,text:'canceled'},
  84  |   {id:'UC02-A1',state:2,action:'revoke',expected:4,text:'requested leave to be revoked'},
  85  |   {id:'UC02-A2',state:2,action:'revoke',expected:3,auto:true,text:'requested leave to be revoked'},
  86  |   {id:'UC02-E1',state:1,action:'cancel',expected:2,stale:2,text:'Failed to cancel'},
  87  |   {id:'UC02-E2',state:2,action:'revoke',expected:5,stale:5,text:'Failed to revoke'}
  88  | ]) test(`${scenario.id} own-request ${scenario.action}`,async({page})=>{
  89  |   if(scenario.auto)await h.users.employee.update({auto_approve:true});
  90  |   const leave=await h.leave(scenario.state);await login(page,'employee');await page.goto(h.browserBase+'/requests/');
  91  |   if(scenario.stale)await leave.update({status:scenario.stale});
  92  |   await clickAction(page,scenario.action,leave.id);
  93  |   await expect(page.locator('body')).toContainText(scenario.text);await persisted(leave,scenario.expected);
  94  | });
  95  | 
  96  | for(const action of ['approve','reject']){
  97  |   const uc=action==='approve'?'UC03':'UC04', normal=action==='approve'?2:3, revoke=action==='approve'?3:2;
  98  |   for(const scenario of [
  99  |     {id:'M',state:1,expected:normal},
  100 |     {id:'A1',state:4,expected:revoke},
  101 |     {id:'A2',state:1,expected:normal,role:action==='approve'?'secondary':'supervisor',multiple:true,details:true},
  102 |     {id:'E1',state:1,expected:action==='approve'?5:2,stale:action==='approve'?5:2},
  103 |     {id:'E2',state:1,expected:1,expired:true}
  104 |   ])test(`${uc}-${scenario.id} supervisor ${action}`,async({page,browser})=>{
  105 |     const leave=await h.leave(scenario.state);let other;
  106 |     if(scenario.multiple)other=await h.leave(1,{date_start:'2026-12-08',date_end:'2026-12-08'});
  107 |     await login(page,scenario.role||'supervisor');await page.goto(h.browserBase+'/requests/');
  108 |     await expect(actionForm(page,action,leave.id)).toBeVisible();
  109 |     if(scenario.details){
  110 |       await page.locator(`a[data-leave-id="${leave.id}"]`).first().click();
  111 |       await expect(page.locator('.popover')).toBeVisible();
  112 |       await page.locator('h1').click();
  113 |     }
  114 |     if(scenario.stale)await leave.update({status:scenario.stale});
  115 |     if(scenario.expired)await h.db.sequelize.models.Session.destroy({where:{}});
  116 |     await clickAction(page,action,leave.id);
  117 |     if(scenario.expired)await expect(page).toHaveURL(/login/);
  118 |     else await expect(page.locator('body')).toContainText(scenario.stale?`Failed to ${action}`:'was processed');
  119 |     await persisted(leave,scenario.expected,scenario.multiple?2:1);
  120 |     if(other){await other.reload();expect(other.status).toBe(1);}
  121 |     if(!scenario.stale&&!scenario.expired){
  122 |       const employeeContext=await browser.newContext();const employeePage=await employeeContext.newPage();
  123 |       await login(employeePage,'employee');await employeePage.goto(h.browserBase+'/requests/');
  124 |       const row=employeePage.locator('.leave-request-row').filter({has:employeePage.locator(`[data-leave-id="${leave.id}"]`)});
  125 |       await expect(row).toContainText(scenario.expected===2?'Approved':'Rejected');
  126 |       await employeeContext.close();
  127 |     }
  128 |   });
  129 | }
  130 | 
```