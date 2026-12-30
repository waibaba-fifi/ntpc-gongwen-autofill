'use strict';
// 只在離線測試中捕捉 closed shadow 和按鈕事件，原生連結不會導向網站。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const source = readFileSync(path.join(__dirname,'../extension/ntpc-review.js'),'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));

function fixture(t, role = 'InArea', onFill, onSend) {
  const dom = new JSDOM('<form><table><tbody><tr><td><div id="demo_CNO_CODE"><a>1159900001</a></div>' +
    '<span class="gw-btns"><button type="button">原函預覽</button></span></td>' +
    '<td>示範主旨</td><td>115/12/31</td></tr></tbody></table></form>',
    {runScripts:'outside-only',pretendToBeVisual:true});
  const w = dom.window, doc = w.document, proto = w.HTMLElement.prototype;
  const { attachShadow,addEventListener } = proto;
  const events = new WeakMap(), shadows = new WeakMap();
  proto.attachShadow = function(options) {
    const shadow = attachShadow.call(this,options);
    shadows.set(this,shadow);
    return shadow;
  };
  proto.addEventListener = function(type, fn, opts) {
    if (type === 'click' || type === 'change') events.set(this,fn);
    return addEventListener.call(this,type,fn,opts);
  };
  proto.getClientRects = function() {
    return this.isConnected && !this.closest('[hidden]') ? [{}] : [];
  };
  const forbidden = [], block = () => forbidden.push('不應送件、開窗、連網、加確認或改寫設定');
  w.open = w.confirm = w.fetch = w.XMLHttpRequest = w.HTMLFormElement.prototype.submit = block;
  doc.addEventListener('submit',e=>{ e.preventDefault(); block(); });
  w.chrome = {runtime:{id:'a'.repeat(32),sendMessage:block},storage:{local:{get:block,set:block}}};
  w.GW_CONFIG_READY = Promise.resolve();
  w.GW_SIGN_TEMPLATES = [{label:'示範文字',text:'已閱「{活動}」。',coUnits:[{parent:'範例處室',unit:'示範甲'}]},
    {label:'未填時間',text:'請於{時間}參加。'},null,{}];
  w.GW_EXPAND_TEMPLATE = (text,subject,body) => {
    assert.equal(body,'');
    return text.replace('{活動}',subject);
  };
  const tr = doc.querySelector('tr'), numberCell = tr.cells[0], link = numberCell.querySelector('a');
  const wrap = numberCell.querySelector('.gw-btns'), preview = wrap.firstChild;
  const item = {tr,numberCell,link,docNo:link.textContent,subject:tr.cells[1].textContent,date:tr.cells[2].textContent};
  const f = {w,doc,item,wrap,allowed:true,copied:[],opened:0};
  Object.defineProperty(w.navigator,'clipboard',{value:{writeText:async text=>{ f.copied.push(text); }}});
  link.addEventListener('click',e=>{ e.preventDefault(); f.opened++; });
  w.eval(source);
  f.ui = w.GW_NTPC_REVIEW.mount(doc,wrap,item,()=>f.allowed,role,onFill,onSend);
  const host = wrap.querySelector('.gw-ntpc-review');
  f.root = shadows.get(host);
  f.q = query => f.root.querySelector(query);
  f.press = el => events.get(el).call(el,{isTrusted:true,stopPropagation(){},preventDefault(){}});
  f.open = async () => { f.press(f.q('.gw-btn')); await flush(); };
  f.choose = value => {
    const select = f.q('.templates');
    select.value = value;
    f.press(select);
  };
  f.edit = text => {
    const draft = f.q('.draft');
    draft.value = text;
    draft.dispatchEvent(new w.Event('input'));
  };
  t.after(()=>{
    f.ui.destroy();
    assert.equal(preview.isConnected,true);
    assert.equal(wrap.querySelector('.gw-ntpc-review'),null);
    assert.deepEqual(forbidden,[]);
    w.close();
  });
  return f;
}

