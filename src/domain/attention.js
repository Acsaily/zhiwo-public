/* Domain authority. No DOM, filesystem, browser storage, or native calls. */
(function(global){
'use strict';
const clone=x=>JSON.parse(JSON.stringify(x));
const roles=['survey','execute','summary'],slots=['morning','afternoon','evening','unspecified'];
const realms=['炼气','筑基','金丹','元婴','化神','炼虚','合体','大乘','渡劫','归真'];
const daoState=d=>d?.state||'active';
const daoOf=(s,skillId)=>s.daos.find(d=>d.id===s.skills.find(k=>k.id===skillId)?.daoId);
const writable=(s,skillId)=>!skillId||daoState(daoOf(s,skillId))==='active';
function daoScope(s,id){const skills=s.skills.filter(k=>k.daoId===id),ids=new Set(skills.map(k=>k.id)),nodes=s.nodes.filter(n=>ids.has(n.skillId)),taskIds=new Set(nodes.filter(n=>n.kind==='task').map(n=>n.id));return {skills,nodes,records:s.records.filter(r=>ids.has(r.skillId)),plans:s.plans.filter(p=>taskIds.has(p.taskId))};}
const dateOk=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
const gap=(a,b)=>(Date.parse(a+'T00:00:00Z')-Date.parse(b+'T00:00:00Z'))/86400000;
const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
function need(ok,msg){if(!ok)throw Error(msg);}
function text(v,max=2000){need(typeof v==='string'&&v.trim()&&Array.from(v.trim()).length<=max,'标题或内容为空、超长');return v.trim();}
function id(s,p){return 'att-'+p+'-'+(++s.seq);}
const node=(s,i)=>s.nodes.find(n=>n.id===i);
const active=n=>n&&!n.deletedAt;
function validate(s){
 if(s.lifecycleVersion!==undefined)need(s.lifecycleVersion===1,'道状态版本无效');
 for(const d of s.daos){need(['active','paused','deleted'].includes(daoState(d)),'道状态无效');if(s.lifecycleVersion===1)need(typeof d.name==='string'&&d.name.trim()&&['active','paused','deleted'].includes(d.state),'道状态或名称缺失');if(d.state==='paused')need(typeof d.pausedAt==='string'&&dateOk(d.pausedAt.slice(0,10)),'暂止日期缺失');if(d.state==='deleted')need(typeof d.deletedAt==='string'&&dateOk(d.deletedAt.slice(0,10))&&['active','paused'].includes(d.previousState)&&(d.previousState!=='paused'||typeof d.pausedAt==='string'&&dateOk(d.pausedAt.slice(0,10))),'回收状态缺失');}
 need(s?.version===1&&Number.isSafeInteger(s.seq)&&s.seq>=0,'注意力格式不正确');
 for(const k of ['daos','skills','nodes','plans','records','queuedTaskIds'])need(Array.isArray(s[k]),'注意力容器缺失：'+k);
 const ids=new Set();for(const x of [...s.daos,...s.skills,...s.nodes,...s.plans,...s.records]){need(typeof x.id==='string'&&x.id&&!ids.has(x.id),'注意力编号重复或为空');ids.add(x.id);}
 const ds=new Set(s.daos.map(x=>x.id)),ss=new Set(s.skills.map(x=>x.id)),ns=new Map(s.nodes.map(x=>[x.id,x]));
 if(s.projects!==undefined){need(Array.isArray(s.projects),'项目容器无效');const ps=new Set();for(const p of s.projects){need(typeof p.id==='string'&&p.id&&!ps.has(p.id)&&typeof p.title==='string'&&Array.isArray(p.logs),'项目编号、标题或日志无效');ps.add(p.id);}for(const n of s.nodes)if(n.projectId)need(ps.has(n.projectId),'任务项目不存在');}
 for(const sk of s.skills)need(ds.has(sk.daoId)&&typeof sk.name==='string'&&sk.name.trim(),'神通归属或名称无效');
 for(const n of s.nodes){
  if(s.taskScope==='skill')need(!!n.skillId,'调查、执行、总结任务只属于神通');
  need(['milestone','task'].includes(n.kind)&&typeof n.title==='string'&&n.title.trim()&&typeof n.done==='boolean','节点格式无效');
  need(!n.skillId||ss.has(n.skillId),'节点神通不存在');
  if(n.kind==='task')need(roles.includes(n.role),'任务必须属于调查、执行或总结');
  for(const key of ['fromId','milestoneId'])if(n[key]){const p=ns.get(n[key]);need(p&&p.skillId===n.skillId&&(!active(n)||active(p)),'节点连接无效');if(key==='milestoneId')need(p.kind==='milestone','目标必须为里程碑');let q=n,seen=new Set([n.id]);while(q[key]){need(!seen.has(q[key]),'节点关系不能成环');seen.add(q[key]);q=ns.get(q[key]);need(q,'节点引用缺失');}}
 }
 for(const p of s.plans)need(ns.get(p.taskId)?.kind==='task'&&dateOk(p.date)&&slots.includes(p.slot)&&Number.isFinite(p.order),'安排无效');
 const used=new Set();for(const r of s.records){need(ns.get(r.taskId)?.kind==='task'&&dateOk(r.date)&&roles.includes(r.role)&&Number.isSafeInteger(r.count)&&r.count>0&&r.count<=999&&Number.isSafeInteger(r.xp)&&r.xp>=0&&r.xp<=300&&typeof r.void==='boolean','投入账本无效');need(!r.skillId||ss.has(r.skillId),'投入神通缺失');if(s.taskScope==='skill')need(r.skillId===ns.get(r.taskId).skillId,'神通投入归属不一致');if(r.imported)need(r.xp===0,'旧记录不能重发经验');if(r.planId){need(s.plans.some(p=>p.id===r.planId&&p.taskId===r.taskId),'投入与安排不匹配');if(!r.void){need(!used.has(r.planId),'同次安排重复推进');used.add(r.planId);}}}
 need(new Set(s.queuedTaskIds).size===s.queuedTaskIds.length,'待排重复');for(const i of s.queuedTaskIds)need(active(ns.get(i))&&ns.get(i).kind==='task'&&ns.get(i).skillId&&writable(s,ns.get(i).skillId),'待排引用无效');
 if(s.queuedAffairIds!==undefined){
  need(Array.isArray(s.queuedAffairIds)&&s.queuedAffairIds.length<=500,'事务待排容器无效');
  need(new Set(s.queuedAffairIds).size===s.queuedAffairIds.length,'事务待排重复');
  for(const i of s.queuedAffairIds)need(typeof i==='string'&&i.length>0&&i.length<=120,'事务待排引用无效');
 }
 return true;
}
function stats(s,skillId,day=today()){
 const rs=s.records.filter(r=>r.skillId===skillId&&!r.void&&!r.imported).sort((a,b)=>a.date.localeCompare(b.date)||a.order-b.order);
 let heat=0,last=null,streak=0;for(const r of rs){if(r.date!==last){const d=last?gap(r.date,last):0;heat=Math.max(0,heat-Math.max(0,d-2)*8);streak=last&&d===1?streak+1:1;heat=Math.min(100,heat+10+Math.min(10,(streak-1)*2));last=r.date;}}
 heat=last?Math.max(0,heat-Math.max(0,gap(day,last)-2)*8):0;const xp=rs.reduce((a,r)=>a+r.xp,0),level=Math.floor(xp/1000)+1;
 return {xp,level,heat,nextXp:Math.round(100*(1+2*heat/100)),realm:realms[Math.floor((level-1)/10)]||`归真之后·第${Math.floor((level-101)/10)+1}境`,into:xp%1000,count:rs.reduce((a,r)=>a+r.count,0)};
}
function rhythm(s,skillId){let executions=0,sinceSummary=0,hasSurvey=false;for(const r of s.records.filter(r=>r.skillId===skillId&&!r.void&&!r.imported).sort((a,b)=>a.order-b.order)){if(r.role==='survey'){executions=0;hasSurvey=true;}else if(r.role==='execute')executions++;if(r.role==='summary')sinceSummary=0;else sinceSummary++;}return {needSurvey:!hasSurvey||executions>=3,needSummary:sinceSummary>=4,executions,sinceSummary};}
function planRecord(s,p){return s.records.find(r=>r.planId===p.id&&!r.void);}
function timeline(s,mode='xp',from=''){
 const daily={};for(const r of s.records.filter(r=>!r.void&&!r.imported)){const d=daily[r.date]||(daily[r.date]={xp:0,count:0,skills:{}});d.xp+=r.xp;d.count+=r.count;if(r.skillId)d.skills[r.skillId]=(d.skills[r.skillId]||0)+r.xp;}
 const all=Object.keys(daily).sort(),values={};let xp=0,count=0;const bySkill={};for(const day of all){const d=daily[day];xp+=d.xp;count+=d.count;for(const i in d.skills)bySkill[i]=(bySkill[i]||0)+d.skills[i];values[day]={xp,count,daily:d.xp,skills:{...bySkill}};}
 const days=all.filter(d=>!from||d>=from),series=[];
 if(mode==='quests')series.push({k:'quests',n:'累计任务推进',color:'#45e0c0',vals:days.map(d=>values[d].count)});
 else if(mode==='daily')series.push({k:'daily',n:'每日注意力经验',color:'#e3c37a',vals:days.map(d=>values[d].daily)});
 else{series.push({k:'total',n:'累计注意力经验',color:'#e3c37a',vals:days.map(d=>values[d].xp)});for(const sk of s.skills)if(bySkill[sk.id])series.push({k:sk.id,n:sk.name,color:'#8fa0a2',vals:days.map(d=>values[d].skills[sk.id]||0)});}
 return {days,series};
}
function deletionScope(s,i,whole){const n=node(s,i);need(active(n),'节点不存在');return [n.id,...(n.kind==='milestone'&&whole?s.nodes.filter(x=>active(x)&&x.kind==='task'&&x.milestoneId===n.id).map(x=>x.id):[])];}
function run(original,command,args={},context={}){
 const s=clone(original),day=context.today||today(),at=context.now||new Date().toISOString();need(dateOk(day),'日期无效');let value=null,undo=null;
 const checkSkill=i=>need(writable(s,i),'此道已暂止或在回收站，请先恢复推进');
 const get=i=>{const n=node(s,i);need(active(n),'节点已不存在');checkSkill(n.skillId);return n;};
 const task=i=>{const n=get(i);need(n.kind==='task','请选择任务');return n;};
 const skill=i=>{const n=s.skills.find(x=>x.id===i);need(n,'神通不存在');checkSkill(i);return n;};
 const dao=i=>{const d=s.daos.find(d=>d.id===i);need(d,'道不存在');return d;};
 const withdraw=d=>{const scope=daoScope(s,d.id),ids=new Set(scope.nodes.map(n=>n.id));s.queuedTaskIds=s.queuedTaskIds.filter(i=>!ids.has(i));for(const p of scope.plans)if(!p.cancelled&&p.date>=day&&!p.completed&&!planRecord(s,p)){p.cancelled=true;p.cancelReason='dao-inactive';}};
 const base=(kind,a)=>({id:id(s,'node'),kind,skillId:a.skillId||null,title:text(a.title,100),detail:String(a.detail||''),done:false,fromId:a.fromId||null,milestoneId:a.milestoneId||null,createdAt:at});
 switch(command){
 case 'createProject':{s.projects=s.projects||[];const p={id:id(s,'project'),title:text(args.title,100),description:String(args.description||''),state:'active',logs:[],modelVersion:1};s.projects.push(p);value=p.id;break;}
 case 'editProject':{const p=(s.projects||[]).find(p=>p.id===args.id);need(p,'奇遇不存在');p.title=text(args.title,100);p.description=String(args.description||'');break;}
 case 'archiveProject':{const p=(s.projects||[]).find(p=>p.id===args.id);need(p,'奇遇不存在');p.state=p.state==='active'?'archived':'active';break;}
 case 'createDao':{const x={id:id(s,'dao'),name:text(args.name,24),direction:String(args.direction||''),state:'active'};s.daos.push(x);value=x.id;break;}
 case 'editDao':{const d=dao(args.id);need(daoState(d)==='active','请先恢复推进再编辑');d.name=text(args.name,24);d.direction=String(args.direction||'');break;}
 case 'pauseDao':{const d=dao(args.id);need(daoState(d)==='active','只能暂止修行中的道');withdraw(d);d.state='paused';d.pausedAt=at;break;}
 case 'deleteDao':{const d=dao(args.id);need(daoState(d)!=='deleted','此道已在回收站');withdraw(d);d.previousState=daoState(d);d.state='deleted';d.deletedAt=at;break;}
 case 'restoreDao':{const d=dao(args.id);need(daoState(d)!=='active','此道正在修行');d.state=d.state==='deleted'?d.previousState:'active';delete d.deletedAt;delete d.previousState;if(d.state==='active')delete d.pausedAt;break;}
 case 'purgeDao':{const d=dao(args.id);need(d.state==='deleted','永久清除只能在回收站进行');need(args.confirmName===d.name,'请输入完整道名确认永久清除');const scope=daoScope(s,d.id),ks=new Set(scope.skills.map(k=>k.id)),ns=new Set(scope.nodes.map(n=>n.id)),rs=new Set(scope.records.map(r=>r.id));s.daos=s.daos.filter(k=>k.id!==d.id);s.skills=s.skills.filter(k=>!ks.has(k.id));s.nodes=s.nodes.filter(n=>!ns.has(n.id));s.plans=s.plans.filter(p=>!ns.has(p.taskId));s.records=s.records.filter(r=>!rs.has(r.id));s.queuedTaskIds=s.queuedTaskIds.filter(i=>!ns.has(i));for(const p of s.projects||[]){p.logs=(p.logs||[]).filter(l=>!rs.has(l.recordId));if(p.axisId===d.id)p.axisId='';if(ks.has(p.talentId))p.talentId='';}value={daoId:d.id,skills:ks.size,nodes:ns.size,records:rs.size};break;}
 case 'createSkill':{need(daoState(dao(args.daoId))==='active','请先恢复此道再建立神通');const x={id:id(s,'skill'),daoId:args.daoId,name:text(args.name,40),direction:String(args.direction||'')};s.skills.push(x);value=x.id;break;}
 case 'editSkill':{const n=skill(args.id);n.name=text(args.name,40);n.direction=String(args.direction||'');break;}
 case 'createMilestone':{skill(args.skillId);const anchor=args.fromId?get(args.fromId):null;need(!anchor||anchor.skillId===args.skillId,'分支归属不一致');const n=base('milestone',args);n.requirement=text(args.requirement||args.title);n.proof='';if(args.parentMilestoneId){const p=get(args.parentMilestoneId);need(p.kind==='milestone'&&p.skillId===n.skillId,'上级里程碑无效');n.milestoneId=p.id;n.fromId=p.fromId;p.fromId=n.id;}s.nodes.push(n);if(args.adoptExploration&&anchor?.kind==='task'&&!anchor.milestoneId){let p=anchor;while(p&&p.kind==='task'&&!p.milestoneId){p.milestoneId=n.id;p=p.fromId?node(s,p.fromId):null;}}value=n.id;break;}
 case 'createTask':{if(args.skillId)skill(args.skillId);const anchor=args.fromId?get(args.fromId):null;const target=args.targetId?get(args.targetId):null;const n=base('task',args);n.role=roles.includes(args.role)?args.role:'execute';n.projectId=args.projectId||null;
  if(target){need(target.kind==='milestone'&&target.skillId===n.skillId,'目标不匹配');n.milestoneId=target.id;n.fromId=target.fromId;target.fromId=n.id;}
  else if(anchor){need(anchor.skillId===n.skillId,'分支归属不一致');n.fromId=anchor.id;n.milestoneId=args.associate===false?null:anchor.milestoneId;if(args.associate!==false){for(const next of s.nodes)if(active(next)&&next.fromId===anchor.id&&(next.milestoneId===n.milestoneId||next.id===n.milestoneId))next.fromId=n.id;}}
  else need(!n.skillId,'神通任务需从里程碑或已有任务开始');s.nodes.push(n);value=n.id;break;}
 case 'editNode':{const n=get(args.id);n.title=text(args.title,100);n.detail=String(args.detail||'');if(n.kind==='task'){need(roles.includes(args.role),'类型无效');n.role=args.role;if('projectId' in args)n.projectId=args.projectId||null;}else n.requirement=text(args.requirement||args.title);break;}
 case 'toggleDone':{const n=get(args.id);if(n.kind==='milestone'&&!n.done)n.proof=text(args.proof);n.done=!n.done;n.completedAt=n.done?at:null;if(n.kind==='task'&&args.planId){const p=s.plans.find(p=>p.id===args.planId&&p.taskId===n.id);need(p,'安排不存在');p.completed=n.done;}break;}
 case 'queue':{const n=task(args.id);need(n.skillId&&!n.done,'待排只接收未完成的神通任务');if(!s.queuedTaskIds.includes(n.id))s.queuedTaskIds.push(n.id);break;}
 case 'queueAffair':{need(typeof args.id==='string'&&args.id.length>0&&args.id.length<=120,'事务任务编号无效');s.queuedAffairIds=s.queuedAffairIds||[];if(!s.queuedAffairIds.includes(args.id))s.queuedAffairIds.push(args.id);break;}
 case 'dequeueAffair':s.queuedAffairIds=(s.queuedAffairIds||[]).filter(x=>x!==args.id);break;
 case 'dequeue':task(args.id);s.queuedTaskIds=s.queuedTaskIds.filter(x=>x!==args.id);break;
 case 'schedule':{const n=task(args.id);need(dateOk(args.date)&&slots.includes(args.slot),'安排日期或时段无效');const old=args.planId?s.plans.find(p=>p.id===args.planId&&p.taskId===n.id&&!p.cancelled):null;need(!args.planId||old,'原安排不存在');const progressed=old&&(planRecord(s,old)||old.completed);need(!n.done||progressed,'已完成任务请先重新打开');if(old&&!progressed){old.date=args.date;old.slot=args.slot;old.order=++s.seq;value=old.id;}else{if(progressed)n.done=false;const p={id:id(s,'plan'),taskId:n.id,date:args.date,slot:args.slot,order:s.seq,completed:false,cancelled:false};s.plans.push(p);value=p.id;}break;}
 case 'cancelPlan':{const p=s.plans.find(p=>p.id===args.id);need(p,'安排不存在');checkSkill(node(s,p.taskId)?.skillId);need(!planRecord(s,p)&&!p.completed,'已做安排保留为历史，可拖动复制下一次');p.cancelled=true;break;}
 case 'progress':{const n=task(args.id);need(!n.done,'任务已完成，请先重新打开');const p=args.planId?s.plans.find(x=>x.id===args.planId&&x.taskId===n.id&&!x.cancelled):null;need(!args.planId||p,'安排不存在');need(!p||(!planRecord(s,p)&&!p.completed),'本次安排已经推进');need(!p||p.date<=day,'未来安排尚未到期');const r={id:id(s,'record'),taskId:n.id,skillId:n.skillId,projectId:n.projectId||null,role:n.role,date:day,createdAt:at,title:n.title,note:String(args.note||'推进 +1'),count:1,xp:n.skillId?stats(s,n.skillId,day).nextXp:0,planId:p?.id||null,order:s.seq,void:false,imported:false};s.records.push(r);const project=(s.projects||[]).find(x=>x.id===n.projectId);if(project){project.logs=project.logs||[];project.logs.unshift({id:id(s,'log'),title:'推进：'+n.title,note:r.note,at,recordId:r.id});}value=r.id;break;}
 case 'undoRecord':{const r=s.records.find(r=>r.id===args.id);need(r&&!r.void,'记录不存在');checkSkill(r.skillId);need(!r.imported,'原历史请在历史中保留，不作为新投入撤销');r.void=true;break;}
 case 'editRecord':{const r=s.records.find(r=>r.id===args.id);need(r&&!r.void&&!r.imported,'请选择一条新的有效投入记录');checkSkill(r.skillId);need(typeof args.note==='string'&&args.note.length<=10000,'备注无效或超长');r.note=args.note;break;}
 case 'deleteNode':{get(args.id);const doomed=new Set(deletionScope(s,args.id,args.wholeLine));undo=clone(original);const prev=i=>{let p=node(s,i);const seen=new Set();while(p&&doomed.has(p.id)&&!seen.has(p.id)){seen.add(p.id);p=p.fromId?node(s,p.fromId):null;}return p?.id||null;};for(const n of s.nodes){if(doomed.has(n.id))n.deletedAt=at;else{if(doomed.has(n.fromId))n.fromId=prev(n.fromId);if(doomed.has(n.milestoneId))n.milestoneId=null;}}s.queuedTaskIds=s.queuedTaskIds.filter(i=>!doomed.has(i));for(const p of s.plans)if(doomed.has(p.taskId)&&!planRecord(s,p)&&!p.completed)p.cancelled=true;value=[...doomed];break;}
 default:throw Error('未知注意力操作：'+command);
 }
 validate(s);return {state:s,value,undo};
}
function migrate(data,catalog,context={}){
 if(data.attention){if(!Array.isArray(data.attention.queuedAffairIds))data.attention.queuedAffairIds=[];validate(data.attention);return clone(data);}
 const d=clone(data),day=context.today||today(),oldNodes=d.quests?.nodes||[],by=new Map(oldNodes.map(n=>[n.id,n]));
 const s={version:1,seq:0,daos:(d.axes||[]).map(a=>({id:a.id,name:a.name,direction:a.note||a.alias||'',legacy:clone(a)})),skills:[],nodes:[],plans:[],records:[],queuedTaskIds:[],queuedAffairIds:[],migration:{sourceSchema:context.sourceSchema||17,at:context.now||new Date().toISOString()}};
 const axisIds=new Set(s.daos.map(x=>x.id));
 for(const entry of catalog){if(!axisIds.has(entry.daoId))continue;s.skills.push({id:entry.id,daoId:entry.daoId,name:entry.name,direction:entry.direction});for(const n of entry.nodes)s.nodes.push({...clone(n),skillId:entry.id,done:false,proof:'',createdAt:s.migration.at});}
 for(const [axis,ts] of Object.entries(d.talents||{}))for(const t of ts){if(t.state==='retired'||s.skills.some(x=>x.id===t.id)||!axisIds.has(axis))continue;s.skills.push({id:t.id,daoId:axis,name:t.n,direction:t.boundary||t.sub||''});}
 d.legacyAttention={version:1,migratedAt:s.migration.at,talents:clone(d.talents||{}),quests:clone(d.quests||{}),talentAliases:clone(d.talentAliases||{}),note:'原结构只读来源，不再运行旧任务计次或自动装树。'};
 const q=d.quests||{},pr=q.practiceRecords||[],dr=q.dailyRecords||[];
 const baseId=n=>n?.practiceParentId||n?.dailyParentId||n?.id;
 const keep=new Set();for(const n of oldNodes){if(n.kind!=='task')continue;if(n.plan||n.projectId||n.independent&&!n.practiceParentId&&!n.dailyParentId)keep.add(baseId(n));}for(const r of [...pr,...dr])keep.add(r.taskId||r.dailyId||r.definitionId);
 for(const i of keep){const n=by.get(i);if(!n||n.kind!=='task')continue;s.nodes.push({id:n.id,kind:'task',title:n.n||n.title||'旧事项',detail:[n.note,n.deliverable,n.evidence].filter(Boolean).join('\n\n'),skillId:null,fromId:null,milestoneId:null,role:'execute',done:!!n.done,projectId:n.projectId||null,legacy:clone(n),sourceLabel:n.projectId?'原奇遇/事务':'待整理',mechanicalCourseReferences:clone(n.mechanicalCourseReferences||[])});}
 const included=new Set(s.nodes.filter(n=>n.kind==='task').map(n=>n.id));const planMap=new Map();
 for(const n of oldNodes){if(!n.plan||!dateOk(n.plan)||!included.has(baseId(n)))continue;const p={id:id(s,'plan'),taskId:baseId(n),date:n.plan,slot:slots.includes(n.planPeriod)?n.planPeriod:'unspecified',order:Number(n.planOrder)||0,completed:false,cancelled:false,legacyId:n.id};s.plans.push(p);planMap.set(n.id,p.id);}
 for(const [kind,rs] of [['practice',pr],['daily',dr]])for(const r of rs){const i=r.taskId||r.dailyId||r.definitionId;if(!included.has(i)||!dateOk(r.date))continue;const n=s.nodes.find(n=>n.id===i);let planId=planMap.get(r.scheduleId||r.instanceId)||null;if(s.records.some(x=>x.planId===planId&&!x.void)&&!(r.voided||r.void))planId=null;s.records.push({id:id(s,'record'),taskId:i,skillId:null,projectId:n.projectId,role:'execute',date:r.date,createdAt:r.createdAt||'',title:n.title,note:r.note||'',count:Number(r.count)||1,xp:0,planId,order:s.seq,void:!!(r.voided||r.void),imported:true,legacyKind:kind,legacy:clone(r)});}
 for(const a of d.adventures||[]){if(a.talentId||a.mainIds){a.legacyAttentionLink={talentId:a.talentId||null,mainIds:clone(a.mainIds||[])};delete a.talentId;delete a.mainIds;}}
 s.projects=clone(d.adventures||[]);d.quests={...q,nodes:[],dailyVersion:1,dailyRecords:[],practiceVersion:1,practiceRecords:[]};
 d.talents=Object.fromEntries(s.daos.map(a=>[a.id,s.skills.filter(t=>t.daoId===a.id).map(t=>({id:t.id,n:t.name,sub:t.direction,state:'active',realm:0,xp:0,attention:true}))]));d.talentAliases={};d.attention=s;d.meta={...(d.meta||{}),schema:18};validate(s);return d;
}
const api={VERSION:1,roles,slots,clone,today,dateOk,validate,stats,rhythm,planRecord,timeline,deletionScope,daoState,daoOf,writable,daoScope,run,migrate};
if(typeof module==='object')module.exports=api;else global.ZhiwoAttentionDomain=api;
})(globalThis);
