// node test/ntpc-stage6-panel.js — RPage 新稿的純離線模擬，所有文字、日期及檔案為虛構資料。
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { JSDOM, VirtualConsole } = require('jsdom');

const read = (file) => fs.readFileSync(path.join(__dirname, '../extension', file), 'utf8');
const url = 'https://www.chshs.ntpc.edu.tw/platform/home.php';
const manifest = JSON.parse(read('manifest.json'));
const scripts = require('node:vm').runInNewContext(read('edition.js')+'\nGW_EDITION.schoolScripts');
const id = 'abcdefghijklmnopabcdefghijklmnop';
const sender = { id, url: 'chrome-extension://' + id + '/background.js' };
const { categories, draftPage } = require('./ntpc-stage6-draft');
const form = '#C11_RightList_FullForm';
const title = '#TB_pt_name';
const body = '#pt_FCKeditor2_fckid_text';
const detail = '#C11_RightList_s_sm_div_detail';
const selected = '[id^="C11_RightList_parlist_rcg_"]';
const menu = '#C11_RightList_parlist_rcg';
const modeText = '#pt_FCKeditor2_fcktext';
const modeHtml = '#pt_FCKeditor2_fckHTML';
const check = '#pt_acti1';
const review = '#gw-ntpc-notice-review';
const demo = { title: '示範校園活動', body: '活動簡介\n歡迎自由參加。', mode: 'text' };
function fixture(t, code = '159', pageUrl = url) {
  const forbidden = [];
  const unexpected = (name) => () => { forbidden.push(name); };
  const vc = new VirtualConsole();
  vc.on('jsdomError', (err) => forbidden.push(err.message));
  // 不啟用外部資源載入。僅執行本機 manifest 列出的 RPage 腳本。
  const dom = new JSDOM(draftPage(code), {
    url: pageUrl, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc,
  });
  const w = dom.window;
  const doc = w.document;
  const $ = (s) => doc.querySelector(s);
  const all = (s) => [...doc.querySelectorAll(s)];
  // 模擬曾經開啟附件頁籤後返回基本資料。未開過時尚無這三個輸入欄。
  function loadAttachments() {
    $('#C11_RightList_sm_div_ptattach').innerHTML = `
      <input type="file" id="C11_RightList_ptaFile_0" name="ptaFile_0">
      <input type="file" id="C11_RightList_ptaFile_1" name="ptaFile_1">
      <input type="file" id="C11_RightList_ptazip" name="ptazip" accept="application/zip">
      <button type="button">上傳更多附件</button>`;
  }
  const verification = [];
  const writes = [];
  const handlers = [];
  let permission = true;
  t.after(() => {
    w.close();
    assert.deepEqual(forbidden, [], '試填不應觸發提交、取消、上傳、連線、儲存或輸出資料');
  });
  w.HTMLElement.prototype.getClientRects = function () {
    return this.isConnected && !this.closest('[hidden],[inert],[style*="display:none"]') ?
      [this.getBoundingClientRect()] : [];
  };
  if (!('innerText' in w.HTMLElement.prototype)) {
    Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
  }
  w.Element.prototype.scrollIntoView = () => {};
  w.open = w.fetch = w.XMLHttpRequest.prototype.open = w.navigator.sendBeacon = unexpected('外部請求');
  w.HTMLFormElement.prototype.submit = w.HTMLFormElement.prototype.requestSubmit = unexpected('提交表單');
  w.Storage.prototype.setItem = unexpected('持久儲存');
  doc.addEventListener('submit', (e) => { e.preventDefault(); forbidden.push('提交事件'); }, true);
  doc.addEventListener('click', (e) => {
    if (e.target.closest('a,button,input[type=button],input[type=submit],input[type=file]')) {
      e.preventDefault();
      forbidden.push('觸發非試填按鈕');
    }
  }, true);
  for (const kind of ['change', 'input']) {
    doc.addEventListener(kind, (e) => {
      if (e.target.matches('input[type=file]')) forbidden.push('選取附件');
      if (e.target.matches(title + ',' + body)) {
        if (!$(check)?.checked || $('#pt_acti2')?.checked) forbidden.push('未預選有效');
        writes.push(e.target.id);
      }
    }, true);
  }
  w.chrome = {
    runtime: {
      id, getManifest: () => manifest, getURL: (s) => 'chrome-extension://' + id + '/' + s,
      onMessage: { addListener: (f) => handlers.push(f) },
      async sendMessage(msg) {
        if (msg.type === 'NTPC_CANCEL') return { ok: true };
        if (msg.type !== 'NTPC_VERIFY') {
          forbidden.push('非驗證訊息');
          return { ok: false };
        }
        verification.push({ ...msg });
        return permission ? { ok: true } : { ok: false, message: '模擬授權已失效' };
      },
    },
    storage: { local: { get: async () => ({}), set: unexpected('永久寫入'), remove: unexpected('移除資料') } },
  };
  if (!w.crypto.randomUUID) w.crypto.randomUUID = randomUUID;
  for (const source of scripts) w.eval(read(source));
  assert.equal(handlers.length, 1, '須依 manifest 安裝唯一的 RPage 訊息接收器');

  function send(message, from = sender) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(message.type + ' 等待訊息回應逾時')), 3000);
      function done(reply) {
        clearTimeout(timer);
        resolve(reply);
      }
      try {
        const reply = handlers[0](w.JSON.parse(JSON.stringify(message)), from, done);
        if (reply?.then) reply.then(done, reject);
        else if (reply !== true) done(reply);
      } catch (err) {
        clearTimeout(timer);
        reject(err);
      }
    });
  }
  const nonce = randomUUID();
  const probe = () => send({ type: 'NTPC_PROBE', nonce, code });
  const makeFill = (targetId, change = {}) => ({
    type: 'NTPC_FILL', nonce, targetId, startedAt: Date.now(), notice: { ...demo, code, ...change },
  });
  async function prepare() {
    const reply = await probe();
    assert.equal(reply?.ok, true, reply?.message || '找不到空白新稿');
    assert.match(reply.targetId, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i);
    assert.ok($(check).checked);
    assert.ok(!$(title).value && !$(body).value);
    return makeFill(reply.targetId);
  }
  function snapshot() {
    return all(form + ' input,' + form + ' textarea,' + form + ' select').map((el) =>
      [el.id, el.name, el.value, el.checked, el.files?.length]);
  }
  return { w, $, all, nonce, send, probe, makeFill, prepare, snapshot, verification, writes, loadAttachments,
    deny: () => { permission = false; } };
}

