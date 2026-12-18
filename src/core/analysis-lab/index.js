window.ZhiwoAnalysisLab = (() => {
  const model = ZhiwoExperiments;
  let initialView;
  function prefill(card,options) {
    const experiment=model.validate(card.experiment);
    if (S.tab!=='analysis-lab') {
      initialView=options;
      openPanel('analysis-lab');
      initialView=undefined;
    }
    const preview=$('labEditor');
    $('labError').textContent='';
    preview.innerHTML=editor(experiment,options.demo?'demo':'advice');
    requestAnimationFrame(()=>preview.scrollIntoView({block:'nearest'}));
  }
  const fields = [['hypothesis','策略假设'],['purpose','策略目的'],['expected','策略预期']];
  function editor(item={},mode='ai') {
    const metrics = item.metrics || [];
    const custom = metrics.filter(metric=>!model.metrics.includes(metric));
    return `<form class="zw-box lab-form" data-mode="${mode}" data-id="${esc(item.id)}">
      <div class="monitor-line"><h2>${mode==='edit'?'编辑策略实验':mode==='manual'?'手动新建':'五段式方案预览'}</h2><small>${mode==='demo'?'隔离示例 · 不写入存档':window.zhiwoReadOnly?'只读副本 · 仅本页有效':'确认后保存到本机'}</small></div>
      <div class="lab-fields">${fields.map(([key,label],index)=>`<label><small>0${index+1}</small> ${label}
        <textarea name="${key}" required maxlength="500" placeholder="填写${label}">${esc(item[key])}</textarea></label>`).join('')}</div>
      <div class="lab-options"><label><small>04</small> 观察周期<input type="number" name="days" min="1" max="365" value="${item.days || 7}" required>天</label>
      <div><span><small>05</small> 关联指标</span>${model.metrics.map(metric=>`<label><input type="checkbox" name="metrics" value="${metric}" ${metrics.includes(metric)?'checked':''}>${metric}</label>`).join('')}
      <input aria-label="自定义指标" name="custom" placeholder="自定义指标，多个用逗号分开" value="${esc(custom.join('，'))}"></div></div>
      <div class="zw-controls">${mode==='demo'?'':`<button type="submit" class="monitor-primary">${item.id?'确认修改':mode==='advice'?'确认并开始实验':'确认保存草稿'}</button>`}<button type="button" data-lab="cancel">取消</button>
      ${!item.id && item.status?`<label><input type="checkbox" name="restore"> 保留原状态与日期 · ${esc(item.status)} ${esc(item.start)} ${esc(item.verdict)} ${esc(item.conclusion)}</label>`:''}</div></form>`;
  }
  function records() {
    const items = model.all();
    return `<div class="zw-section"><h2>策略实验记录</h2>${items.filter(item=>item.status==='运行中').length} 项运行中　/　共 ${items.length} 项</div>
      ${items.map(item=>`<article class="zw-box lab-record" data-id="${esc(item.id)}">
        <div class="monitor-line"><small>${esc(item.status)}　${esc(item.start)}</small><strong>${esc(item.hypothesis)}</strong>
        ${item.status==='运行中'?model.progress(item):`<small>${item.days} 天</small>`}</div>
        <p>目的　${esc(item.purpose)}</p><p>预期　${esc(item.expected)}</p><p>指标　${esc(item.metrics.join(' · '))}</p>
        ${item.status==='已复盘'?`<strong>${esc(item.verdict)} · ${esc(item.reviewed)}</strong><p>${esc(item.conclusion)}</p>`:''}
        <div class="zw-controls">
          ${item.status==='草稿'?'<button data-lab="start">开始运行</button>':''}
          ${item.status==='运行中'?'<button data-lab="review">填写复盘</button>':''}
          ${item.status!=='已复盘'?'<button data-lab="edit">编辑</button>':''}
          <button data-lab="export">导出 JSON</button><button data-lab="delete">删除</button>
        </div></article>`).join('') || '<p>暂无实验记录。确认草稿后可在这里开始观察。</p>'}`;
  }
  function slice(row,previous,unit) {
    if (!row) return '';
    if (unit!=='日') {
      const format=value=>+value.toFixed(1);
      return `<h3>当${unit}多维切片</h3><small>${row.period}</small>
        ${['sleep','study','work','load'].map((key,index)=>{
          const summary=row.stats[key];
          const suffix=['h','h','次','组'][index];
          return `<div>${['睡眠','高价值','完成 / 推进','训练'][index]}<b style="color:var(--${ZhiwoGraphics.colors[index]})">${summary?`日均 ${format(summary.mean)} ${suffix}`:'—'}</b></div>
            ${summary?`<small>${format(summary.min)}–${format(summary.max)} ${suffix}　合计 ${format(summary.sum)} ${suffix} · ${summary.count} 天</small>`:''}`;
        }).join('')}`;
    }
    row=row.rows[0];
    previous=previous?.rows?.[0]||previous;
    const hours=value=>value==null?'—':value.toFixed(1)+' h';
    const yesterday=previous?.load?Object.keys(previous.groups):[];
    const recovery=yesterday.map(group=>{
      const state=row.muscles?.find(item=>item.group===group);
      return `${esc(group)}${state?.label||'距前次约 1 天'}`;
    }).join(' · ');
    const state=row.sleep!=null && row.study!=null?`醒后高价值投入 ${hours(row.study)}，睡眠${row.sleep>=7?'达到':'短于'} 7 h。`:'作息记录不完整，缺测项留空。';
    return `<h3>当日多维切片 <small>${row.date}</small></h3>
      ${[['睡眠时长',hours(row.sleep)],['高价值产出',hours(row.study)],['主线完成 / 推进',row.workDone==null?row.work==null?'—':row.work+' 次':`${row.workDone} / +${row.workPush}`],['训练负荷',ZhiwoGraphics.loadText(row)]]
        .map(([title,value],index)=>`<div>${title}<b style="color:var(--${ZhiwoGraphics.colors[index]})">${value}</b></div>`).join('')}
      <p>前日训练　${ZhiwoGraphics.loadText(previous)}${recovery?`<br>恢复估算　${recovery}`:''}</p><p>${state}</p>`;
  }
  function render({heading}) {
    return `${heading('analysis-lab','02','<span class="scale-badge">读取记录中</span>',ZhiwoScale.controls(7))}
      <section class="cockpit-panel"><div class="cockpit-head"><h2>${ZhiwoIcon('analysis-lab')}同轴多维交叉对照</h2>
      <div class="chart-key"><span id="axisMethod"></span><span>▮ 睡眠 (h)</span><span>━ 高价值 (h)</span><span>━ 主线完成 / 推进 (右轴)</span><span>● 训练 (组)</span></div></div>
      <div id="labCompare"></div></section><div id="labAdvice"></div>
      <div class="zw-section lab-strategy"><h2>策略实验台</h2><div id="labPool"></div><button data-lab="manual">＋ 手动新建</button></div>
      <section id="labWorkspace"><div class="zw-box lab-import"><div class="monitor-line"><h2>导入 AI 讨论方案</h2><small>本地解析 · 不发送数据</small></div>
      <div class="zw-controls"><textarea id="labJson" aria-label="AI 讨论方案 JSON" placeholder="粘贴 AI 讨论方案 JSON，或载入推荐模板"></textarea>
      <button data-lab="preview">解析预览</button><button data-lab="template" class="monitor-primary">载入推荐模板</button></div></div>
      <div id="labEditor"></div></section>
      <div id="labError" role="alert"></div><section id="labRecords">${records()}</section>`;
  }
  function mount(root) {
    const workspace = root.querySelector('#labWorkspace');
    if (!workspace) return;
    const input = workspace.querySelector('#labJson');
    const preview = workspace.querySelector('#labEditor');
    const error = root.querySelector('#labError');
    function update(action,id,data) {
      if (!model.change(action,id,data)) return;
      root.querySelector('#labRecords').innerHTML = records();
      preview.innerHTML = '';
      input.value = '';
    }
    let rows=[],prior,unit;
    function redraw(model,diagnosis,demo) {
      rows=model.buckets;
      prior=model.prior;
      unit=model.unit;
      root.querySelector('#axisMethod').textContent=unit!=='日'?'日均值 · 训练为总组数':model.rolling?'虚线为 7 日均值':'';
      root.querySelector('#labCompare').innerHTML=`${ZhiwoGraphics.chart(rows)}<div id="labSlice">${slice(rows.at(-1),rows.at(-2),unit)}</div>`;
      root.querySelector('#labAdvice').innerHTML=ZhiwoAdvisor.render(diagnosis,'cross',demo);
      root.querySelector('#labPool').innerHTML=ZhiwoAdvisor.pool(diagnosis.cards);
    }
    function selectDay(event) {
      const hit=event.target.closest('[data-day]');
      if (!hit || !hit.closest('#labCompare')) return;
      const index=Number(hit.dataset.day);
      root.querySelector('#axisCursor').setAttribute('x',hit.getAttribute('x'));
      root.querySelector('#labSlice').innerHTML=slice(rows[index],rows[index-1]||prior,unit);
    }
    function click(event) {
      selectDay(event);
      const action = event.target.closest('[data-lab]')?.dataset.lab;
      if (!action) return;
      error.textContent = '';
      const record = event.target.closest('article');
      const id = record?.dataset.id;
      const item = model.all().find(entry=>entry.id===id);
      try {
        switch (action) {
          case 'template':
          case 'preview':
            if (action==='template') input.value=JSON.stringify(model.template);
            preview.innerHTML=editor(model.parse(input.value));
            break;
          case 'manual': preview.innerHTML=editor({},action); break;
          case 'cancel': preview.innerHTML=''; break;
          case 'edit': preview.innerHTML=editor(item,action); break;
          case 'start': update(action,id); return;
          case 'delete': if (confirm('删除该实验及其复盘记录？')) update(action,id); return;
          case 'export': {
            const link=document.createElement('a');
            link.href=URL.createObjectURL(new Blob([JSON.stringify(item,null,2)],{type:'application/json'}));
            link.download=`strategy-${today()}.json`;
            link.click();
            setTimeout(()=>URL.revokeObjectURL(link.href),1000);
            return;
          }
          case 'review':
            preview.innerHTML=`<form class="zw-box lab-form" data-review="${esc(id)}"><h2>复盘 · ${esc(item.hypothesis)}</h2>
              <select aria-label="复盘判断" name="verdict"><option>验证成立</option><option>证伪放弃</option></select>
              <textarea name="conclusion" aria-label="复盘结论" placeholder="写下观察结果与复盘结论" required maxlength="2000"></textarea>
              <button type="submit" class="monitor-primary">确认复盘</button> <button type="button" data-lab="cancel">取消</button></form>`;
        }
        if (preview.firstChild) preview.scrollIntoView({block:'nearest'});
      } catch (reason) { error.textContent=reason.message; }
    }
    function submit(event) {
      event.preventDefault();
      error.textContent='';
      const form = event.target;
      if (form.dataset.mode==='demo') return;
      const fields = new FormData(form);
      const values = Object.fromEntries(fields);
      try {
        if (form.dataset.review) return update('review',form.dataset.review,values);
        values.metrics=[...fields.getAll('metrics'),...values.custom.split(/[,，]/).map(value=>value.trim()).filter(Boolean)];
        if (form.dataset.mode==='advice') return update('launch',null,values);
        if (values.restore) return update('restore',null,{...model.parse(input.value),...values});
        update(form.dataset.id?'edit':'create',form.dataset.id,values);
      } catch (reason) { error.textContent=reason.message; }
    }
    input.oninput = ()=>{preview.innerHTML='';error.textContent='';};
    root.addEventListener('click',click);
    root.addEventListener('pointerover',selectDay);
    root.addEventListener('focusin',selectDay);
    workspace.onsubmit = submit;
    const {stop}=ZhiwoHistory.mount(root,'cross',redraw,initialView);
    return ()=>{stop();root.removeEventListener('click',click);root.removeEventListener('pointerover',selectDay);root.removeEventListener('focusin',selectDay);};
  }
  return {render,mount,prefill};
})();
