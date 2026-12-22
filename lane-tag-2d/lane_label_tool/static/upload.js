/**
 * Upload Manager 前端逻辑
 * - 批量提交（BOS Address + Prefix + 多本地路径）
 * - 状态轮询（3 秒间隔）
 * - 日志查看 / 取消
 */
(function () {
  'use strict';

  const POLL_INTERVAL = 3000;
  let pollTimer = null;
  let activeLogTaskId = null;

  // ---------------------------------------------------------------------------
  // DOM refs
  // ---------------------------------------------------------------------------
  const $inputBosAddr = document.getElementById('inputBosAddr');
  const $inputPrefix = document.getElementById('inputPrefix');
  const $batchInput = document.getElementById('batchInput');
  const $batchSubmitBtn = document.getElementById('batchSubmitBtn');
  const $submitResult = document.getElementById('submitResult');
  const $taskBody = document.getElementById('taskBody');
  const $emptyState = document.getElementById('emptyState');
  const $logPanel = document.getElementById('logPanel');
  const $modeToggle = document.getElementById('modeToggle');
  const $batchHint = document.getElementById('batchHint');

  let uploadMode = 'typed';   // typed（结构上传）/ raw（普通原样上传）
  const MODE_HINTS = {
    typed: '每行一个本地数据集路径；各路径按其 upload_config.json 的 data_type 决定上传内容（无配置文件 = 整个 clips_200x100，ins_data/localization = 仅对应 {父目录名}.json）',
    raw: '每行一个本地目录路径，原样上传目录下全部文件（自动排除 viewer_frames/ 与 cache/ 派生目录）',
  };

  function setUploadMode(mode) {
    uploadMode = mode;
    $modeToggle.querySelectorAll('.mode-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    });
    $batchHint.textContent = MODE_HINTS[mode] || MODE_HINTS.typed;
  }

  $modeToggle.addEventListener('click', (e) => {
    const btn = e.target.closest('.mode-btn');
    if (btn) setUploadMode(btn.dataset.mode);
  });

  // ---------------------------------------------------------------------------
  // 提交（一次性批量）
  // ---------------------------------------------------------------------------
  async function submitBatch(bosAddr, prefix, localPaths, mode) {
    const resp = await fetch('/api/upload/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bos_addr: bosAddr, prefix, local_paths: localPaths, mode }),
    });
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      throw new Error(err.error || '提交失败: ' + resp.status);
    }
    return resp.json();
  }

  function showSubmitResult(lines, level) {
    $submitResult.className = 'submit-result ' + level;
    $submitResult.textContent = lines.join('\n');
    setTimeout(() => { $submitResult.className = 'submit-result'; }, 15000);
  }

  $batchSubmitBtn.addEventListener('click', async () => {
    const bosAddr = $inputBosAddr.value.trim();
    const prefix = $inputPrefix.value.trim();
    const localPaths = $batchInput.value.split('\n').map(l => l.trim()).filter(l => l);

    if (!bosAddr) { alert('请填写 BOS Address'); return; }
    if (!localPaths.length) { alert('请填写至少一个本地数据集路径'); return; }

    $batchSubmitBtn.disabled = true;
    $batchSubmitBtn.textContent = '提交中...';
    $submitResult.className = 'submit-result';
    try {
      const data = await submitBatch(bosAddr, prefix, localPaths, uploadMode);
      const lines = [];
      let ok = 0, fail = 0;
      for (const r of (data.results || [])) {
        if (r.ok) {
          ok++;
          lines.push(`✓ ${r.local_path} -> ${r.dataset_name} (${r.data_type}, ${r.file_count} 个文件, ${(r.total_bytes / 1e6).toFixed(1)} MB)`);
        } else {
          fail++;
          lines.push(`✗ ${r.local_path}: ${r.error}`);
        }
      }
      showSubmitResult(lines, fail === 0 ? 'ok' : (ok === 0 ? 'fail' : 'mixed'));
      if (ok > 0) $batchInput.value = '';
      refreshTasks();
    } catch (e) {
      showSubmitResult(['提交失败: ' + e.message], 'fail');
    } finally {
      $batchSubmitBtn.disabled = false;
      $batchSubmitBtn.textContent = '批量上传';
    }
  });

  // ---------------------------------------------------------------------------
  // 任务列表刷新
  // ---------------------------------------------------------------------------
  async function refreshTasks() {
    try {
      const resp = await fetch('/api/upload/list');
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
      const bosTarget = bosTargetText(t);
      tr.innerHTML = `
        <td><strong>${esc(t.dataset_name || '—')}</strong><span class="type-tag">${esc(t.data_type || '—')}</span></td>
        <td class="bos-path" title="${esc(t.local_path || '')}">
          <span class="bos-path-text">${esc(t.local_path || '—')}</span>
          ${t.local_path ? `<button class="copy-btn" data-copy="${esc(t.local_path)}" title="复制本地路径">📋</button>` : ''}
        </td>
        <td class="bos-path" title="${esc(bosTarget)}">
          <span class="bos-path-text">${esc(bosTarget)}</span>
          <button class="copy-btn" data-copy="${esc(bosTarget)}" title="复制 BOS 目标">📋</button>
        </td>
        <td>${statusBadge(t.status, t.message)}${errorDetail}</td>
        <td>${progressCell(t)}</td>
        <td class="elapsed">${elapsed(t.created_at, t.finished_at)}</td>
        <td class="task-actions">${actionButtons(t)}</td>
      `;
      $taskBody.appendChild(tr);
    }
  }

  function bosTargetText(t) {
    if (!t.bos_addr) return '—';
    const parts = [t.bos_addr.replace(/\/+$/, ''), t.prefix, t.dataset_name].filter(Boolean);
    return parts.join('/');
  }

  function statusBadge(status, message) {
    const label = message || status;
    return `<span class="status-badge status-${status}">${esc(label)}</span>`;
  }

  function progressCell(t) {
    const pct = Math.round((t.progress || 0) * 100);
    let cls = 'active';
    if (t.status === 'done') cls = 'done';
    else if (t.status === 'error') cls = 'error';
    const stats = t.file_count
      ? `<span class="elapsed">${t.uploaded_count || 0}/${t.file_count} · ${(t.uploaded_bytes / 1e6).toFixed(0)}/${(t.total_bytes / 1e6).toFixed(0)} MB</span>`
      : '';
    return `<div class="progress-bar"><div class="progress-fill ${cls}" style="width:${pct}%"></div></div>
            <span class="elapsed">${pct}%</span> ${stats}`;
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
    if (t.status === 'pending' || t.status === 'uploading') {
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
      await fetch(`/api/upload/cancel/${btn.dataset.cancel}`, { method: 'POST' });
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
        const resp = await fetch(`/api/upload/log/${taskId}`);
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
