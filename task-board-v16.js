/* 知我 V0.16.1：六席神通货架、本境任务选择、独立事项与排期排序。运行依赖；不定义任何道的内容。 */
function migrateTaskBoardV12(data){
  if(data.taskBoardVersion!=null&&data.taskBoardVersion!==1)return {ok:false,errors:['未知的任务工作台版本，未降级覆盖']};
  const ns=data.quests&&data.quests.nodes;
  if(!Array.isArray(ns))return {ok:false,errors:['任务清单缺失']};
  const byId=new Map(ns.map(n=>[n.id,n])),groups=new Map();
  function archived(n){let cur=n,seen=new Set();while(cur&&!seen.has(cur.id)){if(cur.hiddenAdventure)return true;seen.add(cur.id);cur=byId.get(cur.parent);}return false;}
  for(const n of ns){
    if(n.kind!=='task'||!n.plan||archived(n))continue;
    const key=n.plan+'|'+(['morning','afternoon','evening'].includes(n.planPeriod)?n.planPeriod:'unspecified');
    if(!groups.has(key))groups.set(key,[]);groups.get(key).push(n);
  }
  for(const list of groups.values()){
    if(data.taskBoardVersion!==1||list.some(n=>!Number.isFinite(n.planOrder)||n.planOrder<0)){
      list.sort((a,b)=>(Number.isFinite(a.planOrder)?a.planOrder:Infinity)-(Number.isFinite(b.planOrder)?b.planOrder:Infinity));
      list.forEach((n,i)=>{n.planOrder=i;});
    }
  }
  data.taskBoardVersion=1;return {ok:true};
}
const isIndependentTask = n => !!n&&n.kind==='task'&&!n.parent&&!n.projectId&&!isPracticeOccurrence(n);
// 只限制执行，不删去未来境界的规划、旧排期或既有完成记录。
function taskRealmUnlocked(n){const t=practiceTarget(n);return !!t&&projectTaskActive(t)&&(!isDailyTask(t)||!t.done)&&(!isDailyOccurrence(t)||!dailyTemplate(t)?.done||t.done)&&(t.kind==='task'||stageUnlocked(stageOf(t)));}
// 日期、排序和界面筛选都不改变验收结果；不借全局 render 重算境界。
function renderBoardSurface(){
  if(S.tab==='quest'&&D.attention){$('stage').innerHTML=viewAttentionJourney();bind();}
  else if(S.tab==='quest'){
    const main=S.focusMain?nodeById(S.focusMain):null;
    $('stage').innerHTML=main&&main.kind==='main'&&!main.hiddenAdventure?viewMainTree(main):viewTaskBoard();bind();
  }else if(S.tab==='time'){$('stage').innerHTML=viewTime();bind();}
  else if(S.tab==='adventure'){$('stage').innerHTML=viewMechanicalAdventure();bind();}
  else if(S.tab==='diary'){renderDiarySurface();}
}
const boardRank = n => Number.isFinite(n.planOrder)?n.planOrder:Infinity;
function orderedPlannedOn(date){
  return nodes().filter(n=>n.kind==='task'&&n.plan===date&&!isAdventureNode(n)).sort((a,b)=>boardRank(a)-boardRank(b));
}
function slotTasks(date,period){return orderedPlannedOn(date).filter(n=>periodOf(n)===period);}
function boardAction(label,fn,id,extra=''){
  return `<button type="button" class="btn mini ${extra}" data-id="${esc(id)}" onclick="event.stopPropagation();document.getElementById('ctx')?.classList.remove('on');${fn}(this.dataset.id)">${label}</button>`;
}
/* 单次事务写入；失败时恢复原节点对象，表单回调可继续重试。 */
function taskBoardTransaction(change,title,note=''){
  if(loadBlocked){toast('当前存档处于保护状态，不能保存。');return false;}
  const oldHub=D.resourceHub,refs=nodes().slice(),before=JSON.parse(JSON.stringify(refs)),oldEvents=D.events,oldDirty=dirty,oldProjects=JSON.parse(JSON.stringify(D.adventures||[])),oldDiary=JSON.parse(JSON.stringify(D.diary||[])),oldDaily=JSON.parse(JSON.stringify(D.quests.dailyRecords||[])),oldPractice=JSON.parse(JSON.stringify(D.quests.practiceRecords||[]));
  function rollback(){D.resourceHub=oldHub;refs.forEach((n,i)=>{Object.keys(n).forEach(k=>delete n[k]);Object.assign(n,before[i]);});D.quests.nodes=refs;D.quests.dailyRecords=oldDaily;D.quests.practiceRecords=oldPractice;D.events=oldEvents;D.adventures=oldProjects;D.diary=oldDiary;dirty=oldDirty;}
  try{
    change();
    if(title)D.events=[{at:today(),type:'misc',title,note,target:'',delta:0,dims:[],tpl:''},...(D.events||[])];
    if(!saveLocal()){rollback();return false;}
  }catch(e){rollback();toast('操作未能保存，原任务保留。');return false;}
  closeDlg();renderDataBar();renderBoardSurface();return true;
}
function placeBoardTasks(ids,date,period,beforeId){
  let selected=[...new Set(ids)].map(nodeById);const validPeriods=['unspecified',...DAY_PERIODS.map(p=>p[0])];
  if(!selected.length||!validPlanDate(date)||!validPeriods.includes(period)||selected.some(n=>!n||n.kind!=='task'||isAdventureNode(n)))return false;
  if(selected.some(n=>!taskRealmUnlocked(n))){toast('请先达成前一境，再执行或安排这一境的任务。');return false;}
  if(selected.some(n=>isDone(n)&&(n.plan!==date||periodOf(n)!==period)))return false;
  const daily=dailyScheduleNodes(selected,date,period),practice=practiceScheduleNodes(daily.items,date,period);daily.created.push(...practice.created);selected=[...new Map(practice.items.map(n=>[n.id,n])).values()];
  if(selected.some(n=>isPracticeOccurrence(n)&&practiceCountForPlan(n)&&(n.plan!==date||periodOf(n)!==period))){toast('这次安排已推进，请新增安排；修炼历史不会被挪到其他日期。');return false;}
  if(selected.some(n=>isPracticeOccurrence(n)&&isDone(n)&&n.plan!==date))return false;
  if(!daily.created.length&&beforeId===undefined&&selected.every(n=>n.plan===date&&periodOf(n)===period))return true;
  const selectedIds=new Set(selected.map(n=>n.id)),current=slotTasks(date,period),rest=current.filter(n=>!selectedIds.has(n.id));
  let position=beforeId==null?rest.length:rest.findIndex(n=>n.id===beforeId);if(position<0)position=rest.length;
  const destination=[...rest.slice(0,position),...selected,...rest.slice(position)];
  if(current.map(n=>n.id).join('\0')===destination.map(n=>n.id).join('\0')&&selected.every(n=>n.plan===date&&periodOf(n)===period))return true;
  const sources=selected.filter(n=>n.plan).map(n=>[n.plan,periodOf(n)]);
  const moved=!!daily.created.length||selected.some(n=>n.plan!==date||periodOf(n)!==period);
  return taskBoardTransaction(()=>{
    nodes().push(...daily.created);selected.forEach(n=>{n.plan=date;n.planPeriod=period;});destination.forEach((n,i)=>{n.planOrder=i;});
    sources.forEach(([d,p])=>{if(d!==date||p!==period)slotTasks(d,p).forEach((n,i)=>{n.planOrder=i;});});
  },(moved?'安排任务：':'调整排期顺序：')+selected.map(n=>n.n).join('、'),date+' · '+periodName(period));
}
function commitBoardTaskPlan(id,date,period,title){
  const n=nodeById(id);if(!n||n.kind!=='task'||isAdventureNode(n))return false;
  if(date)return placeBoardTasks([id],date,period);
  if(!n.plan)return true;
  const original=[n.plan,periodOf(n)];
  return taskBoardTransaction(()=>{
    if(isPracticeOccurrence(n))n.cancelledPlan={date:n.plan,period:periodOf(n),order:n.planOrder??null,cancelledAt:localMinute()};
    n.plan='';delete n.planPeriod;delete n.planOrder;
    slotTasks(...original).forEach((item,i)=>{item.planOrder=i;});
  },title+n.n,'只取消排期，任务与完成记录保留。');
}
function moveScheduledTask(id,direction){
  const n=nodeById(id);if(!n?.plan)return;
  const list=slotTasks(n.plan,periodOf(n)),i=list.findIndex(t=>t.id===id),next=i+direction;
  if(next<0||next>=list.length)return;
  const before=direction<0?list[next].id:list[next+1]?.id||null;
  placeBoardTasks([id],n.plan,periodOf(n),before);
}
function boardUp(id){moveScheduledTask(id,-1);}function boardDown(id){moveScheduledTask(id,1);}

