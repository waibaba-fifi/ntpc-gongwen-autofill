// node test/ntpc-stage5.js — 離線清單測試。只使用程式產生的表格與虛構資料。
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, ResourceLoader, VirtualConsole } = require('jsdom');

const host = 'https://doc2-4.ntpc.gov.tw';
const clerk = {
  url: host + '/NTPC_SOD20/OD40/OD4000040_2.ASPX',
  tabs: { HdlArea: '承辦', InArea: '內會', DeciWaitSend: '已決待發', DeciWaitFill: '已決待歸' },
  width: 70,
  headers: ['序號', '選取', '類別', '紙/線', '公文文號', '主旨', '限辦日期', '收創日期', '狀態',
    '承辦單位', '', '承辦人員', '陳核流程', '會辦機關', '會辦單位', '會辦人員'],
};
const manager = {
  url: host + '/NTPC_SOD20/OD40/OD4000080_2.ASPX',
  tabs: { WaitAuditArea: '待審核', WaitSendDocArea: '待分文', WaitChangeSendArea: '改分',
    SubPreFlowArea: '會辦陳核', CanCancelDeciArea: '可取消決行' },
  width: 59,
  headers: ['序號', '選取', '類別', '速', '紙/線', '狀態', '公文文號', '主旨', '限辦日期',
    '承辦單位', '', '承辦人員', '上一流程送出時間', '收創日期', '狀態', '陳核流程',
    '會辦機關', '會辦單位', '會辦人員', '決行日期', '決行人員'],
};
const grid = '#G_ctl00xMainPlacexugPARAMETER';
const tabPrefix = 'ctl00_MainPlace_bbtnHead';
const preview = 'button.gw-ntpc-preview';
const dialog = '#gw-ntpc-dialog';
const example = '1159900001';
const other = String(Number(example) + 1);
const subject = '示範教師增能工作坊';
const scripts = JSON.parse(fs.readFileSync(path.join(__dirname,'../extension/manifest.json'),'utf8')).content_scripts[0].js.map((name) =>
  fs.readFileSync(path.join(__dirname, '..', 'extension', name), 'utf8'));

function rocDay(delta) {
  const d = new Date();
  d.setDate(d.getDate() + delta);
  return [d.getFullYear() - 1911, d.getMonth() + 1, d.getDate()].map((v) => String(v).padStart(2, '0')).join('/');
}

function cells(role, data) {
  return Array.from({ length: role.width }, (_, index) => {
    const tag = data && index !== 0 ? 'td' : 'th';
    const label = role.headers[index];
    const text = data ? data[label] || '' : label || '';
    return '<' + tag + (label ? '' : ' style="display:none"') + '>' + text + '</' + tag + '>';
  }).join('');
}

function row({ role = clerk, no = example, title = subject, due = rocDay(1), link, index = 1 } = {}) {
  const id = 'demo_' + index + '_CNO_CODE';
  return '<tr>' + cells(role, {
    序號: index, 選取: '<input type="checkbox">', 類別: '收文', '紙/線': '線',
    公文文號: '<div id="' + id + '">' + (link ?? '<a href="#">' + no + '</a>') + '</div>',
    主旨: title, 限辦日期: due, 收創日期: rocDay(-20), 狀態: '示範狀態', 承辦單位: '示範處室',
    決行日期: rocDay(-1), 決行人員: '僅測欄名',
  }) + '</tr>';
}

function page(role, active, rows) {
  const tabs = Object.entries(role.tabs).map(([key, label]) =>
    '<input type="button" id="' + tabPrefix + key + '" value="' + label + '(' + (rows ? 1 : 0) +
    ')" class="' + (key === active ? 'glossyButtonHover' : 'glossyButton') + '">').join('');
  return '<!doctype html><html><body><form><table id="tblHead"><tr><td>' + tabs +
    '</td></tr></table><table id="ctl00xMainPlacexugPARAMETER_main">' +
    '<tr><th>限辦日期</th></tr><tr><td><table id="' + grid.slice(1) + '"><thead><tr>' +
    cells(role) + '</tr></thead><tbody>' + rows + '</tbody></table></td></tr></table>' +
    '<button type="submit" id="send">送出</button></form></body></html>';
}

