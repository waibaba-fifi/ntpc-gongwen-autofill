// 離線測試。原生按鈕僅記錄要求，不連線、下載、列印、儲存或提交。
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const {randomUUID} = require('node:crypto');
const editorURL='https://doc2-4.ntpc.gov.tw/SPEED30/SUPERDESK/SUPERDESK/Editor';
const scripts = ['edition','speed-flow','ntpc-local-files','ntpc-files'].map(name =>
  readFileSync(path.join(__dirname,'../extension',name+'.js'),'utf8'));
const docNo = '1159900001', other = String(Number(docNo)+1);
const key1 = '示範甲檔', key2 = '示範乙檔';
const files = [[key1,'虛構簡章.pdf','1.25 MB'],[key2,'虛構活動表.odt','742 KB']];
const menu = (name,key) => `<li><a id="navtop-dropdownmenulink" data-action="${key}">${name}</a>
  <ul class="dropdown-menu nav-sub" style="opacity:0">
    <li class="nav-item"><a data-action="save">儲存變更</a></li>
    <li class="nav-item"><a data-action="${key}-pdf">匯出PDF</a></li>
  </ul></li>`;
const row = (id,kind='來文附件') => `<li class="doc-sub-list-item"><span class="doc-sub-list-content">
  <span class="doc-sub-list-label">${kind}</span><a download>${id}</a></span>
  <div class="doc-sub-list-btn-list"><button type="button" class="icon-download" data-action="${id}">下載</button></div></li>`;
const grid = (entries=files) => `<div id="tempPopWindow" role="dialog">
  <a class="btn btn-primary" data-action="save">儲存變更</a>
  <a class="btn" data-action="close">關閉</a>
  <div id="attachment-grid"><table><thead><tr><th hidden data-field="No"></th><th></th><th></th><th></th>
    <th data-field="Description"></th><th data-field="FileNameDisplay"></th>
    <th data-field="Size"></th><th data-field="AttKind"></th></tr></thead></table>
  <div class="k-grid-content"><table class="k-selectable"><tbody>` +
  entries.map(([code,file,size,kind='電子來文附件']) => `<tr class="k-master-row">
    <td hidden></td><td></td><td></td><td></td><td>${code}</td><td>${file}</td><td>${size}</td>
    <td>${kind}</td></tr>`).join('') + '</tbody></table></div></div></div>';
function setup(t,{side=row(key1)+row(key2),initial=''}={}) {
  const w = new JSDOM(`<body class="editor-normal">
    <div class="noselect desktop-title">公文文號：${docNo}</div>
    <section class="ContentEditor"><ul><li>示範原函</li></ul></section>
    <ul class="nav-list">${menu('列印','print')}${menu('檔案處理','files')}
      <li class="sg-btn"><a data-action="open"><span class="sg-btn-txt">附件</span></a></li>
    </ul>
    <form><div class="doc-item-info u-scrollable">
      <ul class="doc-sub-list dropdown-menu" style="display:none">${row('非來文','內部附件')}${side}</ul>
    </div><button type="submit" data-action="send">送出</button></form>
    <input type="password" hidden>
    ${initial}<div id="host"></div></body>`,{url:editorURL,runScripts:'outside-only',pretendToBeVisual:true}).window;
  const doc=w.document, at=q=>doc.querySelector(q), native=id=>at('[data-action="'+id+'"]');
  const container=at('#host').attachShadow({mode:'closed'}).appendChild(doc.createElement('div'));
  const inside=q=>container.querySelector(q), controls=()=>[...container.querySelectorAll('button')];
  const seen = new WeakMap(), bind = w.HTMLElement.prototype.addEventListener;
  w.HTMLElement.prototype.addEventListener = function (type,fn,opts) {
    if (type==='click') seen.set(this,fn);
    bind.call(this,type,fn,opts);
  };
  w.HTMLElement.prototype.getClientRects = function () {
    return this.isConnected && !this.closest('[hidden],[style*="display:none"]') ? [{}] : [];
  };
  const clicked = [], effects = [];
  const f = {doc,w,at,inside,controls,native,container,clicked,valid:true,seen};
  const external = () => effects.push('不應連線或提交');
  w.fetch=w.open=w.print=w.confirm=w.XMLHttpRequest.prototype.open=w.HTMLFormElement.prototype.submit=
    w.HTMLFormElement.prototype.requestSubmit=external;
  doc.addEventListener('submit',e=>{e.preventDefault();external();});
  Object.defineProperty(at('input[type=password]'),'value',{get(){external();return '';}});
  for (const anchor of doc.querySelectorAll('a[download]')) {
    Object.defineProperty(anchor,'href',{get(){external();return '';}});
  }
  doc.addEventListener('click',e=>{
    e.preventDefault();
    const name=e.target.dataset.action;
    if (!name || ['print','print-pdf','save','send','非來文'].includes(name)) effects.push('誤觸原生操作');
    clicked.push(name);
    if (name==='files' && !f.delayMenu) native(name).nextElementSibling.style.opacity='1';
    if (name==='close') at('#tempPopWindow').remove();
    f.onClick?.(name);
  });
  w.setTimeout = (next,ms) => { f.tick?.(ms); queueMicrotask(next); };
  for (const code of scripts) w.eval(code);
  const source = at('.ContentEditor');
  f.mount=()=>{
    f.dispose=w.GW_NTPC_FILES.mount(doc,container,{docNo,current:()=>f.valid,source});
    inside('details').open=true;
  };
  f.button = text=>controls().find(b=>b.textContent===text);
  f.press = target=>{
    const b=typeof target==='string'?f.button(target):target;
    assert.ok(b,'找不到測試按鈕');
    return seen.get(b)({isTrusted:true});
  };
  f.status=()=>inside('[role=status]').textContent;
  f.show = html=>doc.body.insertAdjacentHTML('beforeend',html || grid());
  t.after(()=>{ w.dispatchEvent(new w.Event('pagehide')); w.close(); assert.deepEqual(effects,[]); });
  f.mount();
  return f;
}