function denied(reply) {
  assert.equal(reply?.ok, false, '應明確回報試填停止');
  assert.ok(reply.message && typeof reply.message === 'string', '應提供可理解的停止原因');
}

test('公告用原函主旨，從第一個指定片語起移除，保留活動名稱及完整內文',async t=>{
  const f=fixture(t,'159'),fit=f.w.GW_NOTICE.rpageTitle;
  const head='函轉「數位教學工作坊」（第二場）';
  for(const tail of ['，請貴校派員','； 本局同意核予公假','：請參照附件','請參照公告','、請貴校協助，本局同意辦理','，本局同意辦理，請貴校轉知','。 請 貴校轉知']){
    assert.equal(fit(head+tail),head);
  }
  assert.equal(fit('請貴校轉知研習公告'),'請貴校轉知研習公告');
  assert.equal(fit(head+'，請查照。'),head+'，請查照。');
  const request=await f.prepare(),raw=head+'，本局同意核予公假。';
  request.notice.title=raw;
  const reply=await f.send(request);
  assert.ok(reply.ok,reply.message);
  assert.equal(f.$(title).value,head);
  assert.equal(request.notice.title,raw);
  assert.equal(f.$(body).value,request.notice.body);
});

test('校網長標題依行動版 UTF-8 限制處理，原文和內文不改寫',async t=>{
  const f=fixture(t,'159');
  const fit=f.w.GW_NOTICE.rpageTitle;
  const topic='校園閱讀研習「'+ '示'.repeat(26)+'」教學工作坊';
  const head=topic+'（如附件），請貴校轉知';
  const raw=head+'甲'.repeat(99-head.length)+'ABCDE';
  assert.equal(raw.length,104);
  assert.equal(Buffer.byteLength(raw),302);
  assert.equal(fit(raw),topic);
  const exact='甲'.repeat(82)+'😀';
  assert.equal(Buffer.byteLength(exact),250);
  assert.equal(fit(exact),exact);
  assert.ok(Buffer.byteLength(fit(exact+'甲'))<=250);
  assert.equal(fit('甲'.repeat(82)+'😀甲'),'甲'.repeat(82)+'…');
  const request=await f.prepare();
  request.notice.title=raw;
  const reply=await f.send(request);
  assert.equal(reply.ok,true,reply.message);
  assert.equal(request.notice.title,raw);
  assert.equal(f.$(title).value,topic);
  assert.equal(f.$(body).value,request.notice.body);
  assert.equal(f.$(check).checked,true);
  assert.match(reply.message,/縮短標題/);
});

