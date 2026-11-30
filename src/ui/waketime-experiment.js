(() => {
  'use strict';

  function mount(root, host) {
    const native = host.labWaketimeIntegration;
    root.classList.add('waketime-archive', 'waketime-experiment');
    root.innerHTML = `
      <header>
        <h1>清醒时光</h1>
        <p>${native.experiment ? '知我实验版 · 使用合成记录。发布与收取都在实验账本里演练。' : '查看手机同步记录、时间与睡眠周报，以及已发布的方案。'}</p>
      </header>
      <nav class="week-tabs" aria-label="清醒时光视图">
        <button type="button" aria-controls="waketime-sync">同步记录</button>
        <button type="button" aria-controls="waketime-weekly">AI 周报</button>
        <button type="button" aria-controls="waketime-plans">方案与回执</button>
        <button type="button" aria-controls="waketime-history">历史归档</button>
      </nav>
      <section id="waketime-sync" aria-label="同步记录">
        <div data-sync-cycles></div>
      </section>
      <section id="waketime-weekly" aria-label="AI 周报"></section>
      <section id="waketime-plans" aria-label="方案与回执">
        <div data-plans></div>
        ${native.receive ? `<div class="waketime-actions">
          <button data-receive type="button">模拟手机收取</button>
          <span data-receipt role="status"></span>
        </div>` : ''}
      </section>
      <section id="waketime-history" aria-label="历史归档"></section>`;
    const buttons = [...root.querySelectorAll('nav button')];
    const panels = new Map(buttons.map(button => [button, root.querySelector('#' + button.getAttribute('aria-controls'))]));
    const [sync, weekly, plans, archive] = panels.values();
    const mounted = new Set();
    let stopWeekly;
    let planEditor;

    function cycles(panel, archive) {
      window.ZhiwoWaketime.mount(panel, {
        list: cursor => host.labWaketimeList(cursor, archive),
        detail: cycleId => host.labWaketimeCycle(cycleId, archive),
      });
    }

    function select(panel) {
      for (const [button, view] of panels) {
        view.hidden = view !== panel;
        button.setAttribute('aria-pressed', String(view === panel));
      }
      if (mounted.has(panel)) return;
      mounted.add(panel);
      if (panel === sync) cycles(sync.querySelector('[data-sync-cycles]'), false);
      if (panel === archive) cycles(archive, true);
      if (panel === weekly) {
        stopWeekly = window.ZhiwoWaketimeWeekly.mount(weekly, native.week, native.review, draft => {
          select(plans);
          planEditor.prefill(draft);
        });
      }
      if (panel === plans) {
        planEditor = window.ZhiwoWaketime.mountPlans(plans.querySelector('[data-plans]'), {
          list: host.labWaketimePlans,
          save: host.labWaketimeSaveDraft,
          publish: host.labWaketimePublishPlan,
        }, { autoRefresh: !native.experiment });
      }
    }

    for (const [button, panel] of panels) button.onclick = () => select(panel);
    const receive = root.querySelector('[data-receive]');
    const receipt = root.querySelector('[data-receipt]');
    if (receive) receive.onclick = async () => {
      receive.disabled = true;
      try {
        const count = await native.receive();
        await planEditor.refresh();
        receipt.textContent = count ? `实验手机已收取 ${count} 条方案。` : '暂无等待收取的已发布方案。';
      } catch (error) {
        receipt.textContent = String(error);
      } finally {
        receive.disabled = false;
      }
    };
    select(sync);
    return () => { stopWeekly?.(); planEditor?.dispose(); };
  }

  window.ZhiwoWaketimeExperiment = { mount };
})();
