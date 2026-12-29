// node test/ntpc-stage6-bridge.js。全程在記憶體中模擬 service worker 與兩端訊息。
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = (name) => readFileSync(path.join(__dirname, '../extension', name), 'utf8');
const extId = 'a'.repeat(32);
const host = 'https://doc2-4.ntpc.gov.tw';
const list = host + '/NTPC_SOD20/OD40/OD4000040_2.ASPX';
const frame = host + '/ntpc_sod20/OdMainFrame.aspx';
const school = 'https://www.chshs.ntpc.edu.tw/platform/home.php';
const announcement = school + '#mobilercgptmt';
const sender = (tabId, tabUrl, frameId, url) => ({
  id: extId, tab: { id: tabId, url: tabUrl }, frameId, documentId: randomUUID(), url, origin: new URL(url).origin,
});
const preview = () => ({
  type: 'NTPC_PREVIEW', nonce: randomUUID(),
  notice: { title: '示範公告', body: '示範說明\n第二段', code: '155', mode: 'text' },
});
const wait = () => {
  let release;
  const until = new Promise((resolve) => { release = resolve; });
  return { until, release };
};

function worker(t, editionMissing = false) {
  const timers = new Set();
  const handlers = {};
  const forbidden = [];
  const unhandled = [];
  const on = (name) => ({ addListener(fn) { assert.ok(!handlers[name]); handlers[name] = fn; } });
  const block = (name) => () => { forbidden.push(name); throw new Error('試填不應存取此介面'); };
  const w = {
    now: 1000000, calls: [], targetId: randomUUID(),
    source: sender(7, frame, 4, list), target: sender(8, school, 0, school),
    pages: [{ id: 8, url: school }],
    probe: () => ({ ok: true, targetId: w.targetId }),
    current: () => ({ ok: true }),
    verify: (nonce, consume, from = w.target) => w.send({ type: 'NTPC_VERIFY', nonce, targetId: w.targetId, consume }, from),
    async fill({ nonce }) {
      if (!(await w.verify(nonce, false)).ok || !(await w.verify(nonce, true)).ok) {
        return { ok: false, message: '驗證未通過' };
      }
      return { ok: true, message: '已試填，尚未發布。' };
    },
    send(msg, from = w.source) {
      return new Promise((resolve) => {
        const keep = handlers.message(structuredClone(msg), structuredClone(from), (r) => resolve(structuredClone(r)));
        if (!keep) resolve(null);
      });
    },
    expire() { for (const fn of timers) fn(); },
  };
  const ctx = vm.createContext({
    URL, Date: class extends Date { static now(){return w.now;} },
    setTimeout(fn, ms) {
      if([150,250,500].includes(ms)){w.now+=ms;queueMicrotask(fn);return fn;}
      assert.equal(ms, 600000); timers.add(fn); return fn;
    },
    clearTimeout(fn) { timers.delete(fn); },
    fetch: block('fetch'), indexedDB: { open: block('indexedDB') },
    importScripts(name) {
      if (editionMissing) throw new Error('模擬設定未載入');
      vm.runInContext(read(name), ctx);
    },
    chrome: {
      permissions:{contains:async()=>true},
      action: { onClicked: on('action') },
      runtime: { id: extId, onInstalled: on('install'), onStartup: on('start'), onMessage: on('message'),
        connectNative: block('native'), openOptionsPage: block('options') },
      storage: { local: {
        async set(row) {
          if (Object.keys(row).join()!=='gwStats' ||
              Object.keys(row.gwStats).sort().join()!=='archive,email,month,post,save,sign' ||
              !/^\d{4}-\d\d$/.test(row.gwStats.month) ||
              !['archive','email','save','sign'].every(k=>row.gwStats[k]===0) ||
              row.gwStats.post!==1) block('write')();
        },
        async get(key) {if(key==='gwConfig')return {gwConfig:{createUrl:school}};if (key!=='gwStats') block('read')();return {};},
        remove: block('remove') } },
      downloads: { download: block('download') }, debugger: { attach: block('debugger') },
      tabs: {
        create: args=>w.create?w.create({...args}):block('createTab')(),
        update: (id,args)=>w.update?w.update(id,{...args}):block('updateTab')(),
        remove: block('closeTab'),
        async get(id){return w.get?.(id);},
        async query(filter) {
          w.calls.push({ filter: structuredClone(filter) });
          return structuredClone(filter.url.includes("index.php")?(w.logins||[]):w.pages);
        },
        async sendMessage(tab, msg, route) {
          w.calls.push(structuredClone({ tab, msg, route }));
          if (msg.type === 'NTPC_RPAGE_STATUS') return w.status?.(tab) || {occupied:false};
          if (msg.type === 'NTPC_PROBE') return w.probe(msg);
          if (msg.type === 'NTPC_CURRENT') return w.current(msg);
          if (msg.type === 'NTPC_FILL') return w.fill(msg);
          unhandled.push(msg.type);
        },
      },
    },
  });
  vm.runInContext(read('background.js'), ctx);
  w.browser=ctx.chrome;
  w.listener = handlers.message;
  w.sent = (type) => w.calls.filter((c) => c.msg?.type === type);
  t.after(() => {
    assert.deepEqual(forbidden, []);
    assert.deepEqual(unhandled, []);
    assert.equal(timers.size, 0);
  });
  return w;
}

