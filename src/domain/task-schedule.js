(function(root){
  'use strict';

  function arrange(current, selected, beforeId){
    const selectedIds = new Set(selected.map(task => task.id));
    const rest = current.filter(task => !selectedIds.has(task.id));
    const requested = beforeId == null ? -1 : rest.findIndex(task => task.id === beforeId);
    const position = requested < 0 ? rest.length : requested;
    return [...rest.slice(0, position), ...selected, ...rest.slice(position)];
  }

  function sameOrder(current, destination){
    return current.length === destination.length && current.every((task, index) => task.id === destination[index].id);
  }

  function rank(tasks){
    tasks.forEach((task, index) => { task.planOrder = index; });
  }

  function place(selected, date, period, destination){
    selected.forEach(task => { task.plan = date; task.planPeriod = period; });
    rank(destination);
  }

  root.ZhiwoTaskSchedule = { arrange, sameOrder, rank, place };
})(globalThis);
