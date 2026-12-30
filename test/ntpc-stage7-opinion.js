// node test/ntpc-stage7-opinion.js — 完全離線的 SPEED 個人意見模擬，僅使用虛構資料。
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');

const source = fs.readFileSync(path.join(__dirname, '../extension/speed-opinion.js'), 'utf8');
const number = '1159900001';
const demo = '示範擬辦內容';
const unitText = '既有單位意見';
const markup = `<!doctype html><html lang="zh-Hant"><body class="editor-normal">
  <div class="noselect desktop-title">公文文號：${number}</div>
  <form>
    <section hidden><div id="unit-opinion-input" class="comment-text-input-area"
      contenteditable="true">${unitText}</div></section>
    <section class="comment-text-input">
      <div id="flow-opinion-input" class="comment-text-input-area" contenteditable="true"><br></div>
    </section>
    <button>存檔</button><button>陳核</button><button>會辦</button><button>送出</button>
    <button>歸檔</button><button>退件</button>
    <input type="password" hidden>
  </form>
</body></html>`;

function fixture(t,actions=1) {
  const violations = [];
  const unexpected = action => () => { violations.push(action); };
  const console = new VirtualConsole();
  console.on('jsdomError', unexpected('未處理的頁面錯誤'));
  const dom = new JSDOM(markup, {
    url: 'https://example.invalid/SPEED30/SUPERDESK/SUPERDESK/Editor',
    runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: console,
  });
  const w = dom.window;
  const doc = w.document;
  const field = doc.querySelector('#flow-opinion-input');
  const unit = doc.querySelector('#unit-opinion-input');
  const secret = doc.querySelector('input[type=password]');
  const inputs = [];
  t.after(() => {
    w.close();
    assert.deepEqual(violations, [], '不得讀寫驗證欄、操作單位意見或觸發其他動作');
    assert.ok(inputs.length <= actions, '每次操作最多只能送出一次 input 事件');
  });
  w.HTMLElement.prototype.getClientRects = function () {
    return this.isConnected && !this.closest('[hidden]') ? [this.getBoundingClientRect()] : [];
  };
  // jsdom 沒有文字排版，用瀏覽器的換行規則模擬純文字及 br。
  Object.defineProperty(field, 'innerText', { configurable: true, get() {
    return [...field.childNodes].map(n => n.nodeName === 'BR' ? '\n' : n.textContent).join('');
  } });
  for (const node of [secret, field, unit]) {
    Object.defineProperty(node, 'value', { get: unexpected('讀取 value'), set: unexpected('寫入 value') });
  }
  for (const prop of ['innerText', 'textContent', 'innerHTML']) {
    Object.defineProperty(unit, prop, { get: unexpected('讀取單位意見'), set: unexpected('寫入單位意見') });
  }
  for (const type of ['click', 'beforeinput', 'focus', 'change', 'keydown', 'keyup', 'submit']) {
    doc.addEventListener(type, e => { e.preventDefault(); violations.push(type); }, true);
  }
  doc.addEventListener('input', e => {
    if (e.target !== field && e.target !== doc.querySelector('#flow-opinion-input')) violations.push('錯誤的輸入目標');
    inputs.push(e);
  });
  w.HTMLFormElement.prototype.submit = w.HTMLFormElement.prototype.requestSubmit = unexpected('提交');
  w.fetch = w.open = w.navigator.sendBeacon = w.XMLHttpRequest.prototype.open = unexpected('連線');
  w.Storage.prototype.setItem = unexpected('永久寫入');
  w.eval(source);
  const api = w.GW_SPEED_OPINION;
  assert.ok(api && Object.isFrozen(api));
  const inspect = () => api.inspect(doc);
  const fill = (snapshot, text = demo, validate = () => true) => api.fill(doc, snapshot, text, validate);
  return { w, doc, field, unit, secret, inputs, inspect, fill };
}

function denied(reply, attempted = false) {
  assert.equal(reply.ok, false);
  assert.equal(reply.attempted, attempted);
  assert.ok(reply.message);
  assert.doesNotMatch(reply.message, /示範擬辦內容|既有單位意見/);
  if (attempted) assert.match(reply.message, /填入結果待核對/);
}