test('先確認空白新稿，僅送一次公告，兩次驗證皆回到同一份來源文件', async (t) => {
  const w = worker(t);
  const msg = preview();
  assert.deepEqual(await w.send(msg), { ok: true, message: '已試填，尚未發布。' });
  const { nonce, notice } = msg;
  const check = { tab: 7, route: { documentId: w.source.documentId }, msg: { type: 'NTPC_CURRENT', nonce } };
  assert.deepEqual(w.calls.filter((c) => c.msg), [
    { tab: 8, route: { frameId: 0 }, msg: { type: 'NTPC_PROBE', nonce, code: notice.code } },
    check,
    { tab: 8, route: { frameId: 0 }, msg: { type: 'NTPC_FILL', nonce, notice, targetId: w.targetId, startedAt: w.now } },
    check, check,
  ]);
  assert.ok(w.calls.filter((c) => c.filter).every((c) => c.filter.url === school + '*'));
  assert.equal((await w.send(msg)).ok, false);
  assert.equal((await w.verify(nonce, true)).ok, false);
  assert.equal(w.sent('NTPC_FILL').length, 1);
});

test('唯一公告模組分頁與回傳驗證的文件、分頁網址均接受精確片段', async (t) => {
  const w = worker(t);
  w.pages[0].url = announcement;
  w.target = sender(8, announcement, 0, announcement);
  assert.equal((await w.send(preview())).ok, true);
  assert.equal(w.sent('NTPC_FILL').length, 1);
});

test('拒絕不符的後台片段及另開其他模組的第二分頁，不探查或交付內文', async (t) => {
  const w = worker(t);
  for (const urls of [[school + '#other'], [announcement + 'x'], [school + '#MOBILERCGPTMT'],
    [school, school + '#other'], [announcement, school + '#other'], [school, announcement]]) {
    w.pages = urls.map((url, i) => ({ id: 8 + i, url }));
    assert.equal((await w.send(preview())).ok, false);
  }
  assert.equal(w.sent('NTPC_PROBE').length, 0);
  assert.equal(w.sent('NTPC_FILL').length, 0);
});

test('即使查到唯一公告分頁，驗證來源文件或分頁為其他片段仍拒絕', async (t) => {
  for (const [tab, doc] of [[announcement, announcement + '/'], [school + '#other', announcement]]) {
    const w = worker(t);
    w.pages[0].url = announcement;
    w.target = sender(8, tab, 0, doc);
    assert.equal((await w.send(preview())).ok, false);
    assert.equal(w.sent('NTPC_FILL').length, 1);
  }
});

test('支援直接開啟承辦頁、查詢參數與九類公告，HTML 模式仍傳純文字', async (t) => {
  const w = worker(t);
  w.source = sender(7, list + '?demo=1', 0, list + '?demo=1');
  w.pages[0].url = w.target.url = w.target.tab.url = school + '?demo=2';
  for (const code of ['155', '157', '158', '159', '160', '161', '142', '163', '162']) {
    const m = preview();
    m.notice = { title: '文'.repeat(200), body: '字'.repeat(30000), mode: 'html', code };
    assert.ok((await w.send(m)).ok);
  }
  assert.equal(w.sent('NTPC_FILL').length, 9);
});

