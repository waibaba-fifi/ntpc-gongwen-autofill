'use strict';
// node --test test/ntpc-stage18-update.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash, webcrypto } = require('node:crypto');

const source = fs.readFileSync(path.join(__dirname, '../extension/ntpc-update.js'), 'utf8');
const STATE = 'ntpcAutoUpdateV1';
const READY = 'update-ready.json';
const OLD = '1.9.63.67';
const NEW = '1.9.63.68';
const origin = 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/';
const manifest = version => ({
  name: '公文自動填入小幫手（新北版）', version, manifest_version: 3,
  permissions: ['storage', 'downloads', 'alarms', 'scripting'],
  host_permissions: ['https://example.invalid/*'],
  background: {service_worker: 'background.js'},
  content_scripts: [{matches: ['https://example.invalid/list'], js: ['list.js']}],
  options_ui: {page: 'options.html'}, icons: {16: 'icons/test.png'},
});
const sha256 = data => createHash('sha256').update(data).digest('hex');
const clone = value => JSON.parse(JSON.stringify(value));
function candidate(edit = () => {}) {
  const data = manifest(NEW);
  edit(data);
  const files = {
    'manifest.json': JSON.stringify(data),
    'background.js': 'worker', 'edition.js': 'edition', 'list.js': 'list',
    'ntpc-update-pages.js': 'pages', 'ntpc-update.js': 'update',
    'options.html': 'settings', 'icons/test.png': 'fake', 'vendor/pdf.min.js': 'asset',
  };
  files[READY] = JSON.stringify({version: data.version,
    files: Object.fromEntries(Object.entries(files).map(([file, body]) => [file, sha256(body)]))});
  return files;
}
function tamper(files, edit) {
  const marker = JSON.parse(files[READY]);
  edit(marker);
  files[READY] = JSON.stringify(marker);
  return files;
}

async function worker(options = {}) {
  const log = {alarms: [], listeners: [], reloads: 0, opened: 0, scans: [], reconnected: 0, reads: [], titles: []};
  const disk = options.files || candidate();
  const active = manifest(options.current || OLD);
  const local = options.local || {gwConfig: {synthetic: true}};
  const hooks = {serial: () => options.sequence || 0, busy: () => options.workerReason || !!options.busy};
  const pages = {
    reason:()=>options.pageReason,
    async busy(final = false) {
      log.scans.push(final);
      if (final) options.finalize?.();
      return final ? !!options.finalBusy : !!options.pageBusy;
    },
    async reconnect() { ++log.reconnected; return !options.reconnectFailure; },
  };
  const chrome = {
    runtime: {
      id:'a'.repeat(32),
      getURL: file => origin + file,
      getManifest: () => clone(active),
      async openOptionsPage() {
        ++log.opened;
        log.atOpen=clone(local[STATE]);
        if(options.failOpen)throw new Error('test');
      },
      reload() { ++log.reloads; if (options.failReload) throw new Error('test'); },
    },
    alarms: {
      async get() { return options.alarm; },
      async create(name, values) { log.alarms.push({name, ...values}); },
      onAlarm: {addListener(handler) { log.listeners.push(handler); }},
    },
    storage: {local: {
      async get(key) { assert.equal(key, STATE); return {[STATE]: local[key]}; },
      async set(data) {
        assert.deepEqual(Object.keys(data), [STATE]);
        assert.deepEqual(Object.keys(data[STATE]).sort(), data[STATE].status==='reloading' ?
          ['reopenUntil','status','version'] : ['status', 'version']);
        if (options.failStorage) throw new Error('test');
        local[STATE] = clone(data[STATE]);
        options.onWrite?.(local[STATE]);
      },
    }},
    action: {async setTitle({title}) {log.titles.push(title);},async setBadgeText({text}){log.badge=text;}},
  };
  const context = vm.createContext({
    chrome, TextDecoder, crypto: webcrypto, GW_NTPC_UPDATE_PAGES: options.noPages ? undefined : pages,
    async fetch(url, init) {
      assert.ok(url.startsWith(origin));
      assert.equal(init.cache, 'no-store');
      assert.equal(init.redirect, 'error');
      const file = url.slice(origin.length);
      log.reads.push(file);
      options.onRead?.(file, disk);
      return {ok: Object.hasOwn(disk, file), arrayBuffer: async () => Uint8Array.from(Buffer.from(disk[file])).buffer};
    },
  });
  vm.runInContext(source, context);
  const start = () => context.GW_NTPC_UPDATE.start(hooks);
  await start();
  const tick = async (name = 'ntpc-local-update') => log.listeners[0]({name});
  const request=(action='check',version=NEW,override={})=>context.GW_NTPC_UPDATE.request({action,version},
    {id:chrome.runtime.id,url:origin+'options.html#sec-cls',tab:{id:31},frameId:0,documentId:'options',...override});
  return {tick, start, log, local, disk,request};
}

