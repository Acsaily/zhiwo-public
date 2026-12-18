(() => {
  const definitions = new Map();
  const key = 'zhiwo.modules';
  let saved;
  try { saved = JSON.parse(localStorage.getItem(key)); } catch {}
  const order = [];
  const hidden = new Set();
  function register(module,adapter) {
    if (definitions.has(module.id)) throw Error('模块重复注册 '+module.id);
    definitions.set(module.id, module);
    if (module.reserved) return adapter ? attach(module.id,adapter) : undefined;
    order.push(module.id);
    if (Array.isArray(saved?.hidden) && saved.hidden.includes(module.id)) hidden.add(module.id);
    if (Array.isArray(saved?.order)) {
      const rank = id => saved.order.includes(id) ? saved.order.indexOf(id) : Infinity;
      order.sort((left,right) => rank(left)-rank(right));
    }
  }
  function notify() {
    try { localStorage.setItem(key, JSON.stringify({order, hidden:[...hidden]})); }
    catch { toast('模块偏好仅在本次打开时有效'); }
    window.dispatchEvent(new Event('zhiwo-modules'));
  }
  function attach(id,adapter) {
    const slot=definitions.get(id);
    if (!slot?.reserved || !slot.embed || !['render','renderSummaryCard','exportForAI'].every(key=>typeof adapter?.[key]==='function')) {
      throw Error('插槽不可用或缺少模块接口');
    }
    const {tab,sidebar}=slot.embed;
    definitions.delete(id);
    register({...slot,reserved:false,tab,modern:[tab],
      render:()=>adapter.render({sidebar}),
      mount:root=>adapter.mount?.(root,{sidebar}),
      renderSummaryCard:()=>adapter.renderSummaryCard(),
      exportForAI:()=>adapter.exportForAI()
    });
  }
  function mount(id) {
    if (hidden.delete(id)) notify();
  }
  function unmount(id) {
    if (!order.includes(id) || hidden.has(id)) return;
    hidden.add(id);
    notify();
  }
  function reorder(id, index) {
    const from = order.indexOf(id);
    if (from < 0 || !Number.isInteger(index) || index < 0 || index >= order.length || index === from) return;
    order.splice(from,1);
    order.splice(index,0,id);
    notify();
  }
  const all = () => order.map(id => definitions.get(id));
  const mounted = () => all().filter(module => !hidden.has(module.id));
  const reserved = () => [...definitions.values()].filter(module => module.reserved);
  function owner(tab,preferred) {
    const candidates = [...definitions.values()].filter(module => module.tab === tab || module.pages?.some(page => page[0] === tab));
    const visible = candidates.filter(module => !hidden.has(module.id));
    return visible.find(module => module.id === preferred) || visible[0] || candidates[0];
  }
  window.ZhiwoModules = { register, attach, all, mounted, reserved, owner, mount, unmount, reorder };
})();