test('交接層不自行限制各校標題及內文長度，交由目標欄位處理',async t=>{
  const w=worker(t),m=preview();
  m.notice.title='題'.repeat(201);
  m.notice.body='文'.repeat(30001);
  assert.ok((await w.send(m)).ok);
  assert.equal(w.sent('NTPC_FILL').length,1);
});
test('拒絕錯誤來源、主管清單、其他框架及不合規欄位，不探查校網', async (t) => {
  const w = worker(t);
  for (const edit of [
    { id: 'other' }, { tab: {} }, { frameId: -1 }, { frameId: 0 }, { documentId: '' }, { documentLifecycle: 'cached' },
    { origin: 'null' }, { origin: 'https://other.example.invalid' },
    { url: list.replace('0040', '0080') }, { url: list.replace('https:', 'http:') }, { url: list + '.invalid' },
    { url: list.replace('gov.tw', 'gov.tw.example.invalid') }, { tab: { id: 7, url: school } },
    { tab: { id: 7, url: frame, pendingUrl: school } },
  ]) assert.equal((await w.send(preview(), { ...w.source, ...edit })).ok, false);
  for (const edit of [
    { title: '' }, { title: '空\n行' }, { body: ' ' },
    { body: 1 }, { body: '字\0元' }, { code: 155 }, { code: '999' },
    { code: 'toString' }, { mode: 'publish' }, { files: [] }, { submit: true }, { docNo: '示範' },
  ]) {
    const m = preview();
    Object.assign(m.notice, edit);
    assert.equal((await w.send(m)).ok, false);
  }
  for (const edit of [{ nonce: 'bad' }, { notice: null }, { targetId: randomUUID() }, { publish: true }]) {
    assert.equal((await w.send({ ...preview(), ...edit })).ok, false);
  }
  assert.equal(w.calls.length, 0);
});

test('未知、正式發布、舊版訊息及設定載入失敗均同步拒絕', (t) => {
  for (const missing of [false, true]) {
    const w = worker(t, missing);
    for (const type of ['NTPC_PUBLISH', 'NTPC_FILL', 'GW_HANDOFF', 'GW_TRUSTED_CLICK', 'other',
      ...(missing ? ['NTPC_PREVIEW'] : [])]) {
      let reply;
      assert.equal(w.listener({ ...preview(), type }, w.source, (r) => { reply = r; }), false);
      assert.equal(reply.code, 'STAGE_DISABLED');
    }
    assert.equal(w.calls.length, 0);
  }
});

test('無目標、多分頁、外站及載入中不送內文，目標回報的拒絕原因原樣傳回', async (t) => {
  const w = worker(t);
  for (const pages of [[], [{ id: 8, url: school }, { id: 9, url: school }], [{ id: 8, url: school + '.old' }],
    [{ id: 8, url: school, discarded: true }], [{ id: 8, url: school, incognito: true }]]) {
    w.pages = pages;
    assert.equal((await w.send(preview())).ok, false);
  }
  assert.equal(w.sent('NTPC_PROBE').length, 0);
  w.pages = [{ id: 8, url: school }];
  w.probe = () => ({ ok: false, message: '既有稿件' });
  assert.deepEqual(await w.send(preview()), { ok: false, message: '既有稿件' });
  w.probe = () => ({ ok: true, targetId: '錯誤' });
  assert.equal((await w.send(preview())).ok, false);
  assert.equal(w.sent('NTPC_FILL').length, 0);
});

test('試填前換案、換分頁及錯誤不重送，不回傳例外內容', async (t) => {
  const w = worker(t);
  w.current = () => ({ ok: false });
  assert.equal((await w.send(preview())).ok, false);
  w.current = () => { throw Error('示範例外'); };
  const err = await w.send(preview());
  assert.equal(err.ok, false);
  assert.doesNotMatch(err.message, /示範例外/);
  w.current = () => { w.pages[0].id = 19; return { ok: true }; };
  assert.equal((await w.send(preview())).ok, false);
  assert.equal(w.sent('NTPC_FILL').length, 0);
});

test('核對目標主框、文件及順序，拒絕跨頁、重複或跳過驗證', async (t) => {
  const w = worker(t);
  const replies = [];
  w.fill = async ({ nonce }) => {
    for (const edit of [{ id: 'other' }, { frameId: 1 }, { url: list }, { origin: host }, { documentId: '' },
      { tab: { id: 9, url: school } }, { tab: { id: 8, url: list } }]) {
      replies.push((await w.verify(nonce, false, { ...w.target, ...edit })).ok);
    }
    replies.push((await w.send({ type: 'NTPC_VERIFY', nonce, targetId: randomUUID(), consume: false }, w.target)).ok);
    replies.push((await w.verify(nonce, true)).ok);
    replies.push((await w.verify(nonce, false)).ok);
    replies.push((await w.verify(nonce, false)).ok);
    replies.push((await w.verify(nonce, true, { ...w.target, documentId: randomUUID() })).ok);
    const concurrent = await Promise.all([w.verify(nonce, true), w.verify(nonce, true)]);
    replies.push(...concurrent.map((r) => r.ok), (await w.verify(nonce, true)).ok);
    return { ok: true, message: '已核對' };
  };
  assert.equal((await w.send(preview())).ok, true);
  assert.deepEqual(replies, [...Array(9).fill(false), true, false, false, true, false, false]);
  w.fill = () => ({ ok: true, message: '未核對' });
  assert.equal((await w.send(preview())).ok, false);
  w.fill = () => ({ ok: false, message: '有效狀態未生效' });
  assert.deepEqual(await w.send(preview()), { ok: false, message: '有效狀態未生效' });
});

