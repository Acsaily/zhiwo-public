/* Local-only companion. No camera, AI, sound, task mutation or network. */
(()=>{
'use strict';
if (window.zhiwoExperiment) return;
const byId=id=>document.getElementById(id),panel=byId('avatarPanel'),status=byId('avatarStatus'),host=byId('avatarCanvas'),menu=byId('avatarMenu'),frame=byId('prototype');
const behavior=new AvatarBehavior(),settingsKey='zhiwo.avatar.settings.v1';
let selectedProfile='default',activeProfile=AvatarProfiles.normalize({}),profileChoices=[];
let app,model,loading=false,paused=false,zoom=innerWidth>=1800?2.4:1,drag=null,pointer=null,gaze={x:0,y:0},zoomTouched=false,positionTouched=false,lastReserve=245,fitPending=false,fitUntil=0,nextFit=0;
let spaceAvatar=false,spaceQq=false,spaceBox=null;
try{const saved=JSON.parse(localStorage.getItem(settingsKey)||'null');if(saved){selectedProfile=typeof saved.profileId==='string'?saved.profileId:'default';behavior.auto=saved.auto!==false;behavior.follow=saved.follow!==false;}}catch{}
function saveSettings(){try{localStorage.setItem(settingsKey,JSON.stringify({auto:behavior.auto,follow:behavior.follow,profileId:selectedProfile}));}catch{status.hidden=false;status.textContent='互动偏好仅在本次会话生效；本机设置未能保存。';}}
const script=src=>new Promise((resolve,reject)=>{const el=document.createElement('script');el.src=src;el.onload=resolve;el.onerror=()=>reject(Error('本机运行组件未加载'));document.head.append(el);});
function avatarShift(){return Math.min(80,Math.round((panel.offsetWidth||lastReserve)*0.14));}
function defaultLeft(){return 20-avatarShift();}
function syncReserve(){
 const doc=frame.contentDocument;if(!doc)return;
 const width=panel.offsetWidth||lastReserve;if(width)lastReserve=width;
 doc.documentElement.style.setProperty('--avatar-reserve',lastReserve+'px');
 doc.documentElement.style.setProperty('--avatar-shift',avatarShift()+'px');
}
function fit(){if(!model)return;const internal=model.internalModel,b=spaceAvatar?AvatarProfiles.visibleBounds(internal):null;
 const width=b?.width||internal.width,height=b?.height||internal.height;
 model.anchor.set(b?(b.left+width/2)/internal.width:.5,b?(b.top+height/2)/internal.height:.5);
 const scale=Math.min(host.clientWidth/width,host.clientHeight/height)*(b ? .9 : .97);model.scale.set(scale);model.position.set(host.clientWidth/2,host.clientHeight/2);}
function usable(){return !!model&&!paused&&!panel.hidden&&!document.hidden;}
window.avatarReact=type=>usable()&&!byId('confirmDialog').open&&behavior.play(AvatarProfiles.supports(activeProfile,type)?type:'nod');
function reset(){behavior.reset();if(spaceAvatar)behavior.qq=true;pointer=null;gaze={x:0,y:0};syncControls();}
function syncControls(){byId('avatarAuto').checked=behavior.auto;byId('avatarFollow').checked=behavior.follow;byId('avatarQQ').setAttribute('aria-pressed',String(behavior.qq));fitPending=true;fitUntil=performance.now()+1200;nextFit=0;}
function resetLayout(){
 positionTouched=false;panel.style.right='auto';panel.style.top='auto';panel.style.bottom='18px';
 zoom=innerWidth>=1800?2.4:1;const slider=byId('avatarZoom');if(slider)slider.value=String(zoom);
 panel.style.width=245*zoom+'px';panel.style.height=330*zoom+'px';panel.style.left=defaultLeft()+'px';syncReserve();
 if(app){app.renderer.resize(host.clientWidth,host.clientHeight);fit();}
}
async function start(requested=selectedProfile){if(loading||model&&requested===selectedProfile)return;const previousApp=app,previousModel=model,previousPreview=window.__AVATAR_PREVIEW,previousProfile=activeProfile,previousId=selectedProfile;let pendingApp;loading=true;delete window.__AVATAR_PREVIEW_ERROR;status.hidden=false;status.textContent='读取本机模型……';
 try{
  const location=await window.__TAURI__.core.invoke('lab_avatar_location',{profileId:requested});if(!window.Live2DCubismCore)await script(window.__TAURI__.core.convertFileSrc(location.corePath));if(!window.PIXI)await script('vendor/pixi.min.js');if(!PIXI.live2d)await script('vendor/cubism4.min.js');
  pendingApp=new PIXI.Application({width:host.clientWidth,height:host.clientHeight,backgroundAlpha:0,antialias:true,resolution:Math.min(devicePixelRatio,1.5),autoDensity:true,powerPreference:'low-power'});pendingApp.ticker.maxFPS=30;
  const modelUrl=window.__TAURI__.core.convertFileSrc(location.modelPath),response=await fetch(modelUrl);if(!response.ok)throw Error('模型配置读取失败');
  const json=await response.json(),settings=new PIXI.live2d.Cubism4ModelSettings({...json,url:modelUrl}),base=location.modelPath.replace(/[/\\][^/\\]+$/,'');
  settings.resolveURL=file=>window.__TAURI__.core.convertFileSrc(base+'/'+file);
  const pendingModel=await PIXI.live2d.Live2DModel.from(settings,{autoInteract:false,autoUpdate:false});app=pendingApp;model=pendingModel;activeProfile=AvatarProfiles.normalize(location);selectedProfile=requested;reset();model.anchor.set(.5,.5);app.stage.addChild(model);fit();
  const internal=model.internalModel;
  window.__AVATAR_PREVIEW={loaded:true,webgl:!!app.renderer.gl,model,app,behavior,profileId:selectedProfile,resourceOrigin:location.resourceOrigin,migrationWarning:location.migrationWarning};
  internal.on('beforeModelUpdate',()=>{
    const core=internal.coreModel,now=performance.now(),pose=behavior.pose(),set=(id,v)=>core.setParameterValueById(id,v);
    const lite=matchMedia('(prefers-reduced-motion: reduce)').matches||frame.contentWindow?.labLite?.();
    const r=host.getBoundingClientRect(),following=behavior.follow&&pointer&&!drag&&!paused;
    const tx=following?Math.max(-.8,Math.min(.8,(pointer.x-r.left-r.width/2)/Math.max(innerWidth/3,200))):0;
    const ty=following?Math.max(-.8,Math.min(.8,(r.top+r.height*.35-pointer.y)/Math.max(innerHeight/3,160))):0;
    gaze.x+=(tx-gaze.x)*.13;gaze.y+=(ty-gaze.y)*.13;
    // Original expression channels, no mesh/texture edits. Reset channels each
    // frame so actions are mutually exclusive and cannot leave a stuck pose.
    const crying=pose.type==='cry';
    AvatarProfiles.apply(core,activeProfile,pose);
    set('ParamEyeBallX',gaze.x);set('ParamEyeBallY',gaze.y);set('ParamAngleX',lite?0:gaze.x*18);set('ParamAngleY',pose.nod?Math.sin(now/140)*12:lite?0:gaze.y*13);set('ParamAngleZ',0);
    set('ParamBreath',lite?0:(Math.sin(now/1300)+1)*.35);
    const blink=pose.blink||behavior.auto&&now%5100<130;
    // This archive has no standalone 哭哭.exp3.json. Compose a visible sad face
    // using its existing brow/eye/mouth channels (no new art or model changes).
    set('ParamBrowLY',crying?.5:0);set('ParamBrowRY',crying?.5:0);set('ParamBrowLAngle',crying?-.7:0);set('ParamBrowRAngle',crying?-.7:0);set('ParamMouthForm',crying?-1:0);
    set('ParamEyeLOpen',blink?0:crying?.4:1);set('ParamEyeROpen',blink?0:crying?.4:1);set('ParamMouthOpenY',pose.type==='sing'?.25+Math.abs(Math.sin(now/180))*.45:crying?.12:0);
    window.__AVATAR_PREVIEW.lastPose={...pose,blink,watermarkSwitch:core.getParameterValueById(Object.keys(activeProfile.watermark)[0]),leftEye:core.getParameterValueById('ParamEyeLOpen'),angleY:core.getParameterValueById('ParamAngleY'),gaze:{...gaze},pointer:pointer?{...pointer}:null};
  });
  model.update(1000/30);fit();fitPending=false;app.renderer.render(app.stage);host.replaceChildren(app.view);if(previousApp&&previousApp!==app)previousApp.destroy(true,{children:true,texture:true,baseTexture:true});saveSettings();refreshModelMenu();app.ticker.add(()=>{model.update(app.ticker.deltaMS);const now=performance.now();if(fitPending||spaceAvatar&&now<fitUntil&&now>=nextFit){fit();fitPending=false;nextFit=now+100;}});if(paused||panel.hidden||document.hidden)app.ticker.stop();
  status.hidden=!location.migrationWarning;status.textContent=location.migrationWarning?'旧资源已加载；独立目录迁入未完成：'+location.migrationWarning:'全窗口跟随 · 本机互动 · 未接AI';byId('avatarInfo').textContent=(location.resourceOrigin==='migrated-codex-legacy'?'已校验并从Codex旧缓存迁入知我独立资源目录，旧原件保留。':'')+'全窗口鼠标跟随，拖动脸红／长拖哭哭，保存成功后按任务进度回应。右键可试表情和动作、切换Q版、关闭自动互动／跟随；未接AI或声音，模型文件未改动。';
 }catch(error){status.hidden=false;status.textContent=String(error?.message||error);window.__AVATAR_PREVIEW_ERROR=status.textContent;if(pendingApp&&pendingApp!==previousApp)pendingApp.destroy(true,{children:true,texture:true,baseTexture:true});app=previousApp;model=previousModel;activeProfile=previousProfile;selectedProfile=previousId;refreshModelMenu();if(previousPreview)window.__AVATAR_PREVIEW=previousPreview;else delete window.__AVATAR_PREVIEW;}finally{loading=false;}
}
function refreshModelMenu(){
 byId('avatarModelLabel').textContent=activeProfile.name+' · 本机形象';host.setAttribute('aria-label',activeProfile.name+'：按住拖动，右键设置');
 const choices=byId('avatarModelChoices');choices.replaceChildren();for(const item of profileChoices){const b=document.createElement('button');b.textContent=item.name;b.setAttribute('aria-pressed',String(item.id===selectedProfile));b.onclick=()=>start(item.id);choices.appendChild(b);}
 menu.querySelectorAll('[data-avatar-action]').forEach(b=>b.hidden=!AvatarProfiles.supports(activeProfile,b.dataset.avatarAction));byId('avatarQQ').hidden=!AvatarProfiles.supports(activeProfile,'qq');byId('avatarCredits').textContent=activeProfile.credits+' · 仅本机非商用预览 · 原生水印开关 · 未接AI／声音';
}
async function initializeModels(){try{profileChoices=await window.__TAURI__.core.invoke('lab_avatar_profiles');if(!profileChoices.some(p=>p.id===selectedProfile))selectedProfile='default';refreshModelMenu();await start();refreshDisabledModels();}catch(error){status.hidden=false;status.textContent=String(error?.message||error);}}
async function refreshDisabledModels(){
 try{const list=await window.__TAURI__.core.invoke('lab_avatar_disabled_profiles'),box=byId('avatarDisabledChoices');box.replaceChildren();
  if(!list.length){const s=document.createElement('small');s.textContent='没有已停用的模型';box.appendChild(s);return;}
  for(const item of list){const b=document.createElement('button');b.textContent='恢复 '+item.name;b.onclick=async()=>{try{await window.__TAURI__.core.invoke('lab_avatar_enable_mod',{id:item.id});profileChoices=await window.__TAURI__.core.invoke('lab_avatar_profiles');refreshModelMenu();refreshDisabledModels();}catch(error){status.hidden=false;status.textContent=String(error?.message||error);}};box.appendChild(b);}
 }catch(error){byId('avatarDisabledChoices').textContent=String(error?.message||error);}
}

function track(e,offset){if(!usable()||!behavior.follow||drag)return;pointer={x:offset?offset.left+e.clientX*offset.sx:e.clientX,y:offset?offset.top+e.clientY*offset.sy:e.clientY};}
document.addEventListener('pointermove',e=>track(e),{passive:true});
document.documentElement.addEventListener('pointerleave',()=>{pointer=null;});
function bindFrame(){const doc=frame.contentDocument;if(!doc||doc.__avatarBound)return;doc.__avatarBound=true;
 doc.addEventListener('pointermove',e=>{const r=frame.getBoundingClientRect();track(e,{left:r.left,top:r.top,sx:r.width/frame.contentWindow.innerWidth,sy:r.height/frame.contentWindow.innerHeight});},{passive:true});
 doc.documentElement.addEventListener('pointerleave',()=>{pointer=null;});
 doc.addEventListener('pointerdown',()=>{menu.hidden=true;},true);
 doc.addEventListener('keydown',e=>{if(e.key==='Escape'){menu.hidden=true;endDrag(true);}});
 syncReserve();
}
frame.addEventListener('load',bindFrame);if(frame.contentDocument)bindFrame();
addEventListener('blur',()=>{pointer=null;menu.hidden=true;endDrag(true);});
document.addEventListener('visibilitychange',()=>{reset();if(document.hidden)app?.ticker.stop();else if(usable())app.ticker.start();});
byId('switchAvatar').onclick=()=>{showMenu(Math.max(10,innerWidth-450),100);};
byId('toggleAvatar').onclick=()=>{menu.hidden=true;panel.hidden=!panel.hidden;reset();syncReserve();if(panel.hidden)app?.ticker.stop();else{if(app){app.renderer.resize(host.clientWidth,host.clientHeight);fit();if(!paused)app.ticker.start();}start();}};
byId('avatarBlink').onclick=()=>{if(usable())behavior.play('blink',true);};byId('avatarNod').onclick=()=>{if(usable())behavior.play('nod',true);};
menu.querySelectorAll('[data-avatar-action]').forEach(button=>{button.onclick=()=>{if(usable())behavior.play(button.dataset.avatarAction,true);};});
byId('avatarQQ').onclick=()=>{if(!usable())return;behavior.qq=!behavior.qq;syncControls();};
byId('avatarReset').onclick=()=>{zoomTouched=false;reset();resetLayout();};
byId('avatarAuto').onchange=e=>{const value=e.target.checked;reset();behavior.auto=value;syncControls();saveSettings();};
byId('avatarFollow').onchange=e=>{behavior.follow=e.target.checked;pointer=null;syncControls();saveSettings();};
byId('avatarPause').onclick=e=>{paused=!paused;reset();if(paused)app?.ticker.stop();else if(!panel.hidden&&!document.hidden)app?.ticker.start();e.target.textContent=paused?'继续':'暂停';};
byId('avatarZoom').oninput=e=>{if(spaceAvatar){e.target.value=String(zoom);return;}zoomTouched=true;zoom=Number(e.target.value);panel.style.width=245*zoom+'px';panel.style.height=330*zoom+'px';if(!positionTouched)panel.style.left=defaultLeft()+'px';syncReserve();clampPosition();if(app)app.renderer.resize(host.clientWidth,host.clientHeight);fit();};
function clampPosition(){if(spaceAvatar)return;const r=panel.getBoundingClientRect(),minLeft=positionTouched?0:defaultLeft();panel.style.left=Math.max(minLeft,Math.min(Math.max(0,innerWidth-panel.offsetWidth),r.left))+'px';panel.style.top=Math.max(0,Math.min(Math.max(0,innerHeight-panel.offsetHeight),r.top))+'px';panel.style.right='auto';panel.style.bottom='auto';}
host.onpointerdown=e=>{if(e.button!==0||spaceAvatar)return;e.preventDefault();e.stopPropagation();menu.hidden=true;const r=panel.getBoundingClientRect();drag={id:e.pointerId,x:e.clientX-r.left,y:e.clientY-r.top,startX:e.clientX,startY:e.clientY,moved:false};pointer=null;host.setPointerCapture(e.pointerId);};
host.onpointermove=e=>{if(!drag)return;e.preventDefault();if(!drag.moved&&Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY)>5){drag.moved=true;positionTouched=true;if(usable())behavior.dragStart();}if(!drag.moved)return;panel.style.left=Math.max(-80,Math.min(Math.max(-80,innerWidth-panel.offsetWidth),e.clientX-drag.x))+'px';panel.style.top=Math.max(0,Math.min(Math.max(0,innerHeight-panel.offsetHeight),e.clientY-drag.y))+'px';panel.style.right='auto';panel.style.bottom='auto';};
function endDrag(cancel=false){if(!drag)return;const last=drag;drag=null;if(last.moved)behavior.dragEnd(cancel);else if(!cancel&&usable())behavior.touch();if(host.hasPointerCapture(last.id))host.releasePointerCapture(last.id);}
host.onpointerup=()=>endDrag();host.onpointercancel=()=>endDrag(true);host.onlostpointercapture=()=>endDrag(true);
function showMenu(x,y){syncControls();menu.hidden=false;menu.style.left=Math.max(0,Math.min(innerWidth-menu.offsetWidth-8,x))+'px';menu.style.top=Math.max(0,Math.min(innerHeight-menu.offsetHeight-8,y))+'px';}
host.oncontextmenu=e=>{e.preventDefault();e.stopPropagation();endDrag(true);showMenu(e.clientX,e.clientY);};
host.onkeydown=e=>{if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')||e.key==='Enter'){e.preventDefault();const r=host.getBoundingClientRect();showMenu(r.left,r.top);menu.querySelector('button').focus();}};
document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target)&&!host.contains(e.target))menu.hidden=true;},true);
addEventListener('keydown',e=>{if(e.key==='Escape'){menu.hidden=true;endDrag(true);}});
byId('avatarClose').onclick=()=>{menu.hidden=true;panel.hidden=true;reset();app?.ticker.stop();};
byId('avatarOpenMods').onclick=()=>window.__TAURI__.core.invoke('lab_open_avatar_mods').catch(error=>{status.hidden=false;status.textContent=String(error?.message||error);});
byId('avatarDisable').onclick=async()=>{
 if(selectedProfile==='default'){status.hidden=false;status.textContent='内置模型不能停用';return;}
 try{await window.__TAURI__.core.invoke('lab_avatar_disable_mod',{id:selectedProfile});profileChoices=await window.__TAURI__.core.invoke('lab_avatar_profiles');selectedProfile='';await start('default');refreshModelMenu();refreshDisabledModels();}
 catch(error){status.hidden=false;status.textContent=String(error?.message||error);}
};
addEventListener('resize',()=>{menu.hidden=true;
  // Space uses its own dock. Do not overwrite normal sizing with dock geometry.
  if(spaceAvatar)return;
  if(!zoomTouched){const z=innerWidth>=1800?2.4:1;if(z!==zoom){zoom=z;byId('avatarZoom').value=String(zoom);panel.style.width=245*zoom+'px';panel.style.height=330*zoom+'px';}}
  if(!positionTouched)panel.style.left=defaultLeft()+'px';
  syncReserve();if(!panel.hidden){clampPosition();if(app){app.renderer.resize(host.clientWidth,host.clientHeight);fit();}}});
