window.ZhiwoGraphics = (() => {
  const colors=['accent','trace','purple','orange','mint'];
  const short=date=>date.slice(5).replace('-','/');
  function spark(values,color) {
    const valid=values.filter(Number.isFinite);
    if (!valid.length) return '';
    const high=Math.max(...valid),low=Math.min(...valid);
    const point=index=>[3+index*91/(values.length-1||1),32-(values[index]-low)*26/(high-low||1)];
    const paths=[];
    values.forEach((value,index)=>{
      if (!Number.isFinite(value)) return;
      if (!Number.isFinite(values[index-1])) paths.push([]);
      paths.at(-1).push(point(index));
    });
    return `<svg class="spark" viewBox="0 0 100 40" style="color:var(--${color})" aria-hidden="true">
      <defs><linearGradient id="spark-${color}" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".38"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
      ${paths.map(points=>`<path fill="url(#spark-${color})" d="M${points[0][0]} 40L${points.join(' ')}V40Z"/>
        <polyline fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" points="${points.join(' ')}"/>
        <circle cx="${points.at(-1)[0]}" cy="${points.at(-1)[1]}" r="3" fill="currentColor"/>`).join('')}</svg>`;
  }
  function anatomy(muscles=[]) {
    const fill=group=>`fill="var(--${muscles.find(item=>item.group===group)?.color||'line2'})"`;
    return `<svg class="anatomy" viewBox="0 0 190 174" role="img" aria-label="肌群恢复间隔估算">
      <g fill="none" stroke="var(--line2)" opacity=".55">
        <circle cx="95" cy="86" r="69" stroke-dasharray="1 5" stroke-width="3"/><circle cx="95" cy="86" r="62"/>
        <circle cx="95" cy="86" r="48" stroke-dasharray="4 6"/>
        <path d="M6 86H184M95 3V171M20 38h12l5-5m133 106h-12l-5 5"/>
      </g>
      <g id="muscle-half" stroke="var(--well)" stroke-width="1.1" stroke-linejoin="round" fill="var(--line2)">
        <path d="M95 3 89 4 85 10 87 19 92 25H95M95 26 89 22 88 29 76 33 95 37"/>
        <path d="M76 33 68 35 63 43 63 52 73 46 80 35Z" ${fill('肩')}/>
        <path d="M95 38 81 35 74 45 82 54 94 51Z" ${fill('胸')}/>
        <path d="M74 46 77 61 82 70 84 55Z" ${fill('背')}/>
        <path d="M73 47 64 53 60 65 64 69 73 59Z" ${fill('臂')}/>
        <path d="M59 65 54 72 50 90 55 91 64 70M50 91 45 99 48 103 53 100 55 92"/>
        <path d="m94 53-9 2 2 7 7-1zm0 9-7 1 1 6 6-1zm0 7-6 1 1 9 5 6ZM85 65 81 72 79 81 91 91Z" ${fill('腹')}/>
        <path d="M79 82 94 94 89 119 82 120 76 100Z" ${fill('腿')}/>
        <path d="M79 83 86 99 83 115 77 105Z" ${fill('腿')} opacity=".65"/>
        <path d="m82 121 7-1 2 7-5 5-5-5zm-1 7-3 11 5 20 4 1 3-27-4 1z" ${fill('腿')}/>
        <path d="m82 160-6 7 2 3 10-2-1-7z"/>
      </g>
      <use href="#muscle-half" transform="translate(190 0) scale(-1 1)"/>
    </svg>`;
  }
  function loadText(row,compact=false) {
    if (row?.load==null) return '未接入';
    const parts=Object.entries(row.groups);
    if (compact && parts.length>1) return `多部位 ${row.load} 组`;
    return parts.map(([group,count])=>`${esc(group)} ${count} 组`).join(' · ') || '无记录';
  }
  function chart(rows,compact=false) {
    if (!rows.length) return '<p>暂无可对照的记录</p>';
    if (!compact && !rows[0].stats) rows=ZhiwoScale.scale(rows).buckets;
    const width=compact?520:800, bottom=compact?128:210;
    const step=(width-60)/rows.length;
    const center=index=>30+(index+.5)*step;
    const scale=4*Math.ceil(Math.max(8,...rows.flatMap(row=>[row.study,row.sleep]))/4);
    const countScale=4*Math.ceil(Math.max(4,...rows.map(row=>row.work))/4);
    const level=(value,key)=>bottom-(bottom-14)*value/(key==='work'?countScale:scale);
    function line(key,color) {
      return `<g stroke="var(--${color})" stroke-width="2.4" fill="var(--panel)">${rows.map((row,index)=>{
        if (row[key]==null) return '';
        const axis=center(index),height=level(row[key],key);
        const previous=rows[index-1]?.[key];
        return `${previous!=null?`<path d="M${center(index-1)} ${level(previous,key)}L${axis} ${height}"/>`:''}<circle cx="${axis}" cy="${height}" r="3.6"/>`;
      }).join('')}</g>`;
    }
    const average=key=>rows.map(row=>row.average?.[key]);
    const rolling=!compact && rows.some(row=>row.average);
    return `<svg class="axis-chart" viewBox="0 0 ${width} ${bottom+(compact?25:62)}" role="group" aria-label="睡眠与高价值产出${compact?'':'、工单与训练负荷'}">
      <defs><linearGradient id="sleep-bars" x2="0" y2="1"><stop stop-color="var(--accent)" stop-opacity=".88"/><stop offset="1" stop-color="var(--mark)" stop-opacity=".21"/></linearGradient></defs>
      ${[0,1,2,3,4].map(tick=>{
        const top=level(scale*tick/4);
        return `<path d="M30 ${top}H${width-30}" stroke="var(--line2)" stroke-dasharray="3 4"/>
          <text x="13" y="${top+4}">${scale*tick/4}</text>${compact?'':`<text x="${width-13}" y="${top+4}" style="fill:var(--purple)">${countScale*tick/4}</text>`}`;
      }).join('')}
      ${compact?'':`<rect id="axisCursor" y="2" height="${bottom+55}" rx="5" width="${step}" x="${30+(rows.length-1)*step}" fill="var(--accent)" opacity=".12"/>`}
      ${rows.map((row,index)=>`<text x="${center(index)}" y="${bottom+(compact?19:54)}">${compact?short(row.date):row.tick}</text>
        ${row.sleep!=null?`<rect x="${center(index)-step*.26}" width="${step*.52}" y="${level(row.sleep)}" height="${bottom-level(row.sleep)}" rx="4" fill="url(#sleep-bars)"/>`:''}
        ${!compact && row.load?`<circle cx="${center(index)}" cy="${bottom+12}" r="4" fill="var(--orange)"/>
          ${rows.length<=7 || (row.tick && step>=38)?`<text x="${center(index)}" y="${bottom+32}" style="fill:var(--orange);font-size:${rows.length>7?11:13}px">${rows.length<=7?loadText(row,true):row.load+'组'}</text>`:''}`:''}`).join('')}
      ${line('study','trace')}${compact?'':line('work','purple')}
      ${rolling?['sleep','study','work'].map((key,index)=>ZhiwoScale.curve(average(key),center,value=>level(value,key),`var(--${colors[index]})`,{dots:false,dash:'5 4'})).join(''):''}
      ${rows.map((row,index)=>`<rect ${compact?'':`tabindex="0" role="button" data-day="${index}" aria-label="${row.period}"`} x="${30+index*step}" width="${step}" height="${bottom+20}" fill="transparent"><title>${row.period||row.date} · 睡眠 ${row.sleep?.toFixed(1)??'—'} h · 高价值 ${row.study?.toFixed(1)??'—'} h${compact?'':` · 工单 ${row.work?.toFixed(1)??'—'} · ${loadText(row)}`}</title></rect>`).join('')}
    </svg>`;
  }
  function ring(shares) {
    const parts=shares.slice(0,4);
    if (shares.length>4) parts.push({name:'其他',share:shares.slice(4).reduce((sum,item)=>sum+item.share,0)});
    let offset=0;
    const legend=parts.map(({name,share},index)=>`<div><i style="color:var(--${colors[index]})">●</i> ${esc(name)} <b>${share.toFixed(1)}%</b></div>`).join('');
    return `<div class="asset-split"><svg viewBox="0 0 112 112" role="img" aria-label="资产结构，仅展示占比">
      <circle cx="56" cy="56" r="44" fill="none" stroke="var(--line)" stroke-width="13"/>
      ${parts.map(({share},index)=>{
        const start=offset;
        offset+=share;
        return `<circle cx="56" cy="56" r="44" pathLength="100" stroke-dasharray="${Math.max(.05,share-.7)} 100" stroke-dashoffset="${-start}" transform="rotate(-90 56 56)" fill="none" stroke="var(--${colors[index]})" stroke-width="13"/>`;
      }).join('')}<text x="56" y="61" text-anchor="middle" fill="var(--ink2)">已脱敏</text></svg><div>${legend||'暂无已计价资产'}</div></div>`;
  }
  return {spark,anatomy,chart,ring,loadText,colors};
})();