test('寫入與讀回鎖定選好的目標，多開分頁不影響，取消後不可再領取', async (t) => {
  for (const consume of [false, true]) {
    for (const change of ['source', 'duplicate', 'cancel']) {
      const w = worker(t);
      const result = [];
      w.fill = async ({ nonce }) => {
        if (consume) result.push((await w.verify(nonce, false)).ok);
        if (change === 'source') w.current = () => ({ ok: false });
        if (change === 'duplicate') w.pages.push({ id: 9, url: school });
        if (change === 'cancel') result.push((await w.send({ type: 'NTPC_CANCEL', nonce, targetId: w.targetId }, w.target)).ok);
        result.push((await w.verify(nonce, consume)).ok);
        return { ok: false, message: '已停止' };
      };
      assert.equal((await w.send(preview())).ok, false);
      await new Promise((r) => setImmediate(r));
      assert.deepEqual(result, [...(consume ? [true] : []), ...(change === 'cancel' ? [true] : []), change === 'duplicate']);
    }
  }
});

test('同一來源可取消正在等候的工作，其他文件、重播及背景重啟皆不得接手', async (t) => {
  const w = worker(t);
  const m = preview();
  const paused = wait(), started = wait();
  w.probe = async () => { started.release(); await paused.until; return { ok: true, targetId: w.targetId }; };
  const pending = w.send(m);
  await started.until;
  assert.equal((await w.send(m)).ok, false);
  const cancel = { type: 'NTPC_CANCEL', nonce: m.nonce };
  assert.equal((await w.send(cancel, { ...w.source, documentId: randomUUID() })).ok, false);
  assert.equal((await w.send(cancel)).ok, true);
  assert.equal((await pending).ok, false);
  paused.release();
  assert.equal((await w.send(m)).ok, false);
  assert.equal(w.sent('NTPC_FILL').length, 0);
  const restarted = worker(t);
  restarted.targetId = w.targetId;
  assert.equal((await restarted.verify(m.nonce, false)).ok, false);
  assert.equal((await restarted.verify(m.nonce, true)).ok, false);
});

for(const type of ['NTPC_DIRECT','NTPC_PREVIEW'])test('試填會接替尚未開始填寫的等待，不重複填寫 '+type,async t=>{
  const w=worker(t),paused=wait(),seen=wait();
  w.update=async(id,args)=>{assert.equal(id,8);assert.equal(args.active,true);return w.pages[0];};
  const first={...preview(),type};
  w.probe=async m=>{if(m.nonce===first.nonce){seen.release();await paused.until;}return {ok:true,targetId:w.targetId};};
  const a=w.send(first);await seen.until;
  const b=w.send({...preview(),type});
  assert.equal((await a).ok,false);paused.release();
  assert.equal((await b).ok,true);assert.equal(w.sent('NTPC_FILL').length,1);
});

test('十分鐘邊界與等待逾時依起始時間，時鐘倒退可接續', async (t) => {
  for (const delay of [599999, 600000, -1]) {
    const w = worker(t);
    w.probe = () => { w.now += delay; return { ok: true, targetId: w.targetId }; };
    assert.equal((await w.send(preview())).ok, delay < 600000);
    assert.equal(w.sent('NTPC_FILL').length, delay < 600000 ? 1 : 0);
  }
  const w = worker(t);
  const reached = wait();
  w.fill = () => { reached.release(); return new Promise(() => {}); };
  const msg = preview(), req = w.send(msg);
  await reached.until;
  w.expire();
  assert.equal((await req).ok, false);
  assert.equal((await w.verify(msg.nonce, false)).ok, false);
});

test('寫入後來源驗證尚未返回時取消或過期，不得補記試填成功', async (t) => {
  for (const cancel of [false, true]) {
    const w = worker(t);
    const msg = preview(), paused = wait(), reached = wait(), completed = wait();
    w.fill = async ({ nonce }) => {
      if (!(await w.verify(nonce, false)).ok) return { ok: false, message: '首次核對失敗' };
      w.current = async () => { reached.release(); await paused.until; return { ok: true }; };
      const result = await w.verify(nonce, true);
      completed.release(result);
      return { ok: true, message: '過時的回覆' };
    };
    const pending = w.send(msg);
    await reached.until;
    if (cancel) assert.ok((await w.send({ type: 'NTPC_CANCEL', nonce: msg.nonce })).ok);
    else w.now += 600000;
    paused.release();
    assert.equal((await completed.until).ok, false);
    assert.equal((await pending).ok, false);
    assert.equal(w.sent('NTPC_FILL').length, 1);
  }
});

