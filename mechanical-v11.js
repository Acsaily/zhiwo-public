/* V0.11 pure migration planner: groups the existing mechanical routes without
   changing event rows or issuing experience. Safe to require from Node QA. */
(function(root, factory){
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.ZhiwoMechanicalV11 = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(){
  "use strict";

  const GROUPS = [
    { key:"shape", keeper:"01-sw", name:"SW建模与工程表达", sourceIds:["01-sw"], match:["御形术","SW参数化建模与工程表达","SW建模与工程表达"] },
    { key:"precision", keeper:"02-precision", name:"精度设计与工程图审查", sourceIds:["02-precision"], match:["明规术","精度设计与工程图审查"] },
    { key:"manufacturing", keeper:"03-manufacturing", name:"材料工艺与工装设计", sourceIds:["03-manufacturing","04-fixture"], match:["铸器术","定物术","材料制造工艺与可制造性","定位夹紧与工装夹具设计","材料工艺与工装设计"] },
    { key:"mechanism", keeper:"05-mechanism", name:"机构设计与传动选型", sourceIds:["05-mechanism","06-selection"], match:["机巧术","驭机术","机构与运动方案设计","传动与执行系统选型","机构设计与传动选型"] },
    { key:"verification", keeper:"07-verification", name:"力学计算与工程验证", sourceIds:["07-verification"], match:["问力术","结构校核与工程验证","力学计算与工程验证"] },
    { key:"system", keeper:"08-system", name:"设备设计与项目交付", sourceIds:["08-system"], match:["统机术","非标设备系统设计与交付","设备设计与项目交付"] }
  ];
  const ADVENTURE = {
    id:"MECH-ADV-AI-DRAW-001", key:"09-ai-evaluation", title:"AI出图与审图奇遇",
    match:["鉴机术","机械AI质量测评与规则表达","AI出图与审图奇遇"]
  };
  const CATALOG_MATCHES = {
    "01-sw":["御形术｜SW参数化建模与工程表达"],
    "02-precision":["明规术｜精度设计与工程图审查"],
    "03-manufacturing":["铸器术｜材料制造工艺与可制造性"],
    "04-fixture":["定物术｜定位夹紧与工装夹具设计"],
    "05-mechanism":["机巧术｜机构与运动方案设计"],
    "06-selection":["驭机术｜传动与执行系统选型"],
    "07-verification":["问力术｜结构校核与工程验证"],
    "08-system":["统机术｜非标设备系统设计与交付"],
    "09-ai-evaluation":["鉴机术｜机械AI质量测评与规则表达"]
  };
  GROUPS.forEach(g => { CATALOG_MATCHES[g.keeper].push(g.name); });
  CATALOG_MATCHES[ADVENTURE.key].push(ADVENTURE.title);

  function clone(x){ return JSON.parse(JSON.stringify(x)); }
  function eq(a,b){ return JSON.stringify(a) === JSON.stringify(b); }
  function parseCanonical(main){
    const c = main && main.planImport && main.planImport.canonical;
    if (!c) return "";
    try { const p = JSON.parse(c); return p && p.talent && p.talent.name || ""; } catch(_){ return ""; }
  }
  function classifyName(name, catalog){
    const s = String(name || "").trim();
    if (!s) return null;
    const lists = [];
    if (catalog) {
      const old = Array.isArray(catalog.legacySkills) ? catalog.legacySkills : (Array.isArray(catalog.skills) ? catalog.skills : []);
      old.forEach(x => { if (x && x.id && x.name && s === x.name) lists.push(x.id); });
    }
    Object.keys(CATALOG_MATCHES).forEach(id => {
      if (CATALOG_MATCHES[id].some(label => s === label || s.startsWith(label + "｜") || s.startsWith(label + " |"))) lists.push(id);
    });
    const found = Array.from(new Set(lists));
    return found.length === 1 ? found[0] : found.length > 1 ? "!ambiguous!" : null;
  }
  function classifyTalent(t, catalog){
    if(t&&t.mechanicalLegacyId&&CATALOG_MATCHES[t.mechanicalLegacyId])return t.mechanicalLegacyId;
    return classifyName(t && t.n, catalog) || classifyName(t && t.sub, catalog);
  }
  function setParent(n, parent){ n.parent = parent; }
  function ensureNodeId(nodes, id){ return nodes.find(n => n.id === id) || null; }
  function currentMains(nodes, talentId){ return nodes.filter(n => n.kind === "main" && n.talent === talentId); }
  function stageNode(nodes, mainId, realm){ return nodes.find(n => n.parent === mainId && n.kind === "ms" && n.stage === realm) || null; }
  function newStageId(mainId, realm){ return mainId + "-combined-v11-realm-" + realm; }
  function archiveLooseRoot(nodes, oldMain, finalStageId, report){
    const roots = nodes.filter(n => n.parent === oldMain.id && !(n.kind === "ms" && n.stage));
    if (!roots.length) return;
    const groupId = oldMain.id + "-v11-unassigned-root";
    let group = ensureNodeId(nodes, groupId);
    if (!group){
      group = { id:groupId, kind:"ms", parent:finalStageId, n:"原主线未分境独立分支", note:"迁移前直接挂在主线下；保留其全部节点与完成条件，并作为圆满境的额外必要分支。", deliverable:"", done:false, created:oldMain.created || "" };
      nodes.push(group);
    }
    roots.forEach(n => setParent(n, group.id));
    report.movedUnassignedRoots += roots.length;
  }
  function protectTree(rootId,nodes){
    const seen=new Set([rootId]);let grew=true;
    while(grew){grew=false;nodes.forEach(n=>{if(seen.has(n.parent)&&!seen.has(n.id)){seen.add(n.id);n.preserveCompletionV11=true;grew=true;}});}
  }
  function canReapply(data){
    return !!(data && Number(data.mechanicalV11Version) >= 1);
  }

  function validate(before, after, report, axisId){
    const errors = [];
    const oldNodes = (before.quests && before.quests.nodes) || [];
    const newNodes = (after.quests && after.quests.nodes) || [];
    const oldTalentIds = [];
    Object.values(before.talents || {}).forEach(xs => (xs || []).forEach(t => oldTalentIds.push(t.id)));
    const newTalentIds = new Set();
    Object.values(after.talents || {}).forEach(xs => (xs || []).forEach(t => newTalentIds.add(t.id)));
    oldTalentIds.forEach(id => { if (!newTalentIds.has(id)) errors.push("talent ID missing: " + id); });
    const newNodeIds = new Set(newNodes.map(n => n.id));
    if(newNodeIds.size!==newNodes.length)errors.push("duplicate node ID");
    oldNodes.forEach(n => { if (!newNodeIds.has(n.id)) errors.push("node ID missing: " + n.id); });
    const newById=new Map(newNodes.map(n=>[n.id,n]));
    const structural=new Set(["parent","stage","formerStage","compositeBranch","branchLabel","hiddenMerged","mergedInto","legacyArchive","hiddenAdventure","preserveCompletionV11"]);
    oldNodes.forEach(old=>{
      const now=newById.get(old.id);if(!now)return;
      const strip=x=>Object.keys(x).filter(k=>!structural.has(k)).sort().reduce((o,k)=>(o[k]=x[k],o),{});
      if(!eq(strip(old),strip(now)))errors.push("node data changed beyond structural migration: "+old.id);
    });
    if (!eq(before.events || [], after.events || [])) errors.push("event rows changed");
    const nodeIds = new Set(newNodes.map(n => n.id));
    newNodes.forEach(n => { if (n.parent && !nodeIds.has(n.parent)) errors.push("orphan parent: " + n.id + " → " + n.parent); });
    Object.keys(after.talentAliases || {}).forEach(id => {
      if (!newTalentIds.has(id) || !newTalentIds.has(after.talentAliases[id])) errors.push("invalid talent alias: " + id);
    });
    newNodes.forEach(n=>{
      const seen=new Set([n.id]);let p=n.parent;
      while(p){if(seen.has(p)){errors.push("parent cycle: "+n.id);break;}seen.add(p);const pn=newNodes.find(x=>x.id===p);p=pn&&pn.parent;}
    });
    GROUPS.forEach(g => {
      (after.talents[axisId] || []).filter(t => t.state !== "retired" && t.mechanicalSkillKey === g.key).forEach(t => {
        const ms = currentMains(newNodes, t.id).filter(m => m.routeVersion);
        if (ms.length > 1) errors.push("multiple current mains: " + g.key);
        if (ms.length === 1){
          const realms = newNodes.filter(n => n.parent === ms[0].id && n.kind === "ms" && n.stage).map(n => n.stage).sort();
          if (!eq(realms, [1,2,3,4,5])) errors.push("invalid current stages: " + g.key);
        }
      });
    });
    return {ok:errors.length === 0, errors, report};
  }

  function prepare(input, catalog, registry){
    try {
      if (!input || typeof input !== "object") return {ok:false, errors:["data must be an object"]};
      if (canReapply(input)) return {ok:true, data:clone(input), report:{alreadyApplied:true, changed:false}};
      const before = clone(input), data = clone(input), nodes = data.quests && Array.isArray(data.quests.nodes) ? data.quests.nodes : [];
      const axes = data.axes || [];
      const mechById=axes.filter(a=>a.id==="mech");
      const axisMatches=mechById.length?mechById:axes.filter(a=>/机械/.test(String(a.name||""))&&a.state!=="abandoned");
      if (axisMatches.length !== 1) return {ok:false, errors:[axisMatches.length?"机械道不唯一；未更改存档":"无法定位机械道；未更改存档"]};
      const axis = axisMatches[0];
      // 六门迁移的展示名称固定为“机械”；保留旧名便于回溯，但不改道 ID、经验或历史记录。
      if (axis.name !== "机械") {
        if (axis.originalName == null) axis.originalName = axis.name;
        axis.name = "机械";
      }
      const axisId = axis.id;
      const list = data.talents && data.talents[axisId] || [];
      const report = {alreadyApplied:false, changed:true, axisId, activeKeys:[], aliases:0, pairedMains:0, wrappersAdded:0, movedUnassignedRoots:0, adventureCreated:false};
      const classified = new Map();
      const canonicalNames = new Map();
      nodes.filter(n => n.kind === "main" && list.some(t=>t.id===n.talent)).forEach(m => {
        const id = classifyName(parseCanonical(m), catalog);
        if (id === "!ambiguous!") throw new Error("主线导入元数据无法唯一匹配：" + m.id);
        if (id) {
          const arr = canonicalNames.get(id) || [];
          arr.push(m); canonicalNames.set(id, arr);
        }
      });
      const talentMatches = new Map();
      list.forEach(t => {
        const id = classifyTalent(t, catalog);
        if (id === "!ambiguous!") throw new Error("神通名称无法唯一匹配旧目录：" + t.id);
        if (id){ const arr=talentMatches.get(id)||[]; arr.push(t); talentMatches.set(id,arr); classified.set(t.id,id); }
      });
      // Canonical route metadata is authoritative even if a user renamed the talent card.
      canonicalNames.forEach((mains,id) => {
        const ids = Array.from(new Set(mains.map(m => m.talent).filter(Boolean)));
        if (ids.length > 1) throw new Error("旧路线“"+id+"”指向多个神通，需人工核对");
        if (ids.length === 1){
          const t = list.find(x => x.id === ids[0]);
          if (!t) throw new Error("主线引用的神通不存在：" + ids[0]);
          const prior = classified.get(t.id);
          if (prior && prior !== id) throw new Error("主线与神通名称分类冲突：" + t.id);
          classified.set(t.id,id);
          const arr=talentMatches.get(id)||[]; if(!arr.includes(t))arr.push(t); talentMatches.set(id,arr);
        }
      });
      // If a class has duplicates, do not guess which record owns the active route.
      Object.keys(CATALOG_MATCHES).forEach(id => {
        const arr = talentMatches.get(id) || [];
        if (arr.length > 1) {
          const group=GROUPS.find(g=>g.sourceIds.includes(id));
          const preferred = arr.filter(t => t.n === (id===group?.keeper ? group.name : ""));
          if (preferred.length !== 1) throw new Error("“"+id+"”匹配到多个已有神通，未自动合并");
          talentMatches.set(id, preferred);
        }
      });
      function single(id){ return (talentMatches.get(id)||[])[0] || null; }
      function mainsFor(id, talent){
        const meta = canonicalNames.get(id) || [];
        const own = talent ? currentMains(nodes,talent.id) : [];
        const merged = Array.from(new Map(meta.concat(own).map(m=>[m.id,m])).values());
        return merged;
      }
      function chooseKeeper(g){
        const t = single(g.keeper) || g.sourceIds.slice(1).map(single).find(Boolean) || null;
        if (!t) return null;
        const nameMatches = list.filter(x => x.id !== t.id && x.n === g.name && x.mergedInto !== t.id);
        if (nameMatches.length > 0) throw new Error("“"+g.name+"”已有重复卡片，请人工检查");
        if(t.n!==g.name&&t.originalName==null)t.originalName=t.n;
        t.n = g.name; t.mechanicalSkillKey = g.key; t.state = "active";
        if (t.legacyRealm == null && typeof t.realm === "number") t.legacyRealm = t.realm;
        const aliases = [];
        g.sourceIds.forEach(id => { const s=single(id); if(s && s.id!==t.id) aliases.push(s); });
        aliases.forEach(s => {
          if(s.legacyRealm == null && typeof s.realm === "number")s.legacyRealm=s.realm;
          s.mergedInto = t.id; s.mechanicalSkillKey = g.key; s.state="retired";
          data.talentAliases[s.id] = t.id; report.aliases++;
        });
        report.activeKeys.push(g.key);
        return {talent:t, aliases};
      }
      if (!data.talentAliases || typeof data.talentAliases !== "object") data.talentAliases = {};
      if (!Array.isArray(data.adventures)) data.adventures = [];
      const preparedGroups = [];
      GROUPS.forEach(g => { const chosen=chooseKeeper(g); if(chosen)preparedGroups.push({group:g,...chosen}); });
      if(preparedGroups.length!==GROUPS.length)throw new Error("机械旧目录未匹配到全部六门；存档未迁移");
      list.filter(t=>t.mechanicalArchiveKey).forEach(t=>{
        const g=GROUPS.find(x=>x.key===t.mechanicalArchiveKey);if(!g)throw new Error("未知历史神通归档目标："+t.id);
        const keeper=single(g.keeper);if(!keeper)throw new Error("历史神通缺少并入目标："+t.id);
        if(t.id!==keeper.id){if(t.legacyRealm==null&&typeof t.realm==="number")t.legacyRealm=t.realm;t.mergedInto=keeper.id;t.state="retired";data.talentAliases[t.id]=keeper.id;report.aliases++;}
        nodes.filter(n=>n.kind==="main"&&n.talent===t.id).forEach(n=>{n.hiddenMerged=true;n.legacyArchive=true;protectTree(n.id,nodes);});
      });
      // Keep the former AI-evaluation record and route; expose it as an adventure, never as a sixth realm track.
      const adventureTalent = single(ADVENTURE.key);
      if (adventureTalent){
        if(adventureTalent.legacyRealm == null && typeof adventureTalent.realm === "number")adventureTalent.legacyRealm=adventureTalent.realm;
        if(adventureTalent.n!==ADVENTURE.title&&adventureTalent.originalName==null)adventureTalent.originalName=adventureTalent.n;
        adventureTalent.n=ADVENTURE.title; adventureTalent.state="retired"; adventureTalent.adventureId=ADVENTURE.id;
        const adventureMains=mainsFor(ADVENTURE.key,adventureTalent);
        const ids=adventureMains.map(m=>m.id);
        const existing=data.adventures.find(a=>a.id===ADVENTURE.id);
        const available=(registry && Array.isArray(registry.resources) ? registry.resources : []).map(r=>r.id).filter(Boolean);
        const resourceIds=available.filter(id=>["MECH-SRC-DRAW-001","MECH-SRC-TOL-001"].includes(id));
        const adventure={id:ADVENTURE.id,title:ADVENTURE.title,talentId:adventureTalent.id,mainIds:ids,resourceIds:existing&&Array.isArray(existing.resourceIds)?existing.resourceIds:resourceIds};
        if(existing)Object.assign(existing,adventure);else data.adventures.push(adventure);
        adventureMains.forEach(m=>{m.hiddenAdventure=true;protectTree(m.id,nodes);});
        report.adventureCreated=true;
      }
      // Convert each pair of same-realm stage branches into one new fixed composite stage.
      preparedGroups.filter(x=>x.group.sourceIds.length>1).forEach(({group,talent,aliases})=>{
        const mains=[];
        [talent].concat(aliases).forEach(t=>mainsFor(classified.get(t.id) || (t.id===talent.id?group.keeper:group.sourceIds.find(k=>single(k)&&single(k).id===t.id)),t).forEach(m=>{if(!mains.includes(m))mains.push(m);}));
        const keeperMains=currentMains(nodes,talent.id).filter(m=>m.routeVersion);
        if(keeperMains.length>1)throw new Error("keeper有多条五境主线，需人工核对："+group.key);
        const keeperMain=keeperMains[0];
        if(!keeperMain) return; // A new plan will be added by the six-skill maintainer, if needed.
        const sourceTalentIds=aliases.map(t=>t.id);
        const sourceMains=mains.filter(m=>m!==keeperMain && (sourceTalentIds.includes(m.talent) || group.sourceIds.includes(classified.get(m.talent))));
        if(sourceTalentIds.length && sourceMains.length!==sourceTalentIds.length)throw new Error("配对旧主线不齐全，需人工核对："+group.key);
        protectTree(keeperMain.id,nodes);sourceMains.forEach(m=>protectTree(m.id,nodes));
        for(let r=1;r<=5;r++){
          const id=newStageId(keeperMain.id,r);
          let wrapper=ensureNodeId(nodes,id);
          if(wrapper&&!wrapper.compositeV11)throw new Error("组合境固定ID已被其他节点占用："+id);
          if(!wrapper){
            wrapper={id,kind:"ms",parent:keeperMain.id,stage:r,n:["","初窥","小成","熟练","大成","圆满"][r],goal:"",note:"",deliverable:"",evidence:"",done:false,created:keeperMain.created||""};
            nodes.push(wrapper);report.wrappersAdded++;
          }
          const branchIds=new Set();
          const sourceStages=[];
          const originalMains=[keeperMain].concat(sourceMains);
          originalMains.forEach(m=>{
            const st=stageNode(nodes,m.id,r);
            if(st){sourceStages.push(st);branchIds.add(st.id);}
          });
          if(sourceTalentIds.length && sourceStages.length!==2)throw new Error("配对路线缺少第"+r+"境旧分支，未完成安全迁移："+group.key);
          if(!wrapper.goal)wrapper.goal="同境所有保留分支均达成，并由用户确认组合境。";
          if(!wrapper.note)wrapper.note="完成组合境前，分别检查各旧分支原验收条件。";
          if(!wrapper.deliverable)wrapper.deliverable="同境分支成果与组合验收记录";
          sourceStages.forEach((st,index)=>{
            st.formerStage=st.stage;
            delete st.stage;
            st.compositeBranch=true;
            st.branchLabel=group.key==="manufacturing"?(index===0?"材料工艺":"工装设计"):group.key==="mechanism"?(index===0?"机构设计":"传动选型"):(index===0?"主分支":"并入分支");
            setParent(st,wrapper.id);
          });
          wrapper.branchNodeIds=Array.from(branchIds);
          const allWasDone=sourceStages.length===2 && sourceStages.every(st=>!!st.done);
          const priorDone=r===1 || nodes.some(n=>n.id===newStageId(keeperMain.id,r-1) && n.done);
          wrapper.done=allWasDone&&priorDone;
          wrapper.manual=false; wrapper.legacy=false;
          wrapper.compositeV11=true;
        }
        // Keep each former source main ID as a hidden archive header; its stage branches now live below wrappers.
        sourceMains.forEach(m=>{
          m.hiddenMerged=true; m.mergedInto=talent.id; m.legacyArchive=true;
        });
        // The old keeper stage roots not assigned by stage remain intact under a final-stage required group.
        archiveLooseRoot(nodes,keeperMain,newStageId(keeperMain.id,5),report);
        sourceMains.forEach(m=>archiveLooseRoot(nodes,m,newStageId(keeperMain.id,5),report));
        report.pairedMains += sourceMains.length;
        let attained=0;
        for(let r=1;r<=5;r++){const w=ensureNodeId(nodes,newStageId(keeperMain.id,r));if(!w||!w.done)break;attained=r;}
        talent.realm=attained;
      });
      // Hide retired pair source main shells; 09 remains a separately accessible adventure main.
      nodes.filter(n=>n.kind==="main" && n.talent).forEach(m=>{
        const alias=data.talentAliases[m.talent];
        if(alias && alias!==m.talent)m.hiddenMerged=true;
      });
      data.mechanicalV11Version=1;
      const checked=validate(before,data,report,axisId);
      if(!checked.ok)return {ok:false,errors:checked.errors,report};
      return {ok:true,data,report};
    } catch(e){ return {ok:false,errors:[String(e && e.message || e)]}; }
  }
  return {GROUPS,ADVENTURE,prepare,validate,canonicalTalentId:function(id,aliases){let cur=id,seen=new Set();while(aliases&&aliases[cur]&&!seen.has(cur)){seen.add(cur);cur=aliases[cur];}return cur;}};
});
