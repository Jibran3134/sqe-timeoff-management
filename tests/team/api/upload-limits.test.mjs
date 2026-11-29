import {beforeAll,afterAll,it,expect} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{createHarness}=require('../helpers/harness.cjs');
let h;
beforeAll(async()=>{h=await createHarness();});
afterAll(async()=>{await h?.close();});
it('API-UPLOAD real multipart import accepts a small CSV and rejects oversized file/field data before database writes',async()=>{
  const cookie=await h.login('admin');
  const submit=async(file,field)=>{
    const csrf=await h.csrf(cookie);
    const body=new FormData();body.set('_csrf',csrf.token);body.set('users_import',new Blob([file],{type:'text/csv'}),'users.csv');
    if(field)body.set('description',field);
    const response=await fetch(h.base+'/users/import/',{method:'POST',headers:{cookie},body,redirect:'manual'});
    expect(response.status).toBe(302);expect(response.headers.get('location')).toBe('/users/import/');
    await response.text();
    return (await h.request(cookie,'/users/import/')).html;
  };
  const csv=`email,lastname,name,department\nimported@team.test,User,Imported,${h.department.name}\n`;
  const count=await h.db.User.count();
  expect(await submit(csv)).toContain('Successfully imported');
  expect(await h.db.User.count()).toBe(count+1);
  expect((await h.db.User.find_by_email('imported@team.test')).password).toMatch(/^scrypt\$/);
  for(const [file,field] of [['x'.repeat(2097153),undefined],[csv,'x'.repeat(65537)]]){
    expect(await submit(file,field)).toContain('Failed to import');
    expect(await h.db.User.count()).toBe(count+1);
  }
});
