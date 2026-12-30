// node test/ntpc-stage9-flow.js。虛構的案件、收件單位和回應，全程只操作記憶體中的 DOM。
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');
const script = readFileSync(path.join(__dirname, '../extension/speed-flow.js'), 'utf8');
const no = '1159900001';
const other = String(Number(no) + 1);
const units = [{ unit: '模擬甲組', parent: '模擬甲處' }, { unit: '模擬乙組', parent: '模擬乙處' }];

function taskCase(count = 0) {
  const f = { now: 1000000, current: no, calls: [] };
  const context = { Date: { now: () => f.now }, confirm: () => f.calls.push('confirm') };
  vm.runInNewContext(script, context);
  const flow = f.flow = context.GW_SPEED_FLOW;
  const plan = flow.plan({ coUnits: units.slice(0, count) });
  f.task = { plan, docNo: no, startedAt: f.now, text: '示範擬辦。', byUser: true };
  f.receipt = { saved: true, docNo: no, historyMatches: true, attachmentsReady: true };
  f.route = { docNo: no, action: plan.action, method: plan.method, speed: '普通',
    targets: count ? structuredClone(plan.targets) : [{ unit: '模擬主管', parent: '模擬處室' }],
    nextLevel: true, defaultRecipient: true };
  f.answer = { docNo: no, action: plan.action, success: true };
  f.io = {
    current: () => f.current,
    fill: async () => { f.calls.push('fill'); return { ok: true, message: '已填入' }; },
    matches: text => text === '示範擬辦。',
    canSave: () => true,
    save: async () => { f.calls.push('save'); return f.receipt; },
    route: async (next) => { f.calls.push('route'); assert.equal(next, plan); return f.route; },
    sameRoute: route => route === f.route,
    send: async (route) => { f.calls.push('send'); assert.equal(route, f.route); return f.answer; },
  };
  f.run = () => flow.run(f.task, f.io);
  return f;
}

test('範本依有效單位數決定陳核、順會、並會，保留順序且不能事後改寫', () => {
  const { plan } = taskCase().flow;
  const single = plan({ coUnit: ' 模擬甲組 ', coUnitParent: ' 模擬甲處 ' });
  assert.deepEqual(structuredClone(single.targets), units.slice(0, 1));
  assert.equal(single.summary, '順會 · 模擬甲處');
  const multiple = plan({ coUnits: units });
  assert.equal(multiple.summary, '並會 · 模擬甲處、模擬乙處');
  assert.ok([multiple, multiple.targets, ...multiple.targets].every(Object.isFrozen));
  for (const coUnits of [false, [{}], [{ unit: '待填' }], [{ unit: '請改姓名' }],
    [{ unit: '模擬甲組', parent: '未指定' }], [units[0], units[0]]]) {
    assert.equal(plan({ coUnits }), null);
  }
});

for (const [count, method] of ['陳核', '順會', '並會'].entries()) {
  test(method + '由本人啟動後直接循序處理，不另彈確認，同時或事後重送均拒絕', async () => {
    const f = taskCase(count);
    assert.equal(f.task.plan.action, count ? '會辦' : '陳核');
    assert.equal(f.task.plan.method, method);
    assert.deepEqual(structuredClone(f.task.plan.targets), units.slice(0, count));
    f.now += 179999;
    const pending = f.run();
    assert.equal((await f.run()).state, 'invalid');
    const result = await pending;
    assert.deepEqual([result.ok, result.state], [true, 'sent']);
    assert.equal((await f.run()).ok, false);
    assert.deepEqual(f.calls, ['fill', 'save', 'route', 'send']);
  });
}

test('未授權、資料不全、異案、撤銷或滿三分鐘時連意見也不填', async () => {
  for (const change of [
    f => { f.task.byUser = false; }, f => { f.task.docNo = ''; }, f => { f.task.text = ' '; },
    f => { f.task.plan = null; }, f => { f.current = other; }, f => { f.current = null; },
    f => { f.now += 180000; },
  ]) {
    const f = taskCase();
    change(f);
    assert.equal((await f.run()).ok, false);
    assert.deepEqual(f.calls, []);
  }
});

test('只有填入或存檔介面時就停在該步，不宣稱已送出', async () => {
  for (const [missing, state, calls] of [['save', 'filled', ['fill']], ['route', 'saved', ['fill', 'save']]]) {
    const f = taskCase();
    delete f.io[missing];
    const result = await f.run();
    assert.deepEqual([result.ok, result.state], [true, state]);
    assert.deepEqual(f.calls, calls);
  }
});