test('只列來文附件，面板按鈕不提交，腳本合成點擊無副作用',t=>{
  const f=setup(t);
  assert.equal(f.container.querySelectorAll('li').length,2);
  assert.ok(!f.container.textContent.includes('非來文'));
  for (const b of f.controls()) {
    assert.equal(b.type,'button');
    b.click();
  }
  assert.deepEqual(f.clicked,[]);
});

test('同名選單 ID 僅開檔案處理，再等待顯示匯出PDF。連按及同案重讀僅要求一次',async t=>{
  const f=setup(t,{side:''});
  f.delayMenu=true;
  let ticks=0;
  f.tick=()=>{ if (++ticks===2) f.native('files').nextElementSibling.style.opacity='1'; };
  const b=f.button('匯出 PDF');
  await Promise.all([f.press(b),f.press(b)]);
  assert.deepEqual(f.clicked,['files','files-pdf']);
  assert.match(f.status(),/已要求系統匯出/);
  assert.doesNotMatch(f.status(),/取得成功|已下載|下載完成/);
  f.mount();
  const again=f.button('已要求匯出 PDF');
  assert.equal(again.disabled,true);
  await f.press(again);
  assert.deepEqual(f.clicked,['files','files-pdf']);
});

test('已開的檔案選單不重點。不明、隱藏或重複的匯出動作不執行',async t=>{
  const f=setup(t);
  f.native('files').nextElementSibling.style.opacity='1';
  await f.press('匯出 PDF');
  assert.deepEqual(f.clicked,['files-pdf']);
  for (const change of [
    f=>f.native('files').parentElement.remove(),
    f=>f.native('files').after(f.native('files').cloneNode(true)),
    f=>f.native('files-pdf').textContent='匯出PDF並儲存',
    f=>f.native('files-pdf').after(f.native('files-pdf').cloneNode(true)),
    f=>f.native('files-pdf').hidden=true,
    f=>f.delayMenu=true
  ]) {
    const q=setup(t);
    change(q);
    await q.press('匯出 PDF');
    assert.ok(q.clicked.every(a=>a==='files'));
    assert.match(q.status(),/未要求匯出/);
  }
});

test('同文號重繪抬頭不打斷匯出且只按一次',async t=>{
  const f=setup(t);
  f.onClick=()=>f.at('.desktop-title').replaceWith(f.at('.desktop-title').cloneNode(true));
  await f.press('匯出 PDF');
  assert.deepEqual(f.clicked,['files','files-pdf']);
});

test('同案重繪後仍能匯出',async t=>{
  const f=setup(t);f.onClick=()=>f.at('.ContentEditor').replaceWith(f.at('.ContentEditor').cloneNode(true));
  await f.press('匯出 PDF');assert.deepEqual(f.clicked,['files','files-pdf']);
});
test('換案、逾時、面板拆除與動作途中彈窗一律停止',async t=>{
  for (const change of [
    f=>f.at('.desktop-title').textContent='公文文號：'+other,

    f=>f.at('.ContentEditor').after(f.at('.ContentEditor').cloneNode(true)),
    f=>f.valid=false,f=>f.dispose(), f=>f.show('<div class="k-overlay"></div>'),
    f=>f.at('input[type=password]').hidden=false
  ]) {
    const f=setup(t);
    f.onClick=()=>change(f);
    await f.press('匯出 PDF');
    assert.deepEqual(f.clicked,['files']);
  }
});

test('單件後按全部只要求其餘附件，重新掛載仍鎖住本案已要求的項目',async t=>{
  const f=setup(t);
  await f.press(f.inside('li button'));
  assert.deepEqual(f.clicked,[key1]);
  const all=f.button('下載全部來文附件');
  await Promise.all([f.press(all),f.press(all)]);
  assert.deepEqual(f.clicked,[key1,key2]);
  assert.match(f.status(),/本次已要求下載 1 件/);
  assert.doesNotMatch(f.status(),/已下載|下載完成|下載成功/);
  f.mount();
  assert.ok(f.button('下載全部來文附件').disabled);
  assert.ok([...f.container.querySelectorAll('li button')].every(b=>b.disabled));
});

