const assert = require('node:assert/strict');
const {test} = require('node:test');
const path = require('node:path');
global.window = global;
global.uid = ()=>crypto.randomUUID();
global.today = ()=>'2026-10-12';
for (const file of [
  'modules/registry','modules/workorder/model','modules/workorder/snapshot','modules/workorder/analytics',
  'modules/waketime/value','core/dashboard/week','core/analysis-lab/timescale',
  'core/analysis-lab/experiments','core/analysis-lab/history','local'
]) require(path.resolve(__dirname,'../../src',file+'.js'));

test('空库不带记录，示例只在内存生成',()=>{
  const data = Offline.blank();
  const before = JSON.stringify(data);
  assert.equal(data.workorderBoard.tasks.length,0);
  assert.deepEqual(ZhiwoWeek.imported(data),{waketime:false,fitness:false});
  assert.equal(ZhiwoHistory.example().rows.length,168);
  assert.ok(WorkAnalytics.example(today()).tasks.length);
  assert.equal(JSON.stringify(data),before);
});

test('本机工单新建、打勾、导出和重复导入',()=>{
  const created = WorkModel.put(WorkModel.empty(),'tasks',{title:'合成条目',scheduledDate:today()});
  const board = WorkModel.record(created,created.tasks[0].id,'done');
  const pack = WorkSnapshot.extract(board);
  const {next} = Offline.preview(Offline.blank(),pack);
  assert.equal(next.workorderBoard.tasks[0].done,true);
  assert.deepEqual(Offline.preview(next,pack).next,next);
  assert.deepEqual(Offline.restore(JSON.parse(JSON.stringify(next))),next);
});

test('作息跨午夜归入醒来日，重复导入只统计一次',()=>{
  const hour = 3600000;
  const pack = {
    settings:{categories:[{id:'work',name:'专注工作'}]},
    cycles:[{id:'a',timeZone:'Asia/Shanghai',sleepAtMs:Date.parse('2026-10-11T15:00Z'),wakeAtMs:Date.parse('2026-10-11T23:00Z')}],
    trend:[{id:'a',wakeDate:today()}],
    cycleSummaries:[{cycleId:'a',totalSleepMs:8*hour,awakeMs:9*hour,categoryMs:{work:3*hour}}]
  };
  const {next} = Offline.preview(Offline.blank(),pack);
  const {cycles} = Offline.preview(next,pack).next;
  assert.deepEqual(ZhiwoWeek.imported(next),{waketime:true,fitness:false});
  assert.equal(cycles.length,1);
  assert.deepEqual(Offline.preview(Offline.blank(),{...pack,trend:[]}).next.cycles,cycles);
  const [day] = ZhiwoWeek.sleepDays([today()],cycles);
  assert.equal(day.sleep,8*hour);
  assert.equal(day.values[0],3*hour);
  assert.equal(day.bedtime,23*60);
});

test('训练排除热身和跳过，保留小数重量及便签',()=>{
  const set = {name:'杠铃深蹲',load:77.25,reps:8};
  const pack = {format:'fitness-mobile',version:1,data:{sessions:{
    [today()]:{logs:[set,{...set,skip:true},{...set,warmup:true}]}
  },trainingNotes:[{day:today(),text:'合成便签'}]}};
  const {next} = Offline.preview(Offline.blank(),pack);
  const [day] = ZhiwoWeek.training([today()],next.fitness,Date.parse('2026-10-13'));
  assert.deepEqual(ZhiwoWeek.imported(next),{waketime:false,fitness:true});
  assert.equal(day.load,1);
  assert.equal(day.entries[0].load,77.25);
  assert.equal(day.note,'合成便签');
});

test('非法引用、损坏备份、未知格式不改原库',()=>{
  const data = Offline.blank();
  const board = WorkModel.put(WorkModel.empty(),'tasks',{title:'合成条目'});
  for (const pack of [{},{format:'zhiwo-offline-v1',data:{}},{cycles:[]},
    {...WorkSnapshot.extract(board),tasks:[{...board.tasks[0],mainlineId:'absent'}]}]) {
    assert.throws(()=>Offline.preview(data,pack));
  }
  assert.deepEqual(data,Offline.blank());
});

test('分析提案和工单能随完整备份恢复',()=>{
  const data = Offline.restore(Offline.blank());
  data.workorderBoard = WorkModel.put(data.workorderBoard,'tasks',{title:'待还原'});
  data.strategyExperiments.push({...ZhiwoExperiments.template,status:'草稿',id:uid()});
  const pack = {format:'zhiwo-offline-v1',data};
  assert.deepEqual(Offline.preview(Offline.blank(),pack).next,data);
});