test('開稿期間只核對來源、同一後台文件與分類，不能夾帶正文、重複開稿或換頁領取',async t=>{
  const w=worker(t);
  const {target}=w;
  const begin=({nonce,code})=>({type:'NTPC_NEW_DRAFT',nonce,code});
  assert.equal((await w.send(begin({nonce:randomUUID(),code:'155'}),target)).ok,false);
  w.probe=async msg=>{
    const m=begin(msg);
    for(const test of [{...m,code:'159'},{...m,body:'禁止夾帶'}])assert.equal((await w.send(test,target)).ok,false);
    for(const from of [w.source,{...target,frameId:1},{...target,tab:{...target.tab,id:9}}])
      assert.equal((await w.send(m,from)).ok,false);
    assert.equal((await w.send(m,target)).ok,true);
    assert.equal((await w.send(m,{...target,documentId:randomUUID()})).ok,false);
    assert.equal((await w.send(m,target)).ok,true);
    assert.equal((await w.send(m,target)).ok,true);
    assert.equal((await w.send(m,target)).ok,false);
    assert.equal(w.sent('NTPC_FILL').length,0);
    assert.equal((await w.verify(msg.nonce,false,target)).ok,false);
    return {ok:true,targetId:w.targetId};
  };
  assert.equal((await w.send(preview())).ok,true);
  assert.equal(w.sent('NTPC_FILL').length,1);
});
for(const left of [true,false])test('公告頁籤只授權一次，不改原本分類、開稿、驗證次數 · 左選單 '+left,async t=>{
  const w=worker(t);
  w.probe=async ({nonce,code})=>{
    const enter=(flags,from=w.target)=>w.send({type:'NTPC_NEW_DRAFT',nonce,code,...flags},from);
    assert.equal((await enter({enterTab:true,enterModule:true})).ok,false);
    if(left)assert.equal((await enter({enterModule:true})).ok,true);
    assert.equal((await enter({enterTab:true},{...w.target,tab:{...w.target.tab,id:42}})).ok,false);
    assert.equal((await enter({enterTab:true})).ok,true);
    assert.equal((await enter({enterTab:true})).ok,false);
    assert.equal((await enter({enterModule:true})).ok,false);
    assert.equal((await enter({},{...w.target,documentId:randomUUID()})).ok,false);
    for(let i=0;i<4;i++)assert.equal((await enter({})).ok,i<3);
    assert.equal((await enter({enterTab:true})).ok,false);
    return {ok:true,targetId:w.targetId};
  };
  assert.equal((await w.send(preview())).ok,true);
  assert.equal(w.sent('NTPC_FILL').length,1);
});

test('自動開新稿前原列失效，停止且不傳標題或內文',async t=>{
  const w=worker(t);
  w.current=()=>({ok:false});
  w.probe=async ({nonce,code})=>w.send({type:'NTPC_NEW_DRAFT',nonce,code},w.target);
  assert.equal((await w.send(preview())).ok,false);
  assert.equal(w.sent('NTPC_FILL').length,0);
});

test('承辦直送在後台未開時只開一次固定公告模組，無參數，核對新稿（預選有效）才切換',async t=>{
  const w=worker(t), events=[];
  w.pages=[];
  w.create=async args=>{
    events.push(args);
    w.pages=[{id:8,url:announcement,status:'complete'}];
    return w.pages[0];
  };
  w.update=async (id,args)=>{events.push([id,args]);};
  const msg={...preview(),type:'NTPC_DIRECT'};
  const result=await w.send(msg);
  assert.equal(result.ok,true);
  assert.deepEqual(events,[{url:announcement,active:true},[8,{active:true}]]);
  assert.equal(w.sent('NTPC_PROBE')[0].msg.waitForModule,true);
  assert.equal(w.sent('NTPC_FILL').length,1);
  assert.equal((await w.send(msg)).ok,false);
  assert.equal(events.length,2);
});
test('兩個校網分頁沿用目前頁，換案或其他來源不交接',async t=>{
  const w=worker(t), request=()=>({...preview(),type:'NTPC_DIRECT'});
  w.pages.push({id:9,url:school});
  w.update=async id=>assert.equal(id,8);w.pages[0].active=true;
  assert.equal((await w.send(request())).ok,true);
  assert.deepEqual(w.sent('NTPC_FILL').map(m=>m.tab),[8]);
  w.pages=[];
  w.current=()=>({ok:false});
  assert.equal((await w.send(request())).ok,false);
  assert.equal((await w.send(request(),w.target)).ok,false);
  assert.equal(w.sent('NTPC_FILL').length,1);
});

