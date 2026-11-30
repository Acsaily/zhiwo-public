/* Locator identity is independent of how an object uses the resource. */
(function (g) {
'use strict';
const owners = {skill:'attention', node:'attention', task:'quests', project:'adventures'};
const empty = () => ({resources:[], bindings:[]});
const ref = (kind,id) => ({source:owners[kind],kind,id});
const same = (a,b) => a.source===b.source && a.kind===b.kind && a.id===b.id;
const validId = id => typeof id==='string' && !!id.trim();
function locate(raw) {
  const address=String(raw||'').trim();
  if(!address || /[\u0000-\u001f]/.test(address)) throw Error('请填写有效的资料地址');
  if(/^https?:\/\//i.test(address)) {
    let url;
    try {url=new URL(address);} catch {throw Error('网址不完整，请粘贴完整链接');}
    if(url.username||url.password) throw Error('请使用不含登录凭据的网址');
    return {provider:/(^|\.)(feishu\.cn|larksuite\.com)$/i.test(url.hostname)?'feishu':'web',locator:{url:url.href}};
  }
  if(!/^[a-z]:[\\/]/i.test(address)||/[:*?"<>|]/.test(address.slice(2))||address.split(/[\\/]/).includes('..')) throw Error('请输入完整磁盘路径或 http(s) 网址');
  return {provider:'local',locator:{path:address.replace(/\//g,'\\')}};
}
const address = r => r.locator.path || r.locator.url;
function validate(hub) {
  if(!Array.isArray(hub?.resources)||!Array.isArray(hub.bindings))throw Error('资料关联容器缺失');
  const ids=new Set(),bindings=new Set();
  for(const r of hub.resources) {
    if(!validId(r.id)||ids.has(r.id)||!r.locator||locate(address(r)).provider!==r.provider)throw Error('资料编号或地址无效');
    ids.add(r.id);
  }
  for(const b of hub.bindings){
    if(!validId(b.id)||bindings.has(b.id)||!ids.has(b.resourceId)||!b.owner||!Object.hasOwn(owners,b.owner.kind)||owners[b.owner.kind]!==b.owner.source||!validId(b.owner.id)||typeof b.note!=='string'||!Array.isArray(b.tags)||b.tags.some(t=>typeof t!=='string'))throw Error('资料关联无效');
    bindings.add(b.id);
  }
}
function list(hub,owner){
  if(!owner.id)return [];
  return hub.bindings.filter(b=>same(b.owner,owner)).map(b=>({...b,resource:hub.resources.find(r=>r.id===b.resourceId)}));
}
function replace(hub,owner,rows){
  if(!validId(owner.id)||owners[owner.kind]!==owner.source)throw Error('资料归属无效');
  const resources=[...hub.resources],bindings=hub.bindings.filter(b=>!same(b.owner,owner));
  for(const row of rows){
    const target=locate(row.target);
    const original=hub.bindings.find(b=>b.id===row.id&&same(b.owner,owner));
    if(row.relocate && original){const i=resources.findIndex(r=>r.id===original.resourceId);resources[i]={...resources[i],...target};}
    let r=row.relocate && original?resources.find(r=>r.id===original.resourceId):resources.find(r=>r.provider===target.provider && address(r)===address(target));
    if(!r){r={id:'res-'+crypto.randomUUID(),...target}; resources.push(r);}
    bindings.push({id:original?.id||'link-'+crypto.randomUUID(),owner:{...owner},resourceId:r.id,note:String(row.note||'').trim(),tags:[...new Set((row.tags||[]).map(t=>t.trim()).filter(Boolean))]});
  }
  const out={resources,bindings};validate(out);return out;
}
function ownerObject(d,owner){
  const objects={skill:d.attention?.skills,node:d.attention?.nodes,task:d.quests?.nodes,project:d.adventures};
  return objects[owner.kind]?.find(o=>o.id===owner.id);
}
function clean(d){
  const hub=d.resourceHub;
  const bindings=hub.bindings.filter(b=>ownerObject(d,b.owner));
  return bindings.length===hub.bindings.length?hub:{...hub,bindings};
}
const api={empty,ref,same,locate,address,validate,list,replace,ownerObject,clean};
if(typeof module==='object')module.exports=api;else g.ZhiwoResources=api;
})(globalThis);
