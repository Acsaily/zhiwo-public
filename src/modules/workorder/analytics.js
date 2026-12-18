window.WorkAnalytics = (() => {
  const model=WorkModel;
  const percentage=(value,total)=>Math.round(value*100/(total||1));
  function events(board,day) {
    const rows=[];
    for (const task of board.tasks.filter(model.live)) {
      const state=model.activity(task,day);
      const direction=model.group(board,task)?.directionId??null;
      const tier=board.valueTiers.find(row=>row.id===task.valueTierId)?.id??model.tier(board,task.valueTierId).id;
      const add=(date,type)=>rows.push({date,type,tier,direction});
      for (const date of state.days) add(date,'done');
      for (const log of state.logs) add(log.date,'push');
    }
    return rows;
  }
  function scan(board,day) {
    const open=board.tasks.filter(task=>model.active(task) && !task.done && !task.recurrence);
    const stuck=open.filter(task=>task.progressCount>=5).sort((left,right)=>right.progressCount-left.progressCount)[0];
    const late=open.find(task=>task.scheduledDate && model.gap(day,task.scheduledDate)>=7 && board.metrics.deferrals[task.id]>=2);
    const cards=[];
    function add(id,task,signal,action,purpose) {
      cards.push({id,scope:'workorder',title:task.title,signal,action,experiment:{hypothesis:`${action}观察能否减少未结项工单。`,purpose:`${purpose} · ${task.title}`,
        expected:'7 天内完成至少 1 项预定交付。',days:7,metrics:['工单完成数']}});
    }
    if (stuck) add('work-progress',stuck,`已推进 ${stuck.progressCount} 次`, '拆出一个 25 分钟内能交付的小项。','缩小交付范围');
    if (late && late!==stuck) add('work-delay',late,`已后移 ${board.metrics.deferrals[late.id]} 次`,'今天先安排 10 分钟核对前置条件。','减少反复延期');
    return cards;
  }
  function aggregate(board,day,span,filter='') {
    const all=events(board,day).filter(row=>row.date<=day);
    const dates=all.map(row=>row.date).sort();
    const end=span==='all'?dates.at(-1)||day:day;
    const length=span==='all'?model.gap(dates[0]||day,end)+1:span;
    const range=ZhiwoWeek.dates(end,length);
    const rows=range.map(date=>({date,done:0,push:0}));
    const byDate=new Map(rows.map(row=>[row.date,row]));
    const tiers=model.reportTiers(board).map(row=>({...row,done:0,push:0}));
    const directions=model.directions(board).map(row=>({...row,done:0,push:0}));
    const other={title:'未归类',color:'#879abb',done:0,push:0};
    const totals={done:0,push:0};
    for (const event of all) {
      const row=byDate.get(event.date);
      if (!row) continue;
      totals[event.type]++;
      tiers.find(item=>item.id===event.tier)[event.type]++;
      (directions.find(item=>item.id===event.direction)||other)[event.type]++;
      if (!filter || filter===event.tier) row[event.type]++;
    }
    if (other.done+other.push) directions.push(other);
    const scale=ZhiwoScale.scale(rows,span);
    for (const bucket of scale.buckets) {
      for (const key of ['done','push']) bucket[key]=bucket.rows.reduce((total,row)=>total+row[key],0);
    }
    const habits=board.tasks.filter(task=>model.active(task) && task.recurrence).map(task=>({
      title:task.title,streak:model.activity(task,day).streak
    })).sort((left,right)=>right.streak-left.streak);
    for (const tier of tiers) tier.share=(tier.done+tier.push)/(totals.done+totals.push||1);
    return {...scale,...totals,tiers,directions,habits,high:Math.round(100*(tiers.find(row=>row.id==='high')?.share||0)),
      cards:scan(board,day),badge:`${length} 天 · 按${scale.unit}汇总`};
  }
  function example(day) {
    let board=model.empty();
    const names=['产品研发','学习与写作','身体管理','生活维护'];
    const titles=['交互与原型','知识专题','耐力训练','日常整理'];
    const start=Date.parse(day+'T08:00:00')-300*86400000;
    const add=(key,row)=>{board=model.put(board,key,row,start);};
    const log=(id,date)=>({id,date,updatedAt:new Date(date+'T08:00:00').toISOString(),deletedAt:null});
    const now=new Date(day+'T08:00:00').toISOString();
    names.forEach((title,index)=>{
      const {id,color}=model.defaults[index];
      add('directions',{id,title,color});
      add('mainlines',{id,title:titles[index],directionId:id,valueTierId:id});
      const completions=[],progressLogs=[];
      ZhiwoWeek.dates(day,280).forEach((date,offset)=>{
        if ((offset*7+index*3)%13<[8,6,4,3][index] || index===2 && offset>=272) completions.push(log(`done-${offset}`,date));
        const count=(offset*3+index*7)%11%[4,3,2,2][index];
        for (let number=0;number<count;number++) progressLogs.push(log(`push-${offset}-${number}`,date));
      });
      add('tasks',{id:'cycle-'+id,title:['校验交互流程','整理阅读卡片','晨间慢跑','归整工作台'][index],mainlineId:id,
        recurrence:{kind:'daily'},scheduledDate:model.shift(day,-279),completions,progressLogs,slot:'上午'});
      board.tasks[0].updatedAt=now;
    });
    add('tasks',{id:'review',title:'完成导航原型走查',mainlineId:'high',scheduledDate:day,slot:'上午',
      progressLogs:Array.from({length:6},(_,index)=>log(`review-${index}`,model.shift(day,index-6)))});
    board.tasks[0].updatedAt=now;
    add('tasks',{id:'topic',title:'整理专题文章提纲',mainlineId:'growth',scheduledDate:model.shift(day,12)});
    board.metrics.deferrals.topic=3;
    add('tasks',{id:'track',title:'制定下周跑步计划',mainlineId:'daily',scheduledDate:model.shift(day,1),slot:'晚上'});
    add('tasks',{id:'draft',title:'导出首页布局草图',mainlineId:'high',scheduledDate:day,slot:'下午'});
    return board;
  }
  const tip=bucket=>`完成 ${bucket.done} 项　推进 ${bucket.push} 次`;
  function chart(data) {
    const max=Math.max(4,...data.buckets.flatMap(row=>[row.done,row.push]));
    const stepY=Math.ceil(max/4);
    return ZhiwoScale.plot(data,{title:'完成与推进趋势',tip,width:620,height:164,left:32,right:24,draw:({center,step,bottom,end,left})=>{
      const level=value=>bottom-value*(bottom-12)/(stepY*4);
      const width=Math.min(24,step*.52);
      return [0,1,2,3,4].map(value=>{
        const top=level(value*stepY);
        return `<path d="M${left} ${top}H${end}" stroke="var(--line2)" stroke-dasharray="3 5"/><text x="${left-8}" y="${top+4}" text-anchor="end">${value*stepY}</text>`;
      }).join('')+data.buckets.map((row,index)=>`<rect x="${center(index)-width/2}" y="${level(row.done)}" rx="3" width="${width}" height="${bottom-level(row.done)}" fill="var(--accent)" opacity=".65"/>`).join('')+
        ZhiwoScale.curve(data.buckets.map(row=>row.push),center,level,'var(--trace)',{});
    }});
  }
  function content(data,filter) {
    const chosen=data.tiers.find(row=>row.id===filter);
    const best=data.habits[0];
    const total=data.done+data.push;
    const last=data.buckets.at(-1);
    const kpis=[['完成工单',data.done,'项','含周期打卡','accent'],['推进 +1',data.push,'次','累计推进','trace'],
      ['高价值产出占比',data.high,'%','完成 + 推进','purple'],['当前最长周期连胜',best?.streak||0,'期',best?.title||'暂无周期','orange']];
    return `<div class="wo-kpis">${kpis.map(([label,value,unit,note,color])=>`<section class="cockpit-panel" style="--tone:var(--${color})">
      ${label}<div><b>${value}</b> ${unit}<small>${esc(note)}</small></div></section>`).join('')}</div>
      <div class="wo-grid">
      <section class="cockpit-panel"><header class="lab-head"><h2>价值构成</h2><span>产出占比 · 点击联动</span></header>
        <div class="wo-stack">${data.tiers.map(row=>`<i style="width:${100*row.share}%;background:${row.color}"></i>`).join('')}</div>
        <div class="wo-tiers">${data.tiers.map(row=>`<button data-tier="${row.id}" aria-pressed="${filter===row.id}" style="--mark:${row.color}">
          <span>${esc(row.title)}</span><b>${Math.round(100*row.share)}%</b><small>${row.done} 项　+${row.push} 次</small></button>`).join('')}</div></section>
      <section class="cockpit-panel"><header class="lab-head"><h2>双轨产出趋势</h2><span>${esc(chosen?.title||'全部档位')}</span><span class="lab-key">▮ 完成</span><span class="lab-green">━ 推进 +1</span></header>
        ${chart(data)}<div class="wo-detail">${last.period}　${tip(last)}</div></section>
      <section class="cockpit-panel"><header class="lab-head"><h2>发展方向精力投入</h2><span>完成 + 推进</span></header>
        ${data.directions.map(row=>`<div class="wo-effort"><div><span>${esc(row.title)}</span><small>${row.done} 项 / +${row.push} 次</small><b>${percentage(row.done+row.push,total)}%</b></div>
          <div class="wo-stack"><i style="width:${100*(row.done+row.push)/(total||1)}%;background:${row.color}"></i></div></div>`).join('')||'<p>手机端创建工单后可查看分布。</p>'}</section>
      <section class="cockpit-panel"><header class="lab-head"><h2>周期连胜与卡点扫描</h2><span>当前 · ${data.cards.length} 条建议</span></header>
        <div class="wo-streak">${data.habits.slice(0,3).map(row=>`<span>${esc(row.title)} <b>${row.streak} 期</b></span>`).join('')||'暂无周期打卡'}</div>
        ${data.cards.map((card,index)=>`<div class="wo-card"><div><strong>${esc(card.title)}</strong> <em>${card.signal}</em><small>${card.action}</small></div>
          <button data-proposal="${index}">送入策略试验台 →</button></div>`).join('')||'<p>暂无反复延期或推进 5 次仍未结项的工单。</p>'}</section></div>`;
  }
  function render() {
    return `<section class="sensor-lab wo" id="workLab" data-verbatim><div class="zw-heading"><div><h1>工单分析台</h1><small class="scale-badge"></small></div>${ZhiwoScale.controls(14)}</div>
      <div class="lab-content">${content(aggregate(D.workorderBoard,today(),14),'')}</div></section>`;
  }
  function mount(root) {
    const host=root.querySelector('#workLab');
    if (!host) return;
    let span=14,demo=false,filter='',data;
    let sample;
    function draw() {
      data=aggregate(demo?(sample??=example(today())):D.workorderBoard,today(),span,filter);
      ZhiwoScale.mark(host,span,demo,data);
      host.querySelector('.lab-content').innerHTML=content(data,filter);
      if (demo) host.querySelector('.scale-badge').textContent+=' · 不写入存档';
    }
    function select(event) {
      const bucket=data.buckets[event.target.dataset.point];
      if (bucket) host.querySelector('.wo-detail').textContent=bucket.period+'　'+tip(bucket);
    }
    host.onfocusin=host.onpointerover=select;
    host.onclick=event=>{
      const button=event.target.closest('button');
      if (!button) return select(event);
      const props=button.dataset;
      if (props.proposal!=null) return ZhiwoAnalysisLab.prefill(data.cards[props.proposal],{span,demo});
      if (props.cross) { demo=props.cross==='demo';filter=''; }
      if (props.span) span=props.span==='all'?'all':Number(props.span);
      if (props.tier) filter=filter===props.tier?'':props.tier;
      draw();
    };
    draw();
    return WorkBoard.watch(()=>{if (!demo) draw();});
  }
  return {events,scan,aggregate,example,render,mount};
})();
