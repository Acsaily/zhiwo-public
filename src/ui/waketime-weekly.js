(function () {
  'use strict';

  const duration = ms => {
    if (ms === null) return '—';
    const minutes = Math.round(ms / 60000);
    return minutes >= 60 ? `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分` : `${minutes} 分钟`;
  };
  const proportion = (part, total) => total > 0 ? `${(100 * part / total).toFixed(1)}%` : '—';
  const delta = ms => ms === null ? '—' : Math.abs(ms) < 30000 ? '基本持平' : `${ms > 0 ? '+' : '−'}${duration(Math.abs(ms))}`;
  const weekDays = ['周一','周二','周三','周四','周五','周六','周日'];
  const shortDay = value => `${Number(value.slice(5, 7))}/${Number(value.slice(8, 10))}`;
  const sleepMs = day => day.mainSleepMs + day.napMs;
  const exportClock = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', dateStyle: 'medium', timeStyle: 'short' });
  const timeZones = new Map();
  function clock(value, timeZone) {
    if (!timeZones.has(timeZone)) timeZones.set(timeZone, new Intl.DateTimeFormat('zh-CN', {
      timeZone, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }));
    return timeZones.get(timeZone).format(value);
  }

  function mount(root, read, generateReview, openDraft) {
    const doc = root.ownerDocument;
    function element(tag, label, className) {
      const node = doc.createElement(tag);
      if (label !== undefined) node.textContent = label;
      if (className) node.className = className;
      return node;
    }
    function button(label) {
      const node = element('button', label);
      node.type = 'button';
      return node;
    }
    const heading = element('div', undefined, 'week-heading');
    const dates = element('h2', '时间与睡眠');
    const coverage = element('p', undefined, 'week-muted');
    const meta = element('div');
    const controls = element('div', undefined, 'week-controls');
    const previous = button('上一周');
    const latest = button('最近一周');
    const next = button('下一周');
    controls.append(previous, latest, next);
    meta.append(dates, coverage);
    heading.append(meta, controls);
    const status = element('p', '正在读取周报…', 'week-muted');
    status.setAttribute('role', 'status');
    const retry = button('重新读取');
    retry.hidden = true;
    const report = element('div', undefined, 'week-report');
    root.replaceChildren(heading, status, retry, report);
    let current = null;
    let requested = null;
    let busy = false;
    let refreshing = false;
    let requestVersion = 0;
    let review = null;
    let reviewError = null;
    let reviewWorking = false;

    function section(title) {
      const node = element('section', undefined, 'week-sheet');
      node.append(element('h3', title));
      return node;
    }

    function metrics(data) {
      const group = element('div', undefined, 'week-metrics');
      group.dataset.reviewAnchor = 'metrics';
      const entries = [
        ['已记录清醒时间', duration(data.trackedAwakeMs), `覆盖 ${data.recordedDays} / 7 天`],
        ['学习投入', duration(data.learningMs), `占已记录清醒时间 ${proportion(data.learningMs, data.trackedAwakeMs)}`],
        ['平均每日睡眠', duration(data.sleepAverageMs), `最长与最短相差 ${duration(data.sleepRangeMs)}`],
        ['日均睡眠较上周', delta(data.comparison.sleepDailyDeltaMs), data.comparison.matchedDays
          ? `对比两周均已结束的同一星期几，共 ${data.comparison.matchedDays} 天` : '两周暂无可比的完整日期'],
      ];
      for (const [label, value, hint] of entries) {
        const card = element('article', undefined, 'week-metric');
        card.append(element('span', label), element('strong', value), element('small', hint));
        group.append(card);
      }
      return group;
    }

    function activities(data) {
      const area = section('活动时间分布');
      area.dataset.reviewAnchor = 'activity';
      area.append(element('p', '占比以已记录的清醒时间为基数。未记录的空档不计入。', 'week-muted'));
      if (!data.activities.length) {
        area.append(element('p', '这一周暂无清醒活动记录。', 'week-empty'));
        return area;
      }
      const list = element('ol', undefined, 'week-activity-list');
      for (const item of data.activities) {
        const row = element('li');
        const label = element('div', undefined, 'week-activity-label');
        label.append(element('strong', item.label), element('span', `${duration(item.durationMs)} · ${proportion(item.durationMs, data.trackedAwakeMs)}`));
        const track = element('div', undefined, 'week-activity-track');
        const fill = element('span');
        fill.style.width = proportion(item.durationMs, data.trackedAwakeMs);
        track.append(fill);
        track.setAttribute('aria-hidden', 'true');
        row.append(label, track);
        list.append(row);
      }
      area.append(list, element('p', '学习投入汇总名称含「学习」的分类和它们的子项。', 'week-muted'));
      if (data.comparison.matchedDays) {
        area.append(element('p', `已记录清醒时间日均较上周 ${delta(data.comparison.awakeDailyDeltaMs)}。`, 'week-muted'));
      }
      return area;
    }

    function sleepChart(data) {
      const area = section('每天的睡眠时长');
      area.dataset.reviewAnchor = 'sleep';
      const legend = element('p', undefined, 'week-legend');
      legend.append(element('span', '主睡眠', 'week-legend-main'), element('span', '补觉', 'week-legend-nap'));
      area.append(legend);
      const step = Math.max(2, Math.ceil(Math.max(...data.days.map(sleepMs)) / 28800000) * 2);
      const height = 4 * step;
      const chart = element('div', undefined, 'week-chart');
      chart.setAttribute('aria-hidden', 'true');
      const axis = element('div', undefined, 'week-axis');
      for (let tick = height; tick >= 0; tick -= step) axis.append(element('span', `${tick}h`));
      const bars = element('div', undefined, 'week-bars');
      data.days.forEach((day, index) => {
        const column = element('div', undefined, 'week-column');
        column.title = day.cycleCount ? `${weekDays[index]} · ${duration(sleepMs(day))}` : `${weekDays[index]} · 无记录`;
        const bar = element('div', undefined, 'week-bar');
        const main = element('div', undefined, 'week-bar-main');
        const nap = element('div', undefined, 'week-bar-nap');
        main.style.height = proportion(day.mainSleepMs, height * 3600000);
        nap.style.height = proportion(day.napMs, height * 3600000);
        bar.append(main, nap);
        column.append(bar, element('span', weekDays[index], 'week-day-label'));
        bars.append(column);
      });
      chart.append(axis, bars);
      area.append(chart, element('p','睡眠按起床周期归到当天。图中空白天没有记录。','week-muted'));
      return area;
    }

    function dailyTable(data) {
      const area = section('每日明细');
      area.dataset.reviewAnchor = 'days';
      const wrapper = element('div', undefined, 'week-table-wrap');
      const table = element('table');
      const head = element('thead');
      const header = element('tr');
      for (const label of ['日期','入睡 → 起床','主睡眠','补觉','总睡眠','已记录清醒','学习投入']) {
        const cell = element('th', label);
        cell.scope = 'col';
        header.append(cell);
      }
      head.append(header);
      const body = element('tbody');
      data.days.forEach((day, index) => {
        const row = element('tr');
        const heading = element('th', `${weekDays[index]} ${shortDay(day.date)}`);
        heading.scope = 'row';
        if (day.provisional) heading.append(element('small', data.phone ? '同步时进行中' : '导出时进行中'));
        row.append(heading);
        if (!day.cycleCount) {
          const empty = element('td', '无记录', 'week-muted');
          empty.colSpan = 6;
          row.append(empty);
        } else {
          const hours = element('td');
          for (const item of day.sleepWindows) {
            hours.append(element('div', `${clock(item.sleepAtMs, item.timeZone)} → ${clock(item.wakeAtMs, item.timeZone)}`));
          }
          row.append(hours);
          const numbers = [day.mainSleepMs, day.napMs, sleepMs(day), day.trackedAwakeMs, day.learningMs];
          for (const value of numbers) row.append(element('td', duration(value)));
        }
        body.append(row);
      });
      table.append(head, body);
      wrapper.append(table);
      area.append(wrapper, element('p', '活动与睡眠都按周期起床日归类。平均睡眠按有记录的日期计算。', 'week-muted'));
      return area;
    }

    const reviewKey = data => data ? `${data.start}/${data.phone?.revision}` : '';

    function evidence(fact) {
      const link = button('查看依据');
      link.className = 'week-evidence';
      link.title = fact.text;
      link.addEventListener('click', () => {
        const target = [...report.querySelectorAll('[data-review-anchor]')]
          .find(node => node.dataset.reviewAnchor === fact.anchor);
        target?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      });
      return link;
    }

    function reviewPanel(data) {
      const area = section('AI 周报复盘');
      area.classList.add('week-ai');
      const key = reviewKey(data);
      const manual = review?.key === key ? review.result : null;
      const scheduled = data.scheduledReview;
      const saved = data.lastReview;
      const result = manual ?? saved ?? scheduled?.review;
      const schedule = data.reviewSchedule;
      if (schedule) {
        const state = { ready: '上一期已生成', waiting: '等可复盘记录', retry: '稍后重试' }[schedule.status];
        const details = element('details', undefined, 'week-review-status');
        details.append(element('summary', `每周一 09:00 · ${state}`),
          element('p', `下次生成时间 ${exportClock.format(schedule.nextAtMs)}（北京时间）`, 'week-muted'));
        if (schedule.attemptedAtMs) details.append(element('p',
          `上一期于 ${exportClock.format(schedule.attemptedAtMs)} 检查，已尝试 ${schedule.attempts} 次。`, 'week-muted'));
        if (schedule.syncIsQuiet) details.append(element('p', '电脑超过两天没有收到新同步记录。', 'week-muted'));
        if (schedule.status === 'ready' && schedule.weekStart !== data.start) {
          const go = button('打开最新自动复盘');
          go.addEventListener('click', () => void load(schedule.weekStart));
          area.append(go);
        }
        area.append(details);
      }
      if (result) {
        if (result.model) area.append(element('p', `模型 · ${result.model}`, 'week-muted'));
        if (result.generatedAtMs) {
          area.append(element('p', `生成于 ${exportClock.format(result.generatedAtMs)}（北京时间）`, 'week-muted'));
        } else if (!manual && scheduled) {
          area.append(element('p', `自动生成于 ${exportClock.format(scheduled.generatedAtMs)}（北京时间）`, 'week-muted'));
        }
        if (result.source.revision !== data.phone.revision) {
          area.append(element('p', `这份复盘使用截至 ${exportClock.format(result.source.cutoffMs)} 的数据。`, 'week-muted'));
        }
        const observed = element('ul', undefined, 'week-review-list');
        for (const fact of result.observations) {
          const row = element('li');
          row.append(element('span', fact.text), evidence(fact));
          observed.append(row);
        }
        const suggestions = element('ul', undefined, 'week-review-list');
        for (const item of result.suggestions) {
          const row = element('li');
          row.append(element('span', item.text), evidence(item.basis));
          if (openDraft) {
            const draft = button('用这条建议写方案');
            draft.className = 'week-evidence';
            draft.addEventListener('click', () => openDraft({
              title: '时间与睡眠周报建议',
              body: `${item.text}\n\n参考周报 ${data.start} 至 ${data.end}\n${item.basis.text}`,
            }));
            row.append(draft);
          }
          suggestions.append(row);
        }
        area.append(observed, element('h4', '下周可以试试'), suggestions);
      }
      if (!manual || result.generatedAtMs) {
        const run = button(reviewWorking ? '本机 AI 正在复盘…' : result ? '按当前数据复盘' : '生成本周复盘');
        run.disabled = reviewWorking || data.recordedDays === 0;
        run.addEventListener('click', () => void askReview(data));
        area.append(run);
        if (reviewError?.key === key) {
          const note = element('p', reviewError.message, 'week-muted');
          note.setAttribute('role', 'status');
          area.append(note);
        } else if (!data.recordedDays) {
          area.append(element('p', '这周还没有可复盘的记录。', 'week-muted'));
        }
      }
      return area;
    }

    async function askReview(data) {
      if (reviewWorking) return;
      const key = reviewKey(data);
      const refresh = () => report.querySelector('.week-ai')?.replaceWith(reviewPanel(current));
      reviewWorking = true;
      reviewError = null;
      refresh();
      try {
        const result = await generateReview(data.start);
        if (result.source.start === data.start && result.source.revision === data.phone.revision) {
          review = { key, result };
        } else {
          reviewError = { key, message: '本周记录已更新，请用新数据重新生成复盘。' };
        }
      } catch (error) {
        reviewError = { key, message: String(error) };
      } finally {
        reviewWorking = false;
        refresh();
      }
    }

    function buttons() {
      previous.disabled = busy || !current?.previousStart;
      next.disabled = busy || !current?.nextStart;
      latest.disabled = busy || !current || current.start === current.latestStart;
    }

    async function load(start, { quiet = false } = {}) {
      if (busy || (quiet && refreshing)) return;
      requested = start;
      const version = ++requestVersion;
      if (quiet) {
        refreshing = true;
      } else {
        busy = true;
        buttons();
        retry.hidden = true;
        status.textContent = '正在读取周报…';
      }
      try {
        const data = await read(start);
        if (version !== requestVersion) return;
        if (quiet && data.start === current?.start && data.phone?.revision === current?.phone?.revision
            && data.scheduledReview?.generatedAtMs === current?.scheduledReview?.generatedAtMs
            && JSON.stringify(data.reviewSchedule) === JSON.stringify(current?.reviewSchedule)) {
          status.textContent = '';
          retry.hidden = true;
          return;
        }
        current = data;
        if (data.phone?.revision === 0) {
          coverage.textContent = '等待清醒时光首次同步';
          report.replaceChildren(element('p', '配对并同步后，这里会自动出现第一份周报。', 'week-muted'));
          status.textContent = '';
          return;
        }
        dates.textContent = `${data.start} 至 ${data.end}`;
        const cutoff = exportClock.format(data.snapshot.exportedAtMs);
        coverage.textContent = data.phone
          ? `手机同步 · 记录截至 ${cutoff}（北京时间） · 第 ${data.phone.revision} 版`
          : `只读备份 · ${cutoff} 导出（北京时间）`;
        const panels = element('div', undefined, 'week-panels');
        panels.append(activities(data), sleepChart(data));
        const blocks = [metrics(data)];
        if (data.phone && generateReview) blocks.push(reviewPanel(data));
        report.replaceChildren(...blocks, panels, dailyTable(data));
        status.textContent = '';
      } catch (error) {
        if (version === requestVersion) {
          status.textContent = String(error);
          retry.hidden = false;
        }
      } finally {
        if (quiet) {
          refreshing = false;
        } else {
          busy = false;
        }
        buttons();
      }
    }
    previous.addEventListener('click', () => { if (current?.previousStart) void load(current.previousStart); });
    next.addEventListener('click', () => { if (current?.nextStart) void load(current.nextStart); });
    latest.addEventListener('click', () => void load(null));
    retry.addEventListener('click', () => void load(requested));
    const timer = window.setInterval(() => {
      if (!current?.phone || root.hidden || doc.hidden) return;
      void load(current.start === current.latestStart ? null : current.start, { quiet: true });
    }, 10_000);
    void load(null);
    return () => window.clearInterval(timer);
  }

  window.ZhiwoWaketimeWeekly = { mount };
})();
