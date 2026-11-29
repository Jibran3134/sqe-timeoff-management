import {it,expect,vi,afterEach} from 'vitest';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),load=require('../helpers/load-unit.cjs'),P=require('bluebird');
const Sequelize=require('sequelize');
const models={
  User:{tableName:'Users',attributes:{auto_approve:{type:Sequelize.BOOLEAN,defaultValue:false}}},
  Company:{tableName:'Companies',attributes:Object.fromEntries(['company_wide_message','timezone','mode','integration_api_token','integration_api_enabled','carry_over','is_team_view_hidden'].map(name=>[name,{field:name}]))},
  Department:{tableName:'Departments',attributes:{allowance:{type:Sequelize.INTEGER},is_accrued_allowance:{type:Sequelize.BOOLEAN}}},
  LeaveType:{tableName:'LeaveTypes',attributes:{sort_order:{type:Sequelize.INTEGER},auto_approve:{type:Sequelize.BOOLEAN,defaultValue:false}}},
  UserAllowanceAdjustment:{tableName:'user_allowance_adjustment',attributes:{carried_over_allowance:{type:Sequelize.INTEGER}}},
};
function qi(attributes={},dialect='sqlite') {
  const q={describeTable:vi.fn(()=>P.resolve(attributes)),sequelize:{getDialect:()=>dialect,query:vi.fn(()=>P.resolve([]))}};
  for(const name of ['createTable','addColumn','removeColumn','renameColumn','dropTable','renameTable','addIndex'])q[name]=vi.fn(()=>P.resolve());
  return q;
}
const migration=name=>load('migrations/'+name+'.js',{'lib/model/db/index.js':models});
// Several legacy up() functions don't return their promise. Wait for their
// scheduled callbacks as well; do not change the production migration to fit tests.
async function run(m,q,direction='up'){await m[direction](q,Sequelize);await P.delay(0);}
afterEach(()=>vi.restoreAllMocks());

