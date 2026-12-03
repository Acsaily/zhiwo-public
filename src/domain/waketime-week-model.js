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

  function metricEntries(data) {
    return [
      ['已记录清醒时间', duration(data.trackedAwakeMs), `覆盖 ${data.recordedDays} / 7 天`],
      ['学习投入', duration(data.learningMs), `占已记录清醒时间 ${proportion(data.learningMs, data.trackedAwakeMs)}`],
      ['平均每日睡眠', duration(data.sleepAverageMs), `最长与最短相差 ${duration(data.sleepRangeMs)}`],
      ['日均睡眠较上周', delta(data.comparison.sleepDailyDeltaMs), data.comparison.matchedDays
        ? `对比两周均已结束的同一星期几，共 ${data.comparison.matchedDays} 天` : '两周暂无可比的完整日期'],
    ];
  }

  function sleepAxis(days) {
    const step = Math.max(2, Math.ceil(Math.max(...days.map(sleepMs)) / 28800000) * 2);
    return { step, height: 4 * step };
  }

  window.ZhiwoWaketimeWeekModel = {
    duration, proportion, delta, weekDays, shortDay, sleepMs, exportClock, clock, metricEntries, sleepAxis,
  };
})();
