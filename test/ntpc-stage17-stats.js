// 離線執行背景與清單腳本。儲存、分頁通知、時鐘及剪貼簿均使用記憶體替身。
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const { JSDOM, VirtualConsole } = require('jsdom');
const source = readFileSync(join(__dirname, '../extension/ntpc-stats.js'), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));
const initial = { month: '2026-12', sign: 0, archive: 0, post: 0, email: 0, save: 0 };
const kinds = ['sign', 'archive', 'post', 'email', 'save'];

function worker(data = initial) {
  const f = { data: structuredClone(data), writes: [], listeners: new Set(), now: new Date(2026, 11, 22) };
  f.Date = class extends Date { constructor(...args) { super(...(args.length ? args : [f.now.getTime()])); } };
  f.sync = (value, area = 'local') => {
    if (area === 'local') f.data = structuredClone(value);
    for (const update of f.listeners) update({ gwStats: { newValue: structuredClone(value) } }, area);
  };
  f.storage = {
    onChanged: {
      addListener: fn => f.listeners.add(fn),
      removeListener: fn => f.listeners.delete(fn),
    },
    local: {
      async get(key) {
        assert.equal(key, 'gwStats');
        if (f.failRead) throw Error();
        return { gwStats: structuredClone(f.data) };
      },
      async set(change) {
        await flush(); // 放大未序列化讀寫時的競爭。
        if (f.failWrite) throw Error();
        f.writes.push(structuredClone(change));
        f.sync(change.gwStats);
      },
    },
  };
  const context = vm.createContext({ chrome: { storage: f.storage }, Date: f.Date });
  vm.runInContext(source, context);
  f.bump = context.GW_NTPC_STATS.bump;
  return f;
}

async function fixture(t, data) {
  const f = worker(data);
  const errors = [], vc = new VirtualConsole();
  vc.on('jsdomError', err => errors.push(err.message));
  const dom = new JSDOM('<form><div class="gw-ntpc-tools"></div></form>', {
    runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc,
  });
  const w = f.w = dom.window, doc = f.doc = w.document, proto = w.HTMLElement.prototype;
  const clicks = new WeakMap(), shadows = new WeakMap();
  const { addEventListener, attachShadow } = proto;
  proto.addEventListener = function (type, fn, ...rest) {
    if (type === 'click') clicks.set(this, fn);
    return addEventListener.call(this, type, fn, ...rest);
  };
  proto.attachShadow = function (options) {
    const shadow = attachShadow.call(this, options);
    shadows.set(this, shadow);
    return shadow;
  };
  w.Date = f.Date;
  f.messages = [];
  f.copied = [];
  f.confirms = 0;
  const forbid = () => errors.push('不應連網、直接寫入或提交表單');
  w.fetch = w.open = w.XMLHttpRequest = w.HTMLFormElement.prototype.submit = forbid;
  doc.addEventListener('submit', e => { e.preventDefault(); forbid(); });
  w.confirm = () => { f.confirms++; return f.approve; };
  Object.defineProperty(w.navigator, 'clipboard', { value: { async writeText(text) { f.copied.push(text); } } });
  w.chrome = {
    storage: { ...f.storage, local: { get: f.storage.local.get, set: forbid } },
    runtime: { id: 'offline', async sendMessage(message) {
      f.messages.push(structuredClone(message));
      if (f.failSend) throw Error();
      return f.bump(message.kind);
    } },
  };
  w.eval(source);
  f.api = w.GW_NTPC_STATS;
  f.tools = doc.querySelector('.gw-ntpc-tools');
  f.mount = () => { f.ui = f.api.mount(doc, f.tools); };
  f.pill = () => f.tools.querySelector('.gw-stat-pill');
  f.press = button => clicks.get(button).call(button, { isTrusted: true, preventDefault() {}, stopPropagation() {} });
  f.open = async () => {
    f.press(f.pill());
    await flush();
    const host = doc.querySelector('.gw-ntpc-stats');
    assert.equal(host.shadowRoot, null);
    f.detail = shadows.get(host).querySelector('dialog[open]');
    f.button = text => [...f.detail.querySelectorAll('button')].find(el => el.textContent === text);
  };
  t.after(() => {
    f.ui.destroy();
    assert.equal(f.listeners.size, 0);
    w.close();
    assert.deepEqual(errors, []);
  });
  f.mount();
  await flush();
  return f;
}

