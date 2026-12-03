(function(root){
  'use strict';

  function create(invoke,{experiment,fitnessIntegrated,waketimeIntegrated}){
    const api={
      labWaketimeList:(cursor,archive)=>invoke('lab_waketime_cycles',{cursor,archive}),
      labWaketimeCycle:(cycleId,archive)=>invoke('lab_waketime_cycle',{cycleId,archive}),
      labWaketimePlans:()=>invoke('lab_waketime_plans'),
      labWaketimeSaveDraft:(planId,draft)=>invoke('lab_waketime_save_draft',{planId,draft}),
      labWaketimePublishPlan:(planId,version)=>invoke('lab_waketime_publish_plan',{planId,version}),
    };
    if(experiment||fitnessIntegrated){
      api.labFitnessExperiment=(action,payload)=>invoke('lab_fitness_experiment',{action,payload});
    }
    if(experiment||waketimeIntegrated){
      api.labWaketimeIntegration={
        experiment:Boolean(experiment),
        week:start=>invoke('lab_waketime_week',{start}),
        review:start=>invoke('lab_waketime_review',{start}),
        receive:experiment?()=>invoke('lab_waketime_experiment_receive'):null,
      };
    }
    return api;
  }
  root.ZhiwoLedgerConnections={create};
})(globalThis);
