// 完全離線。只有測試替身可取到 closed shadow 內的按鈕與事件函式。
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { page } = require('./ntpc-clerk-page');
const flush = () => new Promise(resolve => setImmediate(resolve));
const script = name => fs.readFileSync(path.join(__dirname, '../extension/', name + '.js'), 'utf8');
const id = 'a'.repeat(32);
const worker = {id, url:'chrome-extension://' + id + '/background.js'};
const one = {unit:'示範甲', parent:'教務處'};
const two = {unit:'示範乙', parent:'人事室'};
const tpl = (coUnits, label) => ({label, text:'擬陳閱後存查。', coUnits});
const examples = [tpl([], '存查'), tpl([one], '一人'), tpl([one,two], '兩人')];

function fixture(templates = examples, extra = {}) {
  const dom = new JSDOM(page(), {
    url:'https://doc2-4.ntpc.gov.tw/NTPC_SOD20/OD40/OD4000040_2.ASPX',
    runScripts:'outside-only', pretendToBeVisual:true
  });
  const w = dom.window, doc = w.document;
  const clicks = new WeakMap(), shadows = new WeakMap(), changes = new WeakMap();
  const {attachShadow, addEventListener} = w.HTMLElement.prototype;
  w.HTMLElement.prototype.attachShadow = function(options) {
    const shadow = attachShadow.call(this, options);
    shadows.set(this, shadow);
    return shadow;
  };
  w.HTMLElement.prototype.addEventListener = function(type, fn, options) {
    if (type === 'click') clicks.set(this, fn);
    if (type === 'change') changes.set(this, fn);
    return addEventListener.call(this, type, fn, options);
  };
  w.HTMLElement.prototype.getClientRects = function() {
    return this.isConnected && !this.closest('[hidden]') ? [{}] : [];
  };
  const listeners = new Set(), messages = [], writes = [], forbidden = [];
  const settings = {gwConfig:{templates:structuredClone(templates)}, ...extra};
  const f = {w, doc, messages, writes, settings, listeners, allowed:true, now:1_000_000, opened:0};
  w.Date.now = () => f.now;
  w.open = w.confirm = w.fetch = w.XMLHttpRequest = w.HTMLFormElement.prototype.submit =
    () => { forbidden.push('禁止直接開窗、連網、確認或送件'); };
  w.chrome = {
    runtime:{
      id, onMessage:{addListener:fn => listeners.add(fn), removeListener:fn => listeners.delete(fn)},
      async sendMessage(m) {
        messages.push(structuredClone(m));
        if (m.type === 'GWL_START' && f.reply) return f.reply();
        return {ok:true, startedAt:f.now};
      }
    },
    storage:{onChanged:{addListener() {}}, local:{
      async get(keys) {
        if (f.failRead) throw new Error('storage unavailable');
        return Object.fromEntries([keys].flat().map(k => [k, structuredClone(settings[k])]));
      },
      async set(value) {
        if (f.failWrite) throw new Error('storage unavailable');
        writes.push(structuredClone(value));
        Object.assign(settings,value);
      }
    }}
  };
  for (const file of ['edition','sign-templates','ntpc-menu']) w.eval(script(file));
  const tr = doc.querySelector('tbody tr'), numberCell = tr.cells[4], link = numberCell.querySelector('a');
  const wrap = doc.createElement('span'), preview = doc.createElement('button');
  numberCell.append(wrap);
  wrap.append(preview);
  wrap.addEventListener('click', e => e.preventDefault());
  link.addEventListener('click', e => { e.preventDefault(); f.opened++; });
  f.item = {tr, numberCell, link, docNo:link.textContent, subject:tr.cells[5].textContent, date:tr.cells[6].textContent};
  f.ui = w.GW_NTPC_MENU.mount(doc, wrap, f.item, () => f.allowed);
  const host = wrap.querySelector('.gw-ntpc-sign');
  assert.equal(host.shadowRoot,null);
  const root = shadows.get(host);
  f.shadow = el => shadows.get(el);
  f.trigger = root.querySelector('.gw-btn');
  f.button = index => root.querySelectorAll('.gw-sm-tpl')[index];
  f.trial = () => root.querySelector('.gw-sm-trial');
  f.resume = () => root.querySelector('.gw-sm-resume');
  f.box = () => root.querySelector('#gw-auto');
  f.picker = () => root.querySelector('.gw-sm-contact');
  f.select = select => changes.get(select).call(select, {isTrusted:true});
  f.pick = index => {
    const select = f.picker();
    select.selectedIndex = index + 1;
    f.select(select);
  };
  f.remove = () => f.press(root.querySelector('.gw-sm-remove'));
  f.reset = () => f.press(root.querySelector('.gw-sm-default'));
  f.press = el => clicks.get(el)?.call(el, {isTrusted:true, preventDefault(){}, stopPropagation(){}});
  f.open = async () => { f.press(f.trigger); await flush(); };
  f.choose = async index => { f.press(f.button(index)); await flush(); };
  f.validate = (sender = worker, nonce = messages[0]?.nonce, extra = {}) => {
    let response;
    for (const receive of [...listeners]) {
      receive({type:'GWL_CURRENT', nonce, ...extra},sender,r => {response = structuredClone(r);});
    }
    return response;
  };
  f.done = () => {
    f.ui.destroy();
    assert.equal(preview.isConnected,true);
    assert.equal(host.isConnected,false);
    assert.equal(listeners.size,0);
    assert.deepEqual(forbidden,[]);
    w.close();
  };
  return f;
}

