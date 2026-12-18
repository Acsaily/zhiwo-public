window.ZhiwoHistory = (() => {
  const {dates,enabled,sleepDays,training,align}=ZhiwoWeek;
  const {scale,length}=ZhiwoScale;

  const valid=date=>/^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date)) && date<=today();
  function mergeSets(snapshot) {
    const seen=new Set(),sets=[];
    for (const row of [...(snapshot.records||[]),...(snapshot.archive||[])]) {
      const keys=[row.id,row.sourceId].filter(Boolean);
      if (!valid(row.day) || keys.some(key=>seen.has(key))) continue;
      keys.forEach(key=>seen.add(key));
      sets.push(row);
    }
    return sets;
  }
  async function read(scope) {
    const wake=scope!=='fitness' && enabled('waketime')?{items:D.cycles}:null;
    const snapshot=scope!=='waketime' && enabled('fitness')?D.fitness:null;
    const items=wake?.items||[],weekly=wake?.weekly||[];
    const sets=snapshot?mergeSets(snapshot):[];
    const notes=snapshot?.trainingNotes??snapshot?.notes??snapshot?.mobileArchive?.data?.trainingNotes??[];
    const work=scope==='cross' && enabled('workorder')?ZhiwoWork.output():[];
    const history=[...items.map(row=>row.wakeDate),...weekly.filter(row=>row.cycleCount!==0 && row.mainSleepMs).map(row=>row.date),...(wake?.summary?.dates||[]),
      ...sets.map(row=>row.day),...work.map(row=>row.completed)].filter(valid).sort();
    const range=dates(today(),Math.max(91,history.length?length(history[0],today()):0));
    const days=sleepDays(range,items,weekly);
    const exercise=training(range,snapshot?{records:sets}:null);
    const rows=align(range,days,exercise);
    rows.forEach((row,index)=>{
      row.wake=days[index];
      row.entries=exercise[index]?.entries||[];
    });
    return {rows,start:history[0],end:history.at(-1),muscles:exercise.at(-1)?.muscles,summary:wake?.summary,incomplete:wake?.incomplete,
      notes:notes.filter(note=>note.text?.trim()).sort((left,right)=>(right.day||'').localeCompare(left.day||'')||right.updatedAt-left.updatedAt).slice(0,3)};
  }
  function example() {
    const range=dates(today(),168);
    const rows=align(range,[],[],true);
    const sets=[];
    const cycles=rows.map((row,index)=>{
      const swing=Math.round(26*Math.sin(index/7)+14*Math.cos(index/4));
      row.bedtime=(1440+row.bedtime+swing)%1440;
      row.sleep+=Math.round(4*Math.cos(index/9))/10;
      row.study+=Math.round(7*Math.cos(index/8))/10;
      row.work+=Math.round(Math.sin(index/9));
      const group=Object.keys(row.groups)[0];
      const names={胸:'杠铃卧推',肩:'哑铃推举',背:'坐姿划船',腿:'杠铃深蹲'};
      const load={胸:52,腿:70,肩:16,背:45}[group];
      const count=index<154 && index%19===0?0:row.load?row.load+Math.round(2*Math.sin(index/3)):0;
      for (let number=0;number<count;number++) {
        sets.push({day:row.date,group,name:names[group],load:load+Math.floor(index/28)*2+Math.round(2*Math.cos(index/8)),
          reps:6+index%4,massUnit:'kg',recordedAt:Math.min(Date.now(),Date.parse(row.date+'T12:00:00'))});
      }
      const sleepAtMs=Date.parse(row.date+'T00:00:00')+(row.bedtime>=720?row.bedtime-1440:row.bedtime)*60000;
      const hour=ZhiwoValue.hour;
      return {wakeDate:row.date,sleepAtMs,wakeAtMs:sleepAtMs+row.sleep*hour,sleepMs:row.sleep*hour,awakeMs:(24-row.sleep)*hour,
        categoryMs:{专注工作:(row.study-1)*hour,创作:hour,阅读:2*hour,学习:hour,日常事务:5*hour,娱乐放松:2*hour}};
    });
    const days=sleepDays(range,cycles),exercise=training(range,{records:sets});
    rows.forEach((row,index)=>Object.assign(row,exercise[index],{wake:days[index]}));
    return {rows,start:range[0],end:range.at(-1),muscles:rows.at(-1).muscles,
      notes:['肩推最后两组放慢下放，动作更稳。','划船时把注意力放在肘部轨迹。','深蹲前多做一组空杆热身。'].map((text,index)=>({day:range.at(-1-index*2),text}))};
  }
  function view(data,span) {
    const rows=span==='all'?data.rows.filter(row=>row.date>=data.start && row.date<=data.end):data.rows.slice(-span);
    const model=scale(rows,span);
    model.muscles=data.muscles;
    model.notes=data.notes;
    if (data.summary && data.summary.dates.every(date=>rows.some(row=>row.date===date))) model.summary=data.summary.total;
    if (data.incomplete) model.badge+=' · 作息读取不完整';
    model.prior=span==='all'?null:data.rows[data.rows.length-span-1];
    return model;
  }
  function mount(root,scope,paint,initial={}) {
    let span=initial.span??(scope==='cross'?7:14),demo=!!initial.demo,active=true;
    let live,sample,model,diagnosis,failed=false;
    function redraw() {
      const data=demo?(sample??=example()):live;
      if (!data) {
        ZhiwoScale.mark(root,span,demo,{badge:failed?'记录读取失败，请重新打开分析台':'读取记录中',rows:[]});
        root.querySelectorAll('.lab-content,#labCompare,#labAdvice,#labPool').forEach(panel=>panel.replaceChildren());
        return;
      }
      model=view(data,span);
      diagnosis=ZhiwoAdvisor.diagnose(model.rows,model.muscles);
      if (scope==='cross' && enabled('workorder')) {
        const board=demo?WorkAnalytics.example(today()):D.workorderBoard;
        diagnosis.cards.push(...WorkAnalytics.scan(board,today()));
      }
      ZhiwoScale.mark(root,span,demo,model);
      paint(model,diagnosis,demo);
    }
    function click(event) {
      const button=event.target.closest('[data-cross],[data-span],[data-advice],[data-pool-id],[data-point]');
      if (!button) return;
      if (button.dataset.point!=null) {
        button.closest('section').querySelector('.point-info').textContent=button.getAttribute('aria-label');
        return;
      }
      if (button.dataset.advice!=null || button.dataset.poolId) {
        const card=button.dataset.poolId?diagnosis.cards.find(item=>item.id===button.dataset.poolId):diagnosis[scope][button.dataset.advice];
        return ZhiwoAnalysisLab.prefill(card,{demo,span});
      }
      if (button.dataset.cross) demo=button.dataset.cross==='demo';
      if (button.dataset.span) span=button.dataset.span==='all'?'all':Number(button.dataset.span);
      root.querySelector('#labEditor [data-mode=demo],#labEditor [data-mode=advice]')?.remove();
      redraw();
    }
    function key(event) {
      if (event.target.dataset.point!=null && ['Enter',' '].includes(event.key)) {
        event.preventDefault();
        click(event);
      }
    }
    root.addEventListener('click',click);
    root.addEventListener('keydown',key);
    if (demo) redraw();
    let revision=0;
    async function reload() {
      const current=++revision;
      try {
        const data=await read(scope);
        if (!active || current!==revision) return;
        live=data;
        failed=false;
      } catch {
        if (!active || current!==revision) return;
        failed=true;
      }
      if (!demo) redraw();
    }
    const unwatch=scope==='cross'?WorkBoard.watch(reload):null;
    reload();
    return {refresh:redraw,stop(){
      active=false;
      unwatch?.();
      root.removeEventListener('click',click);
      root.removeEventListener('keydown',key);
    }};
  }
  return {read,mergeSets,example,view,mount};
})();