/* 独立事项不挂主线；新建事项零奖励，旧独立任务的奖励字段保持原样。 */
function independentAxisName(n){return n.axisId?(axisById(n.axisId)?.name||'原归属道已移除'):'不关联道';}
function editIndependentTask(id,presetDate='',presetPeriod='morning'){
  const existing=id?nodeById(id):null;if(id&&!isIndependentTask(existing))return;
  const choices=[{label:'不关联道',id:''},...D.axes.map(a=>({label:a.name+' · '+a.id,id:a.id}))];
  if(existing?.axisId&&!axisById(existing.axisId))choices.push({label:'原归属已移除 · '+existing.axisId,id:existing.axisId});
  const date=existing?existing.plan||'':presetDate;
  form(existing?'编辑独立任务':'新建独立任务',[
    {k:'n',label:'任务名称（必填）',value:existing?.n||''},
    {k:'note',label:'事项说明／完成要求（可选）',type:'textarea',value:existing?.note||''},
    {k:'axis',label:'归属道（可选，仅分类）',type:'select',options:choices.map(c=>c.label),value:choices.find(c=>c.id===(existing?.axisId||''))?.label||'不关联道'},
    {k:'plan',label:'新增一次排期（可空，原安排在排期记录中调整）',type:'date',value:date},
    {k:'period',label:'时段（选了日期才生效）',type:'select',options:['待分时','上午','下午','晚上'],value:periodName(existing?periodOf(existing):presetPeriod)},
    ...(existing?[{k:'completionNote',label:'执行结果／备注（可选）',type:'textarea',value:existing.completionNote||''}]:[])
  ],v=>{
    const title=String(v.n||'').trim(),choice=choices.find(c=>c.label===v.axis),period=DAY_PERIODS.find(p=>p[1]===v.period)?.[0]||'unspecified';
    if(!title||!choice||(v.plan&&!validPlanDate(v.plan))){toast('请填写名称并检查日期。');return;}
    const oldSlot=existing?.plan?[existing.plan,periodOf(existing)]:null;
    if(taskBoardTransaction(()=>{
      let n=existing?nodeById(id):{id:nextId('independent-'),kind:'task',parent:null,independent:true,xp:0,done:false,created:today(),createdAt:localMinute()};
      const same=!!n.plan&&n.plan===v.plan&&periodOf(n)===period;
      D.resourceHub=ZhiwoResources.replace(D.resourceHub,ZhiwoResources.ref("task",n.id),v.resourceRows||[]);
      Object.assign(n,{n:title,note:v.note||'',axisId:choice.id,plan:v.plan||''});
      if(existing)n.completionNote=v.completionNote||'';else nodes().push(n);
      if(n.plan){n.planPeriod=period;if(!same){const peers=slotTasks(n.plan,period).filter(t=>t.id!==n.id);[...peers,n].forEach((t,i)=>{t.planOrder=i;});}}
      else{delete n.planPeriod;delete n.planOrder;}
      if(oldSlot&&(oldSlot[0]!==n.plan||oldSlot[1]!==period))slotTasks(...oldSlot).forEach((t,i)=>{t.planOrder=i;});
    },(existing?'更新独立任务：':'新建独立任务：')+title,choice.label)){
      S.schedulePicker=null;if(!existing){S.independentMode='pending';S.independentAxis='';renderBoardSurface();}toast(existing?'独立任务已保存':'独立任务已建立，不计经验');
    }
  },['task',id]);
}
function newIndependentTask(){editIndependentTask();}
function toggleIndependentTask(id){
  const n=nodeById(id);if(!isIndependentTask(n))return;
  if(!n.independent){toggleDoneNode(id);return;} // 旧任务仍沿用原奖励机制，不重写历史。
  const completed=!n.done;
  if(taskBoardTransaction(()=>{
    n.done=completed;if(completed){n.doneAt=today();n.completedAt=localMinute();}else{delete n.doneAt;delete n.completedAt;}
  },(completed?'完成独立任务：':'撤销独立任务完成：')+n.n,independentAxisName(n)+(n.completionNote?' · '+n.completionNote:'')))toast(completed?'已完成，可在详情补充执行结果':'已撤销完成');
}
function showIndependentTaskDetail(id){
  const n=nodeById(id);if(!isIndependentTask(n))return;
  planningDialog(`<h4>${esc(n.n)}</h4><p class="note">${esc(independentAxisName(n))} · ${n.done?'已完成':'未完成'}${n.independent?' · 不计经验':''}<br>计划：${esc(planLabel(n)||'未排期')}${n.completedAt?'<br>标记完成：'+esc(n.completedAt.replace('T',' ')):n.doneAt?'<br>原完成日期：'+esc(n.doneAt):''}</p>${n.note?'<div class="task-detail plan-text">'+esc(n.note)+'</div>':''}${n.deliverable?'<div class="task-detail plan-text"><b>原完成要求</b><p>'+esc(n.deliverable)+'</p></div>':''}${ZhiwoResourceUI.display("task",n.id)}${n.completionNote?'<div class="task-detail plan-text"><b>执行结果／备注</b><p>'+esc(n.completionNote)+'</p></div>':''}<div class="dlgfoot"><button class="btn" onclick="closeDlg()">关闭</button>${practiceBadge(n)}${boardAction('编辑／记结果','editIndependentTask',id)}${boardAction('排期','planTask',id)}${practiceAction(n)}${boardAction('修炼记录','showPracticeRecords',id)}${boardAction(n.done?'撤销完成':'完成','toggleIndependentTask',id)}</div>`);
}