test('背景序列化跨分頁計次及重設，儲存只有本月與分類次數', async () => {
  const f = worker({ ...initial, extra: '其他資料' });
  const jobs = Array.from({ length: 50 }, (_, i) => f.bump(kinds[i % kinds.length]));
  const results = await Promise.all(jobs);
  assert.ok(results.every(r => r.ok));
  assert.deepEqual(f.data, { ...initial, sign: 10, archive: 10, post: 10, email: 10, save: 10 });
  assert.ok(f.writes.every(change => Object.keys(change).join() === 'gwStats' &&
    Object.keys(change.gwStats).sort().join() === Object.keys(initial).sort().join()));
  await Promise.all([f.bump('sign'), f.bump('reset'), f.bump('post')]);
  assert.deepEqual(f.data, { ...initial, post: 1 });
});

test('資料跨月或毀損不累加錯誤，儲存失敗不中斷後續工作', async () => {
  const f = worker({ ...initial, sign: -1, archive: 2.5, save: '2', post: [], email: Infinity });
  assert.equal((await f.bump('sign')).ok, true);
  assert.deepEqual(f.data, { ...initial, sign: 1 });
  f.failRead = true;
  assert.equal((await f.bump('save')).ok, false);
  f.failRead = false;
  f.failWrite = true;
  assert.equal((await f.bump('save')).ok, false);
  f.failWrite = false;
  f.now = new Date(2027, 0, 1);
  await f.bump('archive');
  assert.deepEqual(f.data, { ...initial, month: '2027-01', archive: 1, history:{'2026-12':{sign:1,archive:0,post:0,save:0,email:0}} });
  assert.equal(f.writes.length, 2);
});

test('清單只傳操作代碼，拒絕物件、任意欄名、頁面直接寫入及失效連線', async t => {
  const f = await fixture(t);
  for (const value of [null, 'month', 'constructor', '__proto__', 'publish', ['save'], { kind: 'post' }]) {
    assert.equal((await f.api.record(value)).ok, false);
    assert.equal((await f.bump(value)).ok, false);
  }
  assert.equal((await f.api.bump('sign')).ok, false);
  assert.deepEqual(f.messages, []);
  assert.deepEqual(f.writes, []);
  for (const kind of kinds) assert.equal((await f.api.record(kind)).ok, true);
  assert.deepEqual(f.messages, kinds.map(kind => ({ type: 'NTPC_STAT', kind })));
  f.failSend = true;
  assert.equal((await f.api.record('post')).ok, false);
  delete f.w.chrome.runtime.id;
  assert.equal((await f.api.record('save')).ok, false);
  assert.equal(f.messages.length, 6);
  assert.equal(f.writes.length, 5);
});

test('原版估算權重、明細、複製小報告及歸零，未把試填和複製算成發布或寄件', async t => {
  const f = await fixture(t);
  const expected = [2, 3.5, 8.5, 10.5, 11.5];
  for (const [i, kind] of kinds.entries()) {
    await f.bump(kind);
    assert.equal(f.pill().textContent, '本月估計省下 ' + expected[i] + ' 分鐘');
  }
  f.pill().click();
  assert.equal(f.doc.querySelector('.gw-ntpc-stats'), null);
  await f.open();
  assert.equal(f.detail.querySelectorAll('tbody tr').length, 14);
  assert.match(f.detail.textContent, /不代表已發布或寄信/);
  assert.equal(f.confirms, 0);
  await f.press(f.button('複製小報告'));
  assert.match(f.copied[0], /校網試填成功 1 次/);
  assert.match(f.copied[0], /複製 Email 草稿 1 次/);
  assert.match(f.copied[0], /本機檔案讀回核對 1 次/);
  assert.equal(f.messages.length, 0);
  const reset = f.button('歸零');
  reset.click();
  assert.equal(f.confirms, 0);
  await f.press(reset);
  assert.equal(f.confirms, 1);
  assert.equal(f.messages.length, 0);
  f.approve = true;
  await Promise.all([f.press(reset), f.press(reset)]);
  assert.deepEqual(f.messages, [{ type: 'NTPC_STAT', kind: 'reset' }]);
  assert.deepEqual(f.data, initial);
  assert.equal(reset.disabled, true);
  assert.match(f.pill().textContent, /估計省下 0 分鐘/);
  f.press(f.button('關閉'));
  assert.equal(f.doc.activeElement, f.pill());
});

