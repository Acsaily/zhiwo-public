const $ = id=>document.getElementById(id);
const uid = ()=>crypto.randomUUID();
const today = ()=>WorkModel.local(Date.now());
const esc = value=>String(value ?? '').replace(/[&<>"']/g,letter=>({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[letter]);
const S = {tab:'dashboard'};
const invoke = window.__TAURI__?.core.invoke;
let D, stop, timer, revision = 0, pending = 0, failed = false;
let saving = Promise.resolve();

function toast(message) {
  clearTimeout(timer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  timer = setTimeout(()=>$('toast').hidden=true,4200);
}
function saveLocal() {
  const body = JSON.stringify(D);
  if (!invoke) {
    try { localStorage.setItem('offline.preview',body); return true; }
    catch { toast('本机空间不足，未保存'); return false; }
  }
  pending++;
  $('status').textContent = '保存中';
  saving = saving.then(async()=>{
    try {
      revision = await invoke('save',{revision,body});
      failed = false;
    } catch (error) {
      failed = true;
      toast(`${error}，请先导出备份`);
    } finally {
      if (!--pending) $('status').textContent = failed ? '未保存，请备份' : '已保存至本机';
    }
  });
  return true;
}
window.addEventListener('beforeunload',event=>{
  if (failed || pending) event.preventDefault();
});
function selectPalette(id) {
  ZhiwoPalettes.apply(id);
  try { localStorage.setItem('zhiwo.palette',id); } catch { toast('仅本次使用此主题'); }
}
function renderTop() {
  $('preferences').innerHTML = ZhiwoShell.preferences();
}
function renderNav() {
  $('nav').innerHTML = ZhiwoShell.nav(S.tab,'0.18.5');
}
function render() {
  stop?.();
  renderNav();
  $('stage').innerHTML = ZhiwoShell.render(S.tab);
  stop = ZhiwoShell.mount(S.tab,$('stage'));
}
function openPanel(tab,moduleId) {
  S.tab = tab;
  S.moduleId = moduleId;
  render();
  window.scrollTo(0,0);
}
function download(name,data) {
  const link = document.createElement('a');
  link.download = `${name}-${today()}.json`;
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),10000);
}
function exportWork() {
  download('zhiwo-mobile',WorkSnapshot.extract(D.workorderBoard));
}
function changeWork(id,action='done') {
  try {
    WorkBoard.save(WorkModel.record(D.workorderBoard,id,action));
    render();
  } catch (error) { toast(error.message); }
}
function editWork(id,line=false) {
  const board = D.workorderBoard;
  const item = board.tasks.find(row=>row.id===id);
  const lines = board.mainlines.filter(row=>WorkModel.active(row) || row.id===item?.mainlineId);
  if (!line && !lines.length) return toast('请先新建一条主线');
  const options = (rows,selected)=>rows.map(row=>
    `<option value="${row.id}" ${row.id===selected?'selected':''}>${esc(row.title)}</option>`).join('');
  const dialog = $('editor');
  dialog.innerHTML = `<form>
    <h2>${line?'新主线':item?'编辑工单':'新工单'}</h2>
    <label>名称<input required autofocus name="title" maxlength="120" value="${esc(item?.title)}"></label>
    ${line?'':`<label>主线<select name="mainline">${options(lines,item?.mainlineId)}</select></label>
      <label>排期<input type="date" name="date" value="${item?item.scheduledDate||'':today()}"></label>`}
    <label>价值度<select name="tier">${options(WorkModel.reportTiers(board),item?.valueTierId||'daily')}</select></label>
    <div class="zw-controls">${item?'<button type="button" id="remove">删除</button><button type="button" id="push">推进 +1</button>':''}
    <button type="button" id="cancel">取消</button><button type="submit">保存</button></div></form>`;
  $('cancel').onclick = ()=>dialog.close();
  if (item) {
    $('push').onclick = ()=>{ dialog.close(); changeWork(id,'push'); };
    $('remove').onclick = ()=>{
      if (!confirm('确认删除这条工单及其推进记录？')) return;
      WorkBoard.save(WorkModel.retire(board,'tasks',id));
      dialog.close();
      render();
    };
  }
  dialog.querySelector('form').onsubmit = event=>{
    event.preventDefault();
    const fields = new FormData(event.target);
    const changes = {title:fields.get('title'),valueTierId:fields.get('tier')};
    if (item) changes.id = id;
    if (!line) Object.assign(changes,{mainlineId:fields.get('mainline'),scheduledDate:fields.get('date') || null});
    try {
      WorkBoard.save(WorkModel.put(board,line?'mainlines':'tasks',changes));
      dialog.close();
      render();
    } catch (error) { toast(error.message); }
  };
  dialog.showModal();
}
async function start() {
  let body;
  if (invoke) [revision,body] = await invoke('load');
  else body = localStorage.getItem('offline.preview');
  const data = JSON.parse(body);
  D = data ? Offline.restore(data) : Offline.blank();
  $('status').textContent = invoke?'本机 SQLite':'浏览器预览';
  $('load').onclick = ()=>$('file').click();
  $('backup').onclick = ()=>download('zhiwo-backup',{format:'zhiwo-offline-v1',data:D});
  $('file').onchange = async event=>{
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      const pack = JSON.parse(await file.text());
      const {next,description,tab} = Offline.preview(D,pack);
      if (!confirm(`${description}。确定继续？`)) return;
      const previous = D;
      D = next;
      if (!saveLocal()) { D = previous; return; }
      openPanel(tab);
    } catch { toast('导入失败，请检查备份格式及内容'); }
  };
  ZhiwoShell.bind();
  $('zwDock').innerHTML = ZhiwoDockArt;
  renderTop();
  render();
}
start().catch(error=>{
  $('status').textContent = '未能打开本机记录';
  $('stage').textContent = String(error);
});
