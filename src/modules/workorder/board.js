window.WorkBoard = (() => {
  const model=WorkModel,read=()=>D.workorderBoard;
  const listeners=new Set();
  function watch(draw) {
    listeners.add(draw);
    return ()=>listeners.delete(draw);
  }
  function save(board) {
    const next=WorkSnapshot.restore(board);
    if (!WorkSnapshot.changed(read(),next)) return true;
    const previous=new Map(read().tasks.map(row=>[row.id,row]));
    const deferrals={...read().metrics.deferrals};
    for (const task of next.tasks) {
      const old=previous.get(task.id);
      if (old?.scheduledDate && !task.recurrence && task.scheduledDate>old.scheduledDate) {
        deferrals[task.id]=(Object.hasOwn(deferrals,task.id)?deferrals[task.id]:0)+1;
      }
    }
    next.metrics={...next.metrics,deferrals};
    if (!ZhiwoShell.persist('workorderBoard',next)) throw Error('本机保存失败');
    return true;
  }
  const mark=color=>`<i class="wo-dot" style="background:${color}"></i>`;
  function stats(rows) {
    const done=rows.filter(row=>row.done).length;
    const pushes=rows.reduce((sum,row)=>sum+row.task.progressCount,0);
    const due=rows.filter(row=>row.due).length;
    return {done,pushes,due,percent:rows.length?Math.round(done*100/rows.length):0};
  }
  function classify(board,day) {
    const lines=new Map(board.mainlines.filter(model.live).map(line=>[line.id,line]));
    const tiers=new Map(model.reportTiers(board).map(tier=>[tier.id,tier]));
    const fallback=model.tier(board,'daily');
    return board.tasks.filter(model.active).map(task=>{
      const line=lines.get(task.mainlineId)||{title:'待归属'};
      const tier=tiers.get(task.valueTierId)||fallback;
      const {done,streak}=model.activity(task,day);
      const due=!done && model.due(task,day);
      const gap=task.scheduledDate?model.gap(day,task.scheduledDate):null;
      const overdue=due && !task.recurrence && gap<0;
      const slice=done?'done':due?'due':gap===null?'backlog':'future';
      const when=gap===null?'待排':gap===0?'今天':gap>0?`${task.scheduledDate.slice(5)} · 余 ${gap} 天`
        :overdue?`逾期 ${-gap} 天`:task.scheduledDate;
      const rule=task.recurrence;
      const period=rule?.kind==='daily'?'每天':rule?.kind==='weekly'?`每周${rule.weekdays.map(day=>'一二三四五六日'[day-1]).join('、')}`:`每 ${rule?.everyDays} 天`;
      const schedule=rule?`${period} · 连胜 ${streak} 期`:when;
      return {task,line,tier,done,due,overdue,slice,schedule};
    }).sort((left,right)=>Number(left.done)-Number(right.done)||Number(right.due)-Number(left.due)||
      (left.task.scheduledDate||'9999').localeCompare(right.task.scheduledDate||'9999'));
  }
  const foldKey='zhiwo.workorder.folded';
  function folds() {
    try { return new Set(JSON.parse(localStorage.getItem(foldKey)||'[]')); }
    catch { return new Set(); }
  }
  function remember(folded) {
    try { localStorage.setItem(foldKey,JSON.stringify([...folded])); } catch {}
  }
  function tree(board,rows,state) {
    const dirs=model.directions(board),lines=board.mainlines.filter(model.live);
    const groups=new Map(dirs.map(dir=>[dir.id,[]]));
    const archived=[],other=[];
    for (const line of lines) {
      if (!model.active(line)) archived.push(line);
      else (groups.get(line.directionId)||other).push(line);
    }
    const scopes=new Map();
    function branch(key,title,color,items,count) {
      scopes.set(key,{title,items});
      const {done,pushes,percent}=stats(items);
      const child=key.startsWith('line:');
      return `<button class="${child?'wo-line':'wo-branch'}" data-scope="${key}" aria-pressed="${key===state.scope}">
        ${mark(color)}<span>${esc(title)}${child?`<i class="wo-mini"><i style="width:${percent}%;background:${color}"></i></i>`:''}</span>
        <small>${count==null?`${done}/${items.length} · +${pushes}`:`${count} 线 · ${items.length} 单 · ${percent}%`}</small></button>`;
    }
    const lineRow=line=>branch('line:'+line.id,line.title,board.valueTiers.find(row=>row.id===line.valueTierId)?.color||line.color,
      rows.filter(row=>row.line===line));
    function group(dir,members) {
      const parents=new Set(members);
      const open=!state.folded.has(dir.id);
      return `<div class="wo-group"><div class="wo-dir"><button data-fold="${dir.id}" aria-expanded="${open}" aria-label="展开或收起${esc(dir.title)}">${open?'▾':'▸'}</button>
        ${branch('dir:'+dir.id,dir.title,dir.color,rows.filter(row=>parents.has(row.line)),members.length)}</div>
        <div class="wo-children" ${open?'':'inert'}><div>${members.map(lineRow).join('')}</div></div></div>`;
    }
    const retired=board.directions.filter(row=>model.live(row)&&!model.active(row));
    const orphans=rows.filter(row=>!row.line.id);
    const content=branch('all','全部工单','var(--accent)',rows)+
      (orphans.length?branch('orphans','待归属 · 请在手机改派','var(--orange)',orphans):'')+
      dirs.map(dir=>group(dir,groups.get(dir.id))).join('')+
      (other.length?group({title:'未归类',id:'',color:'#8297b5'},other):'')+
      (retired.length+archived.length?`<details ${state.archived?'open':''}><summary>已归档 · ${retired.length} 方向 / ${archived.length} 主线</summary>
        ${retired.map(dir=>`<p>${mark(dir.color)} ${esc(dir.title)}</p>`).join('')}${archived.map(lineRow).join('')}</details>`:'');
    if (!scopes.has(state.scope)) {
      state.scope='all';
      return tree(board,rows,state);
    }
    return {content,...scopes.get(state.scope)};
  }
  function metrics(rows,tiers) {
    const {done,pushes,percent,due}=stats(rows);
    const counts=tiers.map(tier=>({...tier,count:rows.filter(row=>row.tier.id===tier.id).length}));
    const overdue=rows.filter(row=>row.overdue).length;
    return `<div class="wo-metrics">
      <section>工单总数<b>${rows.length}</b><small>完成 ${done} · ${percent}%</small></section>
      <section>累计推进<b>+${pushes}</b><small>按推进记录计次</small></section>
      <section>今日与逾期<b>${due}</b><small>其中逾期 ${overdue} 项</small></section>
      <section>价值度分布<div class="wo-stack">${counts.map(tier=>`<i style="background:${tier.color};flex:${tier.count}"></i>`).join('')}</div>
      <small>${counts.map(tier=>`<span title="${esc(tier.title)}">${mark(tier.color)} ${tier.count}</span>`).join('')}</small></section>
    </div>`;
  }
  function taskRow({task,line,tier,slice,done,overdue,schedule}) {
    const [symbol,label]=done?['✓','已完成']:overdue?['!','逾期']:task.recurrence?['↻','周期']:['○','待办'];
    return `<div class="wo-task ${done?'is-done':''}" data-task="${task.id}" data-slice="${slice}">
      <button class="wo-symbol" aria-label="${label}" title="${label}">${symbol}</button>
      <button class="edit-work"><strong>${esc(task.title)}</strong><small><span>${esc(line.title)}</span>${task.slot?' · '+task.slot:''}</small></button>
      <span class="wo-pill" style="--mark:${tier.color}">${mark(tier.color)}${esc(tier.title)}</span>
      <span>${schedule}</span><b>+${task.progressCount}</b></div>`;
  }
  const slices={all:'全部',due:'今日与逾期',future:'远期预约',backlog:'待排',done:'已完成'};
  function workspace(state) {
    const board=read(),tiers=model.reportTiers(board);
    for (const dir of board.directions) if (!model.live(dir)&&state.folded.delete(dir.id)) remember(state.folded);
    const {content,title,items}=tree(board,classify(board,today()),state);
    if (!tiers.some(tier=>tier.id===state.tier)) state.tier='';
    const filtered=items.filter(row=>(state.slice==='all'||row.slice===state.slice)&&(!state.tier||row.tier.id===state.tier));
    return `<aside class="cockpit-panel wo-tree"><header class="lab-head"><h2>方向与主线</h2>
      <small>${model.directions(board).length} 方向 · ${board.mainlines.filter(model.active).length} 主线</small></header>
      <div class="wo-groups">${content}</div></aside>
      <section class="cockpit-panel wo-batch"><header class="lab-head"><h2>${esc(title)}</h2>
        <input data-current type="search" aria-label="搜索现役工单" placeholder="现役 · 搜标题或主线">
        <small data-count>本机 · ${filtered.length} 项匹配</small></header>
        ${metrics(items,tiers)}
        <div class="wo-filters">${Object.entries(slices).map(([key,name])=>`<button data-slice="${key}" aria-pressed="${state.slice===key}">${name}</button>`).join('')}
          <select aria-label="按价值度筛选"><option value="">全部价值度</option>${tiers.map(tier=>`<option value="${tier.id}" ${tier.id===state.tier?'selected':''}>${esc(tier.title)}</option>`).join('')}</select></div>
        <div class="wo-columns"><span></span><span>工单 / 主线</span><span>价值度</span><span>排期 / 连胜</span><span>推进</span></div>
        <div class="wo-list">${filtered.map(taskRow).join('')}<p data-empty ${filtered.length?'hidden':''}>当前范围内暂无匹配工单 <button data-clear>清除条件</button></p></div>
      </section>`;
  }
  const initial=()=>({scope:'all',slice:'all',tier:'',archived:false,folded:folds(),query:''});
  function render() {
    return `<section id="workBoard" class="sensor-lab wo" data-verbatim>
      <div class="zw-heading"><div><h1>工单全景</h1><small>本机工单 · 点击工单编辑，点击左侧圆点完成</small></div>
        <div class="wo-actions"><button data-line-new>新主线</button><button data-task-new>＋ 新工单</button><button data-board-export>导出工单</button></div></div>
      <div class="wo-workspace">${workspace(initial())}</div>
    </section>`;
  }
  function mount(root) {
    const host=root.querySelector('#workBoard');
    if (!host) return;
    const state=initial(),panel=host.querySelector('.wo-workspace');
    function filterCurrent() {
      const query=state.query.trim().toLowerCase();
      let count=0;
      for (const row of panel.querySelectorAll('.wo-task')) {
        row.hidden=![...row.querySelectorAll('strong,small span')].some(node=>node.textContent.toLowerCase().includes(query));
        if (!row.hidden) count++;
      }
      panel.querySelector('[data-count]').textContent=`本机 · ${count} 项匹配`;
      panel.querySelector('[data-empty]').hidden=!!count;
    }
    panel.oninput=event=>{
      if (!event.target.matches('[data-current]')) return;
      state.query=event.target.value;
      filterCurrent();
    };
    function draw(keep=false) {
      const top=panel.querySelector('.wo-groups').scrollTop;
      const list=panel.querySelector('.wo-list').scrollTop;
      state.archived=!!panel.querySelector('details')?.open;
      panel.innerHTML=workspace(state);
      panel.querySelector('[data-current]').value=state.query;
      filterCurrent();
      panel.querySelector('.wo-groups').scrollTop=top;
      if (keep) panel.querySelector('.wo-list').scrollTop=list;
    }
    panel.onchange=event=>{if (event.target.matches('select')) {state.tier=event.target.value;draw();}};
    host.onclick=event=>{
      const button=event.target.closest('button');
      if (!button) return;
      const data=button.dataset;
      if ('fold' in data) {
        const open=state.folded.delete(data.fold);
        if (!open) state.folded.add(data.fold);
        remember(state.folded);
        button.setAttribute('aria-expanded',String(open));
        button.textContent=open?'▾':'▸';
        button.closest('.wo-group').querySelector('.wo-children').inert=!open;
      }
      if ('clear' in data) {
        state.query=state.tier='';
        state.slice='all';
        draw();
        panel.querySelector('[data-current]').focus();
      }
      if (data.scope) {state.scope=data.scope;draw();}
      if (data.slice) {state.slice=data.slice;draw();}
      if ('taskNew' in data) editWork();
      if ('lineNew' in data) editWork(null,true);
      if ('boardExport' in data) exportWork();
      const task=button.closest('[data-task]');
      if (task) {
        if (button.matches('.wo-symbol')) changeWork(task.dataset.task);
        else editWork(task.dataset.task);
      }
    };
    return watch(()=>draw(true));
  }
  return {render,mount,watch,save};
})();
