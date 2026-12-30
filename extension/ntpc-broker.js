// 一個 SPEED 送件工作只可使用一個新開的流程視窗。不把草稿、網址或人員寫進儲存區。
(function (root) {
  'use strict';
  const host = 'https://doc2-4.ntpc.gov.tw';
  const editor = '/SPEED30/SUPERDESK/SUPERDESK/Editor';
  const co = '/NTPC_SOD20/ODCM/ODCMPRESETFLOW.aspx';
  const review = '/NTPC_SOD20/ODCM/ODCMSETDECISPEED.aspx';
  const ttl = 180000;
  let pending = null;
  (root.GW_NTPC_WORK_BUSY ??= Object.create(null)).broker=()=>pending!==null;
  const usedNonces=new Map();
  const deny = () => ({ok:false});
  // 只有試跑訊息帶旗標。舊流程頁不能接手試跑，亦不可中途變更模式。
  const mode = j => j.trialOnly ? {trialOnly:true} : {};
  const token = n => typeof n === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(n);
  function validPlan(p) {
    if (!p || !Array.isArray(p.targets)) return false;
    const count = p.targets.length;
    const valid = s => typeof s === 'string' && !!s && s === s.trim() && !/[{}\r\n]|未指定|待填|請改姓名|範例/.test(s);
    return p.method === (count ? count === 1 ? '順會' : '並會' : '陳核') &&
      p.action === (count ? '會辦' : '陳核') &&
      p.targets.every(t => t && valid(t.unit) && valid(t.parent)) &&
      new Set(p.targets.map(t => t.unit)).size === count;
  }
  function parse(url) {
    try {
      const u = new URL(url);
      if (u.origin !== host || u.username || u.password) return null;
      if (u.pathname === editor) return {path:editor};
      if (u.pathname !== co && u.pathname !== review) return null;
      const fields = u.searchParams.getAll(u.pathname === co ? 'CNO_CODE' : 'ACT_DATA');
      if (new Set(fields).size !== 1 || u.searchParams.has(u.pathname===co?'ACT_DATA':'CNO_CODE')) return null;
      const nums = u.pathname === co ? fields : fields[0].split('@').slice(1,-1).filter(v=>/^\d{10}$/.test(v));
      if (new Set(nums).size !== 1 || !/^\d{10}$/.test(nums[0])) return null;
      return {path:u.pathname,docNo:nums[0]};
    } catch { return null; }
  }
  function clear(job) {
    if (pending !== job) return;
    pending = null;
    clearTimeout(job.timer);
    chrome.tabs.onCreated.removeListener(job.created);
    chrome.tabs.onRemoved.removeListener(job.removed);
    job.prior.length = 0;
    job.tabs.clear();
  }
  function live(job) {
    const n = Date.now();
    if (!job || pending !== job) return false;
    if (n - job.startedAt >= ttl) { clear(job); return false; }
    return true;
  }
  const source = (s,j) => s.tab.id === j.id && s.documentId === j.documentId &&
    parse(s.url)?.path === editor && parse(s.tab.url)?.path === editor;
  const verify = (job,phase,more={}) => chrome.tabs.sendMessage(job.id,
    {type:'GWS_CHECK', nonce:job.nonce, phase, ...more}, {documentId:job.documentId});
  function stop(job,reason) {
    if (live(job)) {
      clear(job);
      verify(job,'stop',{reason}).catch(()=>{});
    }
    return deny();
  }
  async function begin(m,s) {
    const now = Date.now();
    if(Array.isArray(m.plan?.targets))m={...m,plan:{...m.plan,targets:m.plan.targets.map(t=>({
      ...t,unit:typeof t?.unit==='string'?t.unit.trim():t?.unit,parent:typeof t?.parent==='string'?t.parent.trim():t?.parent
    }))}};
    for (const [key,expiry] of usedNonces) if (now>=expiry) usedNonces.delete(key);
    if (live(pending) || usedNonces.has(m.nonce) || !token(m.nonce) || parse(s.url)?.path !== editor || parse(s.tab.url)?.path !== editor ||
        !Number.isSafeInteger(m.startedAt) || now-m.startedAt >= ttl ||
        (m.trialOnly!==undefined && m.trialOnly!==true) ||
        !/^\d{10}$/.test(m.docNo) || !validPlan(m.plan)) return deny();
    const startedAt=Math.min(now,m.startedAt);
    usedNonces.set(m.nonce, startedAt+ttl);
    const j = pending = { id:s.tab.id, documentId:s.documentId, docNo:m.docNo, incognito:!!s.tab.incognito,
      startedAt, plan:m.plan, nonce:m.nonce, path:m.plan.targets.length ? co : review,
      trialOnly:m.trialOnly, tabs:new Set(), prior:[], used:new Set(), sequence:0, phase:'starting' };
    j.created = tab => {
      if (j.phase === 'opening' && !!tab.incognito === j.incognito &&
          (tab.openerTabId == null || tab.openerTabId === j.id)) j.tabs.add(tab.id);
    };
    j.removed = id => {
      if (id === j.id) clear(j);
      else if (id === j.popup && j.phase !== 'spent') stop(j,'closed');
    };
    j.timer = setTimeout(()=>clear(j), ttl-(now-j.startedAt));
    try {
      chrome.tabs.onCreated.addListener(j.created);
      chrome.tabs.onRemoved.addListener(j.removed);
      const tabs = await chrome.tabs.query({url:[host+co+'*',host+review+'*']});
      if (!live(j))return deny();
      j.reused=new Set(tabs.filter(t=>parse(t.url)?.docNo===j.docNo && parse(t.url)?.path===j.path).map(t=>t.id));
      for(const id of j.reused)j.tabs.add(id);
      j.phase='opening';
      return {ok:true,...mode(j)};
    } catch { clear(j); return deny(); }
  }
  function qualified(s,j) {
    if (s.tab.id === j.id || !j.tabs.has(s.tab.id) || !!s.tab.incognito !== j.incognito) return false;
    return [s.tab.url,s.url].every(url=>{
      const u=parse(url);
      return u?.path === j.path && u.docNo === j.docNo;
    });
  }
  async function handle(m,s) {
    if (!s?.tab || s.id !== chrome.runtime.id || s.frameId !== 0 || s.origin !== host || !s.documentId ||
        s.tab.discarded) return deny();
    if(s.tab.pendingUrl || (s.documentLifecycle && s.documentLifecycle!=='active')){
      if(m.type==='GWS_CLAIM' && live(pending) && parse(s.url)?.docNo===pending.docNo)return {ok:false,retryClaim:true};
      return deny();
    }
    // 新視窗有時先送出 CLAIM，Chrome 才補上 onCreated 或分頁網址。只允許重新查詢，不授權任何操作。
    if (m.type==='GWS_CLAIM' && live(pending) && pending.phase==='opening' && !pending.busy) {
      const j=pending, url=parse(s.url);
      if (s.tab.id!==j.id && !!s.tab.incognito===j.incognito && url?.path===j.path && url.docNo===j.docNo &&
          (s.tab.openerTabId===j.id || (s.tab.openerTabId==null && m.sameOpener===true)) &&
          (!j.tabs.has(s.tab.id) || !s.tab.url || s.tab.url==='about:blank'))
        return {ok:false,retryClaim:true};
    }
    if (m.type === 'GWS_START') return begin(m,s);
    const j=pending;
    if (!live(j)) return deny();
    if (m.type === 'GWS_END' && source(s,j) && m.nonce === j.nonce) { clear(j); return {ok:true}; }
    if (j.phase === 'spent' || j.busy || !qualified(s,j)) return deny();
    if (m.type === 'GWS_CLAIM') {
      if (j.trialOnly && m.acceptsTrial!==true) return stop(j,'changed');
      if (j.phase === 'opening') {
        if (s.tab.openerTabId !== j.id && (s.tab.openerTabId!=null || m.sameOpener !== true) && !j.reused?.has(s.tab.id)) return deny();
        j.popup=s.tab.id;
      } else if (j.phase !== 'working' || s.tab.id !== j.popup || !j.reloadable ||
          s.documentId === j.child || j.old?.has(s.documentId)) return deny();
      j.busy = true;
      try {
        if (!(await verify(j,'check'))?.ok || !live(j)) return stop(j,'changed');
        (j.old ||= new Set()).add(s.documentId);
        j.child=s.documentId;
        j.phase='working';
        j.reloadable=true;
        return {ok:true, docNo:j.docNo, plan:j.plan, prior:[...j.prior], nonce:j.nonce,
          startedAt:j.startedAt, sequence:j.sequence, ...mode(j)};
      } catch { return stop(j,'changed'); }
      finally { j.busy=false; }
    }
    if (s.tab.id !== j.popup || s.documentId !== j.child || j.phase !== 'working' ||
        j.nonce !== m.nonce || m.sequence !== j.sequence) return deny();
    if (m.type === 'GWS_ABORT') return stop(j,m.reason);
    if (m.type !== 'GWS_STEP' || !['department','person','move','reuse','mode','ready'].includes(m.phase) ||
        m.index !== j.prior.length || (j.path===review && m.phase !== 'ready') ||
        (m.phase==='ready' && m.index!==j.plan.targets.length)) return deny();
    if (m.trialOnly!==j.trialOnly) return stop(j,'changed');
    if (m.phase==='mode' && m.index!==j.plan.targets.length ||
        !['mode','ready'].includes(m.phase) && m.index>=j.plan.targets.length) return stop(j,'changed');
    const key=m.phase+'/'+m.index;
    if (['move','reuse','ready'].includes(m.phase) && j.used.has(key)) return stop(j,'duplicate');
    // 既有右欄只能在首次接手時登記。先逐人對照本案計畫，沿用和右移均不核發送出授權。
    const adopting=m.phase==='reuse';
    const choices=adopting?m.choices:m.phase==='move'?[m.choice]:[];
    if (adopting && (j.prior.length || !Array.isArray(choices) || !choices.length ||
        choices.length>j.plan.targets.length)) return stop(j,'prefilled');
    const accounts=new Set();
    const remaining=[...j.plan.targets];
    for(const selected of [...j.prior,...choices]){
      const choice=selected;
      const parsed=typeof choice==='string' && /^([^_\s]+)_(.+)$/.exec(choice) || (typeof choice==='string' && choice.trim() && [choice,choice,choice]);
      const pos=parsed ? remaining.findIndex(t=>t.unit.includes('_') ?
        t.unit.split('_')[0].toLowerCase()===parsed[1].toLowerCase() : t.unit===parsed[2]) : -1;
      if (pos<0 || accounts.has(parsed[1].toLowerCase()))
        return stop(j,adopting?'prefilled':'person');
      remaining.splice(pos,1);
      accounts.add(parsed[1].toLowerCase());
    }
    j.busy=true;
    j.used.add(key);
    j.reloadable=false;
    try {
      const final=m.phase==='ready';
      const phase=final?(j.trialOnly?'trial':'commit'):'check';
      const auth=await verify(j,phase,final?{route:m.route,...mode(j)}:{});
      if (auth?.ok!==true || (final && auth.trialOnly!==j.trialOnly) || !live(j) || s.documentId!==j.child)
        return stop(j,'changed');
      if (choices.length) j.prior.push(...choices);
      if (final) j.phase='spent';
      else j.reloadable=true;
      if(final && j.trialOnly)clear(j);
      return {ok:true, sequence:++j.sequence, ...mode(j)};
    } catch { return stop(j,'changed'); }
    finally { j.busy=false; }
  }
  root.GW_NTPC_BROKER=Object.freeze({handle});
})(globalThis);