test('會辦陳核只提供決行，直送與快填預設敬悉。',async t=>{
  const sent=[],role='SubPreFlowArea';
  const f=fixture(t,role,()=>assert.fail('不僅快填'),async data=>{sent.push(data);return {cancelled:true};});
  assert.equal(f.q('.review-send'),null);
  assert.equal(f.q('.review-decision').textContent,'敬悉決行');
  await f.press(f.q('.review-decision'));
  assert.deepEqual(structuredClone(sent),[{docNo:'1159900001',role,text:'敬悉。',reviewAction:'決行'}]);
  await f.open();
  assert.deepEqual([...f.root.querySelectorAll('.mode')].map(b=>b.textContent),['決行']);
  assert.equal(f.q('.draft').value,'敬悉。');
});
for(const role of ['WaitAuditArea']){
  test('主任選擇會辦對象後可改用陳核，不會夾帶前一步的會辦名單 · '+role,async t=>{
    const sent=[];
    const f=fixture(t,role,()=>assert.fail('不僅快填'),async data=>{sent.push(data);return {handedOff:true};});
    f.w.GW_REVIEW_TEMPLATES={check:[{label:'核稿',text:'同意。'}],co:[{label:'會辦',text:'請協助。'}]};
    f.w.GW_NTPC_CONTACTS=[{parent:'示範處',unit:'示範甲',duty:'校務'}];
    f.w.GW_NTPC_VALID_SELECTION=rows=>rows.length===1;
    await f.open();
    assert.equal(f.q('.gw-btn').textContent,'快填');
    assert.equal(f.q('.quick-fill').textContent,role==='WaitAuditArea'?'核稿':'會辦');
    assert.match(f.q('.review-decision').title,role==='WaitAuditArea'?/回原承辦人/:/回本單位會辦人/);
    async function mode(label){
      await f.press([...f.root.querySelectorAll('.mode')].find(el=>el.textContent===label));
    }
    await mode('會辦');
    const picker=f.q('.consult-picker');
    assert.match(picker.options[1].textContent,/校務/);
    picker.selectedIndex=1;f.press(picker);
    assert.equal(f.q('.quick-fill').textContent,'會辦');
    assert.equal(f.q('.quick-fill').disabled,false);
    assert.equal(sent.length,0);
    await mode('陳核');
    assert.equal(f.q('.consult-picker'),null);
    f.press(f.q('.quick-choice'));
    f.edit('已閱，請核示。');
    await f.press(f.q('.fill'));
    assert.deepEqual(structuredClone(sent),[{docNo:'1159900001',role,text:'已閱，請核示。',reviewAction:'陳核'}]);
  });
  test('主任沒有常用名單也能直接開原站會辦，沒有預設對象、額外確認或自動傳送 · '+role,async t=>{
    const calls=[];
    const f=fixture(t,role,async data=>{calls.push(data);return {handedOff:true};},()=>assert.fail('沒有送出'));
    await f.open();
    await f.press([...f.root.querySelectorAll('.mode')].find(el=>el.textContent==='會辦'));
    assert.equal(f.q('.consult-picker').disabled,true);
    assert.equal(f.q('.quick-fill').disabled,true);
    await f.press(f.q('.native-tool'));
    assert.deepEqual(structuredClone(calls),[{docNo:'1159900001',role,openTool:'會辦'}]);
  });
}

test('內會只讀本職務設定的會辦意見，送給原函的是修改後的文字',async t=>{
  const sent=[];
  const f=fixture(t,'InArea',async (...args)=>{sent.push(args);return {ok:true};});
  f.w.GW_REVIEW_TEMPLATES={co:[{label:'協助',text:'本組協助辦理。'}],check:[{label:'如擬',text:'如擬。'}]};
  await f.open();
  assert.deepEqual([...f.root.querySelectorAll('.quick-fill')].map(x=>x.textContent),['協助']);
  await f.press(f.q('.quick-fill'));
  assert.equal(sent.length,1);
  assert.equal(sent[0][0].text,'本組協助辦理。');
});