test('一次寫入多行純文字，分行不解譯標記，對照可見文字及單位意見', async t => {
  const f = fixture(t);
  const snapshot = f.inspect();
  assert.equal(snapshot.ok, true);
  assert.equal(snapshot.field, f.field);
  assert.equal(snapshot.unit, f.unit);
  const checks = [];
  const text = demo + '\r\n\r\n<em>純文字</em> & 檢視';
  const reply = await f.fill(snapshot, text, () => { checks.push(f.inputs.length); return true; });
  assert.ok(reply.ok && reply.attempted);
  assert.doesNotMatch(reply.message, /示範擬辦內容|既有單位意見/);
  assert.equal(f.field.innerText, text.replace(/\r\n/g, '\n'));
  assert.equal(f.field.querySelectorAll('br').length, 2);
  assert.equal(f.field.querySelector('em'), null);
  assert.equal(f.unit.firstChild.data, unitText);
  assert.equal(f.inputs.length, 1);
  assert.ok(f.inputs[0].bubbles);
  assert.equal(checks[0], 0);
  assert.ok(checks.filter(n => n === 1).length >= 1);
});

test('換範本以單次輸入替換右欄，不清空、不碰單位意見，可再選另一個範本',async t=>{
  const {doc,w,field,unit,fill,inspect,inputs}=fixture(t,2);
  field.innerHTML='舊擬辦<br>第二段';
  const states=[];
  field.addEventListener('input',()=>states.push(field.innerText));
  for(const text of ['新擬辦\n第二段','改選擬辦']){
    assert.equal(inspect().ok,false);
    const original=w.GW_SPEED_OPINION.existing(doc);
    const once=original.forReplacement();
    assert.ok((await fill(once,text)).ok);
    assert.equal(original.forReplacement(),null);
    denied(await fill(once,'重按'));
  }
  assert.deepEqual(states,['新擬辦\n第二段','改選擬辦']);
  assert.equal(inputs.length,2);
  assert.equal(unit.firstChild.data,unitText);
});
test('換範本點選後有手打內容時保留，舊快照不能覆寫',async t=>{
  const {doc,w,field,fill,inputs}=fixture(t);
  field.textContent='舊稿';
  const record=w.GW_SPEED_OPINION.existing(doc);
  const snapshot=record.forReplacement();
  field.textContent='改由本人輸入';
  assert.equal(record.forReplacement(),null);
  denied(await fill(snapshot));
  assert.equal(field.textContent,'改由本人輸入');
  assert.equal(inputs.length,0);
});
test('換範本後原站回填舊稿，簽辦不可把舊稿當成新稿',async t=>{
  const {doc,w,field,inputs}=fixture(t);
  field.textContent='舊稿';
  const api=w.GW_SPEED_OPINION;
  const snapshot=api.existing(doc).forReplacement();
  field.addEventListener('input',()=>setTimeout(()=>field.textContent='舊稿',10));
  denied(await api.fill(doc,snapshot,'新稿',()=>true,true),true);
  assert.equal(inputs.length,1);
  assert.equal(field.textContent,'舊稿');
});

test('只有空白字元、空欄或瀏覽器空行可接受', t => {
  const f = fixture(t);
  for (const html of ['', ' \n\t&nbsp;　', '<br>', '<div><br></div>', '<p><br></p>','<span></span>','<br data-custom="1">']) {
    f.field.innerHTML = html;
    assert.equal(f.inspect().ok, true, html);
  }
  for (const html of ['既有意見', '　文字', '\u200b', '<!--資料-->',
    '<span hidden>文字</span>', '<img>', '<div><input></div>']) {
    f.field.innerHTML = html;
    const previous = f.field.innerHTML;
    assert.equal(f.inspect().ok, false, html);
    assert.equal(f.field.innerHTML, previous);
  }
  assert.equal(f.inputs.length, 0);
});

