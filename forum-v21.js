/* 桌面0.8 · 诸世论道 v2：本机日期即身份，不是联网论坛或可信时钟认证。
   v2 新增：已实现三票裁决、三票不通过打回、当天可改票、不通过理由、
   删除改为只读回收站（保留全部内容）、论道广场/待裁决/已实现/已删除四分类。
   表决变更需要桌面端在保存时附带操作凭据（forumOps），由 Rust 在事务前重算校验。 */
const FORUM_REASON_MAX = 500, FORUM_DELETE_REASON_MAX = 2000, FORUM_SUMMARY_MAX = 2000, FORUM_RELEASE_MAX = 64;
const forumOps = [];
function forumTakeOperations(){ const list = forumOps.splice(0, forumOps.length); return list; }
window.takeForumOperations = forumTakeOperations;
function forumIdentity(date=today()){return date.slice(2).replace(/-/g,'');}
function forumCodePoints(s){return [...String(s)].length;}
function forumTextValid(value,max){return typeof value==='string'&&value.trim().length>0&&forumCodePoints(value.trim())<=max;}
function forumDay(date){return typeof date==='string'&&validPlanDate(date);}
function forumAddDays(date,days){
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date||''));if(!m)return '';
  const d=new Date(Date.UTC(Number(m[1]),Number(m[2])-1,Number(m[3])));
  d.setUTCDate(d.getUTCDate()+days);
  return d.toISOString().slice(0,10);
}
function forumUnlockDate(date){return forumAddDays(date,1);}
function forumIdentityOf(value){return !!value&&forumDay(value.date)&&value.author===forumIdentity(value.date);}
/* 旧 v1（schema16）结构与裁决规则：仅用于一次性升级校验与历史备份兼容。 */
function forumValidateV1(f){
  const ids=new Set(),fail=()=>({ok:false});
  function request(r,postDate,complete=false){
    if(!r||!forumIdentityOf(r)||r.date<postDate||typeof r.reason!=='string'||!r.reason.trim()||r.reason.length>2000||!Array.isArray(r.approvals)||r.approvals.length>(complete?3:2))return false;
    const seen=new Set();return r.approvals.every(a=>forumIdentityOf(a)&&a.date>r.date&&!seen.has(a.date)&&!!seen.add(a.date))&&(!complete||r.approvals.length===3);
  }
  for(const p of f.posts){
    if(!p||typeof p.id!=='string'||!p.id||ids.has(p.id)||!forumIdentityOf(p)||typeof p.title!=='string'||!p.title.trim()||p.title.length>120||typeof p.body!=='string'||!p.body.trim()||p.body.length>30000||!Array.isArray(p.replies)||!Array.isArray(p.votes)||(p.deletion!==undefined&&!request(p.deletion,p.date)))return fail();
    ids.add(p.id);
    const targets=new Map([[p.id,p.date]]);
    for(const r of p.replies){if(!r||typeof r.id!=='string'||!r.id||ids.has(r.id)||!forumIdentityOf(r)||typeof r.body!=='string'||!r.body.trim()||r.body.length>10000||typeof r.targetId!=='string'||!targets.has(r.targetId)||r.date<targets.get(r.targetId))return fail();ids.add(r.id);targets.set(r.id,r.date);}
    const votes=new Set();for(const v of p.votes){const k=v?.targetId+'|'+v?.date;if(!v||!forumIdentityOf(v)||!targets.has(v.targetId)||v.date<targets.get(v.targetId)||![1,-1].includes(v.value)||votes.has(k))return fail();votes.add(k);}
  }
  for(const r of f.removed)if(!r||typeof r.id!=='string'||!r.id||ids.has(r.id)||!forumDay(r.postDate)||!forumDay(r.date)||!request(r.deletion,r.postDate,true)||r.date!==r.deletion.approvals[2].date||Object.keys(r).some(k=>!['id','postDate','date','deletion'].includes(k)))return fail();else ids.add(r.id);
  return {ok:true};
}
/* v2 表决票：同意票只允许 date/author；不通过票可带选填理由。 */
function forumValidVote(v,requestDate,approval){
  if(!v||!forumIdentityOf(v)||v.date<=requestDate)return false;
  const keys=Object.keys(v);
  if(approval)return keys.every(k=>k==='date'||k==='author');
  if(keys.some(k=>!['date','author','reason'].includes(k)))return false;
  if(v.reason!==undefined)return typeof v.reason==='string'&&forumTextValid(v.reason,FORUM_REASON_MAX)&&v.reason.trim()===v.reason;
  return true;
}
function forumRequestKeys(kind){return kind==='deletion'?['requestId','date','author','reason','approvals','rejections']:['requestId','date','author','summary','releaseVersion','approvals','rejections'];}
function forumValidRequest(r,kind){
  if(!r||!forumIdentityOf(r))return false;
  const keys=Object.keys(r);
  if(keys.some(k=>!forumRequestKeys(kind).includes(k)))return false;
  if(r.requestId!==undefined&&(typeof r.requestId!=='string'||!r.requestId.trim()||r.requestId.length>120))return false;
  if(kind==='deletion'){if(!forumTextValid(r.reason,FORUM_DELETE_REASON_MAX)||r.reason.trim()!==r.reason)return false;}
  else{
    if(!forumTextValid(r.summary,FORUM_SUMMARY_MAX)||r.summary.trim()!==r.summary)return false;
    if(r.releaseVersion!==undefined&&(typeof r.releaseVersion!=='string'||!r.releaseVersion.trim()||forumCodePoints(r.releaseVersion.trim())>FORUM_RELEASE_MAX||r.releaseVersion.trim()!==r.releaseVersion))return false;
  }
  if(!Array.isArray(r.approvals))return false;
  if(r.rejections!==undefined&&!Array.isArray(r.rejections))return false;
  const approvals=r.approvals,rejections=r.rejections||[];
  if(approvals.length>3||rejections.length>3)return false;
  const seen=new Set();
  for(const a of approvals){if(!forumValidVote(a,r.date,true)||seen.has(a.date))return false;seen.add(a.date);}
  for(const rej of rejections){if(!forumValidVote(rej,r.date,false)||seen.has(rej.date))return false;seen.add(rej.date);}
  if(rejections.length===3)return false; /* 三票不通过必须已经打回，不能留在最终存档里 */
  if(approvals.length===3){
    if(rejections.length>2)return false;
    const third=approvals[2].date;
    if(rejections.some(rej=>rej.date>=third))return false;
  }else if(approvals.length>2||rejections.length>2)return false;
  return true;
}
function forumIsDeleted(p){return !!p&&!!p.deletion&&Array.isArray(p.deletion.approvals)&&p.deletion.approvals.length===3;}
function forumIsImplemented(p){return !!p&&!forumIsDeleted(p)&&!!p.implemented&&Array.isArray(p.implemented.approvals)&&p.implemented.approvals.length===3;}
function forumPendingRequest(p){
  if(!p||forumIsDeleted(p))return null;
  if(p.deletion&&Array.isArray(p.deletion.approvals)&&p.deletion.approvals.length<3)return {kind:'deletion',request:p.deletion};
  if(p.implemented&&Array.isArray(p.implemented.approvals)&&p.implemented.approvals.length<3)return {kind:'implementation',request:p.implemented};
  return null;
}
function forumCurrentVote(request,date=today()){
  if((request.approvals||[]).some(v=>v.date===date))return 'approve';
  if((request.rejections||[]).some(v=>v.date===date))return 'reject';
  return null;
}
function migrateForumV17(data,initialize=false){
  if(initialize&&data.forum===undefined)data.forum={version:2,posts:[],removed:[]};
  const f=data.forum,fail=()=>({ok:false,errors:['诸世论道结构、日期、身份或裁决记录无效']});
  if(!f||!Array.isArray(f.posts)||!Array.isArray(f.removed))return fail();
  if(f.version===1){
    if(!initialize)return fail();
    const migrated=forumValidateV1(f);if(!migrated.ok)return fail();
    f.version=2;return {ok:true,migrated:true};
  }
  if(f.version!==2)return fail();
  const ids=new Set(),unique=id=>{if(typeof id!=='string'||!id||ids.has(id))return false;ids.add(id);return true;};
  for(const p of f.posts){
    if(!p||!unique(p.id)||!forumIdentityOf(p)||!forumTextValid(p.title,120)||!forumTextValid(p.body,30000))return fail();
    if(Object.keys(p).some(k=>!['id','date','author','title','body','replies','votes','deletion','implemented'].includes(k)))return fail();
    if(!Array.isArray(p.replies)||!Array.isArray(p.votes))return fail();
    if(p.deletion!==undefined&&!forumValidRequest(p.deletion,'deletion'))return fail();
    if(p.implemented!==undefined&&!forumValidRequest(p.implemented,'implementation'))return fail();
    const deleted=forumIsDeleted(p),implemented=forumIsImplemented(p);
    const pending=forumPendingRequest(p);
    if(pending&&p.deletion&&Array.isArray(p.deletion.approvals)&&p.deletion.approvals.length<3&&p.implemented&&Array.isArray(p.implemented.approvals)&&p.implemented.approvals.length<3)return fail();
    const targets=new Map([[p.id,p.date]]);
    for(const r of p.replies){if(!r||!unique(r.id)||!forumIdentityOf(r)||!forumTextValid(r.body,10000)||typeof r.targetId!=='string'||!targets.has(r.targetId)||r.date<targets.get(r.targetId))return fail();if(Object.keys(r).some(k=>!['id','targetId','date','author','body'].includes(k)))return fail();targets.set(r.id,r.date);}
    const votes=new Set();for(const v of p.votes){const k=v?.targetId+'|'+v?.date;if(!v||!forumIdentityOf(v)||!targets.has(v.targetId)||v.date<targets.get(v.targetId)||![1,-1].includes(v.value)||votes.has(k))return fail();if(Object.keys(v).some(k=>!['targetId','date','author','value'].includes(k)))return fail();votes.add(k);}
    if(deleted){
      const deleteDate=p.deletion.approvals[2].date;
      if(p.implemented&&!implemented)return fail();
      if(implemented&&p.implemented.approvals[2].date>p.deletion.date)return fail();
      for(const r of p.replies)if(r.date>deleteDate)return fail();
      for(const v of p.votes)if(v.date>deleteDate)return fail();
    }else if(implemented&&p.deletion&&p.deletion.date<p.implemented.approvals[2].date)return fail();
  }
  for(const r of f.removed){
    if(!r||!unique(r.id)||!forumDay(r.postDate)||!forumDay(r.date))return fail();
    if(Object.keys(r).some(k=>!['id','postDate','date','deletion'].includes(k)))return fail();
    const d=r.deletion;
    if(!d||!forumIdentityOf(d)||d.date<r.postDate||!forumTextValid(d.reason,FORUM_DELETE_REASON_MAX)||!Array.isArray(d.approvals)||d.approvals.length!==3)return fail();
    if(Object.keys(d).some(k=>!['date','author','reason','approvals'].includes(k)))return fail();
    const seen=new Set();
    for(const a of d.approvals)if(!forumValidVote(a,d.date,true)||seen.has(a.date))return fail();else seen.add(a.date);
    if(r.date!==d.approvals[2].date)return fail();
  }
  return {ok:true};
}
const forumDrafts=new Map();
function forumDraft(key){return forumDrafts.get(key)||{kind:'forum',key,title:'',body:''};}
function forumPendingDrafts(){return [...forumDrafts.values()].filter(d=>d.title.trim()||d.body.trim());}
function forumDraftChanged(key,field,value){const d={...forumDraft(key),[field]:value};forumDrafts.set(key,d);if(typeof window.labPublishDrafts==='function')window.labPublishDrafts();}
function forumPost(id){return D.forum.posts.find(p=>p.id===id);}
function forumTarget(p,id){return p&&(p.id===id?p:p.replies.find(r=>r.id===id));}
function forumWritable(p){return !!p&&!forumIsDeleted(p)&&p.date<=today();}
function forumTransaction(op,change){
  if(loadBlocked){toast('当前存档处于保护状态，不能保存。');return false;}
  const old=D.forum,oldDirty=dirty;D.forum=JSON.parse(JSON.stringify(old));
  try{change();const check=migrateForumV17(D);if(!check.ok)throw Error(check.errors[0]);if(op)forumOps.push(op);if(!saveLocal()){if(op)forumOps.pop();D.forum=old;dirty=oldDirty;return false;}}
  catch(e){if(op&&forumOps.length&&forumOps[forumOps.length-1]===op)forumOps.pop();D.forum=old;dirty=oldDirty;toast('未能保存论道内容，原记录与草稿已保留。');return false;}
  if(typeof window.labExport!=='function')forumTakeOperations();
  renderDataBar();return true;
}
function forumRequestId(kind){return nextId('forum-request-'+kind+'-');}
function publishForumPost(title,body){
  title=String(title||'').trim();body=String(body||'').trim();if(!title||title.length>120||!body||body.length>30000){toast('帖名1～120字，正文1～30000字。');return false;}
  const date=today(),id=nextId('forum-post-');
  if(!forumTransaction(null,()=>D.forum.posts.push({id,date,author:forumIdentity(date),title,body,replies:[],votes:[]})))return false;
  forumDrafts.delete('new');S.forumPost=id;S.forumPage=0;render();forumPublishDrafts();return id;
}
function publishForumReply(postId,targetId,body){
  const p=forumPost(postId),t=forumTarget(p,targetId);body=String(body||'').trim();const date=today();
  if(!forumWritable(p)){toast('此帖已删除，只读回看，不能再回复。');return false;}
  if(!t||t.date>date){toast('只能回复不晚于今天的内容；未来日期不可回复。');return false;}
  if(!body||body.length>10000){toast('回帖1～10000字。');return false;}
  const id=nextId('forum-reply-');if(!forumTransaction(null,()=>forumPost(postId).replies.push({id,targetId,date,author:forumIdentity(date),body})))return false;
  forumDrafts.delete(postId+'|'+targetId);S.forumReplyTarget=postId;S.forumReplyPage=Math.floor((forumPost(postId).replies.length-1)/20);render();forumPublishDrafts();return id;
}
function forumVote(postId,targetId,value){
  const p=forumPost(postId),t=forumTarget(p,targetId),date=today();if(!forumWritable(p)||!t||t.date>date||![1,-1].includes(value))return false;
  const ok=forumTransaction(null,()=>{const p=forumPost(postId),v=p.votes.find(v=>v.targetId===targetId&&v.date===date);if(v){if(v.value===value)p.votes=p.votes.filter(x=>x!==v);else v.value=value;}else p.votes.push({targetId,date,author:forumIdentity(date),value});});if(ok)render();return ok;
}
function requestForumDeletion(id,reason){
  const p=forumPost(id),date=today();reason=String(reason||'').trim();if(!p||forumIsDeleted(p)||forumPendingRequest(p)||!reason||reason.length>2000)return false;
  if(reason.trim()!==reason)reason=reason.trim();
  const requestId=forumRequestId('deletion');
  const ok=forumTransaction({action:'request',kind:'deletion',postId:id,requestId,date,reason},()=>{forumPost(id).deletion={requestId,date,author:forumIdentity(date),reason,approvals:[],rejections:[]};});
  if(ok){closeDlg();render();toast('删帖申请已移入待裁决，仍可查看与交流。');}return ok;
}
function requestForumImplementation(id,summary,releaseVersion){
  const p=forumPost(id),date=today();summary=String(summary||'').trim();releaseVersion=String(releaseVersion||'').trim();
  if(!p||forumIsDeleted(p)||forumPendingRequest(p)||forumIsImplemented(p))return false;
  if(!summary||forumCodePoints(summary)>FORUM_SUMMARY_MAX){toast('实现说明必填，最多 2000 字。');return false;}
  if(releaseVersion&&forumCodePoints(releaseVersion)>FORUM_RELEASE_MAX){toast('版本号最多 64 字，可留空。');return false;}
  const requestId=forumRequestId('implementation'),request={requestId,date,author:forumIdentity(date),summary,approvals:[],rejections:[]};if(releaseVersion)request.releaseVersion=releaseVersion;
  const op={action:'request',kind:'implementation',postId:id,requestId,date,summary};if(releaseVersion)op.releaseVersion=releaseVersion;
  const ok=forumTransaction(op,()=>{forumPost(id).implemented=request;});
  if(ok){closeDlg();render();toast('已提交「标记已实现」申请，待未来三位道友表决。');}return ok;
}
function forumVoteWouldFinish(postId,kind,vote){
  const p=forumPost(postId),request=kind==='deletion'?p?.deletion:p?.implemented,date=today();
  if(!request||forumIsDeleted(p)||date<=request.date)return false;
  const approvals=request.approvals||[],rejections=request.rejections||[];
  const myApprove=approvals.some(v=>v.date===date),myReject=rejections.some(v=>v.date===date);
  return vote==='approve'?!myApprove&&approvals.length===2:!myReject&&rejections.length===2;
}
function forumVoteRequest(postId,kind,vote,reasonRaw,editDate=null){
  const p=forumPost(postId),request=kind==='deletion'?p?.deletion:p?.implemented,date=today();
  if(!p||!request||forumIsDeleted(p)||Array.isArray(request.approvals)&&request.approvals.length===3)return false;
  if(date<=request.date){toast('申请日当天不计票，明日起可表决。');return false;}
  const reason=vote==='reject'?String(reasonRaw||'').trim():'';
  if(vote==='reject'&&reason&&forumCodePoints(reason)>FORUM_REASON_MAX){toast('不通过理由最多 500 字。');return false;}
  const approvals=request.approvals||[],rejections=request.rejections||[];
  const myApprove=approvals.some(v=>v.date===date),myReject=rejections.some(v=>v.date===date);
  if(editDate){
    if(editDate!==date){toast('日期已变化，昨日表决已锁定。请刷新后以今日身份表决。');return false;}
    if(!myApprove&&!myReject){toast('今日表决状态已变化，请刷新后再试。');return false;}
  }else if(myApprove||myReject){toast('修改今日表决必须保留原表决日期，请刷新后再试。');return false;}
  if(vote==='approve'&&myApprove){toast('今日已表决：同意。');return false;}
  if(vote==='reject'&&myReject){const mine=rejections.find(v=>v.date===date);if((mine.reason||'')===reason){toast('今日表决与理由未变化。');return false;}}
  const run=()=>{
    const op={action:'vote',kind,postId,vote,date};if(editDate)op.editDate=editDate;if(vote==='reject'&&reason)op.reason=reason;
    const ok=forumTransaction(op,()=>{
      const p2=forumPost(postId),req=kind==='deletion'?p2.deletion:p2.implemented;
      req.rejections=Array.isArray(req.rejections)?req.rejections:[];
      req.approvals=req.approvals.filter(v=>v.date!==date);
      req.rejections=req.rejections.filter(v=>v.date!==date);
      if(vote==='approve')req.approvals.push({date,author:forumIdentity(date)});
      else req.rejections.push({date,author:forumIdentity(date),...(reason?{reason}:{})});
      if(vote==='reject'&&req.rejections.length===3){if(kind==='deletion')delete p2.deletion;else delete p2.implemented;}
    });
    if(!ok)return;
    const after=forumPost(postId),current=kind==='deletion'?(after&&after.deletion):(after&&after.implemented);
    if(kind==='deletion'&&forumIsDeleted(after))toast('三世共裁，帖子已移入「已删除」，内容保留、只读回看。');
    else if(kind==='implementation'&&forumIsImplemented(after))toast('三世共裁，帖子已标记为「已实现」。');
    else if(!current)toast(kind==='deletion'?'三世打回，删帖申请已撤销。帖子仍在论道广场。':'三世打回，已实现申请已撤销。帖子仍未标记为已实现。');
    else toast(forumCurrentVote(current,date)==='approve'?'今日已表决：同意。':reason?'今日已表决：不通过（已记录理由）。':'今日已表决：不通过。');
    if(kind==='deletion'&&forumIsDeleted(after))for(const key of forumDrafts.keys())if(key.startsWith(postId+'|'))forumDrafts.delete(key);
    if(S.forumReasonDrafts)delete S.forumReasonDrafts[postId+'|'+kind];
    closeDlg();render();if(kind==='deletion'&&forumIsDeleted(after))forumPublishDrafts();
  };
  run();return true;
}
function forumPublishDrafts(){if(typeof window.labPublishDrafts==='function')window.labPublishDrafts();}
function forumAskDelete(id){const p=forumPost(id);if(!p||forumIsDeleted(p)||forumPendingRequest(p))return;form('申请删除此帖',[{k:'reason',label:'请说明封帖缘由（必填）',type:'textarea'}],v=>requestForumDeletion(id,v.reason));}
function forumAskImplement(id){const p=forumPost(id);if(!p||forumIsDeleted(p)||forumPendingRequest(p)||forumIsImplemented(p))return;form('申请标记为已实现',[{k:'summary',label:'实现说明（必填，一句话即可，例如「0.8.0 已加入四分类与表决」）',type:'textarea'},{k:'releaseVersion',label:'版本号（选填）',type:'text'}],v=>requestForumImplementation(id,v.summary,v.releaseVersion));}
function forumAskVote(postId,kind,vote,editDate){
  if(editDate&&editDate!==today()){toast('日期已变化，昨日表决已锁定。请刷新后以今日身份表决。');return false;}
  const key=postId+'|'+kind,reason=vote==='reject'?(S.forumReasonDrafts&&S.forumReasonDrafts[key]||''):'';
  if(forumVoteWouldFinish(postId,kind,vote))confirmBox('此次表决将完成裁决，生效后不能再改。确认提交？',()=>forumVoteRequest(postId,kind,vote,reason,editDate||null));
  else forumVoteRequest(postId,kind,vote,reason,editDate||null);
  return true;
}
function forumReasonInput(key,value){S.forumReasonDrafts=S.forumReasonDrafts||{};S.forumReasonDrafts[key]=value;}
function forumOpen(id){S.forumPost=id;S.forumReplyTarget=id;S.forumReplyPage=0;render();window.scrollTo?.(0,0);}
function forumDraftTarget(key){for(const p of D.forum.posts){if(forumIsDeleted(p))continue;if(key.startsWith(p.id+'|')){const id=key.slice(p.id.length+1);if(forumTarget(p,id))return {postId:p.id,targetId:id};}}return null;}
function forumResumeDraft(key){if(key==='new'){S.forumPost=null;S.forumCompose=true;}else{const t=forumDraftTarget(key);if(!t)return;S.forumPost=t.postId;S.forumReplyTarget=t.targetId;}closeDlg();render();}
function forumDiscardDraft(key){confirmBox('舍弃这份尚未发布的论道草稿？正式帖子不受影响。',()=>{forumDrafts.delete(key);forumPublishDrafts();render();});}
function forumShowDrafts(){planningDialog(`<h4>论道草稿 · 尚未发布</h4>${forumPendingDrafts().map(d=>`<section class="forum-compose"><b>${esc(d.title||'回帖草稿')}</b><textarea readonly aria-label="草稿原文">${esc(d.body)}</textarea>${d.key==='new'||forumDraftTarget(d.key)?`<button class="btn mini" data-key="${esc(d.key)}" onclick="forumResumeDraft(this.dataset.key)">继续写</button>`:'<p class="note">原帖或楼层已不存在，可复制草稿留存。</p>'}<button class="btn mini" data-key="${esc(d.key)}" onclick="forumDiscardDraft(this.dataset.key)">舍弃草稿</button></section>`).join('')}<div class="dlgfoot"><button class="btn" onclick="closeDlg()">关闭</button></div>`);}
function forumList(filter='all'){S.forumPost=null;S.forumFilter=filter;S.forumPage=0;render();}
function forumReplyTo(id){S.forumReplyTarget=id;render();$('forumReplyBody')?.focus?.();}
function forumSearch(value){S.forumSearch=value;S.forumPage=0;render();const el=$('forumSearch');el?.focus?.();el?.setSelectionRange?.(value.length,value.length);}
function forumVoteView(p,targetId){
  const list=p.votes.filter(v=>v.targetId===targetId);
  if(forumIsDeleted(p))return [1,-1].map(v=>{const n=list.filter(x=>x.value===v).length;return `<span class="forum-vote readonly">${v===1?'赞同':'不赞同'} ${n}</span>`;}).join('');
  return [1,-1].map(v=>{const rows=list.filter(x=>x.value===v),mine=rows.some(x=>x.date===today());return `<button type="button" class="forum-vote ${mine?'chosen':''}" aria-pressed="${mine}" data-post="${esc(p.id)}" data-target="${esc(targetId)}" title="${esc(rows.map(x=>x.author).join('、')||'暂无道友')}" onclick="forumVote(this.dataset.post,this.dataset.target,${v})">${v===1?'赞同':'不赞同'} ${rows.length}</button>`;}).join('');
}
function forumPagination(page,pages,field){return `<div class="forum-pages"><button class="btn mini" onclick="S.${field}--;render()"${page===0?' disabled':''}>上一页</button><span>${page+1} / ${pages}</span><button class="btn mini" onclick="S.${field}++;render()"${page>=pages-1?' disabled':''}>下一页</button></div>`;}
function forumReasonDraft(key){return S.forumReasonDrafts?.[key]??'';}
function forumVotePanel(postId,kind){
  const p=forumPost(postId),request=kind==='deletion'?p?.deletion:p?.implemented;if(!request||forumIsDeleted(p))return '';
  const date=today(),key=postId+'|'+kind,my=forumCurrentVote(request,date),approvals=request.approvals||[],rejections=request.rejections||[];
  const finishDate=request.date;
  if(approvals.length===3)return '';
  const reasons=rejections.filter(v=>v.reason).map(v=>`<li>道友 ${esc(v.author)}（${esc(v.date)}）：${esc(v.reason)}</li>`).join('');
  let controls='';
  if(date<=finishDate)controls=`<p class="note">申请当日不计票；最早 ${forumUnlockDate(finishDate)} 起由不同日期的道友表决。</p>`;
  else if(my==='approve')controls=`<p class="note">今日已表决：<b>同意</b>。今日内未定局前可改投，跨日或裁决完成后锁定。</p><label>改投不通过的理由（选填）</label><textarea id="forumReason-${esc(postId+'-'+kind)}" data-key="${esc(key)}" maxlength="${FORUM_REASON_MAX*2}" oninput="forumReasonInput(this.dataset.key,this.value)">${esc(forumReasonDraft(key))}</textarea><button class="btn" data-post="${esc(postId)}" data-kind="${kind}" onclick="forumAskVote(this.dataset.post,this.dataset.kind,'reject','${esc(date)}')">改投不通过</button>`;
  else if(my==='reject'){const mine=rejections.find(v=>v.date===date)||{},draft=forumReasonDraft(key)!==''?forumReasonDraft(key):mine.reason||'';controls=`<p class="note">今日已表决：<b>不通过</b>。今日内未定局前可修改理由或改投，跨日或裁决完成后锁定。</p><label>不通过理由（选填，最多 ${FORUM_REASON_MAX} 字）</label><textarea id="forumReason-${esc(postId+'-'+kind)}" data-key="${esc(key)}" maxlength="${FORUM_REASON_MAX*2}" oninput="forumReasonInput(this.dataset.key,this.value)">${esc(draft)}</textarea><button class="btn" data-post="${esc(postId)}" data-kind="${kind}" onclick="forumAskVote(this.dataset.post,this.dataset.kind,'reject','${esc(date)}')">保存理由</button><button class="btn mini" data-post="${esc(postId)}" data-kind="${kind}" onclick="forumAskVote(this.dataset.post,this.dataset.kind,'approve','${esc(date)}')">改投同意</button>`;}
  else controls=`<label>不通过理由（选填，最多 ${FORUM_REASON_MAX} 字）</label><textarea id="forumReason-${esc(postId+'-'+kind)}" data-key="${esc(key)}" maxlength="${FORUM_REASON_MAX*2}" oninput="forumReasonInput(this.dataset.key,this.value)">${esc(forumReasonDraft(key))}</textarea><button class="btn" data-post="${esc(postId)}" data-kind="${kind}" onclick="forumAskVote(this.dataset.post,this.dataset.kind,'approve')">同意</button><button class="btn" data-post="${esc(postId)}" data-kind="${kind}" onclick="forumAskVote(this.dataset.post,this.dataset.kind,'reject')">不通过</button><span class="note">每个日期身份仅一票，同日内未定局可改。</span>`;
  return `<section class="forum-pending forum-vote-panel"><h3>${kind==='deletion'?'申请删除':'确认已实现'} · 同意 ${approvals.length}/3 · 不通过 ${rejections.length}/3</h3><p>道友 ${esc(request.author)} 于 ${esc(request.date)} 提出：${esc(kind==='deletion'?request.reason:request.summary)}${kind==='implementation'&&request.releaseVersion?'（版本 '+esc(request.releaseVersion)+'）':''}</p><p class="note">任一方先取得三位不同未来日期同意即定局；三票不通过则打回并撤销申请。</p>${reasons?`<details class="forum-reasons" open><summary>不通过理由</summary><ul>${reasons}</ul></details>`:''}${controls}</section>`;
}
function forumRequestTools(p){
  if(forumIsDeleted(p))return '';
  const pending=forumPendingRequest(p),implemented=forumIsImplemented(p);
  let html='';
  if(!pending)html+=`<button class="btn mini" data-id="${esc(p.id)}" onclick="forumAskDelete(this.dataset.id)">申请删帖</button>`;
  if(!pending&&!implemented)html+=`<button class="btn mini" data-id="${esc(p.id)}" onclick="forumAskImplement(this.dataset.id)">申请标记已实现</button>`;
  if(implemented)html+=`<span class="forum-badge done">已实现</span>`;
  return html?`<div class="forum-tools">${html}</div>`:'';
}
function forumDeletedRecord(p){
  const d=p.deletion,third=d.approvals[2].date,impl=p.implemented;
  return `<section class="forum-pending forum-deleted"><h3>已删除 · 内容保留，只读回看</h3><p>道友 ${esc(d.author)} 于 ${esc(d.date)} 申请：${esc(d.reason)}</p><p class="note">三票同意：${d.approvals.map(v=>'道友 '+esc(v.author)+'（'+esc(v.date)+'）').join('、')} · 删除生效于 ${esc(third)}</p>${(d.rejections||[]).length?`<p class="note">此前不通过票：${d.rejections.map(v=>'道友 '+esc(v.author)+'（'+esc(v.date)+'）'+(v.reason?'：'+esc(v.reason):'')).join('；')}</p>`:''}${impl&&Array.isArray(impl.approvals)&&impl.approvals.length===3?`<p class="note">原已实现记录：${esc(impl.summary)}${impl.releaseVersion?'（版本 '+esc(impl.releaseVersion)+'）':''} · 通过于 ${esc(impl.approvals[2].date)}</p>`:''}<p class="note">不能回复、赞踩、审批或恢复；历史备份另按备份机制保存。</p></section>`;
}
function forumComposer(p){
  const target=p?forumTarget(p,S.forumReplyTarget)||p:null,key=p?p.id+'|'+target.id:'new',d=forumDraft(key),date=today();
  if(!p)return `<section class="forum-compose"><h3>发一帖 · 留给未来的自己</h3><p class="note">当前落款：道友 ${forumIdentity()} · ${date} · 日期自动生成，不可代署。当天和更早的帖子、楼层都可以回复；同一天里回帖与发帖是同一个编号（同一个我）。</p><label for="forumTitle">帖名</label><input id="forumTitle" maxlength="120" value="${esc(d.title)}" oninput="forumDraftChanged('new','title',this.value)" placeholder="此刻有何感悟、疑问或念头？"><label for="forumBody">正文</label><textarea id="forumBody" data-key="${esc(key)}" maxlength="30000" oninput="forumDraftChanged(this.dataset.key,'body',this.value)" placeholder="写给另一日的自己……">${esc(d.body)}</textarea><button type="button" class="btn" onclick="publishForumPost($('forumTitle').value,$('forumBody').value)">发布论道帖</button><span class="note">草稿暂存，发布后正式入库</span></section>`;
  if(forumIsDeleted(p))return `<section class="forum-compose forum-locked"><h3>此帖已删除</h3><div class="forum-quiet">已删除 · 内容保留，只读回看；不能回复、赞踩、审批或恢复。</div></section>`;
  if(!target||target.date>date){
    const lockDate=target?forumUnlockDate(target.date):forumUnlockDate(date);
    return `<section class="forum-compose forum-locked"><h3>回帖 · 今日尚不可回</h3><p class="note">此内容的日期晚于今天，按规则不开放回复；请检查系统日期后再回今天或更早的内容。</p></section>`;
  }
  return `<section class="forum-compose"><h3>回帖 · 致道友 ${esc(target.author)}</h3><p class="note">当前落款：道友 ${forumIdentity()} · ${date} · 回复不晚于今天的自己（${target.date}）</p><label for="forumReplyBody">回帖</label><textarea id="forumReplyBody" data-key="${esc(key)}" maxlength="10000" oninput="forumDraftChanged(this.dataset.key,'body',this.value)" placeholder="写给另一日的自己……">${esc(d.body)}</textarea><button type="button" class="btn" data-post="${esc(p.id)}" data-target="${esc(target.id)}" onclick="publishForumReply(this.dataset.post,this.dataset.target,$('forumReplyBody').value)">发表回帖</button><span class="note">草稿暂存，发布后正式入库</span></section>`;
}
function forumFloor(p,r,index){
  const date=today(),mine=forumIsDeleted(p);
  const replyButton=mine?'':r.date<=date?`<button class="forum-vote" data-id="${esc(r.id)}" onclick="forumReplyTo(this.dataset.id)">回复此楼</button>`:`<small class="note">未来日期不可回复</small>`;
  const targetLabel=r.targetId===p.id?'首帖':'第 '+(p.replies.findIndex(x=>x.id===r.targetId)+1)+' 楼';
  return `<article class="forum-floor" data-forum-entry="${esc(r.id)}"><aside><div class="forum-avatar">${esc(r.author.slice(-2))}</div><b>道友 ${esc(r.author)}</b><small>${index===0?'楼主':'第 '+index+' 楼'} · ${esc(r.date)}</small></aside><div class="forum-floor-main">${index===0?`<h2>${esc(p.title)}</h2>`:`<p class="note">回复 ${r.targetId===p.id?'楼主':'道友 '+esc(forumTarget(p,r.targetId)?.author||'')} · ${targetLabel}</p>`}<div class="forum-body">${esc(r.body)}</div><footer>${forumVoteView(p,r.id)}${replyButton}</footer></div></article>`;
}
function forumListRows(p){
  const pending=forumPendingRequest(p),implemented=forumIsImplemented(p);
  const badge=pending?`<em>待裁决 · ${pending.kind==='deletion'?'删帖':'已实现'} ${pending.request.approvals.length}/3</em>`:implemented?'<em class="done">已实现</em>':'';
  const todayTag=p.date===today()?' · 今日新帖 · 今日可回':'';
  return `<article class="forum-thread" data-forum-post="${esc(p.id)}"><span class="forum-replies">${p.replies.length}</span><div><button class="forum-thread-title" data-id="${esc(p.id)}" onclick="forumOpen(this.dataset.id)">${badge}${esc(p.title)}</button><p>${esc(p.body.slice(0,100))}</p><small class="note">赞 ${p.votes.filter(v=>v.targetId===p.id&&v.value===1).length} · 踩 ${p.votes.filter(v=>v.targetId===p.id&&v.value===-1).length}${todayTag}</small></div><aside><b>道友 ${esc(p.author)}</b><time>${esc(p.date)}</time><small>最近 ${esc(p.replies.at(-1)?.author||p.author)}</small></aside></article>`;
}
function forumDeletedRows(p){
  const d=p.deletion,third=d.approvals[2].date;
  return `<article class="forum-thread forum-thread-deleted" data-forum-post="${esc(p.id)}"><span class="forum-replies">${p.replies.length}</span><div><button class="forum-thread-title" data-id="${esc(p.id)}" onclick="forumOpen(this.dataset.id)"><em>已删除</em>${esc(p.title)}</button><p>${esc(p.body.slice(0,100))}</p><small class="note">删除生效 ${esc(third)} · 申请人 ${esc(d.author)} · 原帖 ${esc(p.date)}</small></div><aside><b>道友 ${esc(p.author)}</b><time>${esc(p.date)}</time><small>只读回看</small></aside></article>`;
}
function forumLegacyRow(r){
  return `<article class="forum-thread forum-thread-deleted"><span class="forum-replies">—</span><div><p class="forum-thread-title"><em>旧规则删除</em>编号 ${esc(r.id)}</p><p>${esc(r.deletion.reason)}</p><small class="note">原发布于 ${esc(r.postDate)} · 三票于 ${r.deletion.approvals.map(v=>esc(v.date)).join('、')} · 当时已擦除标题与正文，无法补回</small></div><aside><b>旧记录</b><time>${esc(r.postDate)}</time><small>仅凭据</small></aside></article>`;
}
function forumMatchQuery(text,query){return query.split(/\s+/).filter(Boolean).every(q=>text.toLowerCase().includes(q));}
function viewForum(){
  const f=D.forum,filter=S.forumFilter||'all';
  const posts=f.posts,deletedPosts=posts.filter(p=>forumIsDeleted(p)),livePosts=posts.filter(p=>!forumIsDeleted(p));
  const counts={
    all:livePosts.filter(p=>!forumIsImplemented(p)).length,
    pending:livePosts.filter(p=>!!forumPendingRequest(p)).length,
    implemented:livePosts.filter(p=>forumIsImplemented(p)).length,
    deleted:deletedPosts.length+f.removed.length
  };
  const p=forumPost(S.forumPost);
  const header=`<header class="forum-banner"><div class="forum-seal" aria-hidden="true">论</div><div><h2>诸世论道</h2><p>一日一世身，隔日一相逢。</p></div><div class="forum-self">今日道友 <strong>${forumIdentity()}</strong><small>${today()} · 本机独立身份</small></div></header>`;
  const tabs=`<div class="forum-tabs"><button class="btn ${filter==='all'&&!p?'active':''}" onclick="forumList('all')">论道广场 ${counts.all}</button><button class="btn ${filter==='pending'&&!p?'active':''}" onclick="forumList('pending')">待裁决 ${counts.pending}</button><button class="btn ${filter==='implemented'&&!p?'active':''}" onclick="forumList('implemented')">已实现 ${counts.implemented}</button><button class="btn ${filter==='deleted'&&!p?'active':''}" onclick="forumList('deleted')">已删除 ${counts.deleted}</button><button class="btn" onclick="S.forumPost=null;S.forumFilter='all';S.forumCompose=true;render();$('forumTitle')?.focus()">＋ 发帖</button>${forumPendingDrafts().length?`<button class="btn" onclick="forumShowDrafts()">草稿 ${forumPendingDrafts().length}</button>`:''}<span class="note">裁决须申请日后的三位不同日期道友表决，任一方先到三票生效</span></div>`;
  if(p){
    const pages=Math.max(1,Math.ceil(p.replies.length/20)),page=Math.max(0,Math.min(S.forumReplyPage||0,pages-1));S.forumReplyPage=page;
    const pending=forumPendingRequest(p);
    const panels=pending?forumVotePanel(p.id,pending.kind):'';
    const requestTools=forumRequestTools(p);
    const deletedInfo=forumIsDeleted(p)?forumDeletedRecord(p):'';
    const floors=p.replies.slice(page*20,page*20+20).map((r,i)=>forumFloor(p,r,page*20+i+1)).join('');
    return `<div class="forum">${header}${tabs}<button class="btn mini" onclick="forumList('${forumIsDeleted(p)?'deleted':S.forumFilter||'all'}')">← 返回列表</button>${deletedInfo}${panels}${requestTools}${forumFloor(p,p,0)}${floors}${forumPagination(page,pages,'forumReplyPage')}${forumComposer(p)}</div>`;
  }
  const query=(S.forumSearch||'').trim().toLowerCase();
  let entries=[];
  const match=text=>!!text&&forumMatchQuery(text,query);
  if(filter==='deleted'){
    for(const dp of deletedPosts){if(!query||match(dp.title+' '+dp.body+' '+dp.author+' '+dp.replies.map(r=>r.body+' '+r.author).join(' ')+' '+dp.date))entries.push({at:dp.deletion.approvals[2].date,id:dp.id,html:forumDeletedRows(dp)});}
    for(const r of f.removed){if(!query||match(r.id+' '+r.postDate+' '+r.date+' '+r.deletion.reason+' '+r.deletion.approvals.map(v=>v.author).join(' ')))entries.push({at:r.date,id:r.id,html:forumLegacyRow(r)});}
    entries.sort((a,b)=>b.at.localeCompare(a.at)||b.id.localeCompare(a.id));
  }else{
    const source=filter==='pending'?livePosts.filter(p=>!!forumPendingRequest(p)):filter==='implemented'?livePosts.filter(p=>forumIsImplemented(p)):livePosts.filter(p=>!forumIsImplemented(p));
    const list=source.filter(dp=>!query||match(dp.title+' '+dp.body+' '+dp.author+' '+dp.replies.map(r=>r.body+' '+r.author).join(' '))).slice().reverse();
    entries=list.map(dp=>({at:dp.date,id:dp.id,html:forumListRows(dp)}));
  }
  const pages=Math.max(1,Math.ceil(entries.length/12)),page=Math.max(0,Math.min(S.forumPage||0,pages-1));S.forumPage=page;
  const label={all:'全部论道帖',pending:'待裁决帖',implemented:'已实现帖',deleted:'已删除记录'}[filter]||'全部论道帖';
  const empty={all:'尚无论道帖。写一帖，等未来的自己来串门。',pending:'暂无待裁决帖。',implemented:'还没有被三位未来道友确认完成的帖子。',deleted:'暂无已删除记录。'}[filter];
  const searchField=`<input id="forumSearch" aria-label="搜索论道帖" value="${esc(S.forumSearch||'')}" oninput="if(!event.isComposing)forumSearch(this.value)" oncompositionend="forumSearch(this.value)" placeholder="${filter==='deleted'?'搜索已删除帖的保留内容或裁决凭据':'搜索帖名、正文、回帖或道友编号'}">`;
  const composeVisible=filter!=='deleted'&&(S.forumCompose||forumDrafts.has('new')||!f.posts.length);
  return `<div class="forum">${header}${tabs}<div class="forum-list-tools"><span>${label} · ${entries.length} 帖</span>${searchField}</div><section class="forum-list"><div class="forum-list-head"><span>回帖</span><span>论道帖</span><span>楼主 / 最近留声</span></div>${entries.slice(page*12,page*12+12).map(e=>e.html).join('')||`<div class="empty">${query?'未找到相符帖子':empty}</div>`}</section>${forumPagination(page,pages,'forumPage')}${composeVisible?forumComposer(null):''}<details class="forum-rules"><summary>诸世约定</summary><p>每日编号由本机日期自动生成；可以回复今天和更早日期的帖子与楼层（同一天里回帖与发帖是同一个编号），未来日期不可回复；赞与踩每个日期每条内容限一个、可改选或取消。申请删帖或标记已实现后，须由申请日之后三位不同日期的道友表决：任一方先取得三票即定局。三票同意则删帖移入「已删除」且内容保留、只读回看；或把帖子标记为「已实现」。三票不通过则打回，本轮申请撤销、不保留驳回历史。表决当天未定局前可改票或修改不通过理由，跨日与定局后锁定。无联网、无AI、无经验奖励；修改系统日期会改变身份，本功能不提供防篡改认证。历史备份不会因裁决而自动清理。</p></details></div>`;
}
addEventListener('beforeunload',e=>{if(forumPendingDrafts().length){e.preventDefault();e.returnValue='';}});