test('背景辨識保留中的公告只回覆占用狀態，不異動原稿或傳回內容',async t=>{
  const f=fixture(t,'159');
  assert.deepEqual({...await f.send({type:'NTPC_RPAGE_STATUS'})},{occupied:true,blank:true});
  f.$('textarea[name=TB_pt_desc]').value='既有摘要';
  assert.deepEqual({...await f.send({type:'NTPC_RPAGE_STATUS'})},{occupied:true});
  f.$('textarea[name=TB_pt_desc]').value='';
  f.$(title).value='未完成的示範試填';
  f.$(body).value='保留這段示範文字';
  const before=f.snapshot();
  const state=await f.send({type:'NTPC_RPAGE_STATUS'});
  assert.deepEqual({...state},{occupied:true});
  assert.deepEqual(f.snapshot(),before);
  assert.equal(f.verification.length,0);
});

test('RPage 九種公告代碼逐一核對。排除 Close，寫入前預選有效，保留其餘欄位', async (t) => {
  for (const [code, category] of Object.entries(categories)) {
    await t.test(category, async (st) => {
      const f = fixture(st, code);
      const { $, all } = f;
      if (code === '159') f.loadAttachments();
      const fixed = () => f.snapshot().filter(([fieldId]) =>
        !['TB_pt_name', 'pt_FCKeditor2_fckid_text', 'pt_acti1', 'pt_acti2'].includes(fieldId));
      const original = fixed();
      const request = await f.prepare();
      const reply = await f.send(request);
      assert.equal(reply?.ok, true, reply?.message);
      assert.ok(reply.message);
      assert.ok($(check).checked && !$('#pt_acti2').checked);
      assert.ok($(modeText).checked && !$(modeHtml).checked);
      assert.equal($(title).value, demo.title);
      assert.equal($(body).value, demo.body);
      assert.deepEqual(fixed(), original);
      assert.equal($(selected).textContent.trim(), 'Close' + category);
      assert.equal(all(selected).length, 1);
      assert.ok(f.writes.includes('TB_pt_name') && f.writes.includes('pt_FCKeditor2_fckid_text'));
      assert.deepEqual(f.verification.map(msg => msg.consume), [false, true]);
      for (const msg of f.verification) {
        assert.equal(msg.nonce, f.nonce);
        assert.equal(msg.targetId, request.targetId);
        assert.deepEqual(Object.keys(msg).sort(), ['consume', 'nonce', 'targetId', 'type']);
      }
    });
  }
});

