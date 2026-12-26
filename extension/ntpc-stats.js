// 延用 odis.js 的月份、權重與 gwStats 格式。各頁只送操作種類，由背景依序更新本機數字。
(function (root) {
  'use strict';
  const weights = { sign: 2, archive: 1.5, post: 5, email: 2, save: 1 };
  const names = {
    sign: '簽辦', archive: '歸檔', post: '校網試填成功', email: '複製 Email 草稿', save: '本機檔案讀回核對'
  };
  const kinds = Object.keys(weights);
  const allowed = kind => kind === 'reset' || kinds.includes(kind);
  const month = () => {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  };
  // 只移入有效計數，丟棄多餘欄位。資料跨月時讀為零，下一次操作才新建本月資料。
  const limit = Math.floor(Number.MAX_SAFE_INTEGER / 16);
  function snapshot(data) {
    const result = { month: month() };
    for (const k of kinds) {
      const value = data?.month === result.month ? data[k] : 0;
      result[k] = Number.isSafeInteger(value) && value >= 0 && value <= limit ? value : 0;
    }
    return result;
  }
  const minutes = stats => Math.round(kinds.reduce((sum, k) => sum + stats[k] * weights[k], 0));

  let queue = Promise.resolve();
  function bump(kind) {
    if (root.document || !allowed(kind)) return Promise.resolve({ ok: false });
    queue = queue.then(async () => {
      const local = root.chrome.storage.local;
      const stats = snapshot(kind === 'reset' ? null : (await local.get('gwStats')).gwStats);
      if (kind !== 'reset') {
        if (stats[kind] >= limit) return { ok: false };
        stats[kind]++;
      }
      await local.set({ gwStats: stats });
      return { ok: true };
    }).catch(() => ({ ok: false }));
    return queue;
  }
  async function record(kind) {
    try {
      const api = root.chrome?.runtime;
      if (allowed(kind) && api?.id) {
        const reply = await api.sendMessage({ type: 'NTPC_STAT', kind });
        return { ok: reply?.ok === true };
      }
    } catch { /* 舊頁的擴充功能可能已重載，統計失敗不重做原操作。 */ }
    return { ok: false };
  }

  const mounted = new WeakMap();
  function mount(doc, bar) {
    mounted.get(doc)?.destroy();
    const win = doc.defaultView;
    const store = root.chrome?.storage;
    const pill = doc.createElement('button');
    pill.type = 'button';
    pill.className = 'gw-stat-pill';
    pill.textContent = '本月省時估算';
    pill.title = '檢視本月統計、複製小報告或歸零';
    pill.setAttribute('aria-haspopup', 'dialog');
    bar.append(pill);
    let ended = false, version = 0, timer, data, pane;
    const valid = () => !ended && pill.isConnected && pill.parentElement === bar;
    function paint(stats) {
      if (ended) return;
      data = stats;
      const total = stats && minutes(stats);
      const summary = stats ? '本月估計省下 ' + total + ' 分鐘' : '本月統計讀取失敗';
      if (pill.textContent !== summary) pill.textContent = summary;
      if (pane) {
        pane.summary.textContent = stats ? stats.month + '　' + summary : summary;
        for (const k of kinds) pane.cells[k].textContent = stats ? stats[k] + ' 次' : '—';
        pane.copy.disabled = !stats;
        pane.reset.disabled = !total || pane.busy;
      }
    }
    async function refresh() {
      if (ended) return;
      const stamp = ++version;
      try {
        const value = await store.local.get('gwStats');
        if (stamp === version) paint(snapshot(value.gwStats));
      } catch { if (stamp === version) paint(null); }
    }
    function sync(changes, area) {
      if (area !== 'local' || !changes.gwStats || ended) return;
      ++version;
      paint(snapshot(changes.gwStats.newValue));
    }
    function rollover() {
      win.clearTimeout(timer);
      const now = new Date();
      const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
      // 避免整個月超出瀏覽器計時器可接受的間隔。
      timer = win.setTimeout(() => {
        if (ended) return;
        if (data?.month !== month()) refresh();
        rollover();
      }, Math.min(next - now, 24 * 60 * 60 * 1000));
    }
    function close() {
      if (!pane) return;
      pane.dialog.close?.();
      pane.host.remove();
      pane = null;
      if (valid()) pill.focus({ preventScroll: true });
    }
    function open(event) {
      event.stopPropagation();
      event.preventDefault();
      if (!event.isTrusted || !valid() || pane) return;
      const add = (parent, tag, text) => {
        const el = doc.createElement(tag);
        if (text) el.textContent = text;
        parent.append(el);
        return el;
      };
      const host = add(doc.body, 'span');
      host.className = 'gw-ntpc-stats';
      const shadow = host.attachShadow({ mode: 'closed' });
      add(shadow, 'style', `
        :host{all:initial}dialog{box-sizing:border-box;width:min(430px,95vw);padding:20px;border:0;border-radius:14px;
          box-shadow:0 10px 50px #0004;background:white;color:#123d37;font:15px/1.55 "Microsoft JhengHei",sans-serif}
        dialog::backdrop{background:#14333266}h2{margin:0;font-size:19px}p{margin:8px 0}
        table{border-collapse:collapse;width:100%}th,td{padding:6px;text-align:right;border-bottom:1px solid #d9e4e0}
        th:first-child{text-align:left}small{display:block;margin-top:12px;color:#455d57}
        footer{display:flex;gap:8px;flex-wrap:wrap}button{font:inherit;background:#fff;color:#114a42;
          border:1px solid #93b1a9;border-radius:7px;padding:5px 11px;cursor:pointer}
        button:last-child{margin-left:auto;background:#14594e;color:white}button:disabled{opacity:.6;cursor:default}
        button:focus-visible{outline:3px solid #bf6c23;outline-offset:2px}`);
      const dialog = add(shadow, 'dialog');
      const view = pane = { host, dialog, cells: {} };
      add(dialog, 'h2', '本月省時小統計').id = 'heading';
      dialog.setAttribute('aria-labelledby', 'heading');
      view.summary = add(dialog, 'p');
      const table = add(dialog, 'table');
      const header = add(add(table, 'thead'), 'tr');
      for (const name of ['操作', '次數', '每次估計']) add(header, 'th', name).scope = 'col';
      const body = add(table, 'tbody');
      for (const k of kinds) {
        const row = add(body, 'tr');
        add(row, 'th', names[k]).scope = 'row';
        view.cells[k] = add(row, 'td');
        add(row, 'td', weights[k] + ' 分');
      }
      add(dialog, 'small', '本機按月計次，時間為估算。試填與複製草稿不代表已發布或寄信。統計不作為送件或歸檔證明。');
      const message = add(dialog, 'p');
      message.setAttribute('role', 'status');
      const footer = add(dialog, 'footer');
      function action(label, fn) {
        const button = add(footer, 'button', label);
        button.type = 'button';
        button.addEventListener('click', e => {
          if (!e.isTrusted || button.disabled || pane !== view || !host.isConnected) return;
          if (!valid()) return close();
          return fn();
        });
        return button;
      }
      view.copy = action('複製小報告', async () => {
        if (!data || data.month !== month()) return refresh();
        const report = [view.summary.textContent, ...kinds.map(k => names[k] + ' ' + data[k] + ' 次'),
          '時間為估算，試填與複製不代表已發布或寄信。'];
        try {
          await win.navigator.clipboard.writeText(report.join('\n'));
          message.textContent = '已複製統計。';
        } catch { message.textContent = '複製失敗，請檢查剪貼簿權限。'; }
      });
      view.reset = action('歸零', async () => {
        if (!data || data.month !== month()) return refresh();
        // 與原版設定頁一致，僅清除統計時確認一次。
        if (!win.confirm('要把本月的省時統計歸零重新計算嗎？')) return;
        if (data?.month !== month()) return refresh();
        view.busy = view.reset.disabled = true;
        const result = await record('reset');
        if (pane !== view) return;
        view.busy = false;
        message.textContent = result.ok ? '已將本月統計歸零。' : '未能確認歸零結果，請核對統計。';
        await refresh();
      });
      const exit = action('關閉', close);
      dialog.addEventListener('cancel', e => { e.preventDefault(); close(); });
      dialog.addEventListener('keydown', e => {
        e.stopPropagation();
        if (e.key === 'Escape') { e.preventDefault(); close(); }
      });
      paint(data && snapshot(data));
      refresh();
      if (dialog.showModal) dialog.showModal();
      else dialog.setAttribute('open', '');
      exit.focus();
    }
    function leave(e) {
      if (e.persisted) close();
      else destroy();
    }
    function destroy() {
      if (ended) return;
      ended = true;
      ++version;
      close();
      win.clearTimeout(timer);
      win.removeEventListener('pagehide', leave);
      win.removeEventListener('pageshow', refresh);
      pill.removeEventListener('click', open);
      pill.remove();
      try { store?.onChanged?.removeListener(sync); } catch { /* 擴充功能已重載 */ }
      mounted.delete(doc);
    }
    const api = Object.freeze({ refresh, destroy });
    mounted.set(doc, api);
    pill.addEventListener('click', open);
    win.addEventListener('pagehide', leave);
    win.addEventListener('pageshow', refresh);
    try { store?.onChanged?.addListener(sync); } catch { /* 保留手動讀取 */ }
    refresh();
    rollover();
    return api;
  }
  root.GW_NTPC_STATS = Object.freeze({ bump, record, mount });
})(globalThis);