test('設定頁檢查後才可套用同一個本機版本，按檢查不重載，更新後清掉提醒',async()=>{
  const w=await worker();
  assert.equal((await w.request()).status,'available');
  assert.equal(w.log.badge,'新');
  assert.equal(w.log.opened,0);
  assert.equal((await w.request('apply','1.9.63.66')).status,'available');
  assert.equal(w.log.reloads,0);
  assert.deepEqual(w.log.scans,[]);
  assert.equal((await w.request('apply')).status,'reloading');
  assert.ok(w.local[STATE].reopenUntil>Date.now());
  assert.equal(w.log.reloads,1);
  assert.deepEqual(w.log.scans,[false,true]);
  const after=await worker({local:w.local,current:NEW});
  assert.equal(after.log.badge,'');
  assert.equal(after.log.opened,1);
  assert.deepEqual(after.log.atOpen,{status:'ok',version:NEW});
  assert.deepEqual(clone(await after.request()),{status:'current',version:NEW,updated:NEW});
  assert.equal((await after.request()).updated,undefined);
  await after.tick();
  assert.equal(after.log.opened,1);
  const wake=await worker({local:w.local,current:NEW});
  assert.equal(wake.log.opened,0);
  assert.equal((await wake.request()).updated,undefined);
});
test('舊版升級可接手一次，只有自己的設定頁可領取更新成功提示',async()=>{
  const local={[STATE]:{status:'reloading',version:NEW}};
  const w=await worker({local,current:NEW});
  assert.equal(w.log.opened,1);
  assert.equal((await w.request('check',NEW,{frameId:1})).updated,undefined);
  assert.equal((await w.request()).updated,NEW);
  assert.equal((await worker({local,current:NEW})).log.opened,0);
});
test('重載版本不符、過期或無效的開頁期限不開頁也不顯示成功',async()=>{
  for(const [current,reopenUntil] of [[OLD,Date.now()+30000],[NEW,Date.now()-1],[NEW,Date.now()+900000],[NEW,null]]){
    const local={[STATE]:{status:'reloading',version:NEW,reopenUntil}};
    const w=await worker({local,current});
    assert.equal(w.log.opened,0);
    assert.equal((await w.request()).updated,undefined);
  }
});
test('原清單無法接回仍顯示正確版本，保留重新開啟清單提示',async()=>{
  const local={[STATE]:{status:'reloading',version:NEW,reopenUntil:Date.now()+30000}};
  const w=await worker({local,current:NEW,reconnectFailure:true});
  assert.equal(w.log.opened,1);
  assert.deepEqual(clone(await w.request()),{status:'reconnect',version:NEW,updated:NEW});
});
test('重開頁面失敗也不再重載，手動開設定仍可核對，保留原設定',async()=>{
  const local={[STATE]:{status:'reloading',version:NEW,reopenUntil:Date.now()+30000},gwConfig:{classes:['1102']}};
  const w=await worker({local,current:NEW,failOpen:true});
  await w.tick();
  assert.equal(w.log.opened,1);
  assert.equal(w.log.reloads,0);
  assert.equal((await w.request()).updated,NEW);
  assert.deepEqual(local.gwConfig,{classes:['1102']});
  assert.equal((await worker({local,current:NEW})).log.opened,0);
});
test('設定頁更新遇忙，改由排程完成，不重開頁面',async()=>{
  const config={finalBusy:true};
  const w=await worker(config);
  assert.equal((await w.request('apply')).status,'waiting');
  assert.equal(w.local[STATE].reopenUntil,undefined);
  config.finalBusy=false;
  await w.tick();
  assert.equal(w.local[STATE].reopenUntil,0);
  assert.equal((await worker({local:w.local,current:NEW})).log.opened,0);
});
test('其他網頁、框架、缺文件識別碼、其他擴充功能及無效請求均不能叫用更新',async()=>{
  const w=await worker();
  for(const override of [{id:'foreign'},{tab:null},{url:'https://example.invalid/options.html'},
     {url:origin+'mail-setup.html'},{documentId:''},{frameId:1}]){
    assert.equal((await w.request('apply',NEW,override)).status,'unavailable');
  }
  assert.equal((await w.request('reload')).status,'unavailable');
  assert.deepEqual(w.log.reads,[]);
  assert.equal(w.log.reloads,0);
});
test('設定頁不跳過工作、待存草稿、失效套件或最後一次檢查',async()=>{
  for(const field of ['busy','pageBusy','finalBusy']){
    const w=await worker({[field]:true});
    assert.equal((await w.request('apply')).status,'waiting');
    assert.equal(w.log.reloads,0);
  }
  const w=await worker();
  await w.request();
  w.disk['list.js']='changed';
  assert.equal((await w.request('apply')).status,'invalid');
  assert.equal(w.log.reloads,0);
  delete w.disk[READY];
  assert.equal((await w.request()).status,'missing');
});

