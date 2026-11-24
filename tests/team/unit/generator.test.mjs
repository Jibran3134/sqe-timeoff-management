import {it,expect} from 'vitest';
import fs from 'node:fs';
import {parse} from 'yaml';
import {generate} from '../../../scripts/sqe/generate-api-data.mjs';
const spec=parse(fs.readFileSync(new URL('../../../openapi/leave-management.yaml',import.meta.url),'utf8'));
it('UNIT-GENERATOR deterministic cases merge EP/BVA aliases instead of double counting',()=>{
  const first=generate(spec),second=generate(spec);expect(first).toEqual(second);
  const keys=first.cases.map(c=>JSON.stringify([c.endpoint,c.method,c.location,c.field,c.value,!!c.omit,c.configuredLimit]));
  expect(new Set(keys).size).toBe(keys.length);
  const part=first.cases.filter(c=>c.field==='from_date_part');
  for(const value of [0,1,2,3,4])expect(part.some(c=>c.value===value&&c.techniques.includes('BVA'))).toBe(true);
});
it('UNIT-GENERATOR updated policy constraints regenerate different actual boundaries',()=>{
  const changed=structuredClone(spec);changed['x-sqe-policy'].remainingAllowance=2;changed['x-sqe-policy'].leaveTypeLimit=11;
  const generated=generate(changed).cases.filter(c=>c.location==='policy');
  expect(generated.filter(c=>c.field==='remainingAllowance').map(c=>c.value)).toEqual([1.5,2,2.5]);
  expect(generated.filter(c=>c.field==='leaveTypeLimit').map(c=>c.value)).toEqual([10.5,11,11.5]);
});