test('公告模組精確片段可載入並試填新稿（預選有效），仍須兩次核對', async (t) => {
  const f = fixture(t, '159', url + '#mobilercgptmt');
  const reply = await f.send(await f.prepare());
  assert.equal(reply?.ok, true, reply?.message);
  assert.equal(f.$(title).value, demo.title);
  assert.ok(f.$(check).checked);
  assert.deepEqual(f.verification.map(msg => msg.consume), [false, true]);
});

test('準備後改到其他片段或近似名稱時，不可寫入新稿', async (t) => {
  for (const hash of ['#other', '#MOBILERCGPTMT', '#mobilercgptmt/']) {
    const f = fixture(t);
    const request = await f.prepare();
    const before = f.snapshot();
    f.w.history.replaceState(null, '', hash);
    denied(await f.send(request));
    assert.deepEqual(f.snapshot(), before);
    assert.deepEqual(f.writes, []);
  }
});

test('核對面板與後台表單分離，正式發布須另按，離開新稿後清除面板', async (t) => {
  const f = fixture(t);
  // 僅在模擬頁截取建立時的 closed shadow root，無需替實際程式加入測試入口。
  const attach = f.w.Element.prototype.attachShadow;
  let panel;
  f.w.Element.prototype.attachShadow = function (options) {
    const root = attach.call(this, options);
    if (this.matches(review)) panel = root;
    return root;
  };
  const reply = await f.send(await f.prepare());
  assert.equal(reply?.ok, true, reply?.message);
  const host = f.$(review);
  assert.ok(host && !host.closest('form'));
  assert.equal(host.shadowRoot, null);
  assert.equal(panel.mode, 'closed');
  assert.match(panel.textContent, /研習進修/);
  assert.ok(panel.textContent.includes(demo.title));
  assert.equal(panel.querySelector('input[type=file]').form, null);
  const publish = [...panel.querySelectorAll('button')].find(b => b.textContent === '正式發布');
  assert.equal(publish?.disabled,false);
  publish.click();
  assert.equal(f.$('#pt_acti1').checked,true);
  assert.equal(panel.querySelector('input[type=checkbox]'), null);
  assert.equal(publish.type, 'button');
  assert.match(panel.querySelector('[role=status]').textContent, /正式發布.*提交一次/);
  f.$(form).remove();
  await Promise.resolve();
  assert.equal(f.$(review), null);
});

test('HTML 由純文字轉換，保留段落，標記不能以程式執行', async (t) => {
  const f = fixture(t);
  const request = await f.prepare();
  request.notice.mode = 'html';
  request.notice.body = '甲 & 乙\n<em>僅作純文字</em>';
  const reply = await f.send(request);
  assert.equal(reply?.ok, true, reply?.message);
  const html = f.$(body).value;
  assert.match(html, /&amp;/);
  assert.match(html, /&lt;em&gt;/);
  assert.match(html, /<p[ >]/);
  assert.doesNotMatch(html, /<em>/);
  assert.ok(f.$(modeHtml).checked && !f.$(modeText).checked);
});

