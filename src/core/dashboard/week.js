window.ZhiwoWeek = (() => {
  const dates = (end=today(),length=7) => Array.from({length},(_,index)=>
    new Date(Date.parse(end)+(index+1-length)*86400000).toISOString().slice(0,10));
  const enabled = id => ZhiwoModules.mounted().some(module=>module.id===id);
  function imported(data) {
    return {
      waketime:data.cycles.length>0,
      fitness:data.fitness.records.length>0 || data.fitness.trainingNotes.length>0
    };
  }
  const wake=range=>sleepDays(range,D.cycles);
  function weekSummary(report) {
    const dates=(report.days||[]).map(day=>day.date);
    const categories=report.activities.map(item=>({id:item.id,name:item.label.split(' / ')[0]}));
    const categoryMs=Object.fromEntries(report.activities.map(item=>[item.id,item.durationMs]));
    return {dates,total:ZhiwoValue.aggregate([dates[0]],[{wakeDate:dates[0],categories,categoryMs}])[0]};
  }
  function sleepDays(range,cycles,weekly=[]) {
    const days=ZhiwoValue.aggregate(range,cycles,weekly);
    const clocks=new Map();
    const minutes=(stamp,timeZone)=>{
      if (!clocks.has(timeZone)) clocks.set(timeZone,new Intl.DateTimeFormat('en-GB',{timeZone,hour:'2-digit',minute:'2-digit'}));
      const [hour,minute]=clocks.get(timeZone).format(stamp).split(':').map(Number);
      return hour*60+minute;
    };
    const windows=new Map(weekly.map(row=>[row.date,[...(row.sleepWindows||[])]]));
    for (const cycle of cycles) {
      if (!windows.has(cycle.wakeDate)) windows.set(cycle.wakeDate,[]);
      windows.get(cycle.wakeDate).push(cycle);
    }
    for (const day of days) {
      const duration=row=>row.wakeAtMs-row.sleepAtMs || row.summary?.sleepMs || row.sleepMs || 0;
      const main=(windows.get(day.date)||[]).filter(row=>Number.isFinite(row.sleepAtMs))
        .sort((left,right)=>duration(right)-duration(left))[0];
      if (main) {
        day.bedtime=minutes(main.sleepAtMs,main.timeZone);
        day.mainMinutes=duration(main)/60000;
        if (day.mainMinutes>0) day.rise=minutes(main.sleepAtMs+duration(main),main.timeZone);
      }
    }
    return days;
  }
  function muscle(row) {
    const catalog=null;
    const group=row.group || row.muscleGroup || catalog?.find?.(item=>item.name===row.name)?.group || '';
    const patterns=[['肩',/肩|侧平举|推举|三角肌/],['背',/背|划船|下拉|引体/],['腿',/腿|臀|下肢|蹲|硬拉|提踵/],['胸',/胸|卧推|俯卧撑|飞鸟/],['臂',/臂|二头|三头|弯举/],['腹',/腹|核心|平板支撑/]];
    const match=text=>patterns.find(([,pattern])=>pattern.test(text))?.[0];
    return match(group) || match(row.name) || '其他';
  }
  function recovery(hours) {
    if (!Number.isFinite(hours) || hours<0) return {label:'暂无记录',color:'line2'};
    if (hours<48) return {label:'刚练完',color:'rose'};
    return hours<=72 ? {label:'恢复中',color:'orange'} : {label:'已恢复',color:'mint'};
  }
  function workingSets(rows,now=Date.now()) {
    return rows.filter(row=>row.day && !row.skipped && !row.warmup && !row.warmUp).map(row=>{
      const stamp=row.recordedAt ?? row.completedAt ?? row.timestamp;
      const time=typeof stamp==='number'?stamp:Date.parse(stamp);
      const exact=Number.isFinite(time) && time>0;
      return {...row,group:muscle(row),exact,time:exact?time:Date.parse(row.day+'T00:00:00')};
    }).filter(row=>row.time<=now).sort((left,right)=>right.time-left.time);
  }
  function training(range,snapshot,now=Date.now()) {
    const rows = snapshot?.records?.length ? snapshot.records : snapshot?.archive ?? snapshot?.records;
    if (!Array.isArray(rows)) return [];
    const sets=workingSets(rows,now);
    const byDay=new Map(),byGroup=new Map();
    for (const row of sets) {
      if (!byDay.has(row.day)) byDay.set(row.day,[]);
      byDay.get(row.day).push(row);
      if (!byGroup.has(row.group)) byGroup.set(row.group,[]);
      byGroup.get(row.group).push(row);
    }
    const notes=snapshot.trainingNotes ?? snapshot.notes ?? snapshot.mobileArchive?.data?.trainingNotes ?? [];
    const latest=Array.isArray(notes)?notes.filter(note=>note.text?.trim()).reverse().sort((left,right)=>
      (right.day||'').localeCompare(left.day||'') || (right.updatedAt||0)-(left.updatedAt||0))[0]:null;
    return range.map(date=>{
      const entries = byDay.get(date)||[];
      const sessions = new Set(entries.map(row=>row.sessionId || date));
      const energy = entries.map(row=>row.energy ?? row.recovery).filter(Number.isFinite);
      const groups={};
      for (const row of entries) groups[row.group]=(groups[row.group]||0)+1;
      const end=Math.min(now,Date.parse(date+'T23:59:59.999'));
      const muscles=['胸','背','腿','肩','臂','腹'].map(group=>{
        const last=byGroup.get(group)?.find(row=>row.day<=date && row.time<=end);
        const hours=last ? (last.exact?(end-last.time)/3600000:(Date.parse(date)-Date.parse(last.day))/3600000) : null;
        return {group,hours,approximate:last && !last.exact,...recovery(hours)};
      });
      return {date,count:sessions.size,load:entries.length,groups,muscles,note:latest?.text,entries,
        energy:energy.length ? energy.reduce((sum,num)=>sum+num,0)/energy.length : null};
    });
  }
  function paired(awake,exercise,range=dates(),example=false) {
    const {hour} = ZhiwoValue;
    if (example) {
      awake = ZhiwoValue.example(range);
      exercise = range.map((date,index)=>({date,count:[1,2,0,1,2,0,1][index],energy:[7,9,5,8,7,6,6][index]}));
    }
    const events = enabled('workorder') ? ZhiwoWork.output() : [];
    const work = example ? [3,4,1,5,2,0,2] : range.map(date=>events.filter(row=>row.type==='done' && row.completed===date).length);
    const sleep = [], energy = [], recovery = [], output = [];
    range.forEach((date,index)=>{
      const day = awake.find(item=>item.date===date);
      const session = exercise.find(item=>item.date===date);
      if (day?.awake && day.sleep!=null) sleep.push([date,day.values[0]*100/day.awake,day.sleep/hour]);
      if (session?.energy!=null) energy.push([date,session.count,session.energy]);
      if (session && day?.sleep!=null && exercise.some(item=>item.count)) recovery.push([date,session.count,day.sleep/hour]);
      if (day?.awake && work[index]!=null) output.push([date,work[index],day.values[0]/hour]);
    });
    return [
      {title:'作息高价值占比 × 睡眠时长',points:sleep,units:['%','小时']},
      {title:'训练频次 × 精力 / 恢复',points:energy.length?energy:recovery,units:['次',energy.length?'分':'小时'],proxy:!energy.length},
      {title:'工单完成数 × 高价值投入',points:output,units:['项','小时']}
    ];
  }
  function read(root,callback,range=dates()) {
    const wakeDays = enabled('waketime') ? wake(range) : [];
    const fitness=enabled('fitness')?training(range,D.fitness):[];
    let active = true;
    Promise.allSettled([wakeDays,fitness]).then(([awake,exercise])=>{
      if (active && root.isConnected) callback(awake.value || [],exercise.value || []);
    });
    return ()=>{active=false;};
  }
  function align(range,awake,exercise,demo=false) {
    const work=enabled('workorder')?ZhiwoWork.output():null;
    const days=new Map(awake.map(day=>[day.date,day]));
    const sessions=new Map(exercise.map(day=>[day.date,day]));
    const completed=new Map(),pushed=new Map();
    for (const item of work||[]) {
      const counter=item.type==='push'?pushed:completed;
      counter.set(item.completed,(counter.get(item.completed)||0)+1);
    }
    return range.map((date,index)=>{
      const day=days.get(date);
      const gym=sessions.get(date);
      if (demo) {
        const offset=(7-(range.length-index)%7)%7;
        const load=[14,0,12,0,10,0,8][offset];
        const group=['胸','','腿','','背','','肩'][offset];
        return {date,sleep:[6.1,7.8,6.4,8.2,6.5,7.6,6.8][offset],study:[2,4,2.5,5,3,4.5,3.2][offset],
          bedtime:[20,1390,45,1410,30,1380,10][offset],work:[4,2,5,3,6,2,4][offset],
          load,groups:load?{[group]:load}:{},count:load?1:0};
      }
      return {date,sleep:day?.sleep>0?day.sleep/ZhiwoValue.hour:null,bedtime:day?.bedtime,
        study:day?.awake?day.values[0]/ZhiwoValue.hour:null,work:work?(completed.get(date)||0)+(pushed.get(date)||0):null,
        workDone:work?completed.get(date)||0:null,workPush:work?pushed.get(date)||0:null,
        load:gym?.load??null,groups:gym?.groups||{},count:gym?.count??null,muscles:gym?.muscles,note:gym?.note};
    });
  }
  return {dates,enabled,imported,wake,weekSummary,sleepDays,training,read,paired,recovery,align};
})();
