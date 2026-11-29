"""Capture live GitHub status using authenticated gh; never infer a successful run."""
import argparse,datetime,json,subprocess
from pathlib import Path
p=argparse.ArgumentParser();p.add_argument('--run',required=True);p.add_argument('--output',required=True);a=p.parse_args()
repo='Jibran3134/sqe-timeoff-management'
def gh(*args):return json.loads(subprocess.check_output(['gh',*args],encoding='utf-8'))
run=gh('run','view',a.run,'-R',repo,'--json','databaseId,headSha,status,conclusion,url,jobs,startedAt,updatedAt,event,headBranch')
pr=gh('pr','view','5','-R',repo,'--json','number,state,mergedAt,mergeCommit,url,headRefOid,statusCheckRollup,mergeStateStatus')
repository=gh('repo','view',repo,'--json','visibility,url,defaultBranchRef')
protection=gh('api','repos/'+repo+'/branches/main/protection')
assert protection['enforce_admins']['enabled']
assert 'Required SQE gate' in protection['required_status_checks']['contexts']
assert not protection['allow_force_pushes']['enabled']
issues=[gh('issue','view',str(n),'-R',repo,'--json','number,state,closedAt,url,title,labels') for n in [1,2,3,4,6]]
data={'capturedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'run':run,'pr':pr,'repository':repository,'protection':protection,'issues':issues,
 'deploymentScope':'No public cloud deployment claimed; the required hosted HTTPS job verifies an isolated production-mode TLS reverse proxy.'}
Path(a.output).write_text(json.dumps(data,indent=2)+'\n',encoding='utf-8')
print('Captured run '+str(run['databaseId'])+': '+run['status']+' / '+run['conclusion'])
