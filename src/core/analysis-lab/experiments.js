window.ZhiwoExperiments = (() => {
  const metrics = ['作息高价值占比','睡眠均值','训练频次','工单完成数'];
  const template = {
    hypothesis:'上午先完成一段专注工作，再集中处理消息，能提高高价值产出占比。',
    purpose:'减少上午的任务切换，保留连续工作时间。',
    expected:'高价值占比较上周提高 5 个百分点，睡眠均值保持 7 小时以上。',
    days:14,metrics:metrics.slice(0,2)
  };
  const text = (value,field,limit=500) => {
    if (typeof value!=='string' || !value.trim() || value.trim().length>limit) throw Error(`${field}请填写 1–${limit} 个字符`);
    return value.trim();
  };
  function validate(input) {
    if (!input || typeof input!=='object' || Array.isArray(input)) throw Error('请粘贴单个实验 JSON 对象');
    const hypothesis = text(input.hypothesis ?? input.策略假设,'策略假设');
    const purpose = text(input.purpose ?? input.策略目的,'策略目的');
    const expected = text(input.expected ?? input.策略预期,'策略预期');
    const days = Number(input.days ?? input.观察周期);
    if (!Number.isInteger(days) || days<1 || days>365) throw Error('观察周期应为 1–365 天');
    const list = input.metrics ?? input.关联指标;
    if (!Array.isArray(list) || !list.length || list.length>12) throw Error('请提供 1–12 个关联指标组成的数组');
    return {hypothesis,purpose,expected,days,metrics:[...new Set(list.map(item=>text(item,'指标',60)))]};
  }
  function parse(json) {
    let input;
    try { input=JSON.parse(json); } catch { throw Error('JSON 语法有误，请核对引号与逗号'); }
    const fields=validate(input);
    if (!input.status || input.status==='草稿') return fields;
    const validDate = value=>typeof value==='string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
      Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
    if (!['运行中','已复盘'].includes(input.status) || !validDate(input.start)) throw Error('实验状态或开始日期无效');
    const record={...fields,status:input.status,start:input.start};
    if (input.status==='运行中') return record;
    if (!validDate(input.reviewed) || input.reviewed<input.start || !['验证成立','证伪放弃'].includes(input.verdict)) throw Error('复盘日期或判断无效');
    return {...record,reviewed:input.reviewed,verdict:input.verdict,conclusion:text(input.conclusion,'复盘结论',2000)};
  }
  function all() {
    return Array.isArray(D.strategyExperiments) ? D.strategyExperiments : [];
  }
  function change(action,id,fields) {
    const items = all().slice();
    const index = items.findIndex(item=>item.id===id);
    const current = items[index];
    if (action==='create' || action==='launch') {
      const state=action==='launch'?{status:'运行中',start:today()}:{status:'草稿'};
      items.unshift({...validate(fields),id:crypto.randomUUID(),...state});
    } else if (action==='restore') {
      items.unshift({status:'草稿',...parse(JSON.stringify(fields)),id:crypto.randomUUID()});
    } else if (!current) throw Error('找不到该实验');
    else if (action==='delete') items.splice(index,1);
    else if (action==='edit' && current.status!=='已复盘') items[index]={...current,...validate(fields)};
    else if (action==='start' && current.status==='草稿') items[index]={...current,status:'运行中',start:today()};
    else if (action==='review' && current.status==='运行中' && ['验证成立','证伪放弃'].includes(fields.verdict)) {
      items[index]={...current,status:'已复盘',reviewed:today(),verdict:fields.verdict,conclusion:text(fields.conclusion,'复盘结论',2000)};
    } else throw Error('当前状态无法执行此操作');
    return ZhiwoShell.persist('strategyExperiments',items);
  }
  function progress(item) {
    const elapsed = Math.max(0,Math.floor((Date.parse(today())-Date.parse(item.start))/86400000)+1);
    const day = Math.min(item.days,elapsed);
    return `<div class="monitor-progress"><span>第 ${day} / ${item.days} 天${elapsed>item.days?' · 待复盘':''}</span>
      <progress value="${day}" max="${item.days}"></progress></div>`;
  }
  return {metrics,template,parse,validate,all,change,progress};
})();
