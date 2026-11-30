/* Card-adjacent, non-modal task UI. It never reads or writes business data. */
(function(g){'use strict';
let popup=null,source=null,observer=null;
function bounds(){const outer=g.frameElement?.getBoundingClientRect(),left=outer?.left||0,top=outer?.top||0;
 return {left:Math.max(8,8-left),top:Math.max(8,8-top),right:Math.min(g.innerWidth,g.parent&&g.parent!==g?g.parent.innerWidth-left:g.innerWidth)-8,bottom:Math.min(g.innerHeight,g.parent&&g.parent!==g?g.parent.innerHeight-top:g.innerHeight)-8};}
function close(restore=false){const previous=source;observer?.disconnect();observer=null;popup?.remove();popup=null;source=null;if(previous?.isConnected){previous.removeAttribute('aria-expanded');if(restore)previous.focus({preventScroll:true});}}
function position(){if(!popup)return;if(!source?.isConnected){close();return;}const b=bounds(),a=source.getBoundingClientRect();
 popup.style.maxHeight=Math.max(80,b.bottom-b.top)+'px';popup.style.width=Math.min(popup.dataset.mode==='menu'?240:420,Math.max(120,b.right-b.left))+'px';
 const r=popup.getBoundingClientRect();let x=a.right+8,side='right';if(x+r.width>b.right){x=a.left-r.width-8;side='left';}if(x<b.left){x=Math.max(b.left,Math.min(a.right+8,b.right-r.width));side='clamped';}
 popup.dataset.side=side;popup.style.left=x+'px';popup.style.top=Math.max(b.top,Math.min(a.top,b.bottom-r.height))+'px';}
function open(anchor,title,html,menu=false){close();if(!anchor?.isConnected)return;source=anchor;source.setAttribute('aria-expanded','true');
 popup=document.createElement('section');popup.id='journey-popup';popup.className='journey-popup';popup.dataset.mode=menu?'menu':'detail';popup.setAttribute('role',menu?'menu':'dialog');popup.setAttribute('aria-label',title);if(!menu)popup.setAttribute('aria-modal','false');popup.tabIndex=-1;
 const header=document.createElement('header'),heading=document.createElement('strong'),button=document.createElement('button');heading.textContent=title;button.type='button';button.textContent='×';button.dataset.popupClose='';button.setAttribute('aria-label',menu?'关闭任务菜单':'关闭任务详情');button.onclick=()=>close(true);header.append(heading,button);
 const body=document.createElement('div');body.className='journey-popup-body';body.innerHTML=html;body.querySelectorAll(':scope > h4,.dlgfoot [onclick="closeDlg()"],.dlgfoot span[onclick="closeDlg()"]').forEach(el=>el.remove());if(menu)body.querySelectorAll('[data-operation]').forEach(el=>el.setAttribute('role','menuitem'));
 popup.append(header,body);document.body.appendChild(popup);position();if(typeof ResizeObserver==='function'){observer=new ResizeObserver(position);observer.observe(popup);}if(menu)(body.querySelector('button:not([disabled])')||button).focus({preventScroll:true});else button.focus({preventScroll:true});
}
document.addEventListener('pointerdown',e=>{if(popup&&!popup.contains(e.target))close();},true);
document.addEventListener('scroll',e=>{if(popup&&!popup.contains(e.target))close();},true);
document.addEventListener('keydown',e=>{if(!popup)return;if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close(true);return;}if(popup.dataset.mode!=='menu'||!popup.contains(e.target)||!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
 const items=[...popup.querySelectorAll('[role="menuitem"]:not([disabled])')];if(!items.length)return;e.preventDefault();e.stopPropagation();const i=items.indexOf(document.activeElement),next=e.key==='Home'?0:e.key==='End'?items.length-1:(i+(e.key==='ArrowDown'?1:-1)+items.length)%items.length;items[next].focus({preventScroll:true});});
g.addEventListener('resize',()=>close());g.ZhiwoTaskPopup={open,close,anchor:()=>source,closeIfDetached(){if(source&&!source.isConnected)close();}};
})(globalThis);