test('重複控制項及多分類可試填，舊稿、已有內容與排程異常不覆寫', async (t) => {
  const cases = {
    舊稿: ({ $ }) => { $('h4').textContent = '編輯資訊'; },
    非基本資料頁籤: ({ $ }) => { $('#C11_RightList_sm_basic').className = ''; },
    非詳細說明頁籤: ({ $ }) => { $('#C11_RightList_s_sm_detail').className = ''; },
    同名表單: ({ $ }) => { $(form).after($(form).cloneNode(true)); },
    缺少提交識別: ({ $ }) => $('#AddReturn').remove(),
    工具列名稱錯誤: ({ $ }) => { $('#AddReturn').name = 'movelast'; },
    工具列按鈕重複: ({ $ }) => { $('#addContinue').after($('#addContinue').cloneNode()); },
    不同操作區: ({ $ }) => {
      const other = $('.commbutton').cloneNode();
      $('.commbutton').after(other);
      other.append($('[name=CancelAdd]'));
    },
    缺少標題: ({ $ }) => $(title).remove(),
    標題重複: ({ $ }) => $(title).after($(title).cloneNode()),
    詳細說明唯讀: ({ $ }) => { $(body).readOnly = true; },
    詳細說明隱藏: ({ $ }) => { $(detail).hidden = true; },
    無法切換有效: ({ $ }) => { $(check).disabled = true; },
    代碼錯誤: ({ $ }) => { $(selected).id = 'C11_RightList_parlist_rcg_160'; },
    多分類: ({ $ }) => {
      const added = $(selected).cloneNode(true);
      added.id = 'C11_RightList_parlist_rcg_160';
      added.lastChild.textContent = '校外宣導';
      $(menu).append(added);
    },
    已有資訊編號: ({ $ }) => { $('#TB_pt_part').value = '既有紀錄'; },
    已有標題: ({ $ }) => { $(title).value = '示範既有公告'; },
    已有詳細說明: ({ $ }) => { $(body).value = '示範原內容'; },
    已有網址: ({ $ }) => { $('#TB_pt_url').value = 'https://example.invalid/'; },
    已有圖片: ({ $, w }) => {
      Object.defineProperty($('#C11_RightList_small_Pic'), 'files', { value: [new w.File(['虛構資料'], 'demo.png')] });
    },
    已有第二個附件: ({ $, w, loadAttachments }) => {
      loadAttachments();
      Object.defineProperty($('[name=ptaFile_1]'), 'files', { value: [new w.File(['虛構資料'], 'demo.txt')] });
    },
    已有壓縮檔: ({ $, w, loadAttachments }) => {
      loadAttachments();
      Object.defineProperty($('[name=ptazip]'), 'files', { value: [new w.File(['虛構資料'], 'demo.zip')] });
    },
    排程先後錯誤: ({ $ }) => { $('[name=TB_pt_expire]').value = '2035-03-01'; },
    無效日期: ({ $ }) => { $('[name=TB_pt_rel_date]').value = '2035-02-30'; },
  };
  for (const [label, change] of Object.entries(cases)) {
    await t.test(label, async (st) => {
      const f = fixture(st);
      change(f);
      const before = f.snapshot();
      const reply = await f.probe();
      if(['工具列按鈕重複','不同操作區','標題重複','多分類','已有資訊編號','已有網址'].includes(label)){
        assert.ok(reply.ok,reply.message);
        const result=await f.send(f.makeFill(reply.targetId));
        assert.ok(result.ok,result.message);
        assert.ok(f.$(title).value);return;
      }
      denied(reply?.ok ? await f.send(f.makeFill(reply.targetId)) : reply);
      assert.deepEqual(f.snapshot(), before);
      assert.deepEqual(f.writes, []);
    });
  }
});

