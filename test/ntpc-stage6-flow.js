// node test/ntpc-stage6-flow.js。兩端都以虛構 DOM 執行同一份 manifest 的腳本。
// Chrome 訊息只在記憶體內傳遞，不啟動瀏覽器。測試的「提交」只累加次數。
'use strict';
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM, VirtualConsole } = require('jsdom');
const { draftPage } = require('./ntpc-stage6-draft');
const read = name => readFileSync(path.join(__dirname, '../extension', name), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const clerk = 'https://doc2-4.ntpc.gov.tw/NTPC_SOD20/OD40/OD4000040_2.ASPX';
const school = 'https://www.chshs.ntpc.edu.tw/platform/home.php';
const id = 'a'.repeat(32);
const sender = { id, url: 'chrome-extension://' + id + '/background.js' };
const { page } = require('./ntpc-clerk-page');

async function fixture(t, simulatedRelease = false,board) {
  const home=board?.home||school;
  const code=board?.routes.training||'159';
  const prefs={createUrl:home,schoolBoard:board};
  const messages = [], effects = [], submissions = [];
  const listeners = {};
  const nothing = { addListener() {} };
  const wire = key => ({ addListener(f) {listeners[key] = f;}, removeListener(f) {if (listeners[key] === f) delete listeners[key];} });
  const call = (key, msg, from) => new Promise((resolve, reject) => {
    messages.push(structuredClone(msg));
    try {
      if (listeners[key]?.(structuredClone(msg), from, result => resolve(structuredClone(result))) !== true) resolve(null);
    } catch (e) { reject(e); }
  });
  const tabs = [null, { id:1, url:clerk }, { id:2, url:home }];
  const worker = vm.createContext({ URL, setTimeout, clearTimeout, chrome: {
    storage:{local:{get:async()=>({gwConfig:prefs})}},permissions:{contains:async ({origins})=>origins.join()===new URL(home).origin+'/*'},
    runtime: { id, onInstalled:nothing, onMessage:wire(0) }, action: { onClicked:nothing },
    tabs: { query: async () => [tabs[2]], sendMessage: (tab, msg) => call(tab, msg, sender) },
  }, importScripts: file => vm.runInContext(read(file), worker) });
  vm.runInContext(read('background.js'),worker);
  const bindings = new WeakMap();
  const run = (element, type) => bindings.get(element)[type]({ isTrusted:true, stopPropagation() {} });
  let shadow;
  function mount(tab, html) {
    const vc = new VirtualConsole();
    vc.on('jsdomError', err => effects.push(err.message));
    const url = tabs[tab].url;
    const w = new JSDOM(html,{url,runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc}).window;
    t.after(() => w.close());
    const source = { id, tab:tabs[tab], frameId:0, documentId:randomUUID(), origin:new URL(url).origin, url };
    w.chrome = { runtime: { id, onMessage:wire(tab), sendMessage:msg => call(0, msg, source) },
      storage:{ local:{ get:async()=>({gwConfig:prefs}), set:()=>effects.push('永久寫入') }, onChanged:nothing } };
    w.HTMLElement.prototype.getClientRects = function () { return this.isConnected && !this.closest('[hidden]') ? [{}] : []; };
    const bind = w.HTMLElement.prototype.addEventListener;
    w.HTMLElement.prototype.addEventListener = function (type, fn, opts) {
      const fns = bindings.get(this) || {};
      fns[type] = fn;
      bindings.set(this, fns);
      bind.call(this,type,fn,opts);
    };
    const attach = w.HTMLElement.prototype.attachShadow;
    w.HTMLElement.prototype.attachShadow = function (opts) { return shadow = attach.call(this,opts); };
    w.open = w.fetch = w.XMLHttpRequest.prototype.open = w.HTMLFormElement.prototype.submit =
      w.HTMLFormElement.prototype.requestSubmit = () => effects.push('外部操作');
    w.confirm = () => { effects.push('重複確認'); return false; };
    w.document.addEventListener('submit',e=>{e.preventDefault();effects.push('表單送出');});
    if (!w.crypto.randomUUID) w.crypto.randomUUID = randomUUID;
    for (const file of tab===2?worker.GW_EDITION.schoolScripts:manifest.content_scripts.find(s=>s.matches.includes(url)).js) {
      w.eval(read(file));
      if (tab === 2 && file === 'edition.js') {
        assert.equal(w.GW_EDITION.announcement.publish.verified,false);
        assert.equal(w.GW_EDITION.announcement.publish.enabled,true);
      }
    }
    return w;
  }
  const src = mount(1,page()), target = mount(2,draftPage('159').replaceAll('159',code).replaceAll('研習進修',board?.categories[code]||'研習進修'));
  const $ = q => src.document.querySelector(q);
  const at = q => target.document.querySelector(q);
  at('#AddReturn').addEventListener('click',()=>submissions.push(at('#pt_acti1').checked));
  at('#addContinue').addEventListener('click',()=>effects.push('新增'));
  t.after(()=>{assert.deepEqual(effects,simulatedRelease==='addContinue'?['新增']:[]);if (!simulatedRelease) assert.deepEqual(submissions,[]);});
  await new Promise(resolve=>setImmediate(resolve));
  $('.gw-ntpc-preview').click();
  const actions = $('.gw-notice');
  assert.equal(actions.querySelector('input[type=checkbox]'), null);
  const button = $('.gw-ntpc-trial');
  const set = (el,value) => {el.value=value;el.dispatchEvent(new src.Event('input'));};
  const text = '一、公開活動\n（一）實施辦法\n1.研習簡章：https://example.org/activity';
  const edit = (body=text) => {
    set($('details input'),'示範公開研習');
    set($('details textarea'),body);
    set(actions.querySelector('select'),code);
  };
  const submit = () => run(button,'click');
  return { src,target,mount,tabs,browser:worker.chrome.tabs,$,at,messages,edit,set,submit,button,run,submissions,shadow:()=>shadow };
}

for(const id of ['addContinue','AddReturn'])test('試填由無效切到有效，手動按校網 '+id+' 才提交一次',async t=>{
  const f=await fixture(t,id);
  f.at('#pt_acti2').checked=true;
  const button=f.at('.commbutton #'+id);
  let submits=0;
  button.addEventListener('click',()=>{submits++;assert.ok(f.at('#pt_acti1').checked);});
  f.edit();await f.submit();
  assert.ok(f.at('#pt_acti1').checked);
  assert.equal(submits,0);
  assert.deepEqual(f.submissions,[]);
  button.click();
  assert.equal(submits,1);
  assert.deepEqual(f.submissions,id==='AddReturn'?[true]:[]);
});

test('公開欄位齊全後直接按試填，只傳預覽的四欄，重複操作只試填一次', async t=>{
  const f = await fixture(t);
  assert.equal(f.button.disabled,true);
  f.edit();
  assert.equal(f.button.disabled,false);
  f.button.click();
  assert.equal(f.messages.length,0);
  await Promise.all([f.submit(),f.submit()]);
  assert.equal(f.at('#TB_pt_name').value,'示範公開研習',f.$('.gw-notice [role=status]').textContent);
  assert.equal(f.at('#pt_acti1').checked,true);
  const html=f.at('[name=TB_pt_detail]').value;
  assert.match(html,/<ol.*<ol.*<ul/s);
  assert.match(html,/另開新視窗/);
  assert.equal(f.messages.filter(m=>m.type==='NTPC_FILL').length,1);
  assert.ok(f.messages.filter(m=>m.type==='NTPC_CURRENT').length>=2);
  assert.doesNotMatch(JSON.stringify(f.messages),/1159900001|虛構內部主旨|擬辦/);
  assert.deepEqual(Object.keys(f.messages[0].notice).sort(),['body','code','mode','title']);
  const panel=f.shadow();
  assert.ok(panel);
  assert.equal(panel.querySelector('input[type=checkbox]'),null);
  const publish=[...panel.querySelectorAll('button')].find(b=>b.textContent==='正式發布');
  assert.equal(publish.disabled,false);
  publish.click(); // 腳本事件無權提交
  assert.deepEqual(f.submissions,[]);
  assert.equal(f.button.disabled,true);
  assert.equal(f.at('#pt_acti1').checked,true);
  assert.equal(f.at('#C11_RightList_small_Pic').files.length,0);
});

test('公告內文限閱與簽核用詞只提醒，原函可編輯，試填保留原文，另按發布才提交',async t=>{
  const f=await fixture(t,true);
  const text='不得公開、內部使用、簽核歷程、機密、密件、限閱、限制閱覽、個人意見：、擬辦：';
  const api=f.src.GW_NOTICE;
  const parent=f.src.document.createElement('div');
  const close=api.noticeCard(parent,{title:'示範',body:text,edit:true},{'155':'一般公告'},'155',()=>{});
  const input=parent.querySelector('textarea');
  assert.match(parent.textContent,/內文含「不得公開」、「內部使用」、「簽核歷程」/);
  f.set(input,'更新文字');
  assert.doesNotMatch(parent.textContent,/內文含/);
  close();
  for(const word of text.split('、')){
    f.edit(word);
    assert.ok(f.$('.gw-notice .gw-draft').textContent.includes('內文含「'+word.replace('：','')+'」'));
    assert.equal(f.button.disabled,false);
  }
  f.edit(text);
  await f.submit();
  assert.deepEqual(f.submissions,[]);
  const panel=f.shadow();
  assert.match(panel.textContent,/內文含「不得公開」、「內部使用」、「簽核歷程」/);
  assert.ok(f.at('[name=TB_pt_detail]').value.includes(text));
  const publish=[...panel.querySelectorAll('button')].find(b=>b.textContent==='正式發布');
  assert.equal(publish.disabled,false);
  await f.run(publish,'click');
  assert.deepEqual(f.submissions,[true]);
});
test('公開預覽自動更新，內網和權杖連結移除，保留其他說明',async t=>{
  const f=await fixture(t);
  for(const text of ['文件：https://doc2-4.ntpc.gov.tw/NTPC_SOD20/',
    '資訊：https://example.org/view?token=sample','資訊：https://127.0.0.1/path',
    'javascript:example()']) {
    f.edit(text);
    if(text.includes('https:')){
      assert.equal(f.button.disabled,false,text);
      assert.doesNotMatch(f.$('.gw-notice .gw-draft').textContent,/https:/);continue;
    }
    assert.ok(f.button.disabled,text);
    await f.submit();
  }
  f.edit();
  for(const text of ['限閱','密件，示範','機密','限制閱覽','個人意見：示範','擬辦：示範','連結：https://example.org/login','連結：http://example.org/','洽詢：mailto:demo@example.invalid','條件：1 < 2，3 > 2']){
    f.edit(text);
    assert.equal(f.button.disabled,false,text);
  }
  f.edit('已調整公告，示範文號：1159900001，聯絡方式：demo@example.invalid');
  assert.equal(f.button.disabled,false);
  assert.match(f.$('.gw-notice .gw-draft').textContent,/已調整公告/);
  f.$('details textarea').value='未顯示於預覽的內容';
  await f.submit();
  assert.equal(f.messages.length,0);
  f.$('tbody tr').cells[5].textContent='已換案';
  await f.submit();
  assert.equal(f.messages.length,0);
  assert.equal(f.at('#TB_pt_name').value,'');
});

test('分類尚未指定或不符時不寫入，改選同分類即可再按試填',async t=>{
  const f=await fixture(t);
  f.edit();
  const category=f.$('.gw-notice select');
  f.set(category,'');
  assert.equal(f.button.disabled,true);
  await f.submit();
  assert.equal(f.messages.length,0);
  f.set(category,'155');
  await f.submit();
  assert.equal(f.at('#TB_pt_name').value,'');
  assert.equal(f.messages.some(m=>m.type==='NTPC_FILL'),false);
  f.set(category,'159');
  await f.submit();
  assert.equal(f.at('#TB_pt_name').value,'示範公開研習');
  assert.equal(f.at('#pt_acti1').checked,true);
});

test('交接途中改稿會取消舊預覽，不自動把新文字傳至校網',async t=>{
  const f=await fixture(t);
  f.edit();
  const first=f.submit();
  f.set(f.$('details textarea'),'本人剛改寫的新稿');
  await first;
  assert.equal(f.messages.filter(m=>m.type==='NTPC_CANCEL').length,1);
  assert.equal(f.messages.filter(m=>m.type==='NTPC_PREVIEW').length,1);
  assert.equal(f.messages.some(m=>m.type==='NTPC_FILL'),false);
  assert.equal(f.at('#TB_pt_name').value,'');
  assert.equal(f.button.disabled,false);
  assert.doesNotMatch(JSON.stringify(f.messages),/本人剛改寫的新稿/);
});

test('正式版按鈕與離線表單，不重複確認，僅於本人按發布時依序附檔並提交一次',async t=>{
  const f=await fixture(t,true);
  f.edit(); await f.submit();
  const w=f.target, root=f.shadow();
  const filed=new WeakMap();
  Object.defineProperty(w.HTMLInputElement.prototype,'files',{
    get(){return filed.get(this)||[];},set(v){filed.set(this,v);}
  });
  w.DataTransfer=class { constructor(){this.files=[];this.items={add:x=>this.files.push(x)};} };
  const block=f.at('#C11_RightList_sm_div_ptattach');
  block.innerHTML=[0,1].map(i=>'<input type=file name=ptaFile_'+i+' id=C11_RightList_ptaFile_'+i+'>').join('');
  const pick=root.querySelector('input[type=file]');
  const publish=[...root.querySelectorAll('button')].find(b=>b.textContent==='正式發布');
  pick.files=['內部意見.pdf','研習議程.pdf'].map(name=>new w.File(['示範'],name));
  f.run(pick,'change');
  assert.match(root.textContent,/附件第 1 件/);
  assert.equal(root.querySelector('input[type=checkbox]'),null);
  assert.equal(root.querySelectorAll('ol li').length,2);
  assert.equal(publish.disabled,false);
  publish.click();
  assert.equal(f.submissions.length,0);
  assert.equal(f.at('[name=ptaFile_0]').files.length,0);
  await Promise.all([f.run(publish,'click'),f.run(publish,'click')]);
  assert.deepEqual(f.submissions,[true],root.querySelector('[role=status]').textContent);
  assert.equal(f.at('[name=ptaFile_0]').files[0].name,'內部意見.pdf');
  assert.equal(f.at('[name=ptaFile_1]').files[0].name,'研習議程.pdf');
  assert.ok(publish.disabled);
});

// 只在合成頁保留選取檔案及按下「新增並返回」瞬間的快照。
async function orderDraft(t) {
  const f=await fixture(t,true);
  f.edit(); await f.submit();
  const w=f.target, root=f.shadow(), block=f.at('#C11_RightList_sm_div_ptattach');
  const pick=root.querySelector('input[type=file]');
  const publish=[...root.querySelectorAll('button')].find(b=>b.textContent==='正式發布');
  const assigned=new WeakMap(),writes=[],captured=[];
  Object.defineProperty(w.HTMLInputElement.prototype,'files',{
    get(){return assigned.get(this)||[];},
    set(files){
      assigned.set(this,files);
      if(this!==pick) writes.push(this.name);
    }
  });
  w.DataTransfer=class { constructor(){this.files=[];this.items={add:file=>this.files.push(file)};} };
  const source=['活動簡章.pdf','報名表.odt','活動海報.png'].map((name,i)=>
    new w.File(['示範內容'+i],name,{type:['application/pdf','application/vnd.oasis.opendocument.text','image/png'][i],
      lastModified:1000+i}));
  block.innerHTML=source.map((_,i)=>'<input type=file name=ptaFile_'+i+' id=C11_RightList_ptaFile_'+i+'>').join('')+
    '<input type=file name=ptazip id=C11_RightList_ptazip>';
  const slots=()=>[...block.querySelectorAll('input[type=file]')].map(el=>Array.from(el.files));
  f.at('#AddReturn').addEventListener('click',e=>{e.preventDefault();captured.push(slots());});
  pick.files=source.slice();
  f.run(pick,'change');
  const control=(index,selector)=>root.querySelectorAll('li.order-row')[index].querySelector(selector);
  const click=(index,selector)=>f.run(control(index,selector),'click');
  function rename(index,name) {
    const input=control(index,'.order-name');
    input.value=name;
    f.run(input,'change');
    return input.value;
  }
  const names=()=>[...root.querySelectorAll('input.order-name')].map(e=>e.value);
  const initial=source.map(file=>file.name);
  assert.deepEqual(names(),initial);
  function untouched() {
    assert.deepEqual(writes,[]);
    assert.deepEqual(slots(),[[],[],[],[]]);
    assert.deepEqual(captured,[]);
    assert.deepEqual(f.submissions,[]);
    assert.equal(f.at('#pt_acti1').checked,true);
    assert.deepEqual(source.map(file=>file.name),initial);
  }
  return {f,w,root,publish,pick,source,writes,captured,click,rename,names,initial,untouched};
}

test('離線正式發布只附重新排序、更名並移除單件後留在清單的檔案，連按也只提交一次',async t=>{
  const {f,w,root,publish,pick,source,writes,captured,click,rename,names,untouched}=await orderDraft(t);
  assert.equal(rename(1,'研習報名資料.odt'),'研習報名資料.odt');
  click(1,'.ord-up');
  click(2,'.order-remove');
  assert.deepEqual(names(),['研習報名資料.odt','活動簡章.pdf']);
  assert.equal(publish.disabled,false);
  publish.click();
  untouched();
  await Promise.all([f.run(publish,'click'),f.run(publish,'click')]);
  assert.deepEqual(f.submissions,[true],root.querySelector('[role=status]').textContent);
  assert.deepEqual(writes,['ptaFile_0','ptaFile_1']);
  assert.equal(captured.length,1);
  const slots=captured[0];
  assert.deepEqual(slots.map(files=>files.map(file=>file.name)),[['研習報名資料.odt'],['活動簡章.pdf'],[],[]]);
  const renamed=slots[0][0], original=source[1];
  assert.notEqual(renamed,original);
  assert.equal(renamed.type,original.type);
  assert.equal(renamed.lastModified,original.lastModified);
  assert.equal(renamed.size,original.size);
  const text=await new Promise((resolve,reject)=>{
    const reader=new w.FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(reader.error);
    reader.readAsText(renamed);
  });
  assert.equal(text,'示範內容1');
  assert.equal(slots[1][0],source[0]);
  assert.ok(source.every((file,i)=>pick.files[i]===file));
  assert.equal(original.name,'報名表.odt');
  assert.ok([...root.querySelectorAll('.order-row input,.order-row button')].every(e=>e.disabled));
  assert.ok(publish.disabled);
});

test('離線正式發布採用復原後的原始順序與檔案物件，不沿用暫時更名或移除清單',async t=>{
  const {f,root,publish,source,captured,click,rename,names,initial,untouched}=await orderDraft(t);
  assert.equal(rename(0,'副檔名不可變更.docx'),initial[0]);
  rename(0,'暫用簡章.pdf');
  click(0,'.order-original');
  assert.deepEqual(names(),initial);
  click(0,'.ord-down');
  rename(0,'暫用報名表.odt');
  click(1,'.order-remove');
  assert.deepEqual(names(),['暫用報名表.odt','活動海報.png']);
  f.run(root.querySelector('.order-reset'),'click');
  assert.deepEqual(names(),initial);
  untouched();
  await f.run(publish,'click');
  assert.deepEqual(f.submissions,[true],root.querySelector('[role=status]').textContent);
  assert.equal(captured.length,1);
  assert.deepEqual(captured[0].map(files=>files.length),[1,1,1,0]);
  source.forEach((file,i)=>assert.equal(captured[0][i][0],file));
});

test('排序與更名後校網重建同名同大小附件可接續',async t=>{
  const {f,w,publish,pick,source,click,rename,untouched}=await orderDraft(t);
  click(1,'.ord-up');
  rename(0,'公開報名表.odt');
  const file=source[1];
  pick.files[1]=new w.File(['替換內容1'],file.name,{type:file.type,lastModified:file.lastModified});
  assert.equal(pick.files[1].size,file.size);
  await f.run(publish,'click');
  assert.ok(publish.disabled);
  assert.deepEqual(f.submissions,[true]);
});

test('離線模擬本人選檔後遭換檔，或校網已另有檔案，均不附檔、不發布',async t=>{
  const f=await fixture(t,true);
  f.edit();await f.submit();
  const root=f.shadow(),pick=root.querySelector('input[type=file]');
  const publish=[...root.querySelectorAll('button')].find(b=>b.textContent==='正式發布');
  const original=new f.target.File(['示範'],'活動簡章.pdf');
  const replacement=new f.target.File(['另一份'],'活動簡章.pdf');
  const block=f.at('#C11_RightList_sm_div_ptattach');
  block.innerHTML='<input type=file name=ptaFile_0 id=C11_RightList_ptaFile_0>';
  const slot=f.at('[name=ptaFile_0]');
  const picked=[original];
  Object.defineProperty(pick,'files',{get:()=>picked});
  f.run(pick,'change');
  assert.equal(publish.disabled,false);
  picked[0]=replacement;
  await f.run(publish,'click');
  assert.equal(slot.files.length,0);
  assert.equal(publish.disabled,true,'換檔時須在正式操作前停止');
  picked[0]=original;
  f.run(pick,'change');
  assert.equal(publish.disabled,false);
  Object.defineProperty(slot,'files',{get:()=>[replacement]});
  await f.run(publish,'click');
  assert.equal(slot.files[0],replacement);
  assert.match(root.querySelector('[role=status]').textContent,/已停止/);
  assert.deepEqual(f.submissions,[]);
  assert.equal(f.at('#pt_acti1').checked,true);
});

test('離線試填後改標題、切換分頁，正式發布採用目前稿件',async t=>{
  const f=await fixture(t,true);
  f.edit();await f.submit();
  const root=f.shadow();
  f.at('#TB_pt_name').value='另一份公告';
  Object.defineProperty(f.target.document,'hidden',{value:true,configurable:true});
  await f.run([...root.querySelectorAll('button')].find(b=>b.textContent==='正式發布'),'click');
  assert.deepEqual(f.submissions,[true]);
  assert.equal(f.at('#TB_pt_name').value,'另一份公告');
  assert.equal(f.at('#pt_acti1').checked,true);
});

test('試填後本人改寫詳細說明，保留編輯及附件區',async t=>{
  const f=await fixture(t);
  f.edit();await f.submit();
  assert.ok(f.at('#gw-ntpc-notice-review'));
  const body=f.at('[name=TB_pt_detail]');
  body.value='自行整理的說明';
  body.dispatchEvent(new f.target.Event('input',{bubbles:true}));
  assert.ok(f.at('#gw-ntpc-notice-review'));
  assert.equal(body.value,'自行整理的說明');
  assert.ok(f.at('#pt_acti1').checked);
});

test('RPage 從分類清單只開新增入口，交接核對空表後試填，不點表單新增',async t=>{
  const f=await fixture(t);
  const form=f.at('#C11_RightList_FullForm'),box=f.at('#C11_RightList_ListDiv'),heading=f.at('h4');
  form.remove();heading.remove();box.hidden=false;
  let opened=0;
  box.querySelector('a').addEventListener('click',e=>{
    e.preventDefault();opened++;box.hidden=true;box.after(heading,form);
  });
  f.edit();
  await f.submit();
  assert.equal(opened,1);
  const calls=f.messages.map(m=>m.type);
  assert.equal(calls.filter(type=>type==='NTPC_NEW_DRAFT').length,2);
  assert.ok(calls.lastIndexOf('NTPC_NEW_DRAFT')<calls.indexOf('NTPC_FILL'));
  assert.equal(f.at('#TB_pt_name').value,'示範公開研習');
  assert.equal(f.at('#pt_acti1').checked,true);
  assert.deepEqual(f.submissions,[]);
});
test('校網試填側欄採用同月多日最後一天，不更動原站時間',async t=>{
  const f=await fixture(t);
  f.edit('一、研習訂於125年5月10、11日。');
  await f.submit();
  assert.equal(f.shadow().querySelector('[type=datetime-local]').value,'2036-05-11T23:59');
  assert.equal(f.at('[name=TB_pt_expire]').value,'2035-05-05');
});
test('已過期只在側欄提示，不寫入公告或阻擋試填',async t=>{
  const f=await fixture(t);
  f.edit('一、研習於100年1月1日截止。');
  await f.submit();
  const root=f.shadow();
  assert.match(root.textContent,/活動或報名可能已截止/);
  assert.equal(f.at('#pt_acti1').checked,true);
  assert.doesNotMatch(f.at('[name=TB_pt_detail]').value,/可能已截止/);
  assert.equal([...root.querySelectorAll('button')].find(b=>b.textContent==='正式發布').disabled,false);
});
test('另按正式發布才套指定下架時間。保留發佈時間、不附檔且只能提交一次',async t=>{
  const f=await fixture(t,true);
  f.edit();await f.submit();
  const root=f.shadow(), at=f.at, end=root.querySelector('[type=datetime-local]');
  const publish=[...root.querySelectorAll('button')].find(b=>b.textContent==='正式發布');
  assert.equal(at('[name=TB_pt_expire]').value,'2035-05-05');
  assert.equal(at('#pt_acti1').checked,true);
  end.value='2035-04-06T18:40';f.run(end,'input');
  assert.equal(at('[name=TB_pt_expire]').value,'2035-05-05');
  await f.run(publish,'click');
  assert.deepEqual(f.submissions,[true],root.querySelector('[role=status]').textContent);
  assert.equal(at('[name=TB_pt_expire]').value,'2035-04-06');
  assert.equal(at('[name=ExpireHour]').value,'18');
  assert.equal(at('[name=ExpireMin]').value,'40');
  assert.equal(at('[name=TB_pt_rel_date]').value,'2035-04-05');
  await f.run(publish,'click');
  assert.deepEqual(f.submissions,[true]);
  assert.match(root.querySelector('[role=status]').textContent,/排程/);
});
test('下架早於發佈不提交，修正後面板超過三分鐘仍可手動發布',async t=>{
  const f=await fixture(t,true);
  f.edit();await f.submit();
  const root=f.shadow(), end=root.querySelector('[type=datetime-local]');
  const publish=[...root.querySelectorAll('button')].find(b=>b.textContent==='正式發布');
  end.value='2035-04-01T18:40';f.run(end,'input');
  assert.ok(publish.disabled);
  await f.run(publish,'click');
  assert.equal(f.at('#pt_acti1').checked,true);
  end.value='2035-06-01T18:40';f.run(end,'input');
  assert.deepEqual(f.submissions,[]);
  f.target.Date.now=()=>Date.now()+600000;
  await f.run(publish,'click');
  assert.deepEqual(f.submissions,[true]);
});

test('試填多檔時第二欄按鈕延後出現，只加欄一次並回到基本資料',async t=>{
  const f=await fixture(t,true);
  f.edit();await f.submit();
  const w=f.target,block=f.at('#C11_RightList_sm_div_ptattach');
  const basic=f.at('#C11_RightList_sm_basic'),att=f.at('#C11_RightList_sm_ptattach');
  const field=i=>'<input type="file" name="ptaFile_'+i+'" id="C11_RightList_ptaFile_'+i+'">';
  let added=0;
  att.onclick=e=>{
    e.preventDefault();basic.className='';att.className='active';block.hidden=false;
    block.innerHTML=field(0);
    w.setTimeout(()=>{
      block.insertAdjacentHTML('beforeend','<a href="#" onclick="addAttachment()">上傳更多附件</a>');
      block.querySelector('a').onclick=e=>{e.preventDefault();added++;block.insertAdjacentHTML('beforeend',field(1));};
    },200);
  };
  basic.onclick=e=>{e.preventDefault();basic.className='active';att.className='';block.hidden=true;};
  const result=await w.GW_NOTICE_FILES.prepareSlots(f.at('#C11_RightList_FullForm'),2,()=>true,true);
  assert.equal(result.ok,true,result.message);
  assert.equal(added,1);
  assert.equal(basic.className,'active');
  assert.deepEqual(f.submissions,[]);
});

test('實站加欄格式與延後載入附件區，兩個檔案先開空欄再核對，只在離線頁提交一次',async t=>{
  const f=await fixture(t,true);
  f.edit();await f.submit();
  const w=f.target,root=f.shadow(),block=f.at('#C11_RightList_sm_div_ptattach');
  const basic=f.at('#C11_RightList_sm_basic'),att=f.at('#C11_RightList_sm_ptattach');
  const slots=new WeakMap(),actions=[];
  Object.defineProperty(w.HTMLInputElement.prototype,'files',{get(){return slots.get(this)||[];},set(v){slots.set(this,v);}});
  w.DataTransfer=class { constructor(){this.files=[];this.items={add:x=>this.files.push(x)};} };
  const field=i=>'<input type="file" name="ptaFile_'+i+'" id="C11_RightList_ptaFile_'+i+'">';
  att.addEventListener('click',e=>{
    e.preventDefault();actions.push('附件');basic.className='';att.className='active';block.hidden=false;
    if (block.querySelector('input')) return;
    block.innerHTML=field(0)+'<strong class="q-addnew"><a href="javascript:void(null)" onclick="addAttachment()">上傳更多附件</a></strong>'+
      '<input type="file" name="ptazip" id="C11_RightList_ptazip">';
    block.querySelector('a').addEventListener('click',e=>{e.preventDefault();actions.push('空欄');block.insertAdjacentHTML('afterbegin',field(1));});
    // 加欄後原來的第一欄仍應在最前面。
    block.querySelector('a').addEventListener('click',()=>block.prepend(f.at('#C11_RightList_ptaFile_0')));
  });
  basic.addEventListener('click',e=>{e.preventDefault();actions.push('基本');basic.className='active';att.className='';block.hidden=true;});
  const pick=root.querySelector('input[type=file]'),publish=[...root.querySelectorAll('button')].find(b=>b.textContent==='正式發布');
  pick.files=['活動簡章.pdf','研習議程.pdf'].map(n=>new w.File(['示範'],n));
  f.run(pick,'change');
  assert.deepEqual(actions,[]);
  await f.run(publish,'click');
  assert.deepEqual(actions,['附件','空欄','基本']);
  assert.deepEqual(f.submissions,[true],root.querySelector('[role=status]').textContent);
  assert.equal(f.at('[name=ptazip]').files.length,0);
  for(let i=0;i<2;i++)assert.equal(f.at('[name=ptaFile_'+i+']').files[0],pick.files[i]);
});
test('重新綁定欄位或提交鍵停用時，保留有效狀態且不提交',async t=>{
  for (const mutate of [f=>f.at('#TB_pt_name').setAttribute('form','wrong'),
    f=>f.at('#AddReturn').disabled=true,
    f=>f.at('#pt_FCKeditor2_fckid_text').name='other']) {
    const f=await fixture(t);f.edit();await f.submit();
    const publish=[...f.shadow().querySelectorAll('button')].find(b=>b.textContent==='正式發布');
    mutate(f);await f.run(publish,'click');
    assert.equal(f.at('#pt_acti1').checked,true);
    assert.deepEqual(f.submissions,[]);
  }
});

test('清單公告面板只保留兩種複製，不另開寄信或日曆',async t=>{
  const f=await fixture(t);
  f.edit('一、示範公開說明。');
  assert.deepEqual([...f.$('.gw-notice-tools').children].map(b=>b.textContent),['複製內文','複製無障礙 HTML']);
  assert.ok(f.$('.gw-ntpc-gmail'));
  assert.deepEqual(f.messages,[]);
});

for(const mode of ['首頁有公告頁籤','首頁保留隱藏公告清單','公告片段','先還原其他頁籤','頁籤稍後才就緒','左選單只建立頁籤','左選單已自動切換',
  '兩個文字連結','假關閉','其他模組啟用','已有內容','已有稿件','只有關閉鍵','操作期間換模組','只有頁籤沒有左選單'])
test('RPage 首頁切換公告頁籤 · '+mode,async t=>{
  const f=await fixture(t), w=f.target, doc=w.document, events=[];
  const runtime=f.src.chrome.runtime, plain=runtime.sendMessage;
  runtime.sendMessage=m=>plain({...m,type:m.type==='NTPC_PREVIEW'?'NTPC_DIRECT':m.type});
  f.edit();
  const fast=w.setTimeout.bind(w);
  w.setTimeout=(fn,ms,...args)=>fast(fn,ms===150?10:ms,...args);
  const left=f.at('#C11_LeftList_ListDiv'), right=f.at('#C11_RightList');
  const box=f.at('#C11_RightList_ListDiv'), form=f.at('#C11_RightList_FullForm'),heading=f.at('h4');
  left.remove();right.remove();form.remove();heading.remove();box.hidden=false;
  doc.body.insertAdjacentHTML('beforeend','<ul id="maintbul"><li class="active" id="T0">首頁</li></ul>'+
    '<div id="homePage_ListDiv">管理首頁</div><div id="C11" class="hideThis"></div>'+
    '<li id="mainmenu_1_mo" class="active"><a class="drop drop_mo">模組管理</a>'+
    '<ul id="mainmenu_1_sub_mo"><li class="active" id="mainmenu_2_mobilercgptmt"><a>公告模組</a></li></ul></li>');
  const area=f.at('#C11'),bar=f.at('#maintbul');
  const setHash=hash=>{w.history.replaceState(null,'',hash);f.tabs[2].url=w.location.href;};
  const load=()=>{
    f.at('#T0').className='inactive';
    f.at('#T11').className='active';
    f.at('#homePage_ListDiv').hidden=true;
    area.className='showThis';
    setHash('#mobilercgptmt');
    fast(()=>area.append(left,right),35);
  };
  const addTab=()=>{
    const tab=doc.createElement('li');
    tab.id='T11';tab.className='inactive';bar.append(tab);
    tab.innerHTML='<a class="close" href="#">關閉</a><span><a href="javascript:void(0);">公告模組</a></span>';
    const a=tab.querySelector('a:not(.close)');
    tab.querySelector('.close').onclick=()=>events.push('誤按關閉');
    a.onclick=e=>{e.preventDefault();events.push('頁籤');load();};
    if(mode==='兩個文字連結')tab.append(a.cloneNode(true));
    if(mode==='假關閉')a.textContent='關閉';
    if(mode==='只有關閉鍵')a.remove();
    if(mode==='頁籤稍後才就緒'){
      tab.className='';a.hidden=true;
      fast(()=>{tab.className='inactive';a.hidden=false;},100);
    }
  };
  f.at('#mainmenu_1_mo > a').onclick=()=>events.push('誤按展開');
  f.at('#mainmenu_2_mobilercgptmt a').onclick=()=>{
    events.push('左選單');
    fast(()=>{addTab();if(mode==='左選單已自動切換')load();},20);
  };
  if(mode==='先還原其他頁籤'){
    fast(()=>bar.insertAdjacentHTML('beforeend','<li class="inactive" id="T10">其他模組</li>'),40);
    fast(addTab,90);
  }else if(!mode.startsWith('左選單'))addTab();
  if(mode==='只有頁籤沒有左選單')f.at('#mainmenu_1_mo').remove();
  if(mode==='公告片段')setHash('#mobilercgptmt');
  if(mode==='其他模組啟用'){
    f.at('#T0').className='inactive';
    bar.insertAdjacentHTML('beforeend','<li class="active" id="T12">其他模組</li>');
  }
  if(mode==='首頁保留隱藏公告清單')area.append(left,right);
  if(mode==='已有內容')area.textContent='保留內容';
  if(mode==='已有稿件'){
    form.querySelector('#TB_pt_name').value='保留舊稿';
    area.append(form);
  }
  if(mode==='操作期間換模組')fast(()=>setHash('#other'),20);
  box.querySelector('a').onclick=e=>{e.preventDefault();events.push('新增');box.hidden=true;box.after(heading,form);};
  f.browser.update=async()=>f.tabs[2];
  await f.submit();
  const success=['首頁有公告頁籤','首頁保留隱藏公告清單','公告片段','先還原其他頁籤','頁籤稍後才就緒','左選單只建立頁籤','左選單已自動切換','只有頁籤沒有左選單'].includes(mode);
  const expected=success?[...(mode.startsWith('左選單')?['左選單']:[]),
    ...(mode==='左選單已自動切換'?[]:['頁籤']),'新增']:[];
  assert.deepEqual(events,expected,f.$('.gw-notice [role=status]').textContent);
  assert.equal(f.messages.filter(m=>m.type==='NTPC_NEW_DRAFT' && m.enterTab).length,Number(expected.includes('頁籤')));
  assert.equal(f.messages.filter(m=>m.type==='NTPC_FILL').length,Number(success));
  assert.equal(form.querySelector('#TB_pt_name').value,success?'示範公開研習':mode==='已有稿件'?'保留舊稿':'');
  if(success)assert.equal(form.querySelector('#pt_acti1').checked,true);
  assert.equal(f.submissions.length,0);
});

for(const mode of ['舊清單逾時','已登入後台首頁','登入過渡頁','登入後離站','已登入公告片段','登入後保留公告片段',
  '公告清單稍後自動出現','新稿欄位晚到','清單載入期間已有空白稿','等待時換模組','公告選單不唯一','展開時自動載入'])test('研習公告'+mode+'，只在原分頁核對成功後試填一次',async t=>{
  const f=await fixture(t);
  f.edit();
  const login=school.replace('home.php','index.php');
  const api=f.browser, initial=f.target;
  const events=[];
  const plainSend=f.src.chrome.runtime.sendMessage;
  f.src.chrome.runtime.sendMessage=msg=>plainSend({...msg,type:msg.type==='NTPC_PREVIEW'?'NTPC_DIRECT':msg.type});
  const prepareList=(w,expire)=>{
    const doc=w.document, form=doc.querySelector('#C11_RightList_FullForm'),box=doc.querySelector('#C11_RightList_ListDiv'),heading=doc.querySelector('h4');
    form.remove();heading.remove();box.hidden=false;
    const add=box.querySelector('a');
    add.innerHTML='<img alt="add">新增';
    add.addEventListener('click',e=>{
      e.preventDefault();
      events.push(expire?'逾時':'新增空白稿');
      if(expire){
        f.tabs[2].url=login;
        w.dispatchEvent(new w.Event('pagehide'));
      }else{
        box.hidden=true;
        box.after(heading,form);
        if(mode==='新稿欄位晚到'){
          const btn=form.querySelector('#AddReturn'),parent=btn.parentElement;
          btn.remove();w.setTimeout(()=>parent.append(btn),350);
        }
      }
    });
    if(!expire){
      const right=box.parentElement;
      box.remove();
      if(!['舊清單逾時','已登入後台首頁','登入過渡頁'].includes(mode)){
        w.history.replaceState(null,'','#mobilercgptmt');
        f.tabs[2].url=w.location.href;
      }
      doc.body.insertAdjacentHTML('afterbegin','<li id="mainmenu_1_mo"><a class="drop drop_mo">模組管理</a><ul id="mainmenu_1_sub_mo" hidden><li id="mainmenu_2_mobilercgptmt"><a class="nodrop drop_mobilercgptmt">公告模組</a></li></ul></li>');
      if(mode==='清單載入期間已有空白稿')w.setTimeout(()=>right.append(heading,form),200);
      if(mode==='公告清單稍後自動出現')w.setTimeout(()=>right.append(box),200);
      if(mode==='等待時換模組')w.setTimeout(()=>{
        w.history.replaceState(null,'','#other');
        f.tabs[2].url=w.location.href;
      },200);
      if(mode==='公告選單不唯一')doc.body.append(doc.querySelector('#mainmenu_2_mobilercgptmt').cloneNode(true));
      doc.querySelector('#mainmenu_1_mo>a').addEventListener('click',e=>{
        events.push('模組管理');
        if(mode==='展開時自動載入')right.append(box);
        e.target.parentElement.classList.add('active');
        doc.querySelector('#mainmenu_1_sub_mo').hidden=false;
      });
      doc.querySelector('#mainmenu_2_mobilercgptmt a').addEventListener('click',e=>{
        e.preventDefault();events.push('公告模組');right.append(box);
      });
    }
  };
  const home=['新稿欄位晚到','清單載入期間已有空白稿','已登入後台首頁','已登入公告片段','公告清單稍後自動出現','等待時換模組','公告選單不唯一','展開時自動載入'].includes(mode);
  prepareList(initial,!home);
  let afterLogin=home?initial:null, step=0;
  api.get=async tab=>{
    assert.equal(tab,2);
    if(afterLogin && !home && step++===0){
      if(mode==='登入過渡頁')return {...f.tabs[2],url:school.replace('home.php','redirect.php'),status:'loading'};
      if(mode==='登入後離站')return {...f.tabs[2],pendingUrl:'https://other.example.org/platform/'};
    }
    return {...f.tabs[2]};
  };
  api.update=async (tab,args)=>{
    assert.equal(tab,2);assert.deepEqual({...args},{active:true});
    if(f.tabs[2].url===login){
      assert.equal(f.messages.some(m=>m.type==='NTPC_FILL'),false);
      events.push('登入');
      f.tabs[2]={id:2,url:school,status:'complete'};
      afterLogin=f.mount(2,draftPage('159'));
      prepareList(afterLogin,false);
    }else events.push('切換完成');
    return f.tabs[2];
  };
  await f.submit();
  if(['登入後離站','等待時換模組','公告選單不唯一'].includes(mode)){
    assert.deepEqual(events,home?[]:['逾時','登入']);
    assert.equal(f.messages.filter(m=>m.type==='NTPC_FILL').length,0);
    return;
  }
  const enter=['清單載入期間已有空白稿','公告清單稍後自動出現'].includes(mode)?[]:mode==='展開時自動載入'?['模組管理']:['模組管理','公告模組'];
  assert.deepEqual(events,[...(home?[]:['逾時','登入']),...enter,...(mode==='清單載入期間已有空白稿'?[]:['新增空白稿']),'切換完成'],f.$('.gw-notice [role=status]').textContent);
  assert.equal(f.messages.filter(m=>m.type==='NTPC_NEW_DRAFT' && m.enterModule===true).length,enter.length?1:0);
  assert.equal(f.messages.filter(m=>m.type==='NTPC_FILL').length,1);
  assert.equal(afterLogin.document.querySelector('#TB_pt_name').value,'示範公開研習');
  assert.equal(afterLogin.document.querySelector('#pt_acti1').checked,true);
  assert.equal(f.submissions.length,0);
});

test('不同校網自訂分類可從清單試填同一分類，保留原本的有效新稿與人工發布流程',async t=>{
  for(const code of ['159','812']){
    const home='https://demo.ntpc.edu.tw/platform/home.php';
    const board={home,categories:{[code]:'教師 進修'},routes:{training:code}};
    const f=await fixture(t,false,board);
    f.edit();
    await f.submit();
    assert.equal(f.messages[0].home,home);
    assert.equal(f.messages[0].notice.code,code);
    assert.equal(f.at('#TB_pt_name').value,'示範公開研習',f.$('.gw-notice [role=status]').textContent);
    assert.equal(f.at('#pt_acti1').checked,true);
    assert.match(f.shadow().textContent,/教師 進修/);
    assert.equal(f.messages.filter(m=>m.type==='NTPC_FILL').length,1);
    assert.deepEqual(f.submissions,[]);
  }
});

test('多件敏感附件只問一次，取消保留草稿，確認後只提交一次',async t=>{
  const {f,w,pick,publish}=await orderDraft(t);
  const confirmations=[];
  w.confirm=msg=>{confirmations.push(msg);return confirmations.length>1;};
  pick.files=['通知原函.pdf','電子簽核單.pdf','列為機密.pdf','密件.pdf','限閱附件.pdf'].map(name=>new w.File(['示範'],name));
  f.run(pick,'change');
  assert.equal(confirmations.length,0);
  await f.run(publish,'click');
  assert.equal(confirmations.length,1);
  for(const file of pick.files)assert.ok(confirmations[0].includes(file.name));
  assert.deepEqual(f.submissions,[]);
  assert.equal(publish.disabled,false);
  pick.files=pick.files.slice(0,2);
  f.run(pick,'change');
  await f.run(publish,'click');
  assert.equal(confirmations.length,2);
  assert.deepEqual(f.submissions,[true]);
});

for(const id of ['AddReturn','addContinue'])test('校網原生 '+id+' 敏感附件取消不提交，名單學號只提醒',async t=>{
  const f=await fixture(t,id);
  f.edit();await f.submit();
  const w=f.target,input=w.document.createElement('input');
  input.type='file';input.name='ptaFile_0';
  f.at('#C11_RightList_sm_div_ptattach').append(input);
  const files=[new w.File(['示範'],'限閱資料.pdf')];
  Object.defineProperty(input,'files',{get:()=>files});
  let asks=0;
  w.confirm=()=>{asks++;return false;};
  f.at('#'+id).click();
  assert.equal(asks,1);
  assert.deepEqual(f.submissions,[]);
  files[0]=new w.File(['示範'],'名單學號.pdf');
  f.at('#'+id).click();
  assert.equal(asks,1);
  assert.deepEqual(f.submissions,id==='AddReturn'?[true]:[]);
});

test('原函浮窗在標題欄前顯示登入及接續指引，保留附件，不重複試填',async t=>{
  const f=await fixture(t);
  const parent=f.src.document.createElement('div'), calls=[];
  const card=f.src.GW_NOTICE.noticeCard(parent,{title:'示範',body:'說明'},{'155':'公告'},'155',x=>calls.push(x));
  const note=parent.querySelector('[role=status]');
  assert.ok(note.compareDocumentPosition(parent.querySelector('[aria-label=公開標題]')) & 4);
  card.files({ok:true,files:[{name:'簡章.pdf'}]});
  card.progress('login');
  assert.match(note.textContent,/尚未登入.*自動接續.*只保留一個校網後台分頁.*公告模組/);
  card.progress('resume');
  assert.match(note.textContent,/已登入.*不必再按/);
  card.finish('未找到公告入口',false,false);
  assert.match(note.textContent,/只保留一個校網後台分頁.*公告模組.*沒有新增公告草稿.*回公文清單.*未找到公告入口/);
  card.finish('未收到回應',false,true);
  assert.match(note.textContent,/先不要重按/);
  assert.doesNotMatch(note.textContent,/再按一次/);
  assert.match(parent.textContent,/簡章.pdf/);
  assert.equal(calls.length,1);
});