test('逐件讀回來源與代碼，中途換案不補按',async t=>{
  const f=setup(t);
  await f.press('下載全部來文附件');
  assert.deepEqual(f.clicked,[key1,key2]);
  assert.match(f.status(),/本次已要求下載 2 件/);
  for (const change of [
    f=>f.valid=false,

    f=>f.native(key2).closest('li').querySelector('a').textContent='替換檔',
    f=>f.native(key2).disabled=true,
    f=>f.show('<dialog open></dialog>')
  ]) {
    const q=setup(t);
    q.onClick=()=>change(q);
    await q.press('下載全部來文附件');
    assert.deepEqual(q.clicked,[key1]);
    assert.match(q.status(),/已要求下載 1 件/);
  }
});

test('空列、未存檔、預設表單提交或歧義按鈕不產生下載動作',t=>{
  for (const side of ['',row(''),row('待存檔'),row('目錄/檔名'),row(key1).replace('type="button"',''),
    row(key1).replace('type="button"','type="submit"'),row(key1).replace('type="button"','disabled'),
    row(key1).replace('</button>','</button><button type="button" class="icon-download"></button>')]) {
    const f=setup(t,{side});
    assert.equal(f.button('下載全部來文附件'),undefined);
    assert.deepEqual(f.clicked,[]);
  }
});

test('按系統代碼配對原檔名與大小，清單逆序也不誤配，既有視窗不代關',async t=>{
  const f=setup(t,{initial:grid([files[1],['其他','非附件.pdf','12 KB','電子來文本文'],files[0]])});
  await f.press('核對檔名與大小');
  const labels=[...f.container.querySelectorAll('ol li')].map(li=>li.textContent);
  assert.match(labels[0],/虛構簡章\.pdf · 1\.25 MB（示範甲檔）/);
  assert.match(labels[1],/虛構活動表\.odt · 742 KB（示範乙檔）/);
  assert.match(f.status(),/已辨識 2／2/);
  assert.deepEqual(f.clicked,[]);
});

test('只開一次原生附件表並等待資料，僅關閉自己開啟且配對完整的清單',async t=>{
  const f=setup(t);
  let count=0;
  f.tick=()=>{ if (++count===2) f.show(); };
  await f.press('核對檔名與大小');
  assert.deepEqual(f.clicked,['open','close']);
  assert.equal(f.at('#tempPopWindow'),null);
  assert.match(f.container.textContent,/虛構簡章\.pdf/);
  assert.match(f.status(),/已辨識 2／2/);
  const local=f.inside('.local-select');
  assert.ok(local.multiple && !local.disabled);
  assert.match(f.inside('.local-status').textContent,/共 2 件/);
  await f.press('下載全部來文附件');
  assert.equal(f.inside('.local-select'),local);
  f.dispose();
  assert.equal(local.isConnected,false);
});

test('額外列、缺少大小、類別不同均保留可辨識附件',async t=>{
  for (const bad of [
    grid([files[0]]),grid([...files,['其他','虛構額外.pdf','1 KB']]),
    grid([files[0],[key2,files[0][1],'3 MB']]),grid([files[0],['其他','虛構活動表.odt','2 MB']]),
    grid([files[0],[key2,'虛構活動表.odt','0 B']]),
    grid([files[0],[key2,'虛構活動表.odt','100 KB','內部附件']]),
    grid().replace('data-field="Size"','data-field="Other"'),grid([files[0],[key2,'虛構活動表.odt','','參考附件']])
  ]) {
    const f=setup(t,{initial:bad});
    await f.press('核對檔名與大小');
    assert.match(f.container.textContent,/虛構簡章/);
    assert.match(f.status(),/已辨識 [12]／2/);
    assert.deepEqual(f.clicked,[]);
  }
});

test('檔名只當作文字，名單更新時不關窗、不沿用舊資料',async t=>{
  const f=setup(t);
  f.onClick=name=>{
    if (name==='open') f.show(grid([files[0],[key2,'&lt;b&gt;資料.odt','100 KB']]));
  };
  await f.press('核對檔名與大小');
  assert.match(f.container.textContent,/<b>資料.odt/);
  assert.equal(f.inside('b'),null);
  f.onClick=name=>{
    if (name==='open') { f.show(); f.valid=false; }
  };
  await f.press('核對檔名與大小');
  assert.deepEqual(f.clicked,['open','close','open']);
  assert.doesNotMatch(f.container.textContent,/虛構簡章/);
});

