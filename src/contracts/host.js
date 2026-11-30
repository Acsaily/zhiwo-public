/* Existing desktop save pipeline remains the only persistence authority. */
function viewAttention(tab){
 if(!D.attention)return '<div class="card">注意力数据尚未准备完成，请保留原存档并查看顶部提示。</div>';
 if(!window.ZhiwoAttentionAPI){
  window.ZhiwoAttentionAPI=ZhiwoAttentionContract.create({
   read:()=>D.attention,projects:()=>D.attention.projects||[],theme:()=>currentTheme,
   commit(next,command,args,value){const before=Object.fromEntries(['resourceHub','attention','adventures','axes','talents','quests','links'].map(k=>[k,D[k]]));Object.assign(D,ZhiwoBusinessDomain.projectAttention(D,next));
    try{if(args?.resourceRows){const kind=({createSkill:"skill",editSkill:"skill",createTask:"node",editNode:"node",createProject:"project",editProject:"project"})[command];if(!kind)throw Error("此操作不支持编辑资料");D.resourceHub=ZhiwoResources.replace(D.resourceHub,ZhiwoResources.ref(kind,args.id||value),args.resourceRows);}ZhiwoAttentionDomain.validate(next);if(!saveLocal())throw Error(lastStoreError||'改动未保存');renderTop();}catch(e){Object.assign(D,before);throw e;}},
   openResource:request=>{if(typeof parent.labOpenTaskResource!=='function')throw Error('资料打开请使用桌面版本');return parent.labOpenTaskResource(request);},notify:message=>toast(message),
   afterCommit:(previous,next,command,args)=>{if(typeof attentionCommitFeedback==='function')attentionCommitFeedback(previous,next,command,args);}
  },ZhiwoAttentionDomain);
 }
 const focus=D.attention.nodes.find(n=>n.id===S.attentionFocus&&!n.deletedAt);S.attentionFocus=null;
 return '<iframe id="attentionFrame" title="万道图" src="src/ui/attention.html?tab=pack'+(focus?'&skill='+encodeURIComponent(focus.skillId)+'&node='+encodeURIComponent(focus.id):'')+'" style="width:100%;height:1100px;min-height:750px;border:0;background:transparent"></iframe>';
}
function viewAttentionJourney(){
 viewAttention('pack');
 return ZhiwoJourneyUI.render(ZhiwoAttentionAPI,{date:S.attentionDate||today(),week:!!S.attentionWeek,filter:S.attentionPendingFilter||'all',page:S.attentionPendingPage||0,
  calendar:(date,period)=>plannedOn(date).filter(n=>periodOf(n)===period).map(n=>attentionJourneyAffairCard(n,true,date)).join(''),hasUnspecified:date=>plannedOn(date).some(n=>periodOf(n)==='unspecified'),
  pendingAffairs:()=>((D.attention&&D.attention.queuedAffairIds)||[]).map(nodeById).filter(n=>n&&!isDone(n)),affairType:attentionJourneyAffairType,
  affairCard:affairPendingCard,shelf:viewAffairShelf()+legacyRecSection()});
}
function attentionJourneyRefresh(){renderBoardSurface();}
/* 事务任务进入同一个待排区：记录保存在 attention.queuedAffairIds，动作仍走原事务函数 */
function queueAffairTask(id){
  const n=nodeById(id);if(!n){toast('任务不存在');return;}
  if(isDone(n)){toast('已完成任务不必加入待排');return;}
  if((D.attention.queuedAffairIds||[]).includes(id)){toast('已经在待排区');return;}
  try{ZhiwoAttentionAPI.dispatch('queueAffair',{id});toast('已加入待排区');renderBoardSurface();}catch(e){toast(e.message);}
}
function dequeueAffairTask(id){
  try{ZhiwoAttentionAPI.dispatch('dequeueAffair',{id});toast('已移出待排');renderBoardSurface();}catch(e){toast(e.message);}
}
function attentionJourneyAffairType(n){return dailyTemplate(n)?'daily':practiceTarget(n)?.projectId?'project':'independent';}
function attentionJourneyDao(n){const t=dailyTemplate(n)||practiceTarget(n);return axisById(taskAxis(t))?.name||'无';}
function affairPendingCard(n){return attentionJourneyAffairCard(n,false);}
function attentionJourneyAffairCard(n,scheduled=false,date=''){
 const unlocked=taskRealmUnlocked(n),done=isDone(n),t=dailyTemplate(n)||practiceTarget(n),practiced=practiceCountForPlan(n),checked=done||practiced>0;
 return `<div class="${scheduled?'witem':'pick-task current-task affair-pending'} journey-task ${taskMarkClass(n)} ${checked?'scheduled-done':''} ${scheduled&&!checked&&date<today()?'overdue':''}" role="button" tabindex="0" aria-label="${esc(t.n||n.n)}" title="${esc(t.n||n.n)} · 左键详情，右键操作" data-journey-kind="affair" data-journey-id="${esc(n.id)}" data-journey-pending="${!scheduled}" ${scheduled?`data-node="${esc(n.id)}" ${unlocked?`data-task-sort="${esc(n.id)}"`:''}`:`data-current-node="${esc(n.id)}"`} ${unlocked&&!checked?'draggable="true" data-task-drag="'+esc(n.id)+'"':''}><div class="${scheduled?'scheduled-name':'pick-task-name'}"><b class="journey-task-title">${checked?'✓ ':''}${esc(t.n||n.n||'任务')}</b><small class="journey-dao">${esc(attentionJourneyDao(n))}</small></div></div>`;
}
function attentionJourneyTaskData(el){return {kind:el.dataset.journeyKind,id:el.dataset.journeyId,plan:el.dataset.journeyPlan||'',pending:el.dataset.journeyPending==='true'};}
function attentionJourneyTaskButton(data,label,action){
 const {kind,id,plan,pending}=data;return `<button type="button" class="btn" data-journey-kind="${kind}" data-journey-id="${esc(id)}" data-journey-plan="${esc(plan)}" data-journey-pending="${pending}" data-operation="${action}" onclick="event.stopPropagation();attentionJourneyTaskCommand(this)">${label}</button>`;
}
/* Right click changes task state. Reading and navigation belong to the left detail. */
function attentionJourneyTaskButtons(data){
 const {kind,id,plan,pending}=data,button=(label,action)=>attentionJourneyTaskButton(data,label,action);let html='';
 if(kind==='skill'){const s=ZhiwoAttentionAPI.getState(),n=s.nodes.find(n=>n.id===id),p=s.plans.find(p=>p.id===plan),d=s.daos.find(d=>d.id===s.skills.find(k=>k.id===n?.skillId)?.daoId),did=p&&(p.completed||s.records.some(r=>r.planId===p.id&&!r.void));if(!n)return '';if(d?.state&&d.state!=='active')return '<p class="note">此道已暂止或回收，任务只读。</p>';
  html+=!n.done&&!did?button('推进 +1','progress'):'';html+=button(n.done?'重新打开':'完成','done')+button(did?'再排一次':'排期','schedule')+(pending?button('移出待排','remove'):!did?button('移除本次安排','remove'):'')+button('编辑任务','edit')+button('删除任务…','delete');
 }else{const n=nodeById(id);if(!n)return '';const t=dailyTemplate(n)||practiceTarget(n),daily=!!dailyTemplate(n),checked=!!(isDailyOccurrence(n)&&n.done||practiceCountForPlan(n)),active=projectTaskActive(t),can=taskRealmUnlocked(n)&&active;
  if(can&&!isDone(t)&&!checked)html+=button('推进 +1','progress');
  if(active)html+=button(daily?(isDailyOccurrence(n)&&n.done?'撤销本次':'完成一次'):isDone(t)?'撤销完成':'完成','done');
  if(can)html+=button(checked?'再排一次':'排期','schedule');
  if(pending)html+=button('移出待排','remove');else if(!checked)html+=button('移除本次安排','remove');
  if(active){html+=button('编辑任务','edit')+button('设置四象限','quadrant');if(daily||isPracticeTask(t))html+=button('管理投入记录','records');if(daily)html+=button(t.done?'重新开启日常':'永远完成日常','finish-daily');html+=button('删除任务…','delete');}
 }
 return html;
}
function attentionJourneyTaskDetail(data){
 const {kind,id}=data,state=ZhiwoAttentionAPI.getState(),n=kind==='skill'?state.nodes.find(n=>n.id===id):nodeById(id),t=kind==='skill'?n:dailyTemplate(n)||practiceTarget(n);if(!t)return '';
 const skill=kind==='skill'?state.skills.find(k=>k.id===n.skillId):null,goal=kind==='skill'?state.nodes.find(m=>m.id===n.milestoneId):null,project=kind==='skill'?state.projects.find(p=>p.id===n.projectId):projectOfTask(t),dao=skill?state.daos.find(d=>d.id===skill.daoId)?.name||'无':attentionJourneyDao(t),button=(label,action)=>attentionJourneyTaskButton(data,label,action);
 let content='',navigation='';
 if(kind==='affair'){
  // Reuse original content, but never expose its mutation footer in a reading surface.
  globalThis.ZhiwoJourneyDetailCapture=html=>{content=html;};
  try{showTaskDetail(t.id);}finally{delete globalThis.ZhiwoJourneyDetailCapture;}
  const fragment=document.createElement('template');fragment.innerHTML=content;fragment.content.querySelectorAll('.dlgfoot').forEach(el=>el.remove());content=fragment.innerHTML;
  if(!fragment.content.querySelector('[data-task-resource]'))content+=mechanicalCourseLinksHTML(t);
  if(project)navigation+=button('进入奇遇','project');else if(ownerMainOf(t))navigation+=button('进入原主线','main');
 }else{
  content=`<p class="note">${esc({survey:'调查',execute:'执行',summary:'总结'}[n.role])}任务 · ${n.done?'已完成':'进行中'}</p><div class="task-detail plan-text"><b>任务内容</b><p>${esc(n.detail||'尚未填写详细内容')}</p></div>${goal?`<div class="task-detail plan-text"><b>目标成果：${esc(goal.title)}</b><p>${esc(goal.requirement||'')}</p></div>`:''}${mechanicalCourseLinksHTML(n)}`;
  navigation+=button('进入神通','skill');if(project)navigation+=button('进入奇遇','project');
 }
 const records=kind==='skill'?state.records.filter(r=>r.taskId===id&&!r.void):dailyTemplate(t)?dailyRecords(t.id):practiceRecords(t.id),total=records.reduce((sum,r)=>sum+(r.count||0),0);
 return content+(kind==="skill"||!content.includes('class="resource-list"')?ZhiwoResourceUI.display(kind==="skill"?"node":"task",t.id):"")+`<section class="task-detail"><b>来源与关联</b><p class="note">关联道：${esc(dao)}${skill?'<br>神通：'+esc(skill.name):''}${project?'<br>奇遇：'+esc(project.title):''}${!skill&&!project?'<br>来源：原事务任务':''}</p><div class="journey-task-menu">${navigation}</div></section><details class="route-help"><summary>投入记录 · ${total} 次</summary>${records.slice().reverse().map(r=>`<p class="note">${esc(r.date||r.at||'')} · ${r.count||0} 次${kind==='skill'?' · '+(r.imported?'历史导入':'+'+r.xp+' XP'):''}<br>${esc(r.note||'未填写备注')}</p>`).join('')||'<p class="note">还没有投入记录。</p>'}</details>`;
}
function attentionJourneyTaskOpen(el,menu=false,origin=null){
 const data=attentionJourneyTaskData(el),{kind,id}=data,anchor=origin||el.closest('.journey-task')||ZhiwoTaskPopup.anchor();if(!anchor)return;
 const n=kind==='skill'?ZhiwoAttentionAPI.getState().nodes.find(n=>n.id===id):nodeById(id);if(!n)return;const t=kind==='skill'?n:dailyTemplate(n)||practiceTarget(n);
 const content=menu?`<div class="journey-task-menu">${attentionJourneyTaskButtons(data)}</div>`:attentionJourneyTaskDetail(data);
 if(!menu&&!data.pending){
  ZhiwoTaskPopup.close();
  const old=document.querySelector('.journey-inline-detail'),alreadyOpen=old&&old.previousElementSibling===anchor;
  if(old){old.previousElementSibling?.setAttribute('aria-expanded','false');old.remove();}
  if(alreadyOpen)return;
  const detail=document.createElement('section');detail.className='journey-inline-detail';detail.setAttribute('aria-label','任务详情');detail.innerHTML=content;
  const resources=detail.querySelector('.resource-list');
  if(resources){
   resources.remove();
   const full=document.createElement('details'),summary=document.createElement('summary');
   summary.textContent='完整详情与记录';full.append(summary,...detail.childNodes);
   const description=document.createElement('p');description.textContent=t.detail||t.note||t.deliverable||'';
   if(description.textContent)detail.append(description);
   const navigation=full.querySelector('.journey-task-menu');
   if(navigation?.childElementCount)detail.append(navigation);
   detail.append(resources,full);
  }
  anchor.after(detail);anchor.setAttribute('aria-expanded','true');return;
 }
 if(content)ZhiwoTaskPopup.open(anchor,t.title||t.n,content,menu);
}
function attentionJourneyTaskCommand(button){
 const data=attentionJourneyTaskData(button),a=button.dataset.operation,{kind,id,plan,pending}=data,r=button.getBoundingClientRect();closeDlg();
 if(kind==='skill'){
  const n=ZhiwoAttentionAPI.getState().nodes.find(n=>n.id===id);if(!n)return;
  if(a==='skill'){attentionJourneyOpenSkill(id);return;}
  if(a==='project'){if(n.projectId)openAdventure(n.projectId);return;}
  if(a==='edit'){form('编辑神通任务',[{k:'title',label:'标题（最多12字）',value:n.title},{k:'role',label:'类型',type:'select',options:['调查','执行','总结'],value:{survey:'调查',execute:'执行',summary:'总结'}[n.role]},{k:'detail',label:'任务详细内容',type:'textarea',value:n.detail}],v=>{try{ZhiwoAttentionAPI.dispatch('editNode',{id,title:v.title,role:{调查:'survey',执行:'execute',总结:'summary'}[v.role],detail:v.detail,resourceRows:v.resourceRows});closeDlg();renderBoardSurface();}catch(e){toast(e.message);}},["node",id]);return;}
  if(a==='delete'){confirmBox('删除「'+n.title+'」？待做安排会撤下，已有投入、经验和物理资料保留。',()=>{try{ZhiwoAttentionAPI.dispatch('deleteNode',{id});closeDlg();renderBoardSurface();}catch(e){toast(e.message);}});return;}
  attentionJourneyAction({dataset:{action:a==='remove'?(pending?'dequeue':'cancel'):a,id:a==='remove'&&!pending?plan:id,plan}});return;
 }
 const n=nodeById(id);if(!n)return;const t=dailyTemplate(n)||practiceTarget(n),daily=!!dailyTemplate(n);
 if(a==='project'){openTaskProject(t.id);return;}if(a==='main'){enterNodeMain(t.id);return;}
 if(a==='remove'){pending?dequeueAffairTask(id):cancelTaskPlan(id);return;}
 if(a==='schedule'){if(daily&&(isDailyOccurrence(n)&&n.done))planDailyExtra(t.id);else planTask(practiceCountForPlan(n)?t.id:id);return;}
 if(a==='progress'){daily?completeDailyTask(id):quickPractice(id);return;}
 if(a==='done'){if(daily)completeDailyTask(id);else if(isProjectTask(t))toggleProjectTask(t.id);else if(isIndependentTask(t))toggleIndependentTask(t.id);else toggleDoneNode(t.id);return;}
 if(a==='edit'){isProjectTask(t)?editProjectTask(t.id):isIndependentTask(t)?editIndependentTask(t.id):editNode(t.id);return;}
 if(a==='delete'){isProjectTask(t)?deleteProjectTask(t.id):delNode(t.id);return;}
 if(a==='finish-daily'){finishDailyTask(t.id);return;}
 if(a==='records'){daily?showDailyTrend(t.id):showPracticeRecords(t.id);return;}
 if(a==='quadrant'){const menu=$('ctx');menu.innerHTML=quadrantMenu(t.id);menu.classList.add('on');menu.style.left=Math.max(8,Math.min(r.left,innerWidth-220))+'px';menu.style.top=Math.max(8,Math.min(r.bottom,innerHeight-menu.offsetHeight-12))+'px';positionQuadrantMenu(menu);}
}
function attentionJourneyDate(date){if(!validPlanDate(date))return;S.attentionDate=date;renderBoardSurface();}
function attentionJourneyAction(button){
 const a=button.dataset.action,id=button.dataset.id,planId=button.dataset.plan||null,api=ZhiwoAttentionAPI,state=api.getState(),n=state.nodes.find(n=>n.id===id);
 try{
  if(a==='pending-filter'){S.attentionPendingFilter=button.dataset.filter;S.attentionPendingPage=0;renderBoardSurface();return;}
  if(a==='pending-page'){S.attentionPendingPage=Math.max(0,Number(button.dataset.page)||0);renderBoardSurface();return;}
  if(a==='view'){S.attentionWeek=!S.attentionWeek;renderBoardSurface();return;}
  if(['previous','next','today'].includes(a)){S.attentionDate=a==='today'?today():addDays(S.attentionDate||today(),(a==='next'?1:-1)*(S.attentionWeek?7:1));renderBoardSurface();return;}
  if(a==='schedule'){
   const old=state.plans.find(p=>p.id===planId);
   form('安排神通任务：'+n.title,[{k:'date',label:'日期',type:'date',value:old?.date||S.attentionDate||today()},{k:'period',label:'时段',type:'select',options:['上午','下午','晚上','待分时'],value:periodName(old?.slot||'morning')}],v=>{
    try{api.dispatch('schedule',{id,planId,date:v.date,slot:[['morning','上午'],['afternoon','下午'],['evening','晚上'],['unspecified','待分时']].find(p=>p[1]===v.period)?.[0]});closeDlg();renderBoardSurface();}catch(e){toast(e.message);}
   });return;
  }
  if(a==='detail'){
   const count=state.records.filter(r=>r.taskId===id&&!r.void).reduce((sum,r)=>sum+r.count,0);
   planningDialog('<h4>'+esc(n.title)+'</h4><p class="note">神通任务 · '+({survey:'调查',execute:'执行',summary:'总结'}[n.role])+' · 累计 '+count+' 次</p><p class="plan-text">'+esc(n.detail)+'</p><div class="dlgfoot"><button class="btn" data-id="'+esc(id)+'" onclick="attentionJourneyOpenSkill(this.dataset.id)">进入神通／查看记录</button><button class="btn" onclick="closeDlg()">关闭</button></div>');return;
  }
  const command={progress:'progress',done:'toggleDone',dequeue:'dequeue',cancel:'cancelPlan'}[a];if(!command)throw Error('未知日程操作');
  api.dispatch(command,{id,planId});renderBoardSurface();
 }catch(e){toast(e.message);}
}
function attentionJourneyOpenSkill(id){S.tab='pack';S.attentionFocus=id;closeDlg();render();}
function attentionFitLegacyDialog(){
 if(!window.frameElement)return;
 const rect=window.frameElement.getBoundingClientRect(),top=Math.max(14,-rect.top+14),height=Math.max(220,Math.min(innerHeight-top,parent.innerHeight-Math.max(rect.top,0))-30),mask=document.getElementById('mask'),dlg=document.getElementById('dlg');
 mask.style.placeItems='start center';dlg.style.marginTop=top+'px';dlg.style.maxHeight=height+'px';dlg.style.overflowY='auto';
}
window.ZhiwoAttentionHost={resize(height){const el=document.getElementById('attentionFrame');if(el)el.style.height=Math.max(750,Math.min(30000,height))+'px';},zoom(delta){parent.postMessage({type:'zhiwo-zoom',delta},'*');},resetZoom(){parent.postMessage({type:'zhiwo-zoom-reset'},'*');}};