test('新稿重繪與排程異動仍可試填，已手寫內容保留', async (t) => {
  const cases = {
    預設摘要: ({ $ }) => { $('[name=TB_pt_desc]').value='校網預設摘要'; },
    其他文字區: ({ $ }) => { $('[name=TB_pt_detail_tmp]').value='其他預設文字'; },
    替換表單: ({ $ }) => $(form).replaceWith($(form).cloneNode(true)),
    改用另一個標題欄: ({ $ }) => $(title).replaceWith($(title).cloneNode()),
    改發佈日期: ({ $ }) => { $('[name=TB_pt_rel_date]').value = '2035-04-07'; },
    改下架分: ({ $ }) => { $('[name=ExpireMin]').value = '36'; },
    改資訊狀態: ({ $ }) => { $('#pt_acti2').checked = true; },
    發布身分更動: ({ $ }) => { $('[name=TB_pt_mod_group]').value = '示範處室'; },
    離開新稿: ({ w }) => w.dispatchEvent(new w.Event('pagehide')),
    擴充功能失效: ({ w }) => { w.chrome.runtime.id = undefined; },
    改模式: ({ $ }) => { $(modeHtml).checked = true; },
    已手寫內容: ({ $ }) => { $(body).value = '編輯中的虛構稿'; },
    同代碼改名: ({ $ }) => { $(selected).lastChild.textContent = '營隊競賽'; },
  };
  for (const [label, change] of Object.entries(cases)) {
    await t.test(label, async (st) => {
      const f = fixture(st);
      const request = await f.prepare();
      change(f);
      if(['替換表單','改用另一個標題欄','改發佈日期','改下架分','發布身分更動','預設摘要','其他文字區','改資訊狀態','改模式','同代碼改名'].includes(label)){
        assert.equal((await f.send(request)).ok,true);
        assert.ok(f.$(title).value);
        return;
      }
      const before = f.snapshot();
      denied(await f.send(request));
      assert.deepEqual(f.snapshot(), before);
      assert.deepEqual(f.writes, []);
    });
  }
});

test('身分或分類不符、拒絕授權時停止', async (t) => {
  const cases = {
    交換工作: (req) => { req.nonce = randomUUID(); },
    交換目標: (req) => { req.targetId = randomUUID(); },
    交換分類: (req) => { req.notice.code = '160'; },
    夾帶未審附件: (req) => { req.notice.files = ['demo.txt']; },
    未知模式: (req) => { req.notice.mode = 'publish'; },
    權限失效: (_, f) => f.deny(),
  };
  for (const [label, change] of Object.entries(cases)) {
    await t.test(label, async (st) => {
      const f = fixture(st);
      const request = await f.prepare();
      change(request, f);
      const before = f.snapshot();
      denied(await f.send(request));
      assert.deepEqual(f.snapshot(), before);
      assert.deepEqual(f.writes, []);
    });
  }
});

test('新載入的頁面不能接手上一頁的請求，試填過的工作不能重用', async (t) => {
  const first = fixture(t);
  const request = await first.prepare();
  const next = fixture(t);
  const blank = next.snapshot();
  denied(await next.send(request));
  assert.deepEqual(next.snapshot(), blank);
  const result = await first.send(request);
  assert.equal(result?.ok, true, result?.message);
  const done = first.snapshot();
  denied(await first.send(request));
  assert.deepEqual(first.snapshot(), done);
});

test('相同工作由外部來源傳入時，不得寫入表單或取得試填授權', async (t) => {
  const f = fixture(t);
  const request = await f.prepare();
  const before = f.snapshot();
  const count = f.verification.length;
  const foreign = { id: 'other', url: 'https://other.example.invalid/' };
  const result = await f.send(request, foreign);
  assert.ok(!result?.ok);
  assert.equal(f.verification.length, count);
  assert.deepEqual(f.snapshot(), before);
  assert.deepEqual(f.writes, []);
});

test('填入途中有使用者編輯，停止後保留使用者輸入', async (t) => {
  const f = fixture(t);
  const request = await f.prepare();
  const manual = '示範中途修改';
  f.$(title).addEventListener('input', () => { f.$(body).value = manual; }, { once: true });
  denied(await f.send(request));
  assert.equal(f.$(body).value, manual);
  assert.ok(f.$(check).checked);
});

test('填妥後授權失效，保留新稿（預選有效），明示未提交，不開啟核對面板', async (t) => {
  const f = fixture(t);
  const request = await f.prepare();
  f.$(body).addEventListener('input', f.deny, { once: true });
  const reply = await f.send(request);
  denied(reply);
  assert.match(reply.message, /未提交/);
  assert.ok(f.$(check).checked);
  assert.equal(f.$(title).value, demo.title);
  assert.equal(f.$(body).value, demo.body);
  assert.equal(f.$(review), null);
  denied(await f.send(request));
});
