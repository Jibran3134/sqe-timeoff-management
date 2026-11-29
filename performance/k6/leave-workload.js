import http from 'k6/http';
import {check,sleep} from 'k6';
import exec from 'k6/execution';
import {Trend,Rate,Counter} from 'k6/metrics';
const latency=new Trend('steady_request_duration',true),failures=new Rate('steady_unexpected_failures'),completed=new Counter('steady_requests');
export const options={vus:Number(__ENV.VUS||1),duration:'65s',noCookiesReset:true,thresholds:{
  steady_request_duration:['p(95)<=500'],steady_unexpected_failures:['rate<0.01']},summaryTrendStats:['avg','min','med','max','p(95)']};
export default function(){
  if(__ITER===0){
    const login=http.get(__ENV.BASE_URL+'/login');
    const token=login.html().find('input[name="_csrf"]').attr('value');
    const response=http.post(__ENV.BASE_URL+'/login',{username:'supervisor@team.test',password:'SQE-Test-2026!',_csrf:token},{redirects:0});
    if(response.status!==302||response.headers.Location!=='/'||!response.cookies['connect.sid'])throw new Error('VU could not authenticate');
  }
  const response=http.get(__ENV.BASE_URL+'/requests/',{redirects:0});
  const valid=response.status===200 && response.body.includes('requests-to-approve-table') && response.body.includes('pending_for__load');
  check(response,{'authenticated queue rendered':()=>valid});
  if(exec.instance.currentTestRunDuration>=5000){latency.add(response.timings.duration);failures.add(!valid);completed.add(1);}
  sleep(0.2);
}
export function handleSummary(data){return {'/out/summary.json':JSON.stringify(data,null,2)};}