test('檔案工作開啟檔案區，逐件請求，同案重入、重讀都不會重按',async t=>{
  const f=setup(t);
  f.inside('details').open=false;
  await Promise.all([f.dispose.requestAll(()=>true),f.dispose.requestAll(()=>true)]);
  assert.equal(f.inside('details').open,true);
  assert.deepEqual(f.clicked,['files','files-pdf',key1,key2]);
  assert.match(f.status(),/已要求系統匯出 PDF.*本次已要求下載 2 件/);
  assert.doesNotMatch(f.status(),/下載完成|匯出成功/);
  f.mount();
  await f.dispose.requestAll(()=>true);
  assert.deepEqual(f.clicked,['files','files-pdf',key1,key2]);
  assert.ok(f.button('已要求匯出 PDF').disabled && f.button('下載全部來文附件').disabled);
});

test('匯出彈窗或選單失敗時不猜測成功。保留未執行的下載按鈕供手動續辦',async t=>{
  for (const missing of [false,true]) {
    const f=setup(t);
    if (missing) f.native('files-pdf').remove();
    else f.tick=ms=>{ if(ms===350) f.show('<div role="dialog">匯出選項</div>'); };
    await f.dispose.requestAll(()=>true);
    assert.deepEqual(f.clicked,missing?['files']:['files','files-pdf']);
    assert.match(f.status(),/尚未要求下載附件/);
    assert.match(f.status(),missing?/未要求匯出/:/已要求系統匯出 PDF.*視窗/);
    assert.equal(f.button('下載全部來文附件').disabled,false);
    f.at('[role=dialog]')?.remove();
    await f.press('下載全部來文附件');
    assert.deepEqual(f.clicked.slice(-2),[key1,key2]);
  }
});

test('自動下載途中核對案號、清單、時效與使用者操作，附件中止時顯示要求件數',async t=>{
  for (const stop of ['case','rows','expiry','touch','modal']) {
    const f=setup(t);
    let idle=true;
    f.onClick=action=>{
      if(action!==key1) return;
      if(stop==='case') f.at('.desktop-title').textContent='公文文號：'+other;
      if(stop==='rows') f.native(key2).remove();
      if(stop==='expiry') f.valid=false;
      if(stop==='touch') idle=false;
      if(stop==='modal') f.show('<div aria-modal="true">選項</div>');
    };
    await f.dispose.requestAll(()=>idle);
    assert.deepEqual(f.clicked,['files','files-pdf',key1]);
    assert.match(f.status(),/已要求系統匯出 PDF.*已要求下載 1 件/);
  }
});

test('無附件僅匯出原函，同名附件按各自的下載按鈕各一次',async t=>{
  for (const side of ['',row(key1)+row(key1)]) {
    const f=setup(t,{side});
    await f.dispose.requestAll(()=>true);
    assert.deepEqual(f.clicked,side?['files','files-pdf',key1,key1]:['files','files-pdf']);
    if(side)assert.match(f.container.textContent,/示範甲檔 \(1\)/);
    else assert.match(f.status(),/側欄未列出來文附件/);
  }
});

// 在本機代理背景回覆。實際執行 edms.js，存檔、意見存取、傳送及對外請求一律視為違規。
async function fileEditor(t,readonly=false,change={}) {
  const f=setup(t), {w,doc}=f;
  f.dispose();
  if(readonly) doc.body.className='editor-read-doc';
  else f.show('<div id="flow-opinion-input" contenteditable="true">原有意見</div>');
  const extension=name=>readFileSync(path.join(__dirname,'../extension/',name+'.js'),'utf8');
  const nonce=randomUUID(), id='a'.repeat(32), sender={id,url:'chrome-extension://'+id+'/background.js'};
  const requests=[], forbidden=[], block=()=>{ forbidden.push('不得存取意見、存檔或傳送'); };
  let receive, shadow;
  w.chrome={runtime:{id,onMessage:{addListener(fn){receive=fn;}},sendMessage:async m=>{
    requests.push(structuredClone(m));
    return {ok:true,nonce,startedAt:Date.now(),docNo,due:'115/12/31',filesOnly:true,...change};
  }}};
  const original=w.HTMLElement.prototype.attachShadow;
  w.HTMLElement.prototype.attachShadow=function(options){return shadow=original.call(this,options);};
  w.eval(extension('edition'));
  w.GW_SPEED_READER={read(){return {ok:true,editor:f.at('.ContentEditor'),subject:'示範',body:'測試',paragraphs:[]};}};
  w.GW_SPEED_OPINION={inspect:block,existing:block,fill:block,retained:block};
  w.GW_SPEED_FLOW={button:block,save:block,run:block,plan:block};
  w.GW_SPEED_DISPATCH={run:block,attempted:block};
  w.eval(extension('edms'));
  await new Promise(resolve=>setImmediate(resolve));
  const probe=(source=sender,extra={})=>{
    let ok=false;
    receive({type:'GWL_PROBE',nonce,...extra},source,reply=>{ok=reply.ok;});
    return ok;
  };
  const q=s=>shadow.querySelector(s);
  const field=f.at('#flow-opinion-input');
  t.after(()=>{
    assert.deepEqual(forbidden,[]);
    if (!readonly) assert.equal(field.textContent,'原有意見');
  });
  return {...f,probe,requests,q,sender};
}

