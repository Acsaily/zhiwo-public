/* 桌面0.6：修炼投入账本与普通任务逐次排期；达标仍由原任务验收。 */
const isPracticeOccurrence=n=>!!n&&typeof n.practiceParentId==='string'&&!!n.practiceParentId;
function practiceTarget(n){return isPracticeOccurrence(n)?nodeById(n.practiceParentId):n;}
function isPracticeTask(n){return !!n&&typeof n.id==='string'&&!!n.id&&n.kind==='task'&&!isPracticeOccurrence(n)&&!dailyTemplate(n)&&!isAdventureNode(n);}
function practiceOccurrences(id){return typeof id==='string'&&id?nodes().filter(n=>n.practiceParentId===id):[];}
function practiceRecords(id,all=false){return (D.quests.practiceRecords||[]).filter(r=>r.taskId===id&&(all||!r.voided));}
function practiceStats(n){const t=practiceTarget(n),rs=t?practiceRecords(t.id):[];return {total:rs.reduce((s,r)=>s+r.count,0),today:rs.filter(r=>r.date===today()).reduce((s,r)=>s+r.count,0)};}
function practiceCountForPlan(n){return isPracticeOccurrence(n)?practiceRecords(n.practiceParentId).filter(r=>r.scheduleId===n.id).reduce((s,r)=>s+r.count,0):0;}
function practiceActive(n){const t=practiceTarget(n);return isPracticeTask(t)&&!isDone(t)&&projectTaskActive(t);}
function practiceSummary(n){const s=practiceStats(n),t=practiceTarget(n);return s.total?`${isDone(t)?'修炼':'推进中'} · 累计${s.total}次${s.today?' · 今日'+s.today+'次':''}`:'';}
function practiceBadge(n){return isPracticeTask(practiceTarget(n))&&practiceStats(n).total?`<small class="practice-count">${esc(practiceSummary(n))}</small>`:'';}
function practiceAction(n){return practiceActive(n)?boardAction('推进中 +1','quickPractice',n.id):'';}
function newPracticeOccurrence(t,date,period,order=0,id=nextId('practice-plan-')){return {id,kind:'task',parent:null,independent:true,practiceParentId:t.id,...(t.projectId?{projectId:t.projectId}:{}),n:t.n,xp:0,done:false,plan:date,planPeriod:period,planOrder:order,createdAt:localMinute()};}
function practiceScheduleNodes(selected,date,period){
  const created=[],items=selected.map(n=>{
    if(!isPracticeTask(n))return n;
    const existing=practiceOccurrences(n.id).find(o=>o.plan===date&&periodOf(o)===period&&!practiceCountForPlan(o));
    const o=existing||newPracticeOccurrence(n,date,period);if(!existing)created.push(o);return o;
  });return {items,created};
}
// Legacy inline plans become independent arrangements without inventing any execution.
function normalizePracticePlans(data){
  const q=data.quests,byId=new Map(q.nodes.map(n=>[n.id,n])),ids=new Set(byId.keys());
  function legacy(n){let cur=n,seen=new Set();while(cur&&!seen.has(cur.id)){if(cur.hiddenAdventure)return true;seen.add(cur.id);cur=byId.get(cur.parent);}return false;}
  for(const n of q.nodes.slice()){
    if(n.kind!=='task'||n.daily||n.dailyParentId||n.practiceParentId||!n.plan||legacy(n))continue;
    if(!validPlanDate(n.plan))throw Error('原任务排期日期无效：'+n.id);
    let id='practice-plan-'+n.id,i=0;while(ids.has(id))id='practice-plan-'+n.id+'-'+(++i);ids.add(id);
    q.nodes.push({id,kind:'task',parent:null,independent:true,practiceParentId:n.id,...(n.projectId?{projectId:n.projectId}:{}),n:n.n,xp:0,done:false,plan:n.plan,...(n.planPeriod?{planPeriod:n.planPeriod}:{}),...(Number.isFinite(n.planOrder)?{planOrder:n.planOrder}:{}),createdAt:n.createdAt||''});
    n.plan='';delete n.planPeriod;delete n.planOrder;
  }
}
function migratePracticeV15(data,initialize=false){
  const q=data.quests,fail=message=>({ok:false,errors:[message]});
  if(initialize){if(q.practiceVersion===undefined){q.practiceVersion=1;q.practiceRecords=[];}try{normalizePracticePlans(data);}catch(e){return fail(e.message);}}
  if(q.practiceVersion!==1||!Array.isArray(q.practiceRecords))return fail('修炼账本版本或记录缺失');
  const map=new Map(q.nodes.map(n=>[n.id,n])),ids=new Set();
  function eligible(t){return t&&t.kind==='task'&&!t.daily&&!t.dailyParentId&&!t.practiceParentId;}
  for(const n of q.nodes){
    if(n.practiceParentId!==undefined){const t=map.get(n.practiceParentId);if(!eligible(t)||n.kind!=='task'||n.parent||n.independent!==true||n.xp!==0||n.done!==false||n.daily||n.dailyParentId||n.projectId!==t.projectId||typeof n.plan!=='string'||n.plan&&!validPlanDate(n.plan)||n.planPeriod!==undefined&&!['morning','afternoon','evening','unspecified'].includes(n.planPeriod)||n.planOrder!==undefined&&(!Number.isFinite(n.planOrder)||n.planOrder<0))return fail('修炼安排类型、归属或日期无效');}
  }
  for(const r of q.practiceRecords){
    const t=map.get(r?.taskId),o=r?.scheduleId?map.get(r.scheduleId):null;
    if(!r||typeof r.id!=='string'||!r.id||ids.has(r.id)||!eligible(t)||!validPlanDate(r.date)||!Number.isSafeInteger(r.count)||r.count<1||r.count>999||typeof r.note!=='string'||typeof r.createdAt!=='string'||r.voided!==undefined&&typeof r.voided!=='boolean'||r.scheduleId!==undefined&&(typeof r.scheduleId!=='string'||!o||o.practiceParentId!==t.id))return fail('修炼记录字段、日期、次数或安排归属无效');
    ids.add(r.id);
  }
  return {ok:true};
}
function practiceTransaction(change,title='',note=''){return taskBoardTransaction(change,title,note);}
function addPracticeRecord(id,scheduleId='',date=today(),count=1,note=''){
  const t=practiceTarget(nodeById(id)),o=scheduleId?nodeById(scheduleId):null;
  if(!practiceActive(t)||!validPlanDate(date)||date>today()||!Number.isSafeInteger(count)||count<1||count>999||typeof note!=='string'||scheduleId&&(!o||o.practiceParentId!==t.id))return false;
  return practiceTransaction(()=>{
    const r={id:nextId('practice-record-'),taskId:t.id,date,count,note,createdAt:localMinute(),...(o?{scheduleId:o.id}:{})};D.quests.practiceRecords.push(r);
    const a=projectOfTask(t);if(a)a.logs.push({id:nextId('practice-log-'),at:localMinute(),title:'推进中：'+t.n+' · '+count+'次',note:date+(note?' · '+note:''),taskId:t.id,practiceRecordId:r.id,taskAction:'practiced',createdAt:localMinute()});
  });
}
const practiceLastClick=new Map();
function quickPractice(id){
  const n=nodeById(id),t=practiceTarget(n);if(!practiceActive(t))return false;
  const now=Date.now();if(now-(practiceLastClick.get(id)||0)<600)return false;
  const todayPlans=isPracticeOccurrence(n)?[n]:practiceOccurrences(t.id).filter(o=>o.plan===today());
  // Never count a future planned date as a future execution.
  const scheduleId=todayPlans.length===1?todayPlans[0].id:'';
  const ok=addPracticeRecord(t.id,scheduleId);if(ok){practiceLastClick.set(id,now);const r=practiceRecords(t.id).slice(-1)[0];toast('已记今日修炼1次，未标记达标');const el=$('toast');el.innerHTML=`已记今日修炼1次，未标记达标 ${boardAction('撤销本次','undoPracticeRecord',r.id)}`;clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('on'),6000);}return ok;
}
function undoPracticeRecord(id){const r=(D.quests.practiceRecords||[]).find(r=>r.id===id),t=r&&nodeById(r.taskId);if(!r||r.voided||!projectTaskActive(t))return false;return practiceTransaction(()=>{const current=D.quests.practiceRecords.find(x=>x.id===id);current.voided=true;current.voidedAt=localMinute();});}
function editPracticeRecord(id,recordId=''){
  const t=practiceTarget(nodeById(id)),r=recordId?practiceRecords(t?.id).find(x=>x.id===recordId):null;if(!isPracticeTask(t)||!projectTaskActive(t)||recordId&&!r)return;
  form(r?'修正修炼记录':'补记修炼 · '+t.n,[{k:'date',label:'实际修炼日期',type:'date',value:r?.date||today()},{k:'count',label:'修炼次数（一次投入，不是动作重复数）',value:String(r?.count||1)},{k:'note',label:'修炼表现／备注（可选）',type:'textarea',value:r?.note||''}],v=>{
    const count=Number(v.count);if(!validPlanDate(v.date)||v.date>today()||!Number.isSafeInteger(count)||count<1||count>999){toast('日期只能是过去或今天，次数为1～999整数');return;}
    if(!r){if(!practiceActive(t)){toast('任务已达标，请先撤销完成再补记');return;}addPracticeRecord(t.id,'',v.date,count,v.note||'');return;}
    practiceTransaction(()=>{const current=D.quests.practiceRecords.find(x=>x.id===r.id);if(!current||current.voided)throw Error('记录已变化');Object.assign(current,{date:v.date,count,note:v.note||'',updatedAt:localMinute()});});
  });
}
function openPracticeRecordEdit(id){const r=(D.quests.practiceRecords||[]).find(r=>r.id===id);if(r)editPracticeRecord(r.taskId,id);}
function showPracticeRecords(id){
  const t=practiceTarget(nodeById(id));if(!isPracticeTask(t))return;
  if(S.practiceTask!==t.id){S.practicePage=0;S.practiceTask=t.id;}const rs=practiceRecords(t.id).slice().sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt.localeCompare(a.createdAt)),pages=Math.max(1,Math.ceil(rs.length/10)),p=Math.max(0,Math.min(S.practicePage||0,pages-1));S.practicePage=p;
  planningDialog(`<h4>${esc(t.n)} · 修炼记录</h4><p class="note">${esc(practiceSummary(t)||'尚无修炼记录')} · ${isDone(t)?'已达标':'尚未达标'}<br>一次表示一次投入，不是动作重复数；记录次数不代替验收。</p>${rs.slice(p*10,p*10+10).map(r=>`<div class="daily-history"><span>${r.date} · ${r.count}次 ${esc(r.note)}${r.scheduleId?' · 关联排期':''}</span>${projectTaskActive(t)?boardAction('修正','openPracticeRecordEdit',r.id)+boardAction('撤销','undoPracticeRecord',r.id):''}</div>`).join('')||'<div class="empty">还没有修炼记录。</div>'}<div class="toolbar"><button class="btn mini" onclick="S.practicePage--;showPracticeRecords(S.practiceTask)"${!p?' disabled':''}>←</button><span class="note">${p+1}/${pages}</span><button class="btn mini" onclick="S.practicePage++;showPracticeRecords(S.practiceTask)"${p===pages-1?' disabled':''}>→</button></div><div class="dlgfoot"><button class="btn" onclick="closeDlg()">关闭</button>${practiceActive(t)?boardAction('补记','editPracticeRecord',t.id):''}${boardAction('排期记录','showPracticePlans',t.id)}</div>`);
}
function showPracticePlans(id){
  const t=practiceTarget(nodeById(id));if(!isPracticeTask(t))return;
  const list=practiceOccurrences(t.id).filter(o=>o.plan).sort((a,b)=>a.plan.localeCompare(b.plan)||boardRank(a)-boardRank(b));
  const pages=Math.max(1,Math.ceil(list.length/10));if(S.practicePlanTask!==t.id){S.practicePlanPage=0;S.practicePlanTask=t.id;}const p=Math.min(Math.max(0,S.practicePlanPage||0),pages-1);S.practicePlanPage=p;
  planningDialog(`<h4>${esc(t.n)} · 排期记录</h4>${list.slice(p*10,p*10+10).map(o=>`<div class="daily-history"><span>${esc(planLabel(o))} · ${practiceCountForPlan(o)?'已推进 '+practiceCountForPlan(o)+'次':'未执行'}</span>${projectTaskActive(t)?boardAction('改期','planTask',o.id)+boardAction('取消','cancelTaskPlan',o.id):''}</div>`).join('')||'<p class="note">暂无安排。取消排期不删除修炼记录。</p>'}<div class="toolbar"><button class="btn mini" onclick="S.practicePlanPage--;showPracticePlans(S.practicePlanTask)"${!p?' disabled':''}>←</button><span class="note">${p+1}/${pages}</span><button class="btn mini" onclick="S.practicePlanPage++;showPracticePlans(S.practicePlanTask)"${p===pages-1?' disabled':''}>→</button></div><div class="dlgfoot"><button class="btn" onclick="closeDlg()">关闭</button>${practiceActive(t)?boardAction('新增安排','planTask',t.id):''}</div>`);
}
function practiceContext(n){const t=practiceTarget(n);return isPracticeTask(t)?boardAction('修炼记录','showPracticeRecords',t.id)+boardAction('排期记录','showPracticePlans',t.id)+(practiceActive(t)?practiceAction(n):''):'';}
