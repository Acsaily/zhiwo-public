window.ZhiwoAdvisor = (() => {
  const mean=values=>values.reduce((sum,value)=>sum+value,0)/values.length;
  function rhythm(rows) {
    const times=rows.map(row=>row.bedtime).filter(Number.isFinite).map(value=>value<720?value+1440:value);
    if (!times.length) return {count:0};
    const center=mean(times);
    const minutes=Math.round(center)%1440;
    return {count:times.length,range:Math.max(...times)-Math.min(...times),
      deviation:Math.round(mean(times.map(value=>Math.abs(value-center)))),
      clock:[Math.floor(minutes/60),minutes%60].map(value=>String(value).padStart(2,'0')).join(':')};
  }
  function volumes(rows) {
    return ['胸','背','腿','肩'].map(group=>{
      const sets=rows.reduce((sum,row)=>sum+(row.groups?.[group]||0),0);
      return {group,sets,weekly:rows.length?sets*7/rows.length:0};
    });
  }
  function diagnose(rows,muscles=rows.at(-1)?.muscles) {
    const cards=[],hints=[];
    function eligible(label,count) {
      if (count>=3) return true;
      hints.push(`${label}当前仅 ${count} 天记录，建议补齐至 5 天再做规律诊断。`);
      return false;
    }
    function propose(scope,id,title,signal,basis,caution,action,purpose,expected,metrics,days=7) {
      const experiment={hypothesis:`${action} 预期${expected}`,purpose,expected,days,metrics};
      cards.push({scope,id,title,signal,basis,caution,action,experiment});
    }
    const rhythmStats=rhythm(rows);
    const sleep=rows.filter(row=>row.sleep>0);
    if (eligible('入睡时间',rhythmStats.count) && rhythmStats.range>60) {
      propose('waketime','rhythm','缩小入睡时间波动',`${rhythmStats.count} 晚入睡极差 ${rhythmStats.range} min，平均偏差 ±${rhythmStats.deviation} min。`,
        '睡眠双过程模型中，睡眠压力和昼夜节律共同影响入睡。','轮班、光照和压力均未控制。',
        `连续 7 天在 ${rhythmStats.clock} 前 30 分钟开始收尾，记录入睡时间。`,
        '观察作息是否更稳定。','入睡平均偏差不超过 30 分钟。',['入睡偏差','睡眠均值']);
    }
    if (eligible('睡眠',sleep.length)) {
      const average=mean(sleep.map(row=>row.sleep));
      const short=sleep.filter(row=>row.sleep<7);
      propose('waketime','sleep','对照睡眠与晨间清醒度',`${sleep.length} 晚均值 ${average.toFixed(1)} h，${short.length} 晚短于 7 h。`,
        '睡眠时间可能影响次晨的持续注意力。','午睡和咖啡因可能影响感受，7 h 仅作分组线。',
        short.length?'连续 7 晚提前 30 分钟结束工作，晨起记录清醒度。':'连续 7 天保持现有作息，晨起按 1–5 分记录清醒度。',
        '对照休息时长与晨间感受。','至少 5 天晨起清醒度达到 4 分。',['睡眠均值','晨起清醒度']);
    }
    const training=rows.filter(row=>row.load>0);
    if (eligible('训练',training.length)) {
      const target=muscles?.filter(item=>Number.isFinite(item.hours) && item.hours<48).sort((left,right)=>left.hours-right.hours)[0];
      const part=target?`${target.group}部`:'同一部位';
      const signal=target?`${part}距上次训练约 ${Math.floor(target.hours)} h，未满 48 h。`:
        `${training.length} 天共 ${training.reduce((sum,row)=>sum+row.load,0)} 组，可对照训练间隔。`;
      propose('fitness','recovery',target?`${part}留出恢复间隔`:'核对同部位训练间隔',signal,
        '同部位密集训练可能影响下次的动作质量。','强度、饮食和酸痛未计入，间隔只作估算。',
        `未来 7 天将${part}高强度训练错开 48 h，记录酸痛。`,
        '检查同部位连续负荷。','同部位高强度间隔不足 48 h 的次数为 0。',['训练频次','同部位间隔','酸痛记录']);
      const capacity=volumes(rows);
      const low=capacity.slice().sort((left,right)=>left.weekly-right.weekly)[0];
      if (rows.length>=7 && capacity.some(item=>item.sets) && low.weekly<10) {
        propose('fitness','volume',`复核${low.group}部周容量`,`${low.group}部平均 ${low.weekly.toFixed(1)} 组/周，低于 10–20 组参考区。`,
          '周有效组数反映同一部位累积的训练量。','漏记、复合动作和减量周都会影响估算。',
          `下周核对${low.group}部课表，逐次标记热身组与正式组。`,
          '核对计划与实际训练量。','连续 7 天完成有效组核对。',['训练频次','周有效组数']);
      }
    }
    const paired=rows.filter(row=>Number.isFinite(row.work) && Number.isFinite(row.study));
    const high=paired.filter(row=>row.study>=3.5),low=paired.filter(row=>row.study<3.5);
    const output=group=>mean(group.map(row=>row.workDone??row.work));
    if (high.length>=3 && low.length>=3 && paired.filter(row=>(row.workDone??row.work)>0).length>=3 && Math.abs(output(high)-output(low))>=.75) {
      propose('cross','focus',`高价值投入较多时，完工数${output(high)>output(low)?'较高':'偏低'}`,
        `以 3.5 h 分组，高投入 ${high.length} 天日均完工 ${output(high).toFixed(1)} 项，较低投入 ${low.length} 天为 ${output(low).toFixed(1)} 项。`,
        '长任务可能跨天交付，投入与完工未必同时发生。','任务难度与漏记均可能影响差异，相关不代表因果。',
        '连续 7 天先做 45 分钟单项工单，收工时记下交付进度。',
        '对照专注投入与交付。','至少 5 天完成一项预定交付。',['高价值时长','工单完成数']);
    }
    const route=scope=>cards.filter(card=>card.scope===scope);
    return {cards,hints,waketime:route('waketime'),fitness:route('fitness'),cross:route('cross')};
  }
  const labels={waketime:'作息',fitness:'训练',workorder:'工单',cross:'跨系统'};
  function render(result,scope,demo) {
    const cards=result[scope];
    if (!cards.length) {
      const hint=result.hints.find(text=>text.startsWith(scope==='fitness'?'训练':'睡眠'));
      return hint?`<p class="sample-hints">${esc(hint)}</p>`:'';
    }
    return `<div class="lab-advice ${scope}"><div class="advice-grid">${cards.map((card,index)=>`<article class="cockpit-panel" data-rule="${card.id}" style="--tone:var(--${scope==='fitness'?'orange':scope==='cross'?'trace':'accent'})">
      <header><h3>${labels[scope]}${scope==='cross'?'耦合洞察':'微调'}　${esc(card.title)}</h3>
      ${scope==='fitness'?'<button data-open="fitness-manual">查表手册</button>':''}<button data-advice="${index}" title="${demo?'隔离示例 · 仅预览':'确认后才开始'}">送入策略试验台 →</button></header>
      <div>${[['信号',card.signal],['机理',card.basis],['混淆提醒',card.caution],['行动',card.action]].map(([label,text])=>`<p><b>${label}</b>${esc(text)}</p>`).join('')}</div>
    </article>`).join('')}</div></div>`;
  }
  function pool(cards) {
    return `<details class="lab-pool"><summary>可立项提案池（单模块 + 跨系统，共 ${cards.length} 条）</summary>
      <div>${cards.map(card=>`<button data-pool-id="${card.id}"><b>${labels[card.scope]}</b>${esc(card.title)}<span>${esc(card.signal)}</span>立项 →</button>`).join('')||'暂无可立项的信号'}</div></details>`;
  }
  return {diagnose,render,pool,rhythm,volumes};
})();
