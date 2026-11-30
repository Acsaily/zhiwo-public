/* Compatibility only: restore the original affairs engine; skill effort stays separate. */
(function(g){'use strict';
const copy=x=>JSON.parse(JSON.stringify(x));
function projectAttention(input,next){
 const old=input.attention,remaining=new Set(next.daos.map(d=>d.id)),removed=new Set((old?.daos||[]).filter(d=>!remaining.has(d.id)).map(d=>d.id));
 const removedSkills=new Set((old?.skills||[]).filter(k=>removed.has(k.daoId)).map(k=>k.id));
 const axes=next.daos.map(a=>({...((input.axes||[]).find(x=>x.id===a.id)||{realm:0,xp:0,packs:[]}),id:a.id,name:a.name+(a.state==='paused'?'（暂止）':a.state==='deleted'?'（已删除）':''),note:a.direction,state:!a.state||a.state==='active'?'active':'abandoned',attentionState:a.state||'active'}));
 const talents=Object.fromEntries(next.daos.map(a=>[a.id,next.skills.filter(k=>k.daoId===a.id).map(k=>({...((input.talents?.[a.id]||[]).find(x=>x.id===k.id)||{realm:0,xp:0,state:'active'}),id:k.id,n:k.name,sub:k.direction,attention:true}))]));
 const quests=removed.size?copy(input.quests):input.quests;
 if(removed.size)for(const n of quests?.nodes||[]){if(removed.has(n.axisId))n.axisId='';if(removedSkills.has(n.talentId))n.talentId='';}
 const links=removed.size?Object.fromEntries(Object.entries(input.links||{}).filter(([k])=>!removed.has(k))):input.links;
 return {attention:next,adventures:next.projects||[],axes,talents,quests,links};
}
function upgradeLifecycle(input){const d=copy(input),s=d.attention;if(!s)return d;if(s.lifecycleVersion!==1){for(const a of s.daos)if(a.state===undefined)a.state='active';s.lifecycleVersion=1;}Object.assign(d,projectAttention(d,s));d.resourceHub??={resources:[],bindings:[]};d.meta={...(d.meta||{}),schema:22};return d;}
function restore(input,context={}){
 const d=copy(input);if(d.businessTasksVersion===1)return upgradeLifecycle(d);
 const a=d.attention;if(!a||!d.legacyAttention)throw Error('缺少新神通或原事务来源，未恢复事务');
 const old=d.legacyAttention.quests;if(!old||!Array.isArray(old.nodes))throw Error('原任务资料不完整，未恢复事务');
 const detached=a.nodes.filter(n=>!n.skillId),byAttention=new Map(detached.map(n=>[n.id,n])),selected=new Set();
 const q={...copy(old),nodes:[],dailyVersion:1,dailyRecords:[],practiceVersion:1,practiceRecords:[]};
 for(const n of old.nodes)if(n.kind==='task'&&!n.dailyParentId&&!n.practiceParentId&&(n.independent||n.projectId||byAttention.has(n.id)))selected.add(n.id);
 for(const n of old.nodes){
  if(n.kind==='rec'&&!n.parent){q.nodes.push(copy(n));continue;}
  if(n.kind!=='task'||!(selected.has(n.id)||selected.has(n.dailyParentId)||selected.has(n.practiceParentId)))continue;
  const out=copy(n);if(out.parent){out.legacyTaskParent=out.parent;out.parent=null;out.independent=true;out.xp=0;}q.nodes.push(out);
 }
 const map=new Map(q.nodes.map(n=>[n.id,n]));
 q.dailyRecords=copy((old.dailyRecords||[]).filter(r=>selected.has(r.taskId)));
 q.practiceRecords=copy((old.practiceRecords||[]).filter(r=>selected.has(r.taskId)));
 d.legacyAttention.business018={nodes:copy(detached),plans:copy(a.plans.filter(p=>byAttention.has(p.taskId))),records:copy(a.records.filter(r=>byAttention.has(r.taskId))),restoredAt:context.now||new Date().toISOString()};
 const removed=new Set();
 for(const n of detached){
  if(n.deletedAt){removed.add(n.id);continue;}
  let t=map.get(n.id);
  if(!t){t={id:n.id,kind:'task',parent:null,independent:true,xp:0,n:n.title,note:n.detail||'',deliverable:'',done:!!n.done,plan:'',...(n.projectId?{projectId:n.projectId}:{}),mechanicalCourseReferences:copy(n.mechanicalCourseReferences||[])};q.nodes.push(t);map.set(t.id,t);selected.add(t.id);}
  else {if(n.title!==(n.legacy?.n||n.legacy?.title))t.n=n.title;const previous=[n.legacy?.note,n.legacy?.deliverable,n.legacy?.evidence].filter(Boolean).join('\n\n');if(n.detail!==previous)t.note=n.detail||'';t.done=!!n.done;}
 }
 const planIds=new Map();
 for(const p of a.plans.filter(p=>byAttention.has(p.taskId)&&!removed.has(p.taskId))){
  const t=map.get(p.taskId);if(!t)continue;
  let o=p.legacyId?map.get(p.legacyId):null;
  if(!o||o.id===t.id){const key=p.id;if(map.has(key))throw Error('事务安排编号冲突，未覆盖');o={id:key,kind:'task',parent:null,independent:true,n:t.n,xp:0,done:false,plan:'',...(t.projectId?{projectId:t.projectId}:{}),...(t.daily?{dailyParentId:t.id}:{practiceParentId:t.id}),createdAt:context.now||new Date().toISOString()};q.nodes.push(o);map.set(key,o);}
  const unchanged=!p.cancelled&&o.plan===p.date&&(o.planPeriod||'unspecified')===p.slot&&(Number(o.planOrder)||0)===(Number(p.order)||0);
  if(!unchanged){o.plan=p.cancelled?'':p.date;if(o.plan){o.planPeriod=p.slot;o.planOrder=Math.max(0,Number(p.order)||0);}else{delete o.planPeriod;delete o.planOrder;}}planIds.set(p.id,o.id);
 }
 for(const r of a.records.filter(r=>byAttention.has(r.taskId)&&!removed.has(r.taskId)&&!r.imported)){
  const t=map.get(r.taskId),daily=!!t?.daily;if(!t)continue;
  const list=daily?q.dailyRecords:q.practiceRecords;if(list.some(x=>x.id===r.id))throw Error('事务投入编号冲突，未覆盖');
  const scheduleId=r.planId?planIds.get(r.planId):null;
  list.push({id:r.id,taskId:t.id,date:r.date,count:r.count,note:r.note||'',createdAt:r.createdAt||'',voided:!!r.void,...(scheduleId?{scheduleId}:{}),attention018RecordId:r.id});
  if(daily&&scheduleId&&!r.void)map.get(scheduleId).done=true;
 }
 // Honour deletions made in 0.10.0 while retaining their complete source above.
 q.nodes=q.nodes.filter(n=>!removed.has(n.id)&&!removed.has(n.dailyParentId)&&!removed.has(n.practiceParentId));
 q.dailyRecords=q.dailyRecords.filter(r=>!removed.has(r.taskId));q.practiceRecords=q.practiceRecords.filter(r=>!removed.has(r.taskId));
 // A daily plan completed before 0.10.0 keeps its original ledger; importing never rewards XP.
 const keep=new Set(a.nodes.filter(n=>n.skillId).map(n=>n.id));
 a.nodes=a.nodes.filter(n=>keep.has(n.id));a.plans=a.plans.filter(p=>keep.has(p.taskId));a.records=a.records.filter(r=>keep.has(r.taskId));a.queuedTaskIds=a.queuedTaskIds.filter(i=>keep.has(i));a.taskScope='skill';
 a.projects=copy(d.adventures||[]);d.quests=q;d.businessTasksVersion=1;return upgradeLifecycle(d);
}
const api={restore,upgradeLifecycle,projectAttention};if(typeof module==='object')module.exports=api;else g.ZhiwoBusinessDomain=api;
})(globalThis);
