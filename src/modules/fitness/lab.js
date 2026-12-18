window.ZhiwoFitnessLab = (() => {
  const {stats,weekday,monday}=ZhiwoScale;
  const kg=set=>set.load*(/^lbs?$/i.test(set.massUnit)?0.45359237:1);
  const usable=set=>Number.isFinite(set.load) && set.load>0 && Number.isFinite(set.reps) && set.reps>0;
  const epley=set=>usable(set)?kg(set)*(1+set.reps/30):null;
  function movements(rows) {
    const names=new Map();
    for (const row of rows) for (const set of row.entries) {
      if (!set.name) continue;
      if (!names.has(set.name)) names.set(set.name,{name:set.name,sessions:new Set(),sets:0,weighted:false});
      const item=names.get(set.name);
      item.sessions.add(row.date+'/'+(set.sessionId||''));
      item.sets++;
      if (usable(set)) item.weighted=true;
    }
    return [...names.values()].sort((left,right)=>right.sessions.size-left.sessions.size || right.sets-left.sets);
  }
  function performance(bucket,name,metric) {
    const sessions=new Map();
    for (const row of bucket.rows) for (const set of row.entries) {
      if (set.name!==name || !usable(set)) continue;
      const key=row.date+'/'+(set.sessionId||'');
      const previous=sessions.get(key)||0;
      sessions.set(key,metric==='volume'?previous+kg(set)*set.reps:Math.max(previous,epley(set)));
    }
    return stats([...sessions.values()]);
  }
  function strength(model,state) {
    const actions=movements(model.rows);
    const current=actions.find(item=>item.name===state.name)||actions.find(item=>item.weighted)||actions[0];
    if (!current) return '<section class="cockpit-panel"><h2>核心动作负荷</h2><p class="lab-empty">当前范围暂无动作记录。</p></section>';
    const scores=model.buckets.map(bucket=>performance(bucket,current.name,state.metric));
    const latest=scores.filter(Boolean).at(-1);
    const volume=state.metric==='volume';
    const title=volume?'单次有效容量':'估算 1RM';
    const format=value=>value.toFixed(1);
    const tip=(bucket,index)=>{
      const result=scores[index];
      return !result?'未记录该动作':`${title} ${format(result.mean)} kg · ${result.count} 次`+
        (result.count>1?` · ${format(result.min)}–${format(result.max)} kg${volume?` · 合计 ${format(result.sum)} kg`:''}`:'');
    };
    return `<section class="cockpit-panel strength"><header class="lab-head"><h2>核心动作负荷</h2>
      <select aria-label="核心动作" id="labMovement">${actions.map(item=>`<option value="${esc(item.name)}" ${item===current?'selected':''}>${esc(item.name)} · ${item.sessions.size} 次</option>`).join('')}</select>
      <span class="point-info">${latest?`最近有记录时段 · ${format(latest.mean)} kg`:'缺少负重或次数'}</span>
      <span>${volume?'每次 Σ 重量 × 次数':'Epley · 每次取最高值'} · 按场次平均</span>
      <button data-metric="rm" aria-pressed="${!volume}">估算 1RM</button><button data-metric="volume" aria-pressed="${volume}">有效容量</button></header>
      ${latest?ZhiwoScale.trend(model,[{values:scores.map(score=>score?.mean),color:'var(--trace)',unit:'',connect:true}],
        title+'（kg）',tip,1120):'<p class="lab-empty">该动作暂无可计算的负重与次数，请切换动作。</p>'}</section>`;
  }
  function recovery(model) {
    const parts=model.muscles||[];
    return `<section class="cockpit-panel"><header class="lab-head"><h2>肌群恢复</h2>按距上次训练的时间估算 · 当前</header>
      <div class="lab-body">${ZhiwoGraphics.anatomy(parts)}<div>${['胸','背','腿','肩','臂','腹'].map(group=>{
        const part=parts.find(item=>item.group===group);
        return `<div><b>${group}</b><span style="color:var(--${part?.color||'muted'})">● ${part?.label||'暂无记录'}</span>
          <small>${part?.hours!=null?`${part.approximate?'约':''}${Math.floor(part.hours)} h`:'—'}</small></div>`;
      }).join('')}</div></div></section>`;
  }
  function capacity(model) {
    const parts=ZhiwoAdvisor.volumes(model.rows);
    const max=Math.max(25,...parts.map(item=>Math.ceil(item.weekly/5)*5));
    const width=value=>value*100/max+'%';
    const recorded=model.rows.some(row=>row.load>0);
    return `<section class="cockpit-panel"><header class="lab-head"><h2>部位周均有效组</h2><span class="lab-green">▧ 增肌参考区　10–20 组 / 周</span></header>
      <div class="capacity" style="--zone:${width(10)}">${parts.map(({group,weekly,sets})=>{
        const color=weekly<10?'orange':weekly>20?'rose':'trace';
        return `<div title="${group}部 · 共 ${sets} 组 / ${model.rows.length} 天"><b>${group}</b>
          <div><i style="width:${width(weekly)};background:var(--${color})"></i></div>
          <strong>${recorded?weekly.toFixed(1):'—'}</strong><span style="color:var(--${color})">${!recorded?'暂无记录':weekly<10?'低于参考':weekly>20?'高于参考':'参考区内'}</span></div>`;
      }).join('')}<div class="capacity-axis"><div>${(max>100?[0,max]:[0,10,20,max]).map(value=>`<span style="left:${width(value)}">${value}</span>`).join('')}</div></div></div></section>`;
  }
  function heatmap(model) {
    const months=model.unit==='月';
    const columns=new Map();
    for (const bucket of model.buckets) for (const row of bucket.rows) {
      const key=months?bucket.id:monday(row.date);
      if (!columns.has(key)) columns.set(key,Array.from({length:7},()=>[]));
      columns.get(key)[weekday(row.date)].push(row);
    }
    const samples=[...columns.values()].map(column=>column.map(days=>stats(days.map(day=>day.load))));
    const peak=Math.max(1,...samples.flat().map(item=>item?.sum||0));
    const interval=Math.max(3,Math.ceil(columns.size/6));
    const cells=[...columns.entries()].map(([date,column],index)=>{
      const left=index*15+28;
      const tick=months?date.slice(2).replace('-','/'):date.slice(5).replace('-','/');
      return `${index%interval?'':`<text x="${left}" y="119">${tick}</text>`}`+column.map((days,offset)=>{
        const load=samples[index][offset]?.sum;
        if (load==null) return '';
        const period=days.length===1?days[0].date:`${days[0].date} — ${days.at(-1).date} 周${'一二三四五六日'[offset]}`;
        return `<rect x="${left}" y="${offset*15+1}" width="12" height="12" rx="2" fill="var(--${load?'trace':'line'})" opacity="${load?0.26+.74*load/peak:1}"><title>${period} · ${load} 组</title></rect>`;
      }).join('');
    }).join('');
    const totals=stats(model.rows.map(row=>row.count));
    return `<section class="cockpit-panel heat-card"><header class="lab-head"><h2>训练频次</h2>
      ${months?'按月段与星期合计':'按自然周排列'} · 有效组数　少 <span class="heat-key">${[.25,.5,.75,1].map(value=>`<i style="opacity:${value}"></i>`).join('')}</span> 多</header>
      <div><svg class="heat-map" viewBox="0 0 ${Math.max(140,columns.size*15+60)} 124" role="img" aria-label="训练频次热力方阵">
        ${[0,2,4,6].map(index=>`<text x="0" y="${index*15+11}">周${'一二三四五六日'[index]}</text>`).join('')}${cells}</svg>
      <aside><strong>${totals?.sum??'—'} 次</strong>训练 ${model.rows.filter(row=>row.load>0).length} 天<br>共 ${stats(model.rows.map(row=>row.load))?.sum??'—'} 组</aside></div></section>`;
  }
  function memos(notes) {
    return `<section class="cockpit-panel lab-notes"><header class="lab-head"><h2>手机随手记</h2>最近导入 · ${notes.length} 条</header>
      ${notes.map(note=>`<div data-verbatim title="${esc(note.text)}"><small>${esc(note.day?.slice(5))}</small><span>${esc(note.text)}</span></div>`).join('')||'<p class="lab-empty">暂无导入便签。</p>'}</section>`;
  }
  function mount(root) {
    const panel=root.querySelector('#fitnessLab');
    const state={name:'',metric:'rm'};
    const history=ZhiwoHistory.mount(root,'fitness',(model,result,demo)=>{
      panel.querySelector('.lab-content').innerHTML=`<div class="fitness-grid">${recovery(model)}${capacity(model)}</div>
        ${strength(model,state)}<div class="fitness-grid rhythm-grid">${heatmap(model)}${memos(model.notes)}</div>
        ${ZhiwoAdvisor.render(result,'fitness',demo)}`;
    });
    panel.onchange=event=>{
      if (event.target.id==='labMovement') {
        state.name=event.target.value;
        history.refresh();
      }
    };
    panel.onclick=event=>{
      if (event.target.dataset.metric) {
        state.metric=event.target.dataset.metric;
        history.refresh();
      }
    };
    return history.stop;
  }
  return {mount,movements,performance,epley,heatmap};
})();