test('回報按鈕只在主動點選時複製，不讀同頁的文號、主旨或錯誤文字',async t=>{
  const f=fixture(t);
  f.w.eval(readFileSync(path.join(__dirname,'../extension/edition.js'),'utf8'));
  const b=f.w.GW_EDITION.problemButton(f.wrap,'list','coList');
  b.click();
  assert.deepEqual(f.copied,[]);
  await f.press(b);
  assert.equal(f.copied.length,1);
  assert.match(f.copied[0],/清單簽辦[\s\S]*coList/);
  assert.doesNotMatch(f.copied[0],/1159900001|示範主旨/);
});

for (const [role,btn,hint] of [['InArea','會辦','自動會畢尚未開放'],['SubPreFlowArea','會核','自動核稿尚未開放']]) {
  test(btn+'可選四種草稿、切換範本、編輯、複製與開原函，預設沒有快填或送出',async t=>{
    const f = fixture(t,role), {q,press} = f;
    assert.equal(f.root.host.shadowRoot,null);
    assert.equal(q('.gw-btn').textContent,btn);
    q('.gw-btn').click();
    assert.equal(q('.panel'),null);
    await f.open();
    assert.ok(q('.panel').textContent.includes(hint));
    assert.equal(q('.draft').value,'');
    assert.equal(q('.copy').disabled,true);
    assert.equal(q('.fill'),null);
    assert.equal(q('input'),null);
    assert.deepEqual([...f.root.querySelectorAll('.actions button')].map(el=>el.textContent),['開啟原函','複製草稿']);
    const quick = [...f.root.querySelectorAll('.quick-choice')];
    assert.equal(quick.length,4);
    quick[0].click();
    assert.equal(q('.draft').value,'');
    const expected = ['敬悉。','本處室無意見，敬悉。','敬悉，配合辦理。','同意會辦。'];
    quick.forEach((button,i)=>{
      press(button);
      assert.equal(q('.draft').value,expected[i]);
      assert.equal(button.getAttribute('aria-pressed'),'true');
    });
    f.edit('同意配合。');
    f.choose('');
    f.edit('自主草稿。');
    f.choose('personal0');
    assert.equal(q('.draft').value,'已閱「示範主旨」。');
    assert.ok(!q('.panel').textContent.includes('範例處室'));
    assert.ok(!q('.panel').textContent.includes('示範甲'));
    f.edit('修改意見。');
    f.ui.close();
    await f.open();
    assert.equal(q('.draft').value,'修改意見。');
    press(q('.reset'));
    assert.equal(q('.draft').value,'已閱「示範主旨」。');
    f.choose('');
    assert.equal(q('.draft').value,'自主草稿。');
    press(q('.quick-choice:last-child'));
    assert.equal(q('.draft').value,'同意配合。');
    assert.equal(f.opened,0);
    q('.copy').click();
    q('.open').click();
    assert.deepEqual(f.copied,[]);
    assert.equal(f.opened,0);
    await press(q('.copy'));
    assert.deepEqual(f.copied,['同意配合。']);
    press(q('.open'));
    press(q('.open'));
    assert.equal(f.opened,1);
  });
}

test('其他分頁不掛會辦或會核按鈕', t=>{
  const f = fixture(t,'ClerkArea');
  assert.equal(f.root,undefined);
  f.ui.close();
});

