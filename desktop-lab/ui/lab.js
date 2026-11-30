'use strict';
const byId=id=>document.getElementById(id),frame=byId('prototype');
const state={revision:0,dirty:false,generation:0,busy:false,ready:false,sourceJson:null,mic:null,autosave:null,draftWrite:Promise.resolve(),recovery:null,feedbackMuted:false,suppressUntilCommit:false,zoom:1};
const zoomKey='zhiwo.ui.zoom.v1';
function clampZoom(v){return Math.min(2,Math.max(0.6,Math.round(v*100)/100));}
async function applyZoom(v){state.zoom=clampZoom(v);try{localStorage.setItem(zoomKey,String(state.zoom));}catch{}try{await invoke('lab_set_zoom',{scale:state.zoom});}catch(error){result('界面缩放不可用：'+String(error),true);}}
function nudgeZoom(delta){applyZoom(state.zoom+(delta>0?-0.1:0.1));}
document.addEventListener('wheel',e=>{if(!e.ctrlKey)return;e.preventDefault();e.stopPropagation();nudgeZoom(e.deltaY);},{passive:false});
addEventListener('message',e=>{if(e.source!==frame.contentWindow)return;if(e.data?.type==='zhiwo-zoom')nudgeZoom(Number(e.data.delta)||0);else if(e.data?.type==='zhiwo-zoom-reset')applyZoom(1);});
addEventListener('keydown',e=>{if(e.ctrlKey&&(e.key==='0'||e.key==='`')){e.preventDefault();applyZoom(1);}});
const invoke=(command,args={})=>window.__TAURI__.core.invoke(command,args);
window.labWaketimeList = (cursor, archive) => invoke('lab_waketime_cycles', { cursor, archive });
window.labWaketimeCycle = (cycleId, archive) => invoke('lab_waketime_cycle', { cycleId, archive });
window.labWaketimePlans = () => invoke('lab_waketime_plans');
window.labWaketimeSaveDraft = (planId, draft) => invoke('lab_waketime_save_draft', { planId, draft });
window.labWaketimePublishPlan = (planId, version) => invoke('lab_waketime_publish_plan', { planId, version });
if (window.zhiwoExperiment) {
  for (const id of ['pickImport', 'toggleAvatar', 'switchAvatar']) byId(id).hidden = true;
}
if (window.zhiwoExperiment || window.zhiwoFitnessIntegrated) {
  window.labFitnessExperiment = (action, payload) => invoke('lab_fitness_experiment', { action, payload });
}
if (window.zhiwoExperiment || window.zhiwoIntegrated) {
  window.labWaketimeIntegration = {
    experiment: Boolean(window.zhiwoExperiment),
    week: start => invoke('lab_waketime_week', { start }),
    review: start => invoke('lab_waketime_review', { start }),
    receive: window.zhiwoExperiment ? () => invoke('lab_waketime_experiment_receive') : null,
  };
}
window.labOpenLinkedResource=async (bindingId,resourceId)=>{
  if(!state.ready||state.fatal||state.recovery||state.busy)throw Error('存档暂不可用');
  await state.autosave.flush();if(state.autosave.error)throw Error('请先重试保存，再打开资料');
  return invoke('lab_open_linked_resource',{bindingId,resourceId});
};
window.labOpenTaskResource=async request=>{
  if(!state.ready||state.fatal||state.recovery||state.busy)throw Error('请先处理存档载入／恢复，再打开资料');
  await state.autosave.flush();if(state.autosave.error)throw Error('当前任务尚未保存，请先重试保存后打开资料');
  return invoke('lab_open_task_resource',{request});
};
function result(message,error=false){byId('operationResult').textContent=message;byId('operationResult').style.color=error?'#96372c':'#294c3e';}
function markDirty(value){state.dirty=value;byId('dirtyState').textContent=state.autosave?.error?'保存失败 · 改动暂留本机，请重试':value?'正在保存到本地数据库……':'已自动保存进 SQLite';postShellStatus();}
function postShellStatus(){
  try{
    const native=byId('nativeState').textContent||'',dirty=byId('dirtyState').textContent||'';
    frame.contentWindow?.postMessage({type:'zhiwo-shell-status',text:(native+' · '+dirty).slice(0,160),error:/失败/.test(dirty)},'*');
  }catch{}
}
function setShellView(view){document.documentElement.dataset.view=view;document.documentElement.dataset.alert=state.recovery?'1':'0';}
window.labChanged=(json,operations=[])=>{if(!state.ready||!state.autosave||state.recovery)return;state.generation++;state.autosave.enqueue(json,state.sourceJson,operations);};
window.labDrafts=entries=>{state.draftWrite=state.draftWrite.catch(()=>{}).then(()=>labJournal.saveDrafts(entries));state.draftWrite.catch(error=>{result(String(error),true);byId('dirtyState').textContent='草稿暂存失败，请不要关闭窗口';});};
function initAutosave(saved){
  let previous=JSON.parse(saved.json).data;
  state.autosave=new NativeAutosave({saved,journal:labJournal,
    commit:async args=>{
      const silent=state.feedbackMuted||state.suppressUntilCommit||!!state.recovery||args.sourceJson!==state.autosave.saved.sourceJson;
      const next=await invoke('lab_save',{json:args.json,expectedRevision:args.expectedRevision,sourceJson:args.sourceJson,operations:args.operations&&args.operations.length?JSON.stringify(args.operations):null}),data=JSON.parse(next.json).data;
      if(!silent){try{const reaction=committedAvatarReaction(previous,data);if(reaction)window.avatarReact?.(reaction);}catch{/* Companion feedback cannot fail a committed save. */}}
      previous=data;state.suppressUntilCommit=false;return next;
    },
    changed:auto=>{state.revision=auto.saved.revision;state.sourceJson=auto.saved.sourceJson;markDirty(!!auto.latest||!!auto.running);if(auto.error)result('自动保存未提交。改动仍在本机暂存，请点“重试保存”；不要导入或回档覆盖。'+String(auto.error),true);else if(!auto.latest&&!auto.running)refreshStatus().catch(error=>result(String(error),true));}
  });
}
function prototypeApi(){if(!state.ready||!frame.contentWindow.__LAB_READY)throw Error('原型尚未就绪');return frame.contentWindow;}
function pendingDrafts(){if(!state.ready)return false;return prototypeApi().labPendingDrafts();}
function showPrototype(){frame.hidden=false;byId('diagnostics').hidden=true;setShellView('app');postShellStatus();}
async function showDiagnostics(){frame.hidden=true;byId('diagnostics').hidden=false;setShellView('diagnostics');await refreshStatus();await refreshHistory();await refreshBackups();const p=await invoke('lab_history_policy');for(const k of ['keepRecent','maxMiB','keepDailyDays'])byId(k).value=p[k];}
function confirmAction(title,text){
  const dialog=byId('confirmDialog');if(dialog.open)return Promise.resolve(false);
  byId('confirmTitle').textContent=title;byId('confirmText').textContent=text;
  return new Promise(resolve=>{
    const finish=value=>{dialog.close();byId('confirmAccept').onclick=null;byId('confirmCancel').onclick=null;dialog.oncancel=null;resolve(value);};
    byId('confirmAccept').onclick=()=>finish(true);byId('confirmCancel').onclick=()=>finish(false);dialog.oncancel=e=>{e.preventDefault();finish(false);};dialog.showModal();
  });
}
async function operation(fn){
  if(state.busy)return;state.busy=true;frame.inert=true;
  for(const id of ['saveNative','reloadNative','exportBackup','pickImport','refreshHistory','backupDatabase','refreshBackups','savePolicy','cleanupHistory'])byId(id).disabled=true;
  try{return await fn();}catch(error){result(String(error?.message||error),true);byId('nativeState').textContent='操作未提交，原实验存档仍保留';}
  finally{state.busy=false;frame.inert=!!state.recovery||!state.ready;for(const id of ['saveNative','reloadNative','exportBackup','pickImport','refreshHistory','backupDatabase','refreshBackups','savePolicy','cleanupHistory'])byId(id).disabled=!!state.fatal;}
}
const bytes=n=>new Intl.NumberFormat('zh-CN',{maximumFractionDigits:1}).format(n/1024/1024)+' MiB';
async function stableStore(){if(state.recovery||pendingDrafts())throw Error('先恢复本机暂存或保存日记／论道草稿，再操作备份和历史。');await state.autosave.flush();await state.draftWrite;}
async function refreshStatus(){
  const status=await invoke('lab_status');
  byId('nativeState').textContent=`本机存档 · 修订 ${status.revision} · ${status.tasks} 个任务 · ${status.diaries} 篇日记`;
  byId('databaseInfo').textContent=`数据库 v${status.databaseVersion} · ${status.snapshots} 份快照 · 库及日志 ${bytes(status.databaseBytes)} · 历史正文 ${bytes(status.historyBytes)} · 去重原件 ${bytes(status.sourceBytes)}。位置：${status.databaseFile}。独立备份：${status.backupDirectory}`;
  postShellStatus();
  return status;
}
async function saveNative(){
  if(state.recovery){
    if(!await confirmAction('恢复本机暂存','这份内容上次未完成入库。恢复会替换当前编辑区，并以新修订保存；数据库历史仍保留。若其他窗口已更新，确认后会重新应用这份暂存。'))return;
    const pending=state.recovery,saved=await invoke('lab_load');
    await loadPrototype({...saved,json:pending.json,sourceJson:pending.sourceJson});initAutosave(saved);state.sourceJson=pending.sourceJson;
    state.autosave.enqueue(JSON.stringify(prototypeApi().labExport()),pending.sourceJson,pending.operations||[]);await state.autosave.retry();state.recovery=null;frame.inert=false;setShellView('app');
    const drafts=await labJournal.drafts();if(drafts?.length)prototypeApi().labRestoreDrafts(drafts);
    markDirty(false);await refreshStatus();result('本机暂存已恢复入库，日记／论道草稿仍需检查后保存或发布。');return state.autosave.saved;
  }
  if(pendingDrafts())throw Error('日记／论道尚有草稿，请先保存、发布或舍弃；已保存的任务仍会自动入库，草稿另留本机暂存。');
  state.autosave.enqueue(JSON.stringify(prototypeApi().labExport()),state.sourceJson);
  const saved=await state.autosave.retry();markDirty(false);
  await refreshStatus();result(`修订 ${saved.revision} 已保存。完整包校验：${saved.checksum}\n未改动网页正式版或源文件。`);return saved;
}
async function loadPrototype(saved){
  state.ready=false;state.revision=saved.revision;state.sourceJson=saved.sourceJson;state.suppressUntilCommit=false;
  window.__LAB_SOURCE_JSON=saved.json;
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('实验原型未能启动；SQLite 未被覆盖')),15000);
    frame.onload=()=>{clearTimeout(timer);if(!frame.contentWindow.__LAB_READY){reject(Error('实验原型启动保护已触发；请保留数据库，不要重置'));return;}resolve();};
    frame.src='prototype.html?revision='+saved.revision;
  });
  window.__LAB_SOURCE_JSON=null;state.ready=true;markDirty(false);showPrototype();await refreshStatus();
}
const historyCursors=[null];let historyIndex=0,historyNext=null;
async function refreshHistory(reset=true){
  if(reset){historyCursors.splice(0,historyCursors.length,null);historyIndex=0;}
  const page=await invoke('lab_history',{before:historyCursors[historyIndex]}),history=page.entries,container=byId('history');container.replaceChildren();
  historyNext=page.hasMore?history.at(-1).revision:null;byId('historyPrev').disabled=historyIndex===0;byId('historyNext').disabled=!page.hasMore;byId('historyPageInfo').textContent=`第 ${historyIndex+1} 页 · 每页最多20份`;
  for(const entry of history){
    const row=document.createElement('div');row.className='history-row';
    const label=document.createElement('span');label.textContent=`修订 ${entry.revision} · ${new Intl.DateTimeFormat('zh-CN',{dateStyle:'short',timeStyle:'medium',timeZone:'Asia/Shanghai'}).format(entry.createdMs)} · ${entry.taskCount}任务/${entry.diaryCount}日记${entry.pinned?' · 保护节点':''}${entry.restoredFrom?' · 恢复自 '+entry.restoredFrom:''}`;
    const button=document.createElement('button');button.textContent='恢复此快照';button.dataset.revision=entry.revision;
    button.onclick=()=>operation(async()=>{
      await stableStore();
      if(!await confirmAction('恢复存档快照',`将载入修订 ${entry.revision}。先备份当前数据库，再新增修订。现有历史及网页原档保留。`))return;
      const saved=await invoke('lab_restore',{revision:entry.revision,expectedRevision:state.revision});await loadPrototype(saved);initAutosave(saved);await labJournal.saveDrafts([]);result(`已恢复为新修订 ${saved.revision}，旧记录仍在。`);
    });row.append(label,button);container.append(row);
  }
}
let backupIndex=0;
const backupReason=reason=>({'manual':'手动备份','before-upgrade-v1-to-v2':'升级前备份','before-business-schema-14':'日常格式升级前备份','before-business-schema-15':'修炼记录升级前备份','before-business-schema-16':'诸世论道升级前备份','before-business-schema-17':'诸世论道 votes/回收站升级前备份','before-business-schema-19':'事务规则恢复前备份','before-business-schema-18':'生长型神通升级前备份','before-history-restore':'回档前备份','before-backup-restore':'恢复前备份','before-history-cleanup':'整理前备份'}[reason]||'本机备份');
async function refreshBackups(reset=true){
  if(reset)backupIndex=0;const all=await invoke('lab_database_backups');backupIndex=Math.min(backupIndex,Math.max(0,Math.ceil(all.length/10)-1));
  const container=byId('databaseBackups');container.replaceChildren();byId('backupsPrev').disabled=backupIndex===0;byId('backupsNext').disabled=(backupIndex+1)*10>=all.length;byId('backupPageInfo').textContent=`共 ${all.length} 份 · 第 ${backupIndex+1} 页 · 列表显示不代表已重新校验`;
  for(const b of all.slice(backupIndex*10,backupIndex*10+10)){
    const row=document.createElement('div');row.className='history-row';const label=document.createElement('span');label.textContent=`${new Date(b.createdMs).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})} · 修订 ${b.revision} · ${bytes(b.bytes)}\n${backupReason(b.reason)}`;label.title=b.databaseFile;
    const check=document.createElement('button');check.textContent='校验';check.onclick=()=>operation(async()=>{const v=await invoke('lab_verify_backup',{id:b.id});result(`独立备份校验通过：修订 ${v.saved.revision}，${v.backup.snapshots} 份快照。\n${v.backup.databaseFile}\nSHA-256：${v.backup.checksum}`);});
    const restore=document.createElement('button');restore.textContent='恢复';restore.onclick=()=>operation(async()=>{
      await stableStore();const v=await invoke('lab_verify_backup',{id:b.id});
      if(!await confirmAction('恢复独立数据库备份',`校验通过。将载入备份修订 ${v.saved.revision} 的内容；先备份当前库，再保存为新修订。当前历史不会被覆盖。是否继续？`))return;
      const saved=await invoke('lab_restore_backup',{id:b.id,expectedRevision:state.revision});await loadPrototype(saved);initAutosave(saved);await labJournal.saveDrafts([]);result('独立备份已恢复为新修订；恢复前的数据库另外保留。');await showDiagnostics();
    });row.append(label,check,restore);container.append(row);
  }
}
async function searchSql(){
  const list=await invoke('lab_search_diary',{query:byId('sqlQuery').value}),container=byId('sqlResults');container.replaceChildren();
  const count=document.createElement('p');count.textContent=`匹配 ${list.length} 篇（最多返回100篇）；仅查询最近保存的实验库。`;container.append(count);
  for(const entry of list){const item=document.createElement('div');item.className='sql-hit';const title=document.createElement('b'),body=document.createElement('p');title.textContent=entry.date+' · '+(entry.title||'无题');body.textContent=entry.body.slice(0,500);item.append(title,body);container.append(item);}
}
async function importFile(file){
  if(state.recovery)throw Error('先处理上次未完成的本机暂存，再导入。');
  if(!file)return;if(file.size>32*1024*1024)throw Error('超过实验版32MiB限制；原件未修改。');
  const original=await file.text();let payload;try{payload=JSON.parse(original.replace(/^\uFEFF/,''));}catch{throw Error('不是有效的整包 JSON');}
  if(!payload?.data||!Number.isInteger(payload.schema)||payload.schema<1||payload.schema>22)throw Error('只接受 schema1～22 的整包导出；不读取浏览器缓存或压缩内部格式。');
  if(pendingDrafts())throw Error('先保存原型中的日记草稿，再进行实验导入。');
  if(!await confirmAction('仅导入实验库',`文件：${file.name}，schema ${payload.schema}。当前实验缓存先保存一份，再在隔离原型里校验升级。原文件、网页真实存档都不改变；导入原文另存实验快照供核对。是否继续？`))return;
  await state.autosave.flush();
  await invoke('lab_database_backup');
  state.feedbackMuted=true;
  try{const response=prototypeApi().labImport(payload);if(!response.ok)throw Error(response.error||'原型未通过兼容校验');
  state.suppressUntilCommit=true;state.sourceJson=original;markDirty(true);await saveNative();result('已校验并保存至独立实验库；导入原文保留，源文件未修改。');}finally{state.feedbackMuted=false;}
}
function stopMicrophone(){const mic=state.mic;if(!mic)return;if(mic.timer)clearTimeout(mic.timer);if(mic.recorder?.state==='recording')mic.recorder.stop();else mic.stream?.getTracks().forEach(t=>t.stop());}
async function testMicrophone(){
  if(state.mic)return;byId('startMic').disabled=true;byId('micState').textContent='等待麦克风授权；未上传数据……';
  let stream;
  try{
    if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw Error('当前 WebView 未提供录音接口，需要原生接入验证');
    stream=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
    const fake=stream.getAudioTracks().every(t=>/fake/i.test(t.label));
    if(window.__LAB_EXPECT_FAKE_MIC__&&!fake){stream.getTracks().forEach(t=>t.stop());throw Error('模拟设备未生效，已停止；没有开始录音');}
    const chunks=[],recorder=new MediaRecorder(stream),mic={stream,recorder,timer:null};state.mic=mic;byId('stopMic').disabled=false;
    recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
    recorder.onstop=()=>{stream.getTracks().forEach(t=>t.stop());clearTimeout(mic.timer);const bytes=chunks.reduce((sum,b)=>sum+b.size,0);chunks.length=0;state.mic=null;byId('startMic').disabled=false;byId('stopMic').disabled=true;byId('micState').textContent=`${fake?'模拟麦克风':'麦克风'}链路结束 · 收到 ${bytes} 字节音频；已停止全部轨道，未播放、未落盘、未上传。${fake?'真实设备授权/音质仍待人工确认。':''}`;};
    recorder.start();byId('micState').textContent='录音中，最多三秒；可立即停止。';mic.timer=setTimeout(stopMicrophone,3000);
  }catch(error){stream?.getTracks().forEach(t=>t.stop());state.mic=null;byId('startMic').disabled=false;byId('stopMic').disabled=true;byId('micState').textContent='未完成录音：'+(error.name||error.message);}
}
window.addEventListener('beforeunload',event=>{stopMicrophone();if(state.busy||state.dirty||pendingDrafts()){event.preventDefault();event.returnValue='';}});
byId('saveNative').onclick=()=>operation(saveNative);
byId('reloadNative').onclick=()=>operation(async()=>{if(state.recovery)throw Error('先处理本机未完成暂存，再重新载入。');if(await confirmAction('重新载入实验库','日记／论道草稿将被替换；已保存内容和网页真实档均不删除。')){await state.autosave.flush();await state.draftWrite;const saved=await invoke('lab_load');if(saved){await loadPrototype(saved);initAutosave(saved);await labJournal.saveDrafts([]);}}});
byId('exportBackup').onclick=()=>operation(async()=>{if(state.recovery||pendingDrafts())throw Error('先处理本机暂存或保存日记／论道草稿，再生成备份。');await state.autosave.flush();const backup=await invoke('lab_backup');result(`已生成 JSON 备份：${backup.packFile}${backup.originalFile?'\n导入原件副本：'+backup.originalFile:''}\n校验：${backup.checksum}`);await showDiagnostics();});
byId('pickImport').onclick=()=>{if(!window.zhiwoExperiment)byId('importFile').click();};
byId('importFile').onchange=event=>{const file=event.target.files[0];event.target.value='';if(!window.zhiwoExperiment)operation(()=>importFile(file));};
byId('showDiagnostics').onclick=()=>operation(showDiagnostics);byId('showPrototype').onclick=showPrototype;
byId('showTasks').onclick=()=>{showPrototype();prototypeApi().labGo('quest');};byId('showDiary').onclick=()=>{showPrototype();prototypeApi().labGo('diary');};
byId('refreshHistory').onclick=()=>operation(refreshHistory);byId('searchSql').onclick=()=>operation(searchSql);
byId('historyNext').onclick=()=>operation(async()=>{if(historyNext!==null){historyCursors[++historyIndex]=historyNext;await refreshHistory(false);}});
byId('historyPrev').onclick=()=>operation(async()=>{if(historyIndex>0){historyIndex--;await refreshHistory(false);}});
byId('refreshBackups').onclick=()=>operation(refreshBackups);
byId('backupsPrev').onclick=()=>operation(async()=>{backupIndex=Math.max(0,backupIndex-1);await refreshBackups(false);});
byId('backupsNext').onclick=()=>operation(async()=>{backupIndex++;await refreshBackups(false);});
byId('backupDatabase').onclick=()=>operation(async()=>{await stableStore();const b=await invoke('lab_database_backup');await showDiagnostics();result(`独立数据库备份已生成并校验：修订 ${b.revision}，${b.snapshots} 份快照，${bytes(b.bytes)}。\n${b.databaseFile}\nSHA-256：${b.checksum}`);});
async function savePolicy(){await invoke('lab_set_history_policy',{policy:Object.fromEntries(['keepRecent','maxMiB','keepDailyDays'].map(k=>[k,Number(byId(k).value)]))});}
byId('savePolicy').onclick=()=>operation(async()=>{await savePolicy();result('历史策略已保存；没有删除任何记录。点“预览并整理历史”并确认后才执行。');});
byId('cleanupHistory').onclick=()=>operation(async()=>{
  await stableStore();await savePolicy();const p=await invoke('lab_cleanup_plan');
  if(!p.removeCount){result('当前没有可整理的历史；保护节点及当前修订保留。'+(p.overBudget?'保护记录超过目标容量，未强行删除。':''));return;}
  if(!await confirmAction('整理存档历史',`保留 ${p.retainedCount} 份（含保护节点与回档来源），整理 ${p.removeCount} 份，历史正文约 ${bytes(p.reclaimableBytes)}。先创建并校验完整数据库备份，成功后才清理；当前内容、原件和独立备份不删除。${p.overBudget?'保护记录超过目标容量，不强制删减。':''}是否继续？`))return;
  const r=await invoke('lab_cleanup_history',{expectedRevision:p.revision});await showDiagnostics();result(`已整理 ${r.removed} 份历史。${r.compacted?'已压实数据库。':'空闲页可复用；本次未压实文件。'}\n整理前完整备份：${r.backup.databaseFile}`);
});
byId('sqlQuery').onkeydown=event=>{if(event.key==='Enter'&&!event.isComposing)operation(searchSql);};
byId('startMic').onclick=testMicrophone;byId('stopMic').onclick=stopMicrophone;
byId('closeLab').onclick=()=>window.__TAURI__.window.getCurrentWindow().close().catch(error=>result(String(error),true));
/* 面板顶栏的「设置」菜单通过同源外壳执行这些动作 */
window.labCommand=name=>{
  const map={save:'saveNative',reload:'reloadNative',exportBackup:'exportBackup',backupDatabase:'backupDatabase',import:'pickImport',diagnostics:'showDiagnostics',quit:'closeLab',toggleAvatar:'toggleAvatar',switchAvatar:'switchAvatar'};
  const id=map[name];if(!id)throw Error('未知桌面操作：'+name);
  byId(id).click();
};
document.documentElement.dataset.view='app';
async function requestClose(event,appWindow){
  event.preventDefault();
  if(state.busy){result('存档操作进行中，请等待完成后退出。');return;}
  if(state.closing)return;state.closing=true;const wasInert=frame.inert;frame.inert=true;
  try{
    try{await state.autosave.flush();await state.draftWrite;}
    catch{if(!await confirmAction('退出前保存未完成','数据库尚未确认保存成功。已有恢复暂存会保留，下次打开可重试；若暂存也失败，请取消退出并先复制重要内容。仍要退出？'))return;stopMicrophone();await appWindow.destroy();return;}
    if((pendingDrafts()||state.recovery)&&!await confirmAction('退出知我','本机暂存会保留，下次打开可恢复；日记／论道草稿不会自动当作正式内容。确认退出？'))return;
    stopMicrophone();await appWindow.destroy();
  }finally{state.closing=false;frame.inert=wasInert;}
}
async function boot(){
  if(!window.__TAURI__?.core?.invoke)throw Error('请运行 Tauri EXE；此页面不能作为普通网页冒充本地数据库验证。');
  const failure=await invoke('lab_startup_error');
  if(failure){state.fatal=true;byId('startupError').hidden=false;byId('startupError').textContent=failure;byId('nativeState').textContent='存档未打开 · 保护性停止';byId('dirtyState').textContent='没有载入默认角色或覆盖存档';for(const id of ['showTasks','showDiary','showDiagnostics','showPrototype','toggleAvatar','historyPrev','historyNext','backupsPrev','backupsNext','searchSql','startMic'])byId(id).disabled=true;return;}
  let saved=await invoke('lab_load');if(!saved){const response=await fetch('sample.json');if(!response.ok)throw Error('合成样例未打包');const json=await response.text();saved=await invoke('lab_save',{json,expectedRevision:0,sourceJson:null});}
  const pending=await labJournal.get();await loadPrototype(saved);initAutosave(saved);
  if(pending&&pending.json!==saved.json){state.recovery=pending;frame.inert=true;result('发现上次未完成入库的本机暂存。编辑区暂时只读，点“重试保存”确认恢复；不会静默覆盖数据库。',true);byId('dirtyState').textContent='有待恢复暂存 · 编辑暂锁';setShellView('app');}
  else if(pending)await labJournal.clear();
  if(!state.recovery&&JSON.parse(saved.json).schema<22){state.suppressUntilCommit=true;state.autosave.enqueue(JSON.stringify(prototypeApi().labExport()),saved.sourceJson);await state.autosave.flush();if(state.autosave.error)throw Error('新神通格式升级未提交，请保留数据库并重试');saved=state.autosave.saved;}
  const drafts=await labJournal.drafts();if(drafts?.length){prototypeApi().labRestoreDrafts(drafts);result(`已找回 ${drafts.length} 份日记／论道草稿；到对应面板检查后保存。草稿不会自动作为正式内容提交。`);}
  try{const savedZoom=Number(localStorage.getItem(zoomKey)||'1');if(Number.isFinite(savedZoom)&&savedZoom!==1)await applyZoom(savedZoom);}catch{}
  const audit=await fetch('avatar-audit.json').then(r=>r.json());byId('avatarInfo').textContent=audit.status==='audited'?`格式：${audit.format}，${audit.textures?.length||0}张纹理；本次会话尚未加载，点顶部“小人预览”查看。`:'本次会话尚未加载模型，点顶部“小人预览”读取已准备的本机资源。';
  try{const appWindow=window.__TAURI__.window.getCurrentWindow();await appWindow.onCloseRequested(event=>requestClose(event,appWindow));}catch{result('关闭提醒未完成注册；请确认保存状态后退出。',true);}
  window.__LAB_SHELL_READY=true;
}
operation(boot);
