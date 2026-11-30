(function () {
  'use strict';

  function mount(root, call) {
    const doc = root.ownerDocument;
    const create = (tag, text, className) => {
      const node = doc.createElement(tag);
      if (text) node.textContent = text;
      if (className) node.className = className;
      return node;
    };
    root.classList.add('waketime-archive', 'waketime-experiment');
    const heading = create('h2', '训练工作台');
    const status = create('p', '正在读取训练…', 'waketime-muted');
    status.setAttribute('role', 'status');
    const refresh = create('button', '刷新训练记录');
    refresh.type = 'button';
    const records = create('section');
    const groups = create('div');
    records.append(groups);
    root.replaceChildren(heading, refresh, status);
    const statsModule = doc.defaultView.FitnessDesktopStats;
    const updateStatistics = statsModule ? setupStatistics(statsModule) : null;
    if (!statsModule) root.append(records);
    let latestPlans = [];
    let planTools;

    function setupStatistics(module) {
      const views = create('nav', '', 'fitness-workbench-views');
      views.setAttribute('aria-label', '训练工作台视图');
      const recordsButton = create('button', '记录与课表');
      const statsButton = create('button', '统计趋势');
      const plannerButton = create('button', '月度排期');
      const weeklyButton = create('button', '健身周报');
      recordsButton.type = statsButton.type = plannerButton.type = weeklyButton.type = 'button';
      plannerButton.hidden = true;
      weeklyButton.hidden = true;
      views.append(plannerButton, statsButton, weeklyButton, recordsButton);
      const trends = create('section');
      const planner = create('section');
      const weekly = create('section');
      const controls = create('label', '数据来源', 'fitness-workbench-source');
      const source = create('select');
      controls.append(source);
      const content = create('div');
      trends.append(controls, content);
      root.append(views, records, trends, planner, weekly);
      const today = new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
      }).format(new Date());
      let datasets = new Map();
      let panel;
      let latest;
      let refreshPlanner;
      const plannerData = () => ({
        plans: latest.plans,
        rows: latest.synced.length ? latest.synced : (latest.archive ?? []),
        mobileTestEnabled: latest.live,
        daily: latest.daily === true,
      });
      async function readWeek() {
        const status = create('p', '正在读取健身周报…', 'waketime-muted');
        status.setAttribute('role', 'status');
        weekly.replaceChildren(create('h3', '健身周报'), status);
        try {
          const { weekly: entry } = await call('weekly');
          if (!entry) {
            status.textContent = '账本收到同步记录后，健身周报会按周生成。';
            return;
          }
          const { report, summary, review } = entry;
          status.textContent = report.source === 'experiment' ? '独立合成账本' : '已生成的统计周报';
          const text = create('p', summary);
          text.style.whiteSpace = 'pre-line';
          weekly.append(text);
          for (const item of report.exercises) {
            weekly.append(create('p', `${item.name} · ${item.sets} 组 · ${item.reps} 次`, 'waketime-muted'));
          }
          const details = create('button', '查看这周逐组实绩');
          if (report.source === 'daily' && latest.revision !== report.revision) {
            weekly.append(create('p', '逐组实绩按当前账本显示，周报保留统计时的数字。', 'waketime-muted'));
          }
          details.type = 'button';
          details.onclick = () => {
            open('stats');
            source.value = report.source === 'experiment' ? 'archive' : 'synced';
            renderSource();
            panel.selectWeek(report.weekStart);
          };
          weekly.append(details, create('h4', '本机 AI 复盘'));
          if (review) weekly.append(create('p', review.model), create('p', review.observation.text), create('p', review.action.text));
          else if (report.sets) weekly.append(create('p', '复盘待更新，训练统计可以查看。', 'waketime-muted'));
          else weekly.append(create('p', '等这周有训练实绩时再做复盘。', 'waketime-muted'));
        } catch (error) { status.textContent = String(error); }
      }
      function startPlanner() {
        const frame = create('iframe', '', 'fitness-workbench-frame');
        frame.title = '训练工作台 · 排期与模板';
        let revision = latest.workbench.revision;
        frame.fitnessWorkbench = Object.freeze({
          snapshot: () => structuredClone({ ...plannerData(), workspace: latest.workbench.workspace }),
          save: async workspace => {
            const result = await call('save-workbench', { revision, workspace });
            revision = result.revision;
          },
          publish: async plan => {
            const result = await call('publish', plan);
            void read();
            return result;
          },
          subscribe: callback => { refreshPlanner = callback; },
          resize: height => { if (Number.isFinite(height)) frame.style.height = Math.max(620, Math.ceil(height + 16)) + 'px'; },
        });
        frame.src = 'fitness-planner.html';
        planner.append(frame);
      }
      function open(view) {
        records.hidden = view !== 'records';
        trends.hidden = view !== 'stats';
        planner.hidden = view !== 'planner';
        weekly.hidden = view !== 'weekly';
        recordsButton.setAttribute('aria-pressed', String(view === 'records'));
        statsButton.setAttribute('aria-pressed', String(view === 'stats'));
        plannerButton.setAttribute('aria-pressed', String(view === 'planner'));
        weeklyButton.setAttribute('aria-pressed', String(view === 'weekly'));
        if (view === 'stats' && !panel) {
          panel = module.mount(content, { today, startPeriod: 'week' });
          renderSource();
        }
        if (view === 'planner' && !planner.firstChild) startPlanner();
        if (view === 'weekly') void readWeek();
      }
      recordsButton.onclick = () => open('records');
      statsButton.onclick = () => open('stats');
      plannerButton.onclick = () => open('planner');
      weeklyButton.onclick = () => open('weekly');
      function renderSource() {
        panel?.setRows(datasets.get(source.value)?.rows ?? [], { showLatest: true });
      }
      source.onchange = renderSource;
      open('records');
      return data => {
        latest = data;
        plannerButton.hidden = !data.workbench;
        weeklyButton.hidden = !data.weekly;
        refreshPlanner?.(structuredClone(plannerData()));
        const selected = source.value;
        datasets = new Map();
        if (data.archive) datasets.set('archive', { label: '导入的备份样例', rows: data.archive });
        if (data.synced) datasets.set('synced', { label: data.daily ? '手机同步记录' : '手机同步样例', rows: data.synced });
        source.replaceChildren();
        for (const [value, entry] of datasets) {
          const option = create('option', entry.label);
          option.value = value;
          source.append(option);
        }
        if (datasets.has(selected)) source.value = selected;
        controls.hidden = !datasets.size;
        renderSource();
        if (!weekly.hidden) void readWeek();
      };
    }

    function renderGroup(title, items) {
      const section = create('section');
      section.append(create('h3', title));
      const list = create('ul', '', 'waketime-list');
      for (const set of items) {
        const row = create('li');
        const load = set.skipped ? '跳过' : `${set.load} ${set.massUnit} × ${set.reps} 次`;
        row.append(create('strong', `${set.name} · ${load}`),
          create('p', [set.day, set.rig, set.loadBasis, set.seconds == null ? '未计时' : `${set.seconds} 秒`,
            set.planVersion ? `开练课表第 ${set.planVersion} 版` : ''].filter(Boolean).join(' · '), 'waketime-muted'));
        list.append(row);
      }
      if (!items.length) list.append(create('li', '暂无训练记录。'));
      section.append(list);
      groups.append(section);
    }

    function setupPlanTools() {
      const section = create('section');
      const daily = root.ownerDocument.defaultView.parent.zhiwoFitnessIntegrated === true;
      section.append(create('h3', daily ? '发布手机课表' : '发布测试课表'));
      const date = create('input');
      date.type = 'date';
      date.required = true;
      const title = create('input');
      title.required = true;
      title.maxLength = 100;
      title.value = daily ? '' : '模拟推胸课';
      const mode = create('select');
      for (const name of ['传统组', '循环']) mode.append(create('option', name));
      const rows = create('div');
      const actions = [];
      function field(caption, input) {
        const label = create('label', caption);
        label.append(input);
        return label;
      }
      const add = create('button', '添加动作');
      add.type = 'button';
      function updateActions() {
        add.disabled = actions.length >= 20;
        for (const action of actions) action.remove.disabled = actions.length === 1;
      }
      function addAction() {
        const row = create('fieldset');
        row.append(create('legend', '训练动作'));
        const exercise = create(daily ? 'input' : 'select');
        if (daily) Object.assign(exercise, { required: true, maxLength: 100 });
        else for (const name of ['坐姿器械推胸', '反握高位下拉']) exercise.append(create('option', name));
        const method = create('select');
        for (const name of ['爆发短组', '增肌组', '耐力组']) method.append(create('option', name));
        method.selectedIndex = 1;
        const target = create('input');
        Object.assign(target, { type: 'number', min: 1, max: 150, value: 8, required: true });
        const targetLabel = field('参考次数', target);
        method.onchange = () => { targetLabel.hidden = target.disabled = method.selectedIndex !== 1; };
        const sets = create('input');
        Object.assign(sets, { type: 'number', min: 1, max: 30, required: true, value: 1 });
        const load = create('input');
        Object.assign(load, { type: 'number', min: 0, max: 500, step: 'any', value: daily ? '' : 30 });
        row.append(field('动作', exercise));
        if (daily) row.append(field('组内方法', method), targetLabel);
        row.append(field('计划组数', sets), field('起练重量（kg）', load));
        const remove = create('button', '移除此动作');
        remove.type = 'button';
        const action = { exercise, method, target, sets, load, remove };
        actions.push(action);
        if (daily) row.append(remove);
        remove.onclick = () => { actions.splice(actions.indexOf(action), 1); row.remove(); updateActions(); };
        rows.append(row);
        updateActions();
      }
      add.onclick = addAction;
      addAction();
      const form = create('form', '', 'waketime-plan-form');
      form.append(field('训练日期', date), field('课表名称', title));
      if (daily) form.append(field('编排方式', mode));
      form.append(rows);
      if (daily) form.append(add);
      const review = create('button', '检查课表');
      review.type = 'submit';
      form.append(review);
      const published = create('ul', '', 'waketime-list');
      const confirm = create('dialog', '', 'waketime-plan-dialog');
      const summary = create('p');
      const cancel = create('button', '返回核对');
      cancel.type = 'button';
      cancel.onclick = () => confirm.close();
      const send = create('button', daily ? '确认发布到手机' : '确认发布测试课表');
      send.type = 'button';
      confirm.append(create('h4', '核对手机要收到的课表'), summary, cancel, send);
      section.append(form, published, confirm);
      records.append(section);
      form.onsubmit = event => {
        event.preventDefault();
        const expectedVersion = latestPlans.find(item => item.day === date.value)?.version ?? 0;
        const items = actions.map(({ exercise, method, target, sets, load }) => ({
          name: exercise.value.trim(), method: method.selectedIndex, sets: Number(sets.value),
          kg: load.value === '' ? null : Number(load.value),
          ...(daily && method.selectedIndex === 1 ? { target: Number(target.value) } : {}),
        }));
        const payload = { day: date.value, expectedVersion, plan: { name: title.value.trim(), mode: mode.value, items } };
        summary.textContent = `${payload.day} · ${payload.plan.name} · ${mode.value} · ${items.map(item => `${item.name} ${item.sets} 组`).join('、')} · 第 ${expectedVersion + 1} 版`;
        send.onclick = async () => {
          send.disabled = true;
          try { await call('publish', payload); confirm.close(); await read(); }
          catch (error) { summary.textContent = String(error); }
          finally { send.disabled = false; }
        };
        confirm.showModal();
      };
      return (items) => {
        published.replaceChildren();
        for (const entry of items) {
          published.append(create('li', `${entry.day} · ${entry.plan.name} · 第 ${entry.version} 版 · ${entry.receivedAtMs ? '手机已收取' : '等待手机收取'}`));
        }
      };
    }

    async function read() {
      refresh.disabled = true;
      try {
        const data = await call('snapshot');
        updateStatistics?.(data);
        groups.replaceChildren();
        if (data.archive) renderGroup('备份样例', data.archive);
        if (data.synced) {
          renderGroup('手机同步', data.synced);
          if (data.live) {
            latestPlans = data.plans;
            planTools ??= setupPlanTools();
            planTools(latestPlans);
          } else {
            const planSummary = data.plans.map(item => `${item.day} · ${item.plan.name} · 第 ${item.version} 版`).join(' / ');
            if (planSummary) groups.append(create('p', '联调课表 · ' + planSummary, 'waketime-muted'));
          }
        }
        const ledger = data.daily ? '训练账本' : '实验训练账本';
        status.textContent = data.synced ? `已读取${ledger} · 手机回执第 ${data.revision} 版${data.live || data.workbench ? '。' : ' · 本次为查看。'}` : `已读取${ledger}。`;
      } catch (error) {
        status.textContent = String(error);
      } finally {
        refresh.disabled = false;
      }
    }
    refresh.onclick = read;
    void read();
  }

  window.ZhiwoFitnessExperiment = { mount };
})();