test('填入、存檔或選路後異案、撤銷、換稿或逾時均不得續辦', async () => {
  const steps = ['fill', 'save', 'route'];
  for (const step of steps) {
    for (const change of [
      f => { f.current = other; }, f => { f.current = null; }, f => { f.task.byUser = false; },
      f => { f.task.text = '已修改'; },
      f => { f.now += 180000; },
    ]) {
      const f = taskCase(1);
      f.now += 100;
      const original = f.io[step];
      f.io[step] = async (...args) => { const response = await original(...args); change(f); return response; };
      assert.equal((await f.run()).ok, false);
      assert.equal((await f.run()).ok, false);
      assert.deepEqual(f.calls, steps.slice(0, steps.indexOf(step) + 1));
    }
  }
});

test('獨立的存檔動作未完成時不接續傳送', async () => {
  for (const change of [
    f => { f.io.canSave = () => false; },
    f => { f.receipt = null; }, f => { f.receipt.saved = false; }, f => { f.receipt.docNo = other; },
  ]) {
    const f = taskCase();
    change(f);
    assert.equal((await f.run()).ok, false);
    assert.ok(!f.calls.includes('route') && !f.calls.includes('send'));
  }
});

test('三種簽辦都不需逐字比對、歷程、附件、速別或預設收件格式',async()=>{
  for(const count of [0,1,2]){
    const f=taskCase(count);
    f.task.directDraft=true;
    f.io.matches=()=>{throw Error('不應比對原稿');};
    f.receipt.historyMatches=f.receipt.attachmentsReady=false;
    delete f.route.speed;
    delete f.route.defaultRecipient;
    delete f.route.nextLevel;
    assert.equal((await f.run()).state,'sent');
    assert.deepEqual(f.calls,['fill','route','send']);
  }
});

test('陳核需有實際下一關，會辦需逐一符合單位、上級單位、順序及方法', async () => {
  for (const [count, change] of [
    [0, f => { f.route.targets[0].unit = ''; }], [0, f => { f.route.targets[0].unit='退回'; }],
    [0, f => { f.route.targets.push(units[0]); }], [1, f => { f.route.targets[0].unit = '模擬丙組'; }],
    [1, f => { f.route.targets[0].parent = '模擬丙處'; }], [1, f => { f.route.targets = []; }],
    [1, f => { f.route.docNo = other; }], [2, f => { f.route.targets.reverse(); }],
    [2, f => { f.route.targets.pop(); }], [2, f => { f.route.method = '順會'; }],
    [2, f => { f.route.action = '陳核'; }], [2, f => { f.io.sameRoute = () => false; }],
  ]) {
    const f = taskCase(count);
    change(f);
    const result = await f.run();
    assert.deepEqual([result.ok, result.state], [false, 'saved']);
    assert.deepEqual(f.calls, ['fill', 'save', 'route']);
  }
});

test('送出回覆異案、動作不符、失敗、無回應或發生例外，都只提示核對，不重送', async () => {
  for (const answer of [{ docNo: other }, { action: '會辦' }, { success: false }, null, 'error']) {
    const f = taskCase();
    if (answer === 'error') f.io.send = async () => { f.calls.push('send'); throw Error('測試中斷'); };
    else f.answer = answer && { ...f.answer, ...answer };
    const result = await f.run();
    assert.deepEqual([result.ok, result.state], [false, 'sending']);
    assert.equal((await f.run()).ok, false);
    assert.deepEqual(f.calls, ['fill', 'save', 'route', 'send']);
  }
});

function toolbar(t) {
  const { window: view } = new JSDOM('<ul class="nav-list">' +
    '<li class="sg-btn"><a id="save"><span class="sg-btn-txt">存檔</span></a></li>' +
    '<li class="sg-btn"><a id="review"><span class="sg-btn-txt">會辦</span></a></li></ul>' +
    '<div class="aside-mod-content"><div class="content-row-small align-left">' +
    '<a id="approve" role="button" class="k-button k-primary">陳核</a></div></div>' +
    '<a>存檔</a><a class="k-button k-primary">陳核</a><div role="status">存檔成功</div>');
  const doc = view.document;
  const { button, save } = taskCase().flow;
  const f = { doc, current: no, clicks: [], find: action => button(doc, action) };
  const timers = new Set();
  view.HTMLElement.prototype.getClientRects = function () {
    return this.isConnected && !this.closest('[hidden]') ? [{}] : [];
  };
  view.setTimeout = (fn, ms) => { assert.equal(ms, 12000); timers.add(fn); return fn; };
  view.clearTimeout = fn => timers.delete(fn);
  doc.addEventListener('click', event => {
    event.preventDefault();
    f.clicks.push(event.target.id);
  });
  f.anchor = doc.getElementById('save');
  f.save = () => save(doc, f.anchor, () => f.current);
  f.notice = html => doc.body.insertAdjacentHTML('beforeend', html);
  f.timeout = () => { for (const expire of timers) expire(); };
  t.after(() => { view.close(); assert.equal(timers.size, 0); });
  return f;
}