test('SPEED 檔案工作可接手一般及唯讀原函，不存取意見、不建立簽辦或複用下載',async t=>{
  for (const readonly of [true,false]) {
    const f=await fileEditor(t,readonly);
    assert.ok(f.probe());
    assert.ok(!f.probe());
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(f.requests,[{type:'GWL_CLAIM',docNo,sameOpener:false,supportsTrial:true}]);
    assert.deepEqual(f.clicked,['files','files-pdf',key1,key2]);
    assert.ok(f.q('.panel.files-only.open .ntpc-files').open);
    assert.match(f.q('.file-status').textContent,/要求下載 2 件/);
    for (const selector of ['.fill','.save-draft','.send-draft']) {
      assert.ok(f.q(selector).disabled);
      await f.seen.get(f.q(selector))({isTrusted:true});
    }
    f.seen.get(f.q('.read'))({isTrusted:true});
    assert.ok(f.q('.panel.files-only.open .ntpc-files').open);
    assert.deepEqual(f.clicked,['files','files-pdf',key1,key2]);
    assert.equal(f.probe(),false);
  }
});

test('仿造頁面事件、非背景來源、逾時與錯案均不下載',async t=>{
  const forged=await fileEditor(t);
  forged.w.dispatchEvent(new forged.w.MessageEvent('message',{data:{type:'GWL_PROBE',nonce:randomUUID()}}));
  forged.q('.fab-sign').click();
  assert.equal(forged.probe({...forged.sender,tab:{id:1}}),false);
  assert.equal(forged.probe({...forged.sender,url:editorURL}),false);
  // 僅背景領案回覆能啟動下載，探測不夾帶操作。
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(forged.requests,[]);
  assert.deepEqual(forged.clicked,[]);
  for (const change of [{docNo:other},{nonce:randomUUID()},{startedAt:Date.now()-180001},{ok:false},
    {filesOnly:false}]) {
    const f=await fileEditor(t,false,change);
    assert.ok(f.probe());
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(f.clicked,[]);
    assert.equal(f.requests.length,1);
    assert.match(f.q('.status').textContent,/未要求匯出及下載/);
  }
});

test('原函分辨外部網站下載、報名頁面和有驗證參數的連結',t=>{
  const f=setup(t), src=f.at('.ContentEditor');
  function read(text){
    src.querySelector('li').textContent=text;
    return f.w.GW_NTPC_FILES.requirements(src);
  }
  assert.equal(read('請上網報名 https://example.edu.tw/register').outside,false);
  const plan=read('附件請至網站下載 https://example.gov.tw/files/download');
  assert.equal(plan.outside,true);
  assert.deepEqual([...plan.routes.keys()],['https://example.gov.tw/files/download']);
  for(const url of ['http://example.gov.tw/download','https://example.gov.tw/login','https://example.edu.tw/x?token','https://example.gov.tw.evil.test']) {
    const r=read('請至附件下載區 '+url);
    assert.ok(r.outside);assert.equal(r.routes.size,0);
  }
});

for(const mode of ['同案','跨案','跨站','錯誤頁','空檔','讀取期間變更文號']){
  test('清單電子附件逐件核對，不重按原生下載，情境 '+mode,async t=>{
    const f=setup(t,{side:row(key1)});
    if(mode==='同案')f.native('print').dataset.action='開列印';
    const a=f.native(key1).closest('li').querySelector('a[download]');
    const url=new URL('/SPEED30/EditorFileIO/Download/demo/',mode==='跨站'?'https://example.invalid/':editorURL);
    url.searchParams.set('docNumber',mode==='跨案'?other:docNo);
    url.searchParams.set('fileName','示範簡章.pdf');
    a.setAttribute('href',url.href);
    const calls=[],requests=[];
    f.w.fetch=async(href,opts)=>{
      requests.push([href,opts.mode,opts.redirect]);
      if(mode==='讀取期間變更文號')f.at('.desktop-title').textContent='公文文號：'+other;
      const body=mode==='空檔'?'':mode==='錯誤頁'?'<html>error</html>':'%PDF-1.7\n%%EOF';
      return {ok:true,headers:{get:()=>null},arrayBuffer:async()=>new TextEncoder().encode(body).buffer};
    };
    f.w.chrome={runtime:{sendMessage:async msg=>{calls.push(msg.type);return {ok:true};}}};
    const result=await f.w.GW_NTPC_FILES.fromList(f.doc,docNo,()=>true,randomUUID());
    if(['跨案','跨站'].includes(mode))assert.deepEqual(requests,[]);
    else assert.deepEqual(requests,[[url.href,'same-origin','follow']]);
    if(mode==='同案'){
      // 沒有簽核流程也需查一次下載結果，才能沿用本次原檔供一般轉寄。
      assert.deepEqual(calls,['CH_CASE_FILES','GWL_FILE_PLAN','GWL_FILE_BYTES','GWL_FILE_RECEIPT']);
      assert.equal(result.history,'report');
      assert.equal(result.ok,true);
      assert.deepEqual(f.clicked,['files','files-pdf','開列印']);
    }else{
      assert.equal(result.ok,false);assert.ok(!calls.includes('GWL_FILE_BYTES'));
      assert.deepEqual(f.clicked,['錯誤頁','空檔'].includes(mode)?['files','files-pdf']:[]);
    }
  });
}

