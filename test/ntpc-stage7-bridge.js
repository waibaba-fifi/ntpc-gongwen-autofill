// node test/ntpc-stage7-bridge.js。只以虛構分頁和文件模擬 SPEED 唯讀預覽。
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = (file) => readFileSync(path.join(__dirname, '../extension', file), 'utf8');
const host = 'https://doc2-4.ntpc.gov.tw';
const list = host + '/NTPC_SOD20/OD40/OD4000040_2.ASPX';
const shell = host + '/ntpc_sod20/OdMainFrame.aspx';
const editor = host + '/SPEED30/SUPERDESK/SUPERDESK/Editor';
const extId = 'a'.repeat(32);
const sample = '1159900001';
const different = String(Number(sample) + 1);
const request = () => ({ type: 'NTPC_VIEW_EDITOR', nonce: randomUUID(), docNo: sample, due: '待核對' });
const waiting = () => {
  let release;
  const until = new Promise((resolve) => { release = resolve; });
  return { until, release };
};

function worker(t, missing = false) {
  const listeners = new Map(), timers = new Set(), violations = [];
  const events = (name) => ({
    addListener(fn) { assert.ok(!listeners.has(name)); listeners.set(name, fn); },
    removeListener(fn) { assert.equal(fn, listeners.get(name)); listeners.delete(name); },
  });
  const forbidden = (name) => () => { violations.push(name); throw Error('禁止執行'); };
  const w = {
    now: 2000000, pages: [{ id: 7, url: editor }], queries: 0, calls: [], target: randomUUID(),
    source: { id: extId, tab: { id: 5, url: shell }, origin: host, url: list, documentId: randomUUID(), frameId: 2 },
    identify: (id) => ({ ok: true, targetId: id === 7 ? w.target : randomUUID(), docNo: id === 7 ? sample : different }),
    current: () => ({ ok: true }),
    show: () => ({ ok: true, message: '已顯示唯讀預覽' }),
    dispatch(message, source, reply) {
      return listeners.get('message')(structuredClone(message), structuredClone(source), (r) => reply(structuredClone(r)));
    },
    send(message = request(), source = w.source) {
      return new Promise((reply) => { if (!w.dispatch(message, source, reply)) reply(null); });
    },
    emit(name, ...args) { listeners.get(name)?.(...args); },
    expire() { for (const fn of timers) fn(); },
    shows() { return w.calls.filter((c) => c.type === 'NTPC_SHOW').length; },
  };
  const ctx = vm.createContext({
    URL, Date: { now: () => w.now },
    setTimeout(fn, delay) { assert.ok([180000,1500].includes(delay)); timers.add(fn); return fn; },
    clearTimeout(fn) { timers.delete(fn); },
    importScripts(name) {
      if (missing) throw Error('模擬缺少版本設定');
      vm.runInContext(read(name), ctx);
    },
    fetch: forbidden('fetch'), indexedDB: { open: forbidden('db') },
    console: { log: forbidden('log'), warn: forbidden('warn'), error: forbidden('error') },
    chrome: {
      action: { onClicked: events('click') },
      runtime: { id: extId, onInstalled: events('install'), onStartup: events('start'), onMessage: events('message'),
        connectNative: forbidden('native'), openOptionsPage: forbidden('options') },
      storage: { local: { get: forbidden('read'), set: forbidden('write'), remove: forbidden('remove') } },
      debugger: { attach: forbidden('debugger') }, downloads: { download: forbidden('download') },
      tabs: {
        onUpdated: events('updated'), onRemoved: events('removed'),
        create: forbidden('new'), remove: forbidden('close'), update: forbidden('activate'), reload: forbidden('reload'),
        async query(filter) {
          w.queries++;
          if (JSON.stringify(filter) !== JSON.stringify({ url: [editor, editor + '?*', editor+'#*'] })) forbidden('query')();
          return structuredClone(w.pages);
        },
        async sendMessage(id, msg, options) {
          // 測試紀錄只留路由及欄名，不留文號、限辦日或任何正文。
          w.calls.push({ id, type: msg.type, fields: Object.keys(msg).sort(), options: structuredClone(options) });
          if (msg.type === 'NTPC_IDENTIFY') return w.identify(id, msg);
          if (msg.type === 'NTPC_SOURCE_CURRENT') return w.current(msg);
          if (msg.type === 'NTPC_SHOW') return w.show(msg);
          return forbidden('unknown')();
        },
      },
    },
  });
  vm.runInContext(read('background.js'), ctx);
  t.after(() => {
    assert.deepEqual(violations, []);
    assert.equal(timers.size, 0);
    assert.ok(!listeners.has('updated') && !listeners.has('removed'));
  });
  return w;
}