test('不能用一般試填或任意識別碼調閱來文附件',async t=>{
  const w=worker(t);
  for(const type of ['NTPC_PREVIEW','NTPC_DIRECT']){
    const msg={...preview(),type,filesFor:randomUUID()};
    assert.equal((await w.send(msg)).ok,false);
  }
  assert.equal(w.calls.length,0);
});

test('更新後舊公告分頁沒有接收端，另開一次新模組，保留舊頁且填入一次',async t=>{
  const w=worker(t);
  w.pages=[{id:9,url:announcement,status:'complete'}];
  w.create=async args=>{
    assert.equal(args.url,announcement);
    w.pages.push({id:8,url:announcement,status:'complete'});
    return w.pages[1];
  };
  w.update=async id=>assert.equal(id,8);
  w.probe=msg=>{
    if(w.sent('NTPC_PROBE').length===1)throw Error('Could not establish connection. Receiving end does not exist.');
    return {ok:true,targetId:w.targetId};
  };
  assert.equal((await w.send({...preview(),type:'NTPC_DIRECT'})).ok,true);
  assert.deepEqual(w.sent('NTPC_PROBE').map(x=>x.tab),[9,8]);
  assert.deepEqual(w.sent('NTPC_FILL').map(x=>x.tab),[8]);
});
test('已接收但回應中斷不重開校網也不重送',async t=>{
  const w=worker(t);
  w.update=async id=>assert.equal(id,8);
  w.probe=()=>{throw Error('The message port closed');};
  assert.equal((await w.send({...preview(),type:'NTPC_DIRECT'})).ok,false);
  assert.equal(w.sent('NTPC_FILL').length,0);
});

const loginPage=school.replace('home.php','index.php');
function loginFixture(t){
  const w=worker(t);
  w.pages=[];
  w.logins=[{id:8,url:loginPage,status:'complete'}];
  w.opened=[];
  w.update=async(id,options)=>{
    assert.deepEqual(options,{active:true});
    w.opened.push(id);
    if(w.logins.length){
      w.logins=[];
      w.pages=[{id:8,url:school,status:'complete'}];
      w.afterLogin?.();
    }
  };
  w.get=id=>[...w.logins,...w.pages].find(row=>row.id===id);
  w.probe=async ({nonce,code,waitForModule})=>{
    assert.equal(waitForModule,true);
    if(!(await w.send({type:'NTPC_NEW_DRAFT',nonce,code},w.target)).ok)return {ok:false};
    return {ok:true,targetId:w.targetId};
  };
  w.start=()=>w.send({...preview(),type:'NTPC_DIRECT'});
  return w;
}
for(const same of [true,false])test('校網已開，先切前景再試填，完成後回到原稿 · 同窗已選取 '+same,async t=>{
  const w=worker(t), steps=[];
  w.source.tab.windowId=same?45:99;
  w.pages=[{id:8,url:school,windowId:45,active:same,status:'complete'}];
  w.update=async(id,args)=>{steps.push(['tab',id,args.active]);return w.pages[0];};
  w.browser.windows={update:async(id,args)=>steps.push(['window',id,args.focused])};
  w.probe=m=>{steps.push(['probe',m.waitForModule]);return {ok:true,targetId:w.targetId};};
  assert.equal((await w.send({...preview(),type:'NTPC_DIRECT'})).ok,true);
  const focus=[['tab',8,true],['window',45,true]];
  assert.deepEqual(steps,[...focus,['probe',true],...focus]);
  assert.equal(w.sent('NTPC_FILL').length,1);
});
test('校網已開但返回登入中，等後台載入完成才交付一次',async t=>{
  const w=loginFixture(t);
  w.pages=[{id:8,url:school,status:'loading',pendingUrl:loginPage}];
  const get=w.get;
  w.get=id=>{
    if(w.pages[0]?.pendingUrl)w.pages=[];
    return get(id);
  };
  assert.equal((await w.start()).ok,true);
  assert.equal(w.sent('NTPC_FILL').length,1);
  assert.equal(w.sent('NTPC_CURRENT').filter(m=>m.msg.waitingLogin).length,1);
});
test('登入完成後由登入分頁另開校網，先選取新後台，再送出試填內容',async t=>{
  const w=loginFixture(t);
  w.logins[0].id=19;
  w.update=async id=>{
    w.opened.push(id);
    if(id===19)w.pages=[{id:8,openerTabId:19,url:school,status:'complete'}];
  };
  assert.equal((await w.start()).ok,true);
  assert.deepEqual(w.sent('NTPC_FILL').map(m=>m.tab),[8]);
  assert.deepEqual(w.opened,[19,8,8]);
});
test('登入剛完成，接收端尚未就緒及登入遮罩尚未退場時不提前開稿',async t=>{
  const w=loginFixture(t);
  let reads=0;
  w.status=()=>++reads===1?noListener():{occupied:false,loginRequired:reads<5};
  const result=await w.start();
  assert.equal(result.ok,true,result.message);
  assert.equal(reads,5);
  assert.equal(w.sent('NTPC_FILL').length,1);
  assert.equal(w.sent('NTPC_PROBE').length,1);
});