test('30-second alarm, one registration, one reload, no other storage changes', async () => {
  const w = await worker();
  await w.start();
  assert.equal(w.log.listeners.length, 1);
  assert.deepEqual(w.log.alarms, [{name: 'ntpc-local-update', periodInMinutes: 0.5}]);
  await w.tick('unrelated');
  assert.equal(w.log.reads.length, 0);
  await Promise.all([w.tick(), w.tick()]);
  await w.tick();
  assert.equal(w.log.reloads, 1);
  assert.deepEqual(w.log.scans, [false, true]);
  assert.deepEqual(w.local, {gwConfig: {synthetic: true}, [STATE]: {status: 'reloading', version: NEW,reopenUntil:0}});
  assert.deepEqual([...new Set(w.log.reads)].sort(), Object.keys(w.disk).sort());
  const after = await worker({local: w.local, current: NEW, alarm: {periodInMinutes: 0.5}});
  await after.tick();
  assert.equal(after.log.reloads, 0);
  assert.equal(after.log.opened, 0);
  assert.equal(after.log.alarms.length, 0);
  assert.equal(after.log.reconnected, 1);
  assert.deepEqual(after.local[STATE], {status: 'ok', version: NEW});
  assert.ok(after.log.titles.at(-1).includes(NEW));
  const restarted = await worker({local: after.local, current: NEW});
  assert.equal(restarted.log.reconnected, 0);
});

