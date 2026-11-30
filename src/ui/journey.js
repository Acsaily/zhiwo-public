/* Shared calendar UI; legacy affair rows retain their original renderers/actions. */
(function(g){'use strict';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const roles={survey:'调查',execute:'执行',summary:'总结'};
const add=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const button=(label,action,id='',plan='')=>`<button type="button" class="btn mini" data-action="${action}" data-id="${esc(id)}" data-plan="${esc(plan)}" onclick="attentionJourneyAction(this)">${label}</button>`;
function viewportHeight(){const top=g.frameElement?.getBoundingClientRect?.().top||0,h=g.innerHeight||900;return Math.min(h,!g.parent||g.parent===g?h:(g.parent.innerHeight||h)-Math.max(0,top));}
function dashboardHeight(){return Math.max(500,viewportHeight()-Math.max(0,(document.getElementById('stage')?.getBoundingClientRect?.().top||140)+(g.scrollY||0))-12);}
function render(api,legacy){
 const s=api.getState(),date=legacy.date,week=legacy.week,by=i=>s.nodes.find(n=>n.id===i),record=p=>s.records.some(r=>r.planId===p.id&&!r.void);
 const card=(n,p)=>{const dao=s.daos.find(d=>d.id===s.skills.find(k=>k.id===n.skillId)?.daoId),locked=dao?.state&&dao.state!=='active',done=n.done||p?.completed||p&&record(p);return `<div class="${p?'witem':'pick-task current-task'} attention-task journey-task ${done?'scheduled-done':''}" role="button" tabindex="0" aria-label="${esc(n.title)}" title="${esc(n.title)} · 左键详情，右键操作${locked?' · 历史只读':''}" data-journey-kind="skill" data-journey-id="${esc(n.id)}" data-journey-plan="${esc(p?.id||'')}" data-journey-pending="${!p}" ${locked?'':`draggable="true" data-attention-task="${esc(n.id)}" data-attention-plan="${esc(p?.id||'')}"`}><div class="pick-task-name"><b class="journey-task-title">${done?'✓ ':''}${esc(n.title)}</b><small class="journey-dao">${esc(dao?.name||'无')}</small></div></div>`;};
 const pending=s.queuedTaskIds.map(by).filter(n=>n&&!n.done&&!n.deletedAt&&!s.plans.some(p=>p.taskId===n.id&&!p.cancelled&&!p.completed&&p.date>=api.today()&&!record(p))).map(n=>({type:'skill',n}));
 const affairs=(legacy.pendingAffairs?legacy.pendingAffairs():[]).map(n=>({type:legacy.affairType(n),n})),all=[...pending,...affairs],filter=legacy.filter||'all',filtered=all.filter(x=>filter==='all'||x.type===filter);
 const pageSize=Math.max(3,Math.min(12,Math.floor(((dashboardHeight()-62)/1.34-130)/75))),pages=Math.max(1,Math.ceil(filtered.length/pageSize)),page=Math.max(0,Math.min(legacy.page||0,pages-1));
 const days=week?Array.from({length:7},(_,i)=>add(add(date,-((new Date(date+'T00:00Z').getUTCDay()+6)%7)),i)):[date];
 const calendar=days.map(day=>{const slots=[['morning','上午'],['afternoon','下午'],['evening','晚上']],unspecified=s.plans.some(p=>!p.cancelled&&p.date===day&&p.slot==='unspecified')||legacy.hasUnspecified(day);if(unspecified)slots.push(['unspecified','待分时']);return `<div class="wday ${day===api.today()?'today':''}"><h5>${day}</h5><div class="journey-periods ${week?'':'attention-day'} ${unspecified?'has-unspecified':''}">${slots.map(([period,label])=>{const items=legacy.calendar(day,period)+s.plans.filter(p=>!p.cancelled&&p.date===day&&p.slot===period&&by(p.taskId)&&!by(p.taskId).deletedAt).sort((a,b)=>a.order-b.order).map(p=>card(by(p.taskId),p)).join('');return `<section class="wslot" data-drop-day="${day}" data-drop-period="${period}"><h6>${label}<button class="btn mini slot-create" data-day="${day}" data-period="${period}" onclick="showSchedulePicker(this.dataset.day,this.dataset.period)" aria-label="${day} ${label}添加任务">＋</button></h6><div class="journey-slot-tasks">${items||'<span class="journey-slot-empty">拖入安排</span>'}</div></section>`;}).join('')}</div></div>`;}).join('');
 const yesterday=add(api.today(),-1),rs=s.records.filter(r=>!r.void&&r.date===yesterday);
 return `<div class="journey-dashboard" style="--journey-height:${dashboardHeight()}px"><div class="card ornate journey-review" data-slip="回顾"><h3>昨日回顾 <small>${yesterday} · 神通投入 ${rs.reduce((a,r)=>a+r.count,0)} 次</small></h3><p>左键看详情 · 右键操作 · 拖动排期</p></div><div class="attention-layout"><aside class="card ornate attention-pending" data-slip="待排"><div class="journey-panel-head"><h3>待排区</h3><small>${all.length} 项</small></div><div class="journey-filters" aria-label="待排任务分类">${[['all','全部'],['skill','神通'],['project','奇遇'],['independent','独立'],['daily','日常']].map(([k,v])=>`<button class="btn mini ${filter===k?'active':''}" data-action="pending-filter" data-filter="${k}" onclick="attentionJourneyAction(this)" aria-pressed="${filter===k}">${v} ${k==='all'?all.length:all.filter(x=>x.type===k).length}</button>`).join('')}</div><div class="journey-pending-list">${filtered.slice(page*pageSize,(page+1)*pageSize).map(x=>x.type==='skill'?card(x.n):legacy.affairCard(x.n)).join('')||'<div class="empty">这里先空着。<br>任务手动加入后显示。</div>'}</div><div class="journey-pagination"><button class="btn mini" data-action="pending-page" data-page="${page-1}" onclick="attentionJourneyAction(this)" ${page===0?'disabled':''}>上一页</button><span>${page+1} / ${pages} 页 · ${filtered.length} 项</span><button class="btn mini" data-action="pending-page" data-page="${page+1}" onclick="attentionJourneyAction(this)" ${page+1===pages?'disabled':''}>下一页</button></div></aside><section class="card ornate attention-calendar" data-slip="日程"><div class="journey-panel-head"><h3>${week?'一周日程':'一天日程'}</h3><div class="toolbar">${button('←','previous')}<input type="date" aria-label="日程日期" value="${date}" onchange="attentionJourneyDate(this.value)">${button('→','next')}${button('今天','today')}${button(week?'切换一天':'切换一周','view')}</div></div><div class="week ${week?'':'is-day'}">${calendar}</div></section></div><div class="journey-affairs">${legacy.shelf||''}</div></div>`;
}
function scrollAt(x,y){let hit=document.elementFromPoint(x,y),scrolled=false;for(const selector of ['.journey-slot-tasks','.journey-pending-list','.journey-affairs']){const el=hit?.closest(selector);if(!el)continue;const r=el.getBoundingClientRect(),dy=y<r.top+30?-16:y>r.bottom-30?16:0;if(dy){const old=el.scrollTop;el.scrollTop+=dy;scrolled=el.scrollTop!==old;}}
 const week=hit?.closest('.attention-calendar .week');if(week){const r=week.getBoundingClientRect(),dx=x<r.left+28?-14:x>r.right-28?14:0;if(dx){week.scrollLeft+=dx;scrolled=true;}}return !!hit?.closest('.journey-dashboard')||scrolled;
}
let suppressClickUntil=0,resizeTimer;
g.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{if(document.querySelector('.journey-dashboard'))g.attentionJourneyRefresh();},120);});
// Pointer drag keeps working in the embedded WebView while the calendar scrolls.
// HTML drag remains a fallback; only releasing over a slot dispatches a command.
let pointerDrag=null;
function highlightSlot(){
 const p=pointerDrag;if(!p?.started)return;
 const slot=document.elementFromPoint(p.x,p.y)?.closest('.attention-calendar [data-drop-day]');
 document.querySelectorAll('.attention-calendar .drop-ready').forEach(el=>{if(el!==slot)el.classList.remove('drop-ready');});
 p.slot=slot||null;slot?.classList.add('drop-ready');
}
function scrollDrag(){
 const p=pointerDrag;if(!p?.started)return;
 if(!scrollAt(p.x,p.y)){const dy=p.y<55?-18:p.y>innerHeight-55?18:0;if(dy)g.scrollBy(0,dy);}
 const week=document.querySelector('.attention-calendar .week');if(week){const r=week.getBoundingClientRect();if(p.y>=r.top&&p.y<=r.bottom&&p.x>=r.left&&p.x<=r.right)week.scrollLeft+=p.x<r.left+28?-14:p.x>r.right-28?14:0;}
 highlightSlot();requestAnimationFrame(scrollDrag);
}
function finishPointer(commit){
 const p=pointerDrag;if(!p)return;pointerDrag=null;if(p.started)suppressClickUntil=Date.now()+450;
 p.ghost?.remove();p.el.classList.remove('dragging');document.querySelectorAll('.attention-calendar .drop-ready').forEach(el=>el.classList.remove('drop-ready'));
 if(commit&&p.started&&p.slot?.isConnected){try{p.api.dispatch('schedule',{id:p.id,planId:p.planId,date:p.slot.dataset.dropDay,slot:p.slot.dataset.dropPeriod});g.attentionJourneyRefresh();}catch(error){p.api.notify(error.message);}}
}
g.addEventListener('pointermove',e=>{
 const p=pointerDrag;if(!p||e.pointerId!==p.pointerId)return;p.x=e.clientX;p.y=e.clientY;
 if(!p.started){if(Math.hypot(p.x-p.x0,p.y-p.y0)<6)return;p.started=true;p.ghost=p.el.cloneNode(true);
  [p.ghost,...p.ghost.querySelectorAll('*')].forEach(el=>Array.from(el.attributes).forEach(a=>{if(a.name==='id'||a.name.startsWith('data-')||a.name.startsWith('on'))el.removeAttribute(a.name);}));
  p.ghost.classList.add('attention-drag-ghost');Object.assign(p.ghost.style,{position:'fixed',pointerEvents:'none',zIndex:9999,width:p.width+'px',opacity:'.85',margin:0});document.body.appendChild(p.ghost);p.el.classList.add('dragging');scrollDrag();
 }
 e.preventDefault();p.ghost.style.left=(p.x-p.dx)+'px';p.ghost.style.top=(p.y-p.dy)+'px';highlightSlot();
},{passive:false});
g.addEventListener('pointerup',e=>{if(pointerDrag?.pointerId===e.pointerId)finishPointer(true);});
g.addEventListener('pointercancel',()=>finishPointer(false));g.addEventListener('blur',()=>finishPointer(false));g.addEventListener('keydown',e=>{if(e.key==='Escape')finishPointer(false);});
function bind(api){
 g.ZhiwoTaskPopup?.closeIfDetached();
 if(document.querySelector?.('.journey-dashboard')&&g.scrollY)g.scrollTo(0,0);
 document.querySelectorAll('.journey-task[data-journey-kind]').forEach(el=>{
  el.addEventListener('click',e=>{if(Date.now()<suppressClickUntil||(typeof suppressTaskClickUntil==='number'&&Date.now()<suppressTaskClickUntil))return;g.attentionJourneyTaskOpen(el,false);});
  el.addEventListener('contextmenu',e=>{e.preventDefault();e.stopPropagation();g.attentionJourneyTaskOpen(el,true);});
  el.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();g.attentionJourneyTaskOpen(el,false);}else if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10'){e.preventDefault();g.attentionJourneyTaskOpen(el,true);}});
 });
 document.querySelectorAll('[data-attention-task]').forEach(el=>{
  el.addEventListener('pointerdown',e=>{if(e.button!==0||e.isPrimary===false||e.target.closest('button,input,select,textarea,a'))return;g.focus();e.preventDefault();const r=el.getBoundingClientRect();pointerDrag={el,api,id:el.dataset.attentionTask,planId:el.dataset.attentionPlan||null,pointerId:e.pointerId,x0:e.clientX,y0:e.clientY,x:e.clientX,y:e.clientY,dx:e.clientX-r.left,dy:e.clientY-r.top,width:r.width,started:false,slot:null};});
  el.addEventListener('dragstart',e=>{if(pointerDrag||e.target.closest('button')){e.preventDefault();return;}e.dataTransfer.setData('application/x-zhiwo-attention',JSON.stringify({id:el.dataset.attentionTask,planId:el.dataset.attentionPlan||null}));e.dataTransfer.effectAllowed='copyMove';});
 });
 document.querySelectorAll('[data-drop-day]').forEach(el=>{el.addEventListener('dragover',e=>{if(Array.from(e.dataTransfer.types).includes('application/x-zhiwo-attention')){e.preventDefault();el.classList.add('drop-ready');}});el.addEventListener('drop',e=>{const raw=e.dataTransfer.getData('application/x-zhiwo-attention');if(!raw)return;e.preventDefault();e.stopPropagation();try{api.dispatch('schedule',{...JSON.parse(raw),date:el.dataset.dropDay,slot:el.dataset.dropPeriod});g.attentionJourneyRefresh();}catch(error){api.notify(error.message);}});el.addEventListener('dragleave',()=>el.classList.remove('drop-ready'));});
}
g.ZhiwoJourneyUI={render,bind,scrollAt};
})(globalThis);