syncControls();
function setSpaceAvatar(on){
 if(spaceAvatar===on)return;spaceAvatar=on;
 if(on){
  spaceQq=behavior.qq;behavior.qq=true;syncControls();
  spaceBox={cssText:panel.style.cssText,touched:positionTouched};
  endDrag(true);menu.hidden=true;panel.classList.add('space-corner','space-no-room');positionTouched=true;
 }else{
  panel.classList.remove('space-corner','space-no-room');behavior.qq=spaceQq;syncControls();
  if(spaceBox){panel.style.cssText=spaceBox.cssText;positionTouched=spaceBox.touched;}
  // The window may have changed size while in space. Reapply its current
  // automatic size, retaining an explicit user slider choice when present.
  if(!zoomTouched)zoom=innerWidth>=1800?2.4:1;
  byId('avatarZoom').value=String(zoom);panel.style.width=245*zoom+'px';panel.style.height=330*zoom+'px';
  if(!positionTouched){panel.style.left=defaultLeft()+'px';panel.style.top='auto';panel.style.right='auto';panel.style.bottom='18px';}
  else clampPosition();
  syncReserve();
 }
 if(app&&!panel.hidden){app.renderer.resize(host.clientWidth,host.clientHeight);fit();}
}
addEventListener('message',e=>{
 const d=e.data;if(!d||typeof d!=='object'||!['zhiwo-avatar-space','zhiwo-avatar-space-dock'].includes(d.type))return;
 if(frame.contentWindow&&e.source!==frame.contentWindow)return;
 if(d.type==='zhiwo-avatar-space-dock'){
  if(!spaceAvatar)return;const b=d.bounds,valid=b&&['left','top','width','height'].every(k=>Number.isFinite(b[k]))&&b.width>=100&&b.height>=150&&b.left>=0&&b.top>=0&&b.left+b.width<=innerWidth+1&&b.top+b.height<=innerHeight+1;
  panel.classList.toggle('space-no-room',!valid);if(!valid)return;
  Object.assign(panel.style,{left:b.left+'px',top:b.top+'px',width:b.width+'px',height:b.height+'px',right:'auto',bottom:'auto'});
  if(app&&!panel.hidden){app.renderer.resize(host.clientWidth,host.clientHeight);fit();fitPending=true;}return;
 }
 setSpaceAvatar(!!d.on);
});
byId('avatarZoom').value=String(zoom);panel.style.width=245*zoom+'px';panel.style.height=330*zoom+'px';panel.style.left=defaultLeft()+'px';
panel.hidden=false;syncReserve();initializeModels();
})();
