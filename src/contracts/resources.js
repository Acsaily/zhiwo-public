/* Shared projection and opening bridge for both windows. */
window.ZhiwoResourceHost=(function(){
const R=ZhiwoResources;
function rows(kind,id){
 return R.list(D.resourceHub,R.ref(kind,id)).map(b=>{
 const r=b.resource,target=R.address(r),isLocal=r.provider==='local';let name;
 if(isLocal)name=target.split(/[\\/]/).filter(Boolean).pop()||target;
 else {const u=new URL(target);name=u.pathname.split('/').filter(Boolean).pop()||u.hostname;try{name=decodeURIComponent(name);}catch{}}
 return {...b,target,references:D.resourceHub.bindings.filter(x=>x.resourceId===r.id).map(x=>{const o=R.ownerObject(D,x.owner);return o?.title||o?.name||o?.n||'历史对象';}),name:r.displayName||name,providerName:isLocal?'本地':r.provider==='feishu'?'飞书':'网页'};
 });
}
function groups(kind,id){
 const own=rows(kind,id),obj=R.ownerObject(D,R.ref(kind,id)),parents=[];
 if(kind==='node'&&obj?.skillId)parents.push(R.ref('skill',obj.skillId));
 if(['task','node'].includes(kind)&&obj?.projectId)parents.push(R.ref('project',obj.projectId));
 return {own,shared:parents.map(p=>({name:R.ownerObject(D,p)?.name||R.ownerObject(D,p)?.title||'来源',rows:rows(p.kind,p.id)})).filter(p=>p.rows.length)};
}
return {rows,groups,locate:R.locate,addresses:()=>D.resourceHub.resources.map(R.address),uses:id=>D.resourceHub.bindings.filter(b=>b.resourceId===id).map(b=>{const o=R.ownerObject(D,b.owner);return o?.title||o?.name||o?.n||'历史对象';}),open:(b,r)=>parent.labOpenLinkedResource(b,r),notify:m=>toast(m)};
})();
