/* V0.17：四象限、扁平奇遇任务、归档与本地日记。无网络或AI调用。 */
const QUADRANTS=[['q1','重要且紧急'],['q2','重要不紧急'],['q3','紧急不重要'],['q4','不紧急不重要']];
function migrateLifeV13(data){
  const fail=message=>({ok:false,errors:[message]});
  if(data.lifeVersion!==undefined&&data.lifeVersion!==1)return fail('未知的事务与日记版本');
  if(data.diary===undefined)data.diary=[];
  if(!Array.isArray(data.diary))return fail('日记清单格式错误');
  const ids=new Set(),dates=new Set();
  for(const e of data.diary){
    if(!e||typeof e.id!=='string'||!e.id||ids.has(e.id)||!validPlanDate(e.date)||dates.has(e.date)||typeof e.title!=='string'||typeof e.body!=='string'||!e.body.trim()||typeof e.createdAt!=='string'||typeof e.updatedAt!=='string')return fail('日记字段损坏、ID或日期重复');
    ids.add(e.id);dates.add(e.date);
  }
  const projects=new Set((data.adventures||[]).map(a=>a.id));
  for(const n of data.quests.nodes){
    if(n.quadrant!==undefined&&n.quadrant!==''&&!QUADRANTS.some(q=>q[0]===n.quadrant))return fail('任务四象限标记无效：'+n.id);
    if(n.projectId!==undefined&&(!projects.has(n.projectId)||n.kind!=='task'||n.parent||n.independent!==true||n.xp!==0))return fail('奇遇任务归属或零奖励标记损坏：'+n.id);
  }
  for(const a of data.adventures||[]){
    if(a.archivePlans!==undefined&&(!Array.isArray(a.archivePlans)||a.archivePlans.some(p=>!p||typeof p.taskId!=='string'||!validPlanDate(p.date)||!['morning','afternoon','evening','unspecified'].includes(p.period))))return fail('奇遇原排期档案损坏：'+a.id);
  }
  data.lifeVersion=1;return {ok:true};
}
const isProjectTask=n=>!!n&&n.kind==='task'&&!isPracticeOccurrence(n)&&typeof n.projectId==='string'&&!!n.projectId;
function projectOfTask(n){return isProjectTask(n)?adventureById(n.projectId):null;}
function projectTaskActive(n){return !isProjectTask(n)||!!projectOfTask(n)&&projectOfTask(n).state!=='archived';}
function taskHasPlan(n){return isDailyTask(n)?dailyOccurrences(n.id).some(o=>!o.done&&validPlanDate(o.plan)):isPracticeTask(n)?!isDone(n)&&practiceOccurrences(n.id).some(o=>validPlanDate(o.plan)&&!practiceCountForPlan(o)):n?.kind==='task'&&validPlanDate(n.plan);}
function taskPlanBadge(n){const count=isDailyTask(n)?dailyOccurrences(n.id).filter(o=>!o.done&&o.plan).length:isPracticeTask(n)?practiceOccurrences(n.id).filter(o=>o.plan&&!practiceCountForPlan(o)).length:0;return taskHasPlan(n)?`<small class="task-plan-badge" title="${esc(count?'待完成安排 · '+count+'次':'已排期 · '+planLabel(n))}">✦ 已排期${count?' '+count+'次':''}</small>`:'';}
function taskMarkClass(n){const t=dailyTemplate(n)||practiceTarget(n);return (QUADRANTS.some(q=>q[0]===t?.quadrant)?' priority-'+t.quadrant:'')+(isProjectTask(t)?' project-task':'')+(taskHasPlan(n)?' task-planned':'')+(t?.leisure?' leisure-task':'')+(n?.kind==='task'||n?.kind==='rec'?' task-card':'')+(dailyTemplate(n)?' daily-kind':'')+(n?.kind==='task'&&isDone(n)?' task-achieved':'');}
function taskBadge(n,showPlan=true){const t=dailyTemplate(n)||practiceTarget(n),q=QUADRANTS.find(q=>q[0]===t?.quadrant);return `${isProjectTask(t)?'<small class="task-source-badge">奇遇</small>':''}${dailyTemplate(n)?'<small class="task-source-badge daily-badge">日常'+(t.leisure?' · 休闲':'')+'</small>':''}${q?`<small class="priority-tag">${q[1]}</small>`:''}${showPlan?taskPlanBadge(n):''}${n?.kind==='task'&&isDone(n)?'<small class="task-status-badge">✓ '+(isDailyOccurrence(n)?'本次已执行':isDailyTask(n)?'已结束':'已达成')+'</small>':''}`;}
function taskOrigin(n){n=practiceTarget(n);return isProjectTask(n)?projectOfTask(n)?.title||'奇遇已移除':ownerMainOf(n)?talentById(ownerMainOf(n).talent)?.t.n||ownerMainOf(n).n:independentAxisName(n);}
function taskAxis(n){n=practiceTarget(n);return isProjectTask(n)?projectOfTask(n)?.axisId:ownerMainOf(n)?mainBoardAxis(ownerMainOf(n)):n.axisId;}
function quadrantMenu(id){
  const n=nodeById(id);if(!n||n.kind!=='task'||isAdventureNode(n)||!projectTaskActive(n))return '';
  return `<div class="ctx-sub" tabindex="0" role="menuitem" aria-haspopup="true">置入四象限 <span>▶</span><div class="ctx-submenu" role="menu">${QUADRANTS.map(q=>`<button type="button" class="priority-${q[0]}" data-id="${esc(id)}" data-q="${q[0]}" onclick="setTaskQuadrant(this.dataset.id,this.dataset.q)">${n.quadrant===q[0]?'✓ ':''}${q[1]}</button>`).join('')}<button type="button" data-id="${esc(id)}" onclick="setTaskQuadrant(this.dataset.id,'')">取消象限标记</button></div></div>`;
}
function setTaskQuadrant(id,q){
  const original=nodeById(id),n=dailyTemplate(original)||practiceTarget(original);if(!n||n.kind!=='task'||isAdventureNode(n)||!projectTaskActive(n)||q&&!QUADRANTS.some(x=>x[0]===q))return false;
  $('ctx').classList.remove('on');
  return taskBoardTransaction(()=>{if(q)n.quadrant=q;else delete n.quadrant;},'');
}
function quadrantDropAllowed(n,scope){
  if(!n||n.kind!=='task'||isDone(n)||isAdventureNode(n)||!taskRealmUnlocked(n))return false;
  if(scope==='affair')return isIndependentTask(n)||isProjectTask(n);
  const main=ownerMainOf(n);
  return scope==='main'&&!!main&&taskPoolItems(main.id,'*').some(item=>item.id===practiceTarget(n).id);
}
function moveTaskQuadrant(id,q,scope){
  const n=nodeById(id);if(!QUADRANTS.some(item=>item[0]===q)||!quadrantDropAllowed(n,scope))return false;
  if(n.quadrant===q)return true;
  return setTaskQuadrant(id,q);
}
function positionQuadrantMenu(menu){
  menu.classList.remove('submenu-left','submenu-up');
  if(parseFloat(menu.style.left)+menu.offsetWidth+190>innerWidth)menu.classList.add('submenu-left');
  const branch=menu.querySelector?.('.ctx-sub');if(branch&&parseFloat(menu.style.top)+branch.offsetTop+210>innerHeight)menu.classList.add('submenu-up');
}
function turnQuadrant(scope,q,delta){const key='quadPage_'+scope+'_'+q;S[key]=Math.max(0,(S[key]||0)+delta);renderBoardSurface();}
function quadrantVisibleItems(scope,q){
  const axis=S['quadAxis_'+scope]||'',source=scope==='main'?mainBoardList().flatMap(m=>taskPoolItems(m.id,'*')):nodes().filter(n=>!isDailyOccurrence(n)&&(isProjectTask(n)||isIndependentTask(n))&&!isDone(n)&&projectTaskActive(n));
  return source.filter(n=>(!axis||(axis==='none'?!taskAxis(n):taskAxis(n)===axis))&&n.quadrant===q);
}
function quadrantTaskRow(n){
  return `<div class="quad-task current-task ${taskMarkClass(n)}" data-current-node="${esc(n.id)}" draggable="true" data-task-drag="${esc(n.id)}"><div class="pick-task-name"><b title="${esc(n.n)}">${esc(n.n)}</b>${practiceBadge(n)}<small>${taskPlanBadge(n)}${esc(taskOrigin(n))}${n.plan?' · '+esc(planLabel(n)):''}${isDailyTask(n)?' · '+dailySummary(n):''}</small></div>${practiceAction(n)}${boardAction(isDailyTask(n)?'完成一次':'完成','toggleDoneNode',n.id)}</div>`;
}
function quadrantBoard(scope){
  const axis=S['quadAxis_'+scope]||'',source=scope==='main'?mainBoardList().flatMap(m=>taskPoolItems(m.id,'*')):nodes().filter(n=>!isDailyOccurrence(n)&&(isProjectTask(n)||isIndependentTask(n))&&!isDone(n)&&projectTaskActive(n));
  const list=source.filter(n=>!axis||(axis==='none'?!taskAxis(n):taskAxis(n)===axis));
  return `<div class="toolbar"><label class="note">归属道 <select aria-label="${scope==='main'?'神通':'事务'}象限归属道" data-scope="${scope}" onchange="S['quadAxis_'+this.dataset.scope]=this.value;QUADRANTS.forEach(q=>S['quadPage_'+this.dataset.scope+'_'+q[0]]=0);renderBoardSurface()"><option value="">全部</option><option value="none"${axis==='none'?' selected':''}>未归属</option>${D.axes.map(a=>`<option value="${esc(a.id)}"${axis===a.id?' selected':''}>${esc(a.name)}</option>`).join('')}</select></label><span class="note">右键任务标记 · 未标注 ${list.filter(n=>!n.quadrant).length} 项仍在普通列表</span></div><div class="quadrant-board" data-quadrant-scope="${scope}">${QUADRANTS.map(([q,name])=>{
    const items=list.filter(n=>n.quadrant===q),pages=Math.max(1,Math.ceil(items.length/3)),key='quadPage_'+scope+'_'+q;S[key]=Math.min(S[key]||0,pages-1);
    return `<section class="quadrant-cell priority-${q}" data-quadrant="${q}" data-drop-quadrant="${q}" data-drop-scope="${scope}"><h4>${name}<small>${items.length} 项</small></h4>${items.slice(S[key]*3,S[key]*3+3).map(quadrantTaskRow).join('')||'<div class="quad-empty">尚无任务</div>'}<div class="quad-pager"><button class="btn mini" data-scope="${scope}" data-q="${q}" onclick="turnQuadrant(this.dataset.scope,this.dataset.q,-1)"${!S[key]?' disabled':''}>←</button><span>${S[key]+1}/${pages}</span><button class="btn mini" data-scope="${scope}" data-q="${q}" onclick="turnQuadrant(this.dataset.scope,this.dataset.q,1)"${S[key]===pages-1?' disabled':''}>→</button></div></section>`;
  }).join('')}</div><p class="note">左键详情，按住拖到其他象限或排期；移换象限只改优先级，不改日期或境界。Esc取消。</p>`;
}
function mainQuadrantShelf(){return `<div class="card ornate main-task-shelf" data-slip="任务"><h3>当前任务 <small>四象限管理图</small></h3><div class="toolbar"><button class="btn mini active">四象限</button><button class="btn mini" onclick="setMainTaskAxis('')">返回神通列表</button></div>${quadrantBoard('main')}</div>`;}
function affairTabs(){return `<div class="main-task-categories" aria-label="事务任务分类">${[['quadrant','四象限管理图'],['daily','日常'],['project','奇遇任务'],['independent','独立任务']].map(([id,name])=>`<button type="button" class="btn mini ${(S.affairView||'independent')===id?'active':''}" data-view="${id}" onclick="S.affairView=this.dataset.view;renderBoardSurface()">${name}</button>`).join('')}</div>`;}
function viewAffairShelf(){
  if(!S.affairView||S.affairView==='independent')return independentTaskSection().replace('<h3>独立任务','<h3>事务任务').replace('</h3>','</h3>'+affairTabs());
  return `<div class="card ornate affair-shelf" data-slip="事务"><h3>事务任务 <small>项目与临时事项 · 不计经验</small><button class="btn mini" style="margin-left:auto" onclick="${S.affairView==='daily'?'newDailyFromShelf()':'newIndependentTask()'}">＋ 新建任务</button></h3>${affairTabs()}${S.affairView==='quadrant'?quadrantBoard('affair'):S.affairView==='daily'?dailyTaskShelf():projectTaskShelf()}</div>`;
}
function projectTaskShelf(){
  const axis=S.projectTaskAxis||'',projects=(D.adventures||[]).filter(a=>a.state!=='archived'&&(!axis||a.axisId===axis));
  if(S.projectTaskProject&&!projects.some(a=>a.id===S.projectTaskProject))S.projectTaskProject='';
  const project=S.projectTaskProject||'',mode=S.projectTaskMode||'pending',list=nodes().filter(n=>isProjectTask(n)&&!isDailyTask(n)&&!isDailyOccurrence(n)&&projects.some(a=>a.id===n.projectId)&&(!project||n.projectId===project)&&(mode==='all'||(mode==='done'?isDone(n):!isDone(n))));
  const pages=Math.max(1,Math.ceil(list.length/6));S.projectTaskPage=Math.min(S.projectTaskPage||0,pages-1);
  return `<div class="toolbar"><select aria-label="奇遇任务归属道" onchange="S.projectTaskAxis=this.value;S.projectTaskPage=0;renderBoardSurface()"><option value="">全部道</option>${D.axes.map(a=>`<option value="${esc(a.id)}"${axis===a.id?' selected':''}>${esc(a.name)}</option>`).join('')}</select><select aria-label="奇遇任务状态" onchange="S.projectTaskMode=this.value;S.projectTaskPage=0;renderBoardSurface()">${[['pending','未完成'],['done','已完成'],['all','全部']].map(([v,t])=>`<option value="${v}"${mode===v?' selected':''}>${t}</option>`).join('')}</select><button class="btn mini" onclick="newProjectTaskFromShelf()">＋ 新建奇遇任务</button></div><div class="main-task-categories"><button class="btn mini ${!project?'active':''}" onclick="S.projectTaskProject='';S.projectTaskPage=0;renderBoardSurface()">全部奇遇</button>${projects.map(a=>`<button class="btn mini ${project===a.id?'active':''}" data-id="${esc(a.id)}" onclick="S.projectTaskProject=this.dataset.id;S.projectTaskPage=0;renderBoardSurface()">${esc(a.title)}</button>`).join('')}</div>${list.slice(S.projectTaskPage*6,S.projectTaskPage*6+6).map(projectTaskRow).join('')||'<div class="empty">这个范围没有奇遇任务；可先进入奇遇建立。</div>'}<div class="main-task-pagination"><span class="note">${list.length} 项 · 第 ${S.projectTaskPage+1}/${pages} 页</span><button class="btn mini" onclick="S.projectTaskPage--;renderBoardSurface()"${S.projectTaskPage===0?' disabled':''}>← 上一页</button><button class="btn mini" onclick="S.projectTaskPage++;renderBoardSurface()"${S.projectTaskPage===pages-1?' disabled':''}>下一页 →</button></div>`;
}
function projectTaskRow(n){
  if(isDailyTask(n))return dailyTaskRow(n);
  const active=projectTaskActive(n);
  return `<div class="pick-task current-task ${taskMarkClass(n)}" data-current-node="${esc(n.id)}"${active&&!isDone(n)?` draggable="true" data-task-drag="${esc(n.id)}"`:''}><div class="pick-task-name"><b>${esc(n.n)}</b>${taskBadge(n)}${practiceBadge(n)}<small>${esc(taskOrigin(n))}${n.plan?' · '+esc(planLabel(n)):''}${n.done?' · 已完成':''}</small></div><div class="iact">${boardAction('详情','showTaskDetail',n.id)}${active&&!isDone(n)?boardAction('待排','queueAffairTask',n.id):''}${active?boardAction('编辑','editProjectTask',n.id)+boardAction('排期','planTask',n.id)+practiceAction(n)+boardAction(n.done?'撤销':'完成','toggleProjectTask',n.id)+boardAction('删除','deleteProjectTask',n.id,'warn'):'<span class="note">已归档 · 只读</span>'}</div></div>`;
}
function newProjectTaskFromShelf(daily=false){
  const active=(D.adventures||[]).filter(a=>a.state!=='archived');if(!active.length){toast('先在奇遇页面建立项目。');return;}
  if(S.projectTaskProject)return editProjectTask(null,S.projectTaskProject,daily);
  form('选择所属奇遇',[{k:'project',label:'奇遇',type:'select',options:active.map(a=>a.title+' · '+a.id),value:active[0].title+' · '+active[0].id}],v=>{const a=active.find(a=>a.title+' · '+a.id===v.project);if(a)editProjectTask(null,a.id,daily);});
}
function editProjectTask(id,projectId,dailyDefault=false){
  const requested=id?nodeById(id):null,existing=dailyTemplate(requested)||requested,a=adventureById(existing?.projectId||projectId);
  if(!a||a.state==='archived'||id&&!isProjectTask(existing)){toast('请先恢复奇遇，再修改任务。');return;}
  form(existing?'编辑奇遇任务':'新建奇遇任务 · '+a.title,[
    {k:'n',label:'任务名称（必填）',value:existing?.n||''},
    {k:'type',label:'任务类型（可修改；有历史记录时需先处理）',type:'select',options:['普通任务','日常任务'],value:existing?(isDailyTask(existing)?'日常任务':'普通任务'):dailyDefault?'日常任务':'普通任务'},
    {k:'leisure',label:'休闲（双层方框）',type:'checkbox',value:!!existing?.leisure},
    {k:'note',label:'修炼内容（可选）',type:'textarea',value:existing?.note||''},
    {k:'deliverable',label:'破关条件（可选）',type:'textarea',value:existing?.deliverable||''},
    {k:'plan',label:'新增一次排期（可空，原安排在日历中调整）',type:'date',value:existing?.plan||''},
    {k:'period',label:'时段',type:'select',options:['待分时','上午','下午','晚上'],value:periodName(existing?periodOf(existing):'morning')}
  ],v=>{
    const wasDaily=!!existing&&isDailyTask(existing),daily=v.type==='日常任务';if(v.leisure&&!daily){toast('休闲标签仅用于日常任务，请先选择日常类型');return;}
    // 类型互改只允许在对应侧没有历史数据时进行，避免日常账本/修炼记录失去归属。
    if(existing&&wasDaily!==daily){
      if(wasDaily){
        if(dailyOccurrences(existing.id).length||dailyRecords(existing.id,true).length){toast('这条日常已有安排或计次记录，不能直接改成普通任务；可保留为日常，或新建普通任务。');return;}
        if(existing.done){toast('已结束的日常请先重新开启，再改任务类型。');return;}
      }else{
        if(practiceOccurrences(existing.id).length||practiceRecords(existing.id,true).length){toast('这条任务已有修炼安排或记录，不能直接改成日常任务；可新建日常任务。');return;}
        if(existing.done){toast('已完成的普通任务请先撤销完成，再改日常任务。');return;}
        if(existing.plan){toast('这条任务还有排期，请先取消排期，再改日常任务。');return;}
      }
    }
    if(daily&&existing?.done&&v.plan){toast('请先重新开启日常，再添加安排');return;}
    if(!String(v.n||'').trim()||v.plan&&!validPlanDate(v.plan)||adventureById(a.id)?.state==='archived'){toast('检查名称、日期与奇遇状态。');return;}
    const period=DAY_PERIODS.find(p=>p[1]===v.period)?.[0]||'unspecified';
    taskBoardTransaction(()=>{
      const n=existing?nodeById(existing.id):{id:nextId('project-task-'),kind:'task',parent:null,independent:true,projectId:a.id,xp:0,done:false,created:today(),createdAt:localMinute()},old=n.plan?[n.plan,periodOf(n)]:null,same=n.plan===v.plan&&periodOf(n)===period;
      D.resourceHub=ZhiwoResources.replace(D.resourceHub,ZhiwoResources.ref("task",n.id),v.resourceRows||[]);
      Object.assign(n,{n:String(v.n).trim(),note:v.note||'',deliverable:v.deliverable||'',plan:daily?'':v.plan||''});
      if(daily){n.daily=true;n.leisure=!!v.leisure;}else{delete n.daily;delete n.leisure;}
      if(!existing)nodes().push(n);
      if(n.plan){n.planPeriod=period;if(!same)n.planOrder=slotTasks(n.plan,period).filter(t=>t.id!==n.id).length;}else{delete n.planPeriod;delete n.planOrder;}
      if(old)slotTasks(...old).forEach((t,i)=>t.planOrder=i);
      if(daily){dailyOccurrences(n.id).forEach(o=>o.n=n.n);if(v.plan&&!n.done&&!dailyOccurrences(n.id).some(o=>!o.done&&o.plan===v.plan&&periodOf(o)===period))nodes().push(newDailyOccurrence(n,v.plan,period,slotTasks(v.plan,period).length));}
    },'');
  },['task',existing?.id]);
  const type=$('fld1'),leisure=$('fld2');if(type?.addEventListener&&leisure?.closest){const sync=()=>{leisure.closest('.fld').hidden=type.value!=='日常任务';if(type.value!=='日常任务')leisure.checked=false;};type.addEventListener('change',sync);sync();}
}
function toggleProjectTask(id){
  if(dailyTemplate(nodeById(id)))return completeDailyTask(id);
  const n=nodeById(id),a=projectOfTask(n);if(!a||a.state==='archived'){toast('已归档奇遇的任务只读。');return false;}
  return taskBoardTransaction(()=>{
    n.done=!n.done;if(n.done){n.doneAt=today();n.completedAt=localMinute();}else{delete n.doneAt;delete n.completedAt;}
    adventureById(a.id).logs.push({id:nextId('task-log-'),at:localMinute(),title:(n.done?'完成任务：':'撤销任务完成：')+n.n,note:n.done?n.deliverable||n.note||'':'原完成已撤销，任务重新待办。',taskId:n.id,taskAction:n.done?'completed':'reopened',createdAt:localMinute()});
  },'');
}
function deleteProjectTask(id){
 const raw=nodeById(id),t=dailyTemplate(raw)||practiceTarget(raw)||raw,a=t&&projectOfTask(t);
 if(!t||!a||!isProjectTask(t)){toast('只能删除奇遇任务。');return;}
 const daily=isDailyTask(t),todays=daily?dailyOccurrences(t.id):[],todayRecs=daily?dailyRecords(t.id,true):[];
 const pract=!daily&&isPracticeTask(t)?practiceOccurrences(t.id):[],practRecs=!daily&&isPracticeTask(t)?practiceRecords(t.id,true):[];
 const bits=[];if(todays.length)bits.push('日常安排 '+todays.length+' 条');
 if(todayRecs.length)bits.push('日常计次 '+todayRecs.reduce((sum,r)=>sum+(r.count||0),0)+' 次／'+todayRecs.length+' 条记录');
 if(pract.length)bits.push('修炼安排 '+pract.length+' 条');
 if(practRecs.length)bits.push('修炼记录 '+practRecs.length+' 条');
 const extra=bits.length?'将一并删除：'+bits.join('、')+'；':'',
 msg=(daily?'删除日常「':'删除任务「')+t.n+'」？'+extra+'删除后不可恢复，建议先导出整包备份。';
 confirmBox(msg,()=>taskBoardTransaction(()=>{
  const removeIds=new Set([t.id,...todays.map(o=>o.id),...pract.map(o=>o.id)]);
  D.quests.nodes=nodes().filter(n=>!removeIds.has(n.id));
  D.quests.dailyRecords=(D.quests.dailyRecords||[]).filter(r=>r.taskId!==t.id&&!removeIds.has(r.scheduleId));
  D.quests.practiceRecords=(D.quests.practiceRecords||[]).filter(r=>r.taskId!==t.id&&!removeIds.has(r.scheduleId));
  if(Array.isArray(a.logs))a.logs.push({id:nextId('task-log-'),at:localMinute(),title:'删除'+(daily?'日常：':'任务：')+t.n,note:'删除任务及其关联安排／记录'+(bits.length?'；'+bits.join('、'):''),taskId:t.id,createdAt:localMinute()});
 },''));
}
function showProjectTaskDetail(id){
  const daily=dailyTemplate(nodeById(id));if(daily){showDailyDetail(id);return;}
  const n=nodeById(id),a=projectOfTask(n);if(!a)return;
  planningDialog(`<h4>${esc(n.n)}</h4><p class="note">${esc(a.title)} · ${esc(axisById(a.axisId)?.name||'未归属')} · ${n.done?'已完成':practiceSummary(n)||'未完成'}${a.state==='archived'?' · 已归档':''}</p><div class="task-detail plan-text"><b>修炼内容</b><p>${esc(n.note||n.n)}</p></div>${ZhiwoResourceUI.display("task",n.id)}<div class="task-detail plan-text"><b>破关条件</b><p>${esc(n.deliverable||'完成上述事项。')}</p></div><div class="dlgfoot"><button class="btn" onclick="closeDlg()">关闭</button>${boardAction('进入奇遇','openTaskProject',id)}${a.state!=='archived'?boardAction('编辑','editProjectTask',id)+boardAction('排期','planTask',id)+practiceAction(n)+boardAction('修炼记录','showPracticeRecords',id)+boardAction(n.done?'撤销完成':'完成','toggleProjectTask',id)+boardAction('删除任务','deleteProjectTask',id,'warn'):''}</div>`);
}
function openTaskProject(id){const a=projectOfTask(nodeById(id));if(a)openAdventure(a.id);}
function archiveAdventure(id){
  const a=adventureById(id);if(!a||a.state==='archived')return;
  const pending=nodes().filter(n=>n.projectId===id&&!isDone(n)),planned=pending.filter(n=>n.plan);
  confirmBox(`归档「${a.title}」？还有 ${pending.length} 个未完成任务，${planned.length} 个仍占排期。确认后未完成排期将移出，任务与原安排留在档案；不会自动完成任务。`,()=>{
    if(taskBoardTransaction(()=>{
      const current=adventureById(id);current.state='archived';current.archivedAt=localMinute();if(!current.archivePlans)current.archivePlans=[];
      const original=planned.map(n=>({taskId:n.id,date:n.plan,period:periodOf(n),order:n.planOrder??null,archivedAt:localMinute()}));current.archivePlans.push(...original);
      for(const n of planned){n.plan='';delete n.planPeriod;delete n.planOrder;}
      original.forEach(p=>slotTasks(p.date,p.period).forEach((t,i)=>t.planOrder=i));
    },'')){playArchiveSeal();toast('奇遇已归档，记录完整保留。');}
  });
}
function restoreAdventure(id){
  const a=adventureById(id);if(!a||a.state!=='archived')return;
  confirmBox('恢复奇遇？未完成任务将回到道途，旧排期不会自动恢复。',()=>taskBoardTransaction(()=>{adventureById(id).state='active';adventureById(id).restoredAt=localMinute();},''));
}
function playArchiveSeal(){
  const el=document.createElement?.('div');if(!el)return;
  el.className='archive-seal';el.textContent='奇遇 · 封存';el.setAttribute('role','status');document.body.appendChild(el);setTimeout(()=>el.remove(),1100);
}
function adventureTaskPanel(a){
  const list=nodes().filter(n=>n.projectId===a.id&&!isDailyOccurrence(n)&&!isPracticeOccurrence(n)),key='projectPage_'+a.id,pages=Math.max(1,Math.ceil(list.length/6));S[key]=Math.min(S[key]||0,pages-1);
  return `<h4>奇遇任务 · ${list.filter(isDone).length}/${list.length} 已完成</h4>${a.state!=='archived'?`<div class="toolbar">${adventureButton('＋ 新建奇遇任务','newTaskInAdventure',a.id)}</div>`:''}${list.slice(S[key]*6,S[key]*6+6).map(projectTaskRow).join('')||'<div class="empty">还没有任务，可以先记下下一件要做的事。</div>'}<div class="toolbar"><button class="btn mini" data-id="${esc(a.id)}" onclick="S['projectPage_'+this.dataset.id]--;renderBoardSurface()"${!S[key]?' disabled':''}>←</button><span class="note">${S[key]+1}/${pages}</span><button class="btn mini" data-id="${esc(a.id)}" onclick="S['projectPage_'+this.dataset.id]++;renderBoardSurface()"${S[key]===pages-1?' disabled':''}>→</button></div>${a.archivePlans?.length?`<details class="route-help"><summary>归档时移出的排期 · ${a.archivePlans.length}项</summary>${a.archivePlans.map(p=>`<p class="note">${esc(nodeById(p.taskId)?.n||p.taskId)} · ${esc(p.date)} ${periodName(p.period)}</p>`).join('')}</details>`:''}`;
}
function newTaskInAdventure(id){editProjectTask(null,id);}

