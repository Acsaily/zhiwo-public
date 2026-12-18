window.Offline = (() => {
  function check(valid) {
    if (!valid) throw Error('文件格式或记录有误，未修改本机数据');
  }
  function day(value) {
    check(typeof value === 'string' && /^(19|20)\d\d-\d\d-\d\d$/.test(value) &&
      Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value);
    return value;
  }
  function label(value) {
    check(typeof value === 'string' && value.trim() && value.length <= 5000);
    return value;
  }
  function duration(value) {
    check(Number.isFinite(value) && value >= 0);
    return value;
  }
  function cycle(row) {
    const {cycleId,wakeDate,sleepAtMs,wakeAtMs,timeZone,sleepMs,awakeMs,categoryMs,categories} = row;
    check(Number.isFinite(sleepAtMs) && Number.isFinite(wakeAtMs) && sleepAtMs < wakeAtMs);
    new Intl.DateTimeFormat('en', {timeZone}).format(wakeAtMs);
    return {cycleId:label(cycleId),wakeDate:day(wakeDate),sleepAtMs,wakeAtMs,timeZone,
      sleepMs:duration(sleepMs),awakeMs:duration(awakeMs),
      categoryMs:Object.fromEntries(Object.entries(categoryMs).map(([key,value])=>[label(key),duration(value)])),
      categories:categories.map(({id,name,parentId,valueTierId})=>({
        id:label(id),name:label(name),parentId:parentId && label(parentId),valueTierId:valueTierId && label(valueTierId)
      }))};
  }
  function wake(pack) {
    const summaries = new Map(pack.cycleSummaries.map(row=>[row.cycleId,row]));
    const dates = new Map((pack.trend || []).map(row=>[row.id,row.wakeDate]));
    const rows = pack.cycles.map(row=>{
      const totals = summaries.get(row.id);
      check(!!totals);
      const wakeDate = dates.get(row.id) ?? new Intl.DateTimeFormat('sv-SE',{timeZone:row.timeZone}).format(row.wakeAtMs);
      return cycle({...row,wakeDate,cycleId:row.id,categoryMs:totals.categoryMs,categories:pack.settings.categories,
        sleepMs:totals.totalSleepMs,awakeMs:totals.awakeMs});
    });
    check(new Set(rows.map(row=>row.cycleId)).size === rows.length);
    return rows;
  }
  function fitness({records,trainingNotes=[]}) {
    return {
      records:records.map(row=>{
        const {id,name,group,load,reps,massUnit,recordedAt} = row;
        return {day:day(row.day),name:label(name),id:label(id),group:group && label(group),
          load:load == null ? null : duration(load),reps:reps == null ? null : duration(reps),
          massUnit:massUnit && label(massUnit),recordedAt:Number.isFinite(recordedAt) ? recordedAt : Date.parse(recordedAt) || undefined};
      }),
      trainingNotes:trainingNotes.filter(note=>note.text?.trim()).map(note=>({
        day:day(note.day),text:label(note.text),updatedAt:Number.isFinite(note.updatedAt) ? note.updatedAt : Date.parse(note.updatedAt) || 0
      }))
    };
  }
  function training(pack) {
    check(pack.version === 1 && pack.data.sessions && !Array.isArray(pack.data.sessions));
    const records = Object.entries(pack.data.sessions).flatMap(([date,session])=>{
      day(date);
      return session.logs.map((row,index)=>({...row,day:date,id:`${date}:${index}`}))
        .filter(row=>!row.skip && !row.warmup && !row.warmUp);
    });
    return fitness({records,trainingNotes:pack.data.trainingNotes});
  }
  const blank = ()=>({workorderBoard:WorkModel.empty(),cycles:[],fitness:fitness({records:[]}),strategyExperiments:[]});
  function restore(data) {
    const strategyExperiments = data.strategyExperiments.map(item=>{
      check(typeof item.id === 'string' && /^[\w-]{1,128}$/.test(item.id));
      return {status:'草稿',...ZhiwoExperiments.parse(JSON.stringify(item)),id:item.id};
    });
    return {workorderBoard:WorkSnapshot.restore(data.workorderBoard),cycles:data.cycles.map(cycle),
      fitness:fitness(data.fitness),strategyExperiments};
  }
  function preview(data,pack) {
    if (pack.format === 'zhiwo-offline-v1') {
      check(pack.data.workorderBoard);
      return {next:restore(pack.data),description:'用桌面备份替换全部本机记录',tab:'dashboard'};
    }
    if (pack.format === 'fitness-mobile') {
      const next = training(pack);
      check(next.records.length || next.trainingNotes.length);
      return {next:{...data,fitness:next},description:`用 ${next.records.length} 组训练替换本机训练记录`,tab:'fitness-lab'};
    }
    if (Array.isArray(pack.cycles)) {
      const incoming = wake(pack);
      check(incoming.length);
      const merged = new Map([...data.cycles,...incoming].map(row=>[row.cycleId,row]));
      return {next:{...data,cycles:[...merged.values()]},description:`合并 ${incoming.length} 个作息周期，同编号以文件为准`,tab:'wake-value'};
    }
    const board = WorkSnapshot.restore(WorkSnapshot.importPack(data.workorderBoard,JSON.stringify(pack)));
    return {next:{...data,workorderBoard:board},description:`合并手机工单，合并后有 ${board.tasks.filter(WorkModel.active).length} 项`,tab:'work-board'};
  }
  return {blank,restore,preview};
})();