test('快填須明確提供回呼，僅傳同案最少資料，空稿與未展開欄位不交接',async t=>{
  const fills = [], role = 'SubPreFlowArea';
  let resolve;
  const f = fixture(t,role,data=>{
    fills.push(structuredClone(data));
    return new Promise(done=>{ resolve = done; });
  });
  const {q,press} = f;
  await f.open();
  press(q('.fill'));
  f.choose('personal1');
  assert.equal(q('.fill').disabled,true);
  press(q('.fill'));
  assert.deepEqual(fills,[]);
  f.choose('personal0');
  assert.equal(q('.fill').disabled,false);
  q('.fill').click();
  assert.deepEqual(fills,[]);
  f.edit(' 已閱。 ');
  const first = press(q('.fill'));
  press(q('.fill'));
  resolve({ok:true});
  await first;
  assert.match(q('.status').textContent,/已填入意見，尚未送出/);
  assert.deepEqual(fills,[{text:'已閱。',docNo:f.item.docNo,role}]);
  f.ui.close();
  await f.open();
  assert.equal(q('.fill').disabled,false);
  assert.deepEqual(f.copied,[]);
  assert.equal(f.opened,0);
});

test('快填失聯不自動重送，恢復後可本人重選',async t=>{
  let count = 0;
  const f = fixture(t,'InArea',async()=>{ count++; throw Error(); });
  await f.open();
  f.press(f.q('.quick-choice'));
  await f.press(f.q('.fill'));
  assert.match(f.q('.status').textContent,/無法核對/);
  assert.equal(count,1);
  await f.press(f.q('.fill'));
  assert.equal(count,2);
});

test('主管列重繪移動同案選單後仍可複製',async t=>{
  const f=fixture(t,'InArea',()=>{});
  await f.open();
  const old=f.item.numberCell,next=old.cloneNode(false);
  old.replaceWith(next);
  next.append(...old.childNodes);
  f.item.numberCell=next;
  f.item.link.style.pointerEvents='none';
  f.press(f.q('.quick-choice'));
  await f.press(f.q('.copy'));
  assert.equal(f.copied.length,1);
});

test('清單原函連結重繪就用新連結，原站未開可再操作',async t=>{
  const f=fixture(t,'InArea');
  await f.open();
  const link=f.item.link.cloneNode(true);
  let opened=0;
  link.onclick=e=>{e.preventDefault();opened++;};
  f.item.link.replaceWith(link);
  await f.press(f.q('.open'));
  await f.press(f.q('.open'));
  assert.equal(opened,2);
});
test('變更文號、登入頁狀態或分頁後，舊按鈕均不得複製、開啟或快填',async t=>{
  for (const mutate of [
    f=>{ f.item.link.textContent = '1159900002'; },

    f=>{ f.item.link.hidden = true; },
    f=>{ f.w.chrome.runtime.id = undefined; },
    f=>{ f.allowed = false; },
    f=>{ f.ui.destroy(); }
  ]) {
    let fills = 0;
    const f = fixture(t,'InArea',()=>{ fills++; });
    await f.open();
    f.press(f.q('.quick-choice'));
    const buttons = [...f.root.querySelectorAll('.actions button')];
    mutate(f);
    for (const button of buttons) await f.press(button);
    assert.deepEqual(f.copied,[]);
    assert.equal(f.opened,0);
    assert.equal(fills,0);
    assert.equal(f.q('.panel'),null);
  }
});

test('複製被拒時只反白草稿，關閉或範本異動後舊按鈕失效',async t=>{
  const f = fixture(t), {q,press} = f;
  f.w.navigator.clipboard.writeText = async()=>{ throw Error(); };
  await f.open();
  f.choose('personal0');
  f.edit('保留本案草稿。');
  const old = q('.open');
  await press(q('.copy'));
  assert.equal(q('.draft').selectionStart,0);
  assert.equal(q('.draft').selectionEnd,q('.draft').value.length);
  assert.match(q('.status').textContent,/Ctrl\+C/);
  f.w.dispatchEvent(new f.w.Event('gw-config-changed'));
  f.w.GW_SIGN_TEMPLATES = f.w.GW_SIGN_TEMPLATES.slice(0,2).reverse();
  assert.equal(q('.panel'),null);
  await f.open();
  f.choose('personal0');
  assert.equal(q('.draft').value,'請於{時間}參加。');
  press(old);
  assert.equal(f.opened,0);
  f.doc.dispatchEvent(new f.w.KeyboardEvent('keydown',{key:'Escape'}));
  assert.equal(q('.panel'),null);
  await f.open();
  f.doc.body.dispatchEvent(new f.w.Event('pointerdown',{bubbles:true}));
  assert.equal(q('.panel'),null);
});