test('登入續填 · 已開登入頁不另開分頁，回同頁後核對來源與新稿',async t=>{
  const w=loginFixture(t);
  const result=await w.start();
  assert.equal(result.ok,true,result.message);
  assert.deepEqual(w.opened,[8,8,8]);
  const wait=w.sent('NTPC_CURRENT').filter(c=>c.msg.waitingLogin);
  assert.equal(wait.length,1);
  assert.equal(wait[0].tab,w.source.tab.id);
  assert.equal(w.sent('NTPC_FILL').length,1);
  assert.equal(w.sent('NTPC_PROBE').length,1);
  assert.ok(!JSON.stringify(w.sent('NTPC_PROBE')).includes('示範公告'));
});
test('校網登入超過三分鐘仍接續試填一次',async t=>{
  const w=loginFixture(t);
  w.afterLogin=()=>{w.now+=600000;};
  assert.equal((await w.start()).ok,true);
  assert.equal(w.sent('NTPC_FILL').length,1);
});
for(const reason of ['來源換案','分頁關閉','兩份後台','其他模組','非本站','重複登入頁','未開新稿']){
  const resume=['兩份後台','重複登入頁'].includes(reason);
  test('登入續填 · '+reason+(resume?' 只填選定頁':' 不交付內文'),async t=>{
    const w=loginFixture(t);
    if(reason==='重複登入頁')w.logins.push({id:18,url:loginPage});
    w.afterLogin=()=>{
      if(reason==='來源換案')w.current=()=>({ok:false});

      if(reason==='分頁關閉')w.pages=[];
      if(reason==='兩份後台')w.pages.push({id:17,url:school});
      if(reason==='其他模組')w.pages[0].url=school+'#other';
      if(reason==='非本站')w.pages[0].url='https://example.org/platform/home.php';
      if(reason==='未開新稿')w.probe=()=>({ok:true,targetId:w.targetId});
    };
    assert.equal((await w.start()).ok,resume);
    assert.equal(w.sent('NTPC_FILL').length,+resume);
  });
}
test('登入續填 · 舊稿傳出後回登入頁也不重送',async t=>{
  const w=loginFixture(t);
  w.logins=[];
  w.pages=[{id:8,url:school}];
  w.probe=()=>({ok:true,targetId:w.targetId});
  w.fill=()=>{w.logins=[{id:8,url:loginPage}];w.pages=[];throw Error('port closed');};
  assert.equal((await w.start()).ok,false);
  assert.equal(w.sent('NTPC_FILL').length,1);
  assert.deepEqual(w.opened,[8]);
});

test('登入續填 · 新開公告模組被導往登入，保留片段也在同一頁接續',async t=>{
  const w=loginFixture(t);
  w.logins=[];
  w.create=async args=>{
    assert.equal(args.url,announcement);
    w.logins=[{id:8,url:loginPage+'#mobilercgptmt',status:'complete'}];
    return w.logins[0];
  };
  assert.equal((await w.start()).ok,true);
  assert.deepEqual(w.opened,[8,8,8]);
  assert.equal(w.sent('NTPC_FILL').length,1);
});

