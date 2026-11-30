/* Model-specific expression channels; no storage or access to user task data. */
(function(g){'use strict';
const defaults={circles:{Param125:1},blush:{Param130:1},cry:{Param136:1,Param130:1},qq:{Param131:1},lean:{Param132:1},leek:{Param133:1},sing:{Param134:1},heart:{Param135:1}};
function normalize(location){return {id:location.profileId||'default',name:location.displayName||'Miku',actions:location.actions&&typeof location.actions==='object'?location.actions:defaults,watermark:location.watermark&&typeof location.watermark==='object'?location.watermark:{Param137:1},credits:location.credits||'绘制：玄宝酱 · 建模：怂怂koe'};}
function supports(p,a){return ['blink','nod'].includes(a)||!!p.actions[a];}
function apply(core,p,pose){const ids=new Set(Object.values(p.actions).flatMap(m=>Object.keys(m)));for(const id of ids)core.setParameterValueById(id,0);for(const [id,value] of Object.entries(p.watermark))core.setParameterValueById(id,value);for(const action of [pose.type,...(pose.qq?['qq']:[])])for(const [id,value] of Object.entries(p.actions[action]||{}))core.setParameterValueById(id,value);}
// Q avatars occupy only part of the original canvas. Fit visible meshes rather
// than scaling the transparent padding; model geometry and textures stay intact.
function visibleBounds(internal){
 const core=internal?.coreModel;if(!core?.getDrawableCount||!core.getDrawableOpacity||!internal.getDrawableVertices)return null;
 let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
 for(let i=0;i<core.getDrawableCount();i++){
  if(core.getDrawableOpacity(i)<.05)continue;
  const vertices=internal.getDrawableVertices(i);
  for(let j=0;j<vertices.length;j+=2){const p=internal.localTransform.apply({x:vertices[j],y:vertices[j+1]});if(!Number.isFinite(p.x)||!Number.isFinite(p.y))continue;left=Math.min(left,p.x);right=Math.max(right,p.x);top=Math.min(top,p.y);bottom=Math.max(bottom,p.y);}
 }
 return right>left&&bottom>top?{left,top,width:right-left,height:bottom-top}:null;
}
const api={normalize,supports,apply,visibleBounds};g.AvatarProfiles=api;if(typeof module==='object')module.exports=api;
})(globalThis);
