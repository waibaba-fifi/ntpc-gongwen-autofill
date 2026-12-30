// 以記憶體中的虛構表單驗證順會、並會。所有送出皆由 fixture 攔截。
'use strict';
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const scripts = ['speed-flow.js','ntpc-co.js'].map(name =>
  readFileSync(path.join(__dirname,'../extension',name),'utf8'));
const p = 'ctl00_SubPlace_', g = 'ctl00$SubPlace$Flow';
const d1 = '示範甲處', d2 = '示範乙處';
const a = '虛構甲', b = '虛構乙';
const display = (n,name) => 'zz' + String(n).padStart(4,'0') + '_' + name;
const ma = display(1,a), mb = display(2,b), other = display(3,a);
const target = (parent,unit) => ({parent,unit});
const markup = `<form id="aspnetForm">
  <input type="submit" id="${p}bbtnPreFlow" value="預設流程">
  <input type="submit" id="${p}bbtnHeadBetweenUnit" value="內會">
  <input type="submit" id="${p}bbtnSendFlow" value="送出會辦">
  <input type="radio" id="${p}rdoFlow" name="${g}"><label for="${p}rdoFlow">順會</label>
  <input type="radio" id="${p}rdoSub" name="${g}"><label for="${p}rdoSub">並會</label>
  <select id="${p}cdrpDept_drpCodeName"><option>${d1}</option><option>${d2}</option></select>
  <select multiple id="${p}dlReadUsr_LeftListBox"></select>
  <table id="dlReadUsr_middle_button"><tbody><tr><td>
    <a id="back"><img src="icons/icon-back.gif"></a>
    <a id="forward"><img src="icons/icon-fwd.gif"></a>
  </td></tr></tbody></table>
  <select multiple id="${p}dlReadUsr_RightListBox"></select>
</form>`;

function setup(t, targets=[target(d1,a)]) {
  const w = new JSDOM(markup,{runScripts:'outside-only'}).window;
  t.after(() => w.close());
  const doc = w.document, get = id => doc.getElementById(p + id);
  w.HTMLElement.prototype.getClientRects = function () {
    return this.closest('[hidden]') ? [] : [{}];
  };
  for (const code of scripts) w.eval(code);
  const co = w.GW_NTPC_CO, plan = w.GW_SPEED_FLOW.plan({coUnits:targets});
  const dept = get('cdrpDept_drpCodeName'), left = get('dlReadUsr_LeftListBox');
  const right = get('dlReadUsr_RightListBox'), send = get('bbtnSendFlow');
  const serial = get('rdoFlow'), parallel = get('rdoSub'), forward = doc.getElementById('forward');
  const populate = (select,...values) => select.replaceChildren(...values.map(s => new w.Option(s)));
  const load = (...values) => populate(left,...values);
  const prior = [], clicks = [];
  doc.addEventListener('click',e => {
    clicks.push(e.target.id.replace(p,''));
    if (e.target.type === 'submit') e.preventDefault();
  });
  doc.addEventListener('submit',e => { e.preventDefault(); clicks.push('unexpected'); });
  forward.addEventListener('click',() => {
    for (const opt of [...left.selectedOptions]) right.append(opt);
  });
  w.confirm = () => { clicks.push('confirm'); return false; };
  load(ma);
  const inspect = () => co.inspect(doc,plan,prior);
  const execute = observed => co.execute(doc,plan,observed);
  function perform(phase) {
    const observed = inspect();
    assert.equal(observed.phase,phase,observed.message);
    assert.equal(observed.index,prior.length);
    assert.equal(execute(observed),true);
    if (phase === 'move') prior.push(observed.choice);
    return observed;
  }
  return {w,doc,co,plan,get,dept,left,right,send,serial,parallel,forward,prior,clicks,
    inspect,execute,perform,load,populate};
}

test('順會逐步核對單一人選，只能點一次正確送出鍵，無額外確認',t => {
  const f = setup(t);
  f.perform('person');
  assert.equal(f.perform('move').choice,ma);
  f.perform('mode');
  assert.equal(f.serial.checked,true);
  const old = f.inspect(), again = f.inspect();
  assert.equal(old.phase,'ready');
  assert.equal(f.execute(old),true);
  assert.equal(f.execute(old),false);
  assert.equal(f.execute(again),false);
  assert.equal(f.inspect().phase,'blocked');
  assert.deepEqual(f.clicks,['forward','rdoFlow','bbtnSendFlow']);
});

