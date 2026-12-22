/**
 * Pipeline Manager 前端逻辑
 * - 任务提交（单个 + 批量）
 * - 状态轮询（3 秒间隔）
 * - 日志查看
 * - 完成后跳转到标注页面
 */
(function () {
  'use strict';

  const POLL_INTERVAL = 3000;
  let pollTimer = null;
  let activeLogTaskId = null;

  // ---------------------------------------------------------------------------
  // DOM refs
  // ---------------------------------------------------------------------------
  const $submitBtn = document.getElementById('submitBtn');
  const $batchSubmitBtn = document.getElementById('batchSubmitBtn');
  const $toggleBatch = document.getElementById('toggleBatch');
  const $batchArea = document.getElementById('batchArea');
  const $inputBosPath = document.getElementById('inputBosPath');
  const $batchInput = document.getElementById('batchInput');
  const $taskBody = document.getElementById('taskBody');
  const $emptyState = document.getElementById('emptyState');
  const $logPanel = document.getElementById('logPanel');

  // ---------------------------------------------------------------------------
  // 批量模式切换
  // ---------------------------------------------------------------------------
  let batchVisible = false;
  $toggleBatch.addEventListener('click', () => {
    batchVisible = !batchVisible;
    $batchArea.style.display = batchVisible ? 'block' : 'none';
    $toggleBatch.textContent = batchVisible ? '批量提交 ▴' : '批量提交 ▾';
  });

  // ---------------------------------------------------------------------------
  // 提交
  // ---------------------------------------------------------------------------
  async function submitTask(bosPath) {
    const resp = await fetch('/api/pipeline/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bos_path: bosPath }),
    });
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      throw new Error(err.error || '提交失败: ' + resp.status);
    }
    return resp.json();
  }

  $submitBtn.addEventListener('click', async () => {
    const bosPath = $inputBosPath.value.trim();
    if (!bosPath) return;
    $submitBtn.disabled = true;
    $submitBtn.textContent = '校验中...';
    try {
      await submitTask(bosPath);
      $inputBosPath.value = '';
      refreshTasks();
    } catch (e) {
      alert('提交失败: ' + e.message);
    } finally {
      $submitBtn.disabled = false;
      $submitBtn.textContent = '提交';
    }
  });

  $batchSubmitBtn.addEventListener('click', async () => {
    const lines = $batchInput.value.split('\n').map(l => l.trim()).filter(l => l);
    if (!lines.length) return;
    $batchSubmitBtn.disabled = true;
    let success = 0, fail = 0;
    for (const bosPath of lines) {
      try {
        await submitTask(bosPath);
        success++;
      } catch { fail++; }
    }
    $batchSubmitBtn.disabled = false;
    $batchInput.value = '';
    alert(`批量提交完成: ${success} 成功, ${fail} 失败`);
    refreshTasks();
  });

  // ---------------------------------------------------------------------------
  // 任务列表刷新
  // ---------------------------------------------------------------------------
  async function refreshTasks() {
    try {
      const resp = await fetch('/api/pipeline/list');
      const data = await resp.json();
      renderTasks(data.tasks || []);
    } catch { /* ignore */ }
  }

  function renderTasks(tasks) {
    $taskBody.innerHTML = '';
    if (!tasks.length) {
      $emptyState.style.display = 'block';
      return;
    }
    $emptyState.style.display = 'none';

    // 按创建时间倒序
    tasks.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));

    for (const t of tasks) {
      const tr = document.createElement('tr');
      const errorDetail = t.status === 'error' && t.error
        ? `<details class="error-detail"><summary>报错详情</summary><pre>${esc(t.error)}</pre></details>`
        : '';
      tr.innerHTML = `
        <td><strong>${esc(t.clip_name || t.pingcode || '—')}</strong></td>
        <td class="bos-path" title="${esc(t.bos_path || '')}">
          <span class="bos-path-text">${esc(t.bos_path || '—')}</span>
          ${t.bos_path ? `<button class="copy-btn" data-copy="${esc(t.bos_path)}" title="复制 BOS 路径">📋</button>` : ''}
        </td>
        <td>${statusBadge(t.status, t.message)}${errorDetail}</td>
        <td>${progressBar(t.status, t.progress)}</td>
        <td class="elapsed">${elapsed(t.created_at, t.finished_at)}</td>
        <td>${t.clip_count || '—'}</td>
        <td class="task-actions">${actionButtons(t)}</td>
      `;
      $taskBody.appendChild(tr);
    }
  }

  function statusBadge(status, message) {
    const label = message || status;
    return `<span class="status-badge status-${status}">${esc(label)}</span>`;
  }

  function progressBar(status, progress) {
    const pct = Math.round((progress || 0) * 100);
    let cls = 'active';
    if (status === 'done') cls = 'done';
    else if (status === 'error') cls = 'error';
    return `<div class="progress-bar"><div class="progress-fill ${cls}" style="width:${pct}%"></div></div>
            <span class="elapsed">${pct}%</span>`;
  }

  function elapsed(start, end) {
    if (!start) return '—';
    const s = new Date(start).getTime();
    const e = end ? new Date(end).getTime() : Date.now();
    const sec = Math.round((e - s) / 1000);
    if (sec < 60) return `${sec}s`;
    const min = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${min}m ${rem}s`;
  }

  function actionButtons(t) {
    const btns = [];
    if (t.status === 'done' && t.output_dir) {
      btns.push(`<button onclick="window.open('/?root=${encodeURIComponent(t.output_dir)}', '_self')">标注</button>`);
    }
    if (['pending', 'downloading', 'clipping', 'parsing', 'labeling', 'merging', 'cleaning'].includes(t.status)) {
      btns.push(`<button class="cancel-btn" data-cancel="${t.task_id}">取消</button>`);
    }
    btns.push(`<button data-log="${t.task_id}">日志</button>`);
    return btns.join('');
  }

  // ---------------------------------------------------------------------------
  // 事件委托：取消 / 日志 / 复制
  // ---------------------------------------------------------------------------
  $taskBody.addEventListener('click', async (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;

    if (btn.dataset.copy) {
      const text = btn.dataset.copy;
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = '✓';
        setTimeout(() => { btn.textContent = '📋'; }, 1500);
      } catch {
        // fallback
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        btn.textContent = '✓';
        setTimeout(() => { btn.textContent = '📋'; }, 1500);
      }
      return;
    }

    if (btn.dataset.cancel) {
      btn.disabled = true;
      await fetch(`/api/pipeline/cancel/${btn.dataset.cancel}`, { method: 'POST' });
      refreshTasks();
    }

    if (btn.dataset.log) {
      const taskId = btn.dataset.log;
      if (activeLogTaskId === taskId) {
        $logPanel.classList.remove('visible');
        activeLogTaskId = null;
        return;
      }
      activeLogTaskId = taskId;
      try {
        const resp = await fetch(`/api/pipeline/log/${taskId}`);
        const text = await resp.text();
        $logPanel.textContent = text || '(无日志)';
        $logPanel.classList.add('visible');
        $logPanel.scrollTop = $logPanel.scrollHeight;
      } catch {
        $logPanel.textContent = '加载日志失败';
        $logPanel.classList.add('visible');
      }
    }
  });

  // ---------------------------------------------------------------------------
  // 自动轮询
  // ---------------------------------------------------------------------------
  function startPolling() {
    if (pollTimer) return;
    pollTimer = setInterval(refreshTasks, POLL_INTERVAL);
  }

  function esc(s) {
    const d = document.createElement('div');
    d.textContent = s || '';
    return d.innerHTML;
  }

  // 初始化
  refreshTasks();
  startPolling();
})();
