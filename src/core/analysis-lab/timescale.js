window.ZhiwoScale = (() => {
  const spans=[7,14,30,90,'all'];
  const label=span=>span==='all'?'全部历史':`近 ${span} 天`;
  const weekday=date=>(new Date(date).getUTCDay()+6)%7;
  const monday=date=>ZhiwoWeek.dates(date,weekday(date)+1)[0];
  const length=(start,end)=>1+(Date.parse(end)-Date.parse(start))/86400000;
  function stats(values) {
    const numbers=values.filter(Number.isFinite);
    if (!numbers.length) return null;
    const sum=numbers.reduce((total,value)=>total+value,0);
    return {sum,mean:sum/numbers.length,min:Math.min(...numbers),max:Math.max(...numbers),count:numbers.length};
  }
  function group(rows,key) {
    const buckets=[];
    for (const row of rows) {
      const id=key(row);
      if (id!==buckets.at(-1)?.id) buckets.push({id,rows:[]});
      buckets.at(-1).rows.push(row);
    }
    return buckets;
  }
  function scale(rows,span='all') {
    const days=rows.length;
    const unit=days<=35?'日':days<=180?'周':'月';
    const rolling=days>14 && days<=35;
    let buckets=group(rows,row=>unit==='日'?row.date:unit==='周'?monday(row.date):row.date.slice(0,7));
    const stride=unit==='月'?Math.ceil(buckets.length/24):1;
    if (stride>1) {
      const months=buckets;
      buckets=[];
      for (let index=0;index<months.length;index+=stride) {
        buckets.push({id:months[index].id,rows:months.slice(index,index+stride).flatMap(month=>month.rows)});
      }
    }
    const count=buckets.length;
    const ticks=new Set();
    const interval=days<=7?1:days<=14?2:Math.max(1,Math.ceil((count-1)/6));
    for (let index=0;index<count;index+=interval) ticks.add(index);
    buckets.forEach((bucket,index)=>{
      const first=bucket.rows[0].date,last=bucket.rows.at(-1).date;
      bucket.date=first;
      bucket.period=first===last?first:`${first} — ${last}`;
      bucket.tick=ticks.has(index)?unit==='月'?bucket.id:first.slice(5).replace('-','/'):'';
      bucket.stats={};
      for (const key of ['sleep','study','work','load','count']) {
        const summary=stats(bucket.rows.map(row=>row[key]));
        bucket.stats[key]=summary;
        const metric=key==='load' || key==='count'?'sum':'mean';
        bucket[key]=summary?.[metric]??null;
      }
      bucket.groups={};
      for (const row of bucket.rows) for (const [part,sets] of Object.entries(row.groups||{})) {
        bucket.groups[part]=(bucket.groups[part]||0)+sets;
      }
      if (rolling && index>=6) {
        bucket.average={};
        for (const key of ['sleep','study','work','load']) {
          bucket.average[key]=stats(rows.slice(index-6,index+1).map(row=>row[key]))?.mean;
        }
      }
    });
    const method=unit==='日'?`逐日${rolling?' · 7 日均线':''}`:`按${unit}聚合 · ${count} ${stride>1?`段 / 每段 ${stride} 月`:unit}`;
    const badge=`${label(span)}${span==='all'?` · ${days} 天`:''} · ${method}`;
    return {rows,buckets,unit,rolling,badge,stride};
  }
  function controls(span) {
    return `<div class="zw-controls scale-controls">${spans.map(value=>`<button data-span="${value}" aria-pressed="${value===span}">${label(value)}</button>`).join('')}
      <button data-cross="live" data-source="live" aria-pressed="true">本机记录</button><button data-cross="demo" data-source="demo" aria-pressed="false">隔离示例视图</button></div>`;
  }
  function mark(root,span,demo,model) {
    root.querySelectorAll('[data-cross]').forEach(button=>button.setAttribute('aria-pressed',(button.dataset.cross==='demo')===demo));
    root.querySelectorAll('[data-span]').forEach(button=>button.setAttribute('aria-pressed',button.dataset.span===String(span)));
    const badge=root.querySelector('.scale-badge');
    badge.textContent=model.badge;
    badge.title=model.rows.length?`${model.rows[0].date} — ${model.rows.at(-1).date}`:'';
  }
  function curve(values,center,level,color,{dash='',connect=false,dots=true}={}) {
    let path='',markers='',active=false;
    values.forEach((value,index)=>{
      if (!Number.isFinite(value)) {
        if (!connect) active=false;
        return;
      }
      const left=center(index),top=level(value);
      path+=`${active?'L':'M'}${left} ${top}`;
      active=true;
      if (dots) markers+=`<circle cx="${left}" cy="${top}" r="3.1" fill="${color}" stroke="var(--panel)" stroke-width="1.3"/>`;
    });
    return `<path d="${path}" fill="none" stroke="${color}" stroke-width="${dots?2.5:1.8}" stroke-linejoin="round" stroke-dasharray="${dash||'none'}"/>${markers}`;
  }
  function plot(model,{width=740,height=156,left=44,right=42,title,draw,tip}) {
    const step=(width-left-right)/model.buckets.length;
    const center=index=>left+(index+.5)*step;
    const bottom=height-26;
    return `<svg class="lab-plot" viewBox="0 0 ${width} ${height}" role="group" aria-label="${title}">
      ${draw({center,step,bottom,end:width-right,left})}
      ${model.buckets.map((bucket,index)=>{
        const text=esc(`${bucket.period} · ${tip(bucket,index)}`);
        return `${bucket.tick?`<text class="lab-tick" text-anchor="middle" x="${center(index)}" y="${height-6}">${bucket.tick}</text>`:''}
          <rect tabindex="0" data-point="${index}" role="button" aria-label="${text}" x="${left+index*step}" width="${step}" height="${bottom+2}" fill="transparent"><title>${text}</title></rect>`;
      }).join('')}</svg>`;
  }
  function trend(model,series,title,tip,width) {
    return plot(model,{title,width,tip,draw:({center,bottom,end,left})=>series.map(({values,color,unit,dash,connect,limit},index)=>{
      const valid=values.filter(Number.isFinite);
      const max=limit||Math.ceil(Math.max(1,...valid));
      const min=connect && valid.length?Math.max(0,Math.floor(Math.min(...valid)*.95)):0;
      const level=value=>bottom-(bottom-14)*(value-min)/(max-min);
      const axis=[0,1,2,3,4].map(tick=>{
        const value=min+(max-min)*tick/4,top=level(value);
        return `${index?'':`<path d="M${left} ${top}H${end}" stroke="var(--line2)" stroke-dasharray="3 4"/>`}
          <text text-anchor="${index?'start':'end'}" x="${index?end+6:left-6}" y="${top+4}">${+value.toFixed(1)}${unit}</text>`;
      }).join('');
      const average=values.map((value,offset)=>offset<6?null:stats(values.slice(offset-6,offset+1))?.mean);
      return axis+curve(values,center,level,color,{dash,connect})+
        (model.rolling?curve(average,center,level,color,{dash:'2 4',dots:false}):'');
    }).join('')});
  }
  return {scale,stats,monday,weekday,length,controls,mark,curve,plot,trend};
})();
