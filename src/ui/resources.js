(function(g){
'use strict';
const host=()=>g.ZhiwoResourceHost||g.parent.ZhiwoResourceHost;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const purposes=['参考资料','成果','教材','输入资料','检查清单'];
function row(b={}){
 return `<div class="resource-row" data-binding="${esc(b.id)}"><label>用途备注<input data-use list="resource-notes" placeholder="选填，如先看第 3 章" value="${esc(b.note)}"></label><label>资料地址<input data-target list="resource-addresses" placeholder="粘贴文件、文件夹路径或网页链接" value="${esc(b.target)}"></label><button type="button" class="btn mini" data-remove-link aria-label="移除这条关联">移除</button><details><summary>标签${b.tags?.length?' · '+b.tags.length:''}</summary><label>自定义标签<input data-tags placeholder="多个标签用逗号隔开" value="${esc((b.tags||[]).join('，'))}"></label><div class="resource-presets">${['参考资料','成果','教材','检查清单'].map(tag=>`<button type="button" class="btn mini" data-tag-preset="${esc(tag)}">${esc(tag)}</button>`).join('')}</div></details>${b.references?.length>1?`<details><summary>共用地址</summary><label><input type="checkbox" data-relocate> 同步更换以下 ${b.references.length} 处的地址</label><small>${esc(b.references.join('、'))}</small></details>`:''}</div>`;
}
function editor(kind,id){
 const rows=host().rows(kind,id),options=a=>a.map(x=>`<option value="${esc(x)}"></option>`).join('');
 return `<fieldset class="resource-editor"><legend>关联资料</legend><datalist id="resource-notes">${options(purposes)}</datalist><datalist id="resource-addresses">${options(host().addresses())}</datalist><div data-resource-rows>${rows.map(row).join('')}</div><button type="button" class="btn mini" data-add-link>＋ 添加一条关联</button>${host().groups(kind,id).shared.map(p=>`<details><summary>${esc(p.name)}的共用资料 · ${p.rows.length} 份</summary>${links(p.rows)}</details>`).join('')}</fieldset>`;
}
function read(container){
 const rows=[...container.querySelectorAll('.resource-editor .resource-row')].map(el=>({id:el.dataset.binding,note:el.querySelector('[data-use]').value,target:el.querySelector('[data-target]').value,relocate:!!el.querySelector('[data-relocate]')?.checked,tags:el.querySelector('[data-tags]').value.split(/[,，]/).map(s=>s.trim()).filter(Boolean)}));
 rows.forEach(r=>host().locate(r.target));
 return rows;
}
function links(rows){
 return rows.map(r=>`<div class="resource-entry"><button type="button" class="resource-open" title="${esc(r.target)}" data-open-link="${esc(r.id)}" data-resource-id="${esc(r.resourceId)}">${esc(r.name)} ↗</button><small>${esc([r.providerName,r.note,...r.tags].filter(Boolean).join(' · '))}</small><details><summary>地址与引用</summary><p>${esc(r.target)}</p><p>${esc(host().uses(r.resourceId).join('、'))}</p></details></div>`).join('');
}
function display(kind,id){
 const {own,shared}=host().groups(kind,id);
 if(!own.length&&!shared.length)return '';
 return `<section class="resource-list"><b>关联资料</b>${links(own)}${shared.map(({name,rows})=>`<details><summary>${esc(name)}的共用资料 · ${rows.length} 份</summary>${links(rows)}</details>`).join('')}</section>`;
}
g.document.addEventListener('click',async e=>{
 const button=e.target.closest?.('[data-add-link],[data-remove-link],[data-open-link],[data-tag-preset]');if(!button)return;
 if(button.hasAttribute('data-tag-preset')){const input=button.closest('.resource-row').querySelector('[data-tags]');input.value=[...new Set([...input.value.split(/[,，]/).map(t=>t.trim()).filter(Boolean),button.dataset.tagPreset])].join('，');return;}
 if(button.hasAttribute('data-add-link')){
  const rows=button.closest('.resource-editor').querySelector('[data-resource-rows]');rows.insertAdjacentHTML('beforeend',row());rows.lastElementChild.querySelector('[data-target]').focus();
 }else if(button.hasAttribute('data-remove-link'))button.closest('.resource-row').remove();
 else try{await host().open(button.dataset.openLink,button.dataset.resourceId);}catch(error){host().notify(error.message||String(error));}
});
g.ZhiwoResourceUI={editor,read,display};
})(globalThis);
