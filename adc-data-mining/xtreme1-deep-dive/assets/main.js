// main.js — Mermaid 初始化 + 目录导航（scrollspy / 移动端抽屉）
(function () {
  // --- Mermaid ---
  if (window.mermaid) {
    mermaid.initialize({
      startOnLoad: true,
      theme: 'neutral',
      securityLevel: 'loose',
      fontFamily: 'inherit',
      flowchart: { useMaxWidth: true, htmlLabels: true },
      sequence: { useMaxWidth: true, wrap: true },
      er: { useMaxWidth: true },
      themeVariables: {
        fontSize: '14px'
      }
    });
  }

  // --- 目录 scrollspy ---
  var links = Array.prototype.slice.call(document.querySelectorAll('nav.toc a[href^="#"]'));
  var map = {};
  links.forEach(function (a) {
    var id = a.getAttribute('href').slice(1);
    var el = document.getElementById(id);
    if (el) map[id] = a;
  });
  var sections = Object.keys(map).map(function (id) { return document.getElementById(id); });

  function setActive(id) {
    links.forEach(function (a) { a.classList.remove('active'); });
    if (map[id]) {
      map[id].classList.add('active');
      // 让目录自身滚动到可见项
      var nav = document.getElementById('toc');
      var a = map[id];
      if (nav && (a.offsetTop < nav.scrollTop || a.offsetTop > nav.scrollTop + nav.clientHeight - 40)) {
        nav.scrollTop = a.offsetTop - nav.clientHeight / 2;
      }
    }
  }

  if ('IntersectionObserver' in window) {
    var visible = {};
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { visible[e.target.id] = e.isIntersecting ? e.intersectionRatio : 0; });
      // 取当前视口内最靠上的可见章节
      var best = null;
      sections.forEach(function (s) {
        var r = s.getBoundingClientRect();
        if (r.top < window.innerHeight * 0.4 && r.bottom > 0) best = s.id;
      });
      if (best) setActive(best);
    }, { threshold: [0, 0.05, 0.2] });
    sections.forEach(function (s) { io.observe(s); });
  }
  window.addEventListener('scroll', function () {
    var best = null;
    sections.forEach(function (s) {
      var r = s.getBoundingClientRect();
      if (r.top < window.innerHeight * 0.4 && r.bottom > 0) best = s.id;
    });
    if (best) setActive(best);
  }, { passive: true });

  // --- 移动端目录抽屉 ---
  var toggle = document.getElementById('toc-toggle');
  var toc = document.getElementById('toc');
  if (toggle && toc) {
    toggle.addEventListener('click', function () {
      var open = toc.classList.toggle('open');
      toggle.textContent = open ? '关闭 ✕' : '目录 ☰';
    });
    links.forEach(function (a) {
      a.addEventListener('click', function () {
        toc.classList.remove('open');
        toggle.textContent = '目录 ☰';
      });
    });
  }
})();