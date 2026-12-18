window.ZhiwoDashboard = (() => {
  const graphics=ZhiwoGraphics;
  const sum=values=>values.reduce((total,value)=>total+value,0);
  const bar=(percent,color)=>`<span class="meter-track"><i style="width:${percent}%;background:var(--${color})"></i></span>`;
  function summary(rows) {
    const week=rows.slice(-(new Date(rows.at(-1).date).getUTCDay()||7));
    const values=key=>week.map(row=>row[key]).filter(Number.isFinite);
    const total=key=>values(key).length?sum(values(key)):'—';
    const sleep=values('sleep'),study=values('study');
    const rhythm=ZhiwoAdvisor.rhythm(week);
    return {sleep:sleep.length?(sum(sleep)/sleep.length).toFixed(1):'—',
      study:study.length?sum(study).toFixed(1):'—',sessions:total('count'),sets:total('load'),
      deviation:rhythm.count>1?'±'+rhythm.deviation:'—',week};
  }
  function brief(rows,stats,running) {
    const active=rows.map(row=>ZhiwoExperiments.all().filter(item=>item.start<=row.date && (!item.reviewed || item.reviewed>row.date)).length);
    const readings=[
      ['waketime','本周平均睡眠',stats.sleep,'h','accent','sleep'],
      ['workorder','本周高价值产出',stats.study,'h','trace','study'],
      ['fitness','本周训练',stats.sessions,'次','orange','count'],
      ['analysis-lab','在跑策略实验',running.length,'项','purple']
    ];
    const sources=[['waketime',rows.some(row=>row.study!=null || row.sleep!=null)],['fitness',rows.some(row=>row.load!=null)]].filter(([id])=>ZhiwoWeek.enabled(id));
    const records=sources.filter(([,ok])=>ok).length;
    const status=window.zhiwoReadOnly?'只读副本':!sources.length?'本机记录':!records?'等待导入':records===sources.length?'已读取':'部分导入';
    return `<section class="cockpit-panel brief">${readings.map(([icon,title,value,unit,color,key])=>`
      <div><div class="caption" style="--tone:var(--${color})">${ZhiwoIcon(icon)}${title}</div>
      <div class="readout"><strong>${value}</strong>${unit}${graphics.spark(key?rows.map(row=>row[key]):active,color)}</div></div>`).join('')}
      <div><div class="caption">${ZhiwoIcon('ai-hub')}数据导入状态</div>
      <div class="readout"><b style="color:var(--${records===sources.length?'mint':'orange'})">● ${status}</b><small>${records}/${sources.length} 源</small></div></div></section>`;
  }
  function sleepCard(rows,stats) {
    return `<div class="sleep-body"><div class="values">
      <span>平均睡眠 <b>${stats.sleep}</b> h</span><span title="本周入睡时间相对均值的平均绝对偏差">节律偏差 <b>${stats.deviation}</b> min</span>
      <span>高价值 <b>${stats.study}</b> h</span></div>
      ${graphics.chart(rows,true)}<div class="chart-key"><span>近 7 天</span><span>▮ 睡眠时长</span><span>━ 高价值产出</span></div></div>`;
  }
  function fitnessCard(rows,stats) {
    const {muscles,note}=rows.at(-1);
    return `<div class="muscle-view">${graphics.anatomy(muscles)}<div>
      <div class="training-sum">本周训练 <b>${stats.sessions}</b> 次　·　共 <b>${stats.sets}</b> 组</div>
      <small>按距上次训练间隔估算恢复</small>
      <div class="recovery">${['胸','背','腿','肩'].map(group=>{
        const item=muscles?.find(entry=>entry.group===group);
        const sets=sum(stats.week.map(row=>row.groups[group]||0));
        return `<span title="${item?.hours!=null?`间隔${item.approximate?'约':''} ${Math.floor(item.hours)} h`:'无记录'}">${group}　${sets} 组 <em style="color:var(--${item?.hours!=null?item.color:'muted'})">● ${item?.label||'暂无记录'}</em></span>`;
      }).join('')}</div></div></div>
      <div class="phone-note"><b>手机随手记</b><span title="${esc(note||'')}">${esc(note||'暂无训练便签')}</span></div>`;
  }
  function workCard() {
    const {pending,done,total,note}=ZhiwoWork.summary();
    return `<div class="work-body"><div class="focus-progress">今日 <b>${done} / ${total}</b>${bar(Math.round(done*100/(total||1)),'trace')}
        <em>未完成 ${pending.length}</em></div><small>${note}</small>
        ${pending.slice(0,3).map(task=>`<button data-open="work-board"><i>●</i><span>${esc(task.title)}</span>
          <small>${task.recurrence?'周期':task.scheduledDate?.slice(5)||'待排'}</small></button>`).join('')||'<p>暂无待办工单</p>'}</div>`;
  }
  function meters(modules,label,awake=[],exercise=[]) {
    const rows=ZhiwoWeek.align(ZhiwoWeek.dates(),awake,exercise);
    const stats=summary(rows);
    const running=ZhiwoExperiments.all().filter(item=>item.status==='运行中');
    const panels={waketime:sleepCard,fitness:fitnessCard,workorder:workCard};
    return `${brief(rows,stats,running)}
      <div class="cockpit-grid">${modules.filter(module=>panels[module.id]).map(module=>`
        <section class="cockpit-panel" data-module="${module.id}"><div class="cockpit-head"><h2>${ZhiwoIcon(module.id)}${label(module)}</h2>
        <button data-open="${module.landing||module.tab}">进入明细 →</button></div>
        ${panels[module.id](rows,stats)}</section>`).join('')||'<p>从模块装卸台添加监测模块。</p>'}</div>
      ${running.slice(0,1).map(item=>`<button class="monitor-trial" data-open="analysis-lab">${ZhiwoIcon('analysis-lab')}
        <span><small>在跑策略实验　·　${esc(item.metrics.join(' / '))}</small><strong>${esc(item.hypothesis)}</strong></span>
        ${ZhiwoExperiments.progress(item)}<b>进入试验台${running.length>1?` · 另 ${running.length-1} 项`:''} →</b></button>`).join('')||
        '<button class="monitor-trial" data-open="analysis-lab">暂无在跑策略实验　·　进入试验台 →</button>'}`;
  }
  function dashboard({modules,label,heading}) {
    return `${heading('dashboard','01','本机概览','<button data-open="analysis-lab">多维交叉分析 →</button>')}
      <div id="monitorMeters">${meters(modules,label)}</div>`;
  }
  dashboard.mount=root=>{
    const panel=root.querySelector('#monitorMeters');
    if (!panel) return;
    let latest=[];
    const draw=()=>{panel.innerHTML=meters(ZhiwoModules.mounted(),
      module=>ZhiwoShell.original?module.original:module.name,...latest);};
    const stop=ZhiwoWeek.read(root,(...values)=>{latest=values;draw();});
    const unwatch=WorkBoard.watch(draw);
    return ()=>{stop();unwatch();};
  };
  return dashboard;
})();