// jsdom 的 frame 只取記憶體中的測試字串。所有其他資源均拒絕，不呼叫預設下載器。
async function fixture(t, { role = clerk, tab = 'HdlArea', rows = row(), frame = false, url = role.url, beforeLoad } = {}) {
  const html = page(role, tab, rows);
  const effects = [];
  const block = (name) => () => effects.push(name);
  class Offline extends ResourceLoader {
    fetch(route) {
      if (frame && route === url) return Promise.resolve(Buffer.from(html));
      effects.push('unexpected resource');
      return null;
    }
  }
  const vc = new VirtualConsole();
  vc.on('jsdomError', (err) => effects.push(err.message));
  const shell = '<!doctype html><frameset><frame id="FUNC" name="FUNC" src="' + url + '"></frameset>';
  const dom = new JSDOM(frame ? shell : html, {
    url: frame ? host + '/ntpc_sod20/OdMainFrame.aspx' : url, runScripts: 'outside-only',
    pretendToBeVisual: true, virtualConsole: vc, resources: new Offline(),
  });
  t.after(() => { dom.window.close(); assert.deepEqual(effects, []); });
  if (frame) await new Promise((resolve) => dom.window.addEventListener('load', resolve, { once: true }));
  const w = frame ? dom.window.frames[0] : dom.window;
  const doc = w.document;
  const $ = (sel) => doc.querySelector(sel);
  const all = (sel) => [...doc.querySelectorAll(sel)];
  // jsdom 不做畫面排版，模擬可見欄及隱藏欄。
  w.HTMLElement.prototype.getClientRects = function () {
    return this.isConnected && !this.closest('[hidden],[style*="display:none"]') ? [this.getBoundingClientRect()] : [];
  };
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.chrome = {
    runtime: { id: 'offline', sendMessage: m=>m.type==='GWL_RECHECK'?Promise.resolve({ok:false}):block('background')() },
    storage: {
      local: { get: async (_, cb) => { if (cb) cb({}); return {}; }, set: block('storage'), remove: block('remove') },
      onChanged: { addListener() {} },
    },
  };
  w.fetch = w.XMLHttpRequest.prototype.open = w.open = block('network or navigation');
  w.HTMLFormElement.prototype.submit = w.HTMLFormElement.prototype.requestSubmit = block('form submission');
  doc.addEventListener('submit', (e) => { e.preventDefault(); effects.push('submit'); });
  doc.addEventListener('click', (e) => {
    if (e.target.closest('#send, input[type=checkbox], ' + grid + ' td a')) {
      e.preventDefault();
      effects.push('native control');
    }
  }, true);
  const checked = Array.from(all('input[type=checkbox]'));
  t.after(() => assert.ok(checked.every((el) => !el.checked)));
  beforeLoad?.(w);
  for (const source of scripts) w.eval(source);
  await settle();
  return { w, $, all, shell: dom.window.document };
}

// 包含清單重繪的合併延遲，亦用於驗證應持續為空的畫面。
const settle = () => new Promise((resolve) => setTimeout(resolve, 130));

for (const role of [clerk, manager]) {
  test((role === clerk ? '承辦人' : '主管') + '各分頁的空表可辨認，切換只更新 class', async (t) => {
    const { $, all } = await fixture(t, { role, tab: null, rows: '' });
    for (const [id, label] of Object.entries(role.tabs)) {
      for (const btn of all('#tblHead input')) btn.className = 'glossyButton';
      $('#' + tabPrefix + id).className = 'glossyButtonHover';
      await settle();
      assert.ok($('#gw-ntpc-bar')?.textContent.includes(label), label);
      assert.equal($(preview), null);
      assert.equal($('.gw-due-pill'), null);
      assert.equal($('.gw-btn.sign, .gw-btn.archive, .gw-btn.batch-archive'), null);
    }
  });
}