test('決行只有主管的明確入口，取消決行、核判發文、核判存查或重複按鈕都不代用',t=>{
  const {flow}=taskCase(),{doc}=toolbar(t);
  const entry=doc.querySelector('#approve').cloneNode(true);
  doc.querySelector('#approve').after(entry);
  for(const label of ['取消決行','核判發文','核判存查','退回']){
    entry.textContent=label;
    assert.equal(flow.button(doc,'決行','決行'),null);
  }
  entry.textContent='決行';
  assert.equal(flow.button(doc,'決行'),null);
  assert.equal(flow.button(doc,'決行','決行'),entry);
  entry.after(entry.cloneNode(true));
  assert.equal(flow.button(doc,'決行','決行'),null);
});
test('主管決行與內會會畢不可互換，無指定來源角色不得決行',async()=>{
  for(const [action,role] of [['決行',undefined],['決行','InArea'],['決行','CanCancelDeciArea'],['會畢','WaitAuditArea']]){
    const f=taskCase();
    Object.assign(f.task,{reviewAction:action,reviewRole:role,directDraft:true,
      plan:f.flow.reviewPlan(action,action==='決行'?'WaitAuditArea':'InArea')});
    assert.equal((await f.run()).ok,false);
    assert.deepEqual(f.calls,[]);
  }
});

test('正式工具列只認唯一可用的精確入口，忽略其他區域同名連結，排除停用及重複按鈕', (t) => {
  const f = toolbar(t);
  for (const [label, id] of [['存檔', 'save'], ['會辦', 'review'], ['陳核', 'approve']]) {
    const el = f.doc.getElementById(id);
    assert.equal(f.find(label), el);
    const duplicate = el.cloneNode(true);
    el.after(duplicate);
    assert.equal(f.find(label), null);
    duplicate.hidden = true;
    assert.equal(f.find(label), el);
    duplicate.remove();
    el.setAttribute('aria-disabled', 'true');
    assert.equal(f.find(label), null);
    el.removeAttribute('aria-disabled');
    el.style.pointerEvents = 'none';
    assert.equal(f.find(label), null);
    el.style.pointerEvents = '';
    if (id === 'approve') el.removeAttribute('role');
    else el.firstElementChild.removeAttribute('class');
    assert.equal(f.find(label),id==='approve'?null:el);
  }
  assert.equal(f.find('退回'), null);
  assert.deepEqual(f.clicks, []);
});

test('只有本次新出現或更新的明確可見存檔成功提示能形成同案回條', async (t) => {
  for (const changed of [false, true]) {
    const f = toolbar(t);
    const pending = f.save();
    if (changed) f.doc.querySelector('[role=status]').textContent = '存檔作業完成。 關閉';
    else f.notice('<div class="k-notification">存檔成功！</div>');
    assert.deepEqual(structuredClone(await pending), { saved: true, docNo: no });
    assert.deepEqual(f.clicks, ['save']);
  }
});

test('舊提示、非結果文字、隱藏通知、失敗、取消及逾時一律不視為成功', async (t) => {
  for (const html of ['<p>存檔成功</p>', '<div role="status">等待存檔成功</div>',
    '<div role="alert" hidden>存檔成功</div>', '<div role="alert">取消</div>',
    '<div role="alertdialog">存檔失敗</div>']) {
    const f = toolbar(t);
    const pending = f.save();
    f.notice(html);
    await Promise.resolve();
    f.timeout();
    assert.equal(await pending, null);
    assert.deepEqual(f.clicks, ['save']);
  }
});

test('撤銷、入口失效時不點擊，點擊後撤銷也不採用成功提示', async (t) => {
  for (const change of [f => { f.current = null; }, f => { f.anchor.hidden = true; }]) {
    const f = toolbar(t);
    change(f);
    assert.equal(await f.save(), null);
    assert.deepEqual(f.clicks, []);
  }
  for (const change of [f => { f.current = null; }, f => { f.current = other; },
    f => { const w = f.doc.defaultView; w.dispatchEvent(new w.Event('pagehide')); }]) {
    const f = toolbar(t);
    const pending = f.save();
    change(f);
    f.notice('<div role="status">存檔成功</div>');
    f.timeout();
    assert.equal(await pending, null);
    assert.deepEqual(f.clicks, ['save']);
  }
});

test('同案重繪後使用新的存檔入口一次',async t=>{
  const f=toolbar(t);
  f.anchor.replaceWith(f.anchor.cloneNode(true));
  const pending=f.save();
  f.notice('<div role="status">存檔成功</div>');
  assert.ok((await pending).saved);
  assert.deepEqual(f.clicks,['save']);
});