const columns=[
  ['20170103144054-add_default_date_format','Companies','date_format'],
  ['20170530-add_auto_approve_flag_to_user','Users','auto_approve','User'],
  ['20171218-company-wide-message','Companies','company_wide_message','Company'],
  ['20171222-add-carry-over-allowance-column','user_allowance_adjustment','carried_over_allowance','UserAllowanceAdjustment'],
  ['20171228-add-time-zone-field-to-company','Companies','timezone','Company'],
  ['20180102-company-mode','Companies','mode','Company'],
  ['20180103-sort-order-for-leave-types','LeaveTypes','sort_order','LeaveType'],
  ['20180427-add-is_accrued_allowance-to-department','Departments','is_accrued_allowance','Department'],
  ['20181213-carry-over-conf','Companies','carry_over','Company'],
  ['20190629-add-is_team_view_hidden_field','Companies','is_team_view_hidden','Company'],
  ['20200204185448-add_auto_approve_flag_to_leave_type','LeaveTypes','auto_approve','LeaveType'],
];
for(const [name,table,column,model] of columns) {
  it(`UNIT-MIGRATION ${column} installs missing policy column and reverses it`,async()=>{
    const m=migration(name),q=qi();await run(m,q);
    expect(q.describeTable).toHaveBeenCalledWith(table);
    expect(q.addColumn).toHaveBeenCalledExactlyOnceWith(table,column,model?models[model].attributes[column]:{type:Sequelize.STRING,allowNull:false,defaultValue:'YYYY-MM-DD'});
    await run(m,q,'down');expect(q.removeColumn).toHaveBeenCalledExactlyOnceWith(table,column);
  });
  it(`UNIT-MIGRATION ${column} preserves an already installed column`,async()=>{
    const q=qi({[column]:{}});await run(migration(name),q);
    expect(q.addColumn).not.toHaveBeenCalled();expect(q.removeColumn).not.toHaveBeenCalled();
  });
}
it.each([{}, {integration_api_token:{}}, {integration_api_enabled:{}}, {integration_api_token:{},integration_api_enabled:{}}])('UNIT-MIGRATION integration token/enabled independently preserve existing columns %j',async attributes=>{
  const m=migration('20181119-integration-api-token-per-company'),q=qi(attributes);await run(m,q);
  const missing=['integration_api_token','integration_api_enabled'].filter(c=>!Object.hasOwn(attributes,c));
  expect(q.addColumn.mock.calls.map(c=>c[1])).toEqual(missing);
  for(const column of missing)expect(q.addColumn).toHaveBeenCalledWith('Companies',column,models.Company.attributes[column]);
  await run(m,q,'down');expect(q.removeColumn.mock.calls).toEqual([['Companies','integration_api_token'],['Companies','integration_api_enabled']]);
});
it.each(['sqlite','postgres'])('UNIT-MIGRATION allowance spelling upgrade keeps data on %s',async dialect=>{
  vi.spyOn(console,'log').mockImplementation(()=>{});vi.spyOn(console,'dir').mockImplementation(()=>{});
  const m=migration('20170329060832-rename_allowence_to_allowance'),q=qi({},dialect);await run(m,q);
  if(dialect==='sqlite'){
    expect(q.createTable).toHaveBeenCalledWith('Departments_backup',models.Department.attributes);
    expect(q.sequelize.query.mock.calls.map(c=>c[0])).toEqual(['PRAGMA foreign_keys=off;',expect.stringMatching(/INSERT INTO `Departments_backup`.*allowance\) SELECT .*allowence FROM `Departments`/),'PRAGMA foreign_keys=on;']);
    expect(q.renameTable).toHaveBeenCalledWith('Departments_backup','Departments');
    expect(q.addIndex.mock.calls).toEqual([['Departments',['companyId']],['Departments',['id']]]);
  }else expect(q.renameColumn).toHaveBeenCalledWith('Departments','allowence','allowance');
  await run(m,q,'down');expect(q.renameColumn).toHaveBeenLastCalledWith('Departments','allowance','allowence');
});
it('UNIT-MIGRATION already corrected allowance name is not rebuilt',async()=>{
  const q=qi({allowance:{}});await run(migration('20170329060832-rename_allowence_to_allowance'),q);expect(q.createTable).not.toHaveBeenCalled();expect(q.renameColumn).not.toHaveBeenCalled();
});
it.each([false,true])('UNIT-MIGRATION yearly adjustments copies legacy values only when present=%s',async exists=>{
  const m=migration('20171219-allowance-adjustment-per-year'),q=qi(exists?{adjustment:{}}:{});await run(m,q);
  expect(q.createTable).toHaveBeenCalledWith('user_allowance_adjustment',models.UserAllowanceAdjustment.attributes);
  if(exists)expect(q.sequelize.query).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/SELECT 2017 AS year, adjustment as adjustment, id as user_id.*FROM users/));
  else expect(q.sequelize.query).not.toHaveBeenCalled();
  await run(m,q,'down');expect(q.dropTable).not.toHaveBeenCalled();
});
it.each(['sqlite','postgres','absent'])('UNIT-MIGRATION remove old adjustment safely handles %s',async dialect=>{
  const m=migration('20171220-drop-adjustment-column-from-user'),q=qi(dialect==='absent'?{}:{adjustment:{}},dialect);await run(m,q);
  if(dialect==='sqlite'){
    expect(q.sequelize.query.mock.calls.map(c=>c[0])).toEqual(['PRAGMA foreign_keys=off;',expect.stringMatching(/INSERT INTO `Users_backup`.*SELECT .*FROM `Users`/),'PRAGMA foreign_keys=on;']);
    expect(q.renameTable).toHaveBeenCalledWith('Users_backup','Users');expect(q.addIndex).toHaveBeenCalledWith('Users',['companyId']);
  }else if(dialect==='postgres')expect(q.removeColumn).toHaveBeenCalledExactlyOnceWith('Users','adjustment');
  else {expect(q.createTable).not.toHaveBeenCalled();expect(q.removeColumn).not.toHaveBeenCalled();}
  await run(m,q,'down');
});
it.each(['UUID','VARCHAR'])('UNIT-MIGRATION API token storage upgrade handles %s',async type=>{
  const m=migration('20190118-chnage-type-value-for-api-token'),q=qi({integration_api_token:{type}});await run(m,q);
  if(type==='UUID')expect(q.createTable).not.toHaveBeenCalled();
  else {
    expect(q.createTable).toHaveBeenCalledWith('Companies_backup',models.Company.attributes);
    expect(q.sequelize.query.mock.calls.map(c=>c[0])).toEqual(['PRAGMA foreign_keys=off;',expect.stringMatching(/INSERT INTO `Companies_backup`.*integration_api_token.*SELECT .*FROM `Companies`/),'PRAGMA foreign_keys=on;']);
    expect(q.renameTable).toHaveBeenCalledWith('Companies_backup','Companies');expect(q.addIndex).toHaveBeenCalledWith('Companies',['id']);
  }
  await run(m,q,'down');
});
it('UNIT-MIGRATION email audit converts stored HTML bodies to readable text',async()=>{
  vi.spyOn(console,'log').mockImplementation(()=>{});
  const records=[{body:'<p>Hello <b>employee</b></p>',update:vi.fn(()=>P.resolve())},{body:'<p>Approved</p>',update:vi.fn(()=>P.resolve())}];
  const m=load('migrations/20191030-compress-email-audit.js',{'lib/model/db/index.js':{EmailAudit:{findAll:()=>P.resolve(records)}}});
  await m.up();expect(records[0].update).toHaveBeenCalledWith({body:'Hello employee'});expect(records[1].update).toHaveBeenCalledWith({body:'Approved'});await m.down();
});
