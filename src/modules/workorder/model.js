window.WorkModel = (() => {
  const epoch='1970-01-01T00:00:00.000Z';
  const defaults=[['high','高价值','#55d6ff'],['growth','成长积累','#b29aff'],['daily','日常维持','#4ddab2'],['leisure','轻松低耗','#ffb674']]
    .map(([id,title,color])=>({id,title,color,createdAt:epoch,updatedAt:epoch,deletedAt:null}));
  const inbox={...defaults[2],id:'inbox',title:'临时杂项',directionId:null,valueTierId:'daily',vaultRef:null,archivedAt:null};
  const empty=()=>({version:1,directions:[],mainlines:[{...inbox}],tasks:[],valueTiers:defaults.map(row=>({...row})),metrics:{deferrals:{}}});
  const live=row=>row.deletedAt===null;
  const active=row=>live(row) && row.archivedAt==null;
  const millis=value=>typeof value==='number'?value:Date.parse(value);
  const local=value=>new Date(millis(value)).toLocaleDateString('sv-SE');
  const shift=(date,days)=>new Date(Date.parse(date)+days*86400000).toISOString().slice(0,10);
  const gap=(start,end)=>(Date.parse(end)-Date.parse(start))/86400000;
  const bucket=(date,day)=>!date?'backlog':date<=day?'today':date===shift(day,1)?'tomorrow':'scheduled';
  const iso=time=>new Date(time).toISOString();
  const uid=()=>crypto.randomUUID();
  function directions(board) {
    return board.directions.filter(active).sort((left,right)=>left.order-right.order || (left.id>right.id?1:-1));
  }
  function tiers(board) {
    const rank=row=>defaults.findIndex(item=>item.id===row.id);
    const list=board.valueTiers.filter(live).sort((left,right)=>(rank(left)<0?4:rank(left))-(rank(right)<0?4:rank(right)));
    return list.length?list:[defaults[2]];
  }
  function tier(board,id) {
    const list=tiers(board);
    return list.find(row=>row.id===id)||list.find(row=>row.id==='daily')||list[0];
  }
  function reportTiers(board) {
    const used=new Set([...board.tasks,...board.mainlines].filter(live).map(row=>row.valueTierId));
    return [...tiers(board),...board.valueTiers.filter(row=>!live(row)&&used.has(row.id))];
  }
  function group(board,task) {
    return board.mainlines.find(row=>row.id===task.mainlineId && live(row));
  }
  function matches(rule,date) {
    if (rule.kind==='daily') return true;
    if (rule.kind==='weekly') return rule.weekdays.includes(new Date(date).getUTCDay()||7);
    return date>=rule.anchorDate && gap(rule.anchorDate,date)%rule.everyDays===0;
  }
  function due(task,date) {
    return active(task) && !!task.scheduledDate && task.scheduledDate<=date && (!task.recurrence || matches(task.recurrence,date));
  }
  function activity(task,date) {
    const logs=task.progressLogs.filter(live), days=new Set(task.completions.filter(live).map(log=>log.date));
    const counts=new Map(), goals=new Map();
    for (const log of logs) {
      counts.set(log.date,(counts.get(log.date)||0)+1);
      const last=goals.get(log.date);
      if (log.goal && (!last || log.updatedAt>last.updatedAt || log.updatedAt===last.updatedAt && log.id>last.id)) goals.set(log.date,log);
    }
    const rule=task.recurrence;
    if (!rule) return {done:task.done,days,logs,streak:0};
    for (const [day,count] of counts) {
      if (count>=(day===date && task.counter?.target || goals.get(day)?.goal)) days.add(day);
    }
    let streak=0, cursor=date;
    if (rule.kind==='interval' && date>=rule.anchorDate) cursor=shift(date,-(gap(rule.anchorDate,date)%rule.everyDays));
    while (streak<days.size && (rule.kind!=='interval' || cursor>=rule.anchorDate)) {
      if (matches(rule,cursor)) {
        if (days.has(cursor)) streak++;
        else if (cursor!==date) break;
      }
      cursor=shift(cursor,-(rule.everyDays||1));
    }
    return {done:days.has(date),days,logs,streak,count:counts.get(date)||0};
  }
  function put(board,key,fields,now=Date.now()) {
    const {inheritTier,...changes}=fields;
    const id=fields.id??uid(), rows=board[key], old=rows.find(row=>row.id===id);
    if (old && !live(old)) throw Error('该记录已停用');
    const time=iso(old?Math.max(now,millis(old.updatedAt)+1):now);
    const row={createdAt:time,deletedAt:null,...old,...changes,id,updatedAt:time};
    if (!row.title.trim()) throw Error('请填写名称');
    row.title=row.title.trim();
    if (key!=='valueTiers') row.vaultRef=null;
    if (key==='directions') row.order??=Math.max(-1,...directions(board).map(item=>item.order))+1;
    if (key==='directions' || key==='mainlines') row.archivedAt??=null;
    if (key==='mainlines') {
      row.directionId??=null;
      row.valueTierId=tier(board,row.valueTierId).id;
      row.color=tier(board,row.valueTierId).color;
    }
    if (key==='tasks') {
      row.mainlineId??=board.mainlines.find(active)?.id;
      const line=group(board,row);
      if ((!old || row.mainlineId!==old.mainlineId) && (!line || !active(line))) throw Error('请选择活跃主线');
      if (inheritTier) row.valueTierId=tier(board,line.valueTierId).id;
      else if (!old || fields.valueTierId!==undefined) row.valueTierId=tier(board,row.valueTierId??line.valueTierId).id;
      row.scheduledDate??=null;
      if (!old || 'scheduledDate' in fields) row.bucket=bucket(row.scheduledDate,local(now));
      row.done??=false;
      row.doneAt??=null;
      row.completions??=[];
      row.progressLogs??=[];
      row.progressCount=row.progressLogs.filter(live).length;
      if (row.counter) row.counter={...row.counter,count:row.progressCount};
      if (old && fields.scheduledDate && fields.scheduledDate!==old.scheduledDate) {
        if (row.recurrence?.kind==='interval') row.recurrence={...row.recurrence,anchorDate:fields.scheduledDate};
        if (!row.recurrence && old.scheduledDate && fields.scheduledDate>old.scheduledDate) {
          const meta=board.metrics, counts=meta.deferrals;
          board={...board,metrics:{...meta,deferrals:{...counts,[id]:(Object.hasOwn(counts,id)?counts[id]:0)+1}}};
        }
      }
    }
    return {...board,[key]:old?rows.map(item=>item===old?row:item):[row,...rows]};
  }
  function retire(board,key,id,now=Date.now()) {
    if (key==='valueTiers' && tiers(board).length<=1) throw Error('至少保留一个档位');
    const current=board[key].find(row=>row.id===id);
    const time=iso(Math.max(now,millis(current.updatedAt)+1));
    return put(board,key,{id,[key==='valueTiers'||key==='tasks'?'deletedAt':'archivedAt']:time},now);
  }
  function move(board,id,delta) {
    const list=directions(board), index=list.findIndex(row=>row.id===id);
    if (index<0 || !list[index+delta]) return board;
    list.splice(index+delta,0,...list.splice(index,1));
    return list.reduce((next,row,order)=>order===row.order?next:put(next,'directions',{id:row.id,order}),board);
  }
  function record(board,id,action,now=Date.now(),previous) {
    const task=board.tasks.find(row=>row.id===id && active(row));
    if (!task) throw Error('工单不可用');
    const time=iso(Math.max(now,millis(task.updatedAt)+1)), date=local(now), state=activity(task,date);
    const event=()=>({id:uid(),date,updatedAt:time,deletedAt:null});
    const remove=log=>({...log,updatedAt:time,deletedAt:time});
    const changes={id};
    if (action==='undo') {
      if (previous?.before.id!==id || previous.after!==task) throw Error('工单已变更');
      changes.scheduledDate=previous.before.scheduledDate;
      for (const key of ['progressLogs','completions']) {
        const originals=new Set(previous.before[key].map(log=>log.id));
        changes[key]=task[key].map(log=>originals.has(log.id)?log:remove(log));
      }
    } else if (action==='push') {
      if (state.done) throw Error('已完成');
      const log=event();
      if (task.recurrence && task.counter?.target) {
        log.goal=task.counter.target;
        if (state.count+1===log.goal) changes.completions=[...task.completions,event()];
      }
      changes.progressLogs=[...task.progressLogs,log];
      if (!task.recurrence) changes.scheduledDate=null;
    } else {
      if (task.recurrence && !due(task,date)) throw Error('仅当期可打卡');
      if (task.recurrence && state.count>=task.counter?.target) throw Error('已计满目标');
      if (!task.recurrence) Object.assign(changes,{done:!task.done,doneAt:task.done?null:time});
      const day=task.recurrence?date:local(task.doneAt);
      changes.completions=state.done?task.completions.map(log=>live(log) && log.date===day?remove(log):log):[...task.completions,event()];
    }
    return put(board,'tasks',changes,now);
  }
  function copyId(source) {
    const bytes=new TextEncoder().encode(source);
    const hash=seed=>bytes.reduce((value,byte)=>Math.imul(value^byte,16777619)>>>0,seed).toString(16).padStart(8,'0');
    return 'copy-'+hash(2166136261)+hash(2654435761);
  }
  function copy(board,row) {
    const id=copyId(row.source);
    if (board.tasks.some(task=>task.id===id)) return board;
    return put(board,'tasks',{id,title:(row.title||'旧任务').slice(0,120)});
  }
  return {empty,defaults,inbox,live,active,local,shift,gap,bucket,directions,tiers,tier,reportTiers,group,due,activity,put,retire,move,record,copyId,copy};
})();
