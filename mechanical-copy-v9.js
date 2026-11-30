/* V0.12 / schema 9: replace only unchanged generated mechanical copy. */
(function(root,factory){
  const api=factory();
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(root)root.ZhiwoMechanicalCopyV9=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  const VERSION=1;
  const MERGED_BRANCH={"03-manufacturing":"材料工艺","04-fixture":"工装设计","05-mechanism":"机构设计","06-selection":"传动选型"};
  function parse(value){try{return JSON.parse(value||"{}");}catch(_){return null;}}
  function splitDescription(value){
    const m=String(value||"").match(/^修炼内容\s*\n([\s\S]*?)\n\s*破关条件\s*\n([\s\S]+)$/);
    return m?{note:m[1].trim(),deliverable:m[2].trim()}:null;
  }
  function same(a,b){return String(a==null?"":a)===String(b==null?"":b);}
  function prepare(data,catalog,planApi){
    const out=JSON.parse(JSON.stringify(data||{}));
    if(out.mechanicalTextMigration&&Number(out.mechanicalTextMigration.version)>=VERSION)
      return {ok:true,changed:false,data:out,report:out.mechanicalTextMigration};
    const skills=(catalog&&catalog.skills)||[],nodes=out.quests&&out.quests.nodes||[];
    const byName=new Map(skills.map(s=>[s.name,s]));
    const children=id=>nodes.filter(n=>n.parent===id);
    const descendants=id=>{const acc=[],seen=new Set();function visit(pid){children(pid).forEach(n=>{if(seen.has(n.id))return;seen.add(n.id);acc.push(n);visit(n.id);});}visit(id);return acc;};
    const getMainForTalent=tid=>nodes.filter(n=>n.kind==="main"&&n.talent===tid&&n.routeVersion)[0]||null;
    const updated=[],skipped=[],unmatched=[];
    function write(node,field,oldValue,newValue){
      if(newValue===undefined||newValue===null)return;
      if(same(node[field],oldValue)){if(!same(node[field],newValue)){node[field]=newValue;updated.push(node.id+":"+field);}return;}
      skipped.push({id:node.id,field});
    }
    function matchNode(pool,kind,name,oldFields){
      const matches=pool.filter(n=>n.kind===kind&&same(n.n,name));
      if(matches.length===1)return matches[0];
      const exact=matches.filter(n=>Object.keys(oldFields).every(k=>same(n[k],oldFields[k])));
      return exact.length===1?exact[0]:null;
    }
    function updateTask(oldTask,newTask,pool){
      const old=splitDescription(oldTask.description),fresh=splitDescription(newTask.description);
      if(!old||!fresh){unmatched.push(oldTask.name);return;}
      const candidate=matchNode(pool,"task",oldTask.name,{note:old.note,deliverable:old.deliverable});
      if(!candidate){unmatched.push(oldTask.name);return;}
      write(candidate,"n",oldTask.name,newTask.name);
      write(candidate,"note",old.note,fresh.note);
      write(candidate,"deliverable",old.deliverable,fresh.deliverable);
    }
    function updateMilestone(oldM,newM,pool){
      const oldFields={note:oldM.criteria,deliverable:oldM.deliverable||""};
      const candidate=matchNode(pool,"ms",oldM.name,oldFields);
      if(!candidate){unmatched.push(oldM.name);return;}
      write(candidate,"n",oldM.name,newM.name);
      write(candidate,"note",oldM.criteria,newM.criteria);
      write(candidate,"deliverable",oldM.deliverable||"",newM.deliverable||"");
      const childPool=descendants(candidate.id);
      (oldM.tasks||[]).forEach((t,i)=>updateTask(t,(newM.tasks||[])[i]||{},childPool));
      (oldM.milestones||[]).forEach((m,i)=>{if((newM.milestones||[])[i])updateMilestone(m,newM.milestones[i],childPool);});
    }
    const handled=new Set();
    nodes.filter(n=>n.kind==="main"&&n.planImport&&n.planImport.canonical).forEach(originalMain=>{
      const oldPlan=parse(originalMain.planImport.canonical),skill=oldPlan&&oldPlan.talent&&byName.get(oldPlan.talent.name);
      if(!skill)return;
      const talent=(out.talents&&Object.values(out.talents).flat().find(t=>t.id===originalMain.talent))||{};
      let treeMain=originalMain,branch=MERGED_BRANCH[skill.id]||"";
      if(talent.mergedInto||talent.state==="retired"&&out.talentAliases&&out.talentAliases[talent.id]){
        const keeperId=(out.talentAliases||{})[talent.id]||talent.mergedInto;
        const keeperMain=keeperId&&getMainForTalent(keeperId);
        if(keeperMain){treeMain=keeperMain;branch=branch||"主分支";}
      }
      if(handled.has(treeMain.id+"|"+skill.id))return;
      handled.add(treeMain.id+"|"+skill.id);
      const newPlan=catalog.build(skill),oldMain=oldPlan.main,newMain=newPlan.main;
      write(treeMain,"n",oldMain.name,newMain.name);
      write(treeMain,"note",oldMain.goal,newMain.goal);
      let all=descendants(treeMain.id);
      if(branch){
        const roots=all.filter(n=>n.kind==="ms"&&n.compositeBranch&&n.branchLabel===branch);
        if(roots.length){const allowed=new Set();roots.forEach(n=>{allowed.add(n.id);descendants(n.id).forEach(x=>allowed.add(x.id));});all=all.filter(n=>allowed.has(n.id));}
      }
      (oldPlan.stages||[]).forEach((oldStage,i)=>{
        const newStage=newPlan.stages[i];if(!newStage)return;
        const stageNode=all.find(n=>n.kind==="ms"&&n.stage===oldStage.realm&&n.parent===treeMain.id)
          ||all.find(n=>n.kind==="ms"&&n.formerStage===oldStage.realm&&(!branch||n.branchLabel===branch));
        const stagePool=stageNode?descendants(stageNode.id):all;
        if(stageNode){
          write(stageNode,"goal",oldStage.goal,newStage.goal);
          write(stageNode,"note",oldStage.criteria,newStage.criteria);
          write(stageNode,"deliverable",oldStage.deliverable,newStage.deliverable);
        }else unmatched.push("境界 "+oldStage.realm+" · "+skill.id);
        (oldStage.tasks||[]).forEach((t,j)=>updateTask(t,newStage.tasks[j]||{},stagePool));
        (oldStage.milestones||[]).forEach((m,j)=>{if(newStage.milestones[j])updateMilestone(m,newStage.milestones[j],stagePool);});
      });
    });
    out.mechanicalTextMigration={version:VERSION,at:new Date().toISOString(),updatedFields:updated.length,updatedNodeIds:Array.from(new Set(updated.map(x=>x.split(":")[0]))),skipped,unmatched:Array.from(new Set(unmatched))};
    return {ok:true,changed:updated.length>0||!data.mechanicalTextMigration,data:out,report:out.mechanicalTextMigration};
  }
  return {VERSION,prepare};
});