test('等候個人設定時換案不得復活舊稿，讀取失敗仍可自行編輯',async t=>{
  const f = fixture(t);
  let finish;
  f.w.GW_CONFIG_READY = new Promise(done=>{ finish = done; });
  await f.open();
  assert.equal(f.q('.copy').disabled,true);
  f.ui.close();
  finish();
  await flush();
  assert.equal(f.q('.panel'),null);
  f.w.GW_CONFIG_READY = Promise.reject(Error());
  await f.open();
  assert.match(f.q('.status').textContent,/無法讀取/);
  f.press(f.q('.quick-choice'));
  await f.press(f.q('.copy'));
  assert.deepEqual(f.copied,['敬悉。']);
});

// 替身只記錄背景訊息，絕不建立真實 Chrome 工作、開啟公文或操作編輯器。
function launchFixture(t,role='InArea') {
  const f = fixture(t,role,(request,signal)=>{
    f.signal = signal;
    return f.w.GW_NTPC_REVIEW.startFill(f.item,()=>f.allowed,request,signal);
  });
  f.item.role = role;
  const runtime = f.w.chrome.runtime, id = runtime.id, origin = 'chrome-extension://'+id;
  f.sender = {id,origin,url:origin+'/background.js'};
  f.messages = [];
  f.listeners = new Set();
  runtime.onMessage = {
    addListener:fn=>f.listeners.add(fn),
    removeListener:fn=>f.listeners.delete(fn)
  };
  f.now = 1000000;
  f.w.Date.now = ()=>f.now;
  f.accept = ()=>({ok:true,startedAt:f.now});
  runtime.sendMessage = async msg=>{
    f.messages.push(structuredClone(msg));
    if (msg.type === 'GWL_REVIEW') return f.accept();
    return {ok:true};
  };
  f.receive = (extra={},sender={})=>{
    const answers = [];
    for (const fn of f.listeners) {
      fn({type:'GWL_CURRENT',nonce:f.messages[0].nonce,...extra},{...f.sender,...sender},
        answer=>answers.push(structuredClone(answer)));
    }
    return answers;
  };
  f.begin = async ()=>{
    await f.open();
    f.choose('personal0');
    f.edit('  本案配合辦理。  ');
    f.pending = f.press(f.q('.fill'));
    await flush();
  };
  f.checkCancelled = ()=>{
    assert.equal(f.listeners.size,0);
    assert.equal(f.messages.length,2);
    assert.deepEqual(f.messages[1],{type:'GWL_CANCEL',nonce:f.messages[0].nonce});
  };
  return f;
}

