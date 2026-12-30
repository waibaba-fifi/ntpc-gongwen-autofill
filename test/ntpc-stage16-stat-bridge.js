// 載入實際背景腳本和統計模組。Chrome 訊息、頁面與本機統計一律使用離線替身。
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const read = name => readFileSync(join(__dirname, '../extension', name), 'utf8');
const extensionId = 'a'.repeat(32);
const origin = 'https://doc2-4.ntpc.gov.tw';
const frame = origin + '/ntpc_sod20/OdMainFrame.aspx';
const clerk = origin + '/NTPC_SOD20/OD40/OD4000040_2.ASPX';
const manager = origin + '/NTPC_SOD20/OD40/OD4000080_2.ASPX';
const editor = origin + '/SPEED30/SUPERDESK/SUPERDESK/Editor';
const school = 'https://www.chshs.ntpc.edu.tw/platform/home.php#mobilercgptmt';
const sender = (url, frameId = 0, top = frameId ? frame : url) => ({
  id: extensionId, url, origin: new URL(url).origin, frameId, documentId: randomUUID(),
  documentLifecycle: 'active', tab: { id: url === school ? 12 : 7, url: top },
});
const newEditorKinds=['submit','consult','finish','review','decide','gmail'];
const zero = { month: '2026-12', sign: 0, archive: 0, save: 0, post: 0, email: 0 };
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture(t, omitStats = false) {
  const f = { reads: [], writes: [], denied: [], data: { ...zero }, now: new Date(2026, 11, 22).getTime() };
  const block = () => { f.denied.push('禁止外部操作'); throw Error(); };
  const idle = { addListener() {} };
  const tabs = { query: block, sendMessage: block, create: block };
  const chrome = {
    permissions:{contains:async()=>true},
    action: { onClicked: idle }, tabs,
    runtime: {
      id: extensionId, onInstalled: idle, onStartup: idle, openOptionsPage: block,
      onMessage: { addListener(fn) { assert.equal(f.listener, undefined); f.listener = fn; } },
    },
    storage: { local: {
      async get(key) {
        if(key==='gwConfig')return {gwConfig:{createUrl:school}};
        f.reads.push(key);
        if (f.failRead) throw Error();
        return { gwStats: structuredClone(f.data) };
      },
      async set(obj) {
        if (f.failWrite) throw Error();
        f.writes.push(structuredClone(obj));
        f.data = structuredClone(obj.gwStats);
      },
      remove: block,
    } },
  };
  const ctx = vm.createContext({
    chrome, URL, fetch: block, indexedDB: { open: block },
    Date: class extends Date {
      constructor() { super(f.now); }
      static now() { return f.now; }
    },
    setTimeout() { return 1; }, clearTimeout() {},
    importScripts(name) {
      if (omitStats && name === 'ntpc-stats.js') throw Error('模擬統計未載入');
      vm.runInContext(read(name), ctx, { filename: name });
    },
  });
  vm.runInContext(read(JSON.parse(read('manifest.json')).background.service_worker), ctx);
  f.send = (msg, from) => new Promise(resolve => {
    const waiting = f.listener(structuredClone(msg), structuredClone(from), reply => resolve(structuredClone(reply)));
    if (!waiting) resolve(null);
  });
  f.count = (from, kind) => f.send({ type: 'NTPC_STAT', kind }, from);
  f.tabs = tabs;
  t.after(() => {
    assert.deepEqual(f.denied, []);
    assert.ok(f.reads.every(key => key === 'gwStats'));
    for (const change of f.writes) {
      assert.deepEqual(Object.keys(change), ['gwStats']);
      assert.deepEqual(Object.keys(change.gwStats).filter(k=>k!=='history' && !newEditorKinds.includes(k)).sort(), Object.keys(zero).sort());
      assert.match(change.gwStats.month, /^\d{4}-\d{2}$/);
      for (const [key, value] of Object.entries(change.gwStats)) {
        if (key !== 'month' && key !== 'history') assert.ok(Number.isSafeInteger(value) && value >= 0);
      }
    }
  });
  return f;
}

test('承辦清單、主管清單、SPEED 與校網各自僅可回報指定操作，子框架須配對入口', async t => {
  const f = fixture(t);
  const clerkKinds = ['archive', 'email', 'reset'];
  for (const [from, allowed] of [
    [sender(clerk), clerkKinds], [sender(clerk + '?demo=1', 3), clerkKinds],
    [sender(manager), ['reset']], [sender(manager, 4), ['reset']],
    [sender(editor + '?demo=1'), ['sign', 'email', 'save',...newEditorKinds]], [sender(editor, 1), []],
    [sender(frame), []], [sender(school), []], [sender(clerk, 0, frame), []],
    [sender(manager, 1, clerk), []], [sender(clerk, 2, manager), []], [sender(editor, 0, clerk), []],
  ]) {
    for (const kind of ['sign', 'archive', 'save', 'post', 'email', 'reset',...newEditorKinds]) {
      const before = f.writes.length;
      assert.deepEqual(await f.count(from, kind), { ok: allowed.includes(kind) });
      assert.equal(f.writes.length, before + Number(allowed.includes(kind)));
    }
  }
});

test('同一原函網址僅變更片段仍計次',async t=>{
  const f=fixture(t);
  assert.equal((await f.count({...sender(editor),url:editor+'#other'},'sign')).ok,true);
});

