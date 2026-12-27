// 僅讀取本機已安裝目錄。除排程外，只接受本擴充功能頂層設定頁發出的檢查與套用。
(function (root) {
  'use strict';
  const ALARM = 'ntpc-local-update';
  const STATE = 'ntpcAutoUpdateV1';
  const MARKER = 'update-ready.json';
  const RETURN_TTL = 180000;
  const NAME = '公文自動填入小幫手（新北版）';
  const requireValid = ok => { if (!ok) throw new Error('本機更新尚未就緒'); };
  let started;
  let handle;
  async function request(message, sender) {
    if (!handle || !chrome.runtime.id || sender?.id !== chrome.runtime.id ||
        sender.frameId !== 0 || !Number.isSafeInteger(sender.tab?.id) || sender.tab.id < 0 ||
        typeof sender.documentId !== 'string' || !sender.documentId ||
        sender.url?.split('#')[0] !== chrome.runtime.getURL('options.html') ||
        !['check', 'apply'].includes(message?.action)) return {status:'unavailable'};
    return handle(message, {tabId:sender.tab.id, documentId:sender.documentId});
  }

  function versionNumber(version) {
    requireValid(typeof version === 'string' && /^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){0,3}$/.test(version));
    const parts = version.split('.').map(Number);
    requireValid(parts.some(n => n > 0) && parts.every(n => n < 65536));
    while (parts.length < 4) parts.push(0);
    return parts.reduce((value, n) => value * 65536n + BigInt(n), 0n);
  }

  function sorted(items = []) {
    requireValid(Array.isArray(items) && items.every(v => typeof v === 'string'));
    return [...items].sort();
  }

  function scope(m) {
    const scripts = (m.content_scripts || []).map(({ js, css, ...rules }) =>
      JSON.stringify(Object.fromEntries(Object.keys(rules).sort().map(key =>
        [key, Array.isArray(rules[key]) ? sorted(rules[key]) : rules[key]]))));
    return JSON.stringify([sorted(m.permissions), sorted(m.host_permissions), sorted(m.optional_permissions),
      sorted(m.optional_host_permissions), scripts.sort(), m.key, m.update_url, m.externally_connectable,
      m.web_accessible_resources, m.content_security_policy, m.oauth2, m.incognito]);
  }

  async function read(file) {
    const reply = await fetch(chrome.runtime.getURL(file), {
      cache: 'no-store', credentials: 'omit', redirect: 'error',
    });
    requireValid(reply.ok);
    return reply.arrayBuffer();
  }

  const decode = bytes => new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  async function checkedFile(file, hash) {
    const bytes = await read(file);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    requireValid(Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('') === hash);
    return bytes;
  }

  async function verify(active, marker) {
    const files = marker.files;
    requireValid(files && typeof files === 'object' && !Array.isArray(files));
    const names = Object.keys(files);
    requireValid(names.length <= 512 && new Set(names.map(s => s.toLowerCase())).size === names.length);
    for (const file of names) {
      requireValid(file.length <= 240 && file.toLowerCase() !== MARKER && !file.includes('..') &&
        file.split('/').every(s => /^[a-z0-9_-][a-z0-9._-]*$/i.test(s) && !s.endsWith('.') &&
          !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(s)) &&
        typeof files[file] === 'string' && /^[a-f0-9]{64}$/.test(files[file]));
    }
    requireValid(Object.hasOwn(files, 'manifest.json'));
    const next = JSON.parse(decode(await checkedFile('manifest.json', files['manifest.json'])));
    requireValid(next.name === NAME && next.version === marker.version && next.manifest_version === 3 &&
      next.background?.service_worker === 'background.js' && scope(next) === scope(active));
    const required = [...(root.GW_EDITION?.schoolScripts || []),'background.js', 'edition.js', 'ntpc-update.js', 'ntpc-update-pages.js',
      ...Object.values(next.icons || {}), ...Object.values(next.action?.default_icon || {}),
      ...(next.content_scripts || []).flatMap(s => [...(s.js || []), ...(s.css || [])])];
    if (next.options_ui?.page) required.push(next.options_ui.page);
    if (next.action?.default_popup) required.push(next.action.default_popup);
    requireValid(required.every(name => typeof name === 'string' && Object.hasOwn(files, name)));
    for (const file of names) if (file !== 'manifest.json') await checkedFile(file, files[file]);
  }

  function start({ busy, serial } = {}) {
    if (started) return started;
    const active = chrome.runtime.getManifest();
    const current = active.version;
    const number = versionNumber(current);
    if (active.name !== NAME || !chrome.alarms || !chrome.storage?.local) return;
    let checking = false;
    let reloading = false;
    let state;
    let receiptUntil = 0;

    async function title(text = '本機設定', badge = '') {
      try { await chrome.action.setTitle({ title: '新北版公文小幫手 ' + current + '｜' + text }); }
      catch { /* 標題不影響更新控制。 */ }
      try { await chrome.action.setBadgeText?.({text:badge}); } catch { /* 仍可從設定頁查看。 */ }
    }
    async function save(status, version, reopenUntil = 0) {
      if (state?.status === status && state.version === version) return;
      const next = { status, version };
      if (status === 'reloading') next.reopenUntil = reopenUntil;
      await chrome.storage.local.set({ [STATE]: next });
      state = next;
    }
    async function reconnect() {
      try {
        const pages = root.GW_NTPC_UPDATE_PAGES;
        return !!pages && await pages.reconnect() !== false;
      } catch { return false; }
    }
    async function initialize() {
      const alarm = await chrome.alarms.get(ALARM);
      if (alarm?.periodInMinutes !== 0.5) await chrome.alarms.create(ALARM, { periodInMinutes: 0.5 });
      const saved = (await chrome.storage.local.get(STATE))[STATE];
      if (saved) {
        try { versionNumber(saved.version); state = saved; } catch { /* 忽略損壞狀態。 */ }
      }
      if (state?.status === 'reloading') {
        const matched = state.version === chrome.runtime.getManifest().version;
        // .88 以前只記錄目標版本，首次升級也回到設定頁。之後排程更新明確寫 0。
        const remaining = state.reopenUntil - Date.now();
        const returnToOptions = !Object.hasOwn(state,'reopenUntil') ||
          (Number.isSafeInteger(state.reopenUntil) && remaining > 0 && remaining <= RETURN_TTL);
        const connected = await reconnect();
        // 開頁前先消耗重載記錄，避免背景服務重新啟動時反覆開頁。
        await save(matched ? (connected ? 'ok' : 'reconnect') : 'failed', state.version);
        if (matched && returnToOptions) {
          receiptUntil = Date.now() + RETURN_TTL;
          // 開頁時會向背景要求檢查更新，不能在啟動流程等待該頁載入。
          try {
            chrome.runtime.openOptionsPage().catch(() => title('更新成功，請從工具列開啟設定'));
          } catch { await title('更新成功，請從工具列開啟設定'); }
        }
      } else if (state && versionNumber(state.version) <= number && state.status !== 'reconnect') {
        await save('ok', current);
      }
      if (state?.status === 'failed') return title('更新 ' + state.version + ' 未生效，已停止重試');
      if (state?.status === 'reconnect') return title('已更新，請重新開啟公文清單');
      if (state?.status === 'waiting') return title('等待閒置後更新至 ' + state.version, '新');
      return title();
    }

    async function check(message, requester) {
      if (checking || reloading) return {status:'busy'};
      checking = true;
      try {
        if (!await started) return {status:'unavailable'};
        let text;
        try { text = decode(await read(MARKER)); }
        catch { return {status:'missing'}; }
        requireValid(text.length <= 256 * 1024);
        const marker = JSON.parse(text);
        const target = marker.version;
        if (versionNumber(target) <= number) {
          if (state?.status === 'waiting') { await save('ok',current); await title(); }
          return {status:state?.status === 'reconnect' ? 'reconnect' : 'current',version:current};
        }
        if (state?.status === 'failed' && state.version === target) return {status:'failed',version:target};
        const pages = root.GW_NTPC_UPDATE_PAGES;
        let validated=false;
        async function verified() {
          await verify(active, marker);
          // 安裝資料夾可能正被下一次更新覆寫。再次讀回最後寫入的就緒檔。
          requireValid(text === decode(await read(MARKER)));
          validated=true;
        }
        async function wait(reason='小幫手正在初始化，請稍後再試。') {
          if(!validated && (state?.status!=='waiting' || state.version!==target))await verified();
          await save('waiting', target);
          await title('等待閒置後更新至 ' + target+'｜'+reason, '新');
          return {status:'waiting',version:target,reason};
        }
        // 檢查不會重載。若按下更新前又換了一版，必須先顯示新的版本。
        if (requester && (message.action !== 'apply' || message.version !== target)) {
          await verified();
          await wait();
          return {status:'available',version:target};
        }
        // 工作中也能收到提醒，但不把尚未核對的檔案標成可用。
        if (typeof busy !== 'function' || typeof serial !== 'function' ||
            typeof pages?.busy !== 'function' || typeof pages.reconnect !== 'function') return await wait();
        const ticket = serial();
        const activeReason=()=>{
          const work=busy();
          if(work!==false)return typeof work==='string' && work ? work : '小幫手正在處理工作，請稍後再試。';
          if(!Number.isSafeInteger(ticket) || serial()!==ticket)return '更新期間有新的工作要求，請等本次操作完成再試。';
          return '';
        };
        const pageReason=async prepare=>(await pages.busy(prepare,requester))===false?'':(
          pages.reason?.() || 'Chrome 未能確認工作分頁的狀態，請稍後再試。');
        let reason=activeReason() || await pageReason(false);
        if(reason)return await wait(reason);
        await verified();
        reason=activeReason();
        if(reason)return await wait(reason);
        await save('reloading', target, (requester || pages.reopen?.()) ? Date.now() + RETURN_TTL : 0);
        try {
          reason=activeReason() || await pageReason(true) || activeReason();
          if(reason){
            await reconnect();
            return await wait(reason);
          }
          // 最後的同步檢查和重載之間不再等待任何 API。
          reloading = true;
          chrome.runtime.reload();
          return {status:'reloading',version:target};
        } catch {
          await reconnect();
          await save(reloading ? 'failed' : 'waiting', target);
          reloading = false;
          await title(state.status === 'failed' ? '更新未生效，已停止重試' : '暫緩更新');
          return {status:state.status,version:target};
        }
      } catch {
        await title('尚未更新，請檢查本機套件或工作狀態');
        return {status:'invalid'};
      } finally {
        checking = false;
      }
    }

    handle = async (message,requester) => {
      const info = await check(message,requester);
      if (message.action === 'check' && receiptUntil > Date.now()) {
        receiptUntil = 0;
        return {...info, updated:current};
      }
      return info;
    };
    chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === ALARM) return check(); });
    started = initialize().then(() => true, async () => { await title('自動更新未啟動'); return false; });
    return started;
  }
  root.GW_NTPC_UPDATE = Object.freeze({ start, request });
})(globalThis);