/* 任务池视图状态只存在当前页面会话，不写入角色存档。 */
const taskPoolViews=new Map();
function mainBoardList(){return nodes().filter(n=>n.kind==='main'&&!n.hiddenMerged&&!n.hiddenAdventure);}
function poolView(mainId){if(!taskPoolViews.has(mainId))taskPoolViews.set(mainId,{selected:null,stage:null});return taskPoolViews.get(mainId);}
function poolStage(mainId){
  const list=stagesOf(mainId),chosen=poolView(mainId).stage;return chosen==='*'||list.some(s=>s.id===chosen)?chosen:list.length?(list.find(s=>!isDone(s))?.id||'*'):'*';
}
function taskPoolItems(mainId,stageId,showCompleted=false){
  const chosen=stageId||poolStage(mainId);
  return nodes().filter(n=>n.kind==='task'&&!isPracticeOccurrence(n)&&!isAdventureNode(n)&&ownerMainOf(n)?.id===mainId&&taskRealmUnlocked(n)&&(showCompleted||!isDone(n))&&(chosen==='*'||stageOf(n)?.id===chosen));
}
function taskPath(n){
  const names=[],main=ownerMainOf(n);let p=nodeById(n.parent),guard=0;
  while(p&&p.id!==main?.id&&guard++<64){names.unshift(p.n);p=nodeById(p.parent);}
  return names.join(' › ');
}
function chosenMainTask(mainId){
  const view=poolView(mainId),items=taskPoolItems(mainId),cur=currentOf(mainId);
  const chosen=items.find(n=>n.id===view.selected)||items.find(n=>n.id===cur?.id)||items[0]||cur;
  view.selected=chosen?.kind==='task'?chosen.id:null;return chosen;
}
function chooseMainTask(id){
  const n=nodeById(id),main=n&&ownerMainOf(n);
  if(!main||!taskPoolItems(main.id,'*').some(t=>t.id===id)){toast('任务已变化，请重新挑选。');return;}
  poolView(main.id).selected=id;poolView(main.id).stage=stageOf(n)?.id||'*';closeDlg();renderBoardSurface();
}
function toggleTaskPool(id){
  const main=nodeById(id);if(!main||main.kind!=='main')return;
  const items=taskPoolItems(id),chosen=chosenMainTask(id),stage=nodeById(poolStage(id));
  planningDialog(`<h4>${esc(talentById(main.talent)?.t.n||main.n)} · 挑选任务</h4><div class="toolbar">${[{id:'*',n:'全部境界'},...stagesOf(id)].map(s=>`<button class="btn mini ${poolStage(id)===s.id?'active':''}" data-main="${esc(id)}" data-pool-stage="${esc(s.id)}" onclick="changePoolStage(this.dataset.main,this.dataset.poolStage)">${esc(s.n)}</button>`).join('')}</div><p class="note">可跨境修炼与验收任务，整体境界仍依次达成；右键可标四象限。</p><div class="task-pool">${items.map(n=>`<div class="pick-task ${taskMarkClass(n)}" data-id="${esc(n.id)}" oncontextmenu="currentTaskContext(event,this.dataset.id)"><button type="button" class="task-choice-body" data-choice="${esc(n.id)}" onclick="chooseMainTask(this.dataset.choice)"><b>${n.id===chosen?.id?'✓ ':''}${esc(n.n)}</b>${taskBadge(n)}${practiceBadge(n)}<small>${esc(taskPath(n))}</small></button>${boardAction('详情','mainChoiceDetail',n.id)}</div>`).join('')||'<div class="empty">此境界没有未完成任务，可切换境界或查看主线树。</div>'}</div><div class="dlgfoot"><button class="btn" onclick="closeDlg()">关闭</button>${boardAction('进入主线树','openBoardMain',id)}</div>`);
}
function mainChoiceDetail(id){
  showTaskDetail(id);$('dlg').querySelector?.('.dlgfoot')?.insertAdjacentHTML('afterbegin',`<button class="btn" data-id="${esc(ownerMainOf(nodeById(id))?.id||'')}" onclick="toggleTaskPool(this.dataset.id)">← 返回挑选</button>`);
}
function openBoardMain(id){const cur=chosenMainTask(id);closeDlg();gotoMain(id,cur?.id);}
// 兼容旧调用，但不再提供跨境界筛选。
function changePoolStage(id,stage){poolView(id).stage=stage;toggleTaskPool(id);}
function changePoolCompleted(id){toggleTaskPool(id);}
function mainBoardAxis(main){return talentById(main.talent)?.axis.id||null;}
function taskBoardPage(){
  const all=mainBoardList(),axis=S.mainTaskAxis||'';
  const filtered=all.filter(m=>!axis||(axis==='none'?!mainBoardAxis(m):mainBoardAxis(m)===axis));
  const pages=Math.max(1,Math.ceil(filtered.length/6));
  S.mainTaskPage=Math.min(Math.max(0,Number(S.mainTaskPage)||0),pages-1);
  return {all,filtered,pages,page:S.mainTaskPage,items:filtered.slice(S.mainTaskPage*6,S.mainTaskPage*6+6)};
}
function setMainTaskAxis(axis){S.mainTaskAxis=axis;S.mainTaskPage=0;renderBoardSurface();}
function turnMainTaskPage(delta){S.mainTaskPage=(S.mainTaskPage||0)+delta;renderBoardSurface();}
function mainTaskShelf(){
  if(S.mainTaskAxis==='quadrant')return mainQuadrantShelf();
  const {all,filtered,pages,page,items}=taskBoardPage(),axis=S.mainTaskAxis||'';
  const groups=[{id:'quadrant',name:'四象限',count:all.reduce((sum,m)=>sum+taskPoolItems(m.id,'*').filter(n=>n.quadrant).length,0)},{id:'',name:'全部',count:all.length},...D.axes.map(a=>({id:a.id,name:a.name,count:all.filter(m=>mainBoardAxis(m)===a.id).length})),{id:'none',name:'未归属',count:all.filter(m=>!mainBoardAxis(m)).length}];
  return `<div class="main-task-shelf card ornate" style="margin-bottom:14px"><h3>当前任务 <small>本境自选 · 每页六个神通</small></h3><div class="main-task-categories" role="group" aria-label="按道查看神通">${groups.map(g=>`<button type="button" class="btn mini ${axis===g.id?'active':''}" aria-pressed="${axis===g.id}" data-axis="${esc(g.id)}" onclick="setMainTaskAxis(this.dataset.axis)">${esc(g.name)} <small>${g.count}</small></button>`).join('')}</div><p class="note main-task-hint">左键挑选各境任务，按住拖入排期；推进记录投入，完成表示达标。</p><div class="main-task-list">${items.map(mainTaskGroup).join('')||'<div class="empty">这个分类下还没有神通主线。</div>'}</div><div class="main-task-pagination"><span class="note">共 ${filtered.length} 个神通 · 第 ${page+1} / ${pages} 页</span><button type="button" class="btn mini" aria-label="神通上一页" onclick="turnMainTaskPage(-1)"${page===0?' disabled':''}>← 上一页</button><button type="button" class="btn mini" aria-label="神通下一页" onclick="turnMainTaskPage(1)"${page===pages-1?' disabled':''}>下一页 →</button></div></div>`;
}
function mainTaskGroup(main){
  const cur=chosenMainTask(main.id),stage=cur&&stageOf(cur)||nodeById(poolStage(main.id)),hit=talentById(main.talent),draggable=cur?.kind==='task'&&!isDone(cur)&&taskRealmUnlocked(cur);
  return `<div class="main-task-row current-task ${taskMarkClass(cur)}" data-main-task-choice="${esc(main.id)}" data-current-node="${esc(cur?.id||'')}"${draggable?` draggable="true" data-task-drag="${esc(cur.id)}"`:''}><div class="main-task-body" role="button" tabindex="0" aria-label="挑选任务：${esc(hit?.t.n||main.n)}" onkeydown="if(event.target===this&&(event.key==='Enter'||event.key===' ')){event.preventDefault();toggleTaskPool(this.parentElement.dataset.mainTaskChoice)}"><div class="main-task-title"><b title="${esc(hit?.t.n||main.n)}">${esc(hit?.t.n||main.n)}</b><small>${esc(stage?.n||'当前阶段')} · 可选 ${taskPoolItems(main.id).length} 项</small></div><div class="main-task-selected"><span title="${esc(cur?.n||'全部完成')}">${esc(cur?.n||'全部完成')}</span><small>${taskPlanBadge(cur)}${practiceBadge(cur)}${cur?.quadrant?' · '+QUADRANTS.find(q=>q[0]===cur.quadrant)?.[1]:''}</small></div></div><div class="iact">${practiceAction(cur)}${cur&&['task','rec'].includes(cur.kind)?boardAction('完成','toggleDoneNode',cur.id):'<button class="btn mini" disabled>完成</button>'}${draggable?boardAction('排期','planTask',cur.id):'<button class="btn mini" disabled>排期</button>'}${boardAction('进入主线树','openBoardMain',main.id)}</div></div>`;
}
function independentTaskSection(){
  const all=nodes().filter(isIndependentTask),mode=S.independentMode||'pending',axis=S.independentAxis||'';
  const list=all.filter(n=>(mode==='all'||(mode==='done'?isDone(n):!isDone(n)))&&(!axis||(axis==='none'?!n.axisId:n.axisId===axis)));
  const pageSize=20,pages=Math.max(1,Math.ceil(list.length/pageSize));S.independentPage=Math.max(0,Math.min(S.independentPage||0,pages-1));
  const visible=list.slice(S.independentPage*pageSize,(S.independentPage+1)*pageSize);
  return `<div class="card ornate" data-slip="事务"><h3>独立任务 <small>临时事项，不必挂主线</small><button class="btn mini" style="margin-left:auto" onclick="newIndependentTask()">＋ 新建任务</button></h3><div class="toolbar"><select aria-label="独立任务状态" onchange="S.independentMode=this.value;S.independentPage=0;renderBoardSurface()"><option value="pending"${mode==='pending'?' selected':''}>未完成</option><option value="done"${mode==='done'?' selected':''}>已完成</option><option value="all"${mode==='all'?' selected':''}>全部</option></select><select aria-label="独立任务归属道" onchange="S.independentAxis=this.value;S.independentPage=0;renderBoardSurface()"><option value="">全部归属</option><option value="none"${axis==='none'?' selected':''}>不关联道</option>${D.axes.map(a=>`<option value="${esc(a.id)}"${axis===a.id?' selected':''}>${esc(a.name)}</option>`).join('')}</select></div><p class="note">只填名称也能保存；可选归属道、排期和结果备注。新建事项不计经验，完成记录会保留。</p>${list.length?visible.map(n=>`<div class="pick-task current-task ${taskMarkClass(n)}" data-current-node="${esc(n.id)}"${!isDone(n)?` draggable="true" data-task-drag="${esc(n.id)}"`:''}><div class="pick-task-name">${esc(n.n)}${taskBadge(n)}${practiceBadge(n)}<small>${esc(independentAxisName(n))}${n.plan?' · '+esc(planLabel(n)):''}${n.completedAt?' · 标记完成 '+esc(n.completedAt.replace('T',' ')):n.doneAt?' · 原完成 '+esc(n.doneAt):''}</small></div><div class="iact">${n.done?'':boardAction('待排','queueAffairTask',n.id)}${boardAction('详情','showTaskDetail',n.id)}${boardAction('编辑','editIndependentTask',n.id)}${boardAction('排期','planTask',n.id)}${practiceAction(n)}${boardAction(n.done?'撤销':'完成','toggleIndependentTask',n.id)}</div></div>`).join(''):'<div class="empty">这里还没有符合条件的任务。</div>'}${pages>1?`<div class="main-task-pagination"><span class="note">${list.length} 项 · 第 ${S.independentPage+1}/${pages} 页</span><button type="button" class="btn mini" onclick="S.independentPage--;renderBoardSurface()"${S.independentPage===0?' disabled':''}>← 上一页</button><button type="button" class="btn mini" onclick="S.independentPage++;renderBoardSurface()"${S.independentPage===pages-1?' disabled':''}>下一页 →</button></div>`:''}</div>`;
}
function boardScheduleRuns(list){
  const runs=[];
  for(const n of list){
    const main=ownerMainOf(n),key=main?.talent?'talent:'+main.talent:main?'main:'+main.id:null,last=runs[runs.length-1];
    // Only join adjacent tasks: a visual grouping must never change the user's order.
    if(key&&last?.key===key)last.items.push(n);
    else runs.push({key,main,items:[n]});
  }
  return runs;
}
function boardScheduledItems(list,date){
  return boardScheduleRuns(list).map(({key,main,items})=>{
    if(items.length<2)return boardScheduledCard(items[0],date);
    const name=talentById(main.talent)?.t.n||main.n,movable=items.filter(n=>boardCanReschedule(n)).map(n=>n.id);
    return `<div class="wskill-group task-planned" data-schedule-skill="${esc(key)}" role="group" aria-label="${esc(name)} · ${items.length}项"><div class="wskill-heading"><b title="${esc(name)}">${esc(name)}</b><small>${items.length}项</small>${movable.length>=2?`<button type="button" class="btn mini wskill-reschedule" data-run-ids="${esc(movable.join(','))}" onclick="event.stopPropagation();rescheduleScheduleGroup(this.dataset.runIds)" aria-label="为本组 ${movable.length} 项改期">本组改期…</button>`:''}</div>${items.map(n=>boardScheduledCard(n,date,true)).join('')}</div>`;
  }).join('');
}
function boardScheduledCard(n,date,grouped=false){
  const unlocked=taskRealmUnlocked(n),done=isDone(n),t=practiceTarget(n),practiced=practiceCountForPlan(n),checked=done||practiced>0;
  return `<div class="witem ${!checked&&date<today()?'overdue':''} ${practiced?'scheduled-practiced':''} ${checked?'scheduled-done':''} ${done?'scheduled-achieved':''} ${unlocked?'':'realm-locked'} ${taskMarkClass(n)} ${isProjectTask(n)&&!projectTaskActive(n)?'project-archived':''}" data-node="${esc(n.id)}" data-execution-complete="${practiced>0}" data-goal-achieved="${done}"${unlocked?` data-task-sort="${esc(n.id)}"`:''}${!checked&&unlocked?` draggable="true" data-task-drag="${esc(n.id)}"`:''}><span class="scheduled-name"><span class="scheduled-title" title="${esc(t.n)}">${checked?'✓ ':''}${esc(t.n)}</span>${practiced?`<small class="practice-count">本次已执行 · ${practiced}次${done?' · 目标已达标':' · 目标未达标'}</small>`:''}${taskBadge(n,false)}${isIndependentTask(n)||isProjectTask(n)?`<small class="schedule-origin">${esc(taskOrigin(n))}</small>`:''}</span><div class="schedule-actions">${practiceActive(n)&&!practiced?`<button class="btn mini" data-id="${esc(n.id)}" onclick="event.stopPropagation();quickPractice(this.dataset.id)" aria-label="推进中：${esc(t.n)}">+1</button>`:''}${isDailyOccurrence(n)&&!done&&dailyWritable(n)?`<button type="button" class="btn mini" data-id="${esc(n.id)}" aria-label="完成本次：${esc(n.n)}" onclick="event.stopPropagation();completeDailyTask(this.dataset.id)">✓</button>`:''}<button class="btn mini unplan-btn" data-id="${esc(n.id)}" onclick="event.stopPropagation();cancelTaskPlan(this.dataset.id)" title="取消排期，保留任务" aria-label="取消排期：${esc(n.n)}">${grouped?'×':'移出'}</button></div></div>`;
}
function viewTaskBoard(){
  const mains=mainBoardList(),dates=weekDates(),wd=['一','二','三','四','五','六','日'];
  return `<div class="card ornate" data-slip="主线" style="margin-bottom:18px"><h3>主线树 <small>${mains.length} 条主线</small><span class="btn mini" style="margin-left:auto" onclick="toggleMainOverview()">${S.mainListOpen?'收起主线概览':'展开主线概览'}</span></h3>${S.mainListOpen?`<div class="grid-auto">${mains.map(m=>{const cur=currentOf(m.id);return `<div class="main-summary"><h4>${esc(m.n)}</h4><div class="note">进度 ${progressOf(m)}%</div><p class="note summary-current">${cur?'当前：'+esc(cur.n):'已全部完成'}</p>${boardAction('进入主线树','gotoMain',m.id)}</div>`;}).join('')}</div>`:'<div class="note">主线概览已收起，可用当前任务右侧的「进入主线树」。</div>'}${!mains.length?'<div class="empty">还没有主线，可从万道图建立或导入。</div>':''}</div>
  ${mainTaskShelf()}
  <div class="card ornate" data-slip="排期" style="margin-bottom:18px"><h3>排期 <small>${dates[0]} ～ ${dates[6]}</small><span class="btn mini" style="margin-left:auto" onclick="S.weekMon=addDays(weekMonOf(),-7);renderBoardSurface()">← 上周</span><span class="btn mini" onclick="S.weekMon=mondayOf(today());renderBoardSurface()">本周</span><span class="btn mini" onclick="S.weekMon=addDays(weekMonOf(),7);renderBoardSurface()">下周 →</span></h3><div class="week">${dates.map((date,i)=>{
    const scheduled=plannedOn(date),periods=DAY_PERIODS.concat(scheduled.some(n=>periodOf(n)==='unspecified')?[['unspecified','待分时']]:[]);
    return `<div class="wday ${date===today()?'today':''}"><h5>周${wd[i]}<em>${date.slice(5)}</em></h5>${periods.map(([key,name])=>{
      const list=scheduled.filter(n=>periodOf(n)===key);
      return `<section class="wslot" data-drop-day="${date}" data-drop-period="${key}"><h6>${name}</h6>${boardScheduledItems(list,date)}${!list.length?'<div class="slot-empty">拖入安排</div>':''}<button class="btn mini slot-add" data-day="${date}" data-period="${key}" onclick="showSchedulePicker(this.dataset.day,this.dataset.period)">＋选任务</button></section>`;
    }).join('')}</div>`;
  }).join('')}</div><p class="note">按住任务上下拖动，其他任务会让位；也可跨日期／时段插入。松手保存顺序，Esc或拖到日历外取消。右键可上移／下移或改远期日期；点「移出」只取消排期。顺序不是具体开始时间。跨日期／时段拖动同神通合框里的任务时，本组还能改期的任务会一起移动；同一时段内仍只调这一项。</p></div>
  ${viewAffairShelf()}${legacyRecSection()}`;
}
function legacyRecSection(){
  const list=nodes().filter(n=>n.kind==='rec'&&!n.parent);
  if(!list.length)return '';
  return `<details class="route-help"><summary>旧功课记录留存 · ${list.length} 项（不再自动排期）</summary><p class="note">原定义、打卡和经验未删除；主线内部原有定期节点仍沿用原验收，不在这里改写。</p>${list.map(n=>`<div class="task-detail"><b>${esc(n.n)}</b><p class="note">${esc(recProgressText(n))}</p><p class="plan-text">${esc(n.note||'')}</p></div>`).join('')}</details>`;
}