test('多個視窗只識別一次，唯一相符且來源文件仍有效才顯示，不向其他視窗揭露選案', async (t) => {
  const w = worker(t), m = request();
  w.pages = [{ id: 6, url: editor }, { id: 7, url: editor + '?demo=1' }, { id: 8, url: editor }];
  m.due = '115/12/31 14:00';
  let checked = false;
  const initial = w.now;
  w.current = (msg) => { w.now += 100; return { ok: msg.nonce === m.nonce }; };
  w.show = (msg) => {
    checked = msg.docNo === sample && msg.due === m.due && msg.nonce === m.nonce &&
      msg.startedAt === initial && msg.targetId === w.target;
    return { ok: true, message: '已在原視窗預覽' };
  };
  assert.deepEqual(await w.send(m), { ok: true, message: '已在原視窗預覽' });
  assert.ok(checked);
  assert.deepEqual(w.calls, [
    ...[6, 7, 8].map((id) => ({ id, type: 'NTPC_IDENTIFY', fields: ['nonce', 'type'], options: { frameId: 0 } })),
    { id: 5, type: 'NTPC_SOURCE_CURRENT', fields: ['nonce', 'type'], options: { documentId: w.source.documentId } },
    { id: 7, type: 'NTPC_SHOW', fields: ['docNo', 'due', 'nonce', 'startedAt', 'targetId', 'type'], options: { frameId: 0 } },
  ]);
  assert.equal(w.queries, 1);
  assert.equal((await w.send(m)).ok, false);
  assert.equal(w.shows(), 1);
});

test('直接開啟的承辦清單也可交接，日期無效改待核對', async (t) => {
  const w = worker(t);
  w.source.frameId = 0;
  w.source.tab.url = w.source.url = list + '?demo=1';
  for(const due of ['',null,'115/2/29','示範文字'])assert.equal((await w.send({...request(),due})).ok,true);
  for (const due of ['待核對', '115/1/1', '113-02-29', '2024/02/29 00:00:00', '2025-12-30 23:59']) {
    assert.equal((await w.send({ ...request(), due })).ok, true);
  }
});

test('拒絕額外內容、欄位錯誤及假冒來源，完全不列舉視窗', async (t) => {
  const w = worker(t);
  for (const edit of [
    { nonce: 'bad' }, { docNo: Number(sample) }, { docNo: sample.slice(1) }, { docNo: sample + ' ' },
    { body: '' }, { opinion: '' }, { action: 'sign' }, { targetId: randomUUID() },
  ]) assert.equal((await w.send({ ...request(), ...edit })).ok, false);
  for (const edit of [
    { id: 'different' }, { frameId: 0 }, { frameId: -1 }, { documentId: '' }, { documentLifecycle: 'cached' },
    { origin: 'null' }, { url: list.replace('0040', '0080') }, { url: editor }, { url: list + '.backup' },
    { tab: { id: 5, url: list } }, { tab: { id: 5, url: shell, pendingUrl: editor } },
  ]) assert.equal((await w.send(request(), { ...w.source, ...edit })).ok, false);
  assert.equal(w.queries, 0);
});

test('只有正式 SPEED 頁面可參與，無相符或相符分頁尚在載入時不猜測', async (t) => {
  const w = worker(t);
  const pages = [
    { id: 1, url: editor + 'Extra' }, { id: 2, url: editor.replace('https:', 'http:') },
    { id: 3, url: editor.replace('gov.tw', 'gov.tw.example.invalid') },
    { id: 6, url: editor, incognito: true },
  ];
  for (const candidate of [[], pages, [{ id: 7, url: editor, pendingUrl: list }],
    [{ id: 7, url: editor, discarded: true }], [{ id: 7, url: editor, status: 'loading' }]]) {
    w.pages = candidate;
    assert.equal((await w.send()).ok, false);
  }
  assert.equal(w.calls.length, 0);
  w.pages = [...pages, { id: 7, url: editor }];
  assert.ok((await w.send()).ok);
  assert.deepEqual(w.calls.map((x) => x.id), [7, 5, 7]);
});

