const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function sampleData(){
  const scope={};scope.window=scope;vm.createContext(scope);
  vm.runInContext(fs.readFileSync(path.resolve(__dirname,'../../data.js'),'utf8'),scope);
  // Only public vocabulary/configuration is reused. No character, assets, links or history copied.
  const data={};for(const key of ['realms','realmThresholds','realmMeans','tiers','tRealm','tRealmMeans','tagGroups','tagHints'])data[key]=JSON.parse(JSON.stringify(scope.ZHIWO[key]));
  data.meta={version:'0.9.5',schema:17,updated:'2026-10-20'};
  data.forum={version:2,posts:[],removed:[]};
  data.character={name:'桌面验证角色 · 合成数据',level:1,levelSource:'合成验证',basePower:0,totalPower:100,talent:0,levelCap:120,spiritRoot:{name:'试炼',grade:'样本',note:'不是个人成绩'},exp:{current:0,rule:'合成验证，不代表真实经验'},expBase:100,expStep:50};
  const keys=['Ti','Ne','Si','Fe','Te','Ni','Se','Fi'];data.dims=Object.fromEntries(keys.map(k=>[k,{cn:k,ratio:.125,desc:'合成维度'}]));
  data.groups=Array.from({length:4},(_,i)=>({id:i+1,zone:'合成区',label:'维度'+(i+1),feel:'样本',dims:keys.slice(i*2,i*2+2)}));
  data.axes=[{id:'lab',name:'合成验证道',alias:'试炼',color:'#2b8c73',state:'active',packs:[],note:'只用于桌面技术验证'}];
  data.talents={lab:[{id:'lab-talent',n:'桌面试炼',tier:1,realm:0,xp:0,state:'active',boundary:'合成验证，不代表个人能力'}]};
  data.links={};data.arts=[];data.vault={cats:[],tags:[]};data.events=[];data.history={series:[],marks:[]};
  data.quests={dailyVersion:1,dailyRecords:[],nodes:[{id:'lab-main',kind:'main',talent:'lab-talent',parent:null,n:'桌面试炼',routeVersion:1}]};
  ['初窥','小成','熟练','大成','圆满'].forEach((name,i)=>{
    data.quests.nodes.push({id:'lab-stage-'+(i+1),kind:'ms',parent:'lab-main',stage:i+1,n:name,goal:'合成阶段目标'+(i+1),note:'验证内容可保存并恢复',done:false});
    for(let t=0;t<(i===0?4:1);t++)data.quests.nodes.push({id:`lab-task-${i+1}-${t}`,kind:'task',parent:'lab-stage-'+(i+1),n:i===0?['拖动任务甲','拖动任务乙','中文日记输入验证','备份恢复验证'][t]:'后境合成任务'+(i+1),note:'这是假数据，用来验证拖排与存储。',deliverable:'界面操作与重启恢复一致',done:false,xp:0,...(i===0?{plan:'2030-01-08',planPeriod:'afternoon',planOrder:t}:{}),...(i===0&&t===0?{quadrant:'q2'}:{})});
  });
  data.adventures=[{id:'lab-project',title:'合成奇遇',axisId:'lab',state:'active',modelVersion:1,description:'不是现实项目',logs:[]}];
  data.diary=[{id:'lab-diary',date:'2030-01-08',title:'中文与搜索验证',body:'今天完成了桌面验证。\n图纸尺寸已核对；这是一篇合成日记。',createdAt:'2030-01-08T08:00',updatedAt:'2030-01-08T08:00'}];
  data.lifeVersion=1;data.taskBoardVersion=1;data.adventureModelVersion=1;data.mechanicalV11Version=1;data.mechanicalTextMigration={version:1};data.resourceConnections=[];
  data.quests.practiceVersion=1;data.quests.practiceRecords=[];
  for(const n of data.quests.nodes.slice())if(n.kind==='task'&&n.plan){data.quests.nodes.push({id:'practice-plan-'+n.id,kind:'task',parent:null,independent:true,practiceParentId:n.id,n:n.n,xp:0,done:false,plan:n.plan,planPeriod:n.planPeriod,planOrder:n.planOrder,createdAt:'2030-01-08T08:00'});n.plan='';delete n.planPeriod;delete n.planOrder;}
  return data;
}
module.exports={sampleData};