/* 先选时间，再选任务；勾选与切换筛选不写存档。 */
function showSchedulePicker(date,period){
  if(!validPlanDate(date))return;
  S.schedulePicker={date,period,source:D.attention?'independent':'main',mainId:mainBoardList()[0]?.id||'',stage:null,ids:[]};renderSchedulePicker();
}
function closeSchedulePicker(){S.schedulePicker=null;closeDlg();}
function pickerSource(value){S.schedulePicker.source=value;renderSchedulePicker();}
function pickerMain(value){S.schedulePicker.mainId=value;S.schedulePicker.stage=null;renderSchedulePicker();}
function pickerStage(value){S.schedulePicker.stage=value;renderSchedulePicker();}
function pickerCheck(id,checked){const p=S.schedulePicker;if(!p)return;p.ids=p.ids.filter(x=>x!==id);if(checked)p.ids.push(id);const count=$('pickerCount');if(count)count.textContent='已选 '+p.ids.length+' 项';}
function renderSchedulePicker(){
  const p=S.schedulePicker;if(!p)return;
  const mains=mainBoardList(),stage=p.stage||poolStage(p.mainId),projects=(D.adventures||[]).filter(a=>a.state!=='archived'),items=p.source==='main'?taskPoolItems(p.mainId,stage):nodes().filter(n=>!isDailyOccurrence(n)&&!isPracticeOccurrence(n)&&(p.source==='project'?isProjectTask(n)&&projectTaskActive(n)&&(!p.projectId||n.projectId===p.projectId):isIndependentTask(n))&&!isDone(n));
  planningDialog(`<h4>选择任务 · ${esc(p.date)} ${periodName(p.period)}</h4><div class="toolbar"><select aria-label="任务来源" onchange="pickerSource(this.value)">${D.attention?'':`<option value="main"${p.source==='main'?' selected':''}>主线任务</option>`}<option value="project"${p.source==='project'?' selected':''}>奇遇任务</option><option value="independent"${p.source==='independent'?' selected':''}>独立任务</option></select>${p.source==='main'?`<select aria-label="选择神通" onchange="pickerMain(this.value)">${mains.map(m=>`<option value="${esc(m.id)}"${p.mainId===m.id?' selected':''}>${esc(talentById(m.talent)?.t.n||m.n)}</option>`).join('')}</select><select aria-label="排期境界" onchange="pickerStage(this.value)">${[{id:'*',n:'全部境界'},...stagesOf(p.mainId)].map(s=>`<option value="${esc(s.id)}"${stage===s.id?' selected':''}>${esc(s.n)}</option>`).join('')}</select>`:p.source==='project'?`<select aria-label="排期所属奇遇" onchange="S.schedulePicker.projectId=this.value;renderSchedulePicker()"><option value="">全部奇遇</option>${projects.map(a=>`<option value="${esc(a.id)}"${p.projectId===a.id?' selected':''}>${esc(a.title)}</option>`).join('')}</select>`:''}</div><p class="note">${D.attention?'为普通、日常或奇遇任务新增一次安排；神通任务从手动待排区安排。':'每次安排单独保留；神通可跨境修炼，整体境界仍依次达标。'}</p><div class="schedule-picker-list">${items.map(n=>{
    const here=isDailyTask(n)?dailyOccurrences(n.id).some(o=>!o.done&&o.plan===p.date&&periodOf(o)===p.period):practiceOccurrences(n.id).some(o=>o.plan===p.date&&periodOf(o)===p.period&&!practiceCountForPlan(o));
    return `<div class="picker-choice ${taskMarkClass(n)}"><label><input type="checkbox" data-id="${esc(n.id)}"${p.ids.includes(n.id)?' checked':''}${here?' disabled':''} onchange="pickerCheck(this.dataset.id,this.checked)"><span>${esc(n.n)}${taskBadge(n)}<small>${esc(taskPath(n)||independentAxisName(n))}${n.plan?' · '+esc(planLabel(n)):''}${here?' · 已在此时段':''}</small></span></label>${boardAction('详情','pickerTaskDetail',n.id)}</div>`;
  }).join('')||'<div class="empty">本境没有可选任务，可切换神通或来源。</div>'}</div><div class="dlgfoot"><span id="pickerCount" class="note">已选 ${p.ids.length} 项</span><button class="btn" onclick="closeSchedulePicker()">取消</button><button class="btn" onclick="newTaskFromPicker()">新建并排入此时段</button><button class="btn" onclick="confirmSchedulePicker()">确认排入</button></div>`);
}
function pickerTaskDetail(id){showTaskDetail(id);$('dlg').querySelector?.('.dlgfoot')?.insertAdjacentHTML('afterbegin','<button class="btn" onclick="renderSchedulePicker()">← 返回选任务</button>');}
function newTaskFromPicker(){const p=S.schedulePicker;if(p)editIndependentTask(null,p.date,p.period);}
function confirmSchedulePicker(){
  const p=S.schedulePicker;if(!p)return;
  const selected=[...new Set(p.ids)].map(nodeById);
  if(!selected.length){toast('请先勾选任务。');return;}
  if(selected.some(n=>!n||n.kind!=='task'||isDone(n)||isAdventureNode(n)||!taskRealmUnlocked(n))){toast('部分任务已达标或发生变化，请重新选择。');renderSchedulePicker();return;}
  const moved=selected.filter(n=>n.plan&&(n.plan!==p.date||periodOf(n)!==p.period));
  function apply(){if(placeBoardTasks(selected.map(n=>n.id),p.date,p.period)){S.schedulePicker=null;toast('已排入所选任务');}else{renderSchedulePicker();toast('未能保存，原排期保留，可重试。');}}
  if(moved.length)confirmBox('以下任务已有排期，将改到 '+p.date+' '+periodName(p.period)+'：\n'+moved.map(n=>n.n+'（'+planLabel(n)+'）').join('\n'),apply);
  else apply();
}