/* 日记只存正文与日期等结构化字段，不向成长事件写入日记内容。 */
const diaryDrafts=new Map();
const diaryFingerprint=e=>JSON.stringify(e?{id:e.id,title:e.title,body:e.body,updatedAt:e.updatedAt}:null);
function diaryEntry(date){return (D.diary||[]).find(e=>e.date===date);}
function diaryDraft(date){
  if(!diaryDrafts.has(date)){const e=diaryEntry(date);diaryDrafts.set(date,{date,title:e?.title||'',body:e?.body||'',base:diaryFingerprint(e)});}
  return diaryDrafts.get(date);
}
function diaryDirty(d){const e=diaryEntry(d.date);return d.title!==(e?.title||'')||d.body!==(e?.body||'');}
function updateDiaryDraft(key,value){
  const d=diaryDraft(S.diaryDate||today());if(!['title','body'].includes(key))return;d[key]=value;
  const status=$('diarySaveState');if(status)status.textContent=diaryDirty(d)?'未保存 · 切换页面暂留草稿，关闭前请保存':diaryEntry(d.date)?'已保存':'这一天还没有日记';
}
function openDiaryDate(date){if(!validPlanDate(date)){renderDiarySurface();toast('请选择有效日期。');return;}S.diaryDate=date;renderDiarySurface();}
function renderDiarySurface(){if(S.tab==='diary'){$('stage').innerHTML=viewDiary();bind();}}
function diaryMatches(query){
  const terms=String(query||'').trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return (D.diary||[]).filter(e=>terms.every(t=>(e.date+'\n'+e.title+'\n'+e.body).toLocaleLowerCase().includes(t))).sort((a,b)=>b.date.localeCompare(a.date));
}
function searchDiary(query){S.diaryQuery=query;S.diaryPage=0;renderDiarySurface();}
function turnDiaryPage(delta){S.diaryPage=Math.max(0,(S.diaryPage||0)+delta);renderDiarySurface();}
function saveDiary(){
  const date=S.diaryDate||today(),d=diaryDraft(date),existing=diaryEntry(date);
  if(!validPlanDate(date)||!d.body.trim()){toast('先写下日记正文；删除请使用删除按钮。');return false;}
  if(d.base!==diaryFingerprint(existing)){toast('已保存日记在导入或回档后发生变化。草稿仍保留，请复制草稿后重新载入，避免覆盖。');return false;}
  if(!diaryDirty(d)){toast('没有新的改动。');return true;}
  const ok=taskBoardTransaction(()=>{
    const e=diaryEntry(date),now=localMinute();
    if(e)Object.assign(e,{title:d.title,body:d.body,updatedAt:now});
    else D.diary.push({id:nextId('diary-'),date,title:d.title,body:d.body,createdAt:now,updatedAt:now});
  },'');
  if(ok){d.base=diaryFingerprint(diaryEntry(date));renderDiarySurface();toast('日记已保存在本地，记得定期导出整包备份。');}
  return ok;
}
function reloadDiary(){
  const date=S.diaryDate||today();
  confirmBox('放弃这一天未保存的草稿，重新载入已保存内容？',()=>{diaryDrafts.delete(date);renderDiarySurface();});
}
function deleteDiary(){
  const date=S.diaryDate||today(),e=diaryEntry(date);if(!e){toast('这一天尚无已保存日记。');return;}
  confirmBox('删除 '+date+' 的日记及其草稿？若没有先前备份则无法恢复，建议先导出整包。',()=>{
    if(taskBoardTransaction(()=>{D.diary=D.diary.filter(e=>e.date!==date);},'')){diaryDrafts.delete(date);renderDiarySurface();}
  });
}
function viewDiary(){
  const date=S.diaryDate||today(),d=diaryDraft(date),entry=diaryEntry(date),list=diaryMatches(S.diaryQuery),pages=Math.max(1,Math.ceil(list.length/6));S.diaryPage=Math.min(S.diaryPage||0,pages-1);
  return `<div class="diary-layout"><section class="diary-book"><header><h3>日记 <small>留一页，记今日之事</small></h3><div class="toolbar"><label>日期 <input type="date" aria-label="日记日期" value="${esc(date)}" onchange="openDiaryDate(this.value)"></label><button class="btn mini" onclick="openDiaryDate(today())">回到今天</button></div></header><div class="diary-sheet"><label class="diary-label" for="diaryTitle">题记（可选）</label><input id="diaryTitle" class="diary-title" aria-label="日记标题" placeholder="今天值得记住的事……" value="${esc(d.title)}" oninput="updateDiaryDraft('title',this.value)"><label class="diary-label" for="diaryBody">正文</label><textarea id="diaryBody" class="diary-body" aria-label="日记正文" placeholder="写下关键的内容、今天做了什么，或此刻的想法。" oninput="updateDiaryDraft('body',this.value)">${esc(d.body)}</textarea></div><footer><p id="diarySaveState" class="note" role="status">${diaryDirty(d)?'未保存 · 切换页面暂留草稿，关闭前请保存':entry?'已保存 · 最近修订 '+esc(entry.updatedAt.replace('T',' ')):'这一天还没有日记'}</p><div class="toolbar"><button class="btn" onclick="saveDiary()">保存日记</button><button class="btn mini" onclick="reloadDiary()">重新载入</button><button class="btn mini warn" onclick="deleteDiary()"${!entry?' disabled':''}>删除本篇</button></div><p class="note">仅本地保存，不上传、不计经验。每个日期一篇，可反复补写；随整包存档导出。草稿未保存时不要直接关闭页面。</p></footer></section><aside class="card ornate diary-index" data-slip="翻阅"><h3>翻阅旧页 <small>${(D.diary||[]).length} 篇</small></h3><label class="note" for="diarySearch">关键词（标题／正文／日期）</label><input id="diarySearch" type="search" aria-label="搜索日记" placeholder="输入关键词，回车搜索" value="${esc(S.diaryQuery||'')}" onkeydown="if(event.key==='Enter'){event.preventDefault();searchDiary(this.value)}"><div class="toolbar"><button class="btn mini" onclick="searchDiary($('diarySearch').value)">搜索</button><button class="btn mini" onclick="searchDiary('')">全部日记</button></div><p class="note">匹配 ${list.length} 篇；多个词用空格分隔，需同时包含。</p>${list.slice(S.diaryPage*6,S.diaryPage*6+6).map(e=>`<button type="button" class="diary-result ${e.date===date?'active':''}" data-date="${esc(e.date)}" onclick="openDiaryDate(this.dataset.date)"><time>${esc(e.date)}</time><b>${esc(e.title||'无题')}</b><span>${esc(e.body.slice(0,90))}${e.body.length>90?'…':''}</span></button>`).join('')||'<div class="empty">没有匹配的已保存日记。</div>'}<div class="toolbar"><button class="btn mini" onclick="turnDiaryPage(-1)"${!S.diaryPage?' disabled':''}>←</button><span class="note">${S.diaryPage+1}/${pages}</span><button class="btn mini" onclick="turnDiaryPage(1)"${S.diaryPage===pages-1?' disabled':''}>→</button></div></aside></div>`;
}
addEventListener('beforeunload',e=>{if([...diaryDrafts.values()].some(diaryDirty)){e.preventDefault();e.returnValue='';}});
