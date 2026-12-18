window.WorkSnapshot = (() => {
  const model=WorkModel, keys=['directions','mainlines','tasks','valueTiers'];
  const collections=read=>Object.fromEntries(keys.map(key=>[key,read(key)]));
  const compare=(left,right)=>left===right?0:left>right?1:-1;
  const sortId=(left,right)=>compare(left.id,right.id);
  const check=condition=>{if (!condition) throw Error('工单数据格式无效，未写入');};
  const id=value=>typeof value==='string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(value);
  const positive=value=>Number.isSafeInteger(value) && value>=1 && value<=9999;
  const date=value=>typeof value==='string' && /^(?!0000)\d{4}-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
  function fields(row,allowed) {
    check(row && typeof row==='object' && !Array.isArray(row) && Object.keys(row).every(key=>allowed.includes(key)));
  }
  function time(value) {
    const number=Number.isSafeInteger(value) && value>=0;
    check(number || typeof value==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value));
    const result=new Date(value);
    check(Number.isFinite(result.getTime()) && result.getUTCFullYear()<=9999);
    const iso=result.toISOString();
    check(number || iso.slice(0,19)===value.slice(0,19));
    return iso;
  }
  function stamp(row,log=false) {
    const createdAt=log?undefined:time(row.createdAt),updatedAt=time(row.updatedAt);
    const deletedAt=row.deletedAt===null?null:time(row.deletedAt);
    check((log || createdAt<=updatedAt) && (!deletedAt || (log || createdAt<=deletedAt) && deletedAt<=updatedAt));
    return log?{updatedAt,deletedAt}:{createdAt,updatedAt,deletedAt};
  }
  function rule(input) {
    if (input===null) return null;
    const {kind,weekdays,everyDays,anchorDate}=input||{};
    if (kind==='weekly') {
      fields(input,['kind','weekdays']);
      check(Array.isArray(weekdays) && weekdays.length && weekdays.every(day=>positive(day) && day<=7) && new Set(weekdays).size===weekdays.length);
      return {kind,weekdays:[...weekdays].sort()};
    }
    if (kind==='interval') {
      fields(input,['kind','everyDays','anchorDate']);
      check(positive(everyDays) && date(anchorDate));
      return {kind,everyDays,anchorDate};
    }
    fields(input,['kind']);
    check(kind==='daily');
    return {kind};
  }
  function unique(rows,convert) {
    check(Array.isArray(rows));
    const ids=new Set();
    return rows.map(row=>{
      check(row && id(row.id) && !ids.has(row.id));
      ids.add(row.id);
      return convert(row);
    }).sort(sortId);
  }
  function ledger(rows,parent,progress=false) {
    return unique(rows,row=>{
      fields(row,['id','date','updatedAt','deletedAt',...(progress?['goal']:[])]);
      const result={id:row.id,date:row.date,...stamp(row,true)};
      check(date(row.date) && result.updatedAt<=parent.updatedAt);
      if ('goal' in row) {
        check(positive(row.goal));
        result.goal=row.goal;
      }
      return result;
    });
  }
  function recount(task) {
    task.progressCount=task.progressLogs.filter(model.live).length;
    if (task.counter) task.counter={...task.counter,count:task.progressCount};
    return task;
  }
  function taskRow(row,base,strict) {
    const {mainlineId,bucket,done}=row;
    const legacy=!('scheduledDate' in row);
    check(id(mainlineId) && ['today','tomorrow','backlog',...(legacy?['afterTomorrow']:['scheduled'])].includes(bucket));
    check(typeof done==='boolean' && done===(row.doneAt!==null));
    const doneAt=done?time(row.doneAt):null;
    check(!done || doneAt>=base.createdAt && doneAt<=base.updatedAt);
    if ('dueDate' in row) check(legacy && date(row.dueDate));
    const scheduledDate=legacy?row.dueDate??(bucket==='backlog'?null:model.shift(model.local(base.createdAt),['today','tomorrow','afterTomorrow'].indexOf(bucket))):row.scheduledDate;
    check(bucket==='backlog'?scheduledDate===null:date(scheduledDate));
    const result={id:row.id,title:row.title,mainlineId,bucket:bucket==='afterTomorrow'?'scheduled':bucket,done,doneAt,...base,
      vaultRef:null,valueTierId:'valueTierId' in row?row.valueTierId:'daily',scheduledDate};
    check(id(result.valueTierId));
    if ('shortLabel' in row) {
      check(typeof row.shortLabel==='string' && [...row.shortLabel].length<=4);
      result.shortLabel=row.shortLabel;
    }
    if ('slot' in row) {
      check([null,'上午','下午','晚上'].includes(row.slot));
      result.slot=row.slot;
    }
    if ('recurrence' in row) {
      result.recurrence=rule(row.recurrence);
      check(!done || !result.recurrence);
    }
    if ('archivedAt' in row) {
      result.archivedAt=row.archivedAt===null?null:time(row.archivedAt);
      check(!result.archivedAt || result.recurrence && result.archivedAt<=base.updatedAt);
    }
    if ('counter' in row) {
      result.counter=null;
      if (row.counter!==null) {
        const {mode,count,target}=row.counter;
        fields(row.counter,['mode','count',...(strict?[]:['logs']),...(mode==='target'?['target']:[])]);
        check(['target','open'].includes(mode) && (count===undefined && !strict || Number.isSafeInteger(count) && count>=0));
        result.counter={mode,count:0};
        if (mode==='target') {
          check(positive(target));
          result.counter.target=target;
        }
      }
    }
    if (strict) check(!legacy && 'progressCount' in row && 'progressLogs' in row && 'completions' in row);
    for (const key of ['completions','progressLogs','occurrenceDone','counterLogs']) if (key in row) check(Array.isArray(row[key]));
    check(!('completions' in row && 'occurrenceDone' in row) && !('progressLogs' in row && 'counterLogs' in row));
    if ('progressCount' in row) check(Number.isSafeInteger(row.progressCount) && row.progressCount>=0);
    result.progressCount=0;
    result.completions=ledger(row.completions??row.occurrenceDone??[],base);
    if (done && !('completions' in row) && !result.completions.length) {
      result.completions.push({id:'legacy-'+Date.parse(doneAt),date:model.local(doneAt),updatedAt:doneAt,deletedAt:null});
    }
    result.progressLogs=ledger(row.progressLogs??row.counterLogs??row.counter?.logs??[],base,true);
    if (row.counter && 'logs' in row.counter) check(JSON.stringify(ledger(row.counter.logs,base,true))===JSON.stringify(result.progressLogs));
    return recount(result);
  }
  function normalize(key,row,strict) {
    const base=stamp(row);
    const common=['id','title',...Object.keys(base)];
    check(typeof row.title==='string' && row.title.trim() && row.title.length<=(key==='valueTiers'?12:120));
    if (key!=='valueTiers') {
      check(row.vaultRef===null || !strict && !('vaultRef' in row));
      common.push('vaultRef');
      if (strict && key!=='directions') check('valueTierId' in row);
    }
    if (key==='tasks') {
      fields(row,[...common,'mainlineId','bucket','done','doneAt','valueTierId','scheduledDate','shortLabel','slot','recurrence','archivedAt',
        'counter','progressCount','completions','progressLogs',...(strict?[]:['dueDate','occurrenceDone','counterLogs'])]);
      return taskRow(row,base,strict);
    }
    check(typeof row.color==='string' && /^#[\da-f]{6}$/i.test(row.color));
    common.push('color');
    const result={id:row.id,title:row.title,color:row.color,...base};
    if (key==='directions') {
      fields(row,[...common,'order','archivedAt']);
      check(Number.isSafeInteger(row.order));
      const archivedAt=row.archivedAt===null?null:time(row.archivedAt);
      check(!archivedAt || archivedAt>=base.createdAt && archivedAt<=base.updatedAt);
      Object.assign(result,{order:row.order,archivedAt,vaultRef:null});
    } else if (key==='mainlines') {
      fields(row,[...common,'directionId','valueTierId','archivedAt']);
      if (strict) check('directionId' in row);
      Object.assign(result,{vaultRef:null,directionId:row.directionId??null,valueTierId:'valueTierId' in row?row.valueTierId:'daily'});
      check((result.directionId===null || id(result.directionId)) && id(result.valueTierId));
      if ('archivedAt' in row) {
        result.archivedAt=row.archivedAt===null?null:time(row.archivedAt);
        check(!result.archivedAt || result.archivedAt<=base.updatedAt);
      }
    } else fields(row,common);
    return result;
  }
  function validate(snapshot,strict=false) {
    fields(snapshot,keys);
    return collections(key=>unique(!strict && ['directions','valueTiers'].includes(key) && !(key in snapshot)?[]:snapshot[key],row=>normalize(key,row,strict)));
  }
  const extract=board=>collections(key=>board[key]);
  const changed=(previous,normalized)=>JSON.stringify(validate(extract(previous),true))!==JSON.stringify(extract(normalized));
  function scalar(row) {
    const {completions,progressLogs,progressCount,...rest}=row;
    if (row.counter) rest.counter={mode:row.counter.mode,target:row.counter.target};
    return JSON.stringify(rest);
  }
  function union(left,right) {
    const rows=new Map(left.map(row=>[row.id,row]));
    for (const row of right) {
      const old=rows.get(row.id);
      if (!old) { rows.set(row.id,row); continue; }
      const order=compare(row.updatedAt,old.updatedAt)||compare(!model.live(row),!model.live(old))||compare(scalar(row),scalar(old));
      const winner={...(order>0?row:old)};
      if (winner.progressLogs) {
        for (const key of ['completions','progressLogs']) winner[key]=union(old[key],row[key]);
        recount(winner);
      }
      rows.set(row.id,winner);
    }
    return [...rows.values()].sort(sortId);
  }
  function merge(local,remote) {
    const left=validate(local),right=validate(remote);
    const result=collections(key=>union(left[key],right[key]));
    const lines=new Set(result.mainlines.map(row=>row.id));
    check(result.tasks.every(task=>lines.has(task.mainlineId)));
    return result;
  }
  function delta(current,confirmed) {
    if (!confirmed) return current;
    return collections(key=>{
      const prior=new Map(confirmed[key].map(row=>[row.id,JSON.stringify(row)]));
      return current[key].filter(row=>JSON.stringify(row)!==prior.get(row.id));
    });
  }
  function restore(board) {
    if (board===undefined) return model.empty();
    fields(board,['version',...keys,'metrics']);
    check(board.version===1);
    const meta=board.metrics;
    fields(meta,['deferrals']);
    const deferrals=meta.deferrals??{};
    check(typeof deferrals==='object' && !Array.isArray(deferrals) &&
      Object.entries(deferrals).every(([key,count])=>id(key) && Number.isSafeInteger(count) && count>=0));
    const data=validate(extract(board),true);
    const lines=new Set(data.mainlines.map(row=>row.id));
    check(data.tasks.every(row=>lines.has(row.mainlineId)));
    return {version:1,...data,metrics:{deferrals}};
  }
  function importPack(board,text) {
    const pack=JSON.parse(text);
    if ('version' in pack) check([1,2,3].includes(pack.version));
    const {version,...snapshot}=pack;
    const merged=merge(extract(board),snapshot);
    merged.valueTiers=union(model.defaults,merged.valueTiers);
    return {...board,...merged};
  }
  return {validate,extract,changed,merge,delta,restore,importPack};
})();
