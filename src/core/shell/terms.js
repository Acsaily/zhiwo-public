window.ZhiwoTerms = (() => {
  const words = {
    无名散修:'个人系统 · 主理人',天工:'工程',命盘:'个人参数',灵根:'基础特质',散修:'个人用户',
    道号:'显示名',宗门:'组织',洞府:'工作区',功法:'技能方向',丹药:'补给',天资:'成长系数',
    修炼法门:'训练策略',修炼:'训练',法门:'策略',万道图:'能力地图',神通:'技能',境界:'阶段',
    道途:'工单与主线',诸世论道:'跨日讨论',奇遇:'项目',经验:'进度',战力:'能力值',
    练气:'入门',筑基:'基础',金丹:'进阶',元婴:'精通',化神:'专家',破关:'完成',修为:'积累',
    功课:'周期任务',道友:'成员',修仙:'成长',修士:'用户',品阶:'评级',论道:'讨论',
    修行:'推进',一条道:'一个方向',此道:'该方向',编辑道:'编辑方向',删除道:'删除方向',
    归属道:'归属方向',暂止的道:'暂止的方向',道的:'方向的',道名:'方向名称',道已:'方向已',
    道境:'方向阶段',五境:'五个阶段',开道:'新增方向',破境:'升级',渡劫:'验收',修真:'成长'
  };
  const pattern = new RegExp(Object.keys(words).join('|'),'g');
  const saved = new WeakMap();
  const roots = new Set();
  function update(node,key,value,write) {
    const fields = saved.get(node) || {};
    const prior = fields[key];
    const source = prior?.shown === value ? prior.source : value;
    const shown = ZhiwoShell.original ? source : source.replace(pattern,term=>words[term]).replace(/^道$/,'方向');
    if (shown === value) return;
    fields[key] = {source,shown};
    saved.set(node,fields);
    write(shown);
  }
  function visit(node) {
    if (node.nodeType !== 1 && node.nodeType !== 3) return;
    const element = node.nodeType === 3 ? node.parentElement : node;
    if (!element || element.closest('textarea,script,style,[contenteditable=true],[data-verbatim],.diary-body,.forum-body,.main-summary h4,.summary-current,.adventure-log,.plan-text,.lab-record,.monitor-trial,.monitor-row strong,.journey-task-title')) return;
    if (node.nodeType === 3) {
      update(node,'text',node.data,text=>{node.data=text;});
      return;
    }
    for (const key of ['data-slip','title','aria-label','placeholder']) {
      if (node.hasAttribute(key)) update(node,key,node.getAttribute(key),text=>node.setAttribute(key,text));
    }
    node.childNodes.forEach(visit);
  }
  function watch(root) {
    if (!root || typeof MutationObserver === 'undefined') return;
    roots.add(new WeakRef(root));
    visit(root);
    new MutationObserver(changes=>{
      for (const change of changes) {
        if (change.type === 'childList') change.addedNodes.forEach(visit);
        else visit(change.target);
      }
    }).observe(root,{subtree:true,childList:true,characterData:true});
  }
  function refresh() {
    for (const ref of roots) {
      const root = ref.deref();
      if (root) visit(root);
      else roots.delete(ref);
    }
  }
  return {watch,refresh};
})();