test('並會切換處室，等待左側舊名單換掉，保留先前人員與順序',t => {
  const f = setup(t,[target(d1,a),target(d2,b)]);
  f.load(ma,display(4,b));
  f.perform('person');
  f.perform('move');
  let changes = 0;
  f.dept.addEventListener('change',() => changes++);
  f.perform('department');
  assert.equal(changes,1);
  assert.equal(f.dept.value,d2);
  assert.equal(f.inspect().phase,'wait');
  f.load(display(4,b));
  assert.equal(f.inspect().phase,'person');
  f.load();
  assert.equal(f.inspect().phase,'wait');
  f.load(mb);
  f.perform('person');
  assert.equal(f.perform('move').choice,mb);
  f.perform('mode');
  assert.equal(f.parallel.checked,true);
  f.perform('ready');
  assert.deepEqual(f.prior,[ma,mb]);
  assert.deepEqual(f.clicks,['forward','forward','rdoSub','bbtnSendFlow']);
});

test('抽回再會辦時，右欄已完整符合指定帳號，直接沿用且不移動人員',t=>{
  for(const count of [1,2]){
    const f=setup(t,[target(d1,ma),target(d2,mb)].slice(0,count));
    const labels=[ma,mb].slice(0,count);
    f.load(other);
    f.populate(f.right,...labels.slice().reverse());
    const old=[...f.right.options];
    const reuse=f.perform('reuse');
    assert.deepEqual([...reuse.choices],labels);
    f.prior.push(...reuse.choices);
    assert.deepEqual(f.clicks,[]);
    assert.deepEqual([...f.right.options],old);
    f.perform('mode');f.perform('ready');
    assert.deepEqual(f.clicks,[count===1?'rdoFlow':'rdoSub','bbtnSendFlow']);
    assert.equal(f.inspect().phase,'blocked');
  }
});
test('既有名單只比對本次指定人員，帳號不同、重複及途中換人不沿用，右側已選者不再查左欄',t=>{
  for(const labels of [[other,mb],[ma,ma],[ma,mb,other]]){
    const f=setup(t,[target(d1,ma),target(d2,mb)]);
    f.populate(f.right,...labels);
    assert.equal(f.inspect().phase,'blocked');
    assert.deepEqual(f.clicks,[]);
  }
  const g=setup(t,[target(d1,ma)]);
  g.populate(g.right,ma);
  const step=g.inspect();
  assert.equal(step.phase,'reuse');
  g.populate(g.right,other);
  assert.equal(g.execute(step),false);
  assert.deepEqual(g.clicks,[]);
  const bare=setup(t);
  bare.populate(bare.right,ma);
  bare.load(ma,other);
  assert.equal(bare.inspect().phase,'reuse');
});
test('並會回填第二人時只補第一人',t=>{
  const f=setup(t,[target(d1,ma),target(d2,mb)]);
  f.populate(f.right,mb);f.perform('reuse');f.prior.push(mb);
  f.perform('person');assert.equal(f.perform('move').choice,ma);
  assert.deepEqual([...f.right.options].map(o=>o.text),[mb,ma]);
});
test('右欄非空可接續已選名單，回傳載入時等待更新',t => {
  const f = setup(t,[target(d1,a),target(d2,b)]);
  f.populate(f.right,ma);
  assert.equal(f.inspect().phase,'reuse');
  f.prior.push(ma);
  assert.equal(f.inspect().phase,'department');
  f.prior.push(mb);
  assert.equal(f.inspect().phase,'wait');
  for (const labels of [[other,mb],[ma,ma],[ma,mb,other]]) {
    f.populate(f.right,...labels);
    assert.equal(f.inspect().phase,'blocked');
  }
  f.populate(f.right,ma,mb);
  f.parallel.checked = true;
  assert.equal(f.inspect().phase,'ready');
  assert.deepEqual(f.clicks,[]);
});

test('同處室同名必須指定完整帳號，重複帳號、部分名稱不能猜，帳號忽略大小寫',t => {
  const f = setup(t);
  f.load(ma,other);
  assert.equal(f.inspect().phase,'blocked');
  f.load(display(4,a+'乙'),a,'無帳號_' + a);
  assert.equal(f.inspect().phase,'blocked');
  const exact = setup(t,[target(d1,ma)]);
  exact.load(ma,other);
  exact.perform('person');
  assert.equal(exact.perform('move').choice,ma);
  const dup = setup(t);
  dup.load(ma,display(1,b));
  assert.equal(dup.inspect().phase,'blocked');
  const wrong = setup(t,[target(d1,ma.toUpperCase())]);
  assert.equal(wrong.inspect().phase,'person');
});

test('同一處室只選精確目標，左側意外複選不能連帶右移',t => {
  const f = setup(t);
  f.load(mb,ma);
  for (const o of f.left.options) o.selected = true;
  f.perform('person');
  assert.equal(f.left.selectedOptions.length,1);
  assert.equal(f.left.value,ma);
  f.perform('move');
  assert.deepEqual([...f.right.options].map(o=>o.text),[ma]);
});

