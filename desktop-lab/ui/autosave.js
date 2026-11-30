/* Serialized native commits. Pure coordinator: tested without browser/native APIs.
   0.8 起随保存携带表决操作凭据（operations），由 Rust 在提交前重算校验；
   操作队列与改动一起进入恢复暂存，崩溃恢复后仍可完成同一次合法表决。 */
(function(scope){
class NativeAutosave {
  constructor({saved,commit,journal,changed=()=>{}}){this.saved=saved;this.commit=commit;this.journal=journal;this.changed=changed;this.latest=null;this.running=null;this.error=null;this.serial=0;this.pendingOps=[];this.journalTail=Promise.resolve();}
  stage(item){item.persisted=this.journalTail.catch(()=>{}).then(()=>this.journal.put({json:item.json,sourceJson:item.sourceJson,token:item.token,baseRevision:item.baseRevision,operations:item.operations||[]}));this.journalTail=item.persisted;item.persisted.catch(error=>{this.error=error;this.changed(this);});}
  enqueue(json,sourceJson,operations=[]){
    operations=Array.isArray(operations)?operations:[];
    if(!this.latest&&!operations.length&&JSON.stringify(JSON.parse(json).data)===JSON.stringify(JSON.parse(this.saved.json).data)&&sourceJson===this.saved.sourceJson)return;
    if(!this.latest)this.pendingOps=[];
    if(operations.length)this.pendingOps.push(...operations);
    this.latest={json,sourceJson,token:++this.serial,baseRevision:this.saved.revision,operations:this.pendingOps.slice()};this.stage(this.latest);this.changed(this);if(!this.error)this.start();
  }
  start(){if(this.running||!this.latest||this.error)return;this.running=this.drain().finally(()=>{this.running=null;this.changed(this);if(this.latest&&!this.error)this.start();});}
  async drain(){try{while(this.latest){const item=this.latest;item.baseRevision=this.saved.revision;
    await item.persisted;const opsForCommit=(item.operations||[]).slice();
    const saved=await this.commit({json:item.json,expectedRevision:this.saved.revision,sourceJson:item.sourceJson,operations:opsForCommit});
    this.saved=saved;if(opsForCommit.length)this.pendingOps=this.pendingOps.slice(opsForCommit.length);
    if(this.latest===item)this.latest=null;else if(this.latest)this.latest.operations=this.pendingOps.slice();
    const cleanup=this.journalTail.then(()=>this.latest?undefined:this.journal.clear());this.journalTail=cleanup;await cleanup;this.changed(this);
  }}catch(error){this.error=error;this.changed(this);}}
  async flush(){this.start();while(this.running)await this.running;if(this.error)throw this.error;return this.saved;}
  async retry(){if(this.error&&this.latest)this.stage(this.latest);this.error=null;return this.flush();}
}
scope.NativeAutosave=NativeAutosave;if(typeof module!=='undefined')module.exports={NativeAutosave};
})(globalThis);
