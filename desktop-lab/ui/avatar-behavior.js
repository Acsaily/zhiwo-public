/* Local presentation only: no task mutation, disk IO, timers or network. */
(function(scope){
'use strict';
const durations={blink:240,nod:1000,lean:2000,blush:2000,cry:2000,circles:2200,heart:2600,leek:3000,sing:4,bread:2,microphone:2,blackshirt:2,smallheart:2000,bread:3000,microphone:3000,blackshirt:3000,smallheart:3000};
const ranks={lean:1,nod:1,blink:1,blush:3,cry:3,circles:3,heart:2,leek:3,sing:4,bread:2,microphone:2,blackshirt:2,smallheart:2};
class AvatarBehavior{
  constructor(now=()=>performance.now()){this.now=now;this.auto=true;this.follow=true;this.qq=false;this.reset();}
  reset(){this.active=null;this.blinkUntil=0;this.nodUntil=0;this.dragSince=null;this.clicks=[];this.coolUntil=0;this.coolRank=0;this.qq=false;}
  play(type,manual=false){
    if(!(type in durations)||(!manual&&!this.auto)||this.dragSince!==null)return false;
    const now=this.now(),rank=ranks[type];
    if(!manual&&((this.active?.until>now&&this.active.rank>=rank)||(now<this.coolUntil&&rank<=this.coolRank)))return false;
    if(type==='blink')this.blinkUntil=now+durations.blink;
    else if(type==='nod')this.nodUntil=now+durations.nod;
    else this.active={type,until:now+durations[type],rank};
    if(!manual){this.coolUntil=now+Math.max(1800,durations[type]);this.coolRank=rank;}
    return true;
  }
  dragStart(){this.active=null;this.blinkUntil=this.nodUntil=0;this.dragSince=this.now();}
  dragEnd(cancel=false){if(this.dragSince===null)return;const type=this.now()-this.dragSince>=3000?'cry':'blush';this.dragSince=null;this.active=!cancel&&this.auto?{type,until:this.now()+1500,rank:5}:null;}
  touch(){const now=this.now();this.clicks=this.clicks.filter(t=>now-t<4000);this.clicks.push(now);if(this.clicks.length>=4){this.clicks=[];return this.play('circles');}const ok=this.play('nod');if(ok)this.blinkUntil=now+240;return ok;}
  pose(){const now=this.now();if(this.active?.until<=now)this.active=null;const type=this.auto&&this.dragSince!==null?(now-this.dragSince>=3000?'cry':'blush'):this.active?.type||'idle';return {type,qq:this.qq,blink:now<this.blinkUntil,nod:now<this.nodUntil};}
}
// Called only after a native transaction succeeds. No personal text is emitted.
function committedReaction(before,after){
  if(!before||!after)return null;
  if(before.attention&&after.attention){
    const oldNodes=new Map(before.attention.nodes.map(n=>[n.id,n]));
    const completed=after.attention.nodes.filter(n=>oldNodes.has(n.id)&&!oldNodes.get(n.id).done&&n.done&&!n.deletedAt);
    if(completed.some(n=>n.kind==='milestone'))return 'leek';
    if(completed.some(n=>n.kind==='task'))return 'heart';
    const oldRecords=new Set(before.attention.records.map(r=>r.id));
    if(after.attention.records.some(r=>!r.void&&!r.imported&&!oldRecords.has(r.id)))return 'heart';
    if(after.attention.nodes.some(n=>n.kind==='task'&&!oldNodes.has(n.id)))return 'nod';
    const oldPlans=new Map(before.attention.plans.map(p=>[p.id,p]));
    if(after.attention.plans.some(p=>!p.cancelled&&(!oldPlans.has(p.id)||JSON.stringify(p)!==JSON.stringify(oldPlans.get(p.id)))))return 'nod';
  }
  const old=new Map((before.quests?.nodes||[]).map(n=>[n.id,n]));
  const changed=(after.quests?.nodes||[]).filter(n=>old.has(n.id)&&!old.get(n.id).done&&n.done&&!n.hiddenMerged&&!n.hiddenAdventure&&!n.hidden);
  if(changed.some(n=>n.kind==='main'&&n.routeVersion))return 'sing';
  if(changed.some(n=>n.kind==='ms'))return 'leek';
  if(changed.some(n=>n.kind==='task'))return 'heart';
  const dailyBefore=new Set((before.quests?.dailyRecords||[]).map(r=>r.id));
  if((after.quests?.dailyRecords||[]).some(r=>!r.voided&&!dailyBefore.has(r.id)))return 'heart';
  const previousTalents=new Map(Object.values(before.talents||{}).flat().map(t=>[t.id,t]));
  if(Object.values(after.talents||{}).flat().some(t=>previousTalents.has(t.id)&&Number(t.realm)>Number(previousTalents.get(t.id).realm)))return 'leek';
  const beforeDiary=new Map((before.diary||[]).map(d=>[d.id,d]));
  if((after.diary||[]).some(d=>!beforeDiary.has(d.id)||JSON.stringify(d)!==JSON.stringify(beforeDiary.get(d.id))))return 'nod';
  if((after.quests?.nodes||[]).some(n=>n.kind==='task'&&(!old.has(n.id)||n.plan&&(n.plan!==old.get(n.id).plan||n.planPeriod!==old.get(n.id).planPeriod||n.planOrder!==old.get(n.id).planOrder))))return 'nod';
  return null;
}
scope.AvatarBehavior=AvatarBehavior;scope.committedAvatarReaction=committedReaction;
if(typeof module!=='undefined')module.exports={AvatarBehavior,committedReaction};
})(globalThis);
