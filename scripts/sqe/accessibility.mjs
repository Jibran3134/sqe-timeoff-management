import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {chromium,expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import lighthouse from 'lighthouse';
import {launch} from 'chrome-launcher';
const require=createRequire(import.meta.url);
const {createHarness}=require('../../tests/team/helpers/harness.cjs');
const stage=process.argv[2]||'after';
if(!['before','after'].includes(stage))throw new Error('Use before|after');
const directory=`evidence/runs/accessibility/${stage}`;fs.mkdirSync(directory,{recursive:true});
let h,chrome,browser;
async function login(page,role){
  await page.goto(h.base+'/login');await page.locator('#email_inp').fill(h.users[role].email);
  await page.locator('#pass_inp').fill(h.password);
  await Promise.all([page.waitForURL('**/calendar/'),page.locator('#submit_login').click()]);
}
async function main(){
  h=await createHarness();await h.leave();
  const local='C:/Program Files/Google/Chrome/Application/chrome.exe';
  chrome=await launch({chromePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||
    (fs.existsSync(local)?local:chromium.executablePath()),chromeFlags:['--headless','--no-sandbox','--disable-dev-shm-usage']});
  browser=await chromium.connectOverCDP(`http://127.0.0.1:${chrome.port}`);
  const context=browser.contexts()[0],page=await context.newPage(),summary=[];
  for(const screen of [
    {id:'calendar-employee',role:'employee',path:'/calendar/?year=2026',useCases:['UC01']},
    {id:'requests-employee',role:'employee',path:'/requests/',useCases:['UC02']},
    {id:'requests-supervisor',role:'supervisor',path:'/requests/',useCases:['UC03','UC04']}
  ]){
    await page.setViewportSize({width:1280,height:900});
    await context.clearCookies();await login(page,screen.role);await page.goto(h.base+screen.path);
    const axe=await new AxeBuilder({page}).analyze();
    fs.writeFileSync(`${directory}/${screen.id}-axe.json`,JSON.stringify(axe,null,2));
    const result=await lighthouse(h.base+screen.path,{port:chrome.port,disableStorageReset:true,
      onlyCategories:['accessibility','best-practices','seo'],output:['html','json'],logLevel:'error'});
    if(result.lhr.finalDisplayedUrl?.includes('/login'))throw new Error('Lighthouse lost the authenticated session');
    fs.writeFileSync(`${directory}/${screen.id}-lighthouse.html`,result.report[0]);
    fs.writeFileSync(`${directory}/${screen.id}-lighthouse.json`,result.report[1]);
    summary.push({...screen,violations:axe.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>n.target)})),
      lighthouse:Object.fromEntries(Object.entries(result.lhr.categories).map(([k,v])=>[k,v.score]))});
    if(screen.id==='calendar-employee'){
      await page.setViewportSize({width:1280,height:900});
      await page.goto(h.base+screen.path);await page.locator('[data-target="#book_leave_modal"]').first().click();
      await page.locator('#book_leave_modal').waitFor({state:'visible'});
      // Bootstrap focuses the modal after its fade finishes. Auditing while it
      // is translucent reports animation contrast rather than the settled form.
      await expect(page.locator('#book_leave_modal')).toBeFocused();
      const modal=await new AxeBuilder({page}).analyze();
      fs.writeFileSync(`${directory}/booking-modal-axe.json`,JSON.stringify(modal,null,2));
      summary.push({id:'booking-modal',role:'employee',useCases:['UC01'],
        violations:modal.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>n.target)}))});
    }
  }
  fs.writeFileSync(directory+'/summary.json',JSON.stringify({timestamp:new Date().toISOString(),stage,screens:summary},null,2));
  if(stage==='after'){
    const modal=summary.find(s=>s.id==='booking-modal');
    if(modal.violations.some(v=>['critical','serious'].includes(v.impact))){
      console.error('Improved booking screen still has serious/critical accessibility findings');process.exitCode=1;
    }
  }
}
main().catch(error=>{console.error(error);fs.writeFileSync(directory+'/error.json',JSON.stringify({error:error.stack},null,2));process.exitCode=1;})
.finally(async()=>{await browser?.close();await chrome?.kill();await h?.close();process.exit(process.exitCode||0);});