/* 0.9.1：同神通连续合框的整组改期。只有跨日期／时段才移动本组可改期任务；
   同一时段内仍按单项排序，保留 0.4.2 的拆分／合并能力。 */
const boardSlotEl = el => el?.closest?.('[data-drop-day]') || null;
function boardCanReschedule(n){
  return !!n && n.kind==='task' && !isAdventureNode(n) && !isDone(n) && taskRealmUnlocked(n)
    && !(isPracticeOccurrence(n) && practiceCountForPlan(n)>0);
}
function boardGroupMovableIds(ids){
  return [...new Set(ids)].filter(id=>boardCanReschedule(nodeById(id)));
}
function boardDragContext(el,id){
  const n=nodeById(id), slot=boardSlotEl(el), origin=slot?{date:slot.dataset.dropDay,period:slot.dataset.dropPeriod}:null;
  const groupEl=el.closest?.('.wskill-group')||null, members=groupEl?Array.from(groupEl.querySelectorAll('.witem[data-node]')):[el];
  const memberIds=members.map(x=>x.dataset.node).filter(Boolean);
  const movableIds=groupEl?boardGroupMovableIds(memberIds):(boardCanReschedule(n)?[id]:[]);
  const retainedIds=groupEl?memberIds.filter(mid=>!movableIds.includes(mid)):[];
  const grabbedMovable=movableIds.includes(id);
  return {id,grabbedMovable,origin,groupEl,members,memberIds,movableIds,retainedIds,
    block:!!groupEl&&grabbedMovable&&movableIds.length>=2,
    memberHeights:members.map(x=>{const r=x.getBoundingClientRect();return r.height||0;}),
    hiddenRows:new Map(),groupHidden:false,headingText:null};
}
function boardCrossSlot(origin,date,period){
  return !!origin&&(origin.date!==date||origin.period!==period);
}
function boardSetBlockPreview(p,on){
  const c=p.context;if(!c?.block||p.blockActive===on)return;
  p.blockActive=on;
  const badge=p.ghost?.querySelector('.task-drag-count');if(badge)badge.style.display=on?'inline-block':'none';
  if(on){
    c.members.forEach(row=>{
      if(row===p.el||!c.movableIds.includes(row.dataset.node))return;
      if(!c.hiddenRows.has(row))c.hiddenRows.set(row,{display:row.style.display,visibility:row.style.visibility});
      row.style.display='none';
    });
    if(c.groupEl&&!c.retainedIds.length){c.groupHidden=true;c.groupEl.style.display='none';}
    if(c.groupEl){const small=c.groupEl.querySelector('.wskill-heading small');if(small){c.headingText=small.textContent;small.textContent=c.retainedIds.length+'项留下';}}
  }else{
    c.hiddenRows.forEach((v,row)=>{row.style.display=v.display;row.style.visibility=v.visibility;});c.hiddenRows.clear();
    if(c.groupHidden&&c.groupEl){c.groupEl.style.display='';c.groupHidden=false;}
    if(c.groupEl&&c.headingText!=null){const small=c.groupEl.querySelector('.wskill-heading small');if(small)small.textContent=c.headingText;}
  }
  const h=on?c.memberHeights.reduce((s,x)=>s+x,0)+Math.max(0,c.movableIds.length-1)*5:(p.el.getBoundingClientRect().height||32);
  if(p.placeholder)p.placeholder.style.height=Math.max(24,h)+'px';
}
function boardGroupMoveToast(ids,retained){
  return retained
    ? `已调整本组 ${ids.length} 项排期，${retained} 项已达标／已推进／不可排期，留在原位置`
    : `已调整本组 ${ids.length} 项排期`;
}
function rescheduleScheduleGroup(csv){
  const ids=String(csv||'').split(',').filter(Boolean),movable=boardGroupMovableIds(ids);
  if(movable.length<2){toast('本组当前没有可一起改期的任务。');return;}
  const first=nodeById(movable[0]);
  form('本组改期 · '+movable.length+' 项',[
    {k:'plan',label:'排到哪天',type:'date',value:first.plan||today()},
    {k:'period',label:'时段',type:'select',options:['待分时','上午','下午','晚上'],value:periodName(periodOf(first))}
  ],v=>{
    const period=DAY_PERIODS.find(p=>p[1]===v.period)?.[0]||'unspecified';
    if(!validPlanDate(v.plan)){toast('日期无效。');return;}
    if(placeBoardTasks(movable,v.plan,period)){closeDlg();toast(boardGroupMoveToast(movable,0));}
    else toast('未能保存，原排期保留，可重试。');
  });
}