test('讀取延遲時保留其他分頁的最新計數，跨月暫不寫入，重掛或離頁不留下聽眾', async t => {
  const f = await fixture(t, { ...initial, sign: 2 });
  const get = f.w.chrome.storage.local.get;
  let done;
  f.w.chrome.storage.local.get = () => new Promise(resolve => { done = resolve; });
  const pending = f.ui.refresh();
  f.sync({ ...initial, save: 6 });
  f.sync({ ...initial, save: 7 }, 'sync');
  done({ gwStats: initial });
  await pending;
  assert.match(f.pill().textContent, /6 分鐘/);
  f.w.chrome.storage.local.get = get;
  f.now = new Date(2027, 0, 1);
  await f.ui.refresh();
  assert.match(f.pill().textContent, /0 分鐘/);
  assert.equal(f.writes.length, 0);
  f.mount();
  assert.equal(f.listeners.size, 1);
  assert.equal(f.tools.querySelectorAll('.gw-stat-pill').length, 1);
  await f.open();
  f.detail.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'Escape' }));
  assert.equal(f.doc.querySelector('.gw-ntpc-stats'), null);
  f.w.dispatchEvent(new f.w.PageTransitionEvent('pagehide', { persisted: false }));
  assert.equal(f.listeners.size, 0);
  assert.equal(f.pill(), null);
});

test('統計讀取或重設失敗不冒稱歸零，不影響其他操作', async t => {
  const f = await fixture(t, { ...initial, save: 1 });
  await f.open();
  f.failSend = f.approve = true;
  await f.press(f.button('歸零'));
  assert.match(f.detail.textContent, /未能確認/);
  assert.match(f.pill().textContent, /1 分鐘/);
  f.failRead = true;
  await f.ui.refresh();
  assert.match(f.pill().textContent, /讀取失敗/);
  assert.equal(f.button('歸零').disabled, true);
  assert.equal(f.button('複製小報告').disabled, true);
  assert.equal(f.writes.length, 0);
});

test('三個期間使用同一份紀錄，歸零只扣本月，保留前月及去年', async t=>{
  const f=await fixture(t,{...initial,sign:1});
  f.now=new Date(2027,0,1);
  await f.bump('gmail');
  f.now=new Date(2027,1,1);
  await f.bump('files');
  await f.open();
  const summary=()=>f.detail.querySelector('strong').textContent;
  assert.equal(summary(),'估計省下 2 分鐘');
  await f.press(f.button('今年'));
  assert.equal(summary(),'估計省下 5 分鐘');
  assert.ok(f.button('歸零').hidden);
  await f.press(f.button('累計'));
  assert.equal(summary(),'估計省下 7 分鐘');
  await f.press(f.button('複製小報告'));
  assert.match(f.copied[0],/舊版簽辦 1 次/);
  await f.press(f.button('本月'));
  f.approve=true;
  await f.press(f.button('歸零'));
  assert.equal(summary(),'估計省下 0 分鐘');
  await f.press(f.button('累計'));
  assert.equal(summary(),'估計省下 5 分鐘');
});

test('11 項估時及同案自動讀取去重，手動批次逐件累加',async t=>{
  const f=await fixture(t);
  for(const k of ['submit','consult','finish','review','decide','archive','files','gmail','post'])await f.bump(k);
  for(const k of ['decisionRead','consultRead'])await Promise.all([f.bump(k,'1159900001'),f.bump(k,'1159900001')]);
  assert.equal(f.data.decisionRead,1);
  assert.equal(f.data.consultRead,1);
  assert.ok(!JSON.stringify(f.data).includes('1159900001'));
  await f.open();
  assert.equal(f.detail.querySelector('strong').textContent,'估計省下 20.5 分鐘');
  assert.equal(f.detail.querySelectorAll('tbody tr:not([hidden])').length,11);
  await Promise.all(Array.from({length:40},()=>f.bump('review')));
  assert.equal(f.detail.querySelector('strong').textContent,'估計省下 1 小時 0.5 分鐘');
});
