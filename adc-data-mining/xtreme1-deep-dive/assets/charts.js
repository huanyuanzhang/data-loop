// charts.js — Xtreme1 深度解析报告图表（ECharts，主题色取自 CSS 变量）
(function () {
  if (!window.echarts) return;
  var style = getComputedStyle(document.documentElement);
  var accent = style.getPropertyValue('--accent').trim();
  var accent2 = style.getPropertyValue('--accent2').trim();
  var ink = style.getPropertyValue('--ink').trim();
  var muted = style.getPropertyValue('--muted').trim();
  var rule = style.getPropertyValue('--rule').trim();
  var bg2 = style.getPropertyValue('--bg2').trim();
  var charts = [];

  function make(id, option) {
    var el = document.getElementById(id);
    if (!el) return;
    var c = echarts.init(el, null, { renderer: 'svg' });
    c.setOption(option);
    charts.push(c);
  }

  // --- 图 5-1 后端核心组件数量 ---
  make('chart-backend-components', {
    animation: false,
    color: [accent],
    tooltip: { trigger: 'axis', appendToBody: true, axisPointer: { type: 'shadow' } },
    grid: { left: 50, right: 24, top: 30, bottom: 70 },
    xAxis: {
      type: 'category',
      data: ['Controller', 'UseCase', 'DAO', 'Mapper 接口', 'Mapper XML', 'BO', '枚举', '配置类', 'DTO'],
      axisLabel: { color: muted, interval: 0, rotate: 28, fontSize: 12 },
      axisLine: { lineStyle: { color: rule } },
      axisTick: { show: false }
    },
    yAxis: {
      type: 'value',
      name: '数量',
      nameTextStyle: { color: muted },
      axisLabel: { color: muted },
      splitLine: { lineStyle: { color: rule } }
    },
    series: [{
      type: 'bar',
      data: [16, 29, 27, 25, 24, 78, 31, 13, 78],
      barMaxWidth: 42,
      itemStyle: { color: accent, borderRadius: [4, 4, 0, 0] },
      label: { show: true, position: 'top', color: ink, fontFamily: 'JetBrains Mono', fontSize: 12 }
    }]
  });

  // --- 图 6-1 25 表业务域分布 ---
  make('chart-table-domains', {
    animation: false,
    color: [accent, accent2, muted, accent + '99', accent2 + '99', muted + '99', accent + '55'],
    tooltip: { trigger: 'item', appendToBody: true, formatter: '{b}：{c} 张表（{d}%）' },
    legend: { bottom: 0, textStyle: { color: muted }, itemWidth: 12, itemHeight: 12 },
    series: [{
      type: 'pie',
      radius: ['42%', '68%'],
      center: ['50%', '44%'],
      avoidLabelOverlap: true,
      itemStyle: { borderColor: bg2, borderWidth: 2 },
      label: { color: ink, formatter: '{b}\n{c} 张' },
      labelLine: { lineStyle: { color: rule } },
      data: [
        { name: '本体域', value: 6 },
        { name: '标注域', value: 5 },
        { name: '模型域', value: 5 },
        { name: '数据集/数据', value: 3 },
        { name: '用户域', value: 2 },
        { name: '任务记录', value: 2 },
        { name: '相似度', value: 2 }
      ]
    }]
  });

  // --- 图 9-2 前端四应用代码规模 ---
  var feApps = [
    { name: 'main', lines: 76930, files: 754 },
    { name: 'pc-tool', lines: 32334, files: 267 },
    { name: 'text-tool', lines: 24070, files: 233 },
    { name: 'image-tool', lines: 19911, files: 223 }
  ];
  var feColors = [accent, accent2, muted, accent + '99'];
  make('chart-frontend-scale', {
    animation: false,
    tooltip: {
      trigger: 'axis', appendToBody: true, axisPointer: { type: 'shadow' },
      formatter: function (ps) {
        var p = ps[0];
        var a = feApps[p.dataIndex];
        return a.name + '<br/>代码行数：' + a.lines.toLocaleString() + '<br/>文件数（ts/tsx/vue）：' + a.files;
      }
    },
    grid: { left: 100, right: 90, top: 20, bottom: 40 },
    xAxis: {
      type: 'value',
      name: '行数',
      nameTextStyle: { color: muted },
      axisLabel: { color: muted, formatter: function (v) { return (v / 1000) + 'k'; } },
      splitLine: { lineStyle: { color: rule } }
    },
    yAxis: {
      type: 'category',
      data: feApps.map(function (a) { return a.name; }).reverse(),
      axisLabel: { color: ink, fontFamily: 'JetBrains Mono', fontSize: 12 },
      axisLine: { lineStyle: { color: rule } },
      axisTick: { show: false }
    },
    series: [{
      type: 'bar',
      data: feApps.map(function (a, i) { return { value: a.lines, itemStyle: { color: feColors[i] } }; }).reverse(),
      barMaxWidth: 34,
      itemStyle: { borderRadius: [0, 4, 4, 0] },
      label: {
        show: true, position: 'right', color: ink,
        fontFamily: 'JetBrains Mono', fontSize: 12,
        formatter: function (p) { return p.value.toLocaleString(); }
      }
    }]
  });

  window.addEventListener('resize', function () {
    charts.forEach(function (c) { c.resize(); });
  });
})();