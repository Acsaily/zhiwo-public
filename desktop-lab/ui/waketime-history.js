'use strict';

const { invoke } = window.__TAURI__.core;
const weekly = document.getElementById('waketime-weekly');
const history = document.getElementById('waketime-history');
const plans = document.getElementById('waketime-plans');
const weeklyButton = document.getElementById('show-weekly');
const historyButton = document.getElementById('show-history');
const plansButton = document.getElementById('show-plans');
let historyMounted = false;
let planEditor = null;

function select(view) {
  for (const [name, panel, button] of [
    ['weekly', weekly, weeklyButton], ['history', history, historyButton], ['plans', plans, plansButton],
  ]) {
    panel.hidden = view !== name;
    button.setAttribute('aria-pressed', String(view === name));
  }
  if (view === 'history' && !historyMounted) {
    historyMounted = true;
    window.ZhiwoWaketime.mount(history, {
      list: cursor => invoke('lab_waketime_cycles', { cursor }),
      detail: cycleId => invoke('lab_waketime_cycle', { cycleId }),
    });
  }
  if (view === 'plans' && !planEditor) {
    planEditor = window.ZhiwoWaketime.mountPlans(plans, {
      list: () => invoke('lab_waketime_plans'),
      save: (planId, draft) => invoke('lab_waketime_save_draft', { planId, draft }),
      publish: (planId, version) => invoke('lab_waketime_publish_plan', { planId, version }),
    }, { autoRefresh: true });
  }
}

weeklyButton.addEventListener('click', () => select('weekly'));
historyButton.addEventListener('click', () => select('history'));
plansButton.addEventListener('click', () => select('plans'));
invoke('lab_waketime_plans_enabled').catch(() => false).then(enabled => {
  plansButton.hidden = !enabled;
  window.ZhiwoWaketimeWeekly.mount(weekly,
    start => invoke('lab_waketime_week', { start }),
    start => invoke('lab_waketime_review', { start }),
    enabled ? draft => {
      select('plans');
      planEditor.prefill(draft);
    } : null);
});