test('來源錯誤、分頁失效、主機或路徑不符均拒絕，不讀寫統計', async t => {
  const f = fixture(t);
  const source = sender(editor);
  for (const fields of [
    { id: 'b'.repeat(32) }, { id: undefined }, { tab: undefined }, { frameId: -1 }, { frameId: 0.5 },
    { documentId: '  ' }, { documentLifecycle: 'cached' }, { documentLifecycle: 'prerender' },
    { origin: 'https://example.invalid' }, { url: editor + '/other' },
    { url: editor.replace('https:', 'http:') }, { url: editor.replace('doc2-4.ntpc.gov.tw', 'example.invalid') },
    { url: 'not-a-url' }, { url: undefined },
  ]) assert.deepEqual(await f.count({ ...source, ...fields }, 'sign'), { ok: false });
  for (const change of [
    { id: -1 }, { id: '7' }, { url: editor + '/other' }, { frozen: true }, { discarded: true }, { pendingUrl: clerk },
  ]) assert.deepEqual(await f.count({ ...source, tab: { ...source.tab, ...change } }, 'sign'), { ok: false });
  assert.deepEqual(f.reads, []);
  assert.deepEqual(f.writes, []);
});

test('只接受操作名稱，拒絕夾帶文號、主旨、附件或指定數字，不准藉訊息累計試填', async t => {
  const f = fixture(t);
  for (const extra of [
    { docNo: '1159900001' }, { subject: '虛構主旨' }, { files: [] }, { count: 20 }, { month: '2026-12' },
  ]) assert.deepEqual(await f.send({ type: 'NTPC_STAT', kind: 'email', ...extra }, sender(clerk)), { ok: false });
  assert.deepEqual(await f.send({ type: 'NTPC_STAT' }, sender(clerk)), { ok: false });
  for (const kind of ['constructor', '__proto__', 'post', 'email ', ['email'], { kind: 'email' }, null]) {
    assert.deepEqual(await f.count(sender(clerk), kind), { ok: false });
  }
  assert.deepEqual(f.reads, []);
  assert.deepEqual(f.writes, []);
});

test('併發回報保持次序，舊資料多餘欄位不存回，跨月保留前月分類次數', async t => {
  const f = fixture(t);
  f.data = { ...zero, archive: 1, extra: '測試資料' };
  const results = await Promise.all([
    f.count(sender(editor), 'sign'), f.count(sender(clerk, 2), 'archive'), f.count(sender(editor), 'save'),
    f.count(sender(clerk), 'email'), f.count(sender(editor), 'email'),
  ]);
  assert.ok(results.every(r => r.ok));
  assert.deepEqual(f.data, { ...zero, sign: 1, archive: 2, save: 1, email: 2 });
  assert.deepEqual(await f.count(sender(manager, 3), 'reset'), { ok: true });
  assert.deepEqual(f.data, zero);
  await f.count(sender(editor), 'save');
  f.now = new Date(2027, 0, 1).getTime();
  await f.count(sender(clerk), 'email');
  assert.deepEqual(f.data, { ...zero, month: '2027-01', email: 1, history:{'2026-12':{save:1,sign:0,email:0,archive:0,post:0}} });
  assert.equal(f.writes.length, 8);
});

test('未載入統計或本機讀寫失敗如實回覆，後續操作仍能計次', async t => {
  const missing = fixture(t, true);
  assert.deepEqual(await missing.count(sender(editor), 'save'), { ok: false });
  assert.equal(missing.writes.length, 0);
  const f = fixture(t);
  f.failRead = true;
  assert.deepEqual(await f.count(sender(editor), 'save'), { ok: false });
  f.failRead = false;
  f.failWrite = true;
  assert.deepEqual(await f.count(sender(editor), 'save'), { ok: false });
  f.failWrite = false;
  assert.deepEqual(await f.count(sender(editor), 'save'), { ok: true });
  assert.deepEqual(f.writes, [{ gwStats: { ...zero, save: 1 } }]);
});

test('試填只在同一校網文件讀回核銷且成功後計一次，缺核銷、失敗和重送都不計', async t => {
  const f = fixture(t), list = sender(clerk, 2), target = sender(school), targetId = randomUUID();
  f.tabs.query = async () => [target.tab];
  let mode;
  f.tabs.sendMessage = async (id, msg) => {
    if (id === list.tab.id && msg.type === 'NTPC_CURRENT') return { ok: true };
    if (id === target.tab.id && msg.type === 'NTPC_PROBE') return { ok: true, targetId };
    if (id === target.tab.id && msg.type === 'NTPC_FILL') {
      const verify = consume => f.send({ type: 'NTPC_VERIFY', targetId, nonce: msg.nonce, consume }, target);
      if (!(await verify(false)).ok || (mode !== '未核銷' && !(await verify(true)).ok)) return { ok: false };
      return { ok: mode !== '失敗', message: '虛構回覆' };
    }
    throw Error('非預期流程');
  };
  for (mode of ['未核銷', '失敗', '成功']) {
    const msg = { type: 'NTPC_PREVIEW', nonce: randomUUID(),
      notice: { title: '試填標題', body: '示範內文', code: '159', mode: 'html' } };
    assert.equal((await f.send(msg, list)).ok, mode === '成功');
    assert.equal((await f.send(msg, list)).ok, false);
    await tick();
    assert.equal(f.writes.length, Number(mode === '成功'));
  }
  assert.deepEqual(f.writes, [{ gwStats: { ...zero, post: 1 } }]);
});