test('真實結構的 FUNC 子框架中只有最內層承辦列能預覽，日期取限辦欄', async (t) => {
  const due = rocDay(1);
  const nested = row({ no: other, title: '<table><tr><td>示範子表</td></tr></table>', index: 2 });
  const summary = '<tr><td colspan="70">總計</td></tr>';
  const { $, all, shell } = await fixture(t, { frame: true, rows: row({ due }) + nested + summary });
  assert.equal(shell.querySelector(preview), null);
  assert.equal(all(preview).length, 1);
  assert.equal($(preview).type, 'button');
  assert.equal($(preview).closest('tr'),null);
  assert.ok($(preview).closest('.gw-ntpc-more'));
  assert.equal($('.gw-ntpc-case').value,example);
  assert.equal($('.gw-ntpc-clerk').closest('tr').cells[0].tagName, 'TH');
  assert.equal($('.gw-ntpc-clerk').closest('tr').cells[4].querySelector('a').textContent, example);
  assert.equal(all('.gw-due-pill').length, 2);
  assert.equal($('.gw-due-pill').closest('td').cellIndex, 6);
  assert.match($('.gw-due-pill').textContent, /明天|明日/);
  $(preview).click();
  await settle();
  const text = $(dialog)?.textContent || '';
  for (const value of [example, subject, due, '教師研習']) assert.ok(text.includes(value), value);
  assert.deepEqual(all(dialog + ' details button').map((b) => b.textContent),
    ['複製內文', '複製無障礙 HTML']);
  assert.equal($(dialog + ' details input[type=checkbox]'), null);
  assert.equal($(dialog + ' .gw-ntpc-trial'), null, '沒有訊息接收端時只提供本機操作');
  assert.ok(all(dialog + ' details input, ' + dialog + ' details textarea').every(el => el.value === ''));
  assert.ok(!text.includes(other) && !text.includes('示範子表'));
  $('.gw-ntpc-close').click();
  await settle();
  assert.equal($(dialog), null);
});

test('承辦文號下僅送校網、存檔、簽辦，更多工具可切換案件核對擬辦、主旨與限辦日',async t=>{
  const title='示範學生競賽',due=rocDay(-2);
  const { $,all }=await fixture(t,{frame:true,rows:row()+row({no:other,title,index:2,due})});
  assert.equal(all('.gw-ntpc-clerk').length,2);
  for (const wrap of all('.gw-ntpc-clerk')) {
    assert.equal(wrap.closest('td').cellIndex,4);
    assert.deepEqual([...wrap.querySelectorAll('button,.gw-ntpc-sign')].map(el=>
      el.classList.contains('gw-ntpc-sign')?'簽辦':el.textContent),['校網','存檔','寄信','簽辦']);
  }
  assert.equal($(grid+' .gw-ntpc-copy,'+grid+' .gw-ntpc-preview'),null);
  assert.equal(all('.gw-ntpc-tools .gw-ntpc-copy').length,1);
  assert.equal(all('.gw-ntpc-due').length,2);
  assert.ok($('.gw-ntpc-due.over'));
  $('.gw-ntpc-more summary').click();
  const picker=$('.gw-ntpc-case');
  picker.value=other;
  $(preview).click();
  for (const value of [other,title,due]) assert.ok($(dialog).textContent.includes(value));
  assert.ok(!$(dialog).textContent.includes(subject));
  $('.gw-ntpc-close').click();
  assert.equal($(dialog),null);
  picker.value=example;
  $(preview).click();
  assert.ok($(dialog).textContent.includes(subject));
  $('.gw-ntpc-close').click();
  picker.value=other;
  $(grid+' > tbody').rows[1].cells[5].textContent='已換案';
  $(preview).click();
  assert.equal($(dialog),null);
});

