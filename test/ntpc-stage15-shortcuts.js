// 只在 jsdom 使用虛構清單。按 manifest 的載入順序，觀察本機訊息與清單按鈕，完全不連網。
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const { page } = require('./ntpc-clerk-page');
const read = name => readFileSync(join(__dirname, '../extension', name), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const flush = () => new Promise(resolve => setImmediate(resolve));
const id = 'a'.repeat(32);
const worker = { id, url: 'chrome-extension://' + id + '/background.js' };
const selector = '.gw-ntpc-clerk > :is(button,.gw-ntpc-sign)';
const docNo = '1159900001', due = '116/01/02';

async function fixture(t, role = 'HdlArea', uiButtons = {}) {
  const manager = role === 'SubPreFlowArea';
  const url = 'https://doc2-4.ntpc.gov.tw/NTPC_SOD20/OD40/' + (manager ? 'OD4000080' : 'OD4000040') + '_2.ASPX';
  const label = { DeciWaitFill: '已決待歸', DeciWaitSend: '已決待發' }[role];
  const html = label ? page().replace('bbtnHeadHdlArea', 'bbtnHead' + role).replace('承辦(1)', label + '(1)') : page(role);
  const blocked = [], messages = [], listeners = new Set(), changes = new Set();
  const log = new VirtualConsole();
  log.on('jsdomError', err => blocked.push(err.message));
  const dom = new JSDOM('<form>' + html + '</form>', {
    url, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: log,
  });
  const w = dom.window, doc = w.document, $ = selector => doc.querySelector(selector);
  const f = { w, doc, $, messages, listeners, opened: 0, now: 1_000_000 };
  const forbid = () => blocked.push('不應連網、寫入偏好、送表單、跳出確認或另開視窗');
  w.fetch = w.open = w.confirm = w.XMLHttpRequest = w.HTMLFormElement.prototype.submit = forbid;
  doc.addEventListener('submit', e => { e.preventDefault(); forbid(); });
  doc.querySelector('tbody a').addEventListener('click', e => { e.preventDefault(); f.opened++; });
  w.Date.now = () => f.now;
  const settings = { gwConfig: { uiButtons, createUrl:'https://www.chshs.ntpc.edu.tw' } };
  w.chrome = {
    runtime: {
      id, onMessage: { addListener: fn => listeners.add(fn), removeListener: fn => listeners.delete(fn) },
      async sendMessage(m) {
        messages.push(structuredClone(m));
        if (f.reply) return f.reply(m);
        return m.type === 'GWL_FILES' ? { ok: true, startedAt: f.now } : { ok: false };
      },
    },
    storage: {
      onChanged: { addListener: fn => changes.add(fn), removeListener: fn => changes.delete(fn) },
      local: {
        async get(keys) {
          return Object.fromEntries([keys].flat().filter(k => Object.hasOwn(settings, k)).map(k => [k, structuredClone(settings[k])]));
        },
        set: forbid, remove: forbid,
      },
    },
  };
  // 只有替身能取得 closed shadow 及事件回呼，供離線測試模擬一次真人點擊。
  const roots = new WeakMap(), clicks = new WeakMap();
  const proto = w.HTMLElement.prototype, { attachShadow, addEventListener } = proto;
  proto.attachShadow = function (options) {
    const root = attachShadow.call(this, options);
    roots.set(this, root);
    return root;
  };
  proto.addEventListener = function (type, handler, ...rest) {
    if (type === 'click' && this.tagName === 'BUTTON') clicks.set(this, handler);
    return addEventListener.call(this, type, handler, ...rest);
  };
  proto.getClientRects = function () { return this.isConnected && !this.closest('[hidden]') ? [{}] : []; };
  proto.scrollIntoView = () => {};
  f.press = el => clicks.get(el).call(el, { isTrusted: true, preventDefault() {}, stopPropagation() {} });
  f.menu = () => roots.get($('.gw-ntpc-sign'));
  f.order = () => [...doc.querySelectorAll(selector)]
    .filter(el => !el.hidden && w.getComputedStyle(el).display !== 'none')
    .map(el => roots.get(el)?.querySelector('.gw-btn').textContent || el.textContent);
  f.preferences = uiButtons => {
    settings.gwConfig = { uiButtons, createUrl:'https://www.chshs.ntpc.edu.tw' };
    for (const fn of changes) fn({ gwConfig: { newValue: settings.gwConfig } }, 'local');
  };
  f.replace = () => {
    $('tbody a').textContent = '1159900002';
    $('tbody tr').cells[5].textContent = '另一件示範公文';
    doc.dispatchEvent(new w.Event('visibilitychange'));
  };
  f.query = (type, nonce, sender = worker, extra = {}) => {
    const replies = [];
    for (const fn of [...listeners]) fn({ type, nonce, ...extra }, sender, result => replies.push(structuredClone(result)));
    return replies;
  };
  t.after(() => {
    w.dispatchEvent(new w.Event('pagehide'));
    w.close();
    assert.deepEqual(blocked, []);
    assert.equal(listeners.size, 0);
    assert.ok(messages.every(m => ['NTPC_READ_NOTICE', 'NTPC_NOTICE_CARD', 'NTPC_DIRECT', 'GWL_FILES', 'GWL_CANCEL', 'GWL_RECHECK'].includes(m.type)),
      '送校網限試填新稿（預選有效），看範本與存檔不能建立簽辦工作或發布');
  });
  const list = manifest.content_scripts.find(script => script.matches.includes(url));
  assert.ok(list);
  for (const script of list.js) w.eval(read(script));
  await flush();
  return f;
}

test('承辦窄欄固定兩欄，精簡時保持四個入口，狀態獨占整行', async t => {
  const f = await fixture(t);
  const wrap = f.$('.gw-ntpc-clerk'), note = wrap.querySelector('.gw-ntpc-save-note');
  const css = el => f.w.getComputedStyle(el);
  const actions = [...f.doc.querySelectorAll(selector)];
  assert.equal(css(note).display, 'none');
  note.textContent = '已核對示範附件，正在確認下載狀態。';
  assert.equal(css(note).gridColumn.replace(/\s/g,''), '1/-1');
  assert.notEqual(css(note).display,'none');
  assert.equal(note, wrap.lastElementChild);
  for (const compact of [false,true]) {
    wrap.toggleAttribute('data-ntpc-compact', compact);
    assert.deepEqual(f.order(), ['校網','存檔','寄信','簽辦']);
    assert.equal(css(wrap).display,'grid');
    assert.equal(css(wrap).gridTemplateColumns.replace(/\s/g,''),'repeat(2,minmax(0,1fr))');
    assert.equal(css(wrap).gap,compact?'1px':'3px');
    for (const action of actions) {
      assert.equal(css(action).minWidth, '0');
      assert.equal(css(action).width,'100%');
      assert.equal(css(action).minHeight, compact?'22px':'25px');
    }
    // jsdom 不做像素排版。以窄欄和按鈕的 CSS 尺寸檢查兩個全形字可用的寬度。
    const btn = css(actions[0]);
    const minWidth = [btn.fontSize, btn.paddingLeft, btn.borderLeftWidth]
      .reduce((sum, v) => sum + 2 * parseFloat(v), 0);
    for (const width of [79,90])
      assert.ok(minWidth <= (width - parseFloat(css(wrap).gap)) / 2);
  }
  const menu = f.menu();
  f.press(menu.querySelector('.gw-btn'));
  await flush();
  assert.ok(menu.querySelector('.gw-sm-tpl:enabled'));
  assert.deepEqual(f.messages, []);
});

test('承辦列有送校網、存檔、寄信、簽辦，擬辦預覽移至上方更多工具，查看範本不送件', async t => {
  const f = await fixture(t);
  assert.deepEqual(f.order(), ['校網', '存檔', '寄信', '簽辦']);
  assert.equal(f.$('tr .gw-ntpc-preview,tr .gw-ntpc-copy'),null);
  assert.equal(f.$('.gw-ntpc-clerk').closest('td').querySelector('a').textContent,docNo);
  f.$('.gw-ntpc-post').click();
  f.$('.gw-ntpc-save').click();
  assert.equal(f.$('#gw-ntpc-dialog'), null);
  const menu = f.menu();
  f.press(menu.querySelector('.gw-btn'));
  await flush();
  assert.ok(menu.querySelector('.gw-sm-tpl:enabled'));
  assert.equal(menu.querySelector('#gw-auto').checked, true);
  f.doc.dispatchEvent(new f.w.KeyboardEvent('keydown', { key: 'Escape' }));
  assert.equal(menu.querySelector('.gw-sm-tpl'), null);
  const more=f.$('.gw-ntpc-tools .gw-ntpc-more');
  assert.equal(more.querySelector('summary').textContent,'更多工具');
  more.querySelector('summary').click();
  assert.ok(more.open);
  assert.equal(more.querySelector('.gw-ntpc-case').value,docNo);
  assert.ok(more.querySelector('.gw-ntpc-copy'));
  more.querySelector('.gw-ntpc-preview').click();
  assert.ok(f.$('#gw-ntpc-dialog select[aria-label="擬辦範本"]'));
  f.$('.gw-ntpc-close').click();
  assert.equal(f.$('#gw-ntpc-dialog'), null);
  assert.deepEqual(f.messages, []);
  assert.equal(f.opened, 0);
});

for (const needEditor of [false,true]) {
  test('按一次送校網，'+(needEditor?'缺原函時只開文號一次再重讀':'已有原函時直接讀取')+'，核對後只交接一次研習進修新稿（預選有效）',async t=>{
    const f=await fixture(t);
    const post=f.$('.gw-ntpc-post');
    const notice={title:'教師研習',body:'一、示範說明。',code:'159',mode:'html'};
    const delay=f.w.setTimeout.bind(f.w);
    f.w.setTimeout=(fn,ms,...args)=>{
      if (ms===250 || ms===500) return queueMicrotask(()=>fn(...args));
      return delay(fn,ms,...args);
    };
    let reads=0;
    f.reply=msg=>{
      if(msg.type==='NTPC_READ_NOTICE') {
        reads++;
        if(needEditor && reads===1) return {ok:false,needEditor:true};
        return {ok:true,subject:notice.title,body:notice.body};
      }
      if(msg.type==='NTPC_DIRECT') return {ok:true,message:'離線試填完成'};
      return {ok:false};
    };
    post.click();
    await flush();
    assert.deepEqual(f.messages,[]);
    f.press(post);
    await flush();
    const types=needEditor?['NTPC_READ_NOTICE','NTPC_READ_NOTICE','NTPC_DIRECT']:['NTPC_READ_NOTICE','NTPC_DIRECT'];
    assert.deepEqual(f.messages.filter(m=>m.type!=='NTPC_NOTICE_CARD').map(msg=>msg.type),types);
    assert.equal(f.messages.at(-2).type,'NTPC_NOTICE_CARD');
    assert.equal(f.opened,needEditor?1:0);
    assert.equal(new Set(f.messages.map(msg=>msg.nonce)).size,types.length);
    for (const {type,nonce} of f.messages.slice(0,-2)) {
      assert.deepEqual(f.messages.find(m=>m.nonce===nonce),{type,nonce,docNo,due});
    }
    const direct=f.messages.at(-1);
    assert.deepEqual(direct,{type:'NTPC_DIRECT',nonce:direct.nonce,notice,home:'https://www.chshs.ntpc.edu.tw/platform/home.php',label:'研習進修',filesFor:f.messages.at(-2).nonce});
    const fields=f.$('.gw-ntpc-post-fields');
    assert.equal(fields.querySelector('input').value,notice.title);
    assert.equal(fields.querySelector('textarea').value,notice.body);
    assert.equal(fields.querySelector('.gw-notice select').value,notice.code);
    assert.equal(fields.querySelector('.gw-ntpc-trial').disabled,true);
    assert.match(fields.textContent,/已試填校網新稿（預選有效）/);
    f.$('.gw-ntpc-close').click();
    await flush();
    assert.deepEqual(f.messages.filter(msg=>msg.type!=='NTPC_NOTICE_CARD').map(msg=>msg.type),types);
    assert.equal(f.listeners.size,0);
  });
}

const missing={ok:false,needEditor:true}, loading={ok:false,loading:true};
const noReceiver={...loading,code:'noReceiver'};
for (const [reason,waiting,opened,success] of [
  ['已開視窗載入中',[loading,loading],0,true],
  ['另一視窗先就緒再開本案',[loading,missing,missing,loading],1,true],
  ['新開視窗腳本稍後連上',[missing,noReceiver,noReceiver,loading],1,true],
  ['舊視窗腳本延後連上',[noReceiver,noReceiver,noReceiver],0,true],
  ['明確禁止讀取',[missing,{ok:false,blocked:true}],1,false],
  ['文號重複',[missing,{ok:false,ambiguous:true}],1,false],
  ['原函不完整，無載入訊號',[missing,{ok:false}],1,false],
  ['原函慢載只開一次',[missing,...Array(65).fill(loading)],1,true],
]) {
  test('校網只等待載入中的原函 · '+reason,async t=>{
    const f=await fixture(t);
    const delay=f.w.setTimeout.bind(f.w);
    f.w.setTimeout=(fn,ms,...args)=>ms===250 || ms===500
      ? queueMicrotask(()=>fn(...args)) : delay(fn,ms,...args);
    let reads=0;
    f.reply=msg=>msg.type==='NTPC_READ_NOTICE'
      ? waiting[reads++] || {ok:true,subject:'教師研習',body:'一、示範說明。'}
      : {ok:true,message:'離線試填完成'};
    f.press(f.$('.gw-ntpc-post'));
    await flush();
    assert.equal(f.opened,opened);
    assert.equal(reads,waiting.length+Number(success));
    const expected=Array(reads).fill('NTPC_READ_NOTICE');
    if(success)expected.push('NTPC_DIRECT');
    assert.deepEqual(f.messages.filter(m=>m.type!=='NTPC_NOTICE_CARD').map(m=>m.type),expected);
    assert.equal(new Set(f.messages.map(m=>m.nonce)).size,expected.length);
    if(success)assert.equal(f.messages.at(-1).filesFor,f.messages.at(-2).nonce);
    else assert.equal(f.$('.gw-ntpc-post-fields textarea').value,'');
    f.$('.gw-ntpc-close').click();
    await flush();
    assert.equal(f.listeners.size,0);
  });
}

for(const action of ['改稿','逾時']) {
  test('校網等候原函期間'+action+'，保留改稿、載入中繼續讀取',async t=>{
    const f=await fixture(t);
    const delay=f.w.setTimeout.bind(f.w);
    let resume;
    f.w.setTimeout=(fn,ms,...args)=>{
      if(ms===250){resume=()=>fn(...args);return;}
      return delay(fn,ms,...args);
    };
    f.reply=()=>loading;
    f.press(f.$('.gw-ntpc-post'));
    await flush();
    const body=f.$('.gw-ntpc-post-fields textarea');
    if(action==='改稿'){
      body.value='手動修改的公開說明';
      body.dispatchEvent(new f.w.Event('input',{bubbles:true}));
    }else f.now+=180000;
    resume();
    await flush();
    assert.deepEqual(f.messages.map(m=>m.type),Array(action==='改稿'?1:2).fill('NTPC_READ_NOTICE'));
    assert.equal(f.opened,0);
    assert.equal(body.value,action==='改稿'?'手動修改的公開說明':'');
    f.$('.gw-ntpc-close').click();
    await flush();
    assert.equal(f.listeners.size,0);
  });
}

for (const action of ['關閉', '換列']) {
  test('送校網讀取原函時' + action + '，舊原函回覆不能寫入或自動試填', async t => {
    const f = await fixture(t);
    let finish;
    f.reply = () => new Promise(resolve => { finish = resolve; });
    f.press(f.$('.gw-ntpc-post'));
    await flush();
    const fields = f.$('.gw-ntpc-post-fields');
    assert.equal(fields.querySelector('input').value, '虛構內部主旨');
    assert.equal(fields.querySelector('textarea').value, '');
    assert.equal(fields.querySelector('.gw-ntpc-trial').disabled, true);
    const nonce = f.messages[0].nonce;
    assert.deepEqual(f.messages, [{ type: 'NTPC_READ_NOTICE', nonce, docNo, due }]);
    assert.deepEqual(f.query('NTPC_SOURCE_CURRENT', nonce), [{ ok: true }]);
    if (action === '關閉') f.$('.gw-ntpc-close').click();
    else f.replace();
    assert.equal(f.$('#gw-ntpc-dialog'), null);
    assert.equal(f.query('NTPC_SOURCE_CURRENT', nonce).some(r => r.ok), false);
    finish({ ok: true, subject: '過期的主旨', body: '過期的原函說明' });
    await flush();
    assert.equal(fields.querySelector('textarea').value, '');
    assert.equal(f.messages.length, 1);
    assert.equal(f.opened, 0);
    assert.equal(f.listeners.size, 0);
  });
}

test('內會存檔有進度，完成後清單顯示件數',async t=>{
  const f=await fixture(t,'InArea'),p=f.press(f.$('.gw-ntpc-save'));
  await flush();
  assert.match(f.$('#gw-ntpc-bar').textContent,/正在開啟原函/);
  assert.equal(f.messages[0].role,'InArea');
  f.query('GWL_FILE_DONE',f.messages[0].nonce,worker,{ok:true,message:'✓ 已存 3 件'});
  await p;
  assert.match(f.$('#gw-ntpc-bar').textContent,/已存 3 件/);
});

test('存檔只交接文號與限辦日期，核對背景來源後限領一次，不會建立簽辦', async t => {
  const f = await fixture(t), save = f.$('.gw-ntpc-save');
  const pending = f.press(save);
  await flush();
  const nonce = f.messages[0].nonce;
  assert.match(nonce, /^[a-f0-9-]{36}$/);
  assert.deepEqual(f.messages, [{ type: 'GWL_FILES', nonce, docNo, due }]);
  assert.equal(f.opened, 1);
  assert.equal(save.textContent, '取消存檔');
  assert.deepEqual(f.query('GWL_CURRENT', 'other'), []);
  assert.deepEqual(f.query('GWL_CURRENT', nonce, { ...worker, tab: { id: 1 } }), []);
  assert.deepEqual(f.query('GWL_CURRENT', nonce, worker, { autoSend: true }), [{ok:true}]);
  assert.deepEqual(f.query('GWL_CURRENT', nonce), []);
  await pending;
  assert.deepEqual(f.query('GWL_CURRENT', nonce), []);
  assert.equal(save.disabled, true);
  await f.press(save);
  assert.match(f.$('.gw-ntpc-save-note').textContent, /核對下載結果/);
  assert.equal(f.messages.length, 1);
  assert.equal(f.opened, 1);
});

for (const action of ['取消', '換列', '離頁', '逾時']) {
  test('存檔等待背景受理時' + action + '會撤銷同一工作，延遲回覆不再開啟原函', async t => {
    const f = await fixture(t), save = f.$('.gw-ntpc-save');
    let finish;
    f.reply = m => m.type === 'GWL_FILES' ? new Promise(resolve => { finish = resolve; }) : {};
    const startedAt = f.now, pending = f.press(save);
    const { nonce } = f.messages[0];
    if (action === '取消') await f.press(save);
    if (action === '換列') f.replace();
    if (action === '離頁') f.w.dispatchEvent(new f.w.Event('pagehide'));
    if (action === '逾時') f.now += 180000;
    finish({ ok: true, startedAt });
    await pending;
    assert.deepEqual(f.messages, [
      { type: 'GWL_FILES', nonce, docNo, due }, { type: 'GWL_CANCEL', nonce },
    ]);
    assert.deepEqual(f.query('GWL_CURRENT', nonce), []);
    assert.equal(f.opened, 0);
    assert.equal(f.listeners.size, 0);
  });
}

test('已開啟原函且尚未領取存檔工作，回查時立即偵測文號變動，不等清單重繪', async t => {
  const f = await fixture(t);
  const pending = f.press(f.$('.gw-ntpc-save'));
  await flush();
  assert.equal(f.opened, 1);
  const { nonce } = f.messages[0];
  f.$('tbody a').textContent = '1159900002';
  assert.deepEqual(f.query('GWL_CURRENT', nonce), [{ ok: false }]);
  await pending;
  assert.deepEqual(f.messages, [
    { type: 'GWL_FILES', nonce, docNo, due }, { type: 'GWL_CANCEL', nonce },
  ]);
  assert.deepEqual(f.query('GWL_CURRENT', nonce), []);
  assert.equal(f.opened, 1);
});

test('按鈕偏好套用於顯示與即時更新，保留擬辦預覽', async t => {
  const f = await fixture(t, 'HdlArea', { post: false, save: false, sign: false, email: false });
  assert.deepEqual(f.order(), []);
  assert.ok(f.$('.gw-ntpc-more .gw-ntpc-preview'));
  f.preferences({ save: false });
  assert.deepEqual(f.order(), ['校網', '寄信', '簽辦']);
  f.preferences({ post: false, sign: false });
  assert.deepEqual(f.order(), ['存檔', '寄信']);
  assert.ok(f.$('.gw-ntpc-more .gw-ntpc-preview'));
  assert.deepEqual(f.messages, []);
});

test('內會、主管會辦陳核、已決待發和待歸保留原清單工具，不混入承辦快捷操作', async t => {
  for (const role of ['InArea', 'SubPreFlowArea', 'DeciWaitSend', 'DeciWaitFill']) {
    const f = await fixture(t, role);
    assert.ok(f.$('.gw-ntpc-copy'), role);
    assert.equal(!!f.$(selector),role==='DeciWaitFill',role);
    assert.equal(f.$('.gw-ntpc-preview,.gw-ntpc-sign'), null, role);
    assert.equal(!!f.$('.gw-ntpc-more'),['DeciWaitFill','SubPreFlowArea'].includes(role),role);
    assert.equal(!!f.$('.gw-ntpc-post'),role==='DeciWaitFill',role);
    assert.equal(!!f.$('.gw-ntpc-save'),role!=='DeciWaitSend',role);
    assert.equal(f.$('.gw-ntpc-approval,.gw-mail-group'),null,role);
    if(role!=='DeciWaitSend')assert.equal(f.$('.gw-ntpc-save').textContent,'存檔');
    assert.ok(f.messages.every(m=>m.type==='GWL_RECHECK'));
  }
});

for(const reason of ['取消','換案','離頁','逾時','取檔失敗']){
  test('已決待歸存檔時遇到'+reason+'，不開啟郵件也不執行歸檔',async t=>{
    const f=await fixture(t,'DeciWaitFill');
    const save=f.$('.gw-ntpc-save');
    assert.equal(f.$('.gw-mail-group,.gw-ntpc-approval'),null);
    assert.ok(f.$('.gw-ntpc-gmail'));
    save.click();
    assert.equal(f.messages.length,0);
    const pending=f.press(save);
    await flush();
    const {nonce}=f.messages[0];
    assert.deepEqual(f.messages,[{type:'GWL_FILES',nonce,docNo,due,role:'DeciWaitFill'}]);
    if(reason==='取消')await f.press(save);
    if(reason==='換案')f.replace();
    if(reason==='離頁')f.w.dispatchEvent(new f.w.Event('pagehide'));
    if(reason==='逾時')f.now+=180000;
    f.query('GWL_FILE_DONE',nonce,worker,{ok:reason!=='取檔失敗',message:'測試回覆'});
    await pending;
    assert.equal(f.opened,1);
    assert.equal(f.messages.some(m=>m.type.startsWith('NTPC_')),false);
    assert.equal(f.messages.at(-1).type,reason==='離頁'?'GWL_FILES':'GWL_CANCEL');
    assert.equal(f.$('.gw-ntpc-archive-dialog'),null);
  });
}

test('自校研習對應與臨時選分類都使用本案附件，不沿用別校代碼',async t=>{
  for(const mode of ['auto','manual']){
    const f=await fixture(t),home='https://demo.ntpc.edu.tw/platform/home.php';
    const schoolBoard={home,categories:{731:'研習與進修'},routes:mode==='auto'?{training:'731'}:{}};
    f.w.GW_APPLY_CONFIG({createUrl:home,schoolBoard});
    f.reply=msg=>msg.type==='NTPC_READ_NOTICE'?{ok:true,subject:'教師研習',body:'一、示範說明。'}:{ok:true};
    f.press(f.$('.gw-ntpc-post'));await flush();
    const menu=f.$('.gw-notice select');
    if(mode==='manual'){
      assert.equal(f.messages.at(-1).type,'NTPC_NOTICE_CARD');
      menu.value='731';menu.dispatchEvent(new f.w.Event('change'));
      await f.press(f.$('.gw-ntpc-trial'));await flush();
    }
    const transfer=f.messages.at(-1);
    assert.equal(transfer.type,'NTPC_DIRECT');
    assert.equal(transfer.home,home);
    assert.equal(transfer.label,'研習與進修');
    assert.equal(transfer.notice.code,'731');
    assert.equal(transfer.filesFor,f.messages[0].nonce);
  }
});

test('清單按校網只採用學校自訂關鍵字順序，無命中才用一般公告',async t=>{
  for(const [subject,code] of [['學生閱讀講座','222'],['教師研習','333'],['學生講座','111'],['新生報到','111'],['新北學科競賽','111']]){
    const f=await fixture(t),home='https://demo.ntpc.edu.tw/platform/home.php';
    const schoolBoard={home,categories:{111:'校園消息',222:'閱讀推廣',333:'進修公告'},
      routes:{general:'111',custom1:'222',training:'333'},
      rules:[{id:'custom1',label:'圖書館',keywords:'閱讀、書展'},{id:'training',label:'研習',keywords:'研習、閱讀'}]};
    f.w.GW_APPLY_CONFIG({createUrl:home,schoolBoard});
    f.reply=msg=>msg.type==='NTPC_READ_NOTICE'?{ok:true,subject,body:'一、示範說明。'}:{ok:true};
    f.press(f.$('.gw-ntpc-post'));await flush();
    const m=f.messages.at(-1);
    assert.equal(m.type,'NTPC_DIRECT');
    assert.equal(m.notice.code,code,subject);
    assert.equal(m.label,schoolBoard.categories[code]);
    assert.equal(m.filesFor,f.messages[0].nonce);
  }
});
