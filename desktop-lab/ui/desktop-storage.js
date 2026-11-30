/* Desktop-only adapter. Business packs never touch browser Web Storage.
   Legacy synchronous validation/rollback uses session memory; SQLite is the
   durable authority, with the existing IndexedDB pending-write journal. */
(() => {
  'use strict';
  const memory=new Map();
  const preferences=new Set(['zhiwo.theme','zhiwo.fx']);
  const source=parent.__LAB_SOURCE_JSON;
  if(typeof source!=='string')throw Error('桌面启动缺少数据库存档；拒绝使用浏览器旧缓存');
  memory.set('zhiwo.store',source);
  memory.set('zhiwo.language-n1.installed.v1',JSON.stringify({version:1}));
  window.desktopStorage={
    getItem(key){return preferences.has(key)?localStorage.getItem(key):(memory.get(key)??null);},
    setItem(key,value){if(preferences.has(key))localStorage.setItem(key,String(value));else memory.set(key,String(value));},
    removeItem(key){if(preferences.has(key))localStorage.removeItem(key);else memory.delete(key);}
  };
})();