test('參閱操作手冊不代表缺件，另有附件或連結仍須核對',t=>{
  const f=setup(t),source=f.at('.ContentEditor'),line=source.querySelector('li');
  const check=text=>{line.textContent=text;return f.w.GW_NTPC_FILES.requirements(source);};
  const guide='網站操作問題，請自行下載並參閱「示範系統操作手冊」。';
  assert.equal(check(guide).outside,false);
  assert.equal(check(guide+'另有附件。').outside,true);
  assert.equal(check(guide+'請至網站下載申請表。').outside,true);
  assert.equal(check(guide+'https://example.edu.tw/guide.pdf').outside,true);
  assert.equal(check('請至網站自行下載附件。').outside,true);
});

test('公開直連須為明確指定下載的公開附件，其他網址及有驗證碼的段落只保留指引',t=>{
  const f=setup(t),source=f.at('.ContentEditor'),line=source.querySelector('li');
  const read=(text)=>{line.textContent=text;return f.w.GW_NTPC_FILES.requirements(source);};
  const url='https://example.gov.tw/public/教學簡章.pdf';
  const plan=read('檢附活動簡章，請至以下網址下載 '+url+'。');
  assert.deepEqual([...plan.direct.keys()],[new URL(url).href]);
  line.innerHTML='附件請另行下載 <a href="https://example.edu.tw/files/form.xlsx">表格</a>';
  assert.equal(f.w.GW_NTPC_FILES.requirements(source).direct.size,1);
  for(const label of ['報名網址','附件登入後下載','附件下載驗證碼','附件無須下載','填寫表單下載資料'])
    assert.equal(read(label+' '+url).direct.size,0,label);
  for(const filename of ['1159900001.pdf','名單.pdf','示範秘字第1159900003號.pdf','參加清冊.pdf']) {
    const url='https://example.edu.tw/files/'+filename;
    assert.equal(read('附件請另行下載 '+url).direct.size,1,filename);
    assert.equal(f.w.GW_EDITION.publicAttachment(url).name,'外站_'+filename);
  }
  for(const url of ['https://example.edu.tw/files/a.pdf#x','https://example.gov.tw/files/a.zip',
    'https://example.org.tw/files/form.rtf','https://example.edu.tw/files/a.pdf?id=1']){
    assert.equal(read('附件請另行下載 '+url).direct.size,1,url);
    assert.ok(f.w.GW_EDITION.publicAttachment(url),url);
  }
  for(const text of ['http://example.gov.tw/test.pdf','https://example.gov.tw.evil.test/f.pdf',
    'https://example.edu.tw/login/a.pdf','https://example.edu.tw/files/a.pdf?code=1',
    'https://example.edu.tw/files/%252f.pdf',
    'https://example.gov.tw/files/a.exe.pdf','https://example.gov.tw/files/a.html',
    'https://example.gov.tw/files/a.docm',
    'https://doc2-4.ntpc.gov.tw/files/a.pdf','https://example.edu.tw:8443/files/示範.pdf']){
    assert.equal(read('附件請另行下載 '+text).direct.size,0,text);
    assert.equal(f.w.GW_EDITION.publicAttachment(text),null,text);
  }
});

test('沒有站內附件仍可重開外站附件區，不重複匯出原函、不自動開站或送件',async t=>{
  const f=setup(t,{side:''});
  f.at('.ContentEditor li').textContent='附件請至網站下載 https://example.gov.tw/download';
  f.mount();
  f.w.setTimeout=(fn,ms)=>{assert.equal(ms,180000);};
  await f.press('外站附件');
  const first=f.at('#gw-file-outside');
  assert.ok(first);
  await f.press('外站附件');
  assert.equal(first.isConnected,false);
  assert.ok(f.at('#gw-file-outside'));
  assert.deepEqual(f.clicked,[]);
});