test('重繪時取可用的會辦控制項，帳號相同可換職稱',t=>{
  const f=setup(t,[target(d1,ma)]);
  f.send.after(f.send.cloneNode());
  f.serial.after(f.serial.cloneNode());
  f.forward.before(f.forward.cloneNode(true));f.forward.previousSibling.hidden=true;
  f.perform('person');f.perform('move');
  f.right.options[0].text=display(1,'代理職稱');
  if(f.inspect().phase==='mode')f.perform('mode');
  f.perform('ready');
  assert.equal(f.clicks.filter(x=>x==='forward').length,1);
});
test('失效、重複、不同處室、不相符的處室標籤均拒絕操作',t => {
  for (const mutate of [
    f=>f.dept.append(new f.w.Option(d1)),

    f=>f.left.options[0].disabled = true,
  ]) {
    const f = setup(t);
    mutate(f);
    assert.equal(f.inspect().phase,'blocked');
    assert.deepEqual(f.clicks,[]);
  }
  for (const targets of [[],[target('',a)],[target(d1,'')],[target(d1,ma),target(d2,display(1,b))]]) {
    assert.equal(setup(t,targets).inspect().phase,'blocked');
  }
});

test('同值重繪照常會辦，已選人員、動作或計畫變動不執行',t => {
  const f = setup(t);
  const old = f.inspect();
  f.load(ma);
  assert.equal(f.execute(old),true);
  assert.equal(f.execute(old),false);
  assert.equal(f.execute({...f.inspect()}),false);
  const move = f.inspect();
  f.load(other);
  f.left.selectedIndex = 0;
  assert.equal(f.execute(move),false);
  assert.equal(f.inspect().phase,'blocked');
  const g = setup(t);
  g.perform('person');
  g.perform('move');
  g.perform('mode');
  const ready = g.inspect();
  const h=setup(t);
  h.perform('person');h.perform('move');h.perform('mode');
  const ticket=h.inspect();
  h.send.replaceWith(h.send.cloneNode());
  assert.equal(h.execute(ticket),true);
  assert.equal(h.execute(ticket),false);
  assert.equal(g.co.execute(g.doc,{...g.plan,method:'並會'},g.inspect()),false);
  const ready2 = g.inspect();
  g.right.options[0].text = other;
  assert.equal(g.execute(ready2),false);
  assert.deepEqual(g.clicks,['forward','rdoFlow']);
});

test('同頁延遲移入右側，等待期間不重點箭頭。右側已核對就緒也不自動按送出',t => {
  const f = setup(t);
  f.forward.replaceWith(f.forward.cloneNode(true));
  f.perform('person');
  const move = f.inspect(), duplicate = f.inspect();
  assert.equal(f.execute(move),true);
  assert.equal(f.execute(duplicate),false);
  assert.equal(f.inspect().phase,'wait');
  f.prior.push(ma);
  assert.equal(f.inspect().phase,'wait');
  f.populate(f.right,ma);
  f.serial.checked = true;
  assert.equal(f.inspect().phase,'ready');
  f.send.disabled = true;
  assert.equal(f.inspect().phase,'wait');
  assert.deepEqual(f.clicks,['forward']);
});

test('跨頁只沿用外部提供的完整已核對前綴，跨處室同名不可替代',t => {
  const targets = [target(d1,a),target(d2,other)];
  const first = setup(t,targets);
  first.perform('person');
  first.perform('move');
  first.perform('department');
  const next = setup(t,targets);
  next.prior.push(...first.prior);
  next.dept.selectedIndex = 1;
  next.populate(next.right,ma);
  next.load(other);
  next.perform('person');
  next.perform('move');
  const final = setup(t,targets);
  final.prior.push(...next.prior);
  final.populate(final.right,ma,other);
  final.perform('mode');
  final.perform('ready');
  assert.deepEqual(final.clicks,['rdoSub','bbtnSendFlow']);
  assert.equal(final.execute(first.inspect()),false);
});

test('沒有傳入 prior 時仍能在同頁追蹤唯一人員及右移結果',t => {
  const f = setup(t);
  for (const phase of ['person','move','mode','ready']) {
    const obs = f.co.inspect(f.doc,f.plan);
    assert.equal(obs.phase,phase);
    assert.equal(f.execute(obs),true);
  }
  assert.deepEqual(f.clicks,['forward','rdoFlow','bbtnSendFlow']);
});

test('處室尚未出現等候，不按錯人',t=>{
 const f=setup(t);
 const original=f.dept.options[0].text;
 f.dept.options[0].text+='甲';
 assert.equal(f.inspect().phase,'wait');
 f.dept.options[0].text=original;
 assert.notEqual(f.inspect().phase,'blocked');
});