test('換頁短暫無選取或重複選取時保留工具列位置，舊列和舊批次入口立即失效', async t=>{
  const {$,w}=await fixture(t,{frame:true,tab:'DeciWaitFill'});
  const bar=$('#gw-ntpc-bar'),tools=$('.gw-ntpc-tools'),batch=$('.batch-archive');
  assert.ok(batch && tools && bar);
  const selected=$('#'+tabPrefix+'DeciWaitFill'),next=$('#'+tabPrefix+'InArea');
  for (const change of [
    ()=>{next.className='glossyButtonHover';},
    ()=>{selected.className=next.className='glossyButton';},
    ()=>{next.className='glossyButtonHover';}
  ]){
    change();
    await settle();
    assert.ok(!batch.isConnected);
    assert.equal($('.gw-btns,.gw-ntpc-review,.batch-archive'),null);
    assert.equal($('#gw-ntpc-bar'),bar);
    assert.equal($('.gw-ntpc-tools'),tools);
    assert.equal($('.gw-ntpc-tools button').disabled,true);
  }
  $(grid+' > tbody').innerHTML=row({no:other});
  await settle();
  assert.ok($('.gw-ntpc-review'));
  assert.equal($('.gw-ntpc-tools'),tools);
  assert.equal($('.gw-ntpc-tools button').disabled,false);
  assert.match(bar.textContent,/內會/);
  assert.equal(w.GW_NTPC_UPDATE_CLEANUP(),true);
  assert.equal($('.gw-ntpc-dock,.gw-ntpc-tools,#gw-ntpc-bar'),null);
});

test('分頁延遲啟用、失去唯一選取與已決待歸均不沿用承辦預覽', async (t) => {
  const { $, all } = await fixture(t, { tab: null });
  assert.equal($(preview), null);
  $('#' + tabPrefix + 'HdlArea').className = 'glossyButtonHover';
  await settle();
  assert.equal(all(preview).length, 1);
  $(preview).click();
  await settle();
  assert.ok($(dialog));
  $('#' + tabPrefix + 'DeciWaitFill').className = 'glossyButtonHover';
  await settle();
  assert.equal($(preview), null);
  assert.equal($(dialog), null);
  $('#' + tabPrefix + 'HdlArea').className = 'glossyButton';
  await settle();
  assert.equal($(preview), null);
  assert.equal($('.gw-btn.archive, .gw-btn.batch-archive'), null);
  // 回到承辦時先切換外觀再更換資料列。舊的已決清單不能立刻成為承辦預覽。
  $(grid + ' > tbody').innerHTML = row({ no: other });
  await settle();
  $('#' + tabPrefix + 'DeciWaitFill').className = 'glossyButton';
  $('#' + tabPrefix + 'HdlArea').className = 'glossyButtonHover';
  await settle();
  assert.equal($(preview), null);
  $(grid + ' > tbody').innerHTML = row();
  await settle();
  assert.equal(all(preview).length, 1);
});

test('局部換列清除舊視窗，舊按鈕無效，重繪及重複載入不疊加', async (t) => {
  const { $, all, w } = await fixture(t);
  const old = $(preview);
  old.click();
  await settle();
  assert.ok($(dialog));
  $(grid + ' > tbody').innerHTML = row({ no: other, title: '示例學生競賽', due: rocDay(-1) });
  await settle();
  assert.equal($(dialog), null);
  old.click();
  await settle();
  assert.equal($(dialog), null);
  w.eval(scripts.at(-1));
  await settle();
  assert.equal(all(preview).length, 1);
  assert.equal(all('#gw-ntpc-bar').length, 1);
  assert.equal(all('.gw-due-pill').length, 1);
  assert.match($('.gw-due-pill').textContent, /逾期/);
  $(preview).click();
  await settle();
  assert.ok($(dialog).textContent.includes(other));
  assert.ok(!$(dialog).textContent.includes(example));
});

test('文號異常、重複文號及缺少必要表頭時不建立可操作入口', async (t) => {
  const { $ } = await fixture(t, { rows: row({ no: '短碼' }) + row({ no: other, index: 2, link: other }) });
  assert.equal($(preview), null);
  $(grid + ' > tbody').innerHTML = row() + row({ index: 2 });
  await settle();
  assert.equal($(preview), null);
  $(grid + ' > tbody').innerHTML = row();
  $(grid + ' thead tr').cells[5].textContent = '其他欄';
  await settle();
  assert.equal($(preview), null);
});