const noListener=()=>{throw Error('Could not establish connection. Receiving end does not exist.');};
for(const scenario of ['兩個舊頁','含已填稿','舊頁後新頁轉登入','登入後腳本稍晚就緒','登入後多開一頁','登入時效已過']){
  test('校網續填保留舊稿 · '+scenario,async t=>{
    const w=loginFixture(t);
    const old=[{id:11,url:announcement,status:'complete'}];
    if(scenario!=='舊頁後新頁轉登入')old.push({id:12,url:announcement,status:'complete'});
    w.pages=[...old];w.logins=[];
    w.status=id=>id===8?{occupied:false}:scenario==='含已填稿' && id===12?{occupied:true}:noListener();
    let created=0,waits=0,late=0;
    w.create=async args=>{
      assert.deepEqual(args,{url:announcement,active:true});
      created++;
      const tab={id:8,url:announcement,status:'complete'};
      if(scenario==='舊頁後新頁轉登入')w.pages.push(tab);
      else w.logins=[{...tab,url:loginPage}];
      return tab;
    };
    const get=w.get, probe=w.probe;
    w.afterLogin=()=>{
      w.pages.push(...old);
      if(scenario==='登入後多開一頁')w.pages.push({id:13,url:announcement,status:'complete'});
    };
    w.get=tab=>{
      if(w.opened.length && scenario==='登入時效已過')w.now+=180001;
      if(w.opened.length && waits++<3)return {id:8,status:'loading',url:waits===2?'about:blank':undefined};
      return get(tab);
    };
    w.probe=msg=>{
      if(!msg.waitForModule)return noListener();
      if(!w.opened.length){
        w.pages=[...old];w.logins=[{id:8,url:loginPage,status:'complete'}];
        throw Error('The message port closed');
      }
      if(scenario==='登入後腳本稍晚就緒' && !late++)return noListener();
      return probe(msg);
    };
    const result=await w.start();
    assert.equal(result.ok,true,result.message);
    assert.equal(created,1);
    assert.deepEqual(w.sent('NTPC_FILL').map(m=>m.tab),[8]);
    assert.equal(w.sent('NTPC_CURRENT').filter(m=>m.msg.waitingLogin).length,1);
    for(const call of w.sent('NTPC_RPAGE_STATUS'))assert.deepEqual(call.msg,{type:'NTPC_RPAGE_STATUS'});
    assert.ok(w.opened.every(id=>id===8));
  });
}
test('有兩個仍連線的公告清單時只交付目前分頁',async t=>{
  const w=worker(t);
  w.pages=[8,9].map(id=>({id,url:announcement,status:'complete'}));
  w.update=async id=>assert.equal(id,8);w.pages[0].active=true;
  assert.equal((await w.send({...preview(),type:'NTPC_DIRECT'})).ok,true);
  assert.deepEqual(w.sent('NTPC_FILL').map(m=>m.tab),[8]);
});
for(const blank of [false,true])test('單一舊稿只保留有內容的頁面，空白稿可以沿用 · '+blank,async t=>{
  const w=worker(t);
  w.pages=[{id:9,url:announcement,status:'complete'}];
  w.status=()=>({occupied:true,...(blank?{blank:true}:{})});
  w.target=sender(blank?9:8,announcement,0,announcement);
  let created=0;
  w.create=async args=>{
    assert.equal(args.url,announcement);
    const tab={id:8,url:announcement,status:'complete'};
    created++;
    w.pages.push(tab);
    return tab;
  };
  w.update=async id=>assert.equal(id,w.target.tab.id);
  assert.equal((await w.send({...preview(),type:'NTPC_DIRECT'})).ok,true);
  assert.equal(created,blank?0:1);
  assert.deepEqual(w.sent('NTPC_RPAGE_STATUS').map(x=>x.tab),[9]);
  assert.deepEqual(w.sent('NTPC_PROBE').map(x=>x.tab),[w.target.tab.id]);
  assert.deepEqual(w.sent('NTPC_FILL').map(x=>x.tab),[w.target.tab.id]);
});

test('未授權、不符本校或跨校同號不試填，只有指定校網會按需注入',async t=>{
  const w=worker(t),home='https://demo.ntpc.edu.tw/platform/home.php';
  const msg=preview(),label='示範新訊';
  w.browser.storage.local.get=async key=>key==='gwConfig'?{gwConfig:{createUrl:home,schoolBoard:{
    home,categories:{[msg.notice.code]:label}}}}:{};
  assert.equal((await w.send({...msg,home:school,label})).ok,false);
  w.browser.permissions.contains=async()=>false;
  assert.equal((await w.send({...msg,home,label})).ok,false);
  assert.equal(w.calls.length,0);
  w.browser.permissions.contains=async()=>true;
  w.target.tab.url=w.target.url=w.pages[0].url=home;
  w.target.origin=new URL(home).origin;
  const send=w.browser.tabs.sendMessage;
  const files=[];
  w.browser.tabs.sendMessage=async(id,m,route)=>{
    if(m.type==='NTPC_PROBE' && !files.length)throw Error('Receiving end does not exist');
    return send(id,m,route);
  };
  w.browser.scripting={executeScript:async args=>{
    assert.equal(args.target.tabId,w.target.tab.id);
    if(args.func){
      assert.equal(args.args[0],home);
      return [{documentId:w.target.documentId,result:true}];
    }
    assert.equal(args.target.documentIds[0],w.target.documentId);
    files.push(...args.files);
  }};
  assert.equal((await w.send({...msg,home,label:'舊分類名稱'})).ok,true);
  assert.equal(files.at(-1),'panel.js');
  assert.equal(w.sent('NTPC_FILL').length,1);
});