/* 指针拖动：DOM仅预览占位；松手才提交一次。HTML原生拖放仍保留作兼容入口。 */
let boardPointer=null,boardHtmlDragContext=null;
function boardRects(){return new Map(Array.from(document.querySelectorAll('.week .witem:not(.dragging)')).map(el=>[el,el.getBoundingClientRect()]));}
function animateBoardShift(before){
  if(document.documentElement.classList.contains('lite'))return;
  if(typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  before.forEach((rect,el)=>{if(!el.isConnected||!el.animate)return;const now=el.getBoundingClientRect(),dx=rect.left-now.left,dy=rect.top-now.top;if(Math.abs(dx)+Math.abs(dy)>1){el.getAnimations().forEach(a=>a.cancel());el.animate([{transform:`translate(${dx}px,${dy}px)`},{transform:'translate(0,0)'}],{duration:160,easing:'ease-out'});}});
}
function boardDropBefore(slot,y,id,exclude=[]){
  const skip=new Set(exclude);skip.add(id);
  return Array.from(slot.querySelectorAll('.witem[data-node]')).find(el=>!skip.has(el.dataset.node)&&!el.classList.contains('dragging')&&y<el.getBoundingClientRect().top+el.getBoundingClientRect().height/2)||null;
}
function boardPreviewAt(x,y){
  const p=boardPointer;if(!p?.started)return;
  const hit=document.elementFromPoint(x,y),slot=hit?.closest('[data-drop-day]'),n=nodeById(p.id),ctx=p.context;
  const quadrant=hit?.closest('[data-drop-quadrant]');
  document.querySelectorAll('.quadrant-drop-ready').forEach(el=>el.classList.remove('quadrant-drop-ready'));
  p.quadrant=null;
  document.querySelectorAll('.wslot.drop-ready').forEach(el=>{if(el!==slot)el.classList.remove('drop-ready');});
  if(quadrant&&p.quadScope===quadrant.dataset.dropScope&&quadrantDropAllowed(n,p.quadScope)){
    boardSetBlockPreview(p,false);p.placeholder.remove();p.slot=null;p.quadrant={q:quadrant.dataset.dropQuadrant,scope:p.quadScope};quadrant.classList.add('quadrant-drop-ready');return;
  }
  const date=slot?.dataset.dropDay,period=slot?.dataset.dropPeriod;
  const block=!!ctx?.block&&!!slot&&boardCrossSlot(ctx.origin,date,period);
  boardSetBlockPreview(p,block);
  if(!slot||(block&&!ctx.movableIds.every(id=>boardCanReschedule(nodeById(id))))||!taskRealmUnlocked(n)||(isDone(n)&&(n.plan!==date||periodOf(n)!==period))){
    boardSetBlockPreview(p,false);p.placeholder.remove();p.slot=null;return;
  }
  p.slot=slot;slot.classList.add('drop-ready');
  if(hit?.closest('.task-drop-placeholder'))return;
  const ids=block?ctx.movableIds:[p.id];
  const next=boardDropBefore(slot,y,p.id,ids),anchor=next||slot.querySelector('.slot-add'),parent=anchor?.parentElement||slot.querySelector('.journey-slot-tasks')||slot;
  if(p.placeholder.parentElement===parent&&p.placeholder.nextElementSibling===anchor)return;
  const before=boardRects();parent.insertBefore(p.placeholder,anchor||null);animateBoardShift(before);
}
function boardAutoScroll(){
  const p=boardPointer;if(!p?.started)return;
  const delta=p.y<55?-18:p.y>innerHeight-55?18:0;
  if(typeof ZhiwoJourneyUI!=='undefined'&&ZhiwoJourneyUI.scrollAt(p.x,p.y)){boardPreviewAt(p.x,p.y);requestAnimationFrame(boardAutoScroll);return;}
  if(delta){const top=window.scrollY;window.scrollBy(0,delta);if(window.scrollY!==top)boardPreviewAt(p.x,p.y);}
  requestAnimationFrame(boardAutoScroll);
}
function startBoardPointer(e,el,id){
  if(e.button!==0||e.isPrimary===false||e.target.closest('button,.btn,input,select,textarea,a'))return;
  const n=nodeById(id);if(!n||n.kind!=='task'||isAdventureNode(n)||!taskRealmUnlocked(n)||(isDone(n)&&!el.closest('[data-drop-day]')))return;
  // preventDefault avoids browser text/native-drag selection, but also prevents
  // an embedded desktop document from gaining focus. Keep Escape in this frame.
  window.focus();e.preventDefault();
  boardPointer={id,el,x0:e.clientX,y0:e.clientY,x:e.clientX,y:e.clientY,pointerId:e.pointerId,started:false,slot:null,blockActive:false,context:boardDragContext(el,id),quadScope:el.closest('[data-quadrant-scope]')?.dataset.quadrantScope};
}
function moveBoardPointer(e){
  const p=boardPointer;if(!p||e.pointerId!==p.pointerId)return;
  p.x=e.clientX;p.y=e.clientY;
  if(!p.started){
    if(Math.hypot(p.x-p.x0,p.y-p.y0)<6)return;
    p.started=true;draggingTaskId=p.id;
    const r=p.el.getBoundingClientRect();p.offsetX=p.x0-r.left;p.offsetY=p.y0-r.top;p.oldDisplay=p.el.style.display;
    p.ghost=p.el.cloneNode(true);p.ghost.classList.add('task-drag-ghost');p.ghost.setAttribute('aria-hidden','true');
    [p.ghost,...p.ghost.querySelectorAll('*')].forEach(el=>{Array.from(el.attributes).forEach(a=>{if(a.name==='id'||a.name.startsWith('data-')||a.name.startsWith('on'))el.removeAttribute(a.name);});});
    Object.assign(p.ghost.style,{width:r.width+'px',height:r.height+'px'});
    if(p.context?.block){const badge=document.createElement('span');badge.className='task-drag-count';badge.textContent='本组 '+p.context.movableIds.length+' 项';badge.style.display='none';p.ghost.appendChild(badge);}
    document.body.appendChild(p.ghost);
    p.placeholder=document.createElement('div');p.placeholder.className='task-drop-placeholder';p.placeholder.style.height=r.height+'px';
    const origin=p.el.closest('[data-drop-day]');if(origin){p.el.parentElement.insertBefore(p.placeholder,p.el);p.el.style.display='none';}
    p.el.classList.add('dragging');document.documentElement.classList.add('sorting-tasks');boardAutoScroll();
  }
  e.preventDefault();p.ghost.style.left=(p.x-p.offsetX)+'px';p.ghost.style.top=(p.y-p.offsetY)+'px';boardPreviewAt(p.x,p.y);
}
function finishBoardPointer(commit){
  const p=boardPointer;if(!p)return;boardPointer=null;
  if(!p.started)return;
  const ctx=p.context,block=!!p.blockActive&&!!ctx?.block;
  const ids=block?ctx.movableIds.slice():[p.id],exclude=new Set(ids);
  const slot=p.placeholder.parentElement?.closest('[data-drop-day]');
  // Rows can now be inside skill wrappers. Find the next leaf in document order,
  // including across wrapper boundaries (not only the next sibling).
  const next=slot?Array.from(slot.querySelectorAll('.witem[data-node]')).find(el=>!exclude.has(el.dataset.node)&&!!(p.placeholder.compareDocumentPosition(el)&Node.DOCUMENT_POSITION_FOLLOWING)):null;
  const destination=slot?[slot.dataset.dropDay,slot.dataset.dropPeriod,next?.dataset.node||null]:null;
  boardSetBlockPreview(p,false);
  document.querySelectorAll('.quadrant-drop-ready').forEach(el=>el.classList.remove('quadrant-drop-ready'));
  p.ghost.remove();p.placeholder.remove();p.el.style.display=p.oldDisplay;p.el.classList.remove('dragging');document.documentElement.classList.remove('sorting-tasks');finishTaskDrag();
  if(commit&&p.quadrant){if(moveTaskQuadrant(p.id,p.quadrant.q,p.quadrant.scope)){S['quadPage_'+p.quadrant.scope+'_'+p.quadrant.q]=Math.floor(Math.max(0,quadrantVisibleItems(p.quadrant.scope,p.quadrant.q).findIndex(n=>n.id===p.id))/3);renderBoardSurface();}}
  else if(commit&&destination){
    const moved=placeBoardTasks(ids,...destination);
    if(block)toast(moved?boardGroupMoveToast(ids,ctx.retainedIds.length):'整组排期未保存，原排期保留，可重试。');
  }
}
function bindTaskBoardDrags(){
  document.querySelectorAll('[data-task-drag],[data-task-sort]').forEach(el=>{
    const id=el.dataset.taskDrag||el.dataset.taskSort;
    el.addEventListener('pointerdown',e=>startBoardPointer(e,el,id));
    if(!el.dataset.taskDrag)return;
    el.addEventListener('dragstart',e=>{
      if(boardPointer){e.preventDefault();return;}
      const n=nodeById(id);if(!n||isDone(n)||!taskRealmUnlocked(n)||e.target.closest('.btn')){e.preventDefault();return;}
      boardHtmlDragContext=boardDragContext(el,id);draggingTaskId=id;el.classList.add('dragging');e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('application/x-zhiwo-task',id);e.dataTransfer.setData('text/plain',n.n);
    });el.addEventListener('dragend',finishTaskDrag);
  });
  document.querySelectorAll('[data-drop-quadrant]').forEach(el=>{
    el.addEventListener('dragover',e=>{const source=document.querySelector('.dragging[data-current-node]');if(!draggingTaskId||source?.closest('[data-quadrant-scope]')?.dataset.quadrantScope!==el.dataset.dropScope||!quadrantDropAllowed(nodeById(draggingTaskId),el.dataset.dropScope))return;e.preventDefault();e.dataTransfer.dropEffect='move';el.classList.add('quadrant-drop-ready');});
    el.addEventListener('dragleave',e=>{if(!e.relatedTarget||!el.contains(e.relatedTarget))el.classList.remove('quadrant-drop-ready');});
    el.addEventListener('drop',e=>{const source=document.querySelector('.dragging[data-current-node]'),scope=source?.closest('[data-quadrant-scope]')?.dataset.quadrantScope,id=draggingTaskId;el.classList.remove('quadrant-drop-ready');if(!id||scope!==el.dataset.dropScope||e.dataTransfer.getData('application/x-zhiwo-task')!==id)return;e.preventDefault();e.stopPropagation();finishTaskDrag();if(moveTaskQuadrant(id,el.dataset.dropQuadrant,scope)){S['quadPage_'+scope+'_'+el.dataset.dropQuadrant]=Math.floor(Math.max(0,quadrantVisibleItems(scope,el.dataset.dropQuadrant).findIndex(n=>n.id===id))/3);renderBoardSurface();}});
  });
}
addEventListener('pointermove',moveBoardPointer,{passive:false});
addEventListener('pointerup',e=>{if(boardPointer?.pointerId===e.pointerId)finishBoardPointer(true);});
addEventListener('pointercancel',e=>{if(boardPointer?.pointerId===e.pointerId)finishBoardPointer(false);});
addEventListener('blur',()=>finishBoardPointer(false));
addEventListener('keydown',e=>{if(e.key==='Escape'&&boardPointer){e.preventDefault();finishBoardPointer(false);}});