test('原函引用決行字樣不影響本案，抽回清空後可再明選一次',async t=>{
  const f=fixture(t,2);
  f.doc.body.insertAdjacentHTML('beforeend','<div class="ContentEditor">原公文已決行。</div>');
  assert.ok((await f.fill(f.inspect())).ok);
  f.field.innerHTML='<span><br class="k-br"></span>';
  assert.ok((await f.fill(f.inspect())).ok);
  assert.equal(f.inputs.length,2);
});
test('已決行、唯讀、遮罩或欄位無法唯一辨識時不填寫', async t => {
  const cases = {
    非編輯狀態: ({ doc }) => { doc.body.className = ''; },
    唯讀: ({ doc }) => doc.body.classList.add('editor-read-doc'),
    已決行: ({ doc }) => doc.querySelector('.desktop-title').append('（公文已決行）'),
    分段決行提示: ({ doc }) => doc.querySelector('.desktop-title').insertAdjacentHTML('beforeend', '<div>公文 <i hidden>分隔</i><span>已決行</span></div>'),
    系統遮罩: ({ doc }) => doc.body.insertAdjacentHTML('beforeend', '<div class="k-loading-mask"></div>'),
    背景遮罩: ({ doc }) => doc.body.insertAdjacentHTML('beforeend', '<div class="modal-backdrop" aria-hidden="true"></div>'),
    對話框: ({ doc }) => doc.body.insertAdjacentHTML('beforeend', '<div role="dialog"></div>'),
    驗證欄出現: ({ secret }) => { secret.hidden = false; },
    缺少欄位: ({ field }) => field.remove(),
    隱藏重複個人欄: ({ field }) => { const copy = field.cloneNode(); copy.hidden = true; field.after(copy); },
    缺少單位區: ({ unit }) => unit.remove(),
    重複單位區: ({ unit }) => unit.after(unit.cloneNode()),
    單位結構錯誤: ({ unit }) => { unit.className = ''; },
    兩欄巢狀: ({ field, unit }) => unit.append(field.parentElement),
    缺少外層: ({ field }) => { field.parentElement.className = ''; },
    位於原函內: ({ field }) => field.parentElement.classList.add('ContentEditor'),
    相似欄位: ({ field }) => { field.className = ''; },
    隱藏: ({ field }) => { field.hidden = true; },
    透明: ({ field }) => { field.parentElement.style.opacity = '0'; },
    不可見: ({ field }) => { field.style.visibility = 'hidden'; },
    不可編輯: ({ field }) => field.setAttribute('contenteditable', 'false'),
    祖先唯讀: ({ field }) => field.parentElement.setAttribute('aria-readonly', 'true'),
    禁用: ({ field }) => field.setAttribute('aria-disabled', 'true'),
    無法點選: ({ field }) => { field.style.pointerEvents = 'none'; },
  };
  for (const [name, change] of Object.entries(cases)) {
    await t.test(name, async st => {
      const f = fixture(st);
      const saved = f.inspect();
      assert.ok(saved.ok);
      change(f);
      const state = f.inspect();
      if (['隱藏重複個人欄','缺少單位區','重複單位區','單位結構錯誤','缺少外層','相似欄位'].includes(name)){
        assert.ok(state.ok);assert.ok((await f.fill(saved)).ok);assert.equal(f.inputs.length,1);return;
      }
      assert.ok(!state.ok && state.message);
      denied(await f.fill(saved));
      assert.equal(f.inputs.length, 0);
      assert.equal(f.field.innerHTML, '<br>');
    });
  }
});