for(const tab of ['WaitAuditArea','SubPreFlowArea']){
  test('主任清單不依賴固定欄數、決行日期或承辦單位 · '+tab,async t=>{
    const {$,all}=await fixture(t,{role:manager,tab,rows:row({role:manager}),beforeLoad(w){
      const table=w.document.querySelector(grid);
      for(const tr of table.rows)tr.deleteCell(-1);
      for(const th of table.tHead.rows[0].cells)if(['承辦單位','決行日期','收創日期'].includes(th.textContent.trim()))th.hidden=true;
    }});
    assert.equal(all('.gw-ntpc-review').length,1);
    assert.match($('#gw-ntpc-bar').textContent,/可核稿 1 件/);
    assert.equal($('.gw-ntpc-sign,.gw-btn.archive,.gw-btn.batch-archive'),null);
  });
}
test('主管的兩個狀態及決行日期均不產生歸檔或擬辦入口', async (t) => {
  const { $ } = await fixture(t, { role: manager, tab: 'WaitAuditArea', rows: row({ role: manager }) });
  assert.match($('#gw-ntpc-bar').textContent, /待審核/);
  assert.equal($(preview), null);
  assert.equal($('.gw-btn.sign, .gw-btn.archive, .gw-btn.batch-archive'), null);
});

test('限辦日期無效或超過三日均不因其他日期誤標到期', async (t) => {
  const rows = row({ due: '待查' }) + row({ no: other, due: rocDay(10), index: 2 });
  const { $ } = await fixture(t, { rows });
  assert.equal($('.gw-due-pill'), null);
});

test('依實際欄位辨認列標題，錯欄、合併欄與無效日期都不能誤判', async (t) => {
  const { $ } = await fixture(t, { rows: row({ due: '115/02/30' }) });
  assert.equal($('.gw-due-pill'), null);
  $(preview).click();
  assert.match($(dialog).textContent, /限辦日期 待核對/);
  const body = $(grid + ' > tbody');
  body.rows[0].cells[5].colSpan = 2;
  await settle();
  assert.equal($(preview), null);
  assert.equal($(dialog), null);
  body.innerHTML = row().replace('<td>' + subject + '</td>', '<th>' + subject + '</th>');
  await settle();
  assert.ok($(preview));
  body.innerHTML = row().replace('<th>1</th>', '<td>1</td>');
  await settle();
  assert.ok($(preview));
});

test('連線失效或切頁尚未重繪，立即點舊按鈕也不開啟預覽', async (t) => {
  const { $, w } = await fixture(t);
  const button = $(preview);
  $('#' + tabPrefix + 'HdlArea').className = 'glossyButton';
  button.click();
  assert.equal($(dialog), null);
  $('#' + tabPrefix + 'HdlArea').className = 'glossyButtonHover';
  await settle();
  delete w.chrome.runtime.id;
  $(preview).click();
  assert.equal($(dialog), null);
  assert.equal($(preview), null);
  assert.match($('#gw-ntpc-bar').textContent, /連線已變更/);
});

test('錯誤路徑、其他主機和舊版桃園頁都不載入清單功能', async (t) => {
  for (const url of [clerk.url + '/other', clerk.url.replace('doc2-4.ntpc.gov.tw', 'example.invalid'),
    'https://odis.tycg.gov.tw/USER/USER_LIST_WORK.aspx']) {
    const { $ } = await fixture(t, { url });
    assert.equal($('#gw-ntpc-bar, .gw-btns, .gw-toggle, .gw-due-pill'), null);
  }
});