for (const version of [OLD, '1.9.63.66', '1.9.63.068', '1.9.63.65536', '1.9.63.68.1', '0', null]) {
  test('ignore invalid or non-increasing version ' + version, async () => {
    const w = await worker({files: candidate(m => {m.version = version;})});
    await w.tick();
    assert.equal(w.log.reloads, 0);
    assert.deepEqual(w.log.reads, [READY]);
  });
}
for (const [label, edit] of Object.entries({
  permission: m => m.permissions.push('tabs'),
  optional: m => {m.optional_permissions = ['tabs'];},
  host: m => m.host_permissions.push('<all_urls>'),
  frame: m => {m.content_scripts[0].all_frames = true;},
  match: m => m.content_scripts[0].matches.push('https://example.invalid/*'),
  identity: m => {m.name = 'another';},
  worker: m => {m.background.service_worker = 'vendor/pdf.min.js';},
  entry: m => m.content_scripts[0].js.push('missing.js'),
})) {
  test('reject changed ' + label, async () => {
    const w = await worker({files: candidate(edit)});
    await w.tick();
    assert.equal(w.log.reloads, 0);
  });
}
for (const [label, edit] of Object.entries({
  missing: f => {delete f[READY];},
  malformed: f => {f[READY] = 'test';},
  wrongVersion: f => tamper(f, m => {m.version = '1.9.63.69';}),
  traversal: f => tamper(f, m => {m.files['../outside'] = sha256('x');}),
  origin: f => tamper(f, m => {m.files['https://example.invalid/a'] = sha256('x');}),
  noWorker: f => tamper(f, m => {delete m.files['background.js'];}),
  noManifest: f => tamper(f, m => {delete m.files['manifest.json'];}),
  invalidDigest: f => tamper(f, m => {m.files['edition.js'] = 'bad';}),
  mismatch: f => {f['vendor/pdf.min.js'] += 'changed';},
  missingAsset: f => {delete f['icons/test.png'];},
})) {
  test('reject incomplete or invalid marker ' + label, async () => {
    const files = candidate();
    edit(files);
    const w = await worker({files});
    await w.tick();
    assert.equal(w.log.reloads, 0);
    assert.ok(!w.log.reads.some(name => name.includes('..') || name.includes(':')));
  });
}
for (const field of ['pageBusy', 'finalBusy', 'busy', 'noPages', 'failStorage']) {
  test('defer during ' + field, async () => {
    const options = {[field]: true};
    const w = await worker(options);
    await w.tick();
    assert.equal(w.log.reloads, 0);
    if (field === 'noPages') return;
    options[field] = false;
    await w.tick();
    assert.equal(w.log.reloads, 1);
  });
}
test('marker whitespace is not a package change', async () => {
  const w = await worker({onRead(file, disk) {if (file === 'edition.js') disk[READY] += ' ';}});
  await w.tick();
  assert.equal(w.log.reloads, 1);
});
test('completed messages do not defer reload', async () => {
  const options = {finalize() {options.sequence = 2;}};
  const w = await worker(options);
  await w.tick();
  assert.equal(w.log.reloads, 1);
  assert.equal(w.local[STATE].status, 'reloading');
});
test('a different marker version during hashing stops reload',async()=>{
 const w=await worker({onRead(file,disk){if(file==='edition.js') disk[READY]=JSON.stringify({...JSON.parse(disk[READY]),version:'1.9.63.999'});}});
 await w.tick();
 assert.equal(w.log.reloads,0);
});
test('mismatched version after reload suppresses repeats but accepts a newer package', async () => {
  const local = {[STATE]: {status: 'reloading', version: NEW}};
  const w = await worker({local});
  await w.tick();
  assert.equal(local[STATE].status, 'failed');
  assert.equal(w.log.reloads, 0);
  Object.assign(w.disk, candidate(m => {m.version = '1.9.63.69';}));
  await w.tick();
  assert.equal(w.log.reloads, 1);
});
test('reload API failure reconnects and does not loop', async () => {
  const w = await worker({failReload: true});
  await w.tick();
  await w.tick();
  assert.equal(w.log.reloads, 1);
  assert.equal(w.log.reconnected, 1);
  assert.equal(w.local[STATE].status, 'failed');
});
test('reconnect failure leaves a visible status without reloading again', async () => {
  const local = {[STATE]: {status: 'reloading', version: NEW}};
  const w = await worker({local, current: NEW, reconnectFailure: true});
  await w.tick();
  assert.equal(w.log.reloads, 0);
  assert.equal(w.local[STATE].status, 'reconnect');
  assert.match(w.log.titles.at(-1), /重新開啟/);
});

test('設定頁顯示當下的工作來源，暫緩後可再按一次，儲存區不留下原因或內容',async()=>{
  for(const cfg of [{workerReason:'同案下載中'},{pageBusy:true,pageReason:'校網試填中'},{finalBusy:true,pageReason:'有未存設定'}]){
    const w=await worker(cfg);
    const result=await w.request('apply');
    assert.equal(result.reason,cfg.workerReason || cfg.pageReason);
    assert.equal(result.status,'waiting');
    assert.equal(w.log.reloads,0);
    assert.deepEqual(w.local[STATE],{status:'waiting',version:NEW});
    cfg.workerReason='';cfg.pageBusy=cfg.finalBusy=false;
    assert.equal((await w.request('apply')).status,'reloading');
    assert.equal(w.log.reloads,1);
  }
});
