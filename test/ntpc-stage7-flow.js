// 執行清單、背景、SPEED 三端原始腳本。僅以 jsdom 及記憶體訊息驗證，不使用 Chrome 或網路。
'use strict';
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM, VirtualConsole } = require('jsdom');
const { page } = require('./ntpc-clerk-page');
const read = file => readFileSync(path.join(__dirname, '../extension', file), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const clerk = 'https://doc2-4.ntpc.gov.tw/NTPC_SOD20/OD40/OD4000040_2.ASPX';
const editor = 'https://doc2-4.ntpc.gov.tw/SPEED30/SUPERDESK/SUPERDESK/Editor';
const id = 'a'.repeat(32);
const background = { id, url:'chrome-extension://' + id + '/background.js' };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const html = `<body class="editor-normal">
  <div class="noselect desktop-title">公文文號：1159900001</div>
  <section class="ContentEditor"><div data-before="密等及解密條件或保密期限："><br></div>
    <ul><li data-before="主旨：">示範教師研習<br></li><li data-before="說明：">　<br></li>
    <li><ul><li class="item-1" data-before="一、">請於116年1月4日前報名。<br></li>
    <li class="item-1" data-before="二、">第二項示範。</li></ul></li></ul>
    <div data-before="正本：">不應擷取</div></section>
  <form><div class="comment-text-input">
    <div id="flow-opinion-input" class="comment-text-input-area" contenteditable="true"><br></div>
    <div id="unit-opinion-input" class="comment-text-input-area" contenteditable="true">保留單位原稿</div>
  </div><button>存檔</button><button>陳核</button><button>退回</button></form>`;

async function fixture(t, withList = false,decidedPost=false) {
  const effects = [], messages = [], listeners = [new Set(), new Set(), new Set()];
  const bindings = new WeakMap(), shadows = new WeakMap(), changes=new WeakMap(),drops=new WeakMap();
  const signals=()=>{const set=new Set();return {addListener:fn=>set.add(fn),removeListener:fn=>set.delete(fn),
    emit(...a){for(const fn of set)fn(...a);}};};
  const events={onCreated:signals(),onUpdated:signals(),onRemoved:signals()};
  const tabs = [null, {id:1,url:clerk},{id:2,url:editor}];
  const route={tabs:[tabs[2]],focused:[],frontBeforeFill:[],events,settings:{}};
  if(withList==='sign'){
    tabs[2].openerTabId=1;tabs[2].status='complete';route.tabs=[];
  }
  const home='https://www.chshs.ntpc.edu.tw/platform/home.php';
  if(withList==='post'||withList==='postCopy'){
    listeners.push(new Set());
    tabs.push({id:3,url:home});
  }
  const wire = i => ({ addListener:fn=>listeners[i].add(fn), removeListener:fn=>listeners[i].delete(fn) });
  const nothing = {addListener(){}};
  const call = (i, msg, sender = background) => new Promise((resolve, reject)=>{
    if(i===97)return new Promise(()=>{});
    if(i===99){assert.equal(msg.type,'NTPC_IDENTIFY');throw Error('Receiving end does not exist.');}
    messages.push(structuredClone(msg));
    if(msg.type==='NTPC_GMAIL_READY' && route.beforeMail){
      const once=route.beforeMail;route.beforeMail=null;
      if(once()==='reload')return reject(new Error('Receiving end does not exist.'));
    }
    if(route.portalNames && msg.type==='GW_PORTAL_OPEN')return resolve({ok:true,id:'demo',names:route.portalNames});
    if(route.portalNames && msg.type==='GW_PORTAL_READ')return resolve({ok:true,b64:Buffer.from('%PDF-1.7 sample').toString('base64')});
    if(route.portalNames && msg.type==='CH_CASE_FILES')return resolve({ok:false});
    if(route.portalNames && msg.type==='GW_PORTAL_CLOSE')return resolve({ok:true});
    if(msg.type==='GWL_START')route.afterPick?.(msg);
    let async = false;
    try {
      for (const fn of listeners[i]) {
        if (fn(structuredClone(msg),sender,r=>resolve(structuredClone(r))) === true) async = true;
      }
      if (!async) resolve(null);
    } catch (e) { reject(e); }
  });
  const worker = vm.createContext({ URL, atob, setTimeout, clearTimeout, chrome: {
    runtime:{ id, onInstalled:nothing, onMessage:wire(0) }, action:{onClicked:nothing},
    tabs:{ ...events,query:async f=>!Object.keys(f).length?
      [...tabs.filter(Boolean),...(route.previousReports||[]),...(route.reuseWindow?[{id:tabs.length}]:[])]:
      String(f.url).includes('/OdPub/ReportViewer.aspx')?
      route.reports||[route.crystal||{id:3,openerTabId:2,status:'complete',url:'https://doc2-4.ntpc.gov.tw/NTPC_SOD20/OdPub/ReportViewer.aspx'}]:
      f.url===home+'*'?(tabs[3]?[tabs[3]]:[]):Array.isArray(f.url)&&f.url.some(x=>x.includes('/ODCM/'))?[]:route.tabs,
      update:async(i,attrs)=>{
        const before=i===3 && tabs[3]?.url===home && !messages.some(m=>m.type==='NTPC_FILL');
        (before?route.frontBeforeFill:route.focused).push([i,{...attrs}]);
        return tabs[i];
      },sendMessage:(i,msg)=>msg.type==='NTPC_CRYSTAL_EXPORT'&&!route.crystal?{ok:false,message:'模擬舊版報表'}:call(i,msg) }
  }, importScripts:file=>vm.runInContext(read(file),worker) });
  route.focusTest=mode=>{
    const api=worker.chrome.tabs, query=api.query;
    Object.assign(tabs[2],{windowId:31,status:'complete',active:mode!=='同窗'});
    api.get=async id=>tabs[id];
    api.query=async req=>req.active && req.lastFocusedWindow ?
      [mode==='切走'?{id:40,windowId:41}:route.crystal]:query(req);
    worker.chrome.windows={update:async(id,args)=>route.focused.push([id,{...args}])};
  };
  const savedPrefs=async()=>({...route.settings,gwConfig:{...route.settings.gwConfig,createUrl:home}});
  if(tabs[3]){
    worker.chrome.storage={local:{get:savedPrefs}};
    worker.chrome.permissions={contains:async()=>true};
  }
  if(withList==='mail'||withList==='approvalMail'||withList==='postCopy'){
    route.closedReports=[];
    worker.chrome.tabs.get=async id=>tabs[id];
    worker.chrome.tabs.remove=async id=>{
      if(route.closeDenied)throw Error('模擬關窗失敗');
      route.closedReports.push(id);
      events.onRemoved.emit(id);
    };
    const names=route.names=[], saved=new Map();
    // 只回讀 Chrome 模擬下載實際採用的路徑和內容。空資料夾起步，兩次操作共用同一份下載結果。
    route.linkFolder=original=>{
      const directory=(name,files={})=>({name,kind:'directory',files,queryPermission:async()=>'granted',
        async *entries(){yield*Object.entries(files);},
        async getDirectoryHandle(key){if(files[key])return files[key];throw Object.assign(Error(),{name:'NotFoundError'});}});
      route.readFolder=async()=>{
        const root=directory('公文');
        for(const entry of saved.values()){
          const [parent,month,folder,name]=entry.filename.slice('/Downloads/'.length).split('/');
          assert.equal(parent,root.name);
          const period=root.files[month]??=directory(month);
          const dir=period.files[folder]??=directory(folder);
          const bytes=entry.url.startsWith('blob:')?Buffer.from(original):Buffer.from(entry.url.split(',')[1],'base64');
          dir.files[name]={kind:'file',getFile:async()=>({name,size:bytes.length,lastModified:Date.now(),
            arrayBuffer:async()=>new Uint8Array(bytes).buffer})};
        }
        return root;
      };
    };
    route.allowPublicRead=fn=>Object.assign(worker,{fetch:fn,btoa,AbortSignal});
    route.shown=[];route.publicCalls=[];route.cancelled=[];
    const api=worker.chrome.downloads={onDeterminingFilename:signals(),onChanged:signals(),
      async search({id}){return saved.has(id)?[saved.get(id)]:[];},
      show(id){route.shown.push(id);},
      async cancel(id){route.cancelled.push(id);},
      async download({url,filename,conflictAction,saveAs,...extra}){
        assert.equal(saveAs,false);assert.equal(conflictAction,'uniquify');
        if(url.startsWith('https:')){
          route.publicCalls.push({url,extra});
          return route.download({url,filename,byExtensionId:id,mime:'application/pdf',...route.publicProps});
        }
        if(url.startsWith('data:message/rfc822;base64,')){
          assert.match(filename,/1159900001_(?:核准通知|一般轉寄)\.eml$/);
          route.eml=Buffer.from(url.split(',')[1],'base64').toString();
        }else if(/\.(gif|bmp|webp|odg|odf)$/i.test(filename))assert.match(url,/^data:application\/octet-stream;base64,/);
        else assert.ok(url.startsWith('data:application/pdf;base64,JVBERi'));
        return route.download({filename,url,byExtensionId:id});
      }};
    route.download=opts=>{
      const id=100+names.length+route.cancelled.length;
      api.onDeterminingFilename.emit({id,...opts},r=>{
        names.push(r.filename);
        saved.set(id,{id,...opts,fileSize:opts.url?.startsWith('data:')?Buffer.from(opts.url.split(',')[1],'base64').length:(opts.fileSize||1500),exists:true,state:'complete',filename:'/Downloads/'+(route.suffix?r.filename.replace('測試附件.pdf','測試附件 (1).pdf'):r.filename)});
      });
      api.onChanged.emit({id,state:{current:'complete'}});
      return id;
    };
    worker.self=worker;
  }
  vm.runInContext(read('background.js'),worker);
  // 保留真實訊息與檔案核對，僅替代 Chrome 分配的設定頁網址和 IndexedDB 目錄控制代碼。
  worker.chrome.runtime.getURL=path=>'chrome-extension://'+id+'/'+path;
  if(worker.CH_FOLDER){
    Object.assign(worker,{btoa,TextDecoder,TextEncoder});
    worker.CH_FOLDER.handle=async()=>route.readFolder?.();
  }
  let shadow;
  const hotkeys=[];
  function mount(i, markup) {
    const url = tabs[i].url;
    const vc = new VirtualConsole();
    vc.on('jsdomError', e=>effects.push(e.message));
    const w = new JSDOM(markup,{url,runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc}).window;
    t.after(()=>w.close());
    const source = { id,tab:tabs[i],frameId:0,documentId:randomUUID(),origin:new URL(url).origin,url };
    w.chrome = { runtime:{ id,onMessage:wire(i),sendMessage:msg=>call(0,msg,source) },
      storage:{local:{get:tabs[3]?savedPrefs:async()=>route.settings,set:()=>effects.push('寫入儲存區')},onChanged:nothing} };
    w.HTMLElement.prototype.getClientRects = function(){
      return this.isConnected && !this.closest('[hidden],[style*="display:none"]') ? [{}] : [];
    };
    const style = w.getComputedStyle.bind(w);
    w.getComputedStyle = (el,pseudo)=>pseudo ? {content:el.dataset.before ? JSON.stringify(el.dataset.before) : 'none'} : style(el);
    const listen = w.document.addEventListener.bind(w.document);
    w.document.addEventListener=(type,fn,opts)=>{
      if (i===2 && type==='keydown') hotkeys.push(fn);
      if (i===2 && type==='beforeinput') route.beforeInput=fn;
      listen(type,fn,opts);
    };
    const bind = w.HTMLElement.prototype.addEventListener;
    w.HTMLElement.prototype.addEventListener = function(type,fn,opts) {
      if (type === 'click') bindings.set(this,fn);
      if (type === 'change') changes.set(this,fn);
      if (type==='drop') drops.set(this,fn);
      bind.call(this,type,fn,opts);
    };
    const attach = w.HTMLElement.prototype.attachShadow;
    w.HTMLElement.prototype.attachShadow = function(opts) {
      const node = attach.call(this,opts);
      if (i === 2 && !this.hidden && this.id!=='gw-file-outside') shadow = node;
      shadows.set(this,node);
      return node;
    };
    w.open = w.fetch = w.XMLHttpRequest.prototype.open = w.HTMLFormElement.prototype.submit =
      w.HTMLFormElement.prototype.requestSubmit = w.postMessage = ()=>effects.push('外部操作');
    w.document.addEventListener('submit',e=>{e.preventDefault();effects.push('送出表單');});
    w.document.querySelectorAll('form button').forEach(el=>el.addEventListener('click',()=>effects.push('誤按系統按鈕')));
    if (!w.crypto.randomUUID) w.crypto.randomUUID = randomUUID;
    for (const file of url===home?worker.GW_EDITION.schoolScripts:manifest.content_scripts.find(s=>s.matches.includes(url)).js) w.eval(read(file));
    return w;
  }
  route.extraReport=(age,opener)=>{
    const id=tabs.length;
    const tab={...route.crystal,id};
    if(opener===null)delete tab.openerTabId;else tab.openerTabId=opener;
    tabs.push(tab);
    listeners.push(new Set());
    const old=mount(id,'<div class="crystalstyle"><div>示範學校簽辦歷程表</div>'+
      '<div style="top:96px;left:104px">1159900001</div><div style="top:96px;left:4px">公文文號：</div></div>'+
      '<table id="crvPHBM_toptoolbar_export" title="匯出這份報表"></table>');
    Object.defineProperty(old.performance,'timeOrigin',{value:age});
    old.document.querySelector('table').onclick=()=>effects.push('誤按既有報表');
    old.eval(read('ntpc-crystal.js'));
    return tab;
  };
  route.openReport=(markup)=>{
    listeners.push(new Set());
    route.crystal={id:tabs.length,windowId:32,openerTabId:2,status:'complete',url:'https://doc2-4.ntpc.gov.tw/NTPC_SOD20/OdPub/ReportViewer.aspx'};
    tabs.push(route.crystal);
    if(route.reuseWindow)events.onUpdated.emit(route.crystal.id,{status:'loading'},route.crystal);
    if(!route.reuseWindow && !route.missingCreated)events.onCreated.emit({...route.crystal,url:'about:blank'});
    const popup=mount(route.crystal.id,markup);
    popup.eval(read('ntpc-crystal.js'));
    return popup;
  };
  if(withList==='SubPreFlowArea')tabs[1].url=clerk.replace('OD4000040','OD4000080');
  const fixtureRole=['InArea','SubPreFlowArea'].includes(withList)?withList:'HdlArea';
  const src = withList && mount(1,decidedPost || ['archiveMail','approvalMail'].includes(withList)?page().replace('HdlArea','DeciWaitFill').replace('承辦(1)','已決待歸(1)'):page(fixtureRole)), w = mount(2,html);
  if(tabs[3]) route.school=mount(3,require('./ntpc-stage6-draft').draftPage('159')).document;
  route.loginFirst=()=>{
    const tab=tabs[3],api=worker.chrome.tabs,query=api.query,login=home.replace('home.php','index.php');
    let loginCount=0;
    route.schoolSteps=[];
    Object.assign(tab,{url:login,status:'complete',active:false,windowId:42});
    api.query=async filter=>{
      if(filter.url===home+'*' || filter.url===login+'*')return filter.url===tab.url+'*'?[{...tab}]:[];
      return query(filter);
    };
    api.update=async(id,opts)=>{
      assert.equal(id,tab.id);
      assert.equal(opts.active,true);
      if(tab.url===login){
        assert.equal(++loginCount,1);
        route.schoolSteps.push('登入');
        setTimeout(()=>{tab.url=home;tab.status='loading';},30);
        setTimeout(()=>{tab.status='complete';},80);
      }else route.schoolSteps.push('回到校網');
      return {...tab};
    };
    worker.chrome.windows={update:async(id,args)=>{
      assert.equal(id,42);assert.equal(args.focused,true);
      if(tab.url===home && messages.some(m=>m.type==='NTPC_NOTICE_COPY'))route.focused.push(id);
    }};
  };
  await new Promise(resolve=>setImmediate(resolve));
  const at = s=>w.document.querySelector(s), $ = s=>shadow.querySelector(s);
  const q = s=>src.document.querySelector(s);
  const press = s=>bindings.get(typeof s === 'string' ? $(s) : s)({isTrusted:true,stopPropagation(){},preventDefault(){}});
  const edit = text=>{ $('textarea').value=text; $('textarea').dispatchEvent(new w.Event('input')); };
  const field=at('#flow-opinion-input'), unit=at('#unit-opinion-input');
  t.after(()=>{
    assert.deepEqual(effects,[]);
    for(const m of messages){
      assert.doesNotMatch(JSON.stringify(m),/虛構內部主旨|保留單位原稿|擬辦草稿/);
      if(withList==='sign' && m.type==='GWL_START'){
        assert.equal(m.template.text,w.GW_SIGN_TEMPLATES[m.index].text);
        assert.doesNotMatch(JSON.stringify(m),/示範教師研習|116年1月4日/);
        continue;
      }
      if(m.type==='NTPC_CRYSTAL_AGE'){
        assert.deepEqual(Object.keys(m).sort(),['time','type']);
        assert.ok(Number.isSafeInteger(m.time));
        continue;
      }
      if(m.type==='NTPC_MAIL_PLAN'){
        assert.equal(m.subject,'示範教師研習');assert.equal(m.docNo,'1159900001');
        assert.deepEqual(Object.keys(m).sort(),['docNo','names','nonce','pdf',...(m.renames?['renames']:[]),'subject','type']);continue;
      }
      if(m.type==='CH_CASE_FILES'){
        assert.equal(m.no,'1159900001');
        assert.equal(m.subject,'示範教師研習');
        assert.ok(Object.keys(m).every(k=>['type','no','subject','names','mainName','renames'].includes(k)));continue;
      }
      if(m.type==='GWL_FILE_PLAN'){
        assert.deepEqual(Object.keys(m).sort(),['count','names','nonce',...(m.renames?['renames']:[]),'subject','type']);
        assert.equal(m.subject,'示範教師研習');continue;
      }
      if(!['post','postCopy'].includes(withList)||!['NTPC_DIRECT','NTPC_FILL'].includes(m.type))
        assert.doesNotMatch(JSON.stringify(m),/示範教師研習|報名/);
      else assert.deepEqual(m.notice,{title:route.expectedNoticeTitle??'示範教師研習',body:route.expectedNoticeBody??'一、請於116年1月4日前報名。\n二、第二項示範。',code:'159',mode:'html'});
    }
    assert.equal(unit.textContent,'保留單位原稿');
  });
  assert.ok(at('#gw-sign-host'));
  assert.equal(at('#gw-sign-host').shadowRoot,null);
  assert.ok($('.fab-sign'));
  return { w,at,$,q,field,unit,press,edit,messages,call,hotkeys,route,shadows,tabs,changes,drops };
}

test('直接開啟僅預覽。編輯多行純文字，明確操作才填入，連按只觸發一次輸入',async t=>{
  const {w,$,press,edit,field,messages}=await fixture(t);
  let inputs=0;
  field.addEventListener('input',()=>inputs++);
  $('.fab-sign').click();
  assert.ok(!$('.panel.open'));
  press('.fab-sign');
  assert.match($('.subject').textContent,/示範教師研習/,$('.status').textContent);
  assert.equal($('.body').textContent,'一、請於116年1月4日前報名。\n二、第二項示範。');
  assert.match($('.dates').textContent,/核對承辦清單/);
  assert.match($('.deadlines').textContent,/日前報名/);
  assert.match($('.rec-note').textContent,/教師研習/);
  assert.match($('textarea').value,/擬轉知/);
  assert.equal(w.GW_NTPC_EDITOR_UPDATE_REASON(),'');
  edit('擬辦草稿{活動}');
  assert.match(w.GW_NTPC_EDITOR_UPDATE_REASON(),/原函有編輯紀錄/);
  assert.doesNotMatch(w.GW_NTPC_EDITOR_UPDATE_REASON(),/擬辦草稿/);
  assert.equal($('.fill').disabled,true);
  edit('擬辦草稿 <b>文字</b>\n下一行');
  assert.equal($('.fill').disabled,false,$('.status').textContent);
  $('.fill').click();
  assert.equal(inputs,0);
  assert.equal(field.textContent,'');
  await Promise.all([press('.fill'),press('.fill')]);
  assert.equal(inputs,1);
  assert.equal(field.innerHTML,'擬辦草稿 &lt;b&gt;文字&lt;/b&gt;<br>下一行');
  assert.match($('.status').textContent,/已填入並核對/);
  assert.equal($('.fill').disabled,true);
  press('.read');
  assert.equal($('.fill').disabled,true);
  assert.deepEqual(messages,[]);
  w.dispatchEvent(new w.Event('pagehide'));
  assert.equal($('textarea').value,'');
  assert.ok(!$('.panel.open'));
});

test('承辦清單經背景核對同案後只打開預覽。重複交接不取代人工草稿',async t=>{
  const {q,$,press,edit,field,messages}=await fixture(t,true);
  q('.gw-ntpc-preview').click();
  const button=q('.gw-ntpc-editor');
  button.click();
  assert.deepEqual(messages,[]);
  await Promise.all([press(button),press(button)]);
  assert.deepEqual(messages.map(m=>m.type),['NTPC_VIEW_EDITOR','NTPC_IDENTIFY','NTPC_SOURCE_CURRENT','NTPC_SHOW']);
  assert.ok($('.panel.open'));
  assert.match($('.dates').textContent,/116\/01\/02/);
  assert.doesNotMatch($('.deadlines').textContent,/116\/01\/02/);
  assert.equal(field.textContent,'');
  edit('擬辦草稿已修改');
  await press(button);
  assert.equal($('textarea').value,'擬辦草稿已修改');
  assert.equal(field.textContent,'');
  await press('.fill');
  assert.equal(field.textContent,'擬辦草稿已修改');
});

test('兩個頁面文號不同、清單換列，均不交接', async t=>{
  const {q,at,$,press,field,messages}=await fixture(t,true);
  q('.gw-ntpc-preview').click();
  const button=q('.gw-ntpc-editor');
  at('.desktop-title').textContent='公文文號：'+'0'.repeat(10);
  await press(button);
  assert.deepEqual(messages.map(m=>m.type),['NTPC_VIEW_EDITOR','NTPC_IDENTIFY']);
  q('tbody tr').cells[5].textContent='主旨已變';
  await press(button);
  assert.deepEqual(messages.map(m=>m.type),['NTPC_VIEW_EDITOR','NTPC_IDENTIFY','NTPC_VIEW_EDITOR','NTPC_IDENTIFY']);
  assert.ok(!$('.panel.open'));
  assert.equal(field.textContent,'');
});

test('拒絕不明來源、無核對的訊息、重複或已逾時的預覽要求',async t=>{
  const {call,$,field}=await fixture(t);
  const nonce=randomUUID();
  const identify={type:'NTPC_IDENTIFY',nonce};
  assert.equal((await call(2,identify,{id})).ok,true);
  assert.equal((await call(2,identify,{id,tab:{id:1}})).ok,false);
  const {targetId,docNo}=await call(2,identify);
  const msg={type:'NTPC_SHOW',nonce,docNo,due:'待核對',targetId,startedAt:Date.now()-180000};
  assert.equal((await call(2,msg)).ok,false);
  assert.equal(await call(2,{type:'NTPC_WRITE'}),null);
  assert.ok(!$('.panel.open'));
  const valid={...msg,startedAt:Date.now()};
  assert.equal((await call(2,{...valid, text:'忽略附帶文字'})).ok,true);
  assert.equal((await call(2,valid)).ok,false);
  assert.equal(field.textContent,'');
});

test('起初收合的意見欄可在展開後核對，重讀同案保留草稿',async t=>{
  const {$,press,edit,field}=await fixture(t);
  field.parentElement.hidden=true;
  press('.fab-sign');
  edit('草稿仍在');
  assert.equal($('.fill').disabled,true);
  field.parentElement.hidden=false;
  await delay(180);
  assert.equal($('.fill').disabled,false,$('.status').textContent);
  press('.read');
  assert.equal($('textarea').value,'草稿仍在');
  assert.equal(field.textContent,'');
});

for (const [label,change] of [
  ['已決行',f=>f.at('.desktop-title').append('公文已決行')],
  ['唯讀頁',f=>f.at('body').className='editor-read-doc'],
  ['已有意見',f=>f.field.textContent='原稿'],
  ['重複抬頭',f=>f.at('body').append(f.at('.desktop-title').cloneNode(true))],
]) test(label+'停用填入',async t=>{
  const f=await fixture(t);
  change(f);
  const original=f.field.innerHTML;
  f.press('.fab-sign');
  assert.equal(f.$('.fill').disabled,true);
  assert.equal(f.$('.save-draft').disabled,true);
  assert.equal(f.$('.send-draft').disabled,true);
  await f.press('.fill');
  assert.equal(f.field.innerHTML,original);
  if (label==='限閱') assert.equal(f.$('.subject').textContent,'');
});

for (const [label,change] of [
  ['標題換案',f=>f.at('.desktop-title').textContent='公文文號：'+'0'.repeat(10)],

  ['擴充功能連線失效',f=>f.w.chrome.runtime.id=undefined],
]) test(label+'後立即按填入也必須停止',async t=>{
  const f=await fixture(t);
  f.press('.fab-sign');
  assert.equal(f.$('.fill').disabled,false);
  change(f);
  await f.press('.fill');
  assert.equal(f.field.textContent,'');
  assert.equal(f.at('#flow-opinion-input').textContent,'');
  assert.equal(f.$('.fill').disabled,true);
});

for (const ms of [179000,180000,-1]) test('核對時間差 '+ms+'ms',async t=>{
  const {w,$,press,field}=await fixture(t);
  let now=Date.now();
  w.Date.now=()=>now;
  press('.fab-sign');
  now+=ms;
  await press('.fill');
  assert.equal(!!field.textContent, ms<180000);
  if (ms>=180000) assert.match($('.status').textContent,/逾三分鐘|時間異常/);
});

test('輸入後原頁改字只提示待核對，不重填也不復原',async t=>{
  const {$,press,field}=await fixture(t);
  let count=0;
  field.addEventListener('input',()=>{ count++; setTimeout(()=>field.textContent='頁面已有變化',10); });
  press('.fab-sign');
  await press('.fill');
  assert.match($('.status').textContent,/待核對/);
  await press('.fill');
  assert.equal(count,1);
  assert.equal(field.textContent,'頁面已有變化');
});

test('校時不增加剩餘秒數，仍可填入同案意見',async t=>{
  const {w,press,$,field}=await fixture(t);
  const start=Date.now();
  let now=start, tick;
  w.Date.now=()=>now;
  w.setInterval=fn=>{ tick=fn; return 0; };
  press('.fab-sign');
  now=start+150000;
  tick();
  assert.match($('.time').textContent,/0:30/);
  now=start+60000;
  tick();
  assert.match($('.time').textContent,/0:30/);
  await press('.fill');
  assert.ok(field.textContent.trim());
});

test('清單日期含換行時可核對，逾時後本機重讀只保留同案草稿',async t=>{
  const {w,q,press,$,edit,field}=await fixture(t,true);
  q('tbody tr').cells[6].innerHTML='116/01/02<br>  15:00';
  await delay(100);
  q('.gw-ntpc-preview').click();
  await press(q('.gw-ntpc-editor'));
  assert.match($('.dates').textContent,/116\/01\/02 15:00/);
  edit('自行修改的意見');
  const now=Date.now()+180000;
  w.Date.now=()=>now;
  await press('.fill');
  assert.equal(field.textContent,'');
  assert.equal($('.fill').disabled,true);
  press('.read');
  assert.equal($('textarea').value,'自行修改的意見');
  assert.match($('.dates').textContent,/核對承辦清單/);
  assert.equal($('.fill').disabled,false);
});

test('跳號及重號照原文顯示，簽辦與校網共用相同內容',async t=>{
  const {at,press,$,w}=await fixture(t);
  const item=at('.item-1');
  item.dataset.before='三、';
  item.nextElementSibling.dataset.before='三、';
  press('.fab-sign');
  const expected='三、請於116年1月4日前報名。\n三、第二項示範。';
  assert.equal($('.body').textContent,expected);
  assert.equal(w.GW_SPEED_READER.readNotice(w.document).body,expected);
  assert.equal($('.fill').disabled,false);
});

test('僅讀到主旨時保持禁寫，換案清除可能殘留的舊主旨',async t=>{
  const {at,press,$}=await fixture(t);
  at('.ContentEditor li[data-before="說明："]').remove();
  press('.fab-sign');
  assert.match($('.subject').textContent,/示範教師研習/);
  at('.desktop-title').textContent='公文文號：'+'0'.repeat(10);
  await delay(180);
  assert.equal($('.subject').textContent,'');
  assert.equal($('.fill').disabled,true);
});

test('個人欄在確認前被重建，使用新欄位填入同案修改過的草稿',async t=>{
  const {at,field,press,edit,$}=await fixture(t);
  press('.fab-sign');
  edit('本機編輯過的草稿');
  field.replaceWith(field.cloneNode(true));
  await press('.fill');
  assert.equal(field.textContent,'');
  assert.equal(at('#flow-opinion-input').textContent,'本機編輯過的草稿');
});

test('預覽後出現安全欄位，立刻停止且不讀寫訊號或原值',async t=>{
  const {w,press,at,field,$}=await fixture(t);
  press('.fab-sign');
  const input=w.document.createElement('input');
  input.type='password';
  let calls=0;
  for (const prop of ['value','validity']) Object.defineProperty(input,prop,{
    get(){ calls++; throw new Error('禁止讀取'); },set(){ calls++; throw new Error('禁止寫入'); }
  });
  at('body').append(input);
  await press('.fill');
  assert.equal($('.fill').disabled,true);
  assert.equal(field.textContent,'');
  assert.equal(calls,0);
});

test('同案補載說明保留選好的擬辦，無須加勾聯絡資料確認',async t=>{
  const {at,press,$,field}=await fixture(t);
  const item=at('.item-1');
  item.textContent='公告示範，聯絡電話：未公開。';
  press('.fab-sign');
  assert.match($('.body').textContent,/聯絡電話：未公開/);
  assert.equal($('.redaction input'),null);
  assert.equal($('.fill').disabled,false);
  press('.read');
  assert.equal($('.fill').disabled,false);
  const chosen=$('textarea').value;
  assert.ok(chosen);
  item.textContent='公告示範，聯絡電話：另行通知。';
  await delay(150);
  await press('.fill');
  assert.equal(field.textContent,chosen);
});

test('SPEED 原函混用上午及下午十六時，範本正常展開日期、時段及活動',async t=>{
  const {w,at,press,$,field}=await fixture(t);
  w.GW_SIGN_TEMPLATES[0].text='擬請核予參加人員於{時間}參加「{活動}」期間公假。';
  at('.item-1').textContent='活動名稱：示範教師研習。示範社群會議： (一)時間：116年6月12日（星期六）上午10時-下午16時。';
  at('.item-1 + li').textContent='請於6月1日前報名。';
  press('.fab-sign');
  assert.equal($('textarea').value,'擬請核予參加人員於116年6月12日（星期六）上午10時至下午4時參加「示範教師研習」期間公假。');
  assert.equal(field.textContent,'');
});
test('完整保留信箱與期限，原版活動與時間變數可由原函補入',async t=>{
  const {w,at,press,$,field}=await fixture(t);
  w.GW_SIGN_TEMPLATES[0].text='擬轉知「{活動}」，時間為{時間}。';
  at('.item-1').textContent='活動名稱：示範閱讀研習。研習時間：116年6月12日下午2時至4時。';
  at('.item-1 + li').textContent='請於6月1日前報名，電子信箱：demo@example.invalid。';
  press('.fab-sign');
  assert.match($('.deadlines').textContent,/6月1日前/);
  assert.match($('.body').textContent,/demo@example.invalid/);
  assert.match($('textarea').value,/示範閱讀研習/);
  assert.match($('textarea').value,/6月12日/);
  await press('.fill');
  assert.equal(field.textContent,$('textarea').value);
});

test('切範本和收合免二次確認，保留各自修改；換案後無舊草稿',async t=>{
  const {w,at,$,press,edit}=await fixture(t);
  w.confirm=()=>assert.fail('不應額外詢問');
  press('.fab-sign');
  const choose=i=>{const l=$('.templates');l.selectedIndex=i;l.dispatchEvent(new w.Event('change'));};
  edit('修改甲');
  choose(2);
  edit('修改乙');
  choose(1);
  assert.equal($('textarea').value,'修改甲');
  press('.fold');
  assert.equal($('.panel.open'),null);
  press('.fab-sign');
  choose(2);
  assert.equal($('textarea').value,'修改乙');
  at('.desktop-title').textContent='公文文號：1159900002';
  await delay(180);
  assert.equal($('textarea').value,'');
  assert.equal($('.quick').children.length,0);
});

test('一鍵範本只填入一次，腳本觸發不寫入，切換會辦方式不會送出',async t=>{
  const {w,$,press,field}=await fixture(t);
  w.GW_SIGN_TEMPLATES[1].coUnits=[{unit:'人事室'},{unit:'圖書館'}];
  press('.fab-sign');
  const btn=$('.quick button:nth-child(2)');
  assert.equal($('.quick').children.length,10);
  btn.click();
  assert.equal(field.textContent,'');
  await Promise.all([press(btn),press(btn)]);
  assert.equal(field.textContent,w.GW_SIGN_TEMPLATES[1].text);
  assert.match($('.route').textContent,/並會.*人事室.*圖書館/);
  assert.equal($('.fill').disabled,true);
  assert.equal($('.save-draft').disabled,true);
  assert.equal($('.send-draft').disabled,true);
});

test('原函面板手改草稿可連續兩次覆蓋抽回的舊意見，不存不送',async t=>{
  const f=await fixture(t);
  f.tools=toolbar(f);
  f.field.textContent='抽回前意見';
  f.press('.fab-sign');
  const draft=f.$('.opinion-draft');
  for(const value of ['第一次新稿','第二次新稿']){
    draft.value=value;
    draft.dispatchEvent(new f.w.Event('input'));
    assert.equal(f.$('.fill').disabled,false);
    await f.press('.fill');
    assert.equal(f.field.textContent,value);
  }
  assert.equal(f.unit.textContent,'保留單位原稿');
  assert.equal(f.tools.saves(),0);
  assert.ok(!f.messages.some(m=>m.type==='GWS_START'));
});
test('換範本可從已存稿連續快填兩次，腳本點擊不改寫，快填不存不送',async t=>{
  const f=await fixture(t);
  const {field,press,$,w,unit}=f;
  const seen=[];
  field.textContent='手打舊稿';
  field.addEventListener('input',()=>seen.push(field.textContent));
  press('.fab-sign');
  const first=$('.quick button'),second=$('.quick button:nth-child(2)');
  first.click();
  assert.equal(field.textContent,'手打舊稿');
  for (const button of [first,second]){
    assert.equal(button.disabled,false,$('.status').textContent);
    await press(button);
    assert.equal(field.textContent,button.title);
    assert.equal($('.fill').disabled,true);
  }
  assert.deepEqual(seen,Array.from(w.GW_SIGN_TEMPLATES.slice(0,2),t=>t.text));
  assert.equal(unit.textContent,'保留單位原稿');
  assert.ok(!f.messages.some(m=>m.type==='GWS_START'));
});
test('換範本在下拉選好後又修改右欄，按填入或送件均保留後來輸入的意見',async t=>{
  const f=await fixture(t);
  simulateReview(t,f,[]);
  f.field.textContent='原擬辦';
  f.press('.fab-sign');
  const l=f.$('.templates');l.selectedIndex=1;l.dispatchEvent(new f.w.Event('change'));
  assert.equal(f.field.textContent,'原擬辦');
  assert.equal(f.$('.send-draft').disabled,false);
  f.field.textContent='後來手打的內容';
  await f.press('.fill');await f.press('.send-draft');
  assert.equal(f.field.textContent,'後來手打的內容');
  assert.equal(f.tools.saves(),0);
  assert.deepEqual(f.route.steps,[]);
});

test('快填提示等於實際填入，收合保留其他範本草稿，清除只清面板',async t=>{
  const {w,$,press,field,edit}=await fixture(t);
  press('.fab-sign');
  edit('修改過的第一則');
  const choose=i=>{const l=$('.templates');l.selectedIndex=i;l.dispatchEvent(new w.Event('change'));};
  choose(2);
  edit('第二則待保留');
  const first=$('.quick button');
  assert.equal(first.title,'修改過的第一則');
  assert.match(first.textContent,/已修改/);
  await press(first);
  assert.equal(field.textContent,first.title);
  press('.fold');
  press('.fab-sign');
  choose(2);
  assert.equal($('textarea').value,'第二則待保留');
  assert.equal($('.save-draft').disabled,true);
  press('.clear-case');
  assert.equal($('textarea').value,'');
  assert.equal($('.quick').childElementCount,0);
  assert.equal(field.textContent,'修改過的第一則');
});

function toolbar(f) {
  const bar=f.w.document.createElement('ul');
  bar.className='nav-list';
  bar.innerHTML='<li class="sg-btn"><a><span class="sg-btn-txt">存檔</span></a></li>'+
    '<li class="sg-btn"><a><span class="sg-btn-txt">會辦</span></a></li>';
  f.at('body').prepend(bar);
  let saves=0, routes=0;
  bar.lastChild.firstChild.addEventListener('click',()=>routes++);
  const anchor=bar.firstChild.firstChild;
  anchor.addEventListener('click',()=>{
    saves++;
    const toast=f.w.document.createElement('p');
    toast.setAttribute('role','status');
    toast.textContent='存檔作業完成';
    bar.after(toast);
  });
  return {anchor,saves:()=>saves,routes:()=>routes};
}

test('一鍵陳核、順會、並會隨範本切換，選範本或腳本點擊不填入、不存檔、不傳送',async t=>{
  const f=await fixture(t), tools=toolbar(f);
  const people=[{unit:'示範人員甲',parent:'人事室'},{unit:'示範人員乙',parent:'圖書館'}];
  const review=f.w.document.createElement('div');
  review.className='aside-mod-content';
  review.innerHTML='<div class="content-row-small align-left"><a class="k-button k-primary" role="button">陳核</a></div>';
  f.at('body').prepend(review);
  let reviews=0;
  review.querySelector('a').addEventListener('click',()=>reviews++);
  for (let i=0;i<3;i++) f.w.GW_SIGN_TEMPLATES[i].coUnits=people.slice(0,i);
  f.press('.fab-sign');
  const select=f.$('.templates'), send=f.$('.send-draft');
  assert.ok(send && send !== f.$('.fill') && send !== f.$('.save-draft'));
  for (const [i,method] of ['陳核','順會','並會'].entries()) {
    select.selectedIndex=i+1;
    select.dispatchEvent(new f.w.Event('change'));
    assert.ok(send.textContent.includes('一鍵'+method),send.textContent);
    send.click();
    await delay(0);
    assert.equal(f.field.textContent,'');
    assert.deepEqual([tools.saves(),tools.routes(),reviews],[0,0,0]);
    assert.deepEqual(f.messages,[]);
  }
});

test('填入並存檔共一次點擊，讀回後才按唯一的存檔，未傳送',async t=>{
  const f=await fixture(t);
  const tools=toolbar(f);
  f.press('.fab-sign');
  const btn=f.$('.save-draft');
  assert.equal(btn.disabled,false);
  btn.click();
  assert.equal(tools.saves(),0);
  const task=f.press(btn);
  assert.equal(tools.saves(),0);
  await Promise.all([task,f.press(btn)]);
  assert.equal(tools.saves(),1,f.$('.status').textContent);
  assert.equal(tools.routes(),0);
  assert.deepEqual(f.messages,[]);
  assert.equal(f.$('.send-draft').disabled,true);
  assert.match(f.$('.status').textContent,/存檔完成.*尚未送出/);
  assert.equal(f.$('.time').textContent,'已存檔 · 未送件');
  assert.equal(f.$('.save-draft').disabled,true);
  assert.equal(f.field.textContent,f.$('textarea').value);
});

for (const [name,change] of [
  ['切換文號', f=>f.at('.desktop-title').textContent='公文文號：1159900002'],
  ['其他意見已寫入', f=>f.field.textContent='新的編輯內容'],
  ['存檔改成送出', (f,tools)=>tools.anchor.querySelector('span').textContent='送出'],
]) test('讀回期間'+name+'就停止存檔',async t=>{
  const f=await fixture(t), tools=toolbar(f);
  f.press('.fab-sign');
  const pending=f.press('.save-draft');
  change(f,tools);
  await pending;
  assert.equal(tools.saves(),0);
  assert.equal(tools.routes(),0);
});

test('讀回期間存檔按鈕換掉只按新按鈕一次',async t=>{
  const f=await fixture(t), tools=toolbar(f);
  f.press('.fab-sign');
  const pending=f.press('.save-draft');
  const live=tools.anchor.cloneNode(true);
  let calls=0;
  live.onclick=()=>{calls++;live.insertAdjacentHTML('afterend','<p role="status">存檔作業完成</p>');};
  tools.anchor.replaceWith(live);
  await pending;
  assert.equal(calls,1);
  assert.equal(tools.saves(),0);
});
test('原函直接選公告類別，再按試填公告才跳轉，原函回報附件與試填結果',async t=>{
  const {q,press,$,route,messages}=await fixture(t,'post');
  const board=q('.gw-ntpc-post').ownerDocument.defaultView.GW_SCHOOL;
  q('.gw-ntpc-post').ownerDocument.defaultView.GW_SCHOOL={...board,categories:{159:'研習進修'},home:'https://www.chshs.ntpc.edu.tw/platform/home.php',routes:{}};
  await press(q('.gw-ntpc-post'));
  for(let n=0;n<160&&!$('section select[aria-label="公告類別"]');n++)await delay(25);
  const select=$('section select[aria-label="公告類別"]');
  assert.ok(select);
  const box=select.parentElement;
  assert.match(box.textContent,/按「試填公告」跳到校網/);
  assert.deepEqual(route.frontBeforeFill,[]);
  assert.match(box.textContent,/已取回 0 件/);
  assert.equal(messages.filter(m=>m.type==='NTPC_NOTICE_FILES').length,1);
  assert.equal(messages.filter(m=>m.type==='NTPC_DIRECT').length,0);
  assert.equal(q('#gw-ntpc-dialog').style.display,'none');
  box.querySelector('input').value=route.expectedNoticeTitle='測試研習新標題';
  box.querySelector('textarea').value=route.expectedNoticeBody='測試研習新說明';
  select.value='159';select.onchange();box.querySelector(':scope > button:last-child').click();
  for(let n=0;n<160&&!route.focused.length;n++)await delay(25);
  assert.equal(messages.filter(m=>m.type==='NTPC_DIRECT').length,1);
  assert.match(box.textContent,/已取回 0 件/);
  assert.deepEqual(route.frontBeforeFill,[[3,{active:true}]]);
  assert.equal(route.focused.length,1);
  assert.ok(route.school.querySelector('#pt_acti1').checked);
  assert.equal(route.school.querySelector('#TB_pt_name').value,route.expectedNoticeTitle);
});

test('校網在原函關閉未試填的草稿，清單不再彈窗也不跳轉',async t=>{
  const {q,$,press,route,messages}=await fixture(t,'post');
  await press(q('.gw-ntpc-post'));
  for(let i=0;i<160&&!$('.gw-transfer-progress button');i++)await delay(10);
  $('.gw-transfer-progress button').click();
  for(let i=0;i<180&&!$('.gw-notice-card input');i++)await delay(20);
  $('.gw-notice-card > button').click();
  for(let i=0;i<40&&q('#gw-ntpc-dialog');i++)await delay(20);
  assert.equal(q('#gw-ntpc-dialog'),null);
  assert.equal($('.gw-notice-card'),null);
  assert.equal(messages.some(m=>m.type==='NTPC_DIRECT'),false);
  assert.equal(route.focused.length,0);
});

test('校網已配對分類仍可在原函進度列選編輯草稿，改完才試填',async t=>{
  const {q,$,press,route,messages}=await fixture(t,'post');
  await press(q('.gw-ntpc-post'));
  for(let i=0;i<160&&!$('.gw-transfer-progress button');i++)await delay(10);
  $('.gw-transfer-progress button').click();
  for(let i=0;i<180&&!$('.gw-notice-card input');i++)await delay(20);
  const box=$('.gw-notice-card');
  assert.equal(box.querySelector('[aria-label="公告類別"]').value,'159');
  assert.equal(q('#gw-ntpc-dialog').style.display,'none');
  assert.equal(messages.some(m=>m.type==='NTPC_DIRECT'),false);
  box.querySelector('input').value=route.expectedNoticeTitle='編輯後的測試研習';
  box.querySelector(':scope > button:last-child').click();
  for(let i=0;i<160&&!route.focused.length;i++)await delay(25);
  assert.equal(route.school.querySelector('#TB_pt_name').value,route.expectedNoticeTitle);
  assert.equal(messages.filter(m=>m.type==='NTPC_FILL').length,1);
});

test('送校網只讀同案原函並自動試填，保留既有擬辦草稿，不送件',async t=>{
  const {q,$,press,edit,field,messages,route}=await fixture(t,'post');
  press('.fab-sign');
  edit('擬辦草稿');
  q('.gw-ntpc-post').click();
  assert.equal(q('#gw-ntpc-dialog'),null);
  await press(q('.gw-ntpc-post'));
  for(let i=0;i<100&&!messages.some(m=>m.type==='NTPC_FILL');i++)await delay(30);
  assert.equal($('.gw-notice-card [aria-label="公開標題"]').textContent,'示範教師研習');
  assert.equal($('.gw-notice-card [aria-label="內容"]').textContent,'一、請於116年1月4日前報名。\n二、第二項示範。');
  assert.equal(q('.gw-ntpc-editor'),null);
  assert.deepEqual(messages.filter(m=>!['NTPC_NOTICE_CARD','NTPC_NOTICE_FILES'].includes(m.type)).slice(0,6).map(m=>m.type),['NTPC_READ_NOTICE','NTPC_IDENTIFY','NTPC_SOURCE_CURRENT','NTPC_NOTICE_TEXT','NTPC_SOURCE_CURRENT','NTPC_DIRECT']);
  assert.equal(messages.filter(m=>m.type==='NTPC_FILL').length,1);
  for(let n=0;n<60 && !route.focused.length;n++)await delay(25);
  assert.equal(route.school.querySelector('#TB_pt_name').value,'示範教師研習');
  assert.equal(route.school.querySelector('#pt_acti1').checked,true);
  assert.deepEqual(route.focused,[[3,{active:true}]]);
  assert.equal($('textarea').value,'擬辦草稿');
  assert.equal(field.textContent,'');
  for(let i=0;i<40 && q('#gw-ntpc-dialog');i++)await delay(20);
  assert.equal(q('#gw-ntpc-dialog'),null);
});
for(const mode of ['loading','pending','loadingWithOld','heading','body'])test('校網等待同案原函，僅試填一次 '+mode,async t=>{
  const {q,at,press,tabs,route,messages}=await fixture(t,'post');
  let links=0;
  q('tbody a').onclick=e=>{e.preventDefault();links++;};
  if(mode.startsWith('loading'))tabs[2].status='loading';
  if(mode==='pending')tabs[2].pendingUrl=tabs[2].url;
  if(mode==='loadingWithOld')route.tabs.push({id:99,url:tabs[2].url});
  const title=at('.desktop-title'),editor=at('.ContentEditor'),text=title.textContent;
  if(mode==='heading')title.textContent='讀取中';
  if(mode==='body')editor.remove();
  setTimeout(()=>{
    tabs[2].status='complete';delete tabs[2].pendingUrl;title.textContent=text;
    if(!editor.isConnected)at('body').append(editor);
  },260);
  await press(q('.gw-ntpc-post'));
  for(let n=0;n<140&&!route.focused.length;n++)await delay(30);
  assert.equal(links,0);
  assert.equal(messages.filter(m=>m.type==='NTPC_DIRECT').length,1);
  assert.equal(messages.filter(m=>m.type==='NTPC_FILL').length,1);
  assert.equal(route.school.querySelector('#pt_acti1').checked,true);
  assert.deepEqual(route.focused,[[3,{active:true}]]);
});
test('送校網遇不同文號只保留清單標題，不讀其他案件，不改原函視窗',async t=>{
  const {q,$,at,press,messages}=await fixture(t,'post');
  at('.desktop-title').textContent='公文文號：1159900002';
  let opened=0;
  q('tbody a').addEventListener('click',e=>{e.preventDefault();opened++;});
  await press(q('.gw-ntpc-post'));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(q('.gw-ntpc-post-fields input').value,'虛構內部主旨');
  assert.equal(q('.gw-ntpc-post-fields textarea').value,'');
  assert.equal(q('.gw-read-notice').disabled,true);
  assert.equal(opened,1);
  q('.gw-ntpc-close').click();
  assert.deepEqual(messages.map(m=>m.type),['NTPC_READ_NOTICE','NTPC_IDENTIFY']);
  assert.equal($('.panel.open'),null);
});
test('送校網開啟後若立即輸入或關閉，延遲的原函不覆寫文字',async t=>{
  const {q,press,field,messages}=await fixture(t,true);
  press(q('.gw-ntpc-post'));
  const body=q('.gw-ntpc-post-fields textarea');
  body.value='另行整理的公開說明';
  body.dispatchEvent(new body.ownerDocument.defaultView.Event('input'));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(body.value,'另行整理的公開說明');
  assert.equal(field.textContent,'');
  assert.deepEqual(messages,[]);
  q('.gw-ntpc-close').click();
  press(q('.gw-ntpc-post'));
  q('.gw-ntpc-close').click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(messages,[]);
});

test('從 SPEED 開啟轉寄草稿，獨立編輯、切案即擋下，不動擬辦或任何公文操作',async t=>{
  const {at,$,press,field,messages}=await fixture(t);
  press('.fab-sign');
  const panel=$('.panel'), draft=$('.opinion-draft'), before=draft.value;
  assert.equal($('.ntpc-email').hidden,false);
  $('.ntpc-email').click();
  assert.equal($('.mail'),null);
  press('.ntpc-email');
  assert.ok($('.mail')?.open);
  assert.match($('.subject').value,/示範教師研習/);
  assert.doesNotMatch($('.body').value,/擬辦|單位原稿|1159900001/);
  assert.match($('.body').value,/第二項示範/);
  const mail=$('.mail');
  at('.desktop-title').textContent='公文文號：1159900002';
  press('.copy');
  assert.match($('.feedback').textContent,/變更/);
  $('.close').click();
  assert.equal(mail.isConnected,false);
  assert.equal(draft.value,before);
  assert.ok(panel.isConnected);
  assert.equal(field.textContent,'');
  assert.deepEqual(messages,[]);
});

test('SPEED 快捷鍵限定使用者 Alt+Shift+E，輸入密碼、組字、長按與腳本事件不處理',async t=>{
  const {w,$,hotkeys,field,messages}=await fixture(t);
  const password=w.document.createElement('input');
  password.type='password';
  Object.defineProperty(password,'value',{get(){throw Error('不可接觸密碼');}});
  let handled=0;
  function key(opts) {
    const event={key:'E',target:w.document.body,isTrusted:true,altKey:true,shiftKey:true,
      preventDefault(){this.defaultPrevented=true;handled++;},...opts};
    for (const handle of hotkeys) handle(event);
  }
  for(const opt of [{isTrusted:false},{target:password},{repeat:true},{isComposing:true},{ctrlKey:true},{altKey:false}]) key(opt);
  assert.equal(handled,0);
  assert.equal($('.mail'),null);
  key({});
  assert.equal(handled,1);
  assert.ok($('.mail')?.open);
  assert.equal(field.textContent,'');
  assert.deepEqual(messages,[]);
});

for(const number of ['11','10'])test('承辦按一次送校網，自動開原函、選研習進修、新增、填入、核對並切換，既不簽辦也不發布 C'+number,async t=>{
  const {route,press,q,messages,field}=await fixture(t,'post');
  const doc=route.school, at=s=>doc.querySelector(s.replace('#C11_', '#C'+number+'_')), trace=[];
  for(const node of doc.querySelectorAll('[id^="C11_"]'))node.id='C'+number+node.id.slice(3);
  const form=at('#C11_RightList_FullForm'), h=at('h4'), right=at('#C11_RightList');
  form.remove();h.remove();
  const cat=at('[id="159-+-rcg_name-+-td"] a'), list=at('#C11_RightList_ListDiv'), add=list.querySelector('a');
  at('h2').textContent='所有資訊';
  list.hidden=false;add.title='新增';add.textContent='add 新增';
  doc.addEventListener('click',e=>{
    if(e.target.matches('input[type=radio]'))return;
    e.preventDefault();
    if(e.target===cat){trace.push('研習進修');at('h2').textContent='研習進修 研習進修';}
    else if(e.target===add){trace.push('新增');list.hidden=true;right.append(h,form);}
    else trace.push('非預期操作');
  },true);
  const editors=route.tabs;
  route.tabs=[];
  q('tbody a').addEventListener('click',e=>{e.preventDefault();trace.push('原函');route.tabs=editors;});
  press(q('.gw-ntpc-post'));
  for(let n=0;n<100 && !route.focused.length;n++)await delay(25);
  assert.deepEqual(trace,['原函','研習進修','新增'],messages.map(m=>m.type).join(','));
  assert.deepEqual(route.focused,[[3,{active:true}]]);
  assert.equal(at('#TB_pt_name').value,'示範教師研習');
  assert.match(at('[name=TB_pt_detail]').value,/第二項示範/);
  assert.equal(at('#pt_acti1').checked,true);
  assert.equal(at('#pt_acti2').checked,false);
  assert.equal(field.textContent,'');
  assert.equal(messages.filter(m=>m.type==='NTPC_FILL').length,1);
  assert.ok(!messages.some(m=>/^GW[SL]_/.test(m.type)));
});

for(const [list,label] of [[true,'承辦'],['archiveMail','已決待歸'],['InArea','內會'],['SubPreFlowArea','主管會核']])
for(const reuse of [true,false])test(label+'存檔一次從'+(reuse?'既有':'新開')+'原函下載本文與來文附件，排除隱藏的匯出PDF，不碰意見',async t=>{
  const {route,at,w,q,press,field,messages}=await fixture(t,list);
  if(list!==true){
    assert.equal(q('.gw-ntpc-sign'),null);
    assert.equal(!!q('.gw-ntpc-post'),list==='archiveMail');
    assert.ok(q(list==='archiveMail'?'.gw-btn.archive':'.gw-ntpc-review'));
  }
  const trace=[];
  field.textContent='保留已存的意見';
  const html='<ul class="nav-list"><li><a id="navtop-dropdownmenulink">檔案處理</a>'+
    '<ul class="dropdown-menu nav-sub" hidden><li class="nav-item" hidden><a>匯出PDF</a></li>'+
    '<li class="nav-item"><a>匯出PDF</a></li></ul></li></ul>'+
    '<div class="doc-item-info u-scrollable"><ul class="doc-sub-list dropdown-menu"><li class="doc-sub-list-item">'+
    '<span class="doc-sub-list-content"><span class="doc-sub-list-label">來文附件</span><a download>附件甲</a></span>'+
    '<div class="doc-sub-list-btn-list"><button class="icon-download">下載</button></div></li></ul></div>';
  w.document.body.insertAdjacentHTML('afterbegin',html);
  at('#navtop-dropdownmenulink').onclick=()=>{trace.push('檔案處理');at('.nav-sub').hidden=false;};
  at('.nav-item[hidden] a').onclick=()=>trace.push('錯誤匯出');
  at('.nav-item:not([hidden]) a').onclick=()=>{trace.push('原函');at('.doc-item-info').remove();};
  at('.icon-download').onclick=()=>trace.push('附件');
  const editors=route.tabs;
  if(!reuse){
    route.tabs=[];
    const late=at('.doc-item-info');late.remove();
    w.setTimeout(()=>w.document.body.append(late),950);
  }
  q('tbody a').addEventListener('click',e=>{e.preventDefault();trace.push('開啟');route.tabs=editors;});
  const save=q('.gw-ntpc-save');
  const pending=press(save);
  await Promise.race([pending,delay(5500)]);
  if(!save.disabled)q('.gw-ntpc-save').ownerDocument.defaultView.dispatchEvent(new w.Event('pagehide'));
  assert.deepEqual(trace,[...reuse?[]:['開啟'],'附件','檔案處理','原函'],messages.map(m=>m.type).join(' '));
  assert.equal(save.disabled,true);
  assert.equal(field.textContent,'保留已存的意見');
  assert.equal(messages.filter(m=>m.type==='NTPC_EXPORT').length,1);
  const job=messages.find(m=>m.type==='GWL_FILES');
  assert.equal(job.role,list===true?undefined:list==='archiveMail'?'DeciWaitFill':list);
  assert.equal(messages.some(m=>m.type==='GWL_START'||m.type==='GWL_REVIEW'||m.type.startsWith('GWS_')),false);
});

async function signFromRow(t, {partial=false,send=false,late=false,secret=false,count=0,variable=false,reload=false,manual=false,waitTools=false,resume=false,setup,reuse=false}={}){
  const f=await fixture(t,'sign');
  const {q,press,at,shadows,tabs,route}=f;
  route.settings.ntpcAutoSend=send;
  const root=shadows.get(q('.gw-ntpc-sign'));
  assert.ok(root);
  const people=[{parent:'測試甲處',unit:'ZZ0001_虛構甲',duty:'出納'},{parent:'測試乙處',unit:'ZZ0002_虛構乙',duty:'會計'}].slice(0,count);
  for(const window of [f.w,q('body').ownerDocument.defaultView])window.GW_NTPC_CONTACTS.push(...people);
  if(send||manual)simulateReview(t,f,people);
  if(waitTools){
    const anchor=count?at('.nav-list .sg-btn:last-child a'):at('.k-primary');
    // 只有陳核或會辦按鈕延遲就緒。新擬辦即使整頁沒有存檔入口也要接續。
    if(!resume)f.tools.anchor.closest('li').remove();
    anchor.hidden=true;
    setTimeout(()=>{anchor.hidden=false;},560);
  }
  if(resume){
    f.field.textContent='已存的示範意見。';
    at('.comment-list-group').innerHTML='<li class="comment-list-item comment-type-2"><div class="commtent-list-item-head"><div class="comment-info">'+
      '<span class="dep">測試處室</span><span class="author">虛構承辦</span><span class="date">114/01/01　10:00</span></div></div>'+
      '<div class="commtent-list-item-body">已存的示範意見。</div></li>';
  }
  if(setup)await setup(f);
  if(reuse){
    route.tabs=[tabs[2]];
    if(reuse==='duplicate')route.tabs.push({...tabs[2]});
    if(reuse==='edited'){press('.fab-sign');f.edit('編輯中的意見');}
  }
  if(partial)at('.ContentEditor li[data-before="說明："]').remove();
  if(secret)at('.ContentEditor > div').textContent='密等：密';
  if(variable)for(const window of [f.w,q('body').ownerDocument.defaultView])window.GW_SIGN_TEMPLATES[0].text='擬參加{活動}。';
  q('tbody a').addEventListener('click',e=>{
    assert.ok(!reuse,'已開原函不得重點文號');
    e.preventDefault();route.tabs=[tabs[2]];
    if(reload){
      if(reload==='hidden')Object.defineProperty(f.w.document,'hidden',{value:true,configurable:true});
      Object.defineProperty(f.w.performance,'timeOrigin',{value:Date.now()-(reload==='old'?60000:0)});
      route.events.onUpdated.emit(2,{status:'loading'},{...tabs[2],status:'loading'});
    }else route.events.onCreated.emit(tabs[2]);
    if(!late)route.events.onUpdated.emit(2,{status:'complete'},tabs[2]);
  });
  await press(root.querySelector('.gw-btn'));
  await delay(10);
  for(let i=0;i<count;i++){
    const picker=root.querySelector('.gw-sm-contact');
    assert.ok(picker.options[i+1].text.startsWith(people[i].duty+'｜'));
    picker.value=String(i);
    f.changes.get(picker)({isTrusted:true});
  }
  const btn=root.querySelector(resume?'.gw-sm-resume':'.gw-sm-tpl');
  assert.ok(btn && !btn.disabled);
  assert.equal(root.querySelector('#gw-auto').checked,send);
  assert.equal(f.messages.filter(m=>m.type==='GWL_START').length,0);
  await press(btn);
  for(let i=0;i<32&&!f.field.textContent;i++)await delay(50);
  return {...f,root};
}
for(const count of [0,1,2])for(const resume of [true,false]){
  test('已開同案直接接續簽辦 '+['陳核','順會','並會'][count]+(resume?' 沿用原稿':' 新範本'),async t=>{
    const f=await signFromRow(t,{send:true,count,resume,reuse:true});
    for(let i=0;i<65&&!f.messages.some(m=>m.type==='GWL_RESULT');i++)await delay(60);
    assert.deepEqual(f.route.steps,[['陳核','順會','並會'][count],'攔截模擬送出'],
      f.messages.map(m=>m.type).join()+' '+f.$('.status').textContent);
    if(!resume)assertDirectSend(f,count);
    else assert.equal(f.tools.saves(),0);
    assert.equal(f.messages.filter(m=>m.type==='GWL_REUSE').length,1);
    assert.equal(f.messages.filter(m=>m.type==='GWL_RESULT'&&m.result==='sent').length,1);
    assert.equal(f.messages.filter(m=>m.phase==='commit').length,1);
    assert.equal(f.messages.find(m=>m.type==='GWL_CLAIM').targetId,f.messages.find(m=>m.type==='GWL_PROBE').targetId);
  });
}
for(const count of [0,1,2])test('已開同案換範本替換手打舊稿，接續'+['陳核','順會','並會'][count],async t=>{
  let writes=0;
  const f=await signFromRow(t,{send:true,count,reuse:true,setup({field,route}){
    route.beforeInput({isTrusted:true,target:field});
    field.textContent='手打的舊稿';
    field.addEventListener('input',()=>writes++);
  }});
  for(let i=0;i<70&&!f.messages.some(m=>m.type==='GWL_RESULT');i++)await delay(60);
  assertDirectSend(f,count);
  assert.equal(writes,1);
  assert.equal(f.messages.filter(m=>m.type==='GWL_RESULT'&&m.result==='sent').length,1);
});
test('已開同案換範本，先用快填寫舊稿再從清單明選新稿',async t=>{
  const f=await signFromRow(t,{send:true,reuse:true,async setup({press,field,$,w}){
    press('.fab-sign');
    await press($('.quick button:nth-child(2)'));
    assert.equal(field.textContent,w.GW_SIGN_TEMPLATES[1].text);
    press('.fold');
  }});
  for(let i=0;i<65&&!f.messages.some(m=>m.type==='GWL_RESULT');i++)await delay(50);
  assertDirectSend(f);
});
test('已開同案換範本，清單按下後背景還沒領案就手打，保留後來的內容',async t=>{
  const f=await signFromRow(t,{send:true,reuse:true,setup({field,route}){
    field.textContent='舊稿';
    route.afterPick=m=>{
      assert.ok(Number.isSafeInteger(m.clickedAt));
      route.beforeInput({isTrusted:true,target:field});
      field.textContent='在交接中手打的內容';
    };
  }});
  for(let i=0;i<65&&!f.messages.some(m=>m.type==='GWL_RESULT');i++)await delay(50);
  assert.equal(f.field.textContent,'在交接中手打的內容');
  assert.equal(f.messages.filter(m=>m.type==='GWL_RESULT'&&m.result==='stopped').length,1);
  assert.deepEqual(f.route.steps,[]);
  assert.equal(f.tools.saves(),0);
});
test('已開同案換範本時使用者在寫入後修改，保留手打內容且不開傳送視窗',async t=>{
  const f=await signFromRow(t,{send:true,reuse:true,setup({field,route}){
    field.textContent='舊稿';
    field.addEventListener('input',()=>setTimeout(()=>{
      route.beforeInput({isTrusted:true,target:field});
      field.textContent='本人手動更新';
    },20));
  }});
  for(let i=0;i<65&&!f.messages.some(m=>m.type==='GWL_RESULT');i++)await delay(50);
  assert.equal(f.field.textContent,'本人手動更新');
  assert.equal(f.messages.filter(m=>m.type==='GWL_RESULT'&&m.result==='stopped').length,1);
  assert.deepEqual(f.route.steps,[]);
  assert.equal(f.tools.saves(),0);
});
for(const reuse of ['duplicate','edited']){
  test('已開同案重複列只接手一次，保留編輯中擬辦 '+reuse,async t=>{
    const f=await signFromRow(t,{send:true,reuse});
    assert.equal(f.tools.saves(),0);
    if(reuse==='duplicate'){
      for(let i=0;i<65&&!f.messages.some(m=>m.type==='GWL_RESULT');i++)await delay(60);
      assert.equal(f.messages.filter(m=>m.type==='GWL_CLAIM').length,1,f.messages.map(m=>m.type).join());
      assert.equal(f.messages.filter(m=>m.type==='GWL_RESULT'&&m.result==='sent').length,1);
      assert.equal(f.messages.filter(m=>m.type==='GWS_START').length,1);
      return;
    }
    assert.ok(!f.messages.some(m=>m.type==='GWL_CLAIM'||m.type==='GWS_START'));
    if(reuse==='edited')assert.equal(f.$('textarea').value,'編輯中的意見');
    assert.match(f.q('.gw-ntpc-save-note').textContent,/已保留|多個/);
  });
}
test('承辦列選取含時間範本，SPEED 展開混用時制的內文，未開自動傳送只填一次',async t=>{
  const f=await signFromRow(t,{setup({at,w,q}){
    for(const page of [w,q('body').ownerDocument.defaultView])page.GW_SIGN_TEMPLATES[0].text='擬請核予參加人員於{時間}參加「{活動}」期間公假。';
    at('.item-1').textContent='活動名稱：示範教師研習。二、示範研習會議： (一)時間：116年6月12日（星期六）上午10時-下午16時。';
    at('.item-1 + li').textContent='請於6月1日前報名。';
  }});
  assert.equal(f.field.textContent,'擬請核予參加人員於116年6月12日（星期六）上午10時至下午4時參加「示範教師研習」期間公假。');
  assert.equal(f.messages.filter(m=>m.type==='GWL_START').length,1);
  assert.equal(f.messages.some(m=>m.type.startsWith('GWS_')),false);
});
for(const [name,opts] of [['一般原函',{}],['說明格式不同的原函',{partial:true}],['新視窗建立時已載入',{late:true}],['原視窗重新載入',{reload:true}],['原函退到背景',{reload:'hidden'}],['建立時間較早仍接手同案',{reload:'old'}]]){
  test('從承辦列點簽辦及範本，跨背景交付且只填一次：'+name,async t=>{
    const f=await signFromRow(t,opts);
    const types=f.messages.map(m=>m.type);
    assert.equal(f.field.textContent,f.w.GW_SIGN_TEMPLATES[0].text,types.join()+' '+f.root.querySelector('.gw-btn').title);
    for(const name of ['GWL_START','GWL_PROBE','GWL_CLAIM','GWL_CURRENT'])assert.equal(types.filter(n=>n===name).length,1);
    assert.ok(!types.some(t=>t.startsWith('GWS_')));
  });
}

function simulateReview(t,f,people){
  const {at,w,route,call,field}=f;
  f.tools=toolbar(f);
  at('.ContentEditor').insertAdjacentHTML('afterbegin','<div data-before="附件">無</div>');
  at('body').insertAdjacentHTML('afterbegin','<div class="aside-mod-content"><div class="content-row-small align-left"><a class="k-button k-primary" role="button">陳核</a></div></div>'+
    '<aside class="aside-mod comment-list active"><div class="aside-mod-content"><ul class="comment-list-group"></ul></div></aside>');
  f.tools.anchor.addEventListener('click',()=>{
    const date=new Date(Date.now()+28800000).toISOString().slice(0,16).replaceAll('-','/').replace('T',' ');
    at('.comment-list-group').innerHTML='<li class="comment-list-item comment-type-2"><div class="commtent-list-item-head"><div class="comment-info">'+
      '<span class="dep">測試處室</span><span class="author">虛構承辦</span><span class="date">'+date+'</span></div></div>'+
      '<div class="commtent-list-item-body"></div></li>';
    at('.commtent-list-item-body').textContent=field.textContent;
  });
  route.steps=[];
  const co=people.length>0;
  const method=co?(people.length===1?'順會':'並會'):'陳核';
  at(co?'.nav-list .sg-btn:last-child a':'.k-primary').addEventListener('click',()=>{
    // 記錄 SPEED 開啟流程當下的狀態。只有真正點了模擬存檔才會新增承辦歷程。
    route.atOpen={opinion:field.textContent,history:at('.comment-list-group')?.childElementCount,
      saves:f.tools.saves(),grid:[...(route.grid||[])]};
    route.steps.push(method);
    const url=new URL(co?'/NTPC_SOD20/ODCM/ODCMPRESETFLOW.aspx?CNO_CODE=1159900001':'/NTPC_SOD20/ODCM/ODCMSETDECISPEED.aspx?ACT_DATA=test@1159900001@test',editor).href;
    const tab={id:3,url,openerTabId:2};
    route.events.onCreated.emit(tab);
    const sender={id,tab,frameId:0,documentId:randomUUID(),origin:new URL(url).origin,url};
    const form='<title>請選擇陳核速別</title><form id="aspnetForm"><span id="ctl00_SubPlace_clblFlow">陳核速別</span>'+
      ['General','Speed','Steepest'].map((s,i)=>'<input type="radio" id="ctl00_SubPlace_rdo'+s+'" name="ctl00$SubPlace$Speed" '+(i?'':'checked')+'><label for="ctl00_SubPlace_rdo'+s+'">'+['普通','速','最速'][i]+'</label>').join('')+
      '<span id="ctl00_SubPlace_clblDeciFlow">陳核流程</span><select id="ctl00_SubPlace_drpDeciFlowName_drpCodeName">'+
      '<option selected>主任（虛構甲）</option><option>主任（虛構乙）</option></select><span id="ctl00_SubPlace_clblDeciFlowName">主任（虛構甲）</span>'+
      '<input type="submit" id="ctl00_SubPlace_bbtnSure" value="確定"></form>';
    const coForm='<form id="aspnetForm"><input type="submit" id="ctl00_SubPlace_bbtnSendFlow" value="送出會辦">'+
      ['Flow','Sub'].map((s,i)=>'<input type="radio" name="ctl00$SubPlace$Flow" id="ctl00_SubPlace_rdo'+s+'"><label for="ctl00_SubPlace_rdo'+s+'">'+['順會','並會'][i]+'</label>').join('')+
      '<select id="ctl00_SubPlace_cdrpDept_drpCodeName">'+people.map(p=>'<option>'+p.parent+'</option>').join('')+'</select>'+
      '<select multiple id="ctl00_SubPlace_dlReadUsr_LeftListBox"></select><table id="dlReadUsr_middle_button"><tr><td><a id="forward"><img src="icons/icon-fwd.gif"></a></td></tr></table>'+
      '<select multiple id="ctl00_SubPlace_dlReadUsr_RightListBox"></select></form>';
    const win=new JSDOM(co?coForm:form,{url,runScripts:'outside-only',pretendToBeVisual:true}).window;
    if(co){
      const [dept,left,right]=win.document.querySelectorAll('select');
      const change=()=>left.replaceChildren(new win.Option(people[dept.selectedIndex].unit));
      change();dept.onchange=change;
      win.document.getElementById('forward').onclick=()=>right.append(...left.selectedOptions);
    }
    t.after(()=>win.close());
    win.HTMLElement.prototype.getClientRects=function(){return this.isConnected?[{}]:[];};
    win.chrome={runtime:{id,sendMessage:m=>call(0,m,sender)}};
    win.document.addEventListener('submit',e=>{
      e.preventDefault();route.steps.push('攔截模擬送出');
      at('body').insertAdjacentHTML('beforeend','<div role="status">'+(co?'送出會辦':'陳核')+'作業成功</div>');
    });
    for(const file of ['edition.js','ntpc-co.js','ntpc-route.js'])win.eval(read(file));
  });
}
function assertDirectSend(f,count=0,grid=[]){
  const log=f.messages.map(m=>m.type).join()+' '+f.$('.status').textContent;
  const method=['陳核','順會','並會'][count];
  assert.equal(f.tools.saves(),0,log);
  assert.deepEqual(f.route.atOpen,{opinion:f.w.GW_SIGN_TEMPLATES[0].text,history:0,saves:0,grid},log);
  assert.deepEqual(f.route.steps,[method,'攔截模擬送出'],log);
  assert.equal(f.messages.filter(m=>m.type==='GWS_START').length,1,log);
  const steps=f.messages.filter(m=>m.type==='GWS_STEP'&&m.phase==='ready');
  assert.equal(steps.length,1,log);
  assert.equal(steps[0].route.method,method);
  if(count)assert.deepEqual(steps[0].route.targets.map(p=>p.unit),['ZZ0001_虛構甲','ZZ0002_虛構乙'].slice(0,count));
  else{
    assert.equal(steps[0].route.speed,'普通');
    assert.equal(steps[0].route.nextLevel,'主任');
  }
  assert.equal(f.messages.filter(m=>m.phase==='commit').length,1,log);
}
for(const reload of [false,true])test('從承辦列點簽辦，新擬辦填入後直接陳核，不另存檔，核對主管與速別'+(reload?'，原視窗重新載入':''),async t=>{
  const f=await signFromRow(t,{send:true,partial:true,late:!reload,reload});
  for(let i=0;i<35 && !f.messages.some(m=>m.type==='GWS_END');i++)await delay(65);
  assertDirectSend(f);
});

for(const reload of [false,true])for(const count of [1,2])test('從承辦列點簽辦，以本案下拉對象取代預設陳核，'+(count===1?'順會':'並會')+(reload?'，原視窗重新載入':''),async t=>{
  const f=await signFromRow(t,{send:true,count,reload});
  for(let i=0;i<55&&!f.messages.some(m=>m.type==='GWS_END');i++)await delay(60);
  assertDirectSend(f,count);
  assert.ok(f.messages.find(m=>m.type==='GWL_START').override.every(p=>Object.keys(p).sort().join(',')==='parent,unit'));
  const moves=f.messages.filter(m=>m.type==='GWS_STEP'&&m.phase==='move').map(m=>m.choice);
  assert.deepEqual(moves,['ZZ0001_虛構甲','ZZ0002_虛構乙'].slice(0,count));
  assert.equal(f.messages.filter(m=>m.phase==='commit').length,1);
});

for(const mode of ['密件','需要內文的範本'])test('承辦列依明示密等及主旨可取得的變數處理'+mode,async t=>{
  const f=await signFromRow(t,{send:true,partial:true,secret:mode==='密件',variable:mode!=='密件'});
  const job=f.messages.find(m=>m.type==='GWL_START');
  assert.ok(job);
  if(mode==='需要內文的範本'){for(let n=0;n<60&&!f.messages.some(m=>m.type==='GWL_RESULT');n++)await delay(50);
    assert.equal(f.field.textContent,'擬參加示範教師研習。');
    assert.equal(f.route.atOpen.opinion,f.field.textContent);
    assert.deepEqual(f.route.steps,['陳核','攔截模擬送出']);return;}
  assert.equal(f.field.textContent,'');
  assert.equal(f.tools.saves(),0);
  assert.deepEqual(f.route.steps,[]);
  assert.ok(!f.messages.some(m=>m.type==='GWS_START'));
  await f.q('body').ownerDocument.defaultView.chrome.runtime.sendMessage({type:'GWL_CANCEL',nonce:job.nonce});
});

// 此處只有記憶體內的範例網頁及位元組。網路、上傳及真正的發布一律未啟用。
async function noticeTransfer(t,mode='ok',sourceName,declaredName){
  const copy=mode.startsWith('copy');
  const f=await fixture(t,copy?'postCopy':'post',mode==='decided');
  const {w,at,q,route,press,shadows,messages}=f, school=route.school;
  if(['copyHistoryNamed','copyFallback','tagTitle','copyBadDate'].includes(mode)){
    route.settings.gwConfig={appendFileType:true,includeDocNoInMain:true};
    if(mode==='copyHistoryNamed' || mode==='copyBadDate')
      at('.ContentEditor').insertAdjacentHTML('afterbegin','<div>示範機關 函</div><div data-before="發文日期：">中華民國115年'+(mode==='copyBadDate'?'2月30日':'12月1日')+'</div>');
  }
  if(copy){
    if(mode==='copyOff')route.settings.gwConfig={saveCopy:false};
    if(mode==='copyLegacyOff')route.settings.saveCopy=false;
    if(mode==='copyOn')route.settings={saveCopy:false,gwConfig:{saveCopy:true}};
    // 無報表的案例直接模擬報表無回覆，完整 PDF 另由 copyHistory 組實測。
    if(!mode.startsWith('copyHistory')){
      const send=w.chrome.runtime.sendMessage;
      w.chrome.runtime.sendMessage=m=>m.type==='NTPC_HISTORY_EXPORT'?Promise.resolve({ok:false,message:'未收到歷程 PDF。'}):send(m);
    }
    route.printed=0;
    route.originals=0;
    at('body').insertAdjacentHTML('afterbegin','<ul class="nav-list">'+
      '<li id="fileMenu"><a id="navtop-dropdownmenulink">檔案處理</a><ul class="dropdown-menu nav-sub"><li class="nav-item"><a>匯出PDF</a></li></ul></li>'+
      '<li id="printMenu"><a id="navtop-dropdownmenulink">列印</a><ul class="dropdown-menu nav-sub"><li class="nav-item"><a>簽辦歷程表</a></li></ul></li></ul>');
    at('#fileMenu .nav-item a').onclick=()=>{
      route.originals++;
      if(mode==='copyHistoryWait'){
        at('body').insertAdjacentHTML('beforeend','<div class="k-loading-mask"></div>');
        const mask=at('.k-loading-mask');
        setTimeout(()=>mask.remove(),350);
      }
      route.copyBlob='blob:https://doc2-4.ntpc.gov.tw/'+randomUUID();
      route.download({filename:'115E0000001.pdf',url:route.copyBlob,fileSize:route.copyPdf?.length});
    };
    at('#printMenu .nav-item a').onclick=()=>{route.printed++};
    if(mode==='copyNoExport')at('#fileMenu').remove();
    if(mode.startsWith('copyHistory')){
      Object.assign(w,{TextDecoder,TextEncoder,ReadableStream,structuredClone});
      Object.defineProperty(w.crypto,'subtle',{value:require('node:crypto').webcrypto.subtle});
      const file=syntheticReport(w,{pending:'115/12/01 10:22',opinion:mode.endsWith('Wrong')?'異案意見':'擬依規定辦理。'});
      const bytes=Buffer.from(await file.arrayBuffer());
      route.historyBytes=bytes;
      w.eval(read('demo-pdf.js').replace('示範校園閱讀研習','示範教師研習'));
      route.copyPdf=w.GW_DEMO_PDF('main');
      at('body').insertAdjacentHTML('afterbegin','<aside class="aside-mod comment-list active"><div class="aside-mod-content">'+
        '<ul class="comment-list-group"><li class="comment-list-item"><div class="commtent-list-item-head"><div class="comment-info">'+
        '<span class="author">虛構承辦</span><span class="date">115/12/01 10:22</span></div></div>'+
        '<div class="commtent-list-item-body">擬依規定辦理。</div></li></ul></div></aside>');
      at('#printMenu .nav-item a').onclick=()=>{
        route.printed++;
        route.focusBeforeReport=route.focused.length;
        const p=route.openReport('<form id="Form1" method="post"><div class="crystalstyle"><div>示範學校簽辦歷程表</div>'+
          '<div style="top:95px;left:104px">1159900001</div><div style="top:95px;left:4px">公文文號：</div></div>'+
          '<table id="crvPHBM_toptoolbar_export" title="匯出這份報表"></table>'+
          '<div hidden id="dialog"><div id="example_dialog_combo" class="icontext">PDF</div>'+
          '<input type="radio" checked name="page" id="check_example_dialog_allRadio" value="all">'+
          '<input type="radio" name="page" id="check_example_dialog_rangeRadio" value="range">'+
          '<a id="theBttn_example_dialog_submitBtn" class="wizbutton">匯出</a></div></form>');
        p.document.querySelector('table').onclick=()=>p.document.querySelector('#dialog').hidden=false;
        p.document.querySelector('a').onclick=()=>p.document.querySelector('form').submit();
        p.fetch=async()=>new Response(bytes);
      };
    }
    if(mode==='copyChanged'){
      const active=school.querySelector('#pt_acti2');
      const watch=new school.defaultView.MutationObserver(()=>{
        if(school.querySelector('#gw-ntpc-notice-review')){
          watch.disconnect();at('.desktop-title').textContent='公文文號：1159900002';
        }
      });
      assert.ok(active);
      watch.observe(school.body,{childList:true,subtree:true});
    }
  }
  const received=[],calls=[];
  const sample={gif:'GIF89a',bmp:'BM',webp:'RIFF1234WEBP',odg:'PK\x03\x04',odf:'PK\x03\x04'}[mode.slice(4)];
  const name=sourceName || (sample?'示範檔.'+mode.slice(4):['title','tagTitle'].includes(mode)?'115E0000123.pdf':'活動辦法.pdf');
  const content=sample?sample+'Test attachment data':'%PDF-1.7\nSample attachment\n%%EOF';
  const pdf=['title','tagTitle','copyHistoryThenSaveTitle'].includes(mode)||mode.startsWith('links');
  if(pdf){
    Object.assign(w,{TextDecoder,TextEncoder,ReadableStream,structuredClone});
    const urls=mode.startsWith('links')?['https://forms.gle/ExampleDemo','https://forms.gle/ExampleDemo',
      'https://doc2-4.ntpc.gov.tw/SPEED30/Editor','https://example.org/auth?token=demo','http://example.org/unsafe']:[];
    const annotations=urls.map(url=>'<< /Type /Annot /Subtype /Link /Rect [260 760 315 795] /A << /Type /Action /S /URI /URI ('+url+') >> >>');
    w.eval(read('demo-pdf.js').replace('/Contents 7 0 R >>','/Contents 7 0 R /Annots ['+annotations.map((_,i)=>(i+9)+' 0 R').join(' ')+'] >>')
      .replace('let result =','objects.push(...'+JSON.stringify(annotations)+');let result ='));
  }
  const add=(no,filename,index)=>{
    const row=w.document.createElement('li');row.className='doc-sub-list-item';
    row.innerHTML='<span class="doc-sub-list-content"><span class="doc-sub-list-label">來文附件</span><a download>測試附件'+index+'</a></span>'+
      '<div class="doc-sub-list-btn-list"><button type="button" class="icon-download">下載</button></div>';
    row.querySelector('a').href='/SPEED30/EditorFileIO/Download/sample'+index+'?docNumber='+no+'&fileName='+encodeURIComponent(filename);
    at('.doc-sub-list').append(row);
  };
  w.document.body.insertAdjacentHTML('afterbegin','<div class="doc-item-info u-scrollable"><ul class="doc-sub-list dropdown-menu"></ul></div>');
  add(mode==='different'?'1159900002':'1159900001',mode==='private'?'內部簽辦歷程.pdf':mode==='office'?'1159900001_ATTACH2.docx':name,1);
  if(declaredName){
    const field=w.document.createElement('div');
    field.setAttribute('data-before','附件：');
    field.textContent=declaredName;
    at('.ContentEditor').prepend(field);
  }
  if(mode==='two'||mode==='copyTwo')add('1159900001','附件日程.pdf',2);
  if(mode==='portalTwo'){
    route.portalNames=[sourceName,'課程與議程.pdf'];
    at('.ContentEditor').insertAdjacentHTML('afterbegin','<div data-before="發文字號：">示例字第1159900002號</div>');
    add('1159900001','課程與議程.pdf',2);
    add('1159900001','其他單位附表.pdf',3);
    at('.doc-item-info').insertAdjacentHTML('afterbegin','<div class="doc-title">來文1</div>');
    const rows=[...w.document.querySelectorAll('.doc-sub-list > li')];
    rows.forEach((row,i)=>{
      row.classList.add('style-7');
      const label=row.querySelector('.doc-sub-list-label');
      label.textContent='參考附件';label.dataset.before=i===2?'會':'承';
      row.querySelector('a').removeAttribute('download');
    });
    at('.item-1').textContent='洽詢窗口 demo@example.invalid，研習詳如附件。';
    route.expectedNoticeBody='一、洽詢窗口 demo@example.invalid，研習詳如附件。\n二、第二項示範。';
  }
  if(mode==='outside')at('.ContentEditor').insertAdjacentHTML('afterbegin','<div data-before="附件：">另請至網站下載附件</div>');
  w.fetch=async(url,opt)=>{
    if(copy && url===route.copyBlob){
      assert.equal(opt.credentials,'omit');
      return new Response(route.copyPdf||'');
    }
    calls.push([new URL(url).origin,opt.mode,opt.redirect,opt.credentials,opt.cache]);
    if(mode==='swap')at('.desktop-title').textContent='公文文號：1159900002';
    if(mode==='office')return {ok:true,headers:{get:k=>k==='content-type'?'application/vnd.openxmlformats-officedocument.wordprocessingml.document':null},
      arrayBuffer:async()=>new TextEncoder().encode('PK\x03\x04sample').buffer};
    return {ok:true,headers:{get:k=>mode==='truncated'&&k==='content-length'?'5000':null},arrayBuffer:async()=>pdf?w.GW_DEMO_PDF('attachment').buffer:new TextEncoder().encode(mode==='wrong'?'not a pdf':content).buffer};
  };
  if(mode.startsWith('copyHistoryReuse') || mode.startsWith('copyHistoryThenSave')){
    const directory=items=>({name:'公文',kind:'directory',queryPermission:async()=>'granted',
      async *entries(){yield*Object.entries(items);},
      async getDirectoryHandle(n){if(items[n])return items[n];throw Object.assign(Error(),{name:'NotFoundError'});}});
    const file=(name,bytes)=>({kind:'file',getFile:async()=>({name,size:bytes.length,lastModified:Date.now(),
      arrayBuffer:async()=>new Uint8Array(Buffer.from(bytes)).buffer})});
    at('.comment-list-group').append(at('.comment-list-group > li').cloneNode(true));
    speedFlowFixture(w,'未送');
    at('.flow-list-group .date').textContent='簽收時間：115/12/01 10:22';
    at('.comment-list-group .date').textContent='115/12/01 10:22';
    route.localReads=0;
    route.readFolder=async()=>{
      route.localReads++;
      const missing=mode.endsWith('Missing') && route.localReads===1;
      const stem='1159900001_示範教師研習',main=stem+'_原函.pdf',report=stem+'_簽辦歷程表.pdf';
      const items={[main]:file(main,route.copyPdf),[report]:file(report,route.historyBytes)};
      if(!missing)items[name]=file(name,mode.endsWith('Conflict')?'%PDF-different':content);
      return directory({'115年01月':directory({[stem]:directory(items)})});
    };
  }
  if(mode.startsWith('copyHistoryThenSave'))route.linkFolder(route.copyPdf);
  const win=school.defaultView, block=school.querySelector('#C11_RightList_sm_div_ptattach');
  if(pdf){
    Object.assign(win,{TextDecoder,TextEncoder,ReadableStream,structuredClone});
    win.File.prototype.arrayBuffer=function(){return new Promise(resolve=>{
      const r=new win.FileReader();r.onload=()=>resolve(r.result);r.readAsArrayBuffer(this);
    });};
  }
  let resume;
  if(mode==='linksDelayed'){
    const readBytes=win.File.prototype.arrayBuffer;
    const wait=new Promise(resolve=>{resume=resolve;});
    win.File.prototype.arrayBuffer=async function(){await wait;return readBytes.call(this);};
  }
  // 記錄每次指定 FileList，另從校網原生欄位讀回現況，避免把舊的寫入紀錄當成現有附件。
  const slots=()=>[...block.querySelectorAll('input[type=file][name^="ptaFile_"]')];
  const nativeFiles=()=>slots().flatMap(slot=>[...slot.files]);
  function addSlot(){
    const slot=school.createElement('input');slot.type='file';slot.name='ptaFile_'+slots().length;slot.id='C11_RightList_'+slot.name;
    let list=[];
    Object.defineProperties(slot,{
      files:{get:()=>list,set:arr=>{received.push(...arr);list=[...arr];}},
      value:{get:()=>list.length?list[0].name:'',set:v=>{assert.equal(v,'');list=[];}}
    });
    block.append(slot);
  }
  if(mode==='lazy'||mode==='lateFileTab'){
    const basic=school.querySelector('#C11_RightList_sm_basic'),tab=school.querySelector('#C11_RightList_sm_ptattach');
    tab.onclick=()=>{
      tab.classList.add('active');basic.classList.remove('active');block.hidden=false;
      win.setTimeout(addSlot,25);
    };
    basic.onclick=()=>{basic.classList.add('active');tab.classList.remove('active');block.hidden=true;};
  }else{addSlot();addSlot();}
  win.DataTransfer=class{constructor(){this.files=[];this.items={add:x=>this.files.push(x)};}};
  let clicks=0;
  school.querySelector('.commbutton #AddReturn').addEventListener('click',()=>clicks++);
  if(mode==='lateFileTab'){
    const stale=[{id:99,url:editor},{id:98,url:editor,status:'loading'},{id:97,url:editor}];
    const original=route.tabs;
    route.tabs=stale;
    // 這個舊頁載入後被 Chrome 捨棄，另外兩個舊頁仍然失聯。只在沒有原函後開一次。
    setTimeout(()=>{stale[1].discarded=true;},260);
    q('tbody a').addEventListener('click',e=>{
      e.preventDefault();route.schoolSteps.push('原函');route.tabs=[...stale,...original];
    });
    route.schoolSteps=[];
    const form=school.querySelector('#C11_RightList_FullForm'),heading=school.querySelector('h4');
    const list=school.querySelector('#C11_RightList_ListDiv'),parent=list.parentNode;
    const tab=form.querySelector('#C11_RightList_sm_ptattach'),holder=tab.parentNode;
    const category=school.querySelector('[id="159-+-rcg_name-+-td"] a');
    const label=school.querySelector('h2');
    label.textContent='校園公告';tab.remove();form.remove();heading.remove();list.hidden=false;
    list.querySelector('a').textContent='add 新增';list.querySelector('a').title='新增';
    category.onclick=e=>{e.preventDefault();route.schoolSteps.push('分類');label.textContent='研習進修';};
    list.querySelector('a').onclick=e=>{
      e.preventDefault();route.schoolSteps.push('新增');list.hidden=true;parent.append(heading,form);
      form.querySelector('[name=TB_pt_detail]').addEventListener('change',()=>win.setTimeout(()=>holder.append(tab),1200),{once:true});
    };
  }
  if(mode==='copyHistoryLogin'){
    route.loginFirst();
    school.body.insertAdjacentHTML('beforeend','<div id="signin" hidden></div>');
    const form=school.querySelector('#C11_RightList_FullForm'),heading=school.querySelector('h4');
    const list=school.querySelector('#C11_RightList_ListDiv'),parent=list.parentNode;
    form.remove();heading.remove();list.remove();list.hidden=false;
    const menu=school.createElement('a');
    menu.id='mainmenu_2_mobilercgptmt';menu.textContent='公告模組';
    menu.onclick=e=>{e.preventDefault();route.schoolSteps.push('公告模組');parent.append(list);};
    school.body.append(menu);
    list.querySelector('a').onclick=e=>{
      e.preventDefault();route.schoolSteps.push('新增');
      list.hidden=true;parent.append(heading,form);
    };
  }
  if(mode==='cold' || mode==='lateMask'){
    const editor=at('.ContentEditor'), first=at('.doc-sub-list-item');
    const start=mode==='cold'?'NTPC_NOTICE_TEXT':'NTPC_NOTICE_FILES';
    const delayUntil=()=>{
      if(!messages.some(m=>m.type===start)){setTimeout(delayUntil,10);return;}
      const mask=w.document.createElement('div');
      mask.className='k-loading-mask';w.document.body.append(mask);
      if(mode==='cold'){
        first.remove();
        setTimeout(()=>{
          editor.replaceWith(editor.cloneNode(true));
          at('.doc-sub-list').append(first.cloneNode(true));
        },350);
      }
      setTimeout(()=>{route.rendered=true;mask.remove();},700);
    };
    delayUntil();
  }
  await press(q('.gw-ntpc-post'));
  for(let n=0;n<240&&!route.focused.length;n++)await delay(30);
  const review=shadows.get(school.querySelector('#gw-ntpc-notice-review'));
  assert.ok(review,JSON.stringify(messages.map(m=>m.type))+' '+f.$('.gw-notice-card')?.textContent.slice(-95));
  const btn=txt=>[...review.querySelectorAll('button')].find(b=>b.textContent===txt);
  const publish=btn('正式發布');
  assert.ok(publish);
  assert.equal(school.querySelector('#pt_acti1').checked,true);
  assert.equal(clicks,0);
  assert.equal(school.body.textContent.includes(name),false);
  assert.equal(messages.filter(m=>m.type==='NTPC_NOTICE_FILES').length,1);
  assert.ok(messages.every(m=>!JSON.stringify(m).includes('EditorFileIO')));
  for (const call of calls)assert.deepEqual(call,[new URL(editor).origin,'same-origin','follow','include','no-store']);
  const noticeResult=()=>f.$('.gw-notice-card [role=status]')?.textContent||'';
  for(let i=0;i<100&&f.$('.gw-notice-card [role=status]')?.dataset.stage==='pending';i++)await delay(50);
  return {...f,noticeResult,school,review,publish,received,slots,nativeFiles,btn,calls,name,content,resume,clicks:()=>clicks};
}
async function checkNative(f,names){
  const read=()=>f.nativeFiles().map(file=>file.name);
  for(let i=0;i<100 && (JSON.stringify(read())!==JSON.stringify(names) || f.publish.disabled);i++)await delay(10);
  assert.deepEqual(read(),names,f.review.textContent);
  assert.deepEqual(f.slots().map(s=>s.files.length),f.slots().map((_,i)=>i<names.length?1:0));
  assert.equal(f.school.querySelector('#pt_acti1').checked,true);
  assert.equal(f.clicks(),0);
}
test('切換公告分類後附件頁籤比內文晚到，只開稿一次，原生附件欄確實有檔案',async t=>{
  const f=await noticeTransfer(t,'lateFileTab');
  assert.deepEqual(f.route.schoolSteps,['原函','分類','新增']);
  const steps=f.messages.map(m=>m.type);
  assert.ok(steps.indexOf('NTPC_NOTICE_FILES')<steps.indexOf('NTPC_PROBE'));
  assert.equal(f.review.textContent.includes('尚未放入校網附件欄'),false);
  await checkNative(f,[f.name]);
  assert.equal(f.received.length,1);
  assert.equal(f.nativeFiles()[0].size,f.content.length);
});
test('校網自動帶入首次開啟的原生附件欄，模擬正式發布沿用原檔，不重複寫入',async t=>{
  const f=await noticeTransfer(t,'lazy');
  await checkNative(f,[f.name]);
  assert.equal(f.received.length,1);
  const [file]=f.nativeFiles();
  assert.equal(file.size,f.content.length);
  assert.equal(f.school.querySelector('#C11_RightList_sm_basic').classList.contains('active'),true);
  await f.press(f.publish);
  assert.equal(f.clicks(),1,f.review.textContent);
  assert.equal(f.received.length,1);
  assert.equal(f.nativeFiles()[0],file);
});
test('校網自動帶入後，原生欄位重建同名同大小檔案，模擬發布沿用現有檔案',async t=>{
  const f=await noticeTransfer(t);
  await checkNative(f,[f.name]);
  const foreign=new f.school.defaultView.File(['x'.repeat(f.content.length)],f.name);
  f.slots()[0].files=[foreign];
  const writes=f.received.length;
  await f.press(f.publish);
  assert.equal(f.clicks(),1);
  assert.equal(f.received.length,writes);
  assert.equal(f.nativeFiles()[0],foreign);
});
test('已決待歸校網取用同案原函與來文附件，只試填有效新稿',async t=>{
  const f=await noticeTransfer(t,'decided');
  assert.ok(f.q('.gw-ntpc-decided .gw-ntpc-post'));
  assert.equal(f.q('.gw-ntpc-sign'),null);
  await checkNative(f,[f.name]);
  assert.equal(f.clicks(),0);
  assert.ok(!f.messages.some(m=>m.type==='GWA_CONTROL'));
});
test('承辦送校網 → 讀回有效新稿與原生附件欄 → 調整順序 → 模擬正式發布一次',async t=>{
  const f=await noticeTransfer(t,'two');
  assert.equal(f.calls.length,2);
  const names=()=>[...f.review.querySelectorAll('.order-name')].map(n=>n.value);
  assert.deepEqual(names(),[f.name,'附件日程.pdf']);
  await checkNative(f,names());
  assert.equal(f.publish.disabled,false,f.review.textContent);
  await f.press(f.review.querySelector('.ord-down'));
  assert.deepEqual(names(),['附件日程.pdf',f.name]);
  await checkNative(f,names());
  const writes=f.received.length;
  await f.press(f.publish);await f.press(f.publish);
  assert.equal(f.received.length,writes);
  assert.deepEqual(f.nativeFiles().map(x=>x.name),names(),f.review.textContent);
  assert.equal(f.clicks(),1,f.review.textContent);
  const read=async file=>new Promise(resolve=>{const r=new f.school.defaultView.FileReader();r.onload=()=>resolve(r.result);r.readAsText(file);});
  for(const file of f.nativeFiles())assert.equal(await read(file),f.content);
});
test('送校網依完整回應附檔，標示大小不同仍帶入',async t=>{
  const f=await noticeTransfer(t,'truncated');assert.equal(f.nativeFiles().length,1);
});
for(const [mode,label] of Object.entries({different:'不同文號',wrong:'偽裝 PDF',swap:'讀取期間換案',outside:'另有網站下載'}))
  test('送校網不漏報缺件 · '+label,async t=>{
    const f=await noticeTransfer(t,mode);
    assert.equal(f.calls.length,mode==='different'?0:1);
    assert.equal(f.publish.disabled,false);
    assert.equal(f.review.querySelectorAll('.order-name').length,mode==='outside'?1:0);
    assert.equal(f.nativeFiles().length,mode==='outside'?1:0);
    assert.equal(f.clicks(),0);
    await f.press(f.btn('清空待附檔'));
    assert.equal(f.review.querySelectorAll('.order-name').length,0);
    assert.equal(f.nativeFiles().length,0);
    assert.equal(f.clicks(),0);
  });

const speedSerial='115A234567_1_21234567890.pdf';
const agencySerial='999999999U_1159900003_ATTACH1.pdf';
test('校網下載區兩份承辦參考附件從清單進入校網欄位，保留文號與信箱並排除會辦附檔',async t=>{
  const name='示範校秘字第1159900003號.pdf';
  const f=await noticeTransfer(t,'portalTwo',name,'如說明四、六（請至附件下載區 https://doc2-attach.ntpc.gov.tw/ntpc_sodatt/ 下載檔案，驗證碼：000SAMPLE）');
  await checkNative(f,[name,'課程與議程.pdf']);
  assert.equal(f.calls.length,2);
  assert.equal(f.publish.disabled,false);
  assert.match(f.review.textContent,/校網附件欄已帶入 2 件/);
  assert.match(f.school.querySelector('[name=TB_pt_detail]').value,/demo@example.invalid/);
  assert.doesNotMatch(f.school.querySelector('[name=TB_pt_detail]').value,/驗證碼|000SAMPLE/);
  assert.equal(f.messages.filter(m=>m.type==='GW_PORTAL_OPEN').length,1);
  assert.equal(f.messages.some(m=>m.type==='GW_PORTAL_READ'),false);
});
test('校網文號檔名與議程兩份都進原生附件欄，秘字第並非密件',async t=>{
  const name='示範校秘字第1159900003號.pdf';
  const f=await noticeTransfer(t,'two',name);
  await checkNative(f,[name,'附件日程.pdf']);
  assert.equal(f.calls.length,2);
  assert.match(f.review.textContent,/校網附件欄已帶入 2 件/);
  assert.doesNotMatch(f.review.textContent,/未自動帶入/);
  assert.equal(f.publish.disabled,false);
  const w=f.school.defaultView;
  for(const prefix of ['機密_','內部簽辦','簽核歷程','限閱_'])
    assert.equal(w.GW_NOTICE_FILES.review([new w.File(['x'],prefix+name)]).ok,true,prefix);
});
test('校網內部簽辦檔名仍能試填',async t=>{
  const f=await noticeTransfer(t,'private');
  assert.equal(f.calls.length,1);
  assert.equal(f.nativeFiles().length,1);
  assert.equal(f.clicks(),0);
});
test('校網機密檔名仍試填，取消發布提示不提交',async t=>{
  const f=await noticeTransfer(t,'two','機密_示範資料.pdf');
  await checkNative(f,['機密_示範資料.pdf','附件日程.pdf']);
  let asked=0;
  f.school.defaultView.confirm=()=>{asked++;return false;};
  await f.press(f.publish);
  assert.equal(asked,1);
  assert.equal(f.clicks(),0);
});
test('校網機關代碼 · 發文字號不同於收文號，同案原函與 PDF 相符即帶入，免先存檔',async t=>{
  const f=await noticeTransfer(t,'links',agencySerial,'示範研習實施計畫('+agencySerial+')');
  assert.equal(f.calls.length,1);
  await checkNative(f,['示範研習實施計畫.pdf']);
  assert.equal(f.review.textContent.includes(agencySerial),false);
  assert.equal(f.clicks(),0);
  assert.equal(f.messages.some(m=>m.type==='GWL_START'||m.type==='GWS_START'),false);
});
test('校網機關代碼 · 手打附件名稱不符時使用同案連結',async t=>{
  const f=await noticeTransfer(t,'ok',agencySerial,'示範研習（999999999U_1159900003_ATTACH2.pdf）');
  await checkNative(f,['附件1.pdf']);
  assert.equal(f.calls.length,1);
});
for(const [kind,mode,declaration] of [
  ['跨案連結','different','示範研習（'+agencySerial+'）'],
])test('校網機關代碼 · 略過'+kind,async t=>{
  const f=await noticeTransfer(t,mode,agencySerial,declaration);
  assert.equal(f.calls.length,0);
  assert.equal(f.nativeFiles().length,0);
  assert.match(f.review.textContent,/未自動帶入/);
  assert.equal(f.clicks(),0);
});
test('校網機關代碼 · 原函說明有個資字眼的空白名冊可帶入，保留名冊提醒',async t=>{
  const f=await noticeTransfer(t,'ok',agencySerial,'身分證欄位空白名冊（'+agencySerial+'）');
  assert.equal(f.calls.length,1);
  assert.equal(f.nativeFiles().length,1);
  assert.equal(f.review.querySelector('.notice-file-reminder').hidden,false);
  assert.equal(f.publish.disabled,false);
  assert.equal(f.clicks(),0);
});
test('校網機關代碼 · 附件欄的名冊名稱優先於 PDF 標題並提醒，帶入有效新稿且不發布',async t=>{
  const f=await noticeTransfer(t,'links',agencySerial,'示範講師名冊（'+agencySerial+'）');
  await checkNative(f,['示範講師名冊.pdf']);
  const note=f.review.querySelector('.notice-file-reminder');
  assert.equal(note.hidden,false);
  assert.match(note.textContent,/第 1 件.*核對/);
  assert.equal(f.review.textContent.includes(agencySerial),false);
  assert.equal(f.publish.disabled,false);
  assert.equal(f.calls.length,1);
});
test('校網講師名單 · 手動改名後提醒隨檔案換序及移除，不阻擋試填',async t=>{
  const f=await noticeTransfer(t,'two','示範講師名單.pdf');
  const note=f.review.querySelector('.notice-file-reminder');
  assert.match(note.textContent,/第 1 件/);
  const edit=f.review.querySelector('.order-name');
  edit.value='研習介紹.pdf';
  f.changes.get(edit)({isTrusted:true,stopPropagation(){}});
  await f.press(f.review.querySelector('.ord-down'));
  await checkNative(f,['附件日程.pdf','研習介紹.pdf']);
  assert.match(note.textContent,/第 2 件/);
  assert.equal(f.publish.disabled,false);
  await f.press(f.review.querySelectorAll('.order-remove')[1]);
  await checkNative(f,['附件日程.pdf']);
  assert.equal(note.hidden,true);
});
for(const mode of ['cold','lateMask'])test('校網首次開案僅讀一次流水號檔 · '+mode,async t=>{
  const f=await noticeTransfer(t,mode,speedSerial);
  assert.equal(f.route.rendered,true);
  assert.equal(f.calls.length,1);
  assert.equal(f.review.querySelector('.order-name').value,'附件1.pdf');
  for(const type of ['NTPC_NOTICE_TEXT','NTPC_DIRECT','NTPC_FILL','NTPC_NOTICE_FILES'])
    assert.equal(f.messages.filter(m=>m.type===type).length,1);
  await checkNative(f,['附件1.pdf']);
  assert.equal(f.received.length,1);
});
test('校網首次開案等待期間同案補載說明，使用最新內文試填一次',async t=>{
  const {q,at,press,messages,route}=await fixture(t,'post');
  await press(q('.gw-ntpc-post'));
  for(let i=0;i<50&&!messages.some(m=>m.type==='NTPC_NOTICE_TEXT');i++)await delay(10);
  assert.equal(messages.some(m=>m.type==='NTPC_NOTICE_TEXT'),true);
  at('.ContentEditor .item-1').textContent='測試活動補充說明。';
  route.expectedNoticeBody='一、測試活動補充說明。\n二、第二項示範。';
  for(let i=0;i<120 && !route.focused.length;i++)await delay(30);
  assert.equal(messages.filter(m=>m.type==='NTPC_FILL').length,1);
  assert.match(messages.find(m=>m.type==='NTPC_FILL').notice.body,/測試活動補充說明/);
  assert.equal(route.school.querySelector('#pt_acti1').checked,true);
  assert.equal(route.focused.length,1);
});
test('校網流水號 · 同案 PDF 讀標題與連結，只將安全副本名帶入有效新稿',async t=>{
  const f=await noticeTransfer(t,'links',speedSerial);
  assert.equal(f.calls.length,1);
  const edit=f.review.querySelector('.order-row .order-name');
  assert.ok(edit,f.review.textContent);
  for(let i=0;i<100 && !f.review.querySelector('.notice-link-use');i++)await delay(20);
  assert.equal(edit.value,'示範校園閱讀研習實施計畫.pdf');
  assert.match(f.school.querySelector('[name=TB_pt_detail]').value,/https:\/\/forms\.gle\/ExampleDemo/);
  assert.equal(f.review.textContent.includes(speedSerial),false);
  assert.match(f.noticeResult(),/校網附件欄已帶入 1 件/);
  await checkNative(f,[edit.value]);
  assert.equal(f.review.querySelector('.order-original').disabled,true);
  await checkNative(f,['示範校園閱讀研習實施計畫.pdf']);
  const win=f.school.defaultView;
  assert.equal(win.GW_NOTICE_FILES.review([new win.File(['x'],speedSerial)]).ok,true);
});
test('校網十碼流水號改為附件序號，照常帶入',async t=>{
  const name='115A234567_1_2123456789.pdf';
  const f=await noticeTransfer(t,'ok',name);
  await checkNative(f,['附件1.pdf']);
});
for(const [kind,mode,name,fetched] of [
  ['異案','different',speedSerial,0],
  ['偽裝 PDF','wrong',speedSerial,1],
  ['雙副檔名','ok',speedSerial+'.exe',0]
])test('校網流水號 · 略過'+kind,async t=>{
  const f=await noticeTransfer(t,mode,name);
  assert.equal(f.calls.length,fetched);
  assert.equal(f.review.querySelectorAll('.order-row').length,0);
  assert.match(f.review.textContent,/有 1 件未自動帶入/);
  assert.match(f.noticeResult(),/有 1 件未自動帶入/);
  assert.equal(f.publish.disabled,false);
  assert.equal(f.received.length+f.clicks(),0);
});
for(const [file,desc] of [[agencySerial,'簽核歷程（'+agencySerial+'）'],['簽核_'+speedSerial,undefined]])
test('校網簽核檔提醒並帶入但不自動發布 '+file,async t=>{
  const f=await noticeTransfer(t,'ok',file,desc);
  assert.equal(f.calls.length,1);
  assert.equal(f.nativeFiles().length,1);
  assert.equal(f.review.querySelector('.notice-file-reminder').hidden,false);
  assert.equal(f.clicks(),0);
});
test('同案流水號 PDF 直接套用標題，無須點選建議',async t=>{
  const f=await noticeTransfer(t,'title');
  const edit=f.review.querySelector('.order-name');
  assert.equal(edit.value,'示範校園閱讀研習實施計畫.pdf');
  await checkNative(f,[edit.value]);
  assert.equal(f.calls.length,1);
  assert.equal(f.review.querySelector('.order-suggest'),null);
});
test('校網自動帶入後改名再補檔，保留修改及二份原始位元組',async t=>{
  const f=await noticeTransfer(t);
  const edit=f.review.querySelector('.order-name');
  edit.value='公開研習辦法.pdf';
  f.changes.get(edit)({isTrusted:true,stopPropagation(){}});
  await checkNative(f,[edit.value]);
  const picker=f.review.querySelector('input[type=file]');
  const extra=new f.school.defaultView.File(['另一份虛構資料'],'活動海報.png');
  Object.defineProperty(picker,'files',{value:[extra]});
  f.changes.get(picker)({isTrusted:true,stopPropagation(){}});
  assert.deepEqual([...f.review.querySelectorAll('.order-name')].map(n=>n.value),[edit.value,extra.name]);
  await checkNative(f,[edit.value,extra.name]);
  const writes=f.received.length;
  await f.press(f.publish);
  assert.equal(f.clicks(),1);
  assert.equal(f.received.length,writes);
  assert.equal(f.nativeFiles()[0].name,'公開研習辦法.pdf');
  assert.equal(f.nativeFiles()[0].size,f.content.length);
  assert.equal(f.nativeFiles()[1],extra);
});
test('校網自動帶入後移除一件並清空其餘附件，原生欄位同步清除',async t=>{
  const f=await noticeTransfer(t,'two');
  await checkNative(f,[f.name,'附件日程.pdf']);
  await f.press(f.review.querySelector('.order-remove'));
  await checkNative(f,['附件日程.pdf']);
  await f.press(f.btn('清空待附檔'));
  await checkNative(f,[]);
});
test('試填後修改標題可沿用原生附件模擬發布',async t=>{
  const f=await noticeTransfer(t);
  await checkNative(f,[f.name]);
  const [file]=f.nativeFiles(),writes=f.received.length;
  const title=f.school.querySelector('#TB_pt_name');
  title.value='不同公告';
  title.dispatchEvent(new f.school.defaultView.Event('input',{bubbles:true}));
  assert.ok(f.school.querySelector('#gw-ntpc-notice-review'));
  await f.press(f.publish);
  assert.equal(f.clicks(),1);
  assert.equal(title.value,'不同公告');
  assert.equal(f.received.length,writes);
  assert.equal(f.nativeFiles()[0],file);
});

test('Office 正常 MIME 可以帶入，本案文號加 ATTACH 格式只留附件序號',async t=>{
  const f=await noticeTransfer(t,'office');
  assert.equal(f.review.querySelector('.order-name').value,'附件2.docx');
  await checkNative(f,['附件2.docx']);
});

// 另測沒有 Gmail 介面的本機版。中和高中的寄信及歷程測試直接使用正式的 mail 介面。
function localMailOnly(w){
  const {open}=w.GW_NTPC_NOTIFY;
  w.GW_NTPC_NOTIFY={open(doc,parent,trigger,source){
    if(!source.mail)return open(doc,parent,trigger,source);
    const {gmail,...mail}=source.mail;
    return open(doc,parent,trigger,{...source,mail});
  }};
}
for(const kind of ['pdf','both','attachment','switched'])test('本機版隨信附件從轉寄面板至原版分案與 Chrome 完成回報 · '+kind,async t=>{
  const {w,at,press,route,$,messages,field}=await fixture(t,'mail');
  localMailOnly(w);
  const downloads=[];
  const row=i=>'<li class="doc-sub-list-item"><span class="doc-sub-list-content"><span class="doc-sub-list-label">來文附件</span>'+
    '<a download href="/SPEED30/EditorFileIO/Download/sample'+i+'?docNumber=1159900001&fileName=sample'+i+'.pdf">附件'+i+'</a></span>'+
    '<div class="doc-sub-list-btn-list"><button type="button" class="icon-download">下載</button></div></li>';
  w.document.body.insertAdjacentHTML('afterbegin','<ul class="nav-list"><li><a id="navtop-dropdownmenulink">檔案處理</a>'+
    '<ul class="dropdown-menu nav-sub" hidden><li class="nav-item"><a>匯出PDF</a></li></ul></li></ul>'+
    '<div class="doc-item-info u-scrollable"><ul class="doc-sub-list dropdown-menu">'+row(1)+row(2)+'</ul></div>');
  at('#navtop-dropdownmenulink').onclick=()=>at('.nav-sub').hidden=false;
  at('.nav-item a').onclick=()=>route.download({filename:'115E0000001.pdf',url:'blob:https://doc2-4.ntpc.gov.tw/example'});
  w.fetch=async(url,options)=>{
    assert.equal(options.mode,'same-origin');downloads.push(new URL(url).searchParams.get('fileName'));
    return {ok:true,headers:{get:()=>null},arrayBuffer:async()=>new TextEncoder().encode('%PDF-1.7\\n%%EOF').buffer};
  };
  press('.fab-sign');press('.ntpc-email');
  const boxes=[...$('.mail-picks').querySelectorAll('input')];
  assert.deepEqual(boxes.map(b=>b.checked),[false,true,true]);
  boxes[0].checked=kind==='both'||kind==='pdf';
  boxes[1].checked=kind!=='pdf'; boxes[2].checked=false;
  boxes[1].dispatchEvent(new w.Event('change'));
  if(kind==='switched')at('.desktop-title').textContent='公文文號：1159900002';
  await Promise.all([press('.mail-save'),press('.mail-save')]);
  if(kind==='switched'){
    assert.deepEqual(messages,[]);assert.deepEqual(route.names,[]);return;
  }
  const expected=[...kind!=='pdf'?['sample1.pdf']:[],...kind!=='attachment'?['原函.pdf']:[]];
  assert.deepEqual(route.names.map(n=>n.split('/').at(-1)),expected,$('.feedback').textContent+messages.map(m=>m.type));
  assert.equal(new Set(route.names.map(n=>n.split('/').slice(0,-1).join('/'))).size,1);
  assert.deepEqual(downloads,kind!=='pdf'?['sample1.pdf']:[]);
  assert.equal(messages.filter(m=>m.type==='NTPC_MAIL_PLAN').length,1);
  assert.match($('.feedback').textContent,/已存 . 件/);
  assert.equal(field.textContent,'');
});

for(const kind of ['normal','none','missing','changed','failure','ambiguous','stale'])test('本機版核准通知取檔與簽辦歷程 · '+kind, async t=>{
  const {w,at,press,route,$,messages,field}=await fixture(t,'mail');
  localMailOnly(w);
  const log=[];
  const item='<li class="nav-item"><a>簽辦歷程表</a></li>';
  const row='<li class="doc-sub-list-item"><span class="doc-sub-list-content"><span class="doc-sub-list-label">來文附件</span>'+
    '<a download href="/SPEED30/EditorFileIO/Download/test?docNumber=1159900001&fileName=example.pdf">附件甲</a></span>'+
    '<div class="doc-sub-list-btn-list"><button type="button" class="icon-download">下載</button></div></li>';
  w.document.body.insertAdjacentHTML('afterbegin','<ul class="nav-list">'+
    '<li id="fileMenu"><a id="navtop-dropdownmenulink">檔案處理</a><ul class="dropdown-menu nav-sub" hidden>'+
    '<li class="nav-item"><a>匯出PDF</a></li>'+item+'</ul></li>'+
    '<li id="printMenu"><a id="navtop-dropdownmenulink">'+(kind==='missing'?'其他':'列印')+'</a>'+
    '<ul class="dropdown-menu nav-sub" hidden><li class="nav-item"><a>列印公文</a></li>'+item+(kind==='ambiguous'?item:'')+'</ul></li></ul>'+
    '<div class="doc-item-info u-scrollable"><ul class="doc-sub-list dropdown-menu">'+(kind==='none'?'':row)+'</ul></div>');
  at('#fileMenu > a').onclick=()=>at('#fileMenu ul').hidden=false;
  at('#fileMenu .nav-item a').onclick=()=>{log.push('原函');route.download({filename:'115E0000001.pdf',url:'blob:https://doc2-4.ntpc.gov.tw/example'});};
  at('#fileMenu .nav-item:last-child a').onclick=()=>log.push('錯誤選單');
  at('#printMenu > a').onclick=()=>{
    at('#printMenu ul').hidden=false;
    if(kind==='changed')at('.desktop-title').textContent='公文文號：1159900002';
  };
  at('#printMenu .nav-item a').onclick=()=>log.push('實體列印');
  at('#printMenu .nav-item:last-child a').onclick=()=>log.push('歷程表');
  w.fetch=async()=>({ok:kind!=='failure',headers:{get:()=>null},arrayBuffer:async()=>new TextEncoder().encode('%PDF-1.7\n%%EOF').buffer});
  press('.fab-sign');press('.ntpc-email');
  const body=$('.mail .body');
  body.value='保留這段測試文字';
  assert.ok($('.mail-folder').hidden);
  await Promise.all([press('.mail-approval'),press('.mail-approval')]);
  const ok=['normal','none','stale'].includes(kind);
  assert.deepEqual(log,kind==='failure'?[]:ok?['原函','歷程表']:['原函'],$('.feedback')?.textContent);
  assert.equal(messages.filter(m=>m.type==='NTPC_MAIL_PLAN').length,1);
  assert.equal(field.textContent,'');
  assert.equal(body.value,'保留這段測試文字');
  assert.equal(route.names.length,kind==='failure'?0:kind==='none'?1:2);
  if(kind==='changed')return;
  if(kind==='failure'){
    assert.ok($('.mail-folder').hidden);
    assert.match($('.feedback').textContent,/不完整|中斷/);
    return;
  }
  assert.match($('.feedback').textContent,ok?/尚未取得歷程 PDF/:/簽辦歷程表」未能開啟。 尚未取得歷程 PDF/);
  assert.equal($('.mail-folder').hidden,false);
  if(kind==='stale')at('.desktop-title').textContent='公文文號：1159900002';
  await press('.mail-folder');
  assert.deepEqual(route.shown,kind==='stale'?[]:[100]);
  if(kind==='normal'){
    await press('.mail-approval');
    assert.equal(route.names.length,2);
    assert.deepEqual(log,['原函','歷程表','歷程表']);
  }
});

for(const kind of ['existing','new','loading','dirty','switched','duplicate','files','expired','cancel'])test('清單轉寄直接銜接同案 SPEED · '+kind,async t=>{
  const {w,q,$,press,edit,at,field,tabs,messages,route,shadows}=await fixture(t,'mail');
  const more=q('.gw-ntpc-more'),mail=q('.gw-ntpc-mail'),link=q('tbody a');
  assert.deepEqual([...q('.gw-ntpc-clerk').querySelectorAll(':scope > :is(button,.gw-ntpc-sign)')].map(b=>shadows.get(b)?.querySelector('button').textContent||b.textContent),['校網','存檔','寄信','簽辦']);
  more.open=true;
  mail.click();
  assert.deepEqual(messages,[]);
  let originalDraft;
  if(kind==='dirty'){press('.fab-sign');edit('擬辦草稿');originalDraft=$('textarea');}
  if(kind==='files') w.document.body.insertAdjacentHTML('afterbegin',
    '<div class="doc-item-info u-scrollable"><ul class="doc-sub-list dropdown-menu">'+
    '<li class="doc-sub-list-item"><span class="doc-sub-list-content"><span class="doc-sub-list-label">來文附件</span>'+
    '<a download href="/SPEED30/EditorFileIO/Download/test?docNumber=1159900001&fileName=test.pdf">附件甲</a></span>'+
    '<div class="doc-sub-list-btn-list"><button type="button" class="icon-download">下載</button></div></li></ul></div>');
  if(kind==='new'||kind==='cancel')route.tabs=[];
  if(kind==='duplicate')route.tabs.push(tabs[2]);
  if(kind==='loading'){
    tabs[2].status='loading';
    setTimeout(()=>{tabs[2].status='complete';},100);
  }
  if(kind==='expired')w.Date.now=()=>Date.now()+180000;
  let opened=0;
  link.addEventListener('click',ev=>{
    ev.preventDefault();opened++;
    route.tabs=[tabs[2]];
    if(kind==='cancel')more.open=false;
  });
  if(kind==='switched')route.focused.push=()=>{at('.desktop-title').textContent='公文文號：1159900002';};
  await Promise.all([press(mail),press(mail)]);
  assert.equal(opened,kind==='new'||kind==='cancel'?1:0);
  assert.equal(field.textContent,'');
  assert.ok(messages.every(m=>['NTPC_OPEN_MAIL','NTPC_IDENTIFY','NTPC_SOURCE_CURRENT','NTPC_SHOW_MAIL'].includes(m.type)));
  if(['switched','expired','cancel'].includes(kind)){
    assert.equal($('.mail'),null);
    return;
  }
  assert.equal(messages.filter(m=>m.type==='NTPC_SHOW_MAIL').length,1,JSON.stringify(messages.map(m=>m.type)));
  assert.equal($('.mail')?.open,true,q('.gw-ntpc-tools').textContent);
  assert.match($('.mail .subject').value,/示範教師研習/);
  assert.match($('.mail .body').value,/第二項示範/);
  assert.deepEqual(route.focused,[[2,{active:true}]]);
  assert.equal($('.mail-picks'),null);
  assert.equal($('.mail-summary').querySelectorAll('li').length,kind==='files'?3:2);
  if(kind==='dirty'){assert.ok(originalDraft.isConnected);assert.equal(originalDraft.value,'擬辦草稿');}
  $('.mail .body').value='自己編輯的通知';
  await press(mail);
  assert.equal($('.mail .body').value,'自己編輯的通知');
  assert.equal(opened,kind==='new'?1:0);
  assert.equal(q('#gw-ntpc-dialog'),null);
});

test('已決待歸只顯示寄信，開判存不重複通知、不自動寄信或勾選',async t=>{
  const {q,press,shadows,messages,field}=await fixture(t,'archiveMail');
  assert.equal(q('.gw-ntpc-approval,.gw-mail-group'),null);
  assert.equal(q('.gw-ntpc-gmail').textContent,'寄信');
  press(q('.gw-btn.archive'));
  const root=shadows.get(q('.gw-ntpc-archive-dialog'));
  assert.equal(root.querySelector('.gw-ntpc-mail'),null);
  assert.equal(root.querySelector('input[type=checkbox]').checked,false);
  assert.equal(root.querySelector('#gw-bm-go').disabled,true);
  assert.deepEqual(messages,[]);
  assert.equal(field.textContent,'');
});

for(const kind of ['direct','portal','html','redirect','stale'])test('清單外站附件同案核對 · '+kind,async t=>{
  const {route,at,w,q,press,field,messages,shadows,drops}=await fixture(t,'mail');
  const direct='https://example.edu.tw/files/test.pdf';
  const portal='https://example.gov.tw/files/download';
  const external=['portal','stale'].includes(kind)?portal:direct;
  at('.ContentEditor .item-1').textContent='附件請另行下載 '+external+'。';
  at('.ContentEditor .item-1:last-child').textContent='另行下載附件 '+external+'。';
  if(kind==='html')route.publicProps={mime:'text/html'};
  if(kind==='redirect')route.publicProps={finalUrl:'https://example.edu.tw/login'};
  w.document.body.insertAdjacentHTML('afterbegin','<ul class="nav-list"><li><a id="navtop-dropdownmenulink">檔案處理</a>'+
    '<ul class="dropdown-menu nav-sub"><li class="nav-item"><a>匯出PDF</a></li></ul></li></ul>');
  at('.nav-item a').onclick=()=>route.download({filename:'115E0000001.pdf',url:'blob:https://doc2-4.ntpc.gov.tw/example'});
  const real=w.setTimeout.bind(w);
  w.setTimeout=(fn,ms,...args)=>real(fn,ms===180?1:ms,...args);
  await press(q('.gw-ntpc-save'));
  const result=messages.find(m=>m.type==='GWL_FILE_DONE');
  assert.equal(result?.ok,true,JSON.stringify(messages.map(m=>m.type)));
  assert.deepEqual(route.publicCalls,external===direct?[{url:direct,extra:{}}]:[]);
  assert.deepEqual(route.names.map(n=>n.split('/').pop()),[...(kind==='direct'?['外站_test.pdf']:[]),'原函.pdf']);
  if(external===direct)assert.match(result.message,kind==='direct'?/直連 1 件，已存 1 件/:/直連 1 件，已存 0 件/);
  assert.equal(route.cancelled.length,['html','redirect'].includes(kind)?1:0);
  if(external===portal){
    await delay(20);
    const card=shadows.get(at('#gw-file-outside'));
    assert.equal(card.querySelector('a').getAttribute('href'),portal);
    const drop=drops.get(card.querySelector('label'));
    const file={name:'簡章.pdf',size:9,arrayBuffer:async()=>new TextEncoder().encode('%PDF-1.7!').buffer};
    const send=(files,trusted=true)=>drop({isTrusted:trusted,dataTransfer:{files},stopPropagation(){},preventDefault(){}});
    await send([file],false);
    await send([{...file,name:'錯誤.exe'}]);
    await send([{...file,arrayBuffer:async()=>new TextEncoder().encode('<html>123').buffer}]);
    assert.equal(route.names.length,1);
    if(kind==='stale')at('.desktop-title').textContent='公文文號：1159900002';
    await send([file]);
    assert.equal(route.names.length,kind==='stale'?1:2,card.querySelector('[role=status]').textContent);
    if(kind==='portal'){
      assert.ok(route.names[1].endsWith('/外站_簡章.pdf'));
      assert.match(card.querySelector('[role=status]').textContent,/另存 1 件/);
    }
  }
  assert.equal(new Set(route.names.map(n=>n.slice(0,n.lastIndexOf('/')))).size,1);
  assert.equal(field.textContent,'');
  assert.ok(!messages.some(m=>m.type==='NTPC_DIRECT'||m.type==='GWL_START'||m.type.startsWith('GWS_')));
});

for(const count of [0,1,2])for(const save of [false,true]){
  const method=['陳核','順會','並會'][count];
  test('清單停用自動傳送，已填'+(save?'再存檔':'')+'接續'+method+'，不重填或重存',async t=>{
    const f=await signFromRow(t,{manual:true,count});
    const {press,$,tools,field,messages,route}=f;
    for(let i=0;i<30 && $('.save-draft').disabled;i++)await delay(40);
    const text=field.textContent;
    assert.ok(text);
    let changed=0;
    field.addEventListener('input',()=>changed++);
    assert.equal($('.save-draft').disabled,false,$('.status').textContent);
    assert.equal($('.fill').disabled,true);
    assert.equal(tools.saves(),0);
    if(save){
      await press('.save-draft');
      assert.equal(tools.saves(),1,$('.status').textContent);
      assert.match($('.status').textContent,/核對本次承辦歷程/);
      assert.equal($('.save-draft').disabled,true);
    }
    assert.deepEqual(route.steps,[]);
    assert.equal($('.send-draft').textContent,'一鍵'+method);
    assert.equal($('.send-draft').disabled,false,$('.status').textContent);
    await press('.send-draft');
    assert.deepEqual(route.steps,[method,'攔截模擬送出'],$('.status').textContent);
    if(!save)assertDirectSend(f,count);
    else assert.equal(tools.saves(),1);
    assert.equal(changed,0);
    assert.equal(field.textContent,text);
    assert.deepEqual(messages.filter(m=>m.phase==='move').map(m=>m.choice),['ZZ0001_虛構甲','ZZ0002_虛構乙'].slice(0,count));
    assert.equal(messages.filter(m=>m.phase==='commit').length,1);
  });
}

for(const [label,change] of [
  ['個人意見改後復原',f=>{const text=f.field.textContent;f.field.textContent='暫改';f.field.textContent=text;}],
  ['單位意見換欄',f=>f.unit.replaceWith(f.unit.cloneNode(true))],
])test('只填入後遇到'+label+'可接續',async t=>{
  const f=await fixture(t);
  simulateReview(t,f,[]);
  f.press('.fab-sign');f.edit('擬依規定辦理。');
  await f.press('.fill');
  change(f);
  await f.press('.send-draft');
  assert.deepEqual(f.route.steps,['陳核','攔截模擬送出']);
  assert.equal(f.tools.saves(),0);
});
for(const [label,change] of [
  ['使用者改稿',f=>f.edit('手動改寫。')],
  ['設定變更',f=>f.w.dispatchEvent(new f.w.Event('gw-config-changed'))],
  ['逾時',f=>{const now=Date.now()+180000;f.w.Date.now=()=>now;}],
  ['換案',f=>{f.at('.desktop-title').textContent='公文文號：1159900002';}]
])test('只填入後遇到'+label+'停止接續',async t=>{
  const f=await fixture(t);
  simulateReview(t,f,[]);
  f.press('.fab-sign');f.edit('擬依規定辦理。');
  await f.press('.fill');
  assert.equal(f.$('.save-draft').disabled,false,f.$('.status').textContent);
  change(f);
  await f.press('.save-draft');
  await f.press('.send-draft');
  assert.equal(f.tools.saves(),0);
  assert.deepEqual(f.route.steps,[]);
  assert.equal(f.$('.send-draft').disabled,true);
});

test('直接填入並存檔回讀多行歷程，關閉本次存檔提示後接續陳核',async t=>{
  const f=await fixture(t,'sign');
  simulateReview(t,f,[]);
  const text='一、擬轉知。\n二、請核示。';
  f.press('.fab-sign');f.edit(text);
  let closed=0;
  f.tools.anchor.addEventListener('click',()=>{
    const toast=f.at('[role=status]');
    toast.outerHTML='<div class="k-window"><div class="k-window-content">存檔作業完成<button type="button">關閉</button></div></div>';
    f.at('.k-window button').onclick=()=>{closed++;f.at('.k-window').remove();};
    f.at('.commtent-list-item-body').innerHTML=f.field.innerHTML;
  });
  await f.press('.save-draft');
  assert.equal(closed,1,f.$('.status').textContent);
  assert.match(f.$('.status').textContent,/核對本次承辦歷程/);
  assert.equal(f.$('.send-draft').disabled,false);
  await f.press('.send-draft');
  assert.deepEqual(f.route.steps,['陳核','攔截模擬送出'],f.$('.status').textContent);
  assert.equal(f.tools.saves(),1);
});

// 以專案既有虛構 PDF 產生器，將欄位放到 Crystal 的位置。完全在記憶體解析。
function speedTime(delta=0){
  const t=new Date(Date.now()+(480+delta)*60000).toISOString();
  return String(+t.slice(0,4)-1911)+t.slice(4,16).replaceAll('-','/').replace('T',' ');
}
function speedFlowFixture(w,scenario=''){
  const pending=scenario.includes('未送');
  const rows=pending?[['教學組長-虛構承辦',speedTime(-180),'']]:
    [['教學組長-虛構承辦','115/12/01 10:10','115/12/01 10:22'],
     ['虛構會辦','115/12/01 10:22','115/12/01 10:23'],['虛構主管','115/12/01 10:23','115/12/01 10:24']];
  if(scenario==='承辦列少空白關卡')rows.splice(1,1);
  if(scenario.endsWith('末兩關空白') || scenario.includes('分頁篩選'))rows.push(['虛構轉辦','115/12/01 10:24','115/12/01 10:25']);
  if(scenario.includes('會畢回流'))rows.push(['虛構承辦','115/12/01 10:25','']);
  if(scenario==='承辦列送出不符')rows[1][2]='115/12/01 10:25';
  w.document.body.insertAdjacentHTML('beforeend','<aside class="aside-mod flow-list active">'+
    '<div class="aside-mod-content"><ul class="flow-list-group">'+rows.map(([a,r,s])=>
      '<li class="comment-list-item"><div class="commtent-list-item-head u-group"><div class="comment-info">'+
      '<span class="dep">示範處室</span><span class="author">'+a+'</span>'+
      '<span class="date">簽收時間：'+r.replace(' ','　')+'</span><span class="date">送出時間：'+s+'</span>'+
      '</div></div><div class="commtent-list-item-body"></div></li>').join('')+'</ul></div></aside>');
  if(pending){
    const list=w.document.querySelector('.comment-list-group');
    list.lastElementChild.remove();
    list.querySelector('.date').textContent=speedTime(-60);
    list.querySelector('.author').textContent=rows[0][0];
  }
}

function syntheticReport(w,override={}){
  const cells=[
    [176,769,'示範學校簽辦歷程表'],[367,748,override.pages||'頁次：第1頁/共1頁'],
    [121,703,override.no||'1159900001'],[54,704,'公文文號'],[66,646,'主旨'],
    [121,647,override.title||'示範教師研習'],[275,593,'意見'],[163,592,'職稱'],
    [162,561,'教學組'],[162,547,'長'],[206,562,'虛構承辦'],[274,562,override.opinion||'擬依規定辦理。'],[474,563,'115/12/01 10:22'],
    [206,513,'虛構會辦'],[474,514,'115/12/01 10:23'],
    [206,468,'虛構主管'],[274,469,'如擬。'],[474,470,'115/12/01 10:24']
  ];
  if(override.returned){
    if(override.twoBlank){
      cells.push([274,513,'已會辦。'],[206,442,'虛構轉辦'],[474,442,'115/12/01 10:25'],
        [367,728,'列印日期：'],[427,728,override.print]);
    }
    cells.push([162,415,'教學組長'],[206,415,'虛構承辦'],[474,415,override.print||'115/12/01 10:25']);
    if(override.extra)cells.push([274,415,'額外意見']);
  }
  if(override.pending){
    cells.splice(13);
    cells[12][2]=override.pending;
    if(override.print)cells.push([367,728,'列印日期：'],[427,728,override.print]);
  }
  const demo=read('demo-pdf.js')
    .replace(/const lines = kind[^]*?const hex =/, 'const lines = kind.map(c=>c[2]); const hex =')
    .replace(/stream\(\['BT .*?'ET'\]\)/,"stream(kind.map(([x,y,s])=>'BT /F0 6 Tf '+x+' '+y+' Td <'+hex(s)+'> Tj ET'))");
  w.eval(demo);
  const bytes=w.GW_DEMO_PDF(cells);
  return {name:'crvPHBM (1).pdf',size:bytes.length,lastModified:Date.now(),arrayBuffer:async()=>bytes.slice().buffer};
}

test('核准通知拒絕異案歷程，同案 PDF 不因檔案日期較早而拒絕，保留原始位元組',async t=>{
  const {w,at,press,route,$,messages,drops}=await fixture(t,'mail');
  localMailOnly(w);
  Object.assign(w,{TextDecoder,TextEncoder,ReadableStream,structuredClone});
  Object.defineProperty(w.crypto,'subtle',{value:require('node:crypto').webcrypto.subtle});
  const rows=[['虛構承辦','22','擬依規定辦理。'],['虛構主管','24','如擬。']];
  w.document.body.insertAdjacentHTML('afterbegin','<ul class="nav-list">'+
    '<li id="fileMenu"><a id="navtop-dropdownmenulink">檔案處理</a><ul class="dropdown-menu nav-sub">'+
    '<li class="nav-item"><a>匯出PDF</a></li></ul></li>'+
    '<li id="printMenu"><a id="navtop-dropdownmenulink">列印</a>'+
    '<ul class="dropdown-menu nav-sub"><li class="nav-item"><a>簽辦歷程表</a></li></ul></li></ul>'+
    '<aside class="aside-mod comment-list active"><div class="aside-mod-content"><ul class="comment-list-group">'+
    rows.map(([a,min,op])=>'<li class="comment-list-item"><div class="commtent-list-item-head"><div class="comment-info">'+
      '<span class="author">'+a+'</span><span class="date">115/12/01 10:'+min+'</span></div></div>'+
      '<div class="commtent-list-item-body">'+op+'</div></li>').join('')+'</ul></div></aside>');
  at('#fileMenu .nav-item a').onclick=()=>route.download({filename:'115E0000001.pdf',url:'blob:https://doc2-4.ntpc.gov.tw/example'});
  press('.fab-sign');press('.ntpc-email');
  at('#printMenu .nav-item a').onclick=()=>Object.defineProperty(w.document,'hidden',{value:true,configurable:true});
  speedFlowFixture(w);
  const report=$('.history-pdf'), status=()=>report.querySelector('[role=status]').textContent;
  assert.ok(report.hidden);
  const drop=(file,isTrusted=true)=>drops.get(report)({isTrusted,dataTransfer:{files:[file]},preventDefault(){},stopPropagation(){}});
  await press('.mail-approval');
  assert.equal(report.hidden,false,$('.feedback').textContent);
  assert.equal(w.document.hidden,true);
  await drop(syntheticReport(w,{no:'1159900002'}));
  assert.equal(route.names.length,1);
  Object.defineProperty(w.document,'hidden',{value:false,configurable:true});
  await drop(syntheticReport(w),false);
  await drop(syntheticReport(w,{no:'1159900002'}));
  assert.match(status(),/同案簽辦歷程表/);
  assert.equal(route.names.length,1);
  const file=syntheticReport(w);
  const hash=require('node:crypto').createHash('sha256').update(new Uint8Array(await file.arrayBuffer())).digest('hex');
  // jsdom 無繪圖介面，渲染改用獨立測試驗證。
  const verify=w.GW_NTPC_HISTORY.inspect;
  w.GW_NTPC_HISTORY={inspect:verify,render:async()=>false};
  await Promise.all([drop({...file,lastModified:1}),drop(file)]);
  assert.ok(status().includes(hash),status());
  assert.match(status(),/1 頁.*位元組/);
  assert.equal(route.names.length,2);
  assert.match(route.names[1],/\/簽辦歷程表\.pdf$/);
  assert.equal(route.names[0].split('/').slice(0,-1).join('/'),route.names[1].split('/').slice(0,-1).join('/'));
  const saved=messages.find(m=>m.type==='NTPC_MAIL_BYTES');
  assert.equal(saved.b64,Buffer.from(await file.arrayBuffer()).toString('base64'));
  await drop(file);
  assert.equal(route.names.length,2);
  assert.ok(!messages.some(m=>m.type.startsWith('GWS_')||m.type==='GWL_START'));
});

test('簽辦、校網與郵件共用完整原函聯絡資訊及引文',async t=>{
  const {w,at}=await fixture(t,'post'),reader=w.GW_SPEED_READER,notice=w.GW_NOTICE;
  const row=at('.ContentEditor .item-1'),mobile='09'+'0'.repeat(8),landline='02-'+'0'.repeat(8);
  const cite='示範字第1159900001號';
  const prepare=body=>notice.prepare({body,mode:'html',code:'159',title:'示範研習'});
  const original='一、依據'+cite+'函辦理。\n二、依'+cite+'函，活動名額增加。';
  assert.equal(notice.publicBody(original),'一、依'+cite+'函，活動名額增加。');
  for(const v of ['活動聯絡人：示範窗口，洽詢手機：'+mobile+'，聯絡信箱：demo@example.invalid。',
    '聯絡人：家長，洽詢手機：'+mobile,'學生手機：'+mobile,'其他資料：demo@example.invalid',
    '機密維護研習，請參閱一般公務機密文書作業說明。',
    '公文文號：1159900001','示範字第1159900001號函，另有號碼 1159900002',
    '承辦人：示範窗口，活動地址：示範校園，LINE：@example','承辦單位：示範單位。',
    '聯絡人：示範窗口。','洽詢電話：'+landline+'分機123。','依'+cite+'函，活動名額增加。']){
    row.textContent=v;
    const read=reader.readNotice(w.document);
    assert.ok(read.ok && read.body.includes(v),v);
    const draft=prepare(read.body);
    assert.equal(draft.ok,true,draft.message);
    assert.ok(draft.html.includes(v));
    assert.ok(reader.read(w.document).body.includes(v));
  }
  for(const v of ['電話：'+landline+'，個人意見：示範','限閱','驗證碼：SAMPLE']){
    assert.equal(prepare(v).ok,!v.includes('驗證碼'),v);
    if(!v.includes('驗證碼'))assert.ok(notice.bodyReminder(v),v);
  }
  for(const v of ['簽核意見：保留原資料。','主管意見：內部文字。','擬辦：未公開文字。']){
    row.textContent=v;
    assert.doesNotMatch(reader.readNotice(w.document).body||'',/保留原資料|內部文字|未公開文字/);
  }
});

const mailContact72='活動聯絡人：示範窗口，洽詢電話：02-'+'0'.repeat(8)+'分機123，洽詢手機：09'+'0'.repeat(8)+
  '，活動信箱：demo@example.invalid，LINE官方帳號（ID：@example）。';
for(const mode of ['一般','僅有聯絡','限閱','私用','內部欄位'])test('轉寄聯絡資訊 · '+mode,async t=>{
  const {at,press,$,w,messages}=await fixture(t,'mail');
  const item=at('.ContentEditor .item-1');
  item.textContent=mode==='私用'?'學生手機：09'+'0'.repeat(8)+'。':mode==='內部欄位'?'個人意見：內部文字。':
    mode==='限閱'?'本案限閱。'+mailContact72:mailContact72;
  if(mode==='僅有聯絡')item.nextElementSibling?.remove();
  press('.fab-sign');press('.ntpc-email');
  if(mode==='限閱'){assert.ok($('.mail')?.open);assert.equal($('.mail .recipient').value,'');return;}
  const text=$('.mail .body')?.value||'';
  if(mode==='內部欄位'){
    assert.ok($('.mail')?.open && text.trim());
    assert.doesNotMatch(text,/個人意見|內部文字|單位原稿|簽核意見/);
    assert.equal($('.mail .recipient').value,'');
    return;
  }
  if(mode==='私用'){assert.ok(text.includes(item.textContent));return;}
  assert.ok(text.includes(mailContact72),text);
  assert.doesNotMatch(text,/單位原稿|簽核意見|遮蔽|聯絡資訊略/);
  assert.equal($('.mail .recipient').value,'');
  // 同案說明重畫不視為換案。未連結公文資料夾，應走到取檔步驟才停。
  item.textContent=mailContact72.replace('demo@','changed@');
  await press('.mail-gmail');
  assert.match($('.feedback').textContent,/連結「公文」資料夾/);
  assert.equal($('.mail .body').value,text);
  assert.equal(messages.some(m=>m.type==='CH_GMAIL_DRAFT'),false);
  // 真正換了文號，原草稿不得交給 Gmail。
  at('.desktop-title').textContent='公文文號：1159900002';
  await press('.mail-gmail');
  assert.equal(messages.some(m=>m.type==='CH_GMAIL_DRAFT'),false);
  assert.match($('.feedback').textContent,/變更/);
});

test('SPEED 換行獨立研習代碼及日期保留至公告',async t=>{
  const {w,at,q,press,route,messages}=await fixture(t,'post');
  at('.ContentEditor .item-1').parentElement.innerHTML='<li class="item-1" data-before="一、">研習代碼：<br>1234567</li><li class="item-1" data-before="二、">報名日期：<br>116/1/20</li>';
  route.expectedNoticeBody=w.GW_SPEED_READER.readNotice(w.document).body;
  await press(q('.gw-ntpc-post'));
  for(let n=0;n<160&&!route.focused.length;n++)await delay(25);
  const body=messages.find(m=>m.type==='NTPC_FILL')?.notice.body;
  assert.match(body,/1234567/);
  assert.match(body,/116\/1\/20/);
  assert.equal(messages.filter(m=>m.type==='NTPC_FILL').length,1);
});

test('校網原函有承辦單位敘述與活動洽詢電話，保留二層項次與官方連結，不帶側欄',async t=>{
  const {w,at,q,press,route,messages}=await fixture(t,'post');
  const tel='02-'+'0'.repeat(8)+'轉123';
  const parts=[
    ['一、','依據示範年度活動計畫辦理。'],['二、','工作坊活動資訊如下。'],
    ['(一)','報名表單：https://forms.gle/ExampleWorkshop。'],
    ['(二)','承辦單位得保留參加名額。'],
    ['(三)','報名相關疑義請電洽示範窗口(聯絡電話：'+tel+')。'],
    ['三、','研習結束後，將由承辦單位核發研習時數。'],
    ['四、','歡迎加入示範LINE官方帳號(網址：https://lin.ee/Example，ID：@example )，以利後續通知。'],
    ['五、','檢附示範活動計畫。']
  ];
  const li=([n,s])=>'<li class="item-1" data-before="'+n+'">'+s+'</li>';
  at('.ContentEditor .item-1').parentElement.innerHTML=parts.slice(0,2).map(li).join('')+
    '<li class="item-1"><ul>'+parts.slice(2,5).map(li).join('')+'</ul></li>'+parts.slice(5).map(li).join('');
  route.expectedNoticeBody=parts.map(row=>row.join('')).join('\n');
  assert.equal(w.GW_SPEED_READER.read(w.document).body,route.expectedNoticeBody);
  assert.equal(w.GW_SPEED_READER.readNotice(w.document).body,route.expectedNoticeBody);
  await press(q('.gw-ntpc-post'));
  for(let n=0;n<280&&!route.focused.length;n++)await delay(25);
  assert.equal(messages.find(m=>m.type==='NTPC_FILL').notice.body,route.expectedNoticeBody);
  assert.equal(messages.filter(m=>m.type==='NTPC_FILL').length,1);
  assert.equal(route.school.querySelector('#pt_acti1').checked,true);
  assert.equal(messages.some(m=>/^GW[SL]_START/.test(m.type)),false);
});

test('送校網自動略過純來函依據，保留報名、項次及原函，僅填未發布新稿',async t=>{
  const {w,at,q,press,route,messages}=await fixture(t,'post');
  const first=at('.ContentEditor .item-1');
  const original='依據示範局115年12月1日示範字第1159900001號函辦理。';
  first.nextElementSibling.dataset.before='三、';
  first.dataset.before='二、';
  first.insertAdjacentHTML('beforebegin','<li class="item-1" data-before="一、">'+original+'</li>');
  const clean=w.GW_NOTICE.publicBody;
  for(const raw of [original,original.replace('辦理。','辦理，請報名。')+'\n測試',original.replace('示範局','限閱')+'\n測試','請聯絡 09XX-XXX-XXX\n測試'])
    assert.equal(clean(raw),raw);
  await press(q('.gw-ntpc-post'));
  for(let n=0;n<90&&!route.focused.length;n++)await delay(25);
  assert.deepEqual(route.focused,[[3,{active:true}]],messages.map(m=>m.type).join(','));
  assert.equal(messages.find(m=>m.type==='NTPC_FILL').notice.body,'一、請於116年1月4日前報名。\n二、第二項示範。');
  assert.equal(first.previousElementSibling.textContent,original);
  assert.equal(route.school.querySelector('#pt_acti1').checked,true);
  assert.equal(messages.filter(m=>m.type==='NTPC_FILL').length,1);
});

const reportCases=['新分頁','漏建頁事件新分頁','頁內錨點新分頁','報表重繪新分頁','重繪內容變更','沿用舊窗','報表換案','同文號重載','分頁跳轉','釘選','拒絕關窗','不同來源'].map(s=>'單獨歷程關窗'+s);
const releaseMailCases=['乾淨','原稿','改擬辦','改信件'].map(label=>'單獨歷程Gmail收尾'+label+'清單');
const filterCases=['單獨歷程Gmail會畢回流分頁篩選清單','單獨歷程Gmail會畢回流分頁篩選歷程沿用清單',
  ...['承辦','會辦','核判','延遲','歷程變更','換文','多控制項','額外意見'].map(name=>'單獨歷程會畢回流分頁篩選'+name)];
const returnedMailCases=[...filterCases,'單獨歷程Gmail會畢回流','單獨歷程Gmail會畢回流多一筆','單獨歷程Gmail會畢回流末兩關空白',
  '單獨歷程會畢回流末兩關空白','單獨歷程會畢回流多一筆'];
const warnOnlyCases=['已決通知意見差異','已決通知重存意見差異','單獨歷程Gmail意見差異清單','單獨歷程Gmail已決意見差異清單','單獨歷程Gmail未送歷程變更意見差異清單',
  '單獨歷程Gmail會畢回流多一筆','單獨歷程Gmail會畢回流分頁篩選額外意見清單'];
// 「漏頁」只模擬頁尾文字不符。PDF 實際缺頁另由 ntpc-stage11-local-files 測試。
const reportVariants=['單獨歷程Gmail錯誤文號','單獨歷程Gmail錯誤主旨','單獨歷程Gmail漏頁','單獨歷程Gmail缺關卡'];
for(const scenario of ['單獨歷程Gmail已決文號暫空清單','單獨歷程Gmail已決接手斷線清單','單獨歷程Gmail流水號後再存檔清單','單獨歷程Gmail流水號沿用','單獨歷程Gmail無標題補件','單獨歷程Gmail附件欄補件','單獨歷程Gmail說明命名補件','單獨歷程Gmail流水號補件','單獨歷程Gmail後再存檔清單',...reportCases,'單獨歷程Gmail未送歷程變更附檔失敗',...reportVariants,...warnOnlyCases.filter(s=>!returnedMailCases.includes(s)),...returnedMailCases,...releaseMailCases,'承辦列重存未送沿用','承辦列重存缺附件','承辦列重存決行更新','承辦列重存決行沿用','承辦列重存未送更動','單獨歷程Gmail已決同分鐘清單','單獨歷程Gmail未送歷程沿用清單','單獨歷程Gmail未送歷程變更清單','單獨歷程Gmail已決歷程沿用清單','單獨歷程Gmail已決資料更新清單','單獨歷程Gmail清單','單獨歷程Gmail延遲清單','單獨歷程Gmail子框載入清單','單獨歷程Gmail手冊清單','單獨歷程Gmail重複清單','單獨歷程Gmail已開清單','單獨歷程Gmail保留清單','單獨歷程Gmail沿用','單獨歷程Gmail補件','單獨歷程Gmail異案','單獨歷程外置未送延後表單','單獨歷程外置未送延後事件','單獨歷程外置未送有變動','承辦列外置未送延後表單','承辦列外置未送延後事件','承辦列未送取檔校時','承辦列未送報表校時','承辦列未送兩段校時','承辦列未送取檔改稿','承辦列未送取檔換人','承辦列未送取檔舊時','承辦列未送取檔未來','承辦列未送取檔轉送','承辦列已送取檔校時','已決通知','已決通知切走','已決通知先存檔','已決通知歷程缺漏','已決通知延後顯示','已決通知換案','已決通知連按','已決通知取消附件','承辦列外置同源舊表','承辦列外置無來源舊表','承辦列外置混合舊表','雙新報表','新舊時間不明','同源雙新報表','承辦列外站無流程','承辦列外站歷程未齊','承辦列外站PDF','承辦列外站一般轉寄','承辦列外站取消','承辦列外站未授權','承辦列外站舊連結','承辦列外站假檔','承辦列外站部分','承辦列外站轉址','承辦列外站截斷','承辦列外站無附件','承辦列外站多件','承辦列外置未送','承辦列外置未送舊表','承辦列外置未送無列印','承辦列外置未送有變動','承辦列少空白關卡','承辦列送出不符','承辦列一般轉寄','承辦列外置匯出框','承辦列外置框先收合','承辦列外置框編號錯誤','承辦列外置框第二表單','承辦列過期','承辦列附件換檔','承辦列沿用草稿','承辦列取消附件','承辦列意見變動','承辦列三類檔案','承辦列歷程缺漏','承辦列補存歷程','完整','職稱分欄','職稱不符','新視窗缺來源','多個來源不明報表','意見缺漏','非 PDF','錯誤匯出站台','切換案件','草稿先存完整','草稿先存多附件','草稿先存同窗','草稿先存切走','草稿先存後取消','草稿先存前取消','草稿先存無附件','草稿先存過期','草稿先存異動','草稿先存換檔','草稿先存失效','草稿先存缺歷程','草稿分開補歷程','草稿直接補歷程','草稿成功','草稿先轉寄','草稿先轉寄無附件','草稿改收件人','草稿異案','草稿錯誤大小','草稿失效原函','草稿缺歷程','草稿無附件','單獨歷程Gmail重畫換連結清單','單獨歷程Gmail重畫換連結補件'])test('原函及歷程自動取得，背景核對後同案保存 · '+scenario,async t=>{
  const notify=scenario.startsWith('已決通知') || scenario.includes('Gmail已決');
  const {w,at,press,route,$,messages,q,call,unit,field}=await fixture(t,notify?'approvalMail':'mail');
  route.reuseWindow=scenario.endsWith('沿用舊窗');
  if(/(?:同源|無來源|混合)舊表$/.test(scenario))route.previousReports=[{id:4},{id:5}];
  route.missingCreated=scenario.endsWith('漏建頁事件新分頁');
  route.closeDenied=scenario.endsWith('拒絕關窗');
  const originalSend=w.chrome.runtime.sendMessage;
  let reportDoc;
  w.chrome.runtime.sendMessage=async m=>{
    if(m.type==='NTPC_HISTORY_COMPLETE'){
      if(scenario.endsWith('報表換案'))reportDoc.querySelector('.crystalstyle div').textContent='1159900002';
      if(scenario.endsWith('頁內錨點新分頁'))route.crystal.url+='#export';
      if(scenario.endsWith('同文號重載'))reportDoc.defaultView.dispatchEvent(new reportDoc.defaultView.Event('pagehide'));
      if(/同文號重載|報表重繪新分頁|重繪內容變更/.test(scenario)){
        const sheet=reportDoc.querySelector('.crystalstyle');
        const next=sheet.cloneNode(true);
        if(scenario.endsWith('重繪內容變更'))next.append('不同受文頁');
        sheet.replaceWith(next);
      }
      if(scenario.endsWith('分頁跳轉'))route.crystal.pendingUrl='https://example.invalid/';
      if(scenario.endsWith('釘選'))route.crystal.pinned=true;
      if(scenario.endsWith('不同來源'))route.crystal.openerTabId=7;
    }
    return originalSend(m);
  };
  t.after(()=>{
    if(route.closedReports.length)assert.deepEqual(route.closedReports,[route.crystal.id]);
    if(['同源雙新報表','承辦列三類檔案','承辦列外置同源舊表','承辦列外置無來源舊表','承辦列外置混合舊表','承辦列重存決行更新','承辦列歷程缺漏','承辦列少空白關卡','已決通知歷程缺漏','已決通知','草稿先存同窗'].includes(scenario))
      assert.deepEqual(route.closedReports,[route.crystal.id],scenario);
    if(['承辦列重存未送更動','承辦列重存未送沿用','多個來源不明報表','雙新報表','新舊時間不明'].includes(scenario))
      assert.deepEqual(route.closedReports,[],scenario);
  });
  const localAdapter=!scenario.startsWith('單獨歷程') &&
    (!/^(已決通知|承辦列)/.test(scenario) || /^(已決通知取消附件|承辦列(外站|補存歷程|一般轉寄|過期|附件換檔|沿用草稿|取消附件|意見變動))/.test(scenario));
  if(localAdapter)localMailOnly(w);
  const fromList=notify && !scenario.includes('Gmail') || scenario.startsWith('承辦列');
  Object.assign(w,{TextDecoder,TextEncoder,ReadableStream,structuredClone});
  Object.defineProperty(w.crypto,'subtle',{value:require('node:crypto').webcrypto.subtle});
  const role=scenario==='職稱不符'?'其他組長-':['職稱分欄','新視窗缺來源'].includes(scenario)?'教學組長-':'';
  const rows=[[role+'虛構承辦','22','擬依規定辦理。'],['虛構主管','24','如擬。']];
  const byTag=filterCases.includes(scenario);
  const twoBlank=scenario.endsWith('末兩關空白') || byTag;
  if(twoBlank)rows.splice(1,0,['虛構會辦','23','已會辦。']);
  w.document.body.insertAdjacentHTML('afterbegin','<ul class="nav-list">'+
    '<li id="fileMenu"><a id="navtop-dropdownmenulink">檔案處理</a><ul class="dropdown-menu nav-sub">'+
    '<li class="nav-item"><a>匯出PDF</a></li></ul></li>'+
    '<li id="printMenu"><a id="navtop-dropdownmenulink">列印</a>'+
    '<ul class="dropdown-menu nav-sub"><li class="nav-item"><a>簽辦歷程表</a></li></ul></li></ul>'+
    '<aside class="aside-mod comment-list active"><div class="aside-mod-content"><ul class="comment-list-group">'+
    rows.map(([a,min,op])=>'<li class="comment-list-item"><div class="commtent-list-item-head"><div class="comment-info">'+
      '<span class="author">'+a+'</span><span class="date">115/12/01 10:'+min+'</span></div></div>'+
      '<div class="commtent-list-item-body">'+op+'</div></li>').join('')+'</ul></div></aside>');
  at('#fileMenu .nav-item a').onclick=()=>route.download({filename:'115E0000001.pdf',url:'blob:https://doc2-4.ntpc.gov.tw/example'});
  const steps=[];
  const eml=scenario.startsWith('草稿');
  const attach=!scenario.endsWith('無附件');
  const focusMode=scenario==='草稿先存完整'?'新窗':scenario==='草稿先存同窗'?'同窗':scenario==='草稿先存切走'?'切走':'';
  if(focusMode)route.focusTest(focusMode);
  const priorForward=scenario.startsWith('草稿先轉寄');
  const validDraft=priorForward || ['草稿改收件人','草稿成功','草稿無附件','草稿異案','草稿缺歷程'].includes(scenario);
  let original,extra,second;
  if(eml||fromList||scenario.startsWith('單獨歷程')){
    w.eval(read('demo-pdf.js').replace('示範校園閱讀研習',scenario==='草稿異案'?'其他示範公文':'示範教師研習'));
    original=w.GW_DEMO_PDF('main');extra=w.GW_DEMO_PDF('attachment');
    const blob='blob:https://doc2-4.ntpc.gov.tw/'+randomUUID();
    if(attach)w.document.body.insertAdjacentHTML('afterbegin','<div class="doc-item-info u-scrollable"><ul class="doc-sub-list dropdown-menu">'+
      '<li class="doc-sub-list-item"><span class="doc-sub-list-content"><span class="doc-sub-list-label">來文附件</span>'+
      '<a download href="/SPEED30/EditorFileIO/Download/sample?docNumber=1159900001&fileName=測試附件.pdf">附件</a></span>'+
      '<div class="doc-sub-list-btn-list"><button type="button" class="icon-download">下載</button></div></li></ul></div>');
    if(scenario==='草稿先存多附件'){
      const row=at('.doc-sub-list-item').cloneNode(true);
      const link=row.querySelector('a');
      link.textContent='附件二';
      link.href='/SPEED30/EditorFileIO/Download/second?docNumber=1159900001&fileName=補充說明.pdf';
      at('.doc-sub-list').append(row);
      second=Buffer.concat([Buffer.from(extra),Buffer.from('\n')]);
    }
    route.suffix=true;
    at('#fileMenu .nav-item a').onclick=()=>route.download({filename:'115E0000001.pdf',url:blob,fileSize:original.length+(scenario==='草稿錯誤大小'?1:0)});
    w.fetch=async(url,opts)=>{
      if(url===blob){
        if(['草稿失效原函','草稿先存失效'].includes(scenario))throw Error('revoked');
        assert.equal(opts.credentials,'omit');return new Response(original);
      }
      if(second && new URL(url).pathname.endsWith('/second'))return new Response(second);
      assert.equal(new URL(url).pathname,'/SPEED30/EditorFileIO/Download/sample');
      return new Response(extra);
    };
  }
  speedFlowFixture(w,scenario);
  const clicks=[],home=scenario.endsWith('會辦')?1:scenario.endsWith('核判')?2:0;
  if(byTag){
    const list=at('.comment-list-group'),records=[...list.children];
    list.insertAdjacentHTML('beforebegin','<div class="comment-filter"><div class="tag comment-type-2">承辦</div>'+
      '<div class="tag comment-type-1">會辦</div><div class="tag comment-type-4">核判</div></div>');
    const tags=[...w.document.querySelectorAll('.comment-filter .tag')];
    const paint=i=>{
      tags.forEach((tag,k)=>tag.classList.toggle('active',k===i));
      const visible=[records.slice(0,1),records.slice(1),[]][i];
      visible.forEach(el=>el.classList.add('comment-type-'+[2,1,4][i]));
      list.replaceChildren(...visible);
    };
    paint(home);
    if(scenario.endsWith('多控制項'))tags[1].innerHTML='<button type="submit">會辦</button>';
    at('#fileMenu').insertAdjacentHTML('beforeend','<button type="button" class="tag comment-type-1">會辦</button>');
    at('#fileMenu button').onclick=()=>clicks.push('工具列');
    for(const [i,tag] of tags.entries())tag.onclick=()=>{
      clicks.push(i);
      if(scenario.endsWith('換文'))at('.desktop-title').textContent='公文文號：1159900002';
      if(scenario.endsWith('歷程變更'))at('.flow-list-group .author').textContent='示範異動';
      if(scenario.endsWith('延遲'))setTimeout(()=>paint(i),200);
      else paint(i);
    };
    if(scenario.includes('額外意見')){records[2].remove();records.pop();}
    t.after(()=>{
      assert.deepEqual(clicks,[],'匯出報表不變更使用者的篩選');
    });
  }
  const printed=speedTime(scenario.endsWith('舊表')?-5:0);
  const touch=()=>{at('.comment-list-group .date').textContent=printed.replace(' ','　');};
  if(/^承辦列(?:未送|已送)(取檔|兩段)/.test(scenario)){
    const send=w.chrome.runtime.sendMessage;
    w.chrome.runtime.sendMessage=async msg=>{
      const answer=await send(msg);
      if(msg.type==='GWL_FILE_RECEIPT'){
        touch();
        if(scenario.endsWith('改稿'))at('.commtent-list-item-body').textContent='已改為其他意見。';
        if(scenario.endsWith('換人'))at('.comment-list-group .author').textContent='其他示範職務';
        if(scenario.endsWith('舊時'))at('.comment-list-group .date').textContent=speedTime(-15);
        if(scenario.endsWith('未來'))at('.comment-list-group .date').textContent=speedTime(60);
        if(scenario.endsWith('轉送'))at('.flow-list-group .date:last-child').textContent='送出時間：'+printed;
      }
      return answer;
    };
  }
  const warning=(warnOnlyCases.includes(scenario)&&!scenario.endsWith('多一筆')) || /Gmail(未送歷程變更清單|錯誤主旨|漏頁)$/.test(scenario);
  if(scenario.endsWith('缺關卡') || scenario==='已決通知歷程缺漏')at('.flow-list-group').lastElementChild.remove();
  const file=syntheticReport(w,scenario.endsWith('錯誤文號')?{no:'1159900002',opinion:'不一致'}:
    scenario.endsWith('錯誤主旨')?{title:'另一份示範',opinion:'不一致'}:
    scenario.endsWith('漏頁')?{pages:'頁次：第1頁/共2頁',opinion:'不一致'}:
    returnedMailCases.includes(scenario)?{returned:true,extra:scenario.endsWith('多一筆'),twoBlank,print:twoBlank?printed:''}:
    scenario.includes('未送')?{pending:printed,print:scenario.endsWith('無列印')?'':printed,opinion:warning?'最新意見':undefined}:
    warning?{opinion:'最新意見'}:
    ['意見缺漏','草稿缺歷程','草稿先存缺歷程','已決通知歷程缺漏','承辦列歷程缺漏','承辦列外站歷程未齊'].includes(scenario)?{opinion:'節錄'}:{});
  const pdf=Buffer.from(await file.arrayBuffer());
  const partial=scenario==='承辦列補存歷程'?Buffer.from(await syntheticReport(w,{opinion:'節錄'}).arrayBuffer()):null;
  w.GW_NTPC_HISTORY={...w.GW_NTPC_HISTORY,render:async()=>true};
  at('#printMenu .nav-item a').onclick=()=>{
    const p=route.openReport(`<form id="Form1" method="post">
      <div class="crystalstyle"><div>示範學校簽辦歷程表</div>
      <div style="top:96px;left:104px">1159900001</div><div style="top:96px;left:4px">公文文號：</div></div>
      <table id="crvPHBM_toptoolbar_export" title="匯出這份報表"></table>
      <div hidden id="dialog"><div id="dynamic_dialog_combo" class="icontext">Crystal Reports (RPT)</div>
      <table hidden><tr><td class="menuTextPart"><span id="random_dialog_combo_it_1">PDF</span></td></tr></table>
      <input type="radio" name="page" id="check_example_dialog_allRadio" value="all">
      <input type="radio" name="page" id="check_example_dialog_rangeRadio" value="range" checked>
      <a id="theBttn_example_dialog_submitBtn" class="wizbutton">匯出</a></div></form>`);
    reportDoc=p.document;
    if(scenario.endsWith('報表校時') || scenario.endsWith('兩段校時'))touch();
    if(focusMode)route.crystal.windowId=focusMode==='同窗'?31:32;
    if(fromList || ['新視窗缺來源','多個來源不明報表'].includes(scenario))delete route.crystal.openerTabId;
    if(scenario.endsWith('同源舊表')||scenario.endsWith('無來源舊表')||scenario.endsWith('混合舊表')){
      const same=scenario.endsWith('同源舊表');
      if(same)route.crystal.openerTabId=2;
      route.reports=[route.extraReport(Date.now()-120000,same?2:null),route.crystal,route.extraReport(Date.now()-89000,same?2:null)];
      if(scenario.endsWith('混合舊表'))route.reports.unshift(route.extraReport(Date.now(),17));
    }
    if(['雙新報表','同源雙新報表','新舊時間不明'].includes(scenario)){
      if(!scenario.startsWith('同源'))delete route.crystal.openerTabId;
      route.reports=[route.crystal,route.extraReport(scenario==='新舊時間不明'?NaN:Date.now(),route.crystal.openerTabId??null)];
    }
    if(scenario==='多個來源不明報表')route.reports=[route.crystal,{...route.crystal,id:5}];
    const get=s=>p.document.querySelector(s);
    Object.defineProperty(w.document,'hidden',{value:true,configurable:true});
    const detached=scenario.includes('外置');
    if(detached){
      const key='bobjid_24680_dialog';
      const dialog=get('#dialog');
      const wrapper=p.document.createElement('table');
      wrapper.id=key;
      wrapper.innerHTML='<tbody><tr><td class="dialogbox"><div id="div_dialog_'+key+'"><table class="dialogzone"><tbody><tr><td></td></tr></tbody></table></div></td></tr></tbody>';
      p.document.body.append(wrapper);
      wrapper.querySelector('table.dialogzone td').append(dialog);
      get('.icontext').id='IconImg_Txt_iconMenu_icon_'+key+'_combo';
      get('input[value=all]').id='check_'+key+'_allRadio';
      get('input[value=range]').id='check_'+key+'_rangeRadio';
      get('a').id='theBttn'+(scenario.endsWith('編號錯誤')?'bobjid_789_dialog':key)+'_submitBtn';
      get('form').insertAdjacentHTML('beforeend','<input type="hidden" name="page" value="">');
      if(scenario.endsWith('第二表單'))p.document.body.append(p.document.createElement('form'));
    }
    if(scenario==='錯誤匯出站台')get('form').action='https://invalid.example/';
    get('table').onclick=()=>{steps.push('匯出設定');get('#dialog').hidden=false;};
    get('.icontext').onclick=()=>get('#dialog table').hidden=false;
    get('span').onclick=()=>{steps.push('PDF');get('.icontext').textContent='PDF';};
    get('a').onclick=()=>{
      steps.push('匯出');
      if(detached){
        get('form input[name=page]').value=get('#dialog input:checked').value;
        if(scenario.endsWith('先收合'))get('#dialog').hidden=true;
      }
      if(scenario.endsWith('延後表單'))p.setTimeout(()=>get('form').submit(),45);
      else if(scenario.endsWith('延後事件'))p.setTimeout(()=>get('form').dispatchEvent(new p.Event('submit',{cancelable:true})),45);
      else get('form').submit();
    };
    p.fetch=async(url,opts)=>{
      steps.push(opts.body.get('page'));
      assert.equal(url,route.crystal.url);assert.equal(opts.method,'POST');
      if(scenario==='切換案件')at('.desktop-title').textContent='公文文號：1159900002';
      if(scenario.endsWith('外置未送有變動'))at('.flow-list-group .date:last-child').textContent='送出時間：'+speedTime();
      if(scenario==='草稿改收件人')$('.recipient').value='changed@example.invalid';
      return new Response(scenario==='非 PDF'?'登入頁':partial && steps.length===4?partial:pdf);
    };
  };
  const webCase=scenario.startsWith('承辦列外站');
  const noFlow=scenario.endsWith('無流程');
  if(noFlow){at('.aside-mod.flow-list').remove();at('.aside-mod.comment-list').remove();}
  const calls=[],publicUrl='https://example.edu.tw/files/guide.pdf';
  const otherUrl='https://example.gov.tw/files/notes.pdf';
  let publicPdf;
  if(webCase){
    publicPdf=Buffer.concat([Buffer.from(original),Buffer.from('\n')]);
    at('.ContentEditor .item-1').innerHTML='活動簡章請至網站下載 <a href="'+publicUrl+'">下載檔案</a>。';
    if(scenario.endsWith('部分'))at('.ContentEditor .item-1:last-child').textContent='另一份附件請至網站下載 https://example.edu.tw/portal。';
    if(scenario.endsWith('多件'))at('.ContentEditor .item-1:last-child').textContent='附件另行下載 '+otherUrl+'。';
    route.allowPublicRead(async(url,options)=>{
      calls.push({url,...options});
      if(scenario.endsWith('未授權'))throw new TypeError('Cross-origin read denied');
      let data=url===otherUrl?Buffer.concat([Buffer.from(extra),Buffer.from('\n')]):publicPdf;
      if(scenario.endsWith('假檔'))data=Buffer.from('<html>login</html>');
      const headers={'content-type':'application/pdf','content-length':String(data.length+19)};
      if(scenario.endsWith('截斷') && options.method==='GET')data=data.subarray(0,data.length-9);
      const response=new Response(options.method==='HEAD'?null:data,{headers});
      Object.defineProperty(response,'url',{value:url});
      if(scenario.endsWith('轉址'))Object.defineProperty(response,'type',{value:'opaqueredirect'});
      return response;
    });
  }
  if(notify && !scenario.includes('Gmail')){
    route.focusTest(scenario.endsWith('切走')?'切走':'新窗');
    assert.equal(q('.gw-ntpc-approval,.gw-mail-group'),null);
    const button=q('.gw-ntpc-save');
    if(scenario==='已決通知重存意見差異'){
      const send=w.chrome.runtime.sendMessage;
      w.chrome.runtime.sendMessage=async m=>m.type==='CH_CASE_FILES'?
        {ok:true,files:[original,extra].map(bytes=>({b64:Buffer.from(bytes).toString('base64')}))}:send(m);
    }
    const show=()=>{
      Object.defineProperty(w.document,'hidden',{value:false,configurable:true});
      w.document.dispatchEvent(new w.Event('visibilitychange'));
    };
    route.focused.push=()=>{
      if(scenario.endsWith('換案'))at('.desktop-title').textContent='公文文號：1159900002';
      if(scenario.endsWith('延後顯示'))setTimeout(show,90);else show();
    };

    if(scenario.endsWith('連按')){
      // 存檔按鈕第二次按是取消，不可進入補檔或郵件流程。
      await Promise.all([press(button),press(button)]);
      assert.equal(messages.filter(m=>m.type==='GWL_FILES').length,1);
      assert.equal(messages.some(m=>m.type==='CH_GMAIL_DRAFT' || m.type==='NTPC_EXPORT'),false);
      return;
    }
    await press(button);
    // 儲存後仍可從既有轉寄與日曆工具開啟本機面板。清單不再自動跳兩個視窗。
    assert.equal(messages.some(m=>m.type==='NTPC_CONTINUE_MAIL' || m.type==='CH_GMAIL_DRAFT'),false);
    if(warning){
      const result=messages.find(m=>m.type==='GWL_FILE_DONE');
      assert.equal(result?.ok,true,result?.message);
      assert.match(result.message,/簽核意見有差異/);
      assert.equal(route.names.length,scenario.includes('重存')?1:3);
      assert.ok(route.names.at(-1).endsWith('/簽辦歷程表_決行.pdf'));
      assert.equal(messages.find(m=>m.type==='NTPC_MAIL_BYTES' && m.name.endsWith('_決行.pdf')).b64,pdf.toString('base64'));
      assert.deepEqual(route.closedReports,[route.crystal.id]);
      return;
    }
    if(!scenario.endsWith('切走')){
      q('.gw-ntpc-more').open=true;
      await press(q('.gw-ntpc-more .gw-ntpc-mail'));
    }
    const log=type=>messages.filter(m=>m.type===type);
    const details=q('.gw-ntpc-save-note').textContent;
    assert.equal(log('GWL_FILES').length,1,details);
    assert.equal(log('GWL_FILES')[0].role,'DeciWaitFill');
    assert.equal(log('NTPC_EXPORT')[0].decided,true);
    assert.ok(route.names.some(name=>name.endsWith('/簽辦歷程表_決行.pdf')));
    assert.equal(log('NTPC_CRYSTAL_EXPORT').length,1,details);
    assert.equal(log('NTPC_CONTINUE_MAIL').length,0,details);
    if(scenario.endsWith('切走')){
      assert.equal(log('NTPC_OPEN_MAIL').length,0);
      assert.equal(log('NTPC_SHOW_MAIL').length,0);
      assert.equal(route.names.length,3);
      assert.equal($('.mail'),null);
      return;
    }
    assert.equal(route.eml,undefined);
    assert.equal(q('.gw-ntpc-archive-dialog'),null);
    assert.equal(messages.some(m=>m.type.startsWith('GWS_')||m.type==='NTPC_FILL'||m.type==='GWL_START'),false);
    if(scenario.endsWith('換案')){
      assert.equal($('.mail'),null);assert.ok(log('NTPC_OPEN_MAIL').length);return;
    }
    assert.ok($('.mail')?.open,details);
    if(!localAdapter){
      assert.ok($('.mail-gmail'));
      assert.ok($('.mail-history-only') && !$('.mail-history-only').hidden);
      assert.equal($('.mail-summary').querySelectorAll('li').length,3);
      for(const sel of ['.mail-save','.mail-approval','.mail-choice','.mail-eml','.mail-forward','.gmail','.mailto'])
        assert.equal($(sel),null,sel);
      assert.equal(route.names.length,3);
      assert.equal(log('CH_GMAIL_DRAFT').length,0);
      return;
    }
    assert.equal($('.mail-save').hidden,true,details);
    assert.equal(route.names.length,3);
    assert.equal($('.mail-approval').hidden,true);
    $('.recipient').value='demo@example.invalid';
    const omit=scenario.endsWith('取消附件');
    if(omit)$('.mail-picks').querySelectorAll('.mail-choice')[1].checked=false;
    await press('.mail-eml');
    assert.ok(route.eml,$('.feedback').textContent);
    const parts=route.eml.split('Content-Disposition: attachment;').slice(1);
    const wanted=omit?[original,pdf]:[original,pdf,extra];
    assert.equal(parts.length,wanted.length);
    for(const [i,part] of parts.entries()){
      const data=part.split('\r\n\r\n')[1].split('\r\n--')[0];
      assert.ok(Buffer.from(data,'base64').equals(Buffer.from(wanted[i])));
    }
    assert.equal(route.names.length,4);
    return;
  }
  if(scenario.startsWith('承辦列重存')){
    const prior=scenario.endsWith('更動')?Buffer.from(await syntheticReport(w,{opinion:'舊稿'}).arrayBuffer()):pdf;
    const send=w.chrome.runtime.sendMessage,missing=scenario.endsWith('缺附件');
    const file=data=>({b64:Buffer.from(data).toString('base64')});
    if(scenario.includes('決行'))at('.comment-list-group > li:last-child').classList.add('comment-type-4');
    let reads=0;
    w.chrome.runtime.sendMessage=async m=>{
      if(m.type==='CH_CASE_FILES')return {ok:true,files:[file(original),++reads===1&&missing?null:file(extra)],
        history:{lastModified:Date.now(),decided:scenario.endsWith('決行沿用'),...file(prior)}};
      return send(m);
    };
    await press(q('.gw-ntpc-save'));
    const end=messages.find(m=>m.type==='GWL_FILE_DONE');
    assert.ok(end?.ok,JSON.stringify(end));
    assert.equal(reads,missing?2:1);
    assert.equal(route.names.length,missing||scenario.endsWith('更新')?1:0,end.message);
    if(missing)assert.match(route.names[0],/附件/);
    if(scenario.endsWith('更新'))assert.ok(route.names[0].endsWith('簽辦歷程表_決行.pdf'));
    assert.match(end.message,missing?/補存 1 件/:/補存 0 件/);
    assert.equal(messages.some(m=>['CH_GMAIL_DRAFT','NTPC_MAIL_PDF','GWL_FILE_PLAN'].includes(m.type)),false);
    return;
  }
  if(fromList){
    await press(q('.gw-ntpc-save'));

    const end=messages.find(m=>m.type==='GWL_FILE_DONE');
    assert.equal(end?.ok,true,messages.map(m=>m.type).join(','));
    assert.deepEqual(steps,['匯出設定','PDF','匯出','all'],end.message);
    if(webCase){
      const multiple=scenario.endsWith('多件'),fallback=scenario.endsWith('未授權');
      const bad=['假檔'].some(s=>scenario.endsWith(s));
      assert.equal(calls.length,multiple?4:fallback||scenario.endsWith('轉址')?1:2,end.message);
      for(const opt of calls){
        assert.ok([publicUrl,otherUrl].includes(opt.url));
        assert.equal(opt.mode,'cors');assert.equal(opt.credentials,'omit');assert.equal(opt.referrerPolicy,'no-referrer');
        assert.equal(opt.redirect,'follow');assert.equal(opt.cache,'no-store');assert.equal(opt.headers,undefined);
      }
      assert.equal(route.publicCalls.length,fallback||scenario.endsWith('轉址')?1:0);
      const externalCount=multiple?2:bad?0:1;
      assert.equal(route.names.filter(n=>n.includes('/外站_')).length,externalCount,end.message);
      assert.match(end.message,/簽辦歷程 PDF 1 件/);
      assert.ok(end.message.includes('已存 '+externalCount+' 件'),end.message);
      assert.equal(new Set(route.names.map(n=>n.split('/').slice(0,-1).join('/'))).size,1);
      assert.ok(!JSON.stringify(end).includes('example.edu.tw'));
      Object.defineProperty(w.document,'hidden',{value:false,configurable:true});
      press('.fab-sign');press('.ntpc-email');
      $('.recipient').value='test@example.invalid';
      const choices=[...$('.mail-picks').querySelectorAll('.mail-choice')];
      const initial=messages.length;
      if(bad||fallback||scenario.endsWith('轉址')){
        assert.equal(choices.length,attach?2:1);
        await press('.mail-eml');
        assert.equal(route.eml,undefined);
        assert.equal(messages.slice(initial).filter(m=>m.type==='NTPC_MAIL_PLAN').length,0);
        return;
      }
      assert.equal(choices.length,1+Number(attach)+externalCount,$('.mail-picks').textContent);
      assert.ok($('.mail-picks').textContent.includes('外站_guide.pdf'));
      assert.equal(choices.at(-1).checked,true);
      if(scenario.endsWith('取消'))choices.at(-1).checked=false;
      if(scenario.endsWith('舊連結'))at('.ContentEditor .item-1 a').href=otherUrl;
      if(noFlow||scenario.endsWith('歷程未齊'))assert.equal($('.mail-approval').hidden,true);
      const general=noFlow||scenario.endsWith('一般轉寄')||scenario.endsWith('歷程未齊');
      const before=calls.length;
      await press(general?'.mail-forward':'.mail-eml');
      assert.equal(calls.length,before);
      assert.equal(messages.filter(m=>m.type==='NTPC_CRYSTAL_EXPORT').length,1);
      assert.equal(messages.filter(m=>m.type==='GWL_FILE_RECEIPT').length,1);
      assert.ok(!messages.some(m=>m.type.startsWith('GWS_')||['GWL_START','NTPC_FILL'].includes(m.type)));
      assert.ok(route.eml,$('.feedback').textContent);
      const parts=route.eml.split('Content-Disposition: attachment;').slice(1);
      const wanted=[...(general?[]:[original,pdf]),...(attach?[extra]:[]),...(scenario.endsWith('取消')?[]:[scenario.endsWith('截斷')?publicPdf.subarray(0,publicPdf.length-9):publicPdf]),
        ...(multiple?[Buffer.concat([Buffer.from(extra),Buffer.from('\n')])]:[])];
      assert.equal(parts.length,wanted.length);
      for(const [i,part] of parts.entries()){
        const data=part.split('\r\n\r\n')[1].split('\r\n--')[0];
        assert.ok(Buffer.from(data,'base64').equals(Buffer.from(wanted[i])));
      }
      return;
    }
    if(/(?:同源|無來源|混合)舊表$/.test(scenario))
      assert.equal(messages.some(m=>m.type==='NTPC_CRYSTAL_AGE'),false);
    assert.equal(route.names.length,3,end.message);
    assert.equal(new Set(route.names.map(n=>n.split('/').slice(0,-1).join('/'))).size,1);
    assert.equal(messages.filter(m=>m.type==='NTPC_CRYSTAL_EXPORT').length,1);
    assert.ok(!messages.some(m=>m.type.startsWith('GWS_')||['GWL_START','NTPC_MAIL_EML','NTPC_FILL'].includes(m.type)));
    assert.match(end.message,/簽辦歷程 PDF 1 件/);
    assert.match(route.names[2],/簽辦歷程表.*\.pdf$/);
    assert.equal(messages.find(m=>m.type==='NTPC_MAIL_BYTES').b64,(partial||pdf).toString('base64'));
    if(scenario==='承辦列補存歷程'){
      Object.defineProperty(w.document,'hidden',{value:false,configurable:true});
      press('.fab-sign');press('.ntpc-email');
      assert.equal($('.mail-save').hidden,true);
      assert.equal($('.mail-approval').hidden,true);
      const mark=messages.length;
      assert.equal($('.mail-eml').disabled,false,$('.feedback').textContent);
      assert.equal($('.mail-approval').hidden,true);
      $('.recipient').value='demo@example.invalid';
      await press('.mail-eml');
      assert.equal(messages.slice(mark).filter(m=>m.type==='NTPC_HISTORY_EXPORT').length,0);
      assert.equal(messages.slice(mark).filter(m=>m.type==='NTPC_MAIL_PDF'||m.type==='GWL_FILE_PLAN').length,0);
      assert.equal(messages.slice(mark).filter(m=>m.type==='NTPC_MAIL_EML').length,1,$('.feedback').textContent);
      const parts=route.eml.split('Content-Disposition: attachment;').slice(1);
      assert.equal(parts.length,3);
      for(const [i,expected] of [original,partial,extra].entries()){
        const data=parts[i].split('\r\n\r\n')[1].split('\r\n--')[0];
        assert.ok(Buffer.from(data,'base64').equals(Buffer.from(expected)));
      }
      assert.equal(route.names.length,4);
      return;
    }
    if(['承辦列一般轉寄','承辦列過期','承辦列附件換檔','承辦列沿用草稿','承辦列取消附件','承辦列意見變動'].includes(scenario)){

      Object.defineProperty(w.document,'hidden',{value:false,configurable:true});
      press('.fab-sign');press('.ntpc-email');
      assert.ok($('.mail-save').hidden,$('.mail-picks').textContent);
      $('.recipient').value='demo@example.invalid';
      const choices=[...$('.mail-picks').querySelectorAll('.mail-choice')];
      assert.equal(choices.length,2);
      assert.equal(choices[0].disabled,false);
      assert.equal(choices[0].checked,false);
      assert.equal(choices[1].disabled,false);
      if(scenario==='承辦列取消附件')choices[1].checked=false;
      if(scenario==='承辦列意見變動')at('.commtent-list-item-body').textContent='更新意見';
      if(scenario==='承辦列附件換檔')at('a[download]').setAttribute('href','/SPEED30/EditorFileIO/Download/replaced?docNumber=1159900001&fileName=測試附件.pdf');
      if(scenario==='承辦列過期')w.Date.now=()=>Date.now()+180000;
      const before=messages.length;
      const general=scenario==='承辦列一般轉寄';
      const btn=general?'.mail-forward':'.mail-eml';
      await Promise.all([press(btn),press(btn)]);
      assert.ok(!messages.slice(before).some(m=>['GWL_FILE_PLAN','NTPC_HISTORY_EXPORT','GWL_FILE_BYTES','NTPC_MAIL_PDF','NTPC_MAIL_BYTES'].includes(m.type)));
      assert.equal(messages.filter(m=>m.type==='NTPC_MAIL_EML').length,1,$('.feedback').textContent);
      {
        const parts=route.eml.split('Content-Disposition: attachment;').slice(1);
        assert.ok(route.names.at(-1).endsWith(general?'_一般轉寄.eml':'_核准通知.eml'));
        const wanted=general?[extra]:scenario==='承辦列取消附件'?[original,pdf]:[original,pdf,extra];
        assert.equal(parts.length,wanted.length);
        for(const [i,part] of parts.entries()){
          const data=part.split('\r\n\r\n')[1].split('\r\n--')[0];
          assert.equal(Buffer.from(data,'base64').equals(Buffer.from(wanted[i])),true);
        }
        assert.equal(route.names.length,4);
        assert.match($('.feedback').textContent,/未上傳或寄出/);
      }
    }
    return;
  }
  const renameCase=/^單獨歷程Gmail(附件欄|說明命名|流水號|無標題)(?:補件|沿用|後再存檔清單)$/.exec(scenario)?.[1];
  if(renameCase){
    const serial='1159900001_ATTACH1.pdf';
    const link=at('a[download]');
    link.href=link.href.replace(encodeURIComponent('測試附件.pdf'),serial);
    if(renameCase==='附件欄')at('.ContentEditor').insertAdjacentHTML('afterbegin','<div data-before="附件：">課程資訊（含交通）（'+serial+'）</div>');
    if(['附件欄','說明命名'].includes(renameCase))at('.ContentEditor .item-1').textContent='附件一：研習議程。';
    if(renameCase==='無標題')extra=new TextEncoder().encode('%PDF-1.7\n%%EOF');
  }
  const quickMail=scenario.startsWith('單獨歷程Gmail') && scenario.endsWith('清單');
  if(!quickMail || /已開清單|保留清單/.test(scenario)){press('.fab-sign');press('.ntpc-email');}
  if(scenario.startsWith('單獨歷程Gmail')){
    const send=w.chrome.runtime.sendMessage,missing=scenario.endsWith('補件'),wrong=scenario.endsWith('異案');
    const file=data=>({b64:Buffer.from(data).toString('base64')});
    const reuse=scenario.includes('歷程沿用'),interim=scenario.includes('未送歷程變更');
    const old=reuse||scenario.includes('同分鐘')?pdf:interim || scenario.includes('資料更新')?
      Buffer.from(await syntheticReport(w,{opinion:'舊稿'}).arrayBuffer()):null;
    const thenSave=scenario.endsWith('後再存檔清單');
    if(thenSave){
      route.settings.gwConfig={appendFileType:true,includeDocNoInMain:true};
      route.linkFolder(original);
    }
    let count=0,packet;
    w.chrome.runtime.sendMessage=async m=>{
      if(m.type==='NTPC_HISTORY_EXPORT' && scenario.endsWith('子框載入清單')){
        route.events.onUpdated.emit(2,{status:'loading'},{id:2,url:editor,status:'loading'});
        setTimeout(()=>route.events.onUpdated.emit(2,{status:'complete'},{id:2,url:editor,status:'complete'}),25);
      }
      if(thenSave && m.type==='CH_CASE_FILES')return send(m);
      if(m.type==='CH_CASE_FILES' && scenario.includes('重畫換連結')){
        assert.match($('.mail .gw-transfer-progress')?.textContent||'',/請稍候.*Gmail 草稿/);
        for(const selector of ['.desktop-title','.ContentEditor','.doc-sub-list-item']){
          const el=at(selector);el.replaceWith(el.cloneNode(true));
        }
        at('.ContentEditor').append('頁次 1');
        const link=at('a[download]');
        link.setAttribute('href',link.getAttribute('href')+'&v=2');
      }
      if(m.type==='CH_CASE_FILES')return {ok:true,files:[file(wrong?extra:original),++count===1&&missing?null:file(extra)],
        ...(old?{history:{name:'1159900001_簽辦歷程表.pdf',lastModified:Date.now(),decided:scenario.includes('已決歷程沿用'),...file(old)}}:{})};
      if(m.type==='CH_GMAIL_DRAFT'){
        packet=m;
        route.closedBeforeGmail=route.closedReports.length;
        return {ok:!scenario.endsWith('附檔失敗'),count:m.files.length};
      }
      return send(m);
    };
    if(quickMail){
      if(scenario==='單獨歷程Gmail意見差異清單')at('.ContentEditor .item-1').textContent=mailContact72;
      if(scenario.endsWith('延遲清單')){
        const title=at('.desktop-title'),body=at('.ContentEditor'),row=at('.doc-sub-list-item');
        title.textContent='讀取中';body.remove();row.remove();
        setTimeout(()=>{title.textContent='公文文號：1159900001';},160);
        setTimeout(()=>w.document.body.prepend(body),400);
        setTimeout(()=>at('.doc-sub-list').append(row),750);
      }
      if(scenario.endsWith('手冊清單'))at('.ContentEditor .item-1').textContent='網站操作問題，請自行下載並參閱「示範系統操作手冊」。';
      if(scenario.endsWith('重複清單'))route.tabs.push({...route.tabs[0],id:2});
      if(scenario.endsWith('保留清單'))$('.mail .body').value='編輯中，保留內容';
      const closing=releaseMailCases.includes(scenario);
      const originalUnit=unit.innerHTML;
      if(closing && !scenario.includes('原稿'))unit.innerHTML='<br>';
      if(scenario.endsWith('文號暫空清單'))route.beforeMail=()=>{
        const el=at('.desktop-title'),title=el.textContent;
        el.textContent='讀取中';
        setTimeout(()=>{el.textContent=title;},180);
      };
      if(scenario.endsWith('接手斷線清單'))route.beforeMail=()=>'reload';
      const pendingMail=press(q('.gw-ntpc-gmail'));
      assert.match(q('.gw-transfer-progress')?.textContent||'',/請稍候.*Gmail 草稿.*未切換/);
      await pendingMail;
      assert.equal(q('.gw-transfer-progress'),null);
      const state=q('.gw-ntpc-save-note').textContent;
      if(scenario.endsWith('保留清單')){
        assert.equal(packet,undefined);assert.equal(count,0);
        if(scenario.endsWith('保留清單')){
          assert.equal($('.mail .body').value,'編輯中，保留內容');assert.match(state,/保留/);
        }
        return;
      }
      assert.match(state,/Gmail 草稿已附 3 件/,state);
      assert.equal(state.includes('簽核意見有差異'),warning,state);
      assert.doesNotMatch(state,/最新意見|額外意見|虛構承辦/);
      assert.equal(messages.filter(m=>m.type==='NTPC_SHOW_GMAIL').length,1);
      if(closing){
        const nonce=messages.find(m=>m.type==='NTPC_SHOW_GMAIL').nonce;
        const release={type:'GWL_RELEASE_EDITOR',nonce,docNo:'1159900001',kind:'gmail'};
        const close=w.close;
        let calls=0;
        w.close=()=>{calls++;};
        try{
          if(scenario.includes('乾淨'))at('.ContentEditor .item-1').append('同案新增頁尾。');
          if(scenario.includes('改擬辦'))field.textContent='稍後修改';
          if(scenario.includes('改信件'))$('.mail .body').value='草稿修改中';
          assert.deepEqual(await call(2,{...release,nonce:randomUUID()}),{ok:false});
          assert.deepEqual(await call(2,{...release,docNo:'1159900002'}),{ok:false});
          assert.deepEqual(await call(2,release,{...background,tab:{id:2}}),{ok:false});
          assert.equal(calls,0);
          const eligible=scenario.includes('乾淨');
          assert.deepEqual(await call(2,release),{ok:eligible});
          assert.deepEqual(await call(2,release),{ok:false});
          assert.equal(calls,eligible?1:0);
        }finally{w.close=close;unit.innerHTML=originalUnit;}
      }
    }else await press('.mail-gmail');
    const note=$('.feedback').textContent;
    if(thenSave){
      assert.equal(packet.files.length,3);
      if(renameCase){
        assert.equal(packet.files[2].name,'示範教師研習實施計畫.pdf');
        assert.ok(route.names.some(n=>n.endsWith('/附件1.pdf')));
      }
      for(const [i,bytes] of [original,pdf,extra].entries())assert.equal(packet.files[i].b64,file(bytes).b64);
      await verifyNoSecondDownload({q,press,route,messages});
      return;
    }
    assert.equal(messages.some(m=>['NTPC_MAIL_PDF','NTPC_MAIL_EML','NTPC_FILL'].includes(m.type)),false);
    if(scenario.endsWith('錯誤文號')){
      assert.deepEqual(route.closedReports,[]);
      assert.equal(packet,undefined,note);
      assert.equal(route.names.length,0);
      assert.equal(messages.filter(m=>m.type==='NTPC_HISTORY_EXPORT').length,1);
      assert.match(note,/無法確認為同案簽辦歷程表/,note);
      return;
    }
    if(scenario.endsWith('附檔失敗')){
      assert.equal(route.closedBeforeGmail,0);
      assert.deepEqual(route.closedReports,[]);
      assert.match(note,/未能確認 Gmail/);
      return;
    }
    assert.equal(route.closedBeforeGmail,interim||reuse?0:1,scenario);
    assert.deepEqual(route.closedReports,reuse||interim?[]:[route.crystal.id],scenario);
    assert.equal(note.includes('簽核意見有差異'),warning,note);
    assert.equal(packet?.opinionWarning,warning?true:undefined,note);
    if(warning){
      assert.match(note,/寄出前請核對歷程 PDF/);
      assert.doesNotMatch(note,/虛構承辦|額外意見|115990|最新意見/);
      assert.doesNotMatch(JSON.stringify(packet.message),/簽核意見有差異|寄出前請核對|額外意見|最新意見/);
    }
    assert.equal(count,missing?2:1,note);
    assert.equal(route.names.length,(missing?1:0)+(reuse||interim?0:1),note);
    assert.equal(messages.filter(m=>m.type==='NTPC_HISTORY_EXPORT').length,reuse||interim?0:1);
    if(scenario.includes('Gmail已決'))assert.equal(messages.find(m=>m.type==='NTPC_SHOW_GMAIL').decided,true);
    if(reuse||interim)assert.match(note,/沿用/);
    assert.equal(packet?.files.length,3,note);
    if(!reuse && !interim)assert.equal($('.mail-folder').hidden,false);
    assert.equal($('.mail-more').open,false);
    assert.deepEqual(Array.from($('.mail-summary').querySelectorAll('li'),el=>el.textContent),Array.from(packet.files,f=>f.name));
    const expectedName=({附件欄:'課程資訊（含交通）.pdf',說明命名:'研習議程.pdf',流水號:'示範教師研習實施計畫.pdf',無標題:'附件1.pdf'})[renameCase]||'測試附件.pdf';
    assert.deepEqual(Array.from(packet.files,f=>f.name),['原函.pdf',notify?'簽辦歷程表_決行.pdf':'簽辦歷程表.pdf',expectedName]);
    if(renameCase && missing)assert.equal(route.names[0].split('/').pop(),renameCase==='流水號'?'附件1.pdf':expectedName);
    // 原函由同案資料夾提供，僅檢查 PDF 格式。手動替換成其他 PDF 時也會沿用。
    for(const [i,bytes] of [wrong?extra:original,interim?old:pdf,extra].entries())assert.equal(packet.files[i].b64,file(bytes).b64);
    assert.equal(packet.message.to,'');
    if(scenario==='單獨歷程Gmail意見差異清單'){
      assert.ok(packet.message.text.includes(mailContact72));
      assert.doesNotMatch(packet.message.text,/簽核意見|擬辦|遮蔽|聯絡資訊略/);
    }
    return;
  }
  if(scenario.startsWith('單獨歷程')){
    assert.equal($('.mail-picks'),null);
    const was=$('.mail-summary').textContent;
    const button=$('.mail-history-only');
    assert.equal(button.hidden,false);
    await Promise.all([press(button),press(button)]);
    if(reportCases.includes(scenario)){
      assert.deepEqual(route.closedReports,/新分頁|重繪內容變更/.test(scenario)?[route.crystal.id]:[]);
      assert.equal(route.names.length,1);
      assert.equal(messages.filter(m=>m.type==='NTPC_HISTORY_EXPORT').length,1);
      if(scenario.endsWith('新分頁')){
        const idx=type=>messages.findIndex(m=>m.type===type);
        assert.ok(idx('NTPC_HISTORY_WATCH')<idx('NTPC_HISTORY_EXPORT'));
        assert.ok(idx('NTPC_MAIL_DONE')<idx('NTPC_HISTORY_COMPLETE'));
        assert.ok(idx('NTPC_HISTORY_COMPLETE')<idx('NTPC_CRYSTAL_RELEASE'));
      }
    }
    assert.equal(messages.filter(m=>m.type==='NTPC_HISTORY_EXPORT').length,1);
    assert.equal(messages.some(m=>['GWL_FILE_PLAN','NTPC_MAIL_PDF','NTPC_MAIL_EML','NTPC_FILL'].includes(m.type)),false);
    assert.equal($('.mail-summary').textContent,was);
    assert.equal(messages.some(m=>m.type==='CH_GMAIL_DRAFT'),false);
    assert.equal(route.names.length,1,$('.feedback').textContent);
    assert.match(route.names[0],/簽辦歷程表\.pdf$/);
    assert.equal(messages.find(m=>m.type==='NTPC_MAIL_BYTES').b64,pdf.toString('base64'));
    assert.match($('.feedback').textContent,/自動核對並存入同案資料夾/);
    return;
  }
  if(scenario.startsWith('草稿先存')||scenario.endsWith('補歷程')){
    const choices=[...$('.mail-picks').querySelectorAll('.mail-choice')];
    const split=scenario.endsWith('補歷程');
    if(scenario.endsWith('前取消') || second)choices[1].checked=false;
    if(split)choices[0].checked=true;
    await press(split?'.mail-save':'.mail-approval');
    if(scenario==='草稿分開補歷程')await press('.mail-approval');
    Object.defineProperty(w.document,'hidden',{value:false,configurable:true});
    if(focusMode){
      assert.deepEqual(route.focused,focusMode==='切走'?[]:focusMode==='同窗'?[[2,{active:true}]]:[[31,{focused:true}]]);
      assert.equal(messages.filter(m=>m.type==='NTPC_MAIL_ACTIVE').length,1);
    }
    const direct=scenario==='草稿直接補歷程';
    const incomplete=scenario.endsWith('失效');

    assert.equal(route.eml,undefined);
    assert.equal(messages.filter(m=>m.type==='NTPC_HISTORY_EXPORT').length,direct?0:1);
    if(!incomplete){
      assert.equal($('.mail-eml').disabled,false,$('.feedback').textContent);
      assert.equal(choices[0].checked,true);
      if(attach)assert.equal(choices[1].checked,!second&&!scenario.endsWith('前取消'));
      if(second){
        assert.equal(choices[1].disabled,true);
        assert.equal(choices[2].disabled,false);
        assert.equal(choices[2].checked,true);
      }
      if(scenario.endsWith('後取消'))choices[1].checked=false;
    }
    if(scenario.endsWith('異動'))at('.commtent-list-item-body').textContent='意見已修改';
    if(scenario.endsWith('換檔'))at('a[download]').href='https://doc2-4.ntpc.gov.tw/SPEED30/EditorFileIO/Download/replaced';
    if(scenario.endsWith('過期'))w.Date.now=()=>Date.now()+180001;
    $('.recipient').value='teacher@example.invalid';
    $('.subject').value='虛構核准通知';
    const mark=messages.length;
    await Promise.all([press('.mail-eml'),press('.mail-eml')]);
    assert.equal(messages.filter(m=>m.type==='NTPC_MAIL_PDF').length,1);
    assert.equal(messages.filter(m=>m.type==='NTPC_HISTORY_EXPORT').length,1);
    assert.ok(!messages.slice(mark).some(m=>m.type==='NTPC_MAIL_BYTES' && !m.name.endsWith('_簽辦歷程表.pdf')));
    assert.equal(messages.filter(m=>m.type==='NTPC_MAIL_EML').length,incomplete?0:1,$('.feedback').textContent);
    if(incomplete)return;
    assert.match(route.eml,/To: teacher@example.invalid\r\n/);
    const wanted=attach&&!scenario.endsWith('取消')?[original,pdf,second||extra]:[original,pdf];
    const parts=route.eml.split('Content-Disposition: attachment;').slice(1);
    assert.equal(parts.length,wanted.length);
    for(const [i,part] of parts.entries()){
      const data=part.split('\r\n\r\n')[1].split('\r\n--')[0];
      assert.ok(Buffer.from(data,'base64').equals(Buffer.from(wanted[i])));
    }
    assert.match($('.feedback').textContent,/已附 .*未上傳或寄出/);
    assert.ok(!messages.some(m=>m.type==='NTPC_FILL'||m.type.startsWith('GWS_')));
    return;
  }
  if(eml){
    $('.recipient').value='teacher@example.invalid';
    if(priorForward){
      $('.mail-choice').checked=true;
      await press('.mail-forward');
      assert.ok(route.names.at(-1)?.endsWith('_一般轉寄.eml'),$('.feedback').textContent);
      assert.equal(messages.some(m=>m.type==='NTPC_HISTORY_EXPORT'),false);
      assert.equal(route.eml.split('Content-Disposition: attachment;').length-1,attach?2:1);
      route.eml=null;
    }
    await Promise.all([press('.mail-eml'),press('.mail-eml')]);
  }else await press('.mail-approval');
  const note=$('.feedback').textContent;
  if(['多個來源不明報表','雙新報表','新舊時間不明'].includes(scenario)){
    assert.deepEqual(steps,[]);assert.equal(route.names.length,1);
    assert.equal(messages.filter(m=>m.type==='NTPC_CRYSTAL_EXPORT').length,0);
    assert.match(note,/多個歷程視窗|多個報表/);return;
  }
  // 若表單指向外站，頁面端應在按下匯出前停止，不能等到擷取 POST 才拒絕。
  assert.deepEqual(steps,scenario==='錯誤匯出站台'?['匯出設定','PDF']:['匯出設定','PDF','匯出','all'],note);
  if(scenario==='錯誤匯出站台')assert.equal(messages.some(m=>m.type==='NTPC_MAIL_BYTES'),false);
  if(eml){
    assert.equal(!!route.eml,validDraft,scenario+' '+note);
    assert.equal(messages.filter(m=>m.type==='NTPC_MAIL_EML').length,priorForward?2:validDraft?1:0);
    assert.equal(messages.filter(m=>m.type==='NTPC_CRYSTAL_EXPORT').length,1);
    if(validDraft){
      assert.equal(route.names.length,priorForward?4:attach?4:3);
      assert.ok(route.names.at(-1).endsWith('_核准通知.eml'));
      assert.equal(messages.filter(m=>m.type==='NTPC_MAIL_PDF').length,1);
      assert.equal(new Set(route.names.map(n=>n.split('/').slice(0,-1).join('/'))).size,1);
      assert.match(route.eml,/^X-Unsent: 1\r\nMIME-Version: 1\r\nTo: teacher@example.invalid\r\n/);
      const attachments=route.eml.split('Content-Disposition: attachment;').slice(1);
      const wanted=attach?[original,pdf,extra]:[original,pdf];
      assert.equal(attachments.length,wanted.length);
      for(let i=0;i<wanted.length;i++){
        const data=attachments[i].split('\r\n\r\n')[1].split('\r\n--')[0];
        assert.equal(Buffer.from(data,'base64').equals(Buffer.from(wanted[i])),true);
      }
      if(attach){
        const param=attachments[2].split('Content-Transfer-Encoding')[0].replace(/;?\r\n filename\*\d+\*=/g,'').trim();
        // 一般轉寄在記憶體讀取來文附件，不會產生下載目錄中的同名序號。
        assert.equal(decodeURIComponent(param),priorForward?"UTF-8''測試附件.pdf":"UTF-8''測試附件 (1).pdf");
      }
      assert.match(note,/已附 .*未上傳或寄出/);
    }
    return;
  }
  const complete=['同源雙新報表','完整','職稱分欄','新視窗缺來源','職稱不符','意見缺漏'].includes(scenario);
  assert.equal(route.names.length,complete?2:1,note);
  if(complete){
    assert.match(route.names[1],/\/簽辦歷程表\.pdf$/);
    assert.equal(messages.find(m=>m.type==='NTPC_MAIL_BYTES').b64,pdf.toString('base64'));
    assert.ok($('.history-file').hidden);
    assert.match(note,/已自動核對/);
  }
  assert.equal(messages.filter(m=>m.type==='NTPC_CRYSTAL_EXPORT').length,1);
  assert.ok(!messages.some(m=>m.type.startsWith('GWS_')||m.type==='GWL_START'));
});

for(const count of [0,1,2])for(const resume of [true,false]){
  const method=['陳核','順會','並會'][count];
  test('清單點一次後等待原生按鈕載入，自動'+method+(resume?'沿用原稿不重存':'新範本不需存檔入口'),async t=>{
    const f=await signFromRow(t,{send:true,count,resume,waitTools:true});
    for(let i=0;i<75&&!f.messages.some(m=>m.type==='GWS_END');i++)await delay(60);
    assert.deepEqual(f.route.steps,[method,'攔截模擬送出'],f.messages.map(m=>m.type).join()+' '+f.$('.status').textContent);
    if(!resume)assertDirectSend(f,count);
    else assert.equal(f.tools.saves(),0);
    if(resume)assert.equal(f.field.textContent,'已存的示範意見。');
    assert.equal(f.messages.filter(m=>m.phase==='commit').length,1);
  });
}

test('附件連結 · 真 PDF 註解自動加到有效新稿，去重、改名、移除、復原與模擬提交',async t=>{
  const f=await noticeTransfer(t,'links');
  const q=selector=>f.review.querySelector(selector);
  const body=f.school.querySelector('[name=TB_pt_detail]');
  for(let i=0;i<100 && !q('.notice-link-use');i++)await delay(20);
  assert.equal(f.review.querySelectorAll('.notice-link-use').length,2);
  assert.equal(body.value.split('http://example.org/unsafe').length-1,1);
  assert.deepEqual([...body.value.matchAll(/href="(.*?)"/g)].map(m=>m[1]).filter(h=>/forms\.gle|example\.org/.test(h)).sort(),
    ['http://example.org/unsafe','https://forms.gle/ExampleDemo']);
  const use=q('.notice-link-use'),name=q('.notice-link-label');
  const change=el=>f.changes.get(el)({isTrusted:true,stopPropagation(){}});
  assert.ok(use.checked);
  const count=()=>body.value.split('https://forms.gle/ExampleDemo').length-1;
  assert.equal(count(),1,body.value);
  assert.match(body.value,/target="_blank"/);
  assert.doesNotMatch(body.value+f.review.textContent,/SPEED30|token=demo/);
  use.checked=false;change(use);
  assert.equal(count(),0);
  const other=f.review.querySelectorAll('.notice-link-use')[1];
  other.checked=false;change(other);
  const plain=body.value;
  assert.ok(!plain.includes('http://example.org/unsafe'));
  use.checked=true;change(use);
  name.value='<img>';change(name);
  assert.equal(f.publish.disabled,false);
  assert.doesNotMatch(body.value,/<img>/);
  name.value='研習報名表';change(name);
  assert.match(body.value,/研習報名表/);
  assert.equal(count(),1);
  await f.press(q('.order-remove'));
  assert.equal(body.value,plain);
  assert.equal(q('.notice-link-use'),null);
  await checkNative(f,[]);
  await f.press(q('.order-reset'));
  assert.match(body.value,/研習報名表/);
  assert.equal(count(),1);
  assert.equal(f.school.querySelector('#pt_acti1').checked,true);
  await checkNative(f,[q('.order-name').value]);
  assert.equal(f.publish.disabled,false,f.review.textContent);
  const writes=f.received.length;
  await f.press(f.publish);
  assert.equal(f.received.length,writes);
  assert.equal(f.clicks(),1);
});
test('附件連結 · 純文字不漏短網址、不重複原文，保留聯絡人標題並排除含帳號參數的網址',async t=>{
  const {w}=await fixture(t,'post');
  const api=w.GW_NOTICE;
  const data={title:'研習',body:'活動網址 https://example.org/longer',mode:'text',code:Object.keys(api.categories)[0]};
  const links=['longer','long','long/'].map(p=>({url:'https://example.org/'+p,label:'報名表'}));
  const res=api.includeLinks(data,links);
  assert.ok(res.ok,res.message);
  assert.equal(res.links.length,2);
  assert.match(res.value,/報名表.*https:\/\/example.org\/long$/);
  assert.doesNotMatch(res.value,/<a /);
  assert.equal(api.attachmentLink({url:'https://example.org/form?email=demo%40example.org'}),undefined);
  assert.equal(api.attachmentLink({url:'https://example.org/form?uid=abc'}),undefined);
  assert.equal(api.attachmentLink({url:'https://example.org/form',label:'聯絡人'}).label,'聯絡人');
  assert.equal(api.attachmentLink({url:'https://example.org/form',label:'簽核歷程'}).label,'簽核歷程');
});

for(const action of ['手動改稿','清空附件']){
  test('附件連結 · PDF 尚未讀完就'+action+'，晚到的結果不覆寫',async t=>{
    const f=await noticeTransfer(t,'linksDelayed');
    const body=f.school.querySelector('[name=TB_pt_detail]');
    assert.equal(f.publish.disabled,true);
    assert.equal(f.nativeFiles().length,1);
    const [file]=f.nativeFiles();
    if(action==='手動改稿'){
      body.value='測試自行修改的內文';
      body.dispatchEvent(new f.school.defaultView.Event('input',{bubbles:true}));
    }else{
      await f.press(f.btn('清空待附檔'));
      await checkNative(f,[]);
      assert.equal(f.publish.disabled,false);
    }
    const expected=body.value;
    f.resume();
    await delay(100);
    assert.equal(body.value,expected);
    assert.equal(f.review.querySelector('.notice-link-use'),null);
    assert.equal(f.nativeFiles().length,action==='手動改稿'?1:0);
    if(action==='手動改稿')assert.equal(f.nativeFiles()[0],file);
    assert.equal(f.clicks(),0);
  });
}

for(const kind of ['只附簡章','不附檔','選原函','只勾第二件','改收件人','改選附件','切換文號','失效原函','假 PDF','連結換案','逾時'])test('本機版一般轉寄不取歷程、不寄信 · '+kind,async t=>{
  const {w,at,press,route,$,messages,field}=await fixture(t,'mail');
  localMailOnly(w);
  Object.assign(w,{TextDecoder,TextEncoder,ReadableStream,structuredClone});
  w.eval(read('demo-pdf.js').replace('示範校園閱讀研習','示範教師研習'));
  const original=w.GW_DEMO_PDF('main'),extra=w.GW_DEMO_PDF('attachment');
  const row=i=>'<li class="doc-sub-list-item"><span class="doc-sub-list-content"><span class="doc-sub-list-label">來文附件</span>'+
    '<a download href="/SPEED30/EditorFileIO/Download/public'+i+'?docNumber=1159900001&fileName=簡章'+i+'.pdf">附件'+i+'</a></span>'+
    '<div class="doc-sub-list-btn-list"><button type="button" class="icon-download">下載</button></div></li>';
  w.document.body.insertAdjacentHTML('afterbegin','<ul class="nav-list"><li><a id="navtop-dropdownmenulink">檔案處理</a>'+
    '<ul class="dropdown-menu nav-sub" hidden><li class="nav-item"><a>匯出PDF</a></li></ul></li></ul>'+
    '<div class="doc-item-info u-scrollable"><ul class="doc-sub-list dropdown-menu">'+row(1)+row(2)+'</ul></div>');
  const blob='blob:https://doc2-4.ntpc.gov.tw/'+randomUUID();
  at('#navtop-dropdownmenulink').onclick=()=>at('.nav-sub').hidden=false;
  at('.nav-item a').onclick=()=>route.download({filename:'115E0000001.pdf',url:blob,fileSize:original.length});
  press('.fab-sign');press('.ntpc-email');
  $('.recipient').value='team@example.invalid';
  const boxes=[...$('.mail-picks').querySelectorAll('.mail-choice')];
  assert.deepEqual(boxes.map(b=>b.checked),[false,true,true]);
  boxes[0].checked=['選原函','失效原函'].includes(kind);
  boxes[1].checked=!['不附檔','只勾第二件'].includes(kind);
  boxes[2].checked=kind==='只勾第二件';
  boxes[2].dispatchEvent(new w.Event('change'));
  const reads=[];
  w.fetch=async(url,opts)=>{
    if(url===blob){
      if(kind==='失效原函')throw Error('revoked');
      return new Response(original);
    }
    assert.equal(opts.mode,'same-origin');
    reads.push(new URL(url).searchParams.get('fileName'));
    if(kind==='改收件人')$('.recipient').value='other@example.invalid';
    if(kind==='改選附件')boxes[2].checked=true;
    if(kind==='切換文號')at('.desktop-title').textContent='公文文號：1159900002';
    if(kind==='連結換案')at('a[download]').href='/SPEED30/EditorFileIO/Download/public1?docNumber=1159900002&fileName=簡章1.pdf';
    if(kind==='逾時')w.Date.now=()=>Date.now()+180001;
    return new Response(kind==='假 PDF'?'%PDF-1.7 truncated':extra);
  };
  await Promise.all([press('.mail-forward'),press('.mail-forward')]);
  const valid=['假 PDF','改收件人','只附簡章','不附檔','選原函','只勾第二件','逾時'].includes(kind);
  const expected=kind==='假 PDF'?[Buffer.from('%PDF-1.7 truncated')]:kind==='不附檔'?[]:kind==='選原函'?[original,extra]:[extra];
  assert.equal(messages.filter(m=>m.type==='NTPC_MAIL_EML').length,valid?1:0,$('.feedback')?.textContent);
  assert.equal(messages.some(m=>['NTPC_HISTORY_EXPORT','NTPC_CRYSTAL_EXPORT','NTPC_MAIL_BYTES'].includes(m.type)),false);
  assert.equal(field.textContent,'');
  if(!valid){assert.equal(!!route.eml,false);return;}
  assert.equal(route.names.length,kind==='選原函'?2:1);
  assert.match(route.names.at(-1),/1159900001_一般轉寄\.eml$/);
  assert.deepEqual(reads,kind==='不附檔'?[]:kind==='只勾第二件'?['簡章2.pdf']:['簡章1.pdf']);
  assert.match(route.eml,/^X-Unsent: 1\r\nMIME-Version: 1\r\nTo: team@example.invalid\r\n/);
  const attachments=route.eml.split('Content-Disposition: attachment;').slice(1);
  assert.equal(attachments.length,expected.length);
  for(const [i,part] of attachments.entries()){
    const data=part.split('\r\n\r\n')[1].split('\r\n--')[0];
    assert.ok(Buffer.from(data,'base64').equals(Buffer.from(expected[i])));
  }
  assert.match($('.feedback').textContent,/不含簽辦歷程。未上傳或寄出/);
  assert.equal($('.feedback').textContent.includes('PDF 可能未下載完整'),kind==='假 PDF');
});

for(const kind of ['已開原函','新開原函','批次先篩選','批次稍後開啟','批次載入中','批次','批次未開','手動開原函','無核判','核判有二','同案不同主旨','標籤不符','隱藏核判','換案','日期無效','唯讀','重複頁','收合','明確異議','改分頁','回清單換案','回清單關頁','清單變更','原頁更新批示'])test('已決待歸從 SPEED 讀回核判意見 · '+kind,async t=>{
  const {w,at,q,press,shadows,messages,route,field,tabs}=await fixture(t,'archiveMail');
  const doc=q('body').ownerDocument,link=q('tbody a'),subject=q('tbody tr').cells[5];
  subject.textContent=kind==='同案不同主旨'?'另一項主旨':'示範教師研習';
  doc.dispatchEvent(new doc.defaultView.Event('visibilitychange'));
  const row=(type,text)=>'<li class="comment-list-item comment-type-'+type+'">'+
    '<div class="commtent-list-item-head u-group"><div class="comment-info"><span class="dep">示範處</span>'+
    '<span class="author">虛構職稱</span><span class="date">115/12/22　08:45</span></div></div>'+
    '<div class="commtent-list-item-body">'+text+'</div></li>';
  const note=kind==='明確異議'?'請補正後再陳。':'如擬。';
  const decision=kind==='無核判'?'':row(4,note);
  w.document.body.insertAdjacentHTML('beforeend','<div class="aside-mod comment-list active"><div class="aside-mod-header"></div></div>'+
    '<div class="aside-mod comment-list active"><div class="aside-mod-content">'+
    '<div class="comment-filter"><div class="tag comment-type-2 active">承辦</div><div class="tag comment-type-1">會辦</div>'+
    '<div class="tag comment-type-4 active">'+(kind==='標籤不符'?'會辦':'核判')+'</div></div>'+
    '<ul class="comment-list-group">'+row(2,'擬辦內容不回傳')+row(1,'如擬。')+decision+(kind==='核判有二'?decision:'')+'</ul></div></div>'+
    '<div class="aside-mod flow-list active"><ul class="comment-list-group">'+row(4,'錯誤的流程註記')+'</ul></div>');
  if(kind==='隱藏核判')at('.comment-list li.comment-type-4').hidden=true;
  if(kind==='唯讀')w.document.body.className='editor-read-doc';
  if(kind==='日期無效')at('.comment-list li.comment-type-4 .date').textContent='115/13/22 08:45';
  if(kind==='換案')at('.desktop-title').textContent='公文文號：1159900002';
  if(['新開原函','批次未開','批次稍後開啟','手動開原函'].includes(kind))route.tabs=[];
  if(kind==='批次載入中')tabs[2].status='loading';
  if(kind==='重複頁')route.tabs.push(tabs[2]);
  let opened=0;
  link.addEventListener('click',e=>{e.preventDefault();opened++;route.tabs=[tabs[2]];});
  press(q(kind.startsWith('批次')||kind==='手動開原函'?'.batch-archive':'.gw-btn.archive'));
  const panel=shadows.get(q('.gw-ntpc-archive-dialog'));
  if(kind==='收合')press(panel.querySelector('#gw-bm-cancel'));
  if(kind==='改分頁')q('#tblHead input').className='glossyButton';
  if(kind==='手動開原函')press(panel.querySelector('.original'));
  if(kind==='批次先篩選'){
    const search=panel.querySelector('#gw-bm-search');
    search.value='如擬';
    search.dispatchEvent(new doc.defaultView.Event('input'));
    assert.equal(panel.querySelector('.gw-batch-row').hidden,true);
  }
  if(kind==='批次稍後開啟'||kind==='批次載入中'){
    await delay(300);
    assert.equal(panel.querySelector('.gw-note-pill').textContent,'未讀到批示');
    tabs[2].status='complete';
    if(kind==='批次稍後開啟'){
      route.tabs=[tabs[2]];
      doc.dispatchEvent(new doc.defaultView.Event('visibilitychange'));
    }
  }
  const expected=['核判有二','標籤不符','日期無效','重複頁','同案不同主旨','批次先篩選','批次稍後開啟','批次載入中','已開原函','新開原函','批次','手動開原函','唯讀','明確異議','回清單換案','回清單關頁','清單變更','原頁更新批示'].includes(kind);
  for(let n=0;n<40;n++){
    if(expected && panel.querySelector('.gw-note-pill').textContent===note)break;
    if(!expected && n>=11)break;
    await delay(30);
  }
  assert.equal(opened,['新開原函','手動開原函'].includes(kind)?1:0);
  assert.equal(panel.querySelector('.gw-note-pill').textContent,expected?note:'未讀到批示',messages.map(m=>m.type).join('/'));
  assert.equal(panel.querySelector('.gw-note-pill').classList.contains('good'),expected && kind!=='明確異議');
  assert.equal(panel.querySelector('input[type=checkbox]').checked,false);
  assert.ok(panel.querySelector('#gw-bm-go').disabled);
  assert.ok(messages.every(m=>['NTPC_READ_DECISION','NTPC_IDENTIFY','NTPC_SOURCE_CURRENT','NTPC_DECISION_TEXT'].includes(m.type)));
  assert.doesNotMatch(JSON.stringify(messages),/虛構職稱|擬辦內容|如擬/);
  assert.equal(field.textContent,'');
  assert.deepEqual(route.focused,[]);
  if(['回清單換案','回清單關頁','清單變更','原頁更新批示'].includes(kind)){
    if(kind==='回清單換案')at('.desktop-title').textContent='公文文號：1159900002';
    if(kind==='回清單關頁')route.tabs=[];
    if(kind==='清單變更')subject.textContent='其他案件';
    if(kind==='原頁更新批示')at('.comment-list li.comment-type-4 .commtent-list-item-body').textContent='修正再陳。';
    doc.dispatchEvent(new doc.defaultView.Event('visibilitychange'));
    assert.equal(panel.querySelector('.gw-note-pill').textContent,'未讀到批示');
    await delay(460);
    assert.equal(panel.querySelector('.gw-note-pill').textContent,kind==='原頁更新批示'?'修正再陳。':'未讀到批示');
    assert.equal(opened,0);
    assert.ok(panel.querySelector('#gw-bm-go').disabled);
  }
  if(kind==='批次先篩選')assert.equal(panel.querySelector('.gw-batch-row').hidden,false);
  if(kind==='批次'){
    const search=panel.querySelector('#gw-bm-search');
    search.value='如擬';
    search.dispatchEvent(new doc.defaultView.Event('input'));
    assert.equal(panel.querySelector('.gw-batch-row').hidden,false);
  }
});

for(const count of [0,1,2])test('新北下載區既有承辦參考附件不重抓，保留會辦附件 · '+['陳核','順會','並會'][count],async t=>{
  const f=await signFromRow(t,{send:true,count,setup:f=>{
    const no=f.at('.desktop-title').textContent.match(/\d{10}/)[0];
    f.route.portalNames=['甲.pdf','乙.pdf'];
    f.at('.ContentEditor').insertAdjacentHTML('afterbegin','<div data-before="發文字號：">示例字第1159900002號</div>');
    f.at('.ContentEditor > div[data-before="附件"]').textContent='如說明四、六（請至附件下載區 https://doc2-attach.ntpc.gov.tw/ntpc_sodatt/ 下載檔案，驗證碼：000SAMPLE）';
    const row=(role,name)=>'<li class="doc-sub-list-item style-7"><span class="doc-sub-list-content">'+
      '<span data-before="'+role+'" class="doc-sub-list-label">參考附件</span>'+
      '<a href="/SPEED30/EditorFileIO/Download/sample/?docNumber='+no+'&amp;fileName='+name+'">活動附件</a></span>'+
      '<span class="doc-sub-list-btn-list"><button type="button" class="icon-download"></button></span></li>';
    f.at('body').insertAdjacentHTML('afterbegin','<div class="doc-item-info u-scrollable"><div class="doc-title">來文1</div>'+
      '<ul class="doc-sub-list dropdown-menu">'+row('承','甲.pdf')+row('會','附註.pdf')+row('承','乙.pdf')+'</ul></div>');
  }});
  for(let i=0;i<115&&!f.messages.some(m=>m.type==='GWL_RESULT');i++)await delay(65);
  assertDirectSend(f,count);
  assert.equal(f.messages.filter(m=>m.type==='GW_PORTAL_OPEN').length,1);
  assert.equal(f.messages.some(m=>m.type==='GW_PORTAL_READ'),false);
  assert.equal(f.at('.doc-sub-list').children.length,3);
});
test('新北下載區補附後原函重畫且分頁在背景，存檔一次直接陳核，未重開附件',async t=>{
  const events=[];
  const f=await signFromRow(t,{send:true,setup:f=>{
    const {w,at,route}=f;
    route.portalNames=['示範.pdf'];
    at('.ContentEditor').insertAdjacentHTML('afterbegin','<div data-before="發文字號：">示例字第1159900002號</div>');
    at('.ContentEditor > div[data-before="附件"]').textContent='請至附件下載區 https://doc2-attach.ntpc.gov.tw/ntpc_sodatt/ 下載檔案，驗證碼：000SAMPLE';
    w.DataTransfer=class{files=[];items={add:file=>this.files.push(file)}};
    at('.nav-list').insertAdjacentHTML('afterbegin','<li class="sg-btn"><a id="portal-open"><span class="sg-btn-txt">附件</span></a></li>');
    at('#portal-open').onclick=()=>{
      events.push('附件');
      at('body').insertAdjacentHTML('beforeend','<div class="k-overlay"></div><div class="k-window"><div id="tempPopWindow"><div class="attchment-box"><span role="listbox">參考附件</span><input id="selectfiles" type="file" multiple></div><div id="attachment-grid"><div class="k-grid-content"><table><tbody></tbody></table></div></div><a class="btn btn-primary">確定</a></div></div>');
      const input=at('#selectfiles');
      Object.defineProperty(input,'files',{value:[],writable:true});
      input.onchange=()=>{
        events.push(input.files[0].name);
        at('#attachment-grid tbody').innerHTML='<tr class="k-master-row"><td>另存名稱.pdf</td></tr>';
        Object.defineProperty(w.document,'hidden',{value:true,configurable:true});
      };
      at('#tempPopWindow .btn-primary').onclick=()=>{
        events.push('確定');at('.k-overlay').remove();at('.k-window').remove();
        for(const el of [at('.desktop-title'),at('.ContentEditor')])el.replaceWith(el.cloneNode(true));
      };
    };
  }});
  for(let i=0;i<100&&!f.messages.some(m=>m.type==='GWL_RESULT');i++)await delay(50);
  const log=f.messages.map(m=>m.type).join()+' '+f.$('.status').textContent;
  assert.deepEqual(events,['附件','示範.pdf','確定'],log);
  assert.equal(f.tools.saves(),1,log);
  assert.deepEqual(f.route.steps,['陳核','攔截模擬送出'],log);
});
function speedGrid(f,change=''){
  const {at,route}=f;
  route.grid=[];
  at('.ContentEditor > div[data-before="附件"]').textContent='如說明六(測試簡章.pdf)';
  at('body').insertAdjacentHTML('afterbegin','<div class="doc-item-info u-scrollable"><ul class="doc-sub-list dropdown-menu">'+
    '<li class="doc-sub-list-item"><span class="doc-sub-list-content"><span class="doc-sub-list-label">來文附件</span>'+
    '<a download>ZZE00001</a></span><div class="doc-sub-list-btn-list"><button class="icon-download">下載</button></div></li></ul></div>');
  at('.nav-list').insertAdjacentHTML('afterbegin','<li class="sg-btn"><a><span class="sg-btn-txt">附件</span></a></li>');
  at('.nav-list .sg-btn a').onclick=()=>route.grid.push('附件');
  if(change==='附件名稱不符')at('a[download]').setAttribute('download','另外的參考資料.pdf');
  if(change==='附件清單未載入')at('.doc-item-info').remove();
}

for(const count of [0,1,2])test('同案填入時原函補載說明，直接接續'+['陳核','順會','並會'][count],async t=>{
  const f=await signFromRow(t,{send:true,count,setup:({field,at})=>{
    field.addEventListener('input',()=>at('.item-1').append('同案排版完成。'),{once:true});
  }});
  for(let i=0;i<120&&!f.messages.some(m=>m.type==='GWL_RESULT');i++)await delay(65);
  assert.match(f.at('.item-1').textContent,/同案排版完成/);
  assertDirectSend(f,count);
  assert.deepEqual(f.messages.filter(m=>m.type==='GWL_RESULT').map(m=>m.result),['sent']);
});
for(const [count,kind] of [[0,'正常'],[1,'正常'],[2,'正常'],[0,'附件名稱不符'],[1,'附件清單未載入']]){
  test('新擬辦直接'+['陳核','順會','並會'][count]+'不開附件視窗 · '+kind,async t=>{
    const f=await signFromRow(t,{send:true,count,setup:f=>speedGrid(f,kind)});
    for(let i=0;i<120&&!f.messages.some(m=>m.type==='GWL_RESULT');i++)await delay(65);
    assertDirectSend(f,count);
    assert.deepEqual(f.route.grid,[]);
    assert.deepEqual(f.messages.filter(m=>m.type==='GWL_RESULT').map(m=>m.result),['sent']);
  });
}
for(const [count,kind] of [[0,'遮罩晚消失'],[1,'歷程未到'],[2,'正常'],[0,'附件名稱不符'],[1,'附件清單未載入']]){
  test('承辦列沿用意見不開附件視窗 · '+kind,async t=>{
    const f=await signFromRow(t,{send:true,count,resume:true,setup:f=>{
      speedGrid(f,kind);
      if(kind==='遮罩晚消失'){
        f.at('body').insertAdjacentHTML('beforeend','<div class="k-loading-mask"></div>');
        const mask=f.at('.k-loading-mask');
        setTimeout(()=>mask.remove(),2350);
      }
      if(kind==='歷程未到')f.at('.comment-list-group').replaceChildren();
    }});
    for(let i=0;i<120&&!f.messages.some(m=>m.type==='GWL_RESULT');i++)await delay(65);
    assert.equal(f.tools.saves(),0);
    assert.equal(f.field.textContent,'已存的示範意見。');
    assert.deepEqual(f.route.grid,[]);
    assert.deepEqual(f.route.steps,[['陳核','順會','並會'][count],'攔截模擬送出']);
    assert.equal(f.messages.filter(m=>m.phase==='commit').length,1);
  });
}

for(const mode of ['晚到的承辦歷程區','只填入等候載入','原站提示仍開啟時換案']){
  test('承辦列等待載入 · '+mode,async t=>{
    const send=mode!=='只填入等候載入';
    const f=await signFromRow(t,{send,setup:f=>{
      const {at,route}=f;
      if(send)speedGrid(f);
      route.before=[];
      if(mode==='晚到的承辦歷程區'){
        at('.aside-mod.comment-list').remove();
      }else if(!send){
        at('body').insertAdjacentHTML('beforeend','<div class="k-loading-mask"></div>');
        setTimeout(()=>{route.before.push(f.field.textContent);at('.k-loading-mask').remove();},850);
      }else{
        at('body').insertAdjacentHTML('beforeend','<div role="dialog">系統已閒置過久，如需繼續辦文，請按關閉後繼續！<button id="idle-close">關閉</button></div>');
        at('#idle-close').onclick=()=>route.before.push('關閉');
        setTimeout(()=>{at('.desktop-title').textContent='公文文號：1159900002';},850);
      }
    }});
    if(send)for(let i=0;i<100&&!f.messages.some(m=>m.type==='GWL_RESULT');i++)await delay(65);
    if(mode==='原站提示仍開啟時換案'){
      assert.deepEqual(f.route.before,[]);
      assert.equal(f.field.textContent,'');
      assert.equal(f.tools.saves(),0);
      assert.deepEqual(f.route.steps,[]);
      assert.deepEqual(f.route.grid,[]);
      return;
    }
    assert.deepEqual(f.route.before,send?[]:['']);
    assert.equal(f.field.textContent,f.w.GW_SIGN_TEMPLATES[0].text);
    if(send){
      assert.equal(f.route.atOpen.history,undefined);
      assert.deepEqual(f.route.steps,['陳核','攔截模擬送出']);
      assert.deepEqual(f.route.grid,[]);
      assert.equal(f.tools.saves(),0);
    }else assert.ok(!f.messages.some(m=>m.type==='GWS_START'));
  });
}

for(const mode of ['copygif','copybmp','copywebp','copyodg','copyodf','copyDefault','copyTwo','copyOn','copyOff','copyLegacyOff','copyChanged','copyNoExport']){
  test('送校網同步存檔 · '+mode,async t=>{
    const f=await noticeTransfer(t,mode), {messages,route,q}=f;
    const off=['copyOff','copyLegacyOff'].includes(mode);
    const saved=!off&&!['copyChanged','copyNoExport'].includes(mode);
    const count=mode==='copyTwo'?2:1;
    for(let i=0;i<80&&f.noticeResult().includes('正在核對');i++)await delay(50);
    assert.equal(f.calls.length,count);
    assert.equal(route.originals,saved?1:0,JSON.stringify(messages.map(m=>m.type)));
    assert.equal(route.names.length,saved?count+1:0,JSON.stringify(messages.map(m=>m.type)));
    await checkNative(f,count===2?[f.name,'附件日程.pdf']:[f.name]);
    assert.equal(route.printed,saved?1:0);
    assert.equal(messages.filter(m=>m.type==='NTPC_FILL').length,1);
    assert.equal(messages.filter(m=>m.type==='NTPC_NOTICE_COPY').length,off?0:1);
    assert.equal(messages.some(m=>['NTPC_MAIL_EML','GWL_START','GWS_START'].includes(m.type)),false);
    const note=f.noticeResult();
    if(saved){
      assert.equal(new Set(route.names.map(n=>n.split('/').slice(0,-1).join('/'))).size,1);
      assert.ok(route.names.at(-1).endsWith('/原函.pdf'));
      assert.ok(route.names.some(n=>n.endsWith(f.name)));
      assert.match(note,/原函 1 件/);
      assert.ok(messages.filter(m=>m.type==='NTPC_MAIL_BYTES').every(m=>Buffer.from(m.b64,'base64').toString()===f.content));
    }else if(!off)assert.match(note,/未確認|未完成/);
  });
}

async function verifyNoSecondDownload({q,press,route,messages}){
  assert.equal(route.names.length,3,JSON.stringify(route.names));
  const names=route.names.slice(),before=messages.length;
  await press(q('.gw-ntpc-save'));
  const second=messages.slice(before),result=second.find(m=>m.type==='GWL_FILE_DONE');
  assert.ok(result?.ok,q('.gw-ntpc-save-note').textContent+' '+second.map(m=>m.type));
  assert.match(result.message,/補存 0 件/);
  assert.deepEqual(route.names,names);
  assert.equal(second.filter(m=>m.type==='CH_CASE_FILES').length,1);
  assert.equal(second.some(m=>['GWL_FILE_PLAN','NTPC_HISTORY_EXPORT','NTPC_MAIL_PDF','NTPC_FILL','CH_GMAIL_DRAFT'].includes(m.type)),false);
}
test('校網登入後接續選公告模組、試填主旨說明和附件，存檔後回到校網',async t=>{
  const f=await noticeTransfer(t,'copyHistoryLogin');
  assert.deepEqual(f.messages.filter(m=>m.type==='NTPC_NOTICE_PROGRESS').map(m=>m.stage),['login','resume','copy']);
  assert.match(f.noticeResult(),/已完成試填.*若未自動切換.*校網公告分頁/);
  assert.deepEqual(f.route.schoolSteps,['登入','回到校網','公告模組','新增','回到校網']);
  assert.equal(f.messages.filter(m=>m.type==='NTPC_FILL').length,1);
  assert.equal(f.messages.filter(m=>m.waitingLogin).length,1);
  assert.equal(f.school.querySelector('#TB_pt_name').value,'示範教師研習');
  assert.match(f.school.querySelector('[name=TB_pt_detail]').value,/第二項示範/);
  await checkNative(f,[f.name]);
  assert.equal(f.clicks(),0);
  assert.equal(f.route.names.length,3);
});
test('校網試填同步存檔後再存檔，原函附件及歷程不再次下載',async t=>{
  const f=await noticeTransfer(t,'copyHistoryThenSave');
  assert.deepEqual([...f.$('.gw-notice-card .gw-notice-tools').children].map(el=>el.textContent),['複製內文','複製無障礙 HTML']);
  assert.equal(f.clicks(),0);
  await verifyNoSecondDownload(f);
  assert.equal(f.calls.length,1);
  assert.equal(f.route.originals,1);
  assert.equal(f.route.printed,1);
  assert.equal(f.clicks(),0);
});
for(const mode of ['copyHistoryReuse','copyHistoryReuseMissing','copyHistoryReuseConflict','copyHistoryReuseSerial']){
  test('校網試填同步沿用同案 · '+mode,async t=>{
    const serial=mode.endsWith('Serial');
    const f=await noticeTransfer(t,mode,serial?speedSerial:undefined), {route,messages}=f;
    if(serial)assert.equal(f.review.querySelector('.order-row .order-name')?.value,'附件1.pdf');
    const note=()=>f.noticeResult();
    for(let i=0;i<100 && note().includes('正在核對');i++)await delay(50);
    const missing=mode.endsWith('Missing');
    assert.equal(route.localReads,missing?2:1,note());
    assert.equal(route.originals,0,note());
    assert.equal(route.printed,0,note());
    assert.equal(route.names.length,missing?1:0,note());
    assert.equal(f.calls.length,1);
    await checkNative(f,[serial?'附件1.pdf':f.name]);
    assert.equal(f.school.querySelector('#pt_acti1').checked,true);
    assert.equal(messages.filter(m=>m.type==='NTPC_FILL').length,1);
    assert.equal(messages.some(m=>['CH_GMAIL_DRAFT','NTPC_MAIL_EML','GWL_START','GWS_START'].includes(m.type)),false);
    assert.match(note(),mode.endsWith('Conflict')?/內容不同/:missing?/補存 1 件，沿用歷程/:/補存 0 件，沿用歷程/);
  });
}
test('校網與同步存檔共用附件欄中文名，保留含交通等括號，公告不附原函和歷程',async t=>{
  const name='課程資訊（含交通）';
  const f=await noticeTransfer(t,'copyHistory',speedSerial,name+'（'+speedSerial+'）');
  for(let i=0;i<100 && f.route.names.length<3;i++)await delay(50);
  await checkNative(f,[name+'.pdf']);
  assert.deepEqual(f.route.names.map(n=>n.split('/').at(-1)).sort(),['原函.pdf','簽辦歷程表.pdf',name+'.pdf'].sort());
  assert.equal(f.clicks(),0);
});
for(const mode of ['copyHistory','copyHistoryWrong','copyHistoryWait','copyHistoryNamed']){
  test('送校網同步存檔 · 原函、歷程僅留本機，僅帶入來文附件 · '+mode,async t=>{
    const f=await noticeTransfer(t,mode);
    const note=()=>f.noticeResult();
    for(let i=0;i<100&&note().includes('正在核對');i++)await delay(50);
    assert.equal(f.route.originals,1);
    assert.equal(f.route.printed,1,note());
    assert.equal(f.route.focusBeforeReport,0);
    assert.deepEqual(f.route.focused,[[3,{active:true}]]);
    assert.equal(f.route.names.length,3,note());
    assert.equal(f.calls.length,1);
    await checkNative(f,[f.review.querySelector('.order-row .order-name').value]);
    assert.equal(f.school.querySelector('#pt_acti1').checked,true);
    assert.equal(f.messages.filter(m=>m.type==='NTPC_FILL').length,1);
    assert.equal(f.messages.filter(m=>m.type==='NTPC_HISTORY_EXPORT').length,1);
    assert.equal(f.messages.filter(m=>m.type==='NTPC_MAIL_EML').length,0);
    const named=mode==='copyHistoryNamed';
    assert.deepEqual([...f.review.querySelectorAll('.order-name')].map(n=>n.value),[named?'活動辦法.pdf':f.name]);
    if(named){
      const picker=f.review.querySelector('input[type=file]');
      const extra=new f.school.defaultView.File(['本機測試'],'活動海報.png');
      Object.defineProperty(picker,'files',{value:[extra]});
      f.changes.get(picker)({isTrusted:true,stopPropagation(){}});
      assert.equal(f.review.querySelector('.order-name').value,'活動辦法.pdf');
      assert.equal(f.review.querySelector('.order-original').disabled,true);
      assert.ok(f.route.names.some(n=>n.endsWith('/原函.pdf')),f.route.names.join(' '));
      assert.ok(f.route.names.some(n=>n.endsWith('/活動辦法.pdf')));
    }
    assert.equal(new Set(f.route.names.map(n=>n.split('/').slice(0,-1).join('/'))).size,1);
    // 校網同步存檔看同案歷程 PDF，差異文字不得帶入公告。
    if(mode==='copyHistoryWrong'){
      assert.doesNotMatch(f.school.querySelector('[name=TB_pt_detail]').value,/異案意見|簽核意見有差異/);
      assert.equal(f.clicks(),0);
    }
    assert.match(note(),/簽辦歷程 PDF 1 件/);
    const saved=f.messages.find(m=>m.type==='NTPC_MAIL_BYTES'&&m.name.endsWith('_簽辦歷程表.pdf'));
    assert.ok(Buffer.from(saved.b64,'base64').equals(f.route.historyBytes));
    if(mode==='copyHistoryWait')return;
    localMailOnly(f.w);
    await f.press('.fab-sign');await f.press('.ntpc-email');
    f.$('.recipient').value='demo@example.invalid';
    assert.equal(f.$('.mail-save').hidden,true,f.$('.feedback').textContent);
    await f.press('.mail-eml');
    assert.equal(f.calls.length,1);
    assert.equal(f.route.originals,1);
    assert.equal(f.route.printed,1);
    const parts=f.route.eml.split('Content-Disposition: attachment;').slice(1);
    assert.equal(parts.length,3);
    for(const [i,input] of [f.route.copyPdf,f.route.historyBytes,Buffer.from(f.content)].entries()){
      const b64=parts[i].split('\r\n\r\n')[1].split('\r\n--')[0];
      assert.ok(Buffer.from(b64,'base64').equals(Buffer.from(input)));
    }
  });
}

for(const mode of ['copyFallback','copyBadDate']){
  test('發文日期未提供或無效也固定使用原函.pdf · '+mode,async t=>{
    const f=await noticeTransfer(t,mode);
    assert.ok(f.route.names.some(n=>n.endsWith('/原函.pdf')),f.route.names.join(' '));
    await checkNative(f,[f.review.querySelector('.order-row .order-name').value]);
  });
}
test('校網附件採 PDF 標題，本機仍用附件1，之後存檔不重抓',async t=>{
  const f=await noticeTransfer(t,'copyHistoryThenSaveTitle',speedSerial);
  await checkNative(f,['示範校園閱讀研習實施計畫.pdf']);
  assert.ok(f.route.names.some(n=>n.endsWith('/附件1.pdf')),f.route.names.join(','));
  await verifyNoSecondDownload(f);
  assert.equal(f.calls.length,1);
});
test('校網套用 PDF 標題，不加格式尾碼，補選檔案也不重寫',async t=>{
  const f=await noticeTransfer(t,'tagTitle');
  const edit=f.review.querySelector('.order-name');
  assert.equal(edit.value,'示範校園閱讀研習實施計畫.pdf');
  const picker=f.review.querySelector('input[type=file]');
  const extra=new f.school.defaultView.File(['本機測試'],'活動海報.png');
  Object.defineProperty(picker,'files',{value:[extra]});
  f.changes.get(picker)({isTrusted:true,stopPropagation(){}});
  for(let i=0;i<100&&f.publish.disabled;i++)await delay(20);
  assert.deepEqual([...f.review.querySelectorAll('.order-name')].map(n=>n.value),['示範校園閱讀研習實施計畫.pdf','活動海報.png']);
  await checkNative(f,['示範校園閱讀研習實施計畫.pdf',extra.name]);
});

for(const [label,header,prefs] of [
  ['只標示格式','',{appendFileType:true}],
  ['有文別','<div>示範機關開會通知單</div><div aria-label="發文日期">民國１１５年３月５日</div>',{includeDocNoInMain:true}],
  ['書函','<div>示範機關書函</div><div>發文日期：115/2/5</div>',{includeDocNoInMain:true,appendFileType:true}],
  ['無日期','',{includeDocNoInMain:true}],
  ['日期不唯一','<div>發文日期：115年3月7日</div><div>發文日期：115年3月8日</div>',{includeDocNoInMain:true}]
])test('承辦列存檔忽略舊檔名偏好 · '+label,async t=>{
  const expected='原函.pdf';
  const {route,at,w,q,press,field,messages}=await fixture(t,'mail');
  route.settings.gwConfig=prefs;
  at('.ContentEditor').insertAdjacentHTML('afterbegin',header);
  w.document.body.insertAdjacentHTML('afterbegin','<ul class="nav-list"><li><a id="navtop-dropdownmenulink">檔案處理</a>'+
    '<ul class="dropdown-menu nav-sub"><li class="nav-item"><a>匯出PDF</a></li></ul></li></ul>');
  at('.nav-item a').onclick=()=>route.download({filename:'115E0000001.pdf',url:'blob:https://doc2-4.ntpc.gov.tw/example'});
  const real=w.setTimeout.bind(w);
  w.setTimeout=(fn,ms,...args)=>real(fn,ms===180?1:ms,...args);
  await press(q('.gw-ntpc-save'));
  assert.equal(messages.find(m=>m.type==='GWL_FILE_DONE')?.ok,true);
  assert.deepEqual(route.names.map(name=>name.split('/').pop()),[expected]);
  assert.equal(field.textContent,'');
});

for(const kind of ['partial','subject','long','truncated','hidden']){
  test('校網只試填可讀資料，提醒留在面板 · '+kind,async t=>{
    const {q,at,press,messages,route,shadows}=await fixture(t,'post');
    const item=at('.ContentEditor .item-1');
    if(kind==='partial')at('.ContentEditor li[data-before="說明："]').remove();
    if(kind==='subject')at('.ContentEditor li[data-before="說明："]').nextElementSibling.remove();
    if(kind==='long'||kind==='truncated')item.textContent='校'.repeat(kind==='long'?16200:30200);
    if(kind==='hidden')item.insertAdjacentHTML('beforebegin','<li hidden>不應試填</li>');
    if(kind==='subject')route.expectedNoticeBody='示範教師研習';
    if(kind==='long')route.expectedNoticeBody='一、'+'校'.repeat(16200)+'\n二、第二項示範。';
    if(kind==='truncated')route.expectedNoticeBody='一、'+'校'.repeat(30200)+'\n二、第二項示範。';
    await press(q('.gw-ntpc-post'));
    const editor=shadows.get(at('#gw-sign-host'));
    assert.match(q('.gw-transfer-progress').textContent,/請稍候.*切到校網公告頁.*手動/);
    for(let n=0;n<60&&!editor.querySelector('.gw-transfer-progress');n++)await delay(10);
    assert.match(editor.querySelector('.gw-transfer-progress')?.textContent||'',/公告與附件/);
    for(let n=0;n<140&&!route.focused.length;n++)await delay(25);
    const field=editor.querySelector('.gw-notice-card');
    const fill=messages.filter(m=>m.type==='NTPC_FILL');
    assert.equal(fill.length,1,field.textContent.slice(-350));
    assert.equal(fill[0].warning,kind==='hidden'?'partial':['long','truncated'].includes(kind)?undefined:kind);
    const body=fill[0].notice.body;
    if(kind==='partial'||kind==='hidden')assert.match(body,/報名/);
    if(kind==='long')assert.ok(body.length>16200);
    if(kind==='truncated')assert.equal(body,route.expectedNoticeBody);
    if(kind==='subject')assert.equal(body,'示範教師研習');
    assert.doesNotMatch(body,/不應試填|請核對原函|暫用主旨|超過校網試填/);
    assert.equal(route.school.querySelector('#pt_acti1').checked,true);
    assert.match(field.textContent,/公告草稿/);
    assert.equal(route.focused.length,1);
    assert.equal(q('.gw-transfer-progress'),null);
    assert.equal(editor.querySelector('.gw-transfer-progress'),null);
    const review=shadows.get(route.school.querySelector('#gw-ntpc-notice-review'));
    if(!['long','truncated'].includes(kind))assert.match(review.textContent,/已帶入可讀段落|暫用主旨/);
  });
}
for(const [kind,reason] of [['restricted',/受限制/]]){
  test('校網讀取失敗說明原因且不交接原函 · '+kind,async t=>{
    const {q,at,press,messages,route}=await fixture(t,'post');
    at('.ContentEditor div').textContent='機密';
    await press(q('.gw-ntpc-post'));
    await new Promise(resolve=>setImmediate(resolve));
    const status=q('.gw-ntpc-post-fields .gw-note[role=status]').textContent;
    assert.match(status,reason);
    assert.match(status,/未試填校網/);
    assert.doesNotMatch(status,/示範教師研習|機密|開啟同案/);
    assert.equal(q('.gw-ntpc-post-fields input').value,'虛構內部主旨');
    assert.equal(q('.gw-ntpc-post-fields textarea').value,'');
    assert.equal(messages.some(m=>['NTPC_DIRECT','NTPC_FILL','NTPC_NOTICE_FILES'].includes(m.type)),false);
    assert.equal(route.focused.length,0);
  });
}

for(const [label,change] of [
  ['說明欄缺漏',f=>f.at('.ContentEditor li[data-before="說明："]').remove()],
  ['限閱',f=>f.at('.item-1').textContent='限閱'],
])test(label+'仍允許填入固定意見',async t=>{const f=await fixture(t);change(f);f.press('.fab-sign');await f.press('.fill');assert.ok(f.field.textContent);});
