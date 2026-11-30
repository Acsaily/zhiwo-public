/* 知我 AI 规划包 v1/v2：v2 增加嵌套里程碑与低权重任务奖励，兼容旧包。 */
window.ZhiwoPlan = (() => {
  const realms = ["初窥", "小成", "熟练", "大成", "圆满"];
  const scopes = ["tool", "workflow", "system"];
  const rigors = ["basic", "repeatable", "transferable"];
  const tiers = ["人阶下品", "人阶中品", "人阶上品", "地阶下品", "地阶中品", "地阶上品", "天阶下品", "天阶中品", "天阶上品"];
  function example(){
    return {
      format:"zhiwo.plan", version:1,
      talent:{name:"<填写神通名称>",description:"<填写用途与说明>",boundary:"<填写学习范围及不包含的内容>"},
      main:{name:"<填写主线名称>",goal:"<填写最终要能做到什么>"},
      grade:{scope:"workflow",rigor:"repeatable",suggestedTier:"地阶中品",reason:"<填写根据终点和验收要求评品阶的理由>"},
      planning:{scheduleConfirmed:false,assumptions:["<填写起点、工具等假设；无假设可用空数组>"]},
      stages:realms.map((name,i)=>({realm:i+1,goal:"<填写"+name+"的具体能力目标>",criteria:"<填写可验证的验收指标>",deliverable:"<填写预期成果>",
        milestones:[{name:"<填写子里程碑名称>",criteria:"<填写子里程碑验收标准>",deliverable:"<填写预期成果>",
          tasks:[{name:"<填写具体行动任务>",description:"<填写做什么以及完成条件>"}]}],tasks:[]}))
    };
  }
  function prompt(idea=""){
    return `你是我的学习路线规划助手。我要把一个学习点子变成「知我」里的神通与五境路线。请承担约 80% 的方案设计、细化和整理工作，我负责约 20% 的回答、纠偏和最终确认。

【访谈方式】
先理解我的点子，优先弄清用途、学习边界与专家级圆满终点。默认建立零基础到范围内专家的完整固定路线，不先测我的当前能力，不因已有经验删掉前期指标；我自己对照成果手动完成。每轮最多问 3 个关键问题，给易选的选项和推荐答案。对于我不知道的问题，主动提出合理默认方案，并标明假设；能从上下文推断的信息不重复问。信息够用后就给草案。不要把空白表格转成大量问答让我填。
我的个人时间会变化，默认只规划学习路线和成果验收，不安排每天几小时、每周几次、每月进度、具体日期或完成期限，也不要把每周可用时间作为必答问题。只有我明确同意加入排期或定期练习时，才讨论相应频次或日期。练习数量作为验收指标可以写，但与日历频次分开。

【五境规则】
每门神通固定五个境界，按序达成。五境都明确数量、质量指标和必须交付的破关成果，并细化可执行任务；远期同样给入口、步骤、取证方法，不只写口号。子里程碑数量和深度不决定品阶，也不改变境界。理解后才可记录知识笔记，低权重笔记和经验不能代替能力成果。数量是个人成就指标，不冒充行业统一等级。
1 初窥：理解基本概念、工具和流程，借助教程完成基础结果。
2 小成：无需逐步教程，独立完成常见实际任务；允许查资料。
3 熟练：多次稳定复现，处理常见变化，形成自己的操作流程。
4 大成：解决本技能范围内的复杂或非标准问题，控制质量与效率，产出可复用成果。
5 圆满：达到明确专业范围内的专家级能力，处理复杂问题、有真实应用或对应验证、复核和方法迁移；不等于所有行业专家。需要实物或他人意见时写明获取步骤，缺条件保持未完成。
各境指标写成可观察的行为与验收条件，避免「充分理解」「熟练掌握」这类无法确认的口号。路线不按我当前水平缩水，导入包不把任何阶段标成已完成；已有能力由我导入后验收。
每境给子里程碑、阶段性任务和必要的更小里程碑。每条叶子任务用「修炼内容」「破关条件」说明资料入口/题面、操作、输出与自检。不要为凑数拆重复任务。成果是预期交付，不能假称已经完成。

【品阶规则】
人地天看圆满目标的范围，代码 scope：tool=明确工具或窄范围技能（人阶）；workflow=完整工作流或专业项目（地阶）；system=跨领域体系、原创方法或标准（天阶）。
下中上看最终验收要求，代码 rigor：basic=核心路径跑通且有代表性成果（下品）；repeatable=多种场景稳定复现且有质量标准（中品）；transferable=形成可复用方法并能迁移到新问题（上品）。
scope 与 rigor 的三乘三组合得到人／地／天 × 下／中／上九档。请根据实际终点主动选择并解释，不把选择题丢给我，不根据里程碑数量、学习时长或当前水平判品阶。

【讨论与定稿】
先用可读的文字给草案，说明范围、五境、子里程碑、任务、建议品阶、理由和假设。接收我的修改，调整关联阶段并检查路线是否连贯。允许我之后在知我继续修改；方案不是不可变的承诺。
只有我明确说「方案确认，输出导入包」之后，才输出最终 JSON。输出一个独立的 json 代码块，包含完整规划，不省略内容，不加 JSON 注释，不输出可执行代码，不要求我手工转换字段。无需任何厂商插件、API 或指定平台。

【zhiwo.plan v2 格式契约（v1仍兼容）】
使用下方结构，替换所有 <填写...> 占位符，将 version 改为数字 2。stages 必须恰好五项，realm 为数字 1 到 5，各出现一次。goal、criteria 必须具体且非空；milestones 与 tasks 是数组，可以为空。v2 的每个 milestone 可包含 milestones 数组，递归最多8层；任务仍是叶子，复杂阶段任务用里程碑分组下挂更小步骤。v1只允许原有单层结构。
talent.name／description／boundary、main.name／goal、grade.scope／rigor／reason 为非空文本。grade.suggestedTier 用上述规则得到的中文九档名称。planning.assumptions 只记录规划相关假设，不输出无关个人资料。
默认 planning.scheduleConfirmed=false，所有任务均为普通阶段性任务，含 name、description；v2可选 reward（0–20的整数），理解笔记建议1，实际练习/成果建议5–10，默认0；这是完成奖励，不代表境界或能力。不用填耗时、日期、频次。不要添加 xp、id、parent、done、doneAt、schema 或存档数据。
若我明确同意加入时间安排：planning.scheduleConfirmed=true，普通任务可额外给 kind="task" 与 plan="YYYY-MM-DD"；定期任务给 kind="rec"、cycle（daily/every/weekly/weekday）、goal（累计达标次数），并按周期给 every（间隔天数）或 times（每周次数）或 weekdays（数字 1=周一至 7=周日的数组）。知我导入时还会让我选择是否采用这些安排。
不用添加任何未定义字段。名称尽量不超过 160 字，每个长文本不超过 6000 字，总节点不超过 500；过于庞大的目标先拆成多门神通。

${JSON.stringify(example(),null,2)}

${idea.trim() ? "【我的学习点子】\n"+idea.trim() : "接下来我会告诉你我的学习点子，请从简短访谈开始。"}`;
  }
  function parse(raw){
    const errors=[],warnings=[];
    const fail=message=>{if(errors.length<50)errors.push(message);};
    if(typeof raw!=="string" || raw.length>260000) return {ok:false,errors:["规划包需为文本，且不超过 260000 字符。"],warnings};
    let source=raw.replace(/^\uFEFF/,"").trim();
    const fence=source.match(/^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i);
    if(fence)source=fence[1].trim();
    let input;
    try{input=JSON.parse(source);}catch(e){return {ok:false,errors:["JSON 解析失败："+e.message+"。请复制整个 JSON 或单个 json 代码块，不带前后的说明。"],warnings};}
    function record(value,path,allowed){
      if(!value || typeof value!=="object" || Array.isArray(value)){fail(path+"：应为对象。");return {};}
      Object.keys(value).forEach(key=>{if(!allowed.includes(key))fail(path+"."+key+"：未定义字段，请按对应版本 zhiwo.plan 格式输出。");});
      return value;
    }
    function text(value,path,required=false,max=6000){
      if(value==null && !required)return "";
      if(typeof value!=="string"){fail(path+"：应为文本。");return "";}
      const s=value.trim();
      if(required && !s)fail(path+"：不能为空。");
      if(s.length>max)fail(path+"：超过 "+max+" 字。");
      if(/^<填写[^>]*>$/.test(s))fail(path+"：示例占位符尚未替换。");
      return s;
    }
    function array(value,path,max,optional=false){
      if(value==null && optional)return [];
      if(!Array.isArray(value)){fail(path+"：应为数组。");return [];}
      if(value.length>max)fail(path+"：最多 "+max+" 项。");
      return value.slice(0,max);
    }
    function int(value,path,min,max){
      if(!Number.isInteger(value)||value<min||value>max){fail(path+"：应为 "+min+"–"+max+" 的整数。");return min;}
      return value;
    }
    const root=record(input,"根对象",["format","version","talent","main","grade","planning","stages"]);
    if(root.format!=="zhiwo.plan")fail("format：必须为 zhiwo.plan。此入口不接受整包存档。");
    if(root.version!==1 && root.version!==2)fail("version：仅支持数字 1 或 2。");
    const v2=root.version===2;
    const p=record(root.planning,"planning",["scheduleConfirmed","assumptions"]);
    if(typeof p.scheduleConfirmed!=="boolean")fail("planning.scheduleConfirmed：必须为 true 或 false，默认路线规划用 false。");
    const planning={scheduleConfirmed:p.scheduleConfirmed===true,assumptions:array(p.assumptions,"planning.assumptions",20,true).map((x,i)=>text(x,"planning.assumptions["+i+"]",true))};
    const t=record(root.talent,"talent",["name","description","boundary"]);
    const talent={name:text(t.name,"talent.name",true,160),description:text(t.description,"talent.description",true),boundary:text(t.boundary,"talent.boundary",true)};
    const m=record(root.main,"main",["name","goal"]);
    const main={name:text(m.name,"main.name",true,160),goal:text(m.goal,"main.goal",true)};
    const g=record(root.grade,"grade",["scope","rigor","suggestedTier","reason"]);
    if(!scopes.includes(g.scope))fail("grade.scope：选择 tool、workflow 或 system。");
    if(!rigors.includes(g.rigor))fail("grade.rigor：选择 basic、repeatable 或 transferable。");
    const calculated=scopes.indexOf(g.scope)*3+rigors.indexOf(g.rigor);
    const suggested=g.suggestedTier==null?tiers[calculated]:text(g.suggestedTier,"grade.suggestedTier",true,160);
    if(!tiers.includes(suggested))fail("grade.suggestedTier：应为人阶下品至天阶上品的九档名称。");
    else if(suggested!==tiers[calculated])warnings.push("AI 建议 "+suggested+"，按范围与验收规则应为 "+tiers[calculated]+"；请在预览中确认采用哪一档。");
    const grade={scope:g.scope,rigor:g.rigor,suggestedTier:suggested,reason:text(g.reason,"grade.reason",true)};
    let nodeCount=6;
    function task(value,path){
      const x=record(value,path,["name","description","kind","plan","cycle","every","times","weekdays","goal",...(v2?["reward"]:[])]);
      nodeCount++;
      const kind=x.kind==null?"task":x.kind;
      if(!["task","rec"].includes(kind))fail(path+".kind：只允许 task 或 rec。");
      const result={name:text(x.name,path+".name",true,160),description:text(x.description,path+".description",true),kind};
      if(v2 && x.reward!=null)result.reward=int(x.reward,path+".reward",0,20);
      if(x.plan!=null){
        const date=text(x.plan,path+".plan");
        if(date && (!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date))fail(path+".plan：应为有效 YYYY-MM-DD 日期。");
        if(date && !planning.scheduleConfirmed)fail(path+".plan：未确认时间安排，请删除日期或与用户确认后将 scheduleConfirmed 设为 true。");
        if(date)result.plan=date;
      }
      if(kind==="rec"){
        if(!planning.scheduleConfirmed)fail(path+"：定期任务需用户明确同意时间安排（scheduleConfirmed=true）。");
        if(!["daily","every","weekly","weekday"].includes(x.cycle))fail(path+".cycle：应为 daily/every/weekly/weekday。");
        result.cycle=x.cycle;result.goal=int(x.goal,path+".goal",1,50000);
        if(x.plan)fail(path+".plan：定期任务用周期规则，不使用单日排期。");
        if(x.cycle==="every")result.every=int(x.every,path+".every",1,3650);
        else if(x.every!=null)fail(path+".every：只用于 every 周期。");
        if(x.cycle==="weekly")result.times=int(x.times,path+".times",1,7);
        else if(x.times!=null)fail(path+".times：只用于 weekly 周期。");
        if(x.cycle==="weekday"){
          result.weekdays=array(x.weekdays,path+".weekdays",7).map((n,i)=>int(n,path+".weekdays["+i+"]",1,7));
          if(!result.weekdays.length || new Set(result.weekdays).size!==result.weekdays.length)fail(path+".weekdays：至少一个星期，不能重复。");
        }else if(x.weekdays!=null)fail(path+".weekdays：只用于 weekday 周期。");
      }else if(["cycle","every","times","weekdays","goal"].some(k=>x[k]!=null))fail(path+"：普通任务不使用周期或累计打卡字段。");
      return result;
    }
    function milestone(value,path,depth=1){
      const x=record(value,path,["name","criteria","deliverable","tasks",...(v2?["milestones"]:[])]);nodeCount++;
      const result={name:text(x.name,path+".name",true,160),criteria:text(x.criteria,path+".criteria",true),deliverable:text(x.deliverable,path+".deliverable"),tasks:[]};
      if(depth>8 || nodeCount>500){fail(path+"：最多8层子里程碑、总节点最多500。");return result;}
      result.tasks=array(x.tasks,path+".tasks",30,true).map((n,i)=>task(n,path+".tasks["+i+"]"));
      if(v2)result.milestones=array(x.milestones,path+".milestones",20,true).map((n,i)=>milestone(n,path+".milestones["+i+"]",depth+1));
      return result;
    }
    const stages=array(root.stages,"stages",5).map((value,i)=>{
      const path="stages["+i+"]",s=record(value,path,["realm","goal","criteria","deliverable","milestones","tasks"]);
      return {realm:int(s.realm,path+".realm",1,5),goal:text(s.goal,path+".goal",true),criteria:text(s.criteria,path+".criteria",true),deliverable:text(s.deliverable,path+".deliverable"),
        milestones:array(s.milestones,path+".milestones",20,true).map((n,j)=>milestone(n,path+".milestones["+j+"]")),
        tasks:array(s.tasks,path+".tasks",30,true).map((n,j)=>task(n,path+".tasks["+j+"]"))};
    }).sort((a,b)=>a.realm-b.realm);
    if(stages.length!==5 || stages.some((s,i)=>s.realm!==i+1))fail("stages：必须包含 realm 1–5 五个不同境界，各出现一次。");
    if(nodeCount>500)fail("规划共有 "+nodeCount+" 个节点，最多 500；请拆成多门神通。");
    const plan={format:"zhiwo.plan",version:root.version,talent,main,grade,planning,stages};
    return {ok:errors.length===0,errors,warnings,plan,canonical:JSON.stringify(plan),calculatedTier:calculated};
  }
  function tasks(plan){
    const out=[];
    function collect(m,path){
      m.tasks.forEach((task,k)=>out.push({path:path+".t."+k,task}));
      (m.milestones||[]).forEach((child,j)=>collect(child,path+".m."+j));
    }
    plan.stages.forEach((s,i)=>{
      s.tasks.forEach((task,j)=>out.push({path:i+".t."+j,task}));
      s.milestones.forEach((m,j)=>collect(m,i+".m."+j));
    });
    return out;
  }
  function counts(plan){
    const list=tasks(plan);
    let milestones=0;function count(m){milestones++;(m.milestones||[]).forEach(count);}plan.stages.forEach(s=>s.milestones.forEach(count));
    return {stages:plan.stages.length,milestones,tasks:list.length,
      recurring:list.filter(x=>x.task.kind==="rec").length,dated:list.filter(x=>x.task.plan).length};
  }
  function repair(errors){return "请修复刚才的知我规划包，保留我们已敲定的学习路线，修复以下错误：\n"+errors.map((s,i)=>(i+1)+". "+s).join("\n")+"\n按原版本契约重新输出完整 JSON（嵌套里程碑/reward需version=2），使用一个 json 代码块，不输出省略号、注释或前后说明。默认只规划路线，未经我确认不要添加时间安排。";}
  return {example,prompt,parse,tasks,counts,repair,realms,scopes,rigors,tiers};
})();
