/* The UI gets copies. Only the host may commit domain changes or touch persistence. */
(function(g){'use strict';g.ZhiwoAttentionContract={version:1,commands:['createProject','editProject','archiveProject','createDao','editDao','pauseDao','deleteDao','restoreDao','purgeDao','createSkill','editSkill','createMilestone','createTask','editNode','toggleDone','queue','dequeue','queueAffair','dequeueAffair','schedule','cancelPlan','progress','undoRecord','editRecord','deleteNode'],create(host,domain){
 let undo=null,revision=0;const subscribers=new Set();
 return Object.freeze({version:1,getState:()=>domain.clone(host.read()),getProjects:()=>domain.clone(host.projects()),getTheme:()=>host.theme(),today:()=>domain.today(),stats:i=>domain.stats(host.read(),i),rhythm:i=>domain.rhythm(host.read(),i),
 dispatch(command,args){if(!g.ZhiwoAttentionContract.commands.includes(command))throw Error('操作未在接口中定义');const previous=host.read();const result=domain.run(previous,command,args);host.commit(result.state,command,args,result.value);revision++;undo=result.undo?{state:result.undo,revision}:null;subscribers.forEach(f=>f());try{host.afterCommit?.(previous,result.state,command,args);}catch{}return result.value;},
 canUndo:()=>!!undo,undoDelete(){if(!undo||undo.revision!==revision)throw Error('撤销已结束，避免覆盖之后的修改');host.commit(undo.state);undo=null;revision++;subscribers.forEach(f=>f());},
 subscribe(fn){subscribers.add(fn);return()=>subscribers.delete(fn);},openResource:request=>host.openResource(request),notify:message=>host.notify(message)});
 }};})(globalThis);