for(const mode of ['長主旨上限','長主旨超限','長主旨完整','長主旨末字不同','長主旨報表截短','匯出時轉圈','歷程稍晚出現','遮罩中換案','遮罩中出現確認窗','齊全','尚無意見','原函下載失敗','換案','清單取消','歷程不符','歷程存檔失敗','匯出中斷']){
  test('承辦列自動存歷程 · '+mode,async t=>{
    const comment='<div class="aside-mod comment-list active"><div class="aside-mod-content"><ul class="comment-list-group">'+
      '<li class="comment-list-item"><div class="commtent-list-item-head"><div class="comment-info">'+
      '<span class="author">測試職稱-測試甲</span><span class="date">115/12/11 09:00</span></div></div>'+
      '<div class="commtent-list-item-body">測試意見。</div></li></ul></div></div>';
    const f=setup(t,{side:'',initial:mode==='尚無意見'?'':comment});
    const subject=mode==='長主旨上限'?'示範活動'.repeat(125):mode==='長主旨超限'?'示範活動'.repeat(125)+'甲':
      mode.startsWith('長主旨')?'示範活動'.repeat(54)+'甲':'示範原函';
    const reportSubject=mode==='長主旨末字不同'?subject.slice(0,-1)+'乙':
      mode==='長主旨報表截短'?subject.slice(0,200):subject;
    f.at('.ContentEditor li').textContent=subject;
    const parent=f.native('print').parentElement;
    f.native('print').removeAttribute('data-action');
    parent.querySelector('a').dataset.action='開列印';
    f.native('print-pdf').textContent='簽辦歷程表';
    f.native('print-pdf').dataset.action='開報表';
    let pending=0;
    f.onClick=name=>{
      if(name==='開列印')parent.querySelector('ul').style.opacity='1';
      if(name!=='files-pdf')return;
      if(mode==='齊全')f.at('.ContentEditor').append('頁次 1');
      if(mode==='歷程稍晚出現'){
        f.at('.comment-list-group').replaceChildren();
        pending=4;
      }else if(mode.startsWith('遮罩中') || mode==='匯出時轉圈'){
        f.show('<div class="k-loading-mask"></div>');
        pending=4;
      }
    };
    f.tick=()=>{
      if(!pending || --pending)return;
      if(mode==='歷程稍晚出現')f.at('.comment-list').outerHTML=comment;
      if(mode==='遮罩中換案')f.at('.desktop-title').textContent='公文文號：'+other;
      if(mode==='遮罩中出現確認窗')f.show('<div role="dialog"><button data-action="send">確認</button></div>');
      f.at('.k-loading-mask')?.remove();
    };
    const sequence=[],writes=[];
    Object.defineProperty(f.w.crypto,'subtle',{value:require('node:crypto').webcrypto.subtle});
    const field=(str,x,y)=>({str,x,y});
    f.w.GongwenParser={readPdf:async()=>({numPages:1,pages:[{page:1,width:595,height:842,items:[
      field('簽辦歷程表',120,800),field('第1頁/共1頁',485,797),
      field('公文文號',30,720),field(mode==='歷程不符'?other:docNo,121,720),
      field('主旨',30,685),field(reportSubject,121,685),field('意見',302,639),
      field('測試職稱',162,620),field('測試甲',205,620),field('測試意見。',278,620),field('115/12/11 09:00',470,620)
    ]}]})};
    const b64=Buffer.from('%PDF-1.7\n示範\n%%EOF').toString('base64');
    f.w.chrome={runtime:{sendMessage:async m=>{
      sequence.push(m.type);
      if(m.type==='GWL_FILE_RECEIPT')return {ok:mode!=='原函下載失敗'};
      if(m.type==='GWL_FILE_CURRENT')return {ok:mode!=='清單取消'};
      if(m.type==='NTPC_HISTORY_EXPORT'){
        if(mode==='換案')f.at('.desktop-title').textContent='公文文號：'+other;
        if(mode==='匯出中斷')throw Error('中斷');
        return {ok:true,b64,canRelease:true};
      }
      if(m.type==='NTPC_MAIL_BYTES')writes.push(m);
      if(m.type==='NTPC_MAIL_DONE')return {ok:mode!=='歷程存檔失敗',received:1};
      return {ok:true};
    }}};
    const r=await f.w.GW_NTPC_FILES.fromList(f.doc,docNo,()=>true,randomUUID());
    assert.equal(r.pdf,true);
    assert.equal(r.ok,true);
    assert.equal(f.clicked.filter(x=>x==='files-pdf').length,1);
    if(mode.startsWith('遮罩中')){
      assert.equal(pending,0);
      assert.equal(sequence.includes('NTPC_HISTORY_EXPORT'),false);
      assert.equal(writes.length,0);
      assert.equal(f.clicked.includes('開報表'),false);
      return;
    }
    const success=mode.startsWith('長主旨') || ['尚無意見','齊全','匯出時轉圈','歷程稍晚出現'].includes(mode);
    const expected=success?'saved':mode==='原函下載失敗'?'receipt':
      ['清單取消','換案'].includes(mode)?'changed':['歷程不符','歷程存檔失敗'].includes(mode)?'verify':'report';
    assert.equal(r.history,expected,sequence.join('/'));
    if(mode==='換案')assert.deepEqual(sequence,['CH_CASE_FILES','GWL_FILE_PLAN','GWL_FILE_RECEIPT','NTPC_HISTORY_WATCH','NTPC_HISTORY_EXPORT']);
    assert.equal(sequence.filter(x=>x==='NTPC_HISTORY_COMPLETE').length,success?1:0);
    assert.equal(sequence.filter(x=>x==='NTPC_HISTORY_EXPORT').length,mode==='原函下載失敗'?0:1);
    assert.equal(writes.length,success||mode==='歷程存檔失敗'?1:0);
    if(writes.length){
      assert.equal(writes[0].name,docNo+'_簽辦歷程表.pdf');
      assert.equal(writes[0].b64,b64);
      assert.deepEqual(sequence,['CH_CASE_FILES','GWL_FILE_PLAN','GWL_FILE_RECEIPT','NTPC_HISTORY_WATCH','NTPC_HISTORY_EXPORT','GWL_FILE_CURRENT','NTPC_MAIL_PLAN','NTPC_MAIL_BYTES','NTPC_MAIL_DONE',...(success?['NTPC_HISTORY_COMPLETE']:[])]);
    }
    assert.doesNotMatch(JSON.stringify(r),/測試甲|測試意見/);
  });
}

