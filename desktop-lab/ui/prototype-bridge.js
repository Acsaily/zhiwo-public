/* Generated-lab-only bridge. Never loaded by the real index.html. */
(() => {
  const original=saveLocal;
  let unknownData={},unknownEnvelope={};
  function keepUnknown(payload){
    unknownData=Object.fromEntries(Object.entries(payload.data||{}).filter(([key])=>!EDITABLE.includes(key)));
    unknownEnvelope=Object.fromEntries(Object.entries(payload).filter(([key])=>!['schema','savedAt','data'].includes(key)));
  }
  // Legacy startup normalizes its cache before this script runs. Keep the native
  // source, not that normalized cache, so unknown fields survive another save.
  keepUnknown(JSON.parse(parent.__LAB_SOURCE_JSON));
  saveLocal=function(){const ok=original();if(ok){parent.labChanged(JSON.stringify(window.labExport()),window.takeForumOperations?.()||[]);queueMicrotask(publishDrafts);}return ok;};
  window.labExport=()=>{const pack=buildStore();return {...unknownEnvelope,...pack,data:{...unknownData,...pack.data}};};
  window.labPendingDrafts=()=>[...diaryDrafts.values()].some(diaryDirty)||forumPendingDrafts().length>0;
  window.labLite=()=>!!fxSet.lite;
  let openingTaskResource=false;
  document.addEventListener('click',async event=>{
    const link=event.target.closest?.('a[data-task-resource],button[data-task-resource]');if(!link)return;
    event.preventDefault();event.stopPropagation();if(openingTaskResource)return;
    openingTaskResource=true;link.setAttribute('aria-busy','true');
    try{
      const result=await parent.labOpenTaskResource({taskId:link.dataset.taskResource,referenceIndex:Number(link.dataset.referenceIndex),resourceKind:link.dataset.resourceKind,expectedPath:link.dataset.resourcePath});
      toast(result.verifiedOnly?'隔离测试：资料已校验，未启动外部应用':'已交给Windows默认应用打开：'+result.fileName);
    }catch(error){toast(String(error?.message||error));}
    finally{openingTaskResource=false;link.removeAttribute('aria-busy');}
  },true);
  document.addEventListener('wheel',event=>{if(!event.ctrlKey)return;event.preventDefault();event.stopPropagation();parent.postMessage({type:'zhiwo-zoom',delta:event.deltaY},'*');},{passive:false});
  document.addEventListener('keydown',event=>{if(event.ctrlKey&&(event.key==='0'||event.key==='`')){event.preventDefault();parent.postMessage({type:'zhiwo-zoom-reset'},'*');}});
  const publishDrafts=()=>parent.labDrafts([...diaryDrafts.values()].filter(diaryDirty).map(d=>({...d})).concat(forumPendingDrafts()));
  window.labPublishDrafts=publishDrafts;
  const updateDraft=updateDiaryDraft;updateDiaryDraft=function(...args){updateDraft(...args);publishDrafts();};
  const saveEntry=saveDiary;saveDiary=function(){const ok=saveEntry();publishDrafts();return ok;};
  const renderEntry=renderDiarySurface;renderDiarySurface=function(){renderEntry();publishDrafts();};
  window.labRestoreDrafts=entries=>{for(const d of entries||[]){if(d?.kind==='forum'&&typeof d.key==='string'&&typeof d.title==='string'&&typeof d.body==='string'){forumDrafts.set(d.key,{...d});continue;}if(d&&validPlanDate(d.date)&&typeof d.title==='string'&&typeof d.body==='string'&&typeof d.base==='string')diaryDrafts.set(d.date,{...d});}const diary=entries?.find(d=>d.kind!=='forum');if(diary)S.diaryDate=diary.date;};
  // Intent hints only, no diary text, task titles or task data cross this channel.
  for(const name of ['showTaskDetail','showIndependentTaskDetail','showProjectTaskDetail','editRoute','editNode']){
    const original=window[name];if(typeof original!=='function')continue;
    window[name]=function(...args){const value=original.apply(this,args);parent.avatarReact?.('lean');return value;};
  }
  // Remove prototype file-writing/import/reset routes: desktop has one storage authority.
  const desktopOnly=()=>toast('桌面版请使用顶部的导入、备份与恢复入口；不会连接或覆盖项目文件。');
  pickFile=reconnectFile=exportData=exportJSON=importJSON=resetLocal=showSaves=desktopOnly;
  fileState='独立桌面库 · 自动保存';fileHandle=null;
  window.labImport=payload=>{if(!applyStore(payload))return {ok:false,error:lastStoreError};keepUnknown(payload);synthetic=payload.data.character?.name==='桌面验证角色 · 合成数据';S.weekMon=synthetic?'2030-01-07':null;renderDataBar();renderTop();render();return {ok:true};};
  let synthetic=JSON.parse(parent.__LAB_SOURCE_JSON).data.character?.name==='桌面验证角色 · 合成数据';
  window.labGo=tab=>{S.tab=tab;S.focusMain=null;S.focusAdventure=null;if(tab==='quest'&&synthetic)S.weekMon='2030-01-07';render();if(tab==='diary')parent.avatarReact?.('lean');};
  document.getElementById('nav').addEventListener('click',()=>{if(S.tab==='diary')parent.avatarReact?.('lean');});
  S.tab='quest';if(synthetic)S.weekMon='2030-01-07';S.focusMain=null;render();renderTop();
  window.__LAB_READY=true;
})();
