'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const http=require('node:http'),https=require('node:https'),assert=require('node:assert/strict');
const output=process.env.SQE_HTTPS_OUTPUT||'evidence/runs/https';fs.mkdirSync(output,{recursive:true});
process.env.NODE_ENV='production';process.env.SESSION_SECRET=crypto.randomBytes(48).toString('base64');
process.env.TRUST_PROXY_CIDRS='loopback';
const {createHarness}=require('../../tests/team/helpers/harness.cjs');
let h,proxy;
async function main(){
  h=await createHarness();
  const cert=fs.readFileSync('.sqe/tls/cert.pem'),key=fs.readFileSync('.sqe/tls/key.pem');
  proxy=https.createServer({cert,key},(req,res)=>{
    const headers={...req.headers,host:req.headers.host,'x-forwarded-proto':'https','x-forwarded-host':req.headers.host};
    const upstream=http.request(new URL(req.url,h.base),{method:req.method,headers},incoming=>{res.writeHead(incoming.statusCode,incoming.headers);incoming.pipe(res);});
    upstream.on('error',()=>{res.writeHead(502);res.end();});req.pipe(upstream);
  });
  await new Promise(resolve=>proxy.listen(0,'127.0.0.1',resolve));
  const base='https://127.0.0.1:'+proxy.address().port;
  const checks=[];
  async function request(url,cookie,form){
    return new Promise((resolve,reject)=>{
      const data=form?new URLSearchParams(form).toString():undefined;
      const req=https.request(base+url,{method:form?'POST':'GET',ca:cert,rejectUnauthorized:true,
        headers:{...(cookie?{cookie}:{}),...(form?{'content-type':'application/x-www-form-urlencoded','content-length':Buffer.byteLength(data)}:{})}},res=>{
          const chunks=[];res.on('data',v=>chunks.push(v));res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,html:Buffer.concat(chunks).toString()}));
        });
      req.on('socket',socket=>socket.on('secureConnect',()=>assert.equal(socket.authorized,true)));
      req.on('error',reject);req.end(data);
    });
  }
  const cookieOf=response=>(response.headers['set-cookie']||[]).map(c=>c.split(';')[0]).join('; ');
  const tokenOf=response=>/name="_csrf" value="([^"]+)"/.exec(response.html)[1];
  async function login(role){
    const page=await request('/login');assert.equal(page.status,200);
    const cookie=page.headers['set-cookie'][0];assert.match(cookie,/; Secure/);assert.match(cookie,/; HttpOnly/);assert.match(cookie,/SameSite=Lax/);
    assert.equal(page.headers['strict-transport-security'],'max-age=31536000');
    assert.match(page.headers['content-security-policy'],/script-src 'self' 'nonce-/);
    const logged=await request('/login',cookieOf(page),{username:h.users[role].email,password:h.password,_csrf:tokenOf(page)});
    assert.equal(logged.status,302);assert.equal(logged.headers.location,'/');
    checks.push({role,login:'PASS',cookieAttributes:cookie.split(';').slice(1).map(s=>s.trim()),tlsCertificateValidated:true});
    return cookieOf(logged);
  }
  const employee=await login('employee'),calendar=await request('/calendar/',employee);assert.equal(calendar.status,200);
  const denied=await request('/calendar/bookleave/',employee,h.form());assert.equal(denied.status,403);assert.equal(await h.db.Leave.count(),0);
  const booked=await request('/calendar/bookleave/',employee,{...h.form(),_csrf:tokenOf(calendar)});assert.equal(booked.status,302);
  const leave=await h.db.Leave.findOne();assert.equal(leave.status,1);
  const supervisor=await login('supervisor'),queue=await request('/requests/',supervisor);
  const decision=await request('/requests/approve/',supervisor,{request:String(leave.id),_csrf:tokenOf(queue)});assert.equal(decision.status,302);
  await leave.reload();assert.equal(leave.status,2);assert.equal(leave.approverId,h.users.supervisor.id);assert.equal(await h.db.Leave.count(),1);
  const plain=await fetch(h.base+'/login');assert.equal(plain.headers.get('set-cookie'),null);
  const report={status:'PASS',recordedAt:new Date().toISOString(),environment:'Isolated production-mode application behind a real loopback TLS reverse proxy; synthetic SQLite data only',
    tls:'Client explicitly trusts the assessment certificate and validates its SAN/chain; no rejectUnauthorized=false',checks,
    workflow:'Employee submission and supervisor approval preserve one saved record',csrfMissingToken:'403 with zero writes',secureCookieOverPlainHttp:'Not issued',
    hsts:'max-age=31536000',limitations:'This verifies the local production/proxy configuration, not an unrelated Railway application or an internet-hosted deployment.'};
  fs.writeFileSync(path.join(output,'verification.json'),JSON.stringify(report,null,2));console.log('PASS: verified TLS, Secure/HttpOnly/SameSite cookies, HSTS, CSP, CSRF rejection and same-record leave workflow behind the proxy.');
}
main().catch(error=>{console.error(error.stack);process.exitCode=1;}).finally(async()=>{if(proxy)await new Promise(resolve=>proxy.close(resolve));await h?.close();process.exit(process.exitCode||0);});
