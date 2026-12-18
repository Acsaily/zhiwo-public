ZhiwoModules.register({
  id:'fitness', slot:'02', name:'训练监测', original:'训练记录', tab:'fitness-lab',
  detail:'训练历史、负荷与恢复趋势',
  render(tab) {
    return `<section id="fitnessLab" class="sensor-lab"><div class="zw-heading"><div><h1>训练分析台</h1><small class="scale-badge">读取记录中</small></div>${ZhiwoScale.controls(14)}</div><div class="lab-content"></div></section>`;
  },
  mount(root) { return ZhiwoFitnessLab.mount(root); }
});
