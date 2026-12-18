window.ZhiwoWork = (() => {
  function output() {
    return WorkAnalytics.events(D.workorderBoard,today()).map(row=>({completed:row.date,type:row.type}));
  }
  function summary() {
    const day=today(),board=D.workorderBoard;
    const recent=WorkAnalytics.events(board,day).filter(row=>row.date>=WorkModel.shift(day,-6) && row.date<=day);
    const tasks=board.tasks.filter(WorkModel.active);
    const pending=tasks.filter(task=>!WorkModel.activity(task,day).done)
      .sort((left,right)=>Number(WorkModel.due(right,day))-Number(WorkModel.due(left,day)) ||
        (left.scheduledDate||'9999').localeCompare(right.scheduledDate||'9999'));
    const finished=recent.filter(row=>row.type==='done');
    const done=finished.filter(row=>row.date===day).length;
    return {pending,done,completed:tasks.length-pending.length,total:done+pending.filter(task=>WorkModel.due(task,day)).length,
      note:`近 7 天完成 ${finished.length} · 推进 +${recent.length-finished.length}`};
  }
  return {output,summary};
})();
ZhiwoModules.register({
  id:'workorder', slot:'03', name:'工单与主线', original:'工单与主线', tab:'quest',landing:'work-board',
  modern:['quest','work-board'],
  detail:'离线工单、全景明细与推进分析',
  pages:[['quest','工单分析台','工单分析台'],['work-board','全景与明细','全景与明细']],
  render(tab) {
    return tab==='quest'?WorkAnalytics.render():WorkBoard.render();
  },
  mount(root,tab) {
    return tab==='quest'?WorkAnalytics.mount(root):WorkBoard.mount(root);
  }
});