test('同案可用時略過其他失聯或不完整的視窗，無匹配時不顯示', async (t) => {
  const w = worker(t);
  w.pages.push({ id: 8, url: editor });
  const good = w.identify;
  for (const other of [
    { ok: false }, undefined, { ...good(8), docNo: '?' }, { ...good(8), body: '' },
    { ...good(8), targetId: 'bad' },
  ]) {
    w.identify = (id) => id === 8 ? other : good(id);
    assert.equal((await w.send()).ok, true);
  }
  w.calls.length=0;
  w.identify = () => good(8);
  assert.equal((await w.send()).ok, false);
  w.identify = () => { throw Error('模擬沒有接收端'); };
  assert.equal((await w.send()).ok, false);
  assert.ok(w.calls.every((call) => call.type === 'NTPC_IDENTIFY'));
});

test('同案使用最近分頁，其他分頁新增不中斷',async t=>{
  const w=worker(t);
  w.pages.push({id:8,url:editor,lastAccessed:71});
  const result=w.identify(7);
  w.identify=()=>result;
  w.current=()=>{w.pages.push({id:9,url:editor});return {ok:true};};
  assert.equal((await w.send()).ok,true);
  assert.equal(w.calls.at(-1).id,8);
});
test('來源換案、來源失效或切頁停止', async (t) => {
  const w = worker(t);
  for (const current of [
    () => ({ ok: false }),
    () => { w.emit('updated', 5, { url: list }); return { ok: true }; },
    () => { w.emit('removed', 7); return { ok: true }; },
  ]) {
    w.pages = [{ id: 7, url: editor }];
    w.current = current;
    assert.equal((await w.send()).ok, false);
  }
  assert.equal(w.shows(), 0);
});

test('時鐘倒退仍可開啟一次，三分鐘到期不可重試', async (t) => {
  for (const age of [179999, 180000, 1, -1]) {
    const w = worker(t), m = request();
    const start = w.now;
    w.identify = () => { w.now += 10; return { ok: true, docNo: sample, targetId: w.target }; };
    w.current = () => { w.now = start + age; return { ok: true }; };
    assert.equal((await w.send(m)).ok, age < 180000);
    assert.equal((await w.send(m)).ok, false);
    assert.equal(w.shows(), age < 180000 ? 1 : 0);
  }
});

test('重複點按、背景計時逾時及晚到的識別結果不重啟交接', async (t) => {
  const w = worker(t);
  const hold = waiting(), reached = waiting(), m = request();
  const identify = w.identify;
  w.identify = async (id) => { reached.release(); await hold.until; return identify(id); };
  const first = w.send(m);
  await reached.until;
  assert.equal((await w.send(m)).ok, false);
  assert.equal((await w.send()).ok, false);
  w.expire();
  assert.equal((await first).ok, false);
  hold.release();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(w.shows(), 0);
  assert.equal((await w.send(m)).ok, false);
  assert.ok((await w.send()).ok);
  assert.equal(w.shows(), 1);
});

test('不透出文號、內文或例外文字，回傳正常的唯讀預覽結果', async (t) => {
  const w = worker(t);
  for (const show of [
    () => ({ ok: true, message: sample }), () => ({ ok: true, message: '示範', body: '不應傳遞' }),
    () => { throw Error('不應傳遞'); }, () => ({ ok: true }),
    () => { w.now += 180000; return { ok: true, message: '結果已逾時' }; },
  ]) {
    w.show = show;
    const reply = await w.send();
    assert.equal(reply.ok, false);
    assert.ok(!reply.message.includes(sample) && !reply.message.includes('不應傳遞'));
  }
  const expected = { ok: false, message: '視窗已切換，請重新核對。' };
  w.show = () => expected;
  assert.deepEqual(await w.send(), expected);
});

test('所有寫入、提交、憑證和反向模擬訊息均同步拒絕，設定缺失時關閉交接', (t) => {
  for (const missing of [false, true]) {
    const w = worker(t, missing);
    for (const type of ['NTPC_IDENTIFY', 'NTPC_SHOW', 'NTPC_SOURCE_CURRENT', 'NTPC_WRITE_EDITOR', 'NTPC_SIGN',
      'NTPC_PIN', 'NTPC_PUBLISH', 'GW_TRUSTED_CLICK', 'UNKNOWN', ...(missing ? ['NTPC_VIEW_EDITOR'] : [])]) {
      let reply;
      const keep = w.dispatch({ ...request(), type }, w.source, (r) => { reply = r; });
      assert.equal(keep, false);
      assert.equal(reply.code, 'STAGE_DISABLED');
    }
    assert.equal(w.queries, 0);
  }
});

test('SPEED 錨點、子框架重整與無關回覆欄不中斷已匹配交接',async t=>{
  const w=worker(t);w.pages[0].url+='#';
  w.current=()=>{w.emit('updated',7,{status:'loading'});return {ok:true,extra:1};};
  assert.equal((await w.send()).ok,true);
});