test('通知工具只整理手填公開內容，保留三層清單，不連網或自動複製', async (t) => {
  const { $, w, all } = await fixture(t);
  const copies = [];
  Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async text => copies.push(text) } });
  // 只在 jsdom 單元測試攔存通知工具的本機回呼，不更動正式腳本和瀏覽器事件。
  const callbacks = new Map();
  const bind = w.HTMLButtonElement.prototype.addEventListener;
  w.HTMLButtonElement.prototype.addEventListener = function (type, fn, options) {
    if (type === 'click' && this.closest('details')) callbacks.set(this.textContent, fn);
    return bind.call(this, type, fn, options);
  };
  $(preview).click();
  const box = dialog + ' details';
  const output = $(box + ' .gw-draft');
  $(box + ' input').value = '示範公開活動';
  const content = '一、研習訂於116年1月4日上午9時辦理。\n（一）參加方式\n1.示範 <測試>';
  $(box + ' textarea').value = content;
  for (const b of all(box + ' button')) b.click();
  assert.deepEqual(copies, []);
  assert.equal(output.textContent, '');
  const run = name => callbacks.get(name)({ isTrusted: true });
  await run('複製內文');
  await run('複製無障礙 HTML');
  assert.equal(copies[0], content);
  const html = new w.DOMParser().parseFromString(copies[1], 'text/html');
  assert.match(html.querySelector('ol > li > ol > li > ul > li').textContent, /示範 <測試>/);
  assert.equal(callbacks.has('Email 草稿'),false);
  assert.equal(callbacks.has('Google 日曆連結'),false);
  assert.equal($(box + ' a'), null);
  for (const text of copies) assert.ok(!text.includes(example) && !text.includes(subject));
  $(box + ' textarea').dispatchEvent(new w.Event('input'));
  assert.ok(output.hidden && !output.textContent);
  $(grid + ' > tbody').innerHTML = row({ no: other });
  await run('複製內文');
  assert.equal(copies.length, 2);
  assert.equal($(dialog), null);
});

for (const [role,tab] of [[clerk,'InArea'],[manager,'SubPreFlowArea']]) {
  test(role.tabs[tab]+' 顯示受會、複製與期限，不出現主辦簽辦或歸檔',async t=>{
    const {$,all}=await fixture(t,{role,tab,rows:row({role}),frame:true});
    assert.equal(all('.gw-ntpc-review').length,1);
    assert.equal($('.gw-ntpc-review').closest('[data-ntpc-hide~="sign"]'),null);
    assert.equal(all('.gw-ntpc-copy').length,1);
    assert.equal(all('.gw-ntpc-tools').length,1);
    assert.equal($('.gw-ntpc-sign,.gw-ntpc-preview,.gw-btn.archive'),null);
    assert.ok($('.gw-due-pill'));
    const stale=$('.gw-ntpc-review');
    $(grid+' > tbody').innerHTML=row({role,no:other})+row({role,no:other,index:2});
    await settle();
    assert.equal(stale.isConnected,false);
    assert.equal($('.gw-ntpc-review,.gw-ntpc-copy'),null);
  });
}
test('同列由承辦切成內會，等待資料換列才掛受會按鈕，三種入口互斥',async t=>{
  const {$,all}=await fixture(t,{});
  assert.ok($('.gw-ntpc-sign'));
  assert.equal($('.gw-ntpc-sign').closest('[data-ntpc-hide~="sign"]'),null);
  assert.equal($('.gw-ntpc-review'),null);
  $('#'+tabPrefix+'HdlArea').className='glossyButton';
  $('#'+tabPrefix+'InArea').className='glossyButtonHover';
  await settle();
  assert.equal($('.gw-ntpc-sign,.gw-ntpc-preview,.gw-ntpc-review,.gw-ntpc-copy'),null);
  $(grid+' > tbody').innerHTML=row({no:other});
  await settle();
  assert.equal(all('.gw-ntpc-review').length,1);
  assert.equal(all('.gw-ntpc-copy').length,1);
  assert.equal($('.gw-ntpc-sign,.gw-ntpc-preview'),null);
  $('#'+tabPrefix+'InArea').className='glossyButton';
  $('#'+tabPrefix+'DeciWaitSend').className='glossyButtonHover';
  $(grid+' > tbody').innerHTML=row();
  await settle();
  assert.ok($('.gw-ntpc-copy'));
  assert.equal($('.gw-ntpc-sign,.gw-ntpc-preview,.gw-ntpc-review,.gw-btn.archive'),null);
});