for (const role of ['InArea','SubPreFlowArea']) {
  test(role+' 快填只交接意見，鎖定草稿，等本機背景同案回查才顯示已交接', async t=>{
    const f = launchFixture(t,role), {q,press} = f;
    await f.begin();
    assert.equal(f.opened,1);
    assert.equal(f.signal.aborted,false);
    assert.equal(f.messages.length,1);
    const {nonce} = f.messages[0];
    assert.match(nonce,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.deepEqual(f.messages[0],{type:'GWL_REVIEW',nonce,role,docNo:f.item.docNo,
      due:f.item.date,text:'本案配合辦理。',clickedAt:f.now});
    assert.match(q('.status').textContent,/等候 SPEED/);
    for (const cls of ['.draft','.templates','.reset','.open','.copy','.quick-choice','.fill']) {
      assert.equal(q(cls).disabled,true,cls);
      if (cls !== '.draft') press(q(cls));
    }
    f.choose('');
    f.edit('交接中不接受其他文字。');
    assert.equal(q('.templates').value,'personal0');
    assert.equal(q('.draft').value,'  本案配合辦理。  ');
    assert.deepEqual(f.copied,[]);
    assert.equal(f.opened,1);
    for (const msg of [{type:'GWL_START'},{nonce:'錯誤代碼'}]) {
      assert.deepEqual(f.receive(msg),[]);
    }
    for (const sender of [{id:'b'.repeat(32)},{tab:{id:2}},{origin:'https://example.invalid'},
      {url:f.sender.origin+'/other.js'}]) {
      assert.deepEqual(f.receive({},sender),[]);
    }
    assert.equal(f.listeners.size,1);
    assert.deepEqual(f.receive(),[{ok:true}]);
    await f.pending;
    assert.equal(q('.status').textContent,'已交給 SPEED 核對，請查看原頁，未存檔或傳送。');
    assert.equal(q('.draft').disabled,false);
    assert.equal(q('.fill').disabled,true);
    assert.deepEqual(f.receive(),[]);
    f.ui.close();
    assert.equal(f.signal.aborted,true);
    await f.open();
    press(q('.fill'));
    assert.equal(f.messages.length,1);
    assert.equal(f.opened,1);
  });
}

test('背景尚未核准期間關閉、提前回查或變更清單，遲到的回應不得開啟原函',async t=>{
  for (const stop of [
    f=>f.ui.close(),
    f=>f.ui.destroy(),
    f=>f.w.dispatchEvent(new f.w.Event('pagehide')),
    f=>f.w.dispatchEvent(new f.w.Event('gw-config-changed')),
    f=>assert.deepEqual(f.receive(),[{ok:false}]),
    f=>{ f.allowed = false; },
    f=>{ f.item.link.textContent = '1159900002'; }
  ]) {
    const f = launchFixture(t);
    let complete;
    f.accept = ()=>new Promise(resolve=>{ complete = resolve; });
    await f.begin();
    assert.equal(f.opened,0);
    stop(f);
    complete({ok:true,startedAt:f.now});
    await f.pending;
    await flush();
    assert.equal(f.opened,0);
    f.checkCancelled();
  }
});

test('SPEED 接手後清單重畫、隱藏、切頁和通知附帶欄位不取消同案',async t=>{
  for(const mutate of [
    f=>{f.item.link.hidden=true;},
    f=>{f.item.link.replaceWith(f.item.link.cloneNode(true));},
    f=>{f.allowed=false;}
  ]){
    const f=launchFixture(t);
    await f.begin();
    mutate(f);
    assert.deepEqual(f.receive({extra:1}),[{ok:true}]);
    await f.pending;
    assert.equal(f.opened,1);
  }
});
test('SPEED 回查仍區分角色、文號和時效',async t=>{
  for (const mutate of [
    f=>{ f.item.role = 'SubPreFlowArea'; },


    f=>{ f.item.link.textContent = '1159900002'; },
    f=>{ f.now += 180000; }
  ]) {
    const f = launchFixture(t);
    await f.begin();
    assert.equal(f.opened,1);
    mutate(f);
    assert.deepEqual(f.receive(),[{ok:false}]);
    await f.pending;
    f.checkCancelled();
    assert.deepEqual(f.receive(),[]);
  }
});

test('背景和清單時鐘差一毫秒不影響領案',async t=>{
  for(const diff of [-1,1]){
    const f=launchFixture(t);
    f.accept=()=>({ok:true,startedAt:f.now+diff});
    await f.begin();
    assert.equal(f.opened,1);
    assert.deepEqual(f.receive(),[{ok:true}]);
    await f.pending;
  }
});

test('背景拒絕、缺少時間或開啟失敗時取消，未確認的工作不得交接', async t=>{
  for (const prepare of [
    f=>{ f.accept = ()=>({ok:false}); },
    f=>{ f.accept = ()=>({ok:true}); },
    f=>{ f.accept = ()=>Promise.reject(Error()); },
    f=>{ f.item.link.click = ()=>{ throw Error(); }; }
  ]) {
    const f = launchFixture(t);
    prepare(f);
    await f.begin();
    await f.pending;
    assert.equal(f.opened,0);
    f.checkCancelled();
    assert.match(f.q('.status').textContent,/交接已停止/);
    assert.equal(f.q('.draft').disabled,false);
  }
});

test('三分鐘內無人領取則撤銷並解除鎖定，已取消的工作不會在下次快填時復活',async t=>{
  const f = launchFixture(t);
  let expire, cleared = false;
  f.w.setTimeout = (fn,ms)=>{
    assert.equal(ms,180000);
    expire = fn;
    return 123;
  };
  f.w.clearTimeout = id=>{ if (id === 123) cleared = true; };
  await f.begin();
  f.now += 180000;
  expire();
  await f.pending;
  f.checkCancelled();
  assert.equal(cleared,true);
  assert.match(f.q('.status').textContent,/已逾三分鐘/);
  assert.equal(f.q('.fill').disabled,false);
  const pending = f.press(f.q('.fill'));
  await flush();
  assert.notEqual(f.messages[0].nonce,f.messages[2].nonce);
  assert.deepEqual(f.receive(),[]);
  f.doc.dispatchEvent(new f.w.KeyboardEvent('keydown',{key:'Escape'}));
  await pending;
  assert.equal(f.listeners.size,0);
  assert.deepEqual(f.messages[3],{type:'GWL_CANCEL',nonce:f.messages[2].nonce});
});

for (const role of ['InArea','SubPreFlowArea']) {
  test(role+' 直接填入按鈕只取固定文字，保留另一份已改草稿，連按不重開',async t=>{
    const expected=['敬悉。','本處室無意見，敬悉。','敬悉，配合辦理。','同意會辦。'];
    for(const [i,text] of expected.entries()){
      const f=launchFixture(t,role);
      await f.open();
      f.press(f.q('.quick-choice'));
      f.edit('自訂草稿。');
      const button=f.root.querySelectorAll('.quick-fill')[i];
      button.click();
      assert.equal(f.messages.length,0);
      const pending=f.press(button);
      f.press(button);
      await flush();
      assert.equal(f.opened,1);
      assert.equal(f.messages.length,1);
      assert.deepEqual(f.messages[0],{type:'GWL_REVIEW',nonce:f.messages[0].nonce,role,docNo:f.item.docNo,due:f.item.date,text,clickedAt:f.now});
      assert.deepEqual(f.receive(),[{ok:true}]);
      await pending;
      assert.equal(f.q('.draft').value,'自訂草稿。');
      assert.equal(f.root.querySelectorAll('.quick-fill:enabled').length,0);
      assert.equal(f.q('.fill').disabled,true);
      assert.equal(f.copied.length,0);
    }
  });
}
test('直接快填被取消，可重新選擇，但空白草稿不得交接',async t=>{
  const f=launchFixture(t);
  f.accept=()=>({ok:false});
  await f.open();
  await f.press(f.q('.quick-fill'));
  assert.equal(f.opened,0);
  assert.equal(f.q('.fill').disabled,true);
  assert.equal(f.q('.quick-fill').disabled,false);
  f.allowed=false;
  await f.press(f.q('.quick-fill'));
  assert.equal(f.opened,0);
  assert.equal(f.q('.panel'),null);
});

test('受會尚未領案時只接受同一工作背景的停止通知，解除等待且不重開原函',async t=>{
  const f=launchFixture(t);
  await f.begin();
  assert.deepEqual(f.receive({type:'GWL_STOP',nonce:'other'}),[]);
  assert.deepEqual(f.receive({type:'GWL_STOP'},{tab:{id:4}}),[]);
  assert.deepEqual(f.receive({type:'GWL_STOP',text:'附加欄位'}),[{ok:true}]);
  await f.pending;
  assert.equal(f.listeners.size,0);
  assert.equal(f.messages.length,1);
  assert.equal(f.opened,1);
  assert.equal(f.q('.quick-fill').disabled,false);
  assert.match(f.q('.status').textContent,/已停止/);
});
