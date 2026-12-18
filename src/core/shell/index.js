window.ZhiwoShell = (() => {
  const registry = ZhiwoModules;
  const icon = ZhiwoIcon;
  const cores = {
    dashboard:['总控台',ZhiwoDashboard],
    'analysis-lab':['分析与试验台',ZhiwoAnalysisLab.render],
  };
  let original = false;
  try { original = localStorage.getItem('zhiwo.terms') === 'original'; } catch {}
  const label = module => original ? module.original : module.name;
  const heading = (tab,number,note,action='') => `<div class="zw-heading"><div>
    <small>CORE ${number}　/　${note}</small><h1>${cores[tab][0]}</h1></div>${action}</div>`;
  function preferences() {
    return `<div class="zw-controls"><button type="button" id="zwTerms" aria-label="切换工厂用词和原名" aria-pressed="${original}">${original ? '原名' : '工厂用词'} ⇄</button>
      <select id="zwPalette" aria-label="选择皮肤">${ZhiwoPalettes.palettes.map(item =>
        `<option value="${item.id}" ${item.id === document.documentElement.dataset.palette ? 'selected' : ''}>${item.tone === 'dark' ? '深色' : '浅色'} · ${item.name}</option>`).join('')}</select></div>`;
  }
  function nav(tab, version) {
    const owner = registry.owner(tab,S.moduleId);
    const modules = registry.mounted();
    const link = (id,title,target,active) => `<button data-open="${target}" data-tab="${target}" ${active ? 'aria-current="page"' : ''}>${icon(id)}${title}</button>`;
    return `<div class="zw-brand">${ZhiwoBrand}<div>知我 <em>ZHIWO</em></div><small>v${version}</small></div>
      <div class="zw-navlist"><small>核心工作区</small>
      ${Object.keys(cores).map(id => link(id,cores[id][0],id,id === tab)).join('')}
      <small>已挂载模块 <b>${modules.length}</b></small>
      ${modules.map(module => link(module.id,label(module),module.landing||module.tab,module === owner)).join('')}
      <div class="zw-divider"></div>${link('rack','模块装卸台','rack',tab === 'rack')}</div>`;
  }
  function rack(modules) {
    const all = registry.all();
    const reserved = registry.reserved();
    return `<div class="zw-heading"><div><small>MODULES　/　${modules.length} 已挂载</small><h1>模块装卸台</h1></div>
      <button data-open="dashboard">返回总控台 →</button></div>
      <p>调整顺序会同时更新左栏和总控台。拆下模块仅隐藏入口，保留全部记录。</p>
      <div class="zw-rack">${all.map((module,index) => {
        const mounted = modules.includes(module);
        return `<div class="zw-row" data-slot="${module.id}">${icon(module.id)}
          <small>SLOT ${module.slot}</small><div><strong>${label(module)}</strong><p>${module.detail}</p></div>
          <div class="zw-controls">${[-1,1].map(delta => `<button data-move="${index+delta}" aria-label="${delta < 0 ? '上移' : '下移'}${label(module)}" ${all[index+delta] ? '' : 'disabled'}>${delta < 0 ? '↑' : '↓'}</button>`).join('')}</div>
          <button role="switch" aria-label="挂载${label(module)}" aria-checked="${mounted}" data-switch="${module.id}">${mounted ? '已挂载' : '已拆下'}<i></i></button></div>`;
      }).join('')}</div>
      ${reserved.length?`<div class="zw-section"><h2>预留插槽</h2>尚未接入</div>
      <div class="zw-meters">${reserved.map(module => `<div class="zw-box"><small>SLOT ${module.slot}</small>　${module.name}</div>`).join('')}</div>`:''}`;
  }
  function links(module, tab) {
    return module?.pages?.map(([target,name,old]) =>
      `<button data-open="${target}" data-origin="${module.id}" ${target === tab ? 'aria-current="page"' : ''}>${original ? old : name}</button>`).join('') || '';
  }
  function render(tab) {
    const modules = registry.mounted();
    const owner = registry.owner(tab,S.moduleId);
    const panel = document.getElementById('zwLinks');
    panel.innerHTML = tab === 'vault-index' ? '' : links(owner,tab);
    if (tab === 'rack') return rack(modules);
    if (cores[tab]) return cores[tab][1]({modules,label,icon,heading});
    return owner.render(tab,{label,links});
  }
  function mount(tab,root) {
    if (tab === 'dashboard') return ZhiwoDashboard.mount(root);
    if (tab === 'analysis-lab') return ZhiwoAnalysisLab.mount(root);
    return registry.owner(tab,S.moduleId)?.mount?.(root,tab);
  }
  function bind() {
    for (const id of ['stage','toast']) ZhiwoTerms.watch(document.getElementById(id));
    document.addEventListener('click',event => {
      const button = event.target.closest('button');
      if (!button || !button.closest('#nav,#topbar,#zwLinks,.zw-view')) return;
      const {open,move} = button.dataset;
      if (open) openPanel(open,button.dataset.origin);
      else if (move != null) registry.reorder(button.closest('[data-slot]').dataset.slot,Number(move));
      else if (button.hasAttribute('data-switch')) {
        (button.getAttribute('aria-checked') === 'true' ? registry.unmount : registry.mount)(button.dataset.switch);
      } else if (button.id === 'zwTerms') {
        original = !original;
        try { localStorage.setItem('zhiwo.terms',original ? 'original' : 'factory'); } catch { toast('用词偏好仅本次有效'); }
        renderTop();
        ZhiwoTerms.refresh();
        refreshShell();
      }
    });
    document.addEventListener('change',event => {
      if (event.target.id === 'zwPalette') selectPalette(event.target.value);
    });
    window.addEventListener('zhiwo-modules', () => {
      const owner = registry.owner(S.tab,S.moduleId);
      if (owner && !registry.mounted().includes(owner)) openPanel('dashboard');
      else refreshShell();
    });
  }
  function refreshShell() {
    renderNav();
    const owner = registry.owner(S.tab,S.moduleId);
    if (S.tab === 'analysis-lab') return;
    if (!owner || S.tab === 'vault-index') window.render();
    else $('zwLinks').innerHTML = links(owner,S.tab);
  }
  function persist(key,items) {
    const previous = D[key];
    D[key] = items;
    if (saveLocal(key)) return true;
    if (previous === undefined) delete D[key];
    else D[key] = previous;
    return false;
  }
  return {preferences,nav,render,bind,mount,persist,get original(){ return original; }};
})();
