const fs=require('node:fs'),path=require('node:path'),{sampleData}=require('./fixture.cjs');
const root=path.resolve(__dirname,'..'),project=path.resolve(root,'..'),dist=path.join(root,'dist');
const experiment=process.env.ZHIWO_DESKTOP_EXPERIMENT==='1';
const version=experiment?'0.17.0-beta.2':require('../package.json').version;
if(path.dirname(dist)!==root)throw Error('Invalid staging directory');
fs.mkdirSync(dist,{recursive:true});
const source=fs.readFileSync(path.join(project,'index.html'),'utf8');
if(!/const SCHEMA = 22;/.test(source))throw Error('Prototype schema changed: review the desktop compatibility boundary first');
if(source.match(/const APP_VERSION = "([^"]+)";/)?.[1]!==require('../package.json').version)throw Error('Displayed app version and package version differ');
fs.copyFileSync(path.join(project,'forum.css'),path.join(dist,'forum.css'));
fs.cpSync(path.join(project,'src'),path.join(dist,'src'),{recursive:true});
const scripts=[...source.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m=>m[1]);
for(const relative of scripts){
  if(relative==='data.js')continue;
  const target=path.resolve(dist,relative);if(!target.startsWith(dist+path.sep))throw Error('Invalid runtime file');
  fs.mkdirSync(path.dirname(target),{recursive:true});
  // Generated desktop copy only. Public web files retain their own storage.
  fs.writeFileSync(target,fs.readFileSync(path.join(project,relative),'utf8').replace(/\blocalStorage\b/g,'desktopStorage'));
}
const data=sampleData();fs.writeFileSync(path.join(dist,'data.js'),'window.ZHIWO = '+JSON.stringify(data)+';\n');
const attentionSample=require('../../src/domain/business.js').restore(require('../../src/domain/attention.js').migrate(data,require('../../src/domain/approved-directions.js')));
fs.writeFileSync(path.join(dist,'sample.json'),JSON.stringify({schema:22,savedAt:'2030-01-08T08:00',data:attentionSample}));
let fitnessStatsAssets = '';
if (experiment || process.env.ZHIWO_FITNESS_INTEGRATED === '1') {
  const fitnessProject = path.resolve(project, '../fitness-app');
  for (const asset of ['fitness-desktop-stats.css', 'fitness-desktop-stats.js', 'fitness-catalog.js', 'fitness-training.js']) {
    fs.copyFileSync(path.join(fitnessProject, asset), path.join(dist, asset));
  }
  fs.copyFileSync(path.join(fitnessProject, '电脑端排课.html'), path.join(dist, 'fitness-planner.html'));
  fitnessStatsAssets = '<link rel="stylesheet" href="fitness-desktop-stats.css"><script src="fitness-desktop-stats.js"></script>';
}
// Change only the generated lab copy: do not auto-install personal routes in synthetic data.
const prototype=source.replace(/\blocalStorage\b/g,'desktopStorage')
  .replace(/const APP_VERSION = "[^"]+";/,`const APP_VERSION = "${version}";`)
  .replace('<head>','<head><script src="desktop-storage.js"></script>'+fitnessStatsAssets)
  .replace('let fitnessStartupMigration=true;','let fitnessStartupMigration=false;')
  .replace('</body>','<script src="prototype-bridge.js"></script></body>');
fs.writeFileSync(path.join(dist,'prototype.html'),prototype);
for(const file of ['index.html','lab.css','lab.js','resource-opening.js','ledger-connections.js','prototype-bridge.js','desktop-storage.js','autosave.js','journal.js','avatar-behavior.js','avatar-profiles.js','avatar.js','avatar.css','waketime-history.html','waketime-history.js']){
  const target=path.join(dist,file);
  if(file==='index.html'){
    const shell=fs.readFileSync(path.join(root,'ui',file),'utf8');
    if(!shell.includes('__ZHIWO_VERSION__'))throw Error('Shell version placeholder missing');
    const versionedShell=shell.replace('__ZHIWO_VERSION__',version);
    fs.writeFileSync(target,experiment
      ? versionedShell.replace('<title>知我 · Windows桌面预览</title>',`<title>知我实验版 · ${version}</title>`)
      : versionedShell);
  }else fs.copyFileSync(path.join(root,'ui',file),target);
}
fs.mkdirSync(path.join(dist,'vendor'),{recursive:true});
for(const [source,target] of [['pixi.js/dist/browser/pixi.min.js','pixi.min.js'],['pixi-live2d-display/dist/cubism4.min.js','cubism4.min.js'],['pixi.js/LICENSE','pixi-LICENSE.txt'],['pixi-live2d-display/LICENSE','pixi-live2d-LICENSE.txt']])fs.copyFileSync(path.join(root,'node_modules',source),path.join(dist,'vendor',target));
const audit=path.join(root,'evidence/model-audit.json');
fs.writeFileSync(path.join(dist,'avatar-audit.json'),fs.existsSync(audit)?fs.readFileSync(audit):JSON.stringify({status:'not-audited',renderingVerified:false,note:'没有复制或加载模型；等待只读审计与授权边界确认'}));
// Small code-native validation icon. Generated artifact, not an imported model/texture.
const size=32,pixels=Buffer.alloc(size*size*4),mask=Buffer.alloc(size*4),dib=Buffer.alloc(40);
dib.writeUInt32LE(40);dib.writeInt32LE(size,4);dib.writeInt32LE(size*2,8);dib.writeUInt16LE(1,12);dib.writeUInt16LE(32,14);dib.writeUInt32LE(pixels.length,20);
for(let y=0;y<size;y++)for(let x=0;x<size;x++){const border=x<2||x>29||y<2||y>29,diamond=Math.abs(x-15.5)+Math.abs(y-15.5)<11;const rgb=border?[174,137,63]:diamond?[42,133,109]:[249,244,230];const i=(y*size+x)*4;pixels[i]=rgb[2];pixels[i+1]=rgb[1];pixels[i+2]=rgb[0];pixels[i+3]=255;}
const header=Buffer.alloc(22),body=Buffer.concat([dib,pixels,mask]);header.writeUInt16LE(1,2);header.writeUInt16LE(1,4);header[6]=size;header[7]=size;header.writeUInt16LE(1,10);header.writeUInt16LE(32,12);header.writeUInt32LE(body.length,14);header.writeUInt32LE(22,18);
const icons=path.join(root,'src-tauri/icons');fs.mkdirSync(icons,{recursive:true});fs.writeFileSync(path.join(icons,'icon.ico'),Buffer.concat([header,body]));
console.log('Prepared isolated prototype: synthetic data only; '+scripts.length+' runtime scripts');
