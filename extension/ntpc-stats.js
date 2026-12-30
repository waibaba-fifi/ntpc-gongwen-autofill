(function (root) {
  'use strict';
  // 舊版五個計數保留原權重，新的操作各自累加。過去月份只留下分類次數。
  const catalog = {
    submit:['承辦陳核',2], consult:['順會、並會',3], finish:['會畢',1],
    review:['主管陳核',1], decide:['主管決行',1], archive:['判存',1.5],
    files:['一鍵存檔',2], gmail:['Gmail 附檔草稿',3], post:['校網試填成功',5],
    decisionRead:['讀取主管批示',0.5], consultRead:['讀取會辦意見',0.5],
    sign:['舊版簽辦',2], email:['複製 Email 草稿',2], save:['本機檔案讀回核對',1]
  };
  const kinds = Object.keys(catalog);
  const legacy = ['sign','email','save','archive','post'];
  const allowed = kind => kind === 'reset' || kinds.includes(kind);
  const month = () => {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  };
  function counts(data) {
    const out = {};
    for (const k of kinds) {
      const n = data?.[k];
      if (Number.isSafeInteger(n) && n > 0 && n <= Number.MAX_SAFE_INTEGER / 100) out[k] = n;
      else if (legacy.includes(k)) out[k] = 0;
    }
    return out;
  }
  function snapshot(data) {
    const now = month(), history = {};
    function keep(key, row) {
      if (/^\d{4}-(0[1-9]|1[012])$/.test(key) && key < now) {
        const clean = counts(row);
        if (Object.values(clean).some(Boolean)) history[key] = clean;
      }
    }
    for (const [key,row] of Object.entries(data?.history || {})) keep(key,row);
    keep(data?.month,data);
    const out = {month:now,...counts(data?.month===now ? data : null)};
    if (Object.keys(history).length) out.history = history;
    return out;
  }
  function totals(data, period) {
    const out=counts(data);
    if(period!=='本月') for(const [key,row] of Object.entries(data.history || {})){
      if(period==='今年' && key.slice(0,4)!==data.month.slice(0,4))continue;
      for(const k of kinds)if(row[k])out[k]=(out[k]||0)+row[k];
    }
    return out;
  }
  const minutes = stats => kinds.reduce((sum,k)=>sum+(stats[k]||0)*catalog[k][1],0);
  const duration = n => n<60 ? n+' 分鐘' : Math.floor(n/60)+' 小時'+(n%60?' '+n%60+' 分鐘':'');
  // 自動讀取沿用背景工作者的工作階段，切換分頁不重計。文號不寫入本機統計。
  let queue = Promise.resolve();
  const seen = new Set();
  function bump(kind, docNo) {
    if (root.document || !allowed(kind)) return Promise.resolve({ok:false});
    queue = queue.then(async () => {
      const {local,session}=root.chrome.storage;
      const stats=snapshot((await local.get('gwStats')).gwStats);
      const key=docNo && 'gwRead:'+stats.month+':'+kind+':'+docNo;
      if(key && seen.has(key))return {ok:true};
      if(key && session?.get)try{if((await session.get(key))?.[key])return {ok:true};}catch{ /* 仍可使用記憶體 */ }
      if(kind==='reset'){
        for(const k of kinds)delete stats[k];
        Object.assign(stats,counts(null));
        seen.clear();
        if(session?.remove)try{
          const prefix='gwRead:'+stats.month+':';
          const keys=Object.keys(await session.get(null)).filter(k=>k.startsWith(prefix));
          if(keys.length)await session.remove(keys);
        }catch{ /* 只影響自動讀取的重複統計 */ }
      }else stats[kind]=(stats[kind]||0)+1;
      await local.set({gwStats:stats});
      if(key){
        seen.add(key);
        try{await session?.set({[key]:true});}catch{ /* 本次已計數 */ }
      }
      return {ok:true};
    }).catch(()=>({ok:false}));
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
    pill.title = '檢視本月、今年及累計統計';
    pill.setAttribute('aria-haspopup', 'dialog');
    bar.append(pill);
    let ended = false, version = 0, timer, data, pane;
    const valid = () => !ended && pill.isConnected && pill.parentElement === bar;
    function paint(stats) {
      if (ended) return;
      data = stats;
      const total = stats && minutes(stats);
      const summary = stats ? '本月估計省下 ' + duration(total) : '本月統計讀取失敗';
      if (pill.textContent !== summary) pill.textContent = summary;
      if (!pane) return;
      const view=pane, rows=stats && totals(stats,view.period);
      const n=rows && minutes(rows);
      for(const tab of view.tabs)tab.setAttribute('aria-pressed',String(tab.textContent===view.period));
      const count=rows && Object.values(rows).reduce((a,b)=>a+b,0);
      view.summary.textContent=stats ? '估計省下 '+duration(n) : summary;
      view.meta.textContent=stats ? count+' 次操作　約 '+Number((n/480).toFixed(2))+' 個工作天（8 小時）' : '';
      for(const k of kinds){
        const {row,times,saved}=view.cells[k], value=rows?.[k]||0;
        row.hidden=['sign','email','save'].includes(k) && !value;
        times.textContent=stats ? value+' 次' : '—';
        saved.textContent=stats ? value*catalog[k][1]+' 分' : '—';
      }
      view.copy.disabled=!stats;
      view.reset.hidden=view.period!=='本月';
      view.reset.disabled=!total || view.busy;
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
        :host{all:initial}dialog{box-sizing:border-box;width:min(388px,95vw);max-height:90vh;overflow:auto;padding:16px;border:0;border-radius:16px;
          box-shadow:0 14px 50px #012d3540;background:white;color:#163a38;font:14px/1.4 "Microsoft JhengHei",sans-serif;font-variant-numeric:tabular-nums}
        dialog::backdrop{background:#0f292d50}h2{margin:0;font-size:17px}p{margin:0}
        header,nav,footer{display:flex;align-items:center;gap:6px}nav{margin-left:auto;background:#edf4f2;border-radius:9px;padding:3px;gap:0}
        button{font:inherit;background:#fff;color:#11594f;border:1px solid #adcac4;border-radius:7px;padding:5px 10px;cursor:pointer}
        nav button{background:none;border:none;padding:4px 10px}nav [aria-pressed=true],footer button:last-child{background:#086458;color:white}
        section{background:linear-gradient(105deg,#e2f5eb,#edf5fc);border-radius:10px;padding:10px 13px;margin:10px 0 6px;color:#225853}
        strong{display:block;font-size:21px;color:#00584e}section p,small{font-size:12px}
        article{max-height:min(36vh,268px);overflow:auto}
        table{border-collapse:separate;border-spacing:0;width:100%}th,td{padding:3px 5px;text-align:right;border-bottom:1px solid #e9efee}
        th:first-child{text-align:left}tbody th{font-weight:400}thead th{position:sticky;top:0;background:#fff;font-size:12px;color:#506862}
        td:last-child{color:#056457;font-weight:600}small{display:block;margin:9px 0;color:#526a67}
        footer{flex-wrap:wrap}footer button:last-child{margin-left:auto}button:disabled{opacity:.6;cursor:default}
        button:focus-visible{outline:3px solid #bf6c23;outline-offset:2px}`);
      const dialog = add(shadow, 'dialog');
      const view = pane = {host,dialog,cells:{},period:'本月',tabs:[]};
      const head=add(dialog,'header');
      add(head,'h2','省時小統計').id='heading';
      dialog.setAttribute('aria-labelledby','heading');
      const nav=add(head,'nav');
      nav.setAttribute('aria-label','統計期間');
      const hero=add(dialog,'section');
      view.summary=add(hero,'strong');
      view.meta=add(hero,'p');
      const scroll=add(dialog,'article');
      const table=add(scroll,'table');
      const header=add(add(table,'thead'),'tr');
      for(const name of ['操作','次數','估計省時'])add(header,'th',name).scope='col';
      const body=add(table,'tbody');
      for(const k of kinds){
        const row=add(body,'tr');
        row.title='每次估計 '+catalog[k][1]+' 分鐘';
        add(row,'th',catalog[k][0]).scope='row';
        view.cells[k]={row,times:add(row,'td'),saved:add(row,'td')};
      }
      add(dialog,'small','依本機留存紀錄估算。試填與草稿不代表已發布或寄信。');
      const message=add(dialog,'p');
      message.setAttribute('role','status');
      for(const name of ['本月','今年','累計']){
        const tab=add(nav,'button',name);
        tab.type='button';
        view.tabs.push(tab);
        tab.addEventListener('click',()=>{
          view.period=name;
          message.textContent='';
          scroll.scrollTop=0;
          paint(data);
        });
      }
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
        const rows=totals(data,view.period);
        const report=[view.period+'省時小統計（'+data.month+'）',view.summary.textContent,view.meta.textContent,
          ...kinds.filter(k=>rows[k]).map(k=>catalog[k][0]+' '+rows[k]+' 次，約 '+rows[k]*catalog[k][1]+' 分鐘'),
          '時間為估算，試填與草稿不代表已發布或寄信。'];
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
