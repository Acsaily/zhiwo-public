/* 桌面0.5：奇遇日常。任务定义、排期实例与逐次账本分离；不改经验和旧rec。 */
const isDailyTask=n=>!!n&&n.kind==='task'&&n.daily===true&&!n.dailyParentId;
const isDailyOccurrence=n=>!!n&&typeof n.dailyParentId==='string'&&!!n.dailyParentId;
function dailyTemplate(n){return isDailyOccurrence(n)?nodeById(n.dailyParentId):isDailyTask(n)?n:null;}
function dailyOccurrences(id){return nodes().filter(n=>n.dailyParentId===id);}
function dailyRecords(id,all=false){return (D.quests.dailyRecords||[]).filter(r=>r.taskId===id&&(all||!r.voided));}
function dailyWritable(n){const t=dailyTemplate(n);return !!t&&!t.done&&projectTaskActive(t);}
function migrateDailyV14(data){
  const q=data.quests,fail=message=>({ok:false,errors:[message]});
  if(q.dailyVersion!==undefined&&q.dailyVersion!==1)return fail('未知的日常账本版本');
  if(q.dailyVersion===1&&!Array.isArray(q.dailyRecords))return fail('日常账本缺失');
  if(q.dailyRecords===undefined)q.dailyRecords=[];
  if(!Array.isArray(q.dailyRecords))return fail('日常账本格式错误');
  const map=new Map(q.nodes.map(n=>[n.id,n])),ids=new Set(),linked=new Set();
  for(const n of q.nodes){
    if(n.daily!==undefined&&typeof n.daily!=='boolean'||n.leisure!==undefined&&typeof n.leisure!=='boolean')return fail('日常类型或休闲标签无效');
    if(n.daily===true&&(!n.projectId||n.kind!=='task'||n.parent||n.dailyParentId||n.plan))return fail('日常任务定义或排期无效');
    if(n.leisure&&!n.daily&&!n.dailyParentId)return fail('休闲标签仅用于日常任务');
    if(n.dailyParentId!==undefined){const t=map.get(n.dailyParentId);if(!t?.daily||t.dailyParentId||n.kind!=='task'||n.parent||n.projectId!==t.projectId||!n.independent||n.xp!==0)return fail('日常安排归属无效');}
  }
  for(const r of q.dailyRecords){
    const t=map.get(r?.taskId),o=r?.scheduleId?map.get(r.scheduleId):null;
    if(!r||typeof r.id!=='string'||!r.id||ids.has(r.id)||!t?.daily||t.dailyParentId||!validPlanDate(r.date)||!Number.isSafeInteger(r.count)||r.count<1||r.count>999||typeof r.createdAt!=='string'||typeof r.note!=='string'||r.voided!==undefined&&typeof r.voided!=='boolean')return fail('日常记录字段、日期、次数或ID无效');
    ids.add(r.id);
    if(r.scheduleId!==undefined&&(typeof r.scheduleId!=='string'||!r.scheduleId||!o||o.dailyParentId!==t.id))return fail('日常记录关联的安排不存在');
    if(r.scheduleId&&!r.voided){if(linked.has(r.scheduleId)||!o.done)return fail('日常安排重复计次或状态不一致');linked.add(r.scheduleId);}
  }
  for(const n of q.nodes)if(n.dailyParentId&&n.done&&!linked.has(n.id))return fail('已完成的日常安排缺少计次记录');
  q.dailyVersion=1;return {ok:true};
}
function dailyStats(id,from,to){
  const counts=new Map();for(const r of dailyRecords(id))counts.set(r.date,(counts.get(r.date)||0)+r.count);
  const days=[...counts.keys()].sort();let longest=0,run=0,previous='';
  for(const d of days){run=previous&&addDays(previous,1)===d?run+1:1;longest=Math.max(longest,run);previous=d;}
  let current=0,cursor=counts.has(today())?today():addDays(today(),-1);while(counts.has(cursor)){current++;cursor=addDays(cursor,-1);}
  const series=[];if(from&&to)for(let d=from;d<=to;d=addDays(d,1))series.push({date:d,count:counts.get(d)||0});
  return {total:[...counts.values()].reduce((a,b)=>a+b,0),today:counts.get(today())||0,current,longest,series,rangeTotal:series.reduce((s,d)=>s+d.count,0),activeDays:series.filter(d=>d.count>0).length};
}
function dailySummary(t){const s=dailyStats(t.id);return `${s.today?'✓ 今日'+s.today+'次':'今日未记'} · 累计${s.total}次${t.leisure?' · 休闲':''}`;}
function newDailyOccurrence(t,date,period,order){return {id:nextId('daily-plan-'),kind:'task',parent:null,independent:true,projectId:t.projectId,dailyParentId:t.id,n:t.n,xp:0,done:false,plan:date,planPeriod:period,planOrder:order,createdAt:localMinute()};}
function dailyScheduleNodes(selected,date,period,extra=false){
  const created=[];
  const items=selected.map(n=>{
    if(!isDailyTask(n))return n;
    const existing=!extra&&dailyOccurrences(n.id).find(o=>!o.done&&o.plan===date&&periodOf(o)===period);
    const o=existing||newDailyOccurrence(n,date,period,0);if(!existing)created.push(o);return o;
  });return {items,created};
}
function planDailyTask(id,extra=false){
  const t=dailyTemplate(nodeById(id));if(!dailyWritable(t))return;
  form(extra?'再安排一次':'安排日常 · '+t.n,[{k:'date',label:'日期',type:'date',value:today()},{k:'period',label:'时段',type:'select',options:DAY_PERIODS.map(p=>p[1]),value:'下午'}],v=>{
    const period=DAY_PERIODS.find(p=>p[1]===v.period)?.[0];if(!validPlanDate(v.date)||!period){toast('请检查日期与时段');return;}
    if(extra){taskBoardTransaction(()=>nodes().push(newDailyOccurrence(t,v.date,period,slotTasks(v.date,period).length)),'');}
    else placeBoardTasks([t.id],v.date,period);
  });
}
let dailyLastClick=new Map();
function addDailyRecord(id,scheduleId='',date=today(),count=1,note=''){
  const t=dailyTemplate(nodeById(id)),o=scheduleId?nodeById(scheduleId):null;
  if(!dailyWritable(t)||!validPlanDate(date)||date>today()||!Number.isSafeInteger(count)||count<1||count>999||scheduleId&&(!o||o.dailyParentId!==t.id||o.done))return false;
  return taskBoardTransaction(()=>{
    const r={id:nextId('daily-record-'),taskId:t.id,date,count,note,createdAt:localMinute(),...(o?{scheduleId:o.id}:{})};D.quests.dailyRecords.push(r);
    if(o){o.done=true;o.doneAt=date;o.completedAt=localMinute();}
    projectOfTask(t).logs.push({id:nextId('daily-log-'),at:localMinute(),title:'日常完成：'+t.n+' · '+count+'次',note:date+(note?' · '+note:''),taskId:t.id,dailyRecordId:r.id,taskAction:'daily_completed',createdAt:localMinute()});
  },'');
}
function completeDailyTask(id){
  const n=nodeById(id),t=dailyTemplate(n);if(!dailyWritable(t))return false;
  // Ignore accidental double-clicks, not intentional multiple completions.
  const now=Date.now();if(now-(dailyLastClick.get(id)||0)<650)return false;dailyLastClick.set(id,now);
  if(isDailyOccurrence(n)&&n.done)return undoDailyRecord(dailyRecords(t.id).find(r=>r.scheduleId===n.id)?.id);
  const pending=isDailyOccurrence(n)?[n]:dailyOccurrences(t.id).filter(o=>!o.done&&o.plan===today());
  if(pending.length>1){
    form('本次完成关联哪条安排',[{k:'choice',label:'安排',type:'select',options:['仅记一次临时完成',...pending.map((o,i)=>`${i+1}. ${periodName(periodOf(o))}`)],value:'仅记一次临时完成'}],v=>{const i=parseInt(v.choice,10)-1;commitDailyOnce(t.id,pending[i]?.id||'');});return;
  }
  return commitDailyOnce(t.id,pending[0]?.id||'');
}
function commitDailyOnce(id,scheduleId){const ok=addDailyRecord(id,scheduleId);if(ok)showDailyReceipt(id);return ok;}
function showDailyReceipt(id){const t=nodeById(id),r=dailyRecords(id).slice(-1)[0];if(!r)return;
  planningDialog(`<h4>已记一次 · ${esc(t.n)}</h4><p class="note">${dailySummary(t)}</p><div class="dlgfoot"><button class="btn" onclick="closeDlg()">继续</button>${boardAction('撤销本次','undoDailyRecord',r.id)}</div>`);
}
function undoDailyRecord(recordId){
  const r=(D.quests.dailyRecords||[]).find(r=>r.id===recordId),t=r&&nodeById(r.taskId);if(!r||r.voided||!projectTaskActive(t))return false;
  return taskBoardTransaction(()=>{r.voided=true;r.voidedAt=localMinute();const o=nodeById(r.scheduleId);if(o){o.done=false;delete o.doneAt;delete o.completedAt;if(t.done){o.plan='';delete o.planPeriod;delete o.planOrder;}}
    projectOfTask(t).logs.push({id:nextId('daily-log-'),at:localMinute(),title:'撤销日常记录：'+t.n,note:r.date+' · '+r.count+'次',taskId:t.id,dailyRecordId:r.id,taskAction:'daily_voided',createdAt:localMinute()});
  },'');
}
function editDailyRecord(id,recordId=''){
  const t=dailyTemplate(nodeById(id)),r=dailyRecords(t?.id).find(x=>x.id===recordId);if(!t||!projectTaskActive(t)||!recordId&&!dailyWritable(t))return;
  if(recordId&&!r){toast('记录已变化，请重新打开轨迹');return;}
  form(r?'修正日常记录':'补记日常 · '+t.n,[{k:'date',label:'实际完成日期',type:'date',value:r?.date||today()},{k:'count',label:'次数（1～999）',value:String(r?.count||1)},{k:'note',label:'备注（可选）',type:'textarea',value:r?.note||''}],v=>{
    const count=Number(v.count);if(!validPlanDate(v.date)||v.date>today()||!Number.isSafeInteger(count)||count<1||count>999){toast('请填写有效的过去或今天日期和整数次数');return;}
    if(!r){addDailyRecord(t.id,'',v.date,count,v.note);return;}
    taskBoardTransaction(()=>{const current=D.quests.dailyRecords.find(x=>x.id===r.id);if(!current||current.voided)throw Error('记录已变化');Object.assign(current,{date:v.date,count,note:v.note,updatedAt:localMinute()});const o=nodeById(current.scheduleId);if(o)o.doneAt=v.date;
      projectOfTask(t).logs.push({id:nextId('daily-log-'),at:localMinute(),title:'修正日常记录：'+t.n,note:v.date+' · '+count+'次',taskId:t.id,dailyRecordId:r.id,taskAction:'daily_corrected',createdAt:localMinute()});},'');
  });
}
function finishDailyTask(id){const t=dailyTemplate(nodeById(id));if(!t||!projectTaskActive(t))return;
  confirmBox(t.done?'重新开启此日常？原次数继续累计，旧排期不自动恢复。':'永远完成「'+t.n+'」？保留全部次数和趋势，移出未完成安排；本操作不增加次数。',()=>taskBoardTransaction(()=>{
    t.done=!t.done;if(t.done){t.completedAt=localMinute();t.doneAt=today();dailyOccurrences(t.id).filter(o=>!o.done&&o.plan).forEach(o=>{o.cancelledPlan={date:o.plan,period:periodOf(o),order:o.planOrder};o.plan='';delete o.planPeriod;delete o.planOrder;});}else{delete t.completedAt;delete t.doneAt;}
    projectOfTask(t).logs.push({id:nextId('daily-log-'),at:localMinute(),title:(t.done?'永远完成日常：':'重新开启日常：')+t.n,note:'次数与历史保留',taskId:t.id,taskAction:t.done?'daily_ended':'daily_reopened',createdAt:localMinute()});
  },''));
}
function dailyContext(n){const t=dailyTemplate(n);if(!t)return '';return boardAction('查看轨迹','showDailyTrend',t.id)+(projectTaskActive(t)?boardAction('补记次数','editDailyRecord',t.id)+boardAction(t.done?'重新开启':'永远完成','finishDailyTask',t.id)+(dailyWritable(t)?boardAction('再安排一次','planDailyExtra',t.id):''):'')+`<div onclick="deleteProjectTask('${esc(t.id)}')">删除日常…</div>`;}
function planDailyExtra(id){planDailyTask(id,true);}
function dailyTaskRow(t){
  const active=dailyWritable(t),s=dailyStats(t.id);
  return `<div class="pick-task current-task daily-task ${taskMarkClass(t)}" data-current-node="${esc(t.id)}"${active?` draggable="true" data-task-drag="${esc(t.id)}"`:''}><div class="pick-task-name"><b>${esc(t.n)}</b>${taskBadge(t)}<small>${esc(taskOrigin(t))} · ${dailySummary(t)}${t.done?' · 永远完成':''}</small></div><div class="iact">${boardAction('轨迹','showDailyTrend',t.id)}${active?boardAction('完成一次','completeDailyTask',t.id)+boardAction('排期','planDailyTask',t.id):'<span class="note">'+(t.done?'已结束':'已归档')+'</span>'}</div></div>`;
}
function dailyTaskShelf(){
  const axis=S.dailyAxis||'',project=S.dailyProject||'',mode=S.dailyMode||'active',leisure=S.dailyLeisure||'';
  const projects=(D.adventures||[]).filter(a=>a.state!=='archived'&&(!axis||a.axisId===axis));
  const list=nodes().filter(n=>isDailyTask(n)&&projects.some(a=>a.id===n.projectId)&&(!project||n.projectId===project)&&(mode==='all'||(mode==='ended'?n.done:!n.done))&&(!leisure||(leisure==='yes'?n.leisure:!n.leisure)));
  const pages=Math.max(1,Math.ceil(list.length/6));S.dailyPage=Math.max(0,Math.min(S.dailyPage||0,pages-1));
  return `<div class="toolbar"><select aria-label="日常归属道" onchange="S.dailyAxis=this.value;S.dailyProject='';S.dailyPage=0;renderBoardSurface()"><option value="">全部道</option>${D.axes.map(a=>`<option value="${esc(a.id)}"${axis===a.id?' selected':''}>${esc(a.name)}</option>`).join('')}</select><select aria-label="日常所属奇遇" onchange="S.dailyProject=this.value;S.dailyPage=0;renderBoardSurface()"><option value="">全部奇遇</option>${projects.map(a=>`<option value="${esc(a.id)}"${project===a.id?' selected':''}>${esc(a.title)}</option>`).join('')}</select><select aria-label="日常状态" onchange="S.dailyMode=this.value;S.dailyPage=0;renderBoardSurface()">${[['active','进行中'],['ended','永远完成'],['all','全部']].map(([v,n])=>`<option value="${v}"${mode===v?' selected':''}>${n}</option>`).join('')}</select><select aria-label="休闲筛选" onchange="S.dailyLeisure=this.value;S.dailyPage=0;renderBoardSurface()">${[['','全部类型'],['yes','休闲'],['no','非休闲']].map(([v,n])=>`<option value="${v}"${leisure===v?' selected':''}>${n}</option>`).join('')}</select><button class="btn mini" onclick="newDailyFromShelf()">＋ 新建日常</button></div><p class="note">做完一次记一次，不要求每天做；双层方框表示休闲。</p>${list.slice(S.dailyPage*6,S.dailyPage*6+6).map(dailyTaskRow).join('')||'<div class="empty">暂无日常任务，可在任意进行中的奇遇里建立。</div>'}<div class="main-task-pagination"><span class="note">${list.length}项 · ${S.dailyPage+1}/${pages}</span><button class="btn mini" onclick="S.dailyPage--;renderBoardSurface()"${!S.dailyPage?' disabled':''}>←</button><button class="btn mini" onclick="S.dailyPage++;renderBoardSurface()"${S.dailyPage===pages-1?' disabled':''}>→</button></div>`;
}
function newDailyFromShelf(){if(S.dailyProject)editProjectTask(null,S.dailyProject,true);else newProjectTaskFromShelf(true);}
function showDailyDetail(id){const n=nodeById(id),t=dailyTemplate(n);if(!t)return;
  planningDialog(`<h4>${esc(t.n)}</h4><p class="note">${esc(taskOrigin(t))} · 日常${t.leisure?' · 休闲':''} · ${dailySummary(t)}${t.done?' · 永远完成':''}</p><div class="task-detail plan-text"><b>修炼内容</b><p>${esc(t.note||t.n)}</p></div>${ZhiwoResourceUI.display("task",t.id)}<div class="task-detail plan-text"><b>破关条件（每次）</b><p>${esc(t.deliverable||'完成本次事项。')}</p></div><div class="dlgfoot"><button class="btn" onclick="closeDlg()">关闭</button>${boardAction('进入奇遇','openTaskProject',t.id)}${boardAction('查看轨迹','showDailyTrend',t.id)}${projectTaskActive(t)?boardAction('编辑','editProjectTask',t.id):''}${dailyWritable(t)?boardAction(isDailyOccurrence(n)&&n.done?'撤销本次':'完成一次','completeDailyTask',id)+boardAction('排期','planTask',id):''}</div>`);
}
function dailyTrendSVG(series){
  const width=Math.max(600,series.length*9),height=210,max=Math.max(1,...series.map(d=>d.count)),step=(width-55)/Math.max(1,series.length),y=c=>170-c/max*140;
  const marks=series.map((d,i)=>{
    const x=40+i*step,label=i===0||i===series.length-1||series.length<=31&&i%7===0&&i<series.length-3;
    return `<rect x="${x}" y="${y(d.count)}" width="${Math.max(2,step*.65)}" height="${170-y(d.count)}" fill="var(--jade)" opacity=".4"/><circle cx="${x+step*.32}" cy="${y(d.count)}" r="4" fill="var(--gold2)" tabindex="0" role="button" aria-label="${d.date} · ${d.count}次" onclick="dailyTrendDay('${d.date}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();dailyTrendDay('${d.date}')}" style="cursor:pointer"><title>${d.date} · ${d.count}次，点击查看记录</title></circle>${label?`<text x="${x}" y="196" fill="var(--muted)" font-size="11">${d.date.slice(5)}</text>`:''}`;
  }).join('');
  return `<svg class="daily-chart" style="min-width:${width}px" role="img" aria-label="每日完成次数柱状图与趋势折线" viewBox="0 0 ${width} ${height}"><line x1="35" y1="170" x2="${width}" y2="170" stroke="var(--line)"/><text x="4" y="30" fill="var(--muted)" font-size="12">${max}次</text>${marks}<polyline points="${series.map((d,i)=>`${40+i*step+step*.32},${y(d.count)}`).join(' ')}" stroke="var(--gold2)" stroke-width="1.5" fill="none" pointer-events="none"/></svg>`;
}
function dailyTrendDay(date){S.dailyTrendDate=S.dailyTrendDate===date?'':date;showDailyTrend(S.dailyTrendTask);}
function dailyTrendRange(days){S.dailyTrendFrom=addDays(today(),1-days);S.dailyTrendTo=today();S.dailyTrendDate='';showDailyTrend(S.dailyTrendTask);}
function dailyCustomRange(){form('轨迹日期范围',[{k:'from',label:'开始日期',type:'date',value:S.dailyTrendFrom},{k:'to',label:'结束日期',type:'date',value:S.dailyTrendTo}],v=>{if(!validPlanDate(v.from)||!validPlanDate(v.to)||v.from>v.to||v.to>today()||Math.round((Date.parse(v.to)-Date.parse(v.from))/86400000)>730){toast('范围为过去至今天，最多731天');return;}S.dailyTrendFrom=v.from;S.dailyTrendTo=v.to;S.dailyTrendDate='';showDailyTrend(S.dailyTrendTask);});}
function showDailyTrend(id){
  const t=dailyTemplate(nodeById(id));if(!t)return;if(S.dailyTrendTask!==t.id){S.dailyTrendDate='';S.dailyTrendPage=0;}S.dailyTrendTask=t.id;
  const from=S.dailyTrendFrom||addDays(today(),-29),to=S.dailyTrendTo||today();S.dailyTrendFrom=from;S.dailyTrendTo=to;
  const s=dailyStats(t.id,from,to),records=dailyRecords(t.id).filter(r=>r.date>=from&&r.date<=to&&(!S.dailyTrendDate||r.date===S.dailyTrendDate)).slice().reverse(),page=Math.max(0,Math.min(S.dailyTrendPage||0,Math.ceil(records.length/10)-1));S.dailyTrendPage=page;
  planningDialog(`<h4>${esc(t.n)} · 行迹</h4><p class="note">累计${s.total}次 · 当前连续${s.current}天 · 最长连续${s.longest}天<br>${from} ～ ${to}：${s.rangeTotal}次 · 活跃${s.activeDays}天</p><div class="toolbar">${[7,30,90].map(d=>`<button class="btn mini" onclick="dailyTrendRange(${d})">近${d}天</button>`).join('')}<button class="btn mini" onclick="dailyCustomRange()">自选范围</button></div><div class="daily-chart-scroll">${dailyTrendSVG(s.series)}</div><p class="note">按实际完成日统计；点击图中日期筛选，重复点击取消。${S.dailyTrendDate?'当前：'+S.dailyTrendDate:''}</p>${records.slice(page*10,page*10+10).map(r=>`<div class="daily-history"><span>${r.date} · ${r.count}次 ${esc(r.note)}</span>${projectTaskActive(t)?boardAction('修正','openDailyRecordEdit',r.id)+boardAction('撤销','undoDailyRecord',r.id):''}</div>`).join('')||'<p class="note">此范围没有记录</p>'}<div class="toolbar"><button class="btn mini" onclick="S.dailyTrendPage--;showDailyTrend(S.dailyTrendTask)"${!page?' disabled':''}>←</button><span class="note">${page+1}/${Math.max(1,Math.ceil(records.length/10))}</span><button class="btn mini" onclick="S.dailyTrendPage++;showDailyTrend(S.dailyTrendTask)"${(page+1)*10>=records.length?' disabled':''}>→</button></div><div class="dlgfoot"><button class="btn" onclick="closeDlg()">关闭</button>${dailyWritable(t)?boardAction('补记','editDailyRecord',t.id):''}</div>`);
}
function openDailyRecordEdit(id){const r=(D.quests.dailyRecords||[]).find(r=>r.id===id);if(r)editDailyRecord(r.taskId,r.id);}