test('交接後換案及逾時停止，重繪與單位意見變更可繼續', async t => {
  const cases = {
    換案: f => {
      const title = f.doc.querySelector('.desktop-title');
      title.textContent = '公文文號：' + (Number(number) + 1);
      return () => title.textContent.endsWith(number);
    },
    三分鐘到期: () => { const start = Date.now() - 180000; return () => Date.now() - start < 180000; },
    驗證異常: () => () => { throw new Error(demo); },
    非同步驗證: () => async () => true,
    換個人欄: ({ field }) => field.replaceWith(field.cloneNode(true)),
    換單位欄: ({ unit }) => unit.replaceWith(unit.cloneNode(true)),
    單位意見變動: ({ unit }) => { unit.firstChild.data = '新意見'; },
    單位改後復原: ({ unit }) => { unit.firstChild.data = '新意見'; unit.firstChild.data = unitText; },
    手動編輯: ({ field }) => { field.textContent = '已輸入'; },
    換空白結構: ({ field }) => { field.innerHTML = ''; },
  };
  for (const [name, change] of Object.entries(cases)) {
    await t.test(name, async st => {
      const f = fixture(st);
      const snapshot = f.inspect();
      const validate = change(f);
      const previous = f.field.innerHTML;
      if(['換個人欄','換單位欄','單位意見變動','單位改後復原','換空白結構'].includes(name)){
        assert.ok((await f.fill(snapshot,demo,validate)).ok);
        assert.ok(f.w.document.querySelector('#flow-opinion-input').textContent.includes(demo.split('\n')[0]));return;
      }
      denied(await f.fill(snapshot, demo, validate));
      assert.equal(f.field.innerHTML, previous);
      assert.equal(f.inputs.length, 0);
    });
  }
});

test('不接受空擬辦、複製的快照或已使用的核對結果', async t => {
  const f = fixture(t);
  const snapshot = f.inspect();
  denied(await f.fill({ ...snapshot }));
  denied(await f.fill(snapshot, ' \r\n　'));
  denied(await f.fill(snapshot));
  assert.equal(f.inputs.length, 0);
});

test('輸入事件異常時只提示人工核對，不復原或重試', async t => {
  const f = fixture(t);
  const snapshot = f.inspect();
  let calls = 0;
  f.field.dispatchEvent = () => { calls++; throw new Error(demo); };
  denied(await f.fill(snapshot), true);
  assert.equal(f.field.innerText, demo);
  f.field.replaceChildren();
  assert.equal(f.inspect().ok, true);
  denied(await f.fill(snapshot));
  assert.equal(calls, 1);
});

test('連按兩次與兩個不同快照都只執行一次', async t => {
  const f = fixture(t);
  const first = f.inspect(), second = f.inspect();
  const pending = f.fill(first);
  denied(await f.fill(first));
  denied(await f.fill(second));
  assert.ok((await pending).ok);
  assert.equal(f.inputs.length, 1);
  assert.equal(f.field.innerText, demo);
  assert.equal(f.unit.firstChild.data, unitText);
});

test('寫入後重繪可接續，換案或人工改字保留現場', async t => {
  const cases = {
    換案: f => { f.current = false; },
    失去編輯狀態: f => f.doc.body.classList.add('editor-read-doc'),
    重繪: f => f.field.replaceWith(f.field.cloneNode(true)),
    清空: f => { f.field.textContent = ''; },
    修改單位意見: f => { f.unit.firstChild.data = '系統調整'; },
    顯示不同: f => Object.defineProperty(f.field, 'innerText', { get: () => '不同內容' }),
    延遲編輯: f => f.w.queueMicrotask(() => { f.field.textContent = '人工修訂'; }),
  };
  for (const [name, change] of Object.entries(cases)) {
    await t.test(name, async st => {
      const f = fixture(st);
      f.current = true;
      const snapshot = f.inspect();
      f.field.addEventListener('input', () => change(f), { once: true });
      if(['重繪','修改單位意見'].includes(name)){
        assert.ok((await f.fill(snapshot,demo,()=>f.current)).ok);assert.equal(f.inputs.length,1);return;
      }
      denied(await f.fill(snapshot, demo, () => f.current), true);
      denied(await f.fill(snapshot));
      assert.equal(f.inputs.length, 1);
      if (name === '清空') assert.equal(f.field.textContent, '');
      if (name === '延遲編輯') assert.equal(f.field.textContent, '人工修訂');
      if (name === '修改單位意見') assert.equal(f.unit.firstChild.data, '系統調整');
    });
  }
});
