// charts.js — ECharts 图表（颜色全部取自 CSS 变量）
(function () {
  var style = getComputedStyle(document.documentElement);
  var accent = style.getPropertyValue('--accent').trim();
  var accent2 = style.getPropertyValue('--accent2').trim();
  var ink = style.getPropertyValue('--ink').trim();
  var muted = style.getPropertyValue('--muted').trim();
  var rule = style.getPropertyValue('--rule').trim();
  var bg2 = style.getPropertyValue('--bg2').trim();

  function makeChart(id, option) {
    var el = document.getElementById(id);
    if (!el || !window.echarts) return null;
    var chart = echarts.init(el, null, { renderer: 'svg' });
    chart.setOption(option);
    window.addEventListener('resize', function () { chart.resize(); });
    return chart;
  }

  // --- 图 3-2：server 主代码按顶层包的文件数分布 ---
  var pkgData = [
    { name: 'controller（含 125 VO）', value: 149 },
    { name: 'service', value: 127 },
    { name: 'dal', value: 87 },
    { name: 'enums', value: 50 },
    { name: 'repository', value: 43 },
    { name: 'config', value: 18 },
    { name: 'framework', value: 17 },
    { name: 'job', value: 9 },
    { name: 'manager', value: 8 },
    { name: 'mq', value: 7 },
    { name: 'convert', value: 4 },
    { name: 'api（RPC 实现）', value: 3 },
    { name: '启动类', value: 1 }
  ].reverse();

  makeChart('chart-packages', {
    animation: false,
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' }, appendToBody: true },
    grid: { left: 8, right: 48, top: 10, bottom: 10, containLabel: true },
    xAxis: {
      type: 'value',
      axisLine: { lineStyle: { color: rule } },
      axisLabel: { color: muted },
      splitLine: { lineStyle: { color: rule } }
    },
    yAxis: {
      type: 'category',
      data: pkgData.map(function (d) { return d.name; }),
      axisLine: { lineStyle: { color: rule } },
      axisTick: { show: false },
      axisLabel: { color: ink, fontSize: 12 }
    },
    series: [{
      type: 'bar',
      data: pkgData.map(function (d, i) {
        return { value: d.value, itemStyle: { color: i >= pkgData.length - 3 ? accent : accent + '99' } };
      }),
      barWidth: '58%',
      label: { show: true, position: 'right', color: muted, fontFamily: 'monospace', fontSize: 11 },
      itemStyle: { borderRadius: [0, 3, 3, 0] }
    }]
  });

  // --- 图 5-1：各数据域的表/视图数量 ---
  var domainData = [
    { name: 'Tagger 打标管理', value: 14, lib: 'PG' },
    { name: '标签管理 + 结果 + 修改', value: 6, lib: 'PG' },
    { name: '挖掘任务 + 快捷条件', value: 4, lib: 'PG' },
    { name: '只读共享表（dm_* / social）', value: 4, lib: 'PG' },
    { name: '数仓视图 / 宽表', value: 8, lib: 'SelectDB' }
  ];

  makeChart('chart-tables', {
    animation: false,
    tooltip: {
      trigger: 'axis', axisPointer: { type: 'shadow' }, appendToBody: true,
      formatter: function (params) {
        var p = params[0];
        var d = domainData[p.dataIndex];
        return d.name + '<br/>' + d.lib + ' · <b>' + d.value + '</b> 张';
      }
    },
    grid: { left: 8, right: 24, top: 30, bottom: 10, containLabel: true },
    xAxis: {
      type: 'category',
      data: domainData.map(function (d) { return d.name; }),
      axisLine: { lineStyle: { color: rule } },
      axisTick: { show: false },
      axisLabel: { color: ink, fontSize: 11, interval: 0, width: 110, overflow: 'break' }
    },
    yAxis: {
      type: 'value',
      axisLine: { lineStyle: { color: rule } },
      axisLabel: { color: muted },
      splitLine: { lineStyle: { color: rule } }
    },
    series: [{
      type: 'bar',
      data: domainData.map(function (d) {
        return { value: d.value, itemStyle: { color: d.lib === 'PG' ? accent : accent2 } };
      }),
      barWidth: '46%',
      label: { show: true, position: 'top', color: ink, fontWeight: 700, fontFamily: 'monospace' },
      itemStyle: { borderRadius: [3, 3, 0, 0] }
    }]
  });
})();