test('已決行案件沿用原函後共用歷程：清單補存，再讓 Gmail 附同一份',async t=>{
  const f=setup(t,{side:''});
  const no=docNo,subject='示範原函',bytes=Buffer.from('%PDF-1.7\n%%EOF'),b64=bytes.toString('base64');
  const calls=[],written=[],stats=[];
  f.w.GW_NTPC_STATS={record:k=>stats.push(k)};
  let localHistory;
  const nativePrint=f.native('print');
  nativePrint.dataset.action='開列印';
  f.native('print-pdf').textContent='簽辦歷程表';
  f.native('print-pdf').dataset.action='開報表';
  f.onClick=name=>{if(name==='開列印')nativePrint.nextElementSibling.style.opacity='1';};
  Object.defineProperty(f.w.crypto,'subtle',{value:require('node:crypto').webcrypto.subtle});
  f.w.GongwenParser={readPdf:async()=>({numPages:1,pages:[{items:[{str:'簽辦歷程表',x:30,y:730},{str:'公文文號：'+no,x:30,y:690}]}]})};
  f.w.GW_NTPC_EML={limit:16*1024*1024,verifyOriginal:async()=>true};
  f.w.chrome={runtime:{id:'local',onMessage:{addListener(){},removeListener(){}},sendMessage:async m=>{
    calls.push(m.type);
    if(m.type==='CH_CASE_FILES')return {ok:true,files:[{name:'原函.pdf',b64}],history:localHistory};
    if(m.type==='NTPC_HISTORY_EXPORT')return {ok:true,b64,canRelease:true};
    if(m.type==='NTPC_MAIL_BYTES')written.push(m.name);
    if(m.type==='NTPC_MAIL_DONE'){
      localHistory={name:'簽辦歷程表_決行.pdf',decided:true,b64};return {ok:true,received:1};
    }
    if(m.type==='CH_GMAIL_DRAFT'){
      assert.deepEqual(Array.from(m.files,x=>x.name),['原函.pdf','簽辦歷程表_決行.pdf']);
      assert.equal(m.files[1].b64,localHistory.b64);
      return {ok:true,count:m.files.length};
    }
    return {ok:true};
  }}};
  const fromList=await f.w.GW_NTPC_FILES.fromList(f.doc,no,()=>true,randomUUID(),Date.now(),true);
  assert.equal(fromList.history,'saved',fromList.note||calls.join('/'));
  assert.equal(fromList.added,0);
  assert.deepEqual(written,[no+'_簽辦歷程表_決行.pdf']);
  const mount=f.w.GW_NTPC_FILES.mount(f.doc,f.container,{docNo:no,source:f.at('.ContentEditor'),current:()=>true});
  const mail=mount.mail(subject);
  const draft=await mail.gmail({title:'示範',text:'示範',to:[]},()=>true,()=>true,()=>{},true);
  assert.equal(draft.ok,true,draft.message||calls.join('/'));
  assert.equal(draft.historyMode,'reused');
  assert.deepEqual(stats,['gmail']);
  assert.equal(calls.filter(x=>x==='NTPC_HISTORY_EXPORT').length,1);
  assert.equal(calls.filter(x=>x==='NTPC_HISTORY_COMPLETE').length,1);
  mount();
});

test('清單取回同名附件各自的網址，不重複下載第一份',async t=>{
  const f=setup(t);
  f.native('print').dataset.action='開列印';
  const urls=[key1,key2].map((key,i)=>{
    const a=f.native(key).closest('li').querySelector('a[download]');
    const url=new URL('/SPEED30/EditorFileIO/Download/'+i+'/',editorURL);
    url.searchParams.set('docNumber',docNo);
    url.searchParams.set('fileName','同名.pdf');
    a.setAttribute('href',url.href);
    return url.href;
  });
  const fetched=[];
  f.w.fetch=async href=>{
    fetched.push(href);
    return {ok:true,headers:{get:()=>null},arrayBuffer:async()=>new TextEncoder().encode('%PDF-1.7 '+fetched.length+'\\n%%EOF').buffer};
  };
  f.w.chrome={runtime:{sendMessage:async()=>({ok:true})}};
  await f.w.GW_NTPC_FILES.fromList(f.doc,docNo,()=>true,randomUUID());
  assert.deepEqual(fetched,urls);
});