test('FUNC 已決待歸同時掛載單案與批次核對，預設全不勾，切到待發即停用', async t => {
  // 只在 jsdom 留下小幫手的回呼與封閉核對窗參照。依 manifest 載入實際清單、歸檔核心與介面。
  const clicks = new WeakMap(), roots = new WeakMap();
  const single = '.gw-btn.archive', batch = '.gw-btn.batch-archive', host = '.gw-ntpc-archive-dialog';
  const { $, all, shell } = await fixture(t, {
    frame: true, tab: 'DeciWaitFill',
    beforeLoad(w) {
      const proto = w.HTMLElement.prototype;
      const { addEventListener, attachShadow } = proto;
      proto.addEventListener = function (type, listener, ...rest) {
        if (type === 'click' && this.tagName === 'BUTTON') clicks.set(this, listener);
        return addEventListener.call(this, type, listener, ...rest);
      };
      proto.attachShadow = function (options) {
        const root = attachShadow.call(this, options);
        roots.set(this, root);
        return root;
      };
    },
  });
  const press = el => clicks.get(el).call(el, { isTrusted: true, stopPropagation() {}, preventDefault() {} });
  const open = (button, label, numbers) => {
    press(button);
    const root = roots.get($(host));
    assert.equal(root.querySelector('dialog[open]').getAttribute('aria-label'), label);
    assert.deepEqual([...root.querySelectorAll('input[type=checkbox]')].map(el => [el.id, el.checked, el.disabled]),
      numbers.map(no => ['gw-arch-' + no, false, true]));
    assert.match(root.querySelector('dialog').textContent, /目前僅供核對/);
    assert.equal(root.querySelector('#gw-bm-go').disabled, true);
    return root;
  };
  assert.equal(shell.querySelector(single + ',' + batch), null);
  assert.equal($('.gw-ntpc-sign,.gw-ntpc-preview,.gw-ntpc-review'), null);
  assert.equal(all(single).length, 1);
  assert.equal($(single).closest('[data-ntpc-hide~="archive"]'), null);
  assert.equal($(single).closest('td').querySelector('a').textContent, example);
  assert.equal(all(batch).length, 1);
  assert.equal($(batch).parentNode, $('#gw-ntpc-bar').parentNode);
  assert.equal($(batch).closest('form'), null);
  assert.equal($(batch).textContent, '批次歸檔 (1)');
  const one = open($(single), '單筆歸檔核對', [example]);
  assert.ok(one.querySelector('.gw-batch-subj').textContent.includes(subject));
  press(one.querySelector('#gw-bm-cancel'));
  assert.equal($(host), null);

  $(grid + ' > tbody').insertAdjacentHTML('beforeend', row({ no: other, index: 2, title: '第二件示範活動' }));
  $('#' + tabPrefix + 'DeciWaitFill').value = '已決待歸(2)';
  await settle();
  assert.equal(all(single).length, 2);
  assert.equal(all(batch).length, 1);
  assert.equal($(batch).textContent, '批次歸檔 (2)');
  const stale = $(batch);
  const both = open(stale, '批次歸檔核對', [example, other]);
  assert.equal(both.querySelector('.tools').hidden, false);
  assert.ok(both.querySelector('#gw-bm-all') && both.querySelector('#gw-bm-none'));
  $('#' + tabPrefix + 'DeciWaitFill').className = 'glossyButton';
  $('#' + tabPrefix + 'DeciWaitSend').className = 'glossyButtonHover';
  await settle();
  assert.equal($(single + ',' + batch), null);
  assert.match(both.querySelector('#gw-bm-live').textContent, /已變更/);
  assert.ok([...both.querySelectorAll('.original')].every(el => el.disabled));
  press(both.querySelector('#gw-bm-cancel'));
  $(grid + ' > tbody').innerHTML = row();
  await settle();
  assert.match($('#gw-ntpc-bar').textContent, /已決待發/);
  assert.ok($('.gw-ntpc-copy'));
  assert.equal($(single + ',' + batch), null);
  press(stale);
  assert.equal($(host), null);
});
