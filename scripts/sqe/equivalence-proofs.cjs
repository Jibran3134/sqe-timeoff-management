'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),moment=require('moment');
const results=[];
for(const date of ['0001-01-01','2024-02-29','2026-12-07','2027-01-01','9999-12-31']){
  const year=moment.utc(date),normal=year.format('YYYY'),mutated=year.format('');
  const parsedNormal=moment.utc(normal,'YYYY').year(),parsedMutated=moment.utc(mutated,'YYYY').year();
  assert.equal(parsedNormal,parsedMutated);
  results.push({date,normal,mutated,parsedNormal,parsedMutated});
}
const limitResults=[-1,0,1,10].map(limit=>({limit,original:!!(limit&&limit>0),mutated:!!(limit&&limit>=0)}));
for(const row of limitResults)assert.equal(row.original,row.mutated);
fs.mkdirSync('evidence/runs/mutation',{recursive:true});
fs.writeFileSync('evidence/runs/mutation/equivalence-proofs.json',JSON.stringify({
  scope:'Supported positive 1..9999 calendar years and integer leave-type limits; inspect installed Moment behavior',
  momentVersion:moment.version,yearFormatResults:results,limitResults,
  notes:'Sample proofs corroborate source reasoning; they do not prove every unrelated mutation equivalent.'},null,2));
console.log('Equivalent year-format and redundant truthiness-boundary behavior corroborated.');
