window.ZhiwoSleepLab = (() => {
  const {stats,curve,plot}=ZhiwoScale;
  const {totals,stack,names,colors,duration,percent,hour}=ZhiwoValue;
  function clock(value) {
    const minutes=Math.round(value)%1440;
    return [Math.floor(minutes/60),minutes%60].map(part=>String(part).padStart(2,'0')).join(':');
  }
  function windowStats(days) {
    const nights=days.filter(day=>Number.isFinite(day.bedtime) && Number.isFinite(day.rise) && day.mainMinutes>0);
    if (!nights.length) return null;
    const start=nights.map(day=>day.bedtime<720?day.bedtime+1440:day.bedtime);
    const end=nights.map((day,index)=>day.rise+1440*Math.round((start[index]+day.mainMinutes-day.rise)/1440));
    return {start:stats(start),end:stats(end),minutes:stats(nights.map(day=>day.mainMinutes))};
  }
  function ribbon(model) {
    const bands=model.buckets.map(bucket=>windowStats(bucket.rows.map(row=>row.wake)));
    const valid=bands.filter(Boolean);
    if (!valid.length) return '<p class="lab-empty">暂无入睡与起床时刻，等待导入主睡眠记录。</p>';
    const first=Math.floor(Math.min(1200,...valid.map(band=>band.start.min))/240)*240;
    const last=Math.ceil(Math.max(2160,...valid.map(band=>band.end.max))/240)*240;
    return plot(model,{width:1120,height:162,title:'跨午夜入睡与起床节律',left:56,right:26,
      tip(bucket,index) {
        const band=bands[index];
        if (!band) return '缺少时刻';
        const range=field=>`${clock(field.min)}–${clock(field.max)}`;
        const envelope=model.unit==='日'?'':` · ${band.start.count} 晚均值 · 入睡 ${range(band.start)} · 起床 ${range(band.end)}`;
        return `入睡 ${clock(band.start.mean)} · 起床 ${clock(band.end.mean)} · ${duration(band.minutes.mean*60000)}${envelope}`;
      },
      draw({left,end,bottom,step,center}) {
        const level=minute=>12+(bottom-12)*(minute-first)/(last-first);
        const axis=Array.from({length:1+(last-first)/240},(_,index)=>{
          const minute=first+index*240;
          return `<text x="4" y="${level(minute)+4}">${clock(minute)}</text><path d="M${left} ${level(minute)}H${end}" stroke="var(--line)"/>`;
        }).join('');
        const bars=bands.map((band,index)=>{
          if (!band) return '';
          const bar=(start,stop,width,fill,opacity)=>`<rect x="${center(index)-step*width/2}" width="${step*width}" y="${level(start)}" height="${Math.max(1,level(stop)-level(start))}" rx="5" fill="${fill}" opacity="${opacity}"/>`;
          return (model.unit==='日'?'':bar(band.start.min,band.end.max,.76,'var(--accent)',.2))+
            bar(band.start.mean,band.end.mean,.57,'url(#nightBand)',1);
        }).join('');
        const lines=['start','end'].map((key,index)=>{
          const values=bands.map(band=>band?.[key].mean);
          const points=model.rolling?values.map((value,offset)=>offset<6?null:stats(values.slice(offset-6,offset+1))?.mean):values;
          return curve(points,center,level,index?'var(--trace)':'var(--accent)',{dots:!model.rolling,dash:model.rolling?'4 3':''});
        }).join('');
        return `<defs><linearGradient id="nightBand" x2="0" y2="1"><stop stop-color="var(--accent)" stop-opacity=".85"/><stop offset="1" stop-color="var(--trace)" stop-opacity=".32"/></linearGradient></defs>
          ${axis}${bars}<path d="M${left} ${level(1410)}H${end}" stroke="var(--orange)" stroke-dasharray="5 5"/>${lines}`;
      }});
  }
  function panel(model,selected) {
    const days=model.rows.map(row=>row.wake);
    const total=totals(model.summary?[...days,model.summary]:days);
    const sleep=stats(days.map(day=>day.sleep));
    const details=[...total.details[selected]].sort((left,right)=>right[1]-left[1]);
    const mean=model.unit==='日'?'':'日均';
    return `<section class="cockpit-panel sleep-lab"><header class="lab-head"><h2>入睡与起床节律</h2>
      <span class="point-info">${sleep?`平均睡眠 ${duration(sleep.mean)} · 共 ${duration(sleep.sum)}`:''}</span>
      <span class="lab-key">━ 入睡</span><span class="lab-green">━ 起床</span><span class="lab-amber">┄ 23:30 参考</span>
      ${mean?'浅色为最早至最晚，深色为均值':''}</header>${ribbon(model)}</section>
      <section class="cockpit-panel value-lab"><header class="lab-head"><h2>五档价值构成</h2>
      <span class="point-info">按清醒时长加权 · 选择一档查看大类</span>总清醒时间 <strong>${total.awake?duration(total.awake):'—'}</strong></header>
      ${total.awake?`${stack(total,selected)}
      <div class="wake-tiers">${names.map((name,index)=>`<button data-tier="${index}" aria-pressed="${index===selected}" style="--tier:${colors[index]}"><span>${name}</span>
        <b>${percent(total.values[index],total.awake)}</b><small>${duration(total.values[index])}</small></button>`).join('')}</div>
      <div class="wake-detail"><div><h3>${names[selected]} · 大类占比</h3><div class="tier-list">
        ${details.map(([label,ms])=>`<div><span>${esc(label)}</span><small>${duration(ms)}</small><b>${percent(ms,total.values[selected])}</b></div>`).join('')||'该档暂无记录'}</div></div>
        <div><div class="lab-head"><h3>${mean}投入与每日占比</h3><span style="color:${colors[selected]}">━ 时长</span>┄ 占比</div>
        ${model.summary?'<p class="lab-empty">仅有周报汇总，等待每日分类明细。</p>':ZhiwoValue.chart(days,selected,model)}</div></div>`:'<p class="lab-empty">暂无清醒分类明细，可切换到隔离示例视图。</p>'}</section>`;
  }
  return {windowStats,ribbon,panel};
})();
ZhiwoModules.register({
  id:'waketime', slot:'01', name:'作息监测', original:'时间记录', tab:'wake-value',
  detail:'清醒时光、睡眠与时间分配',
  render(tab) {
    return `<section id="wakeValue" class="sensor-lab"><div class="zw-heading"><div><h1>作息分析台</h1><small class="scale-badge">读取记录中</small></div>${ZhiwoScale.controls(14)}</div><div class="lab-content"></div></section>`;
  },
  mount(root) {
    const panel = root.querySelector('#wakeValue');
    if (!panel) return;
    let selected=0;
    const history=ZhiwoHistory.mount(root,'waketime',(model,result,demo)=>{
      panel.querySelector('.lab-content').innerHTML=ZhiwoSleepLab.panel(model,selected)+ZhiwoAdvisor.render(result,'waketime',demo);
    });
    panel.onclick=event=>{
      const control=event.target.closest('[data-tier]');
      if (control) {
        selected=Number(control.dataset.tier);
        history.refresh();
      }
    };
    return history.stop;
  },
});