async function returnedRow(before=()=>{}) {
  const f=fixture(), cells=f.item.tr.cells, head=f.doc.querySelector('thead tr').cells;
  f.ui.destroy();
  head[10].textContent='承辦單位';
  head[10].hidden=cells[10].hidden=true;
  head[11].textContent='承辦人員';
  head[12].textContent='陳核流程';
  cells[8].textContent='會畢';
  cells[9].innerHTML='<div>示範處室</div>';
  cells[10].textContent='隱藏單位';
  cells[11].innerHTML='<span>測試甲</span>';
  cells[12].textContent='不得轉交';
  before(cells,head);
  f.w.eval(script('ntpc-list-tools'));
  f.w.eval(script('odis'));
  await flush();
  const shadow=f.shadow(f.doc.querySelector('.gw-ntpc-sign'));
  const get=sel=>shadow.querySelector(sel);
  f.press(get('.gw-btn'));
  await flush();
  const finish=()=>{f.w.dispatchEvent(new f.w.Event('pagehide'));f.done();};
  return {f,cells,head,get,finish};
}

async function run() {
  for(const trial of [true,false]){
    const {f,get,finish}=await returnedRow();
    assert.equal(get('.gw-sm-resume').textContent,'沿用原擬辦，直接陳核');
    get('.gw-sm-check').open=true;
    f.press(get(trial?'.gw-sm-trial':'.gw-sm-resume'));
    await flush();
    assert.equal(f.opened,1);
    assert.deepEqual(f.messages,[{type:trial?'GWL_TRIAL':'GWL_RESUME',nonce:f.messages[0].nonce,
      docNo:f.item.docNo,due:f.item.date,autoSend:true,returned:true}]);
    const extra=trial?{trialOnly:true}:{};
    assert.deepEqual(f.validate(worker,undefined,extra),{ok:true,...extra});
    assert.deepEqual(f.writes,[]);
    finish();
  }
  for(const change of [
    cells=>{cells[8].textContent='會辦中';},
  ]){
    const {f,get,cells,head,finish}=await returnedRow();
    f.press(get('.gw-sm-resume'));
    await flush();
    change(cells,head);
    // 已明選同案沿用，清單顯示值重畫不代替 SPEED 決定能否執行。
    assert.deepEqual(f.validate(),{ok:true});
    assert.equal(f.messages.length,1);
    finish();
  }
  for(const bad of [
    cells=>{cells[9].textContent='其他處室';},
    cells=>{cells[11].hidden=true;},
    cells=>{cells[9].textContent='';},
    cells=>{cells[10].hidden=false;},
    cells=>{cells[11].textContent='測試甲、測試乙';},
    (cells,head)=>{head[12].textContent='其他欄位';}
  ]){
    const {f,get,finish}=await returnedRow(bad);
    f.press(get('.gw-sm-resume'));
    await flush();
    assert.equal(f.messages[0]?.returned,true);
    assert.equal(f.opened,1);
    finish();
  }
  for(const mode of ['一般','範本','會辦']){
    const {f,get,finish}=await returnedRow(cells=>{if(mode==='一般')cells[8].textContent='尚未會畢';});
    if(mode==='會辦'){
      const picker=get('.gw-sm-contact');
      picker.selectedIndex=1;
      f.select(picker);
      assert.equal(get('.gw-sm-resume').textContent,'沿用已存擬辦，直接順會');
    }
    f.press(get(mode==='範本'?'.gw-sm-tpl':'.gw-sm-resume'));
    await flush();
    assert.equal(f.opened,1);
    assert.equal(Object.hasOwn(f.messages[0],'returned'),false);
    assert.deepEqual(f.validate(),{ok:true});
    finish();
  }
  {
    const f=fixture();
    await f.open();
    const note=f.doc.createElement('span');
    note.className='gw-ntpc-save-note';
    f.trigger.getRootNode().host.parentNode.append(note);
    f.trial().parentElement.open=true;
    f.press(f.trial());
    await flush();
    assert.deepEqual(f.validate(worker,undefined,{type:'GWL_STOP',code:'other'}),{ok:true});
    assert.match(note.textContent,/未能核對/);
    assert.equal(f.listeners.size,0);
    assert.equal(f.trigger.disabled,false);
    f.done();
  }
  // 只有展開後的測試按鈕可啟動試跑，改選人員後也不得送成正式工作。
  for(const [n,method] of ['陳核','順會','並會'].entries()){
    const f=fixture();
    await f.open();
    const details=f.trial().parentElement;
    assert.equal(details.tagName,'DETAILS');
    assert.equal(details.open,false);
    assert.equal(details.querySelector('summary').textContent,'測試流程');
    assert.equal(details.nextElementSibling,null);
    assert.equal(details.querySelectorAll('button').length,1);
    f.press(f.trial());
    details.open=true;
    f.trial().click();
    assert.deepEqual(f.messages,[]);
    for(let i=0;i<n;i++)f.pick(i);
    assert.equal(f.trial().parentElement.open,true);
    assert.equal(f.trial().textContent,'測試'+method+'，不送出');
    assert.equal(f.resume().textContent,'沿用已存擬辦，直接'+method);
    f.press(f.trial());
    f.press(f.resume());
    await flush();
    assert.equal(f.opened,1);
    assert.deepEqual(f.messages,[{type:'GWL_TRIAL',nonce:f.messages[0].nonce,docNo:f.item.docNo,
      due:f.item.date,autoSend:true,...(n?{override:[one,two].slice(0,n)}:{})}]);
    assert.deepEqual(f.validate(worker,undefined,{trialOnly:true}),{ok:true,trialOnly:true});
    assert.deepEqual(f.writes,[]);
    f.done();
  }
  for(const trial of [true,false]){
    const f=fixture();
    await f.open();
    f.trial().parentElement.open=true;
    f.press(trial?f.trial():f.resume());
    await flush();
    assert.equal(f.messages[0].type,trial?'GWL_TRIAL':'GWL_RESUME');
    assert.deepEqual(f.validate(worker,undefined,trial?{}:{trialOnly:true}),{ok:false});
    assert.equal(f.messages[1].type,'GWL_CANCEL');
    f.done();
  }
  // 業務名稱只用於本機選取，交接資料只帶當次確認的人員與處室。
  for(const missing of [false,true]){
    const contact={...one,duty:'出納'};
    const templates=[tpl([contact],'連動業務')];
    const f=fixture(templates,{gwConfig:{templates,contacts:missing?[]:[contact]}});
    await f.open();
    assert.equal(f.button(0).disabled,missing);
    if(!missing){
      assert.match(f.picker().options[1].textContent,/出納｜教務處/);
      assert.match(f.button(0).textContent,/正式順會/);
      await f.choose(0);
      assert.deepEqual(f.messages[0].template.coUnits,[one]);
      assert.deepEqual(f.validate(),{ok:true});
    }else assert.deepEqual(f.messages,[]);
    f.done();
  }
  // 一併執行清單實際的 mount/refresh。重畫換案必須撤銷待領取工作，不影響同列其他入口。
  {
    const f = fixture();
    f.ui.destroy();
    f.w.eval(script('ntpc-list-tools'));
    f.w.eval(script('odis'));
    await flush();
    const host = f.doc.querySelector('.gw-ntpc-sign');
    const shadow = f.shadow(host);
    assert.ok(f.doc.querySelector('.gw-ntpc-post'));
    assert.ok(f.doc.querySelector('.gw-ntpc-more .gw-ntpc-preview'));
    f.press(shadow.querySelector('.gw-btn'));
    await flush();
    f.press(shadow.querySelector('.gw-sm-tpl'));
    await flush();
    assert.equal(f.opened,1);
    f.item.tr.cells[5].textContent = '同案主旨重畫';
    f.doc.dispatchEvent(new f.w.Event('visibilitychange'));
    assert.ok(host.isConnected);
    f.item.tr.cells[4].querySelector('a').textContent = '1159900099';
    f.doc.dispatchEvent(new f.w.Event('visibilitychange'));
    assert.equal(host.isConnected,false);
    assert.equal(f.messages[1].type,'GWL_CANCEL');
    assert.equal(f.doc.querySelectorAll('.gw-ntpc-sign').length,1);
    assert.equal(f.doc.querySelectorAll('.gw-ntpc-post').length,1);
    assert.equal(f.doc.querySelectorAll('.gw-ntpc-save').length,1);
    assert.equal(f.doc.querySelectorAll('.gw-ntpc-more .gw-ntpc-preview').length,1);
    f.w.dispatchEvent(new f.w.Event('pagehide'));
    f.done();
  }
  // 常用名單加上既有範本的完整對象，重複只顯示一次，選取僅限本案。
  {
    const contact = {unit:'示範丙',parent:'示範處'};
    const f = fixture(examples,{gwConfig:{templates:examples,contacts:[contact,one]}});
    await f.open();
    assert.deepEqual([...f.picker().options].slice(1).map(o=>o.textContent),
      ['示範處　示範丙','教務處　示範甲','人事室　示範乙']);
    assert.match(f.button(0).textContent,/正式陳核/);
    const old = f.button(0);
    f.pick(0);
    f.press(old);
    assert.deepEqual(f.messages,[]);
    assert.match(f.button(2).textContent,/正式順會.*示範丙/);
    assert.doesNotMatch(f.button(2).textContent,/示範甲/);
    assert.equal(f.picker().options[1].disabled,true);
    f.pick(1);
    assert.match(f.button(0).textContent,/正式並會.*示範丙.*示範甲/);
    f.remove();
    assert.match(f.button(0).textContent,/正式順會.*示範甲/);
    f.reset();
    assert.match(f.button(0).textContent,/正式陳核/);
    assert.match(f.button(2).textContent,/正式並會.*示範甲.*示範乙/);
    f.pick(0);
    f.ui.close();
    await f.open();
    assert.match(f.button(2).textContent,/正式並會.*示範甲.*示範乙/);
    f.pick(0);
    await f.choose(2);
    assert.deepEqual(f.messages[0].template,examples[2]);
    assert.deepEqual(f.messages[0].override,[contact]);
    assert.equal(f.picker().disabled,true);
    assert.deepEqual(f.validate(),{ok:true});
    assert.deepEqual(f.writes,[]);
    f.done();
  }
  {
    const f = fixture();
    await f.open();
    f.pick(1); f.pick(0);
    await f.choose(0);
    assert.deepEqual(f.messages[0].template,examples[0]);
    assert.deepEqual(f.messages[0].override,[two,one]);
    assert.equal(f.messages[0].autoSend,true);
    assert.deepEqual(f.validate(),{ok:true});
    assert.equal(f.opened,1);
    f.done();
  }
  for (const change of [

    f=>{ f.box().checked=false; },
    f=>{ f.item.link.textContent='1159900002'; },
    f=>{ f.now+=180000; },
  ]) {
    const f = fixture();
    await f.open();
    f.pick(0);
    await f.choose(0);
    assert.equal(f.opened,1);
    change(f);
    assert.deepEqual(f.validate(),{ok:false});
    assert.equal(f.messages[1].type,'GWL_CANCEL');
    f.done();
  }
  {
    const f=fixture();await f.open();f.pick(0);await f.choose(0);
    f.w.GW_NTPC_CONTACTS.push({unit:'另組',parent:'另處'});f.w.GW_SIGN_TEMPLATES[0].text='另份範本';
    assert.deepEqual(f.validate(),{ok:true});f.done();
  }
  for (const [i, label] of ['正式陳核','正式順會','正式並會'].entries()) {
    const f = fixture();
    f.trigger.click();
    await flush();
    assert.equal(f.box(),null);
    await f.open();
    assert.equal(f.box().checked,true);
    assert.ok(f.button(i).textContent.includes(label));
    for (const {parent,unit} of examples[i].coUnits) assert.ok(f.button(i).textContent.includes(parent+' '+unit));
    f.button(i).click();
    assert.deepEqual(f.messages,[]);
    f.press(f.button(i));
    f.press(f.button(0));
    await flush();
    const {nonce} = f.messages[0];
    assert.match(nonce, /^[a-f0-9-]{36}$/);
    assert.deepEqual(f.messages,[{type:'GWL_START',nonce,clickedAt:f.now,docNo:f.item.docNo,due:f.item.date,
      index:i,template:examples[i],autoSend:true}]);
    assert.equal(f.opened,1);
    assert.equal(f.validate({id:'b'.repeat(32)}),undefined);
    assert.equal(f.validate({...worker,tab:{id:1}}),undefined);
    assert.equal(f.validate({...worker,origin:'https://example.invalid'}),undefined);
    assert.equal(f.validate({...worker,url:'chrome-extension://' + id + '/options.html'}),undefined);
    assert.equal(f.validate(worker,'other'),undefined);
    Object.defineProperty(f.doc,'hidden',{value:true});
    assert.deepEqual(f.validate(),{ok:true});
    assert.equal(f.validate(),undefined);
    assert.deepEqual(f.writes,[]);
    f.done();
    assert.equal(f.messages.length,1);
  }
  {
    const f = fixture();
    await f.open();
    f.box().click();
    assert.equal(f.box().checked,true);
    assert.deepEqual(f.writes,[]);
    const previous = f.button(0);
    f.box().checked = false;
    await f.press(f.box());
    assert.deepEqual(f.writes,[{ntpcAutoSend:false}]);
    f.press(previous);
    assert.equal(f.messages.length,0);
    f.ui.close();
    await f.open();
    assert.equal(f.box().checked,false);
    assert.equal(f.trial(),null);
    assert.match(f.button(1).textContent,/僅填入.*不存檔、不送出/);
    await f.choose(1);
    assert.equal(f.messages[0].autoSend,false);
    assert.deepEqual(f.validate(),{ok:true});
    f.done();
  }
  {
    const f = fixture([
      tpl([{unit:'',parent:'人事室'}],'缺人'),tpl([{unit:'示範甲',parent:''}],'缺處室'),
      tpl([one,one],'重複'), tpl([one,{unit:'',parent:'人事室'}],'缺一人'),
      tpl([{unit:'請改姓名',parent:'教務處'}],'範例'),{...tpl([],'未完成'),text:'擬（待填）'},
      {...tpl([],'<i>活動</i>'),text:'擬參加{活動}。'}
    ]);
    await f.open();
    for (let i=0;i<6;i++) {
      assert.equal(f.button(i).disabled,true);
      await f.choose(i);
    }
    assert.equal(f.button(6).disabled,false);
    assert.equal(f.button(6).querySelector('i'),null);
    assert.deepEqual(f.messages,[]);
    f.done();
  }
  for (const modify of [
    f => { f.item.link.textContent = '錯案'; },
    f => { f.item.link.hidden = true; },
    f => { f.item.link.setAttribute('aria-disabled','true'); },
    f => { f.allowed = false; },

  ]) {
    const f = fixture();
    await f.open();
    modify(f);
    await f.choose(0);
    assert.deepEqual(f.messages,[]);
    assert.equal(f.opened,0);
    f.done();
  }
  for(const delta of [-1,1]){
    const f=fixture();
    f.reply=()=>({ok:true,startedAt:f.now+delta});
    await f.open();
    await f.choose(1);
    assert.equal(f.opened,1);
    f.done();
  }
  for (const response of [{ok:false},{ok:true}]) {
    const f = fixture();
    f.reply = () => response;
    await f.open();
    await f.choose(1);
    assert.equal(f.opened,0);
    assert.equal(f.listeners.size,0);
    f.done();
  }
  for (const change of [
    f => f.ui.destroy(), f => f.ui.close(), f => {f.allowed=false;},
    f => f.w.dispatchEvent(new f.w.Event('pagehide')),


    f => {f.now += 180000;}
  ]) {
    const f = fixture();
    let finish;
    f.reply = () => new Promise(resolve => {finish=resolve;});
    await f.open();
    await f.choose(1);
    assert.equal(f.opened,0);
    change(f);
    finish({ok:true,startedAt:1_000_000});
    await flush();
    assert.equal(f.opened,0);
    assert.deepEqual(f.messages[1],{type:'GWL_CANCEL',nonce:f.messages[0].nonce});
    f.done();
  }
  for (const invalidate of [
    f => {f.allowed=false;}, f => {f.now+=180000;},
    f => f.item.link.remove()
  ]) {
    const f = fixture();
    await f.open();
    await f.choose(1);
    invalidate(f);
    assert.deepEqual(f.validate(),{ok:false});
    assert.equal(f.messages[1].type,'GWL_CANCEL');
    assert.equal(f.listeners.size,0);
    f.done();
  }
  for (const failure of ['failRead','failWrite']) {
    const f = fixture();
    f[failure] = true;
    await f.open();
    if (failure === 'failWrite') {
      f.box().checked=false;
      await f.press(f.box());
    }
    assert.equal(f.button(0),undefined);
    assert.equal(f.opened,0);
    assert.deepEqual(f.messages,[]);
    f.done();
  }
  console.log('PASS 新北清單簽辦選單、正式三路、只填入、原案核對、三分鐘時效及撤銷（離線）');
}
run().catch(error => {console.error(error); process.exitCode=1;});
