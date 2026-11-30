(function () {
  'use strict';

  function element(doc, tag, text, className) {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function duration(ms) {
    const minutes = Math.floor(ms / 60000);
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return hours ? `${hours} 小时${rest ? ` ${rest} 分钟` : ''}` : `${rest} 分钟`;
  }

  function renderDetail(container, cycle, isSnapshot) {
    const doc = container.ownerDocument;
    const summary = cycle.summary;
    const categories = new Map(cycle.categories.map(category => [category.id, category]));
    const label = id => {
      const category = categories.get(id);
      const parent = categories.get(category?.parentId);
      return parent ? `${parent.name} / ${category.name}` : category?.name ?? id;
    };
    const clock = new Intl.DateTimeFormat('zh-CN', { timeZone: cycle.timeZone, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const totals = element(doc, 'div', undefined, 'waketime-totals');
    for (const [title, value] of [
      ['已记录清醒', summary.trackedAwakeMs], ['实际清醒（含空档）', summary.awakeMs], ['总睡眠（含补觉）', summary.sleepMs],
    ]) {
      const item = element(doc, 'div');
      item.append(element(doc, 'span', title), element(doc, 'strong', duration(value)));
      totals.append(item);
    }
    const tags = element(doc, 'p', Object.entries(summary.categoryMs).filter(([, ms]) => ms > 0)
      .map(([id, ms]) => `${label(id)} ${duration(ms)}`).join(' · '), 'waketime-muted');
    const list = element(doc, 'ul', undefined, 'waketime-list');
    for (const segment of cycle.segments) {
      const item = element(doc, 'li');
      item.dataset.waketimeSegment = segment.id;
      item.append(element(doc, 'strong', `${label(segment.category)} · ${duration(segment.durationMs)}`));
      const end = segment.endAtMs ? clock.format(segment.endAtMs) : (isSnapshot ? '导出时进行中' : '进行中');
      const times = `${clock.format(segment.startAtMs)}—${end}`;
      const source = segment.source === 'notification' ? '通知栏' : 'App 内';
      item.append(element(doc, 'div', `${times} · ${source} · ${segment.id}`, 'waketime-muted'));
      if (segment.note) item.append(element(doc, 'p', segment.note));
      list.append(item);
    }
    if (!list.children.length) list.append(element(doc, 'li', '这个周期暂无时间段。'));
    container.replaceChildren(totals, tags, list);
  }

  function mountPlans(root, api, { autoRefresh = false } = {}) {
    const doc = root.ownerDocument;
    const form = element(doc, 'form', undefined, 'waketime-plan-form');
    const formHeading = element(doc, 'h4', '新建草稿');
    const title = element(doc, 'input');
    title.maxLength = 100;
    const date = element(doc, 'input');
    date.type = 'date';
    const body = element(doc, 'textarea');
    body.maxLength = 2000;
    body.rows = 3;
    const fields = [['方案标题', title], ['计划日期', date], ['方案内容', body]];
    const buttons = element(doc, 'div', undefined, 'waketime-actions');
    const save = element(doc, 'button', '保存为草稿');
    save.type = 'submit';
    const reset = element(doc, 'button', '另建草稿');
    reset.type = 'button';
    const refresh = element(doc, 'button', '刷新送达状态');
    refresh.type = 'button';
    buttons.append(save, reset, refresh);
    form.append(formHeading);
    for (const [name, control] of fields) {
      control.required = true;
      const label = element(doc, 'label', name);
      label.append(control);
      form.append(label);
    }
    form.append(buttons);
    const status = element(doc, 'p', '正在读取方案…', 'waketime-muted');
    status.setAttribute('role', 'status');
    const list = element(doc, 'div', undefined, 'waketime-plan-list');
    const confirm = element(doc, 'dialog', undefined, 'waketime-plan-dialog');
    root.append(element(doc, 'h3', '方案'), form, status, list, confirm);
    let editing = null;
    let busy = false;
    let formBaseline = ['', '', ''];

    function fill(plan) {
      editing = plan ? { id: plan.planId, version: plan.version } : null;
      formHeading.textContent = plan ? `修改方案 · 当前第 ${plan.version} 版` : '新建草稿';
      title.value = plan?.title ?? '';
      date.value = plan?.forDate ?? '';
      body.value = plan?.body ?? '';
      formBaseline = [title.value, date.value, body.value];
    }

    function showConfirm(plan) {
      const cancel = element(doc, 'button', '返回核对');
      const publish = element(doc, 'button', `确认发送第 ${plan.version} 版`);
      cancel.type = publish.type = 'button';
      const dialogButtons = element(doc, 'div', undefined, 'waketime-actions');
      dialogButtons.append(cancel, publish);
      confirm.replaceChildren(
        element(doc, 'h4', `确认发送「${plan.title}」`),
        element(doc, 'p', `${plan.forDate} · 第 ${plan.version} 版`, 'waketime-muted'),
        element(doc, 'p', plan.body, 'waketime-plan-text'),
        element(doc, 'p', '确认后，清醒时光会在下次同步时收件。'),
        dialogButtons,
      );
      confirm.setAttribute('aria-label', '检查并确认方案');
      cancel.addEventListener('click', () => confirm.close());
      publish.addEventListener('click', () => {
        confirm.close();
        void run(async () => {
          await api.publish(plan.planId, plan.version);
          if (editing?.id === plan.planId) fill(null);
          await read(`第 ${plan.version} 版已发布，等待手机收取。`);
        });
      });
      confirm.showModal();
    }

    let lastList = '';
    let listVersion = 0;
    async function read(message, quiet = false) {
      const version = ++listVersion;
      const { items } = await api.list();
      if (!root.isConnected || version !== listVersion) return;
      const snapshot = JSON.stringify(items);
      if (quiet && snapshot === lastList) return;
      lastList = snapshot;
      list.replaceChildren();
      for (const row of items) {
        const current = row.draft ?? row.published;
        const card = element(doc, 'article');
        const actions = element(doc, 'div', undefined, 'waketime-actions');
        const edit = element(doc, 'button', '修改这份方案');
        edit.type = 'button';
        edit.addEventListener('click', () => { if (!busy) { fill(current); title.focus(); } });
        actions.append(edit);
        card.append(element(doc, 'h4', current.title), element(doc, 'p',
          `${current.forDate} · 第 ${current.version} 版${row.draft ? '草稿' : ''}`, 'waketime-muted'),
          element(doc, 'p', current.body, 'waketime-plan-text'));
        if (row.published) {
          const receiptText = row.published.receivedAtMs ? '手机已收取' : '等待手机收取';
          card.append(element(doc, 'p', `已发布第 ${row.published.version} 版 · ${receiptText}`, 'waketime-muted'));
        }
        if (row.draft) {
          const review = element(doc, 'button', '检查并确认方案');
          review.type = 'button';
          review.addEventListener('click', () => { if (!busy) showConfirm(row.draft); });
          actions.append(review);
        }
        card.append(actions);
        list.append(card);
      }
      status.textContent = message ?? (items.length ? '已刷新方案与送达状态。' : '还没有方案。');
    }

    async function run(operation) {
      if (busy) return;
      busy = save.disabled = reset.disabled = refresh.disabled = true;
      for (const [, control] of fields) control.disabled = true;
      try { await operation(); }
      catch (error) { status.textContent = error instanceof Error ? error.message : String(error); }
      finally {
        busy = save.disabled = reset.disabled = refresh.disabled = false;
        for (const [, control] of fields) control.disabled = false;
      }
    }

    reset.addEventListener('click', () => fill(null));
    refresh.addEventListener('click', () => void run(() => read()));
    form.addEventListener('submit', event => {
      event.preventDefault();
      void run(async () => {
        editing ??= { id: doc.defaultView.crypto.randomUUID(), version: 0 };
        await api.save(editing.id, { baseVersion: editing.version, title: title.value, forDate: date.value, body: body.value });
        fill(null);
        await read('草稿已保存。检查并确认后才会送到手机。');
      });
    });
    void run(() => read());
    const timer = autoRefresh ? window.setInterval(() => {
      if (busy || root.closest('[hidden]') || doc.hidden || confirm.open) return;
      void read(undefined, true).catch(() => {});
    }, 8000) : null;
    return {
      dispose: () => window.clearInterval(timer),
      refresh: () => run(() => read()),
      prefill(draft) {
        if ([title.value, date.value, body.value].some((value, index) => value !== formBaseline[index])) {
          status.textContent = '当前表单还有未保存的内容。先保存或另建草稿，再带入这条建议。';
          return;
        }
        fill(null);
        title.value = draft.title;
        body.value = draft.body;
        date.focus();
      },
    };
  }

  function mount(root, api) {
    const doc = root.ownerDocument;
    root.classList.add('waketime-panel');
    const status = element(doc, 'p', '正在读取…', 'waketime-muted');
    status.setAttribute('role', 'status');
    const actions = element(doc, 'div', undefined, 'waketime-actions');
    const selector = element(doc, 'select');
    selector.setAttribute('aria-label', '查看周期');
    selector.disabled = true;
    const refresh = element(doc, 'button', '重新读取');
    const more = element(doc, 'button', '更多周期');
    refresh.type = more.type = 'button';
    more.hidden = true;
    actions.append(selector, refresh, more);
    const detail = element(doc, 'div');
    const source = element(doc, 'p', '清醒时光 · 按起床周期查看', 'waketime-muted');
    root.replaceChildren(element(doc, 'h2', '时间记录'), source, actions, status, detail);
    if (api.plans) {
      const plans = element(doc, 'section', undefined, 'waketime-plan-section');
      plans.setAttribute('aria-label', '清醒时光方案');
      root.append(plans);
      mountPlans(plans, api.plans);
    }
    let cursor = null;
    let listTicket = 0;
    let detailTicket = 0;
    let snapshot = null;
    let fromPhone = false;

    async function readDetail(cycleId) {
      const ticket = ++detailTicket;
      detail.replaceChildren();
      if (!cycleId) return;
      status.textContent = '正在读取周期…';
      try {
        const cycle = await api.detail(cycleId);
        if (!root.isConnected || ticket !== detailTicket) return;
        renderDetail(detail, cycle, Boolean(snapshot) && !fromPhone);
        const provisional = fromPhone ? '同步时进行中' : snapshot ? '导出时进行中' : '进行中';
        status.textContent = `${cycle.wakeDate} · ${cycle.timeZone} · 第 ${cycle.revision} 版${cycle.summary.provisional ? ` · ${provisional}` : ''}`;
      } catch (error) {
        if (root.isConnected && ticket === detailTicket) status.textContent = error instanceof Error ? error.message : String(error);
      }
    }

    async function readList(append) {
      const ticket = ++listTicket;
      if (!append) {
        detailTicket++;
        detail.replaceChildren();
        selector.replaceChildren();
        cursor = null;
      }
      selector.disabled = true;
      more.disabled = true;
      status.textContent = '正在读取日期…';
      try {
        const page = await api.list(append ? cursor : null);
        if (!root.isConnected || ticket !== listTicket) return;
        snapshot = page.snapshot ?? null;
        fromPhone = page.phone === true;
        if (snapshot) {
          const date = new Intl.DateTimeFormat('zh-CN', {
            timeZone: 'Asia/Shanghai', dateStyle: 'medium', timeStyle: 'short',
          }).format(snapshot.exportedAtMs);
          source.textContent = fromPhone ? `手机同步 · 记录截至 ${date}（北京时间）` : `只读备份 · ${date} 导出（北京时间）`;
        }
        for (const cycle of page.items) {
          const option = element(doc, 'option', cycle.cycleId === cycle.wakeDate ? cycle.wakeDate : `${cycle.wakeDate} · ${cycle.cycleId}`);
          option.value = cycle.cycleId;
          selector.append(option);
        }
        cursor = page.nextCursor;
        more.hidden = !cursor;
        selector.disabled = !selector.options.length;
        if (!selector.options.length) status.textContent = '暂时没有已导入的周期。';
        else if (!append) await readDetail(selector.value);
        else status.textContent = `已加载 ${selector.options.length} 个周期。`;
      } catch (error) {
        if (root.isConnected && ticket === listTicket) {
          status.textContent = error instanceof Error ? error.message : String(error);
          selector.disabled = !selector.options.length;
          more.hidden = !cursor;
        }
      } finally {
        if (ticket === listTicket) more.disabled = false;
      }
    }

    selector.addEventListener('change', () => { void readDetail(selector.value); });
    refresh.addEventListener('click', () => { void readList(false); });
    more.addEventListener('click', () => { if (cursor) void readList(true); });
    void readList(false);
  }

  window.ZhiwoWaketime = { mount, mountPlans };
})();
