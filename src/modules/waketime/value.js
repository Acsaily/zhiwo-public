window.ZhiwoValue = (() => {
  const names = ['高价值产出','成长充电','日常事务','娱乐放松','空白低效'];
  const colors = ['var(--accent)','var(--trace)','#9293f9','#f6b85c','#e68099'];
  const hour = 3600000;
  const duration = ms => {
    const minutes = Math.round(ms/60000);
    return `${Math.floor(minutes/60)} 小时 ${minutes%60} 分`;
  };
  const percent = (part,total) => total ? (part*100/total).toFixed(1)+'%' : '—';
  const blank = date => ({date,awake:0,sleep:null,values:names.map(()=>0),details:names.map(()=>new Map())});
  function tier(key,label) {
    const match = names.indexOf(key);
    if (match >= 0) return match;
    const ids = ['high','growth','necessary','leisure','low'];
    if (ids.includes(key)) return ids.indexOf(key);
    if (/study|learning|成长|学习|阅读|提升|充电|训练/.test(label)) return 1;
    if (/work|工作|产出|专注|创作|开发/.test(label)) return 0;
    if (/daily|日常|事务|通勤|家务|用餐|必要/.test(label)) return 2;
    if (/game|娱乐|游戏|放松|休闲/.test(label)) return 3;
    return 4;
  }
  function add(day,index,label,ms) {
    if (!Number.isFinite(ms) || ms <= 0) return;
    day.awake += ms;
    day.values[index] += ms;
    const details = day.details[index];
    details.set(label,(details.get(label)||0)+ms);
  }
  function aggregate(dates,cycles,weekly=[]) {
    const byDate=new Map();
    for (const row of cycles) {
      if (!byDate.has(row.wakeDate)) byDate.set(row.wakeDate,[]);
      byDate.get(row.wakeDate).push(row);
    }
    const reports=new Map(weekly.filter(row=>row.cycleCount!==0).map(row=>[row.date,row]));
    return dates.map(date=>{
      const day = blank(date);
      const report=reports.get(date);
      const matches=byDate.get(date)||[];
      if (report && !matches.length) matches.push(report);
      for (const row of matches) {
        const summary = row.summary || row;
        const categories = row.categories || [];
        const entries = summary.categoryMs || summary.valueTierMs || summary.tierMs;
        const before = day.awake;
        for (const [key,ms] of Object.entries(entries || {})) {
          const category = categories.find(item=>item.id===key);
          const root = categories.find(item=>item.id===category?.parentId) || category;
          const explicit = category?.valueTierId || root?.valueTierId;
          if (['sleep','recovery','睡眠恢复'].includes(root?.id || key)) continue;
          const label = root?.name || ({work:'工作',study:'学习',daily:'日常',unclassified:'未分类'})[key] || key;
          const index = tier(explicit || root?.id || key,`${root?.id || key} ${label}`);
          add(day,index,label,ms);
        }
        if (entries) add(day,4,'未分类',summary.awakeMs-(day.awake-before));
        if (Number.isFinite(summary.sleepMs)) day.sleep = (day.sleep || 0)+summary.sleepMs;
      }
      if (Number.isFinite(report?.mainSleepMs)) day.sleep = report.mainSleepMs+(report.napMs||0);
      return day;
    });
  }
  function totals(days) {
    const total = blank('');
    for (const day of days) {
      if (day.sleep!==null) total.sleep=(total.sleep||0)+day.sleep;
      day.details.forEach((group,index)=>group.forEach((ms,label)=>add(total,index,label,ms)));
    }
    return total;
  }
  function example(dates) {
    const hours = [[4,2,6,3,1],[5,2,5,2,1.5],[3,3,5,3,2],[6,2,4,2,1],[4.5,2,6,2,2],[2,4,5,3,1],[3.5,3,4,3,2]];
    return aggregate(dates,dates.map((wakeDate,index)=>{
      const [high,growth,daily,leisure,low] = hours[index%7];
      return {wakeDate,sleepMs:(24-high-growth-daily-leisure-low)*hour,categoryMs:{
        专注工作:(high-1)*hour,创作:hour,阅读:growth*hour,日常事务:daily*hour,娱乐放松:leisure*hour,空白低效:low*hour
      }};
    }));
  }
  function stack(day,selected) {
    let position = 0;
    return `<svg class="monitor-stack" viewBox="0 0 100 8" preserveAspectRatio="none" role="img" aria-label="清醒时间构成">${day.values.map((ms,index)=>{
      const width = day.awake ? ms*100/day.awake : 0;
      const start = position;
      position += width;
      return `<rect x="${start}" width="${width}" height="8" fill="${colors[index]}" opacity="${selected==null || selected===index ? 1 : .52}" data-tier="${index}"><title>${names[index]} · ${duration(ms)}</title></rect>`;
    }).join('')}</svg>`;
  }
  function chart(days,index,model=ZhiwoScale.scale(days)) {
    const samples=model.buckets.map(bucket=>{
      const entries=bucket.rows.map(row=>row.wake||row).filter(day=>day.awake);
      return {time:ZhiwoScale.stats(entries.map(day=>day.values[index])),
        share:ZhiwoScale.stats(entries.map(day=>100*day.values[index]/day.awake))};
    });
    return ZhiwoScale.trend(model,[
      {values:samples.map(row=>row.time?row.time.mean/hour:null),unit:'h',color:colors[index]},
      {values:samples.map(row=>row.share?.mean),unit:'%',color:'var(--ink2)',dash:'6 4',limit:100}
    ],'每日投入时长与占比',(bucket,offset)=>{
      const {time,share}=samples[offset];
      if (!time) return '无记录';
      return `${duration(time.mean)} · ${share.mean.toFixed(1)}%`+(model.unit==='日'?'':` · ${duration(time.min)}–${duration(time.max)} · 共 ${duration(time.sum)}`);
    });
  }
  return {aggregate,totals,example,names,colors,duration,percent,stack,chart,hour};
})();
