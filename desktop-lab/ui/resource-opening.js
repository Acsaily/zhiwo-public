(function(root){
  'use strict';

  function createResourceOpening(state, invoke){
    async function open(command, payload, unavailable, unsaved){
      if(!state.ready||state.fatal||state.recovery||state.busy)throw Error(unavailable);
      await state.autosave.flush();
      if(state.autosave.error)throw Error(unsaved);
      return invoke(command,payload);
    }
    return {
      labOpenLinkedResource:(bindingId,resourceId)=>open(
        'lab_open_linked_resource',{bindingId,resourceId},'存档暂不可用','请先重试保存，再打开资料'),
      labOpenTaskResource:request=>open(
        'lab_open_task_resource',{request},'请先处理存档载入／恢复，再打开资料','当前任务尚未保存，请先重试保存后打开资料'),
    };
  }
  root.ZhiwoResourceOpening={create:createResourceOpening};
})(globalThis);
