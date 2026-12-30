'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs');
const {JSDOM}=require('jsdom');
const code=n=>fs.readFileSync(path.join(__dirname,'../extension',n+'.js'),'utf8');
const base='https://doc2-attach.ntpc.gov.tw/ntpc_sodatt/';
const no='1159900001',post='1159900002',token='000SAMPLE';
const data=Buffer.from('%PDF-1.7 demo file');
test('下載區限定同一個新分頁與發起的原 SPEED 文件，無關頁面不取得查詢欄位',async t=>{
  const {w}=sample(t);
  w.eval(code('ntpc-portal'));
  const removed=[];
  const tabs={create:async opt=>{assert.equal(opt.url,base);assert.equal(opt.active,false);return {id:18};},
    get:async()=>({url:base,active:false}),remove:async id=>removed.push(id),
    sendMessage:async(id,m,options)=>{assert.equal(id,18);assert.equal(options.documentId,'results');
      return m.type==='GW_PORTAL_FINISH'?{id:m.id}:{ok:true,name:m.name,b64:'YWJj'};}};
  const mem={};w.TextEncoder=TextEncoder;
  Object.defineProperty(w,'crypto',{value:require('node:crypto').webcrypto});
  const api=w.GW_NTPC_PORTAL.broker(tabs,s=>s.tab.id===17,{get:async()=>mem,set:async data=>Object.assign(mem,data)});
  const editor={frameId:0,tab:{id:17},documentId:'original'};
  const portal={frameId:0,tab:{url:base,id:18},url:base,documentId:'page'};
  const post='12345678A';
  const open=api({type:'GW_PORTAL_OPEN',post,token,no},editor);
  await new Promise(r=>setImmediate(r));
  const hello={type:'GW_PORTAL_HELLO'};
  assert.equal((await api(hello,{...portal,tab:{id:19,url:base}})).ok,false);
  const work=await api(hello,portal);
  assert.equal(work.query.post,post);assert.equal(work.query.token,token);
  const next={...portal,documentId:'results'};
  assert.equal((await api(hello,next)).query,null);
  const id=work.id;
  assert.ok((await api({type:'GW_PORTAL_LIST',id,names:[a,...Array.from({length:40},(_,i)=>i+'.pdf')]},next)).ok);
  const answer=await open;
  assert.ok(answer.ok);assert.ok(!JSON.stringify(answer).includes(token));
  const read={type:'GW_PORTAL_READ',no,id,name:a};
  assert.equal((await api(read,{...editor,documentId:'replaced'})).ok,false);
  assert.equal((await api({...read,name:extra},editor)).ok,false);
  assert.equal((await api(read,editor)).b64,'YWJj');
  assert.equal((await api({...read,type:'GW_PORTAL_REUSE',b64:'YWJj'},editor)).ok,true);
  assert.equal((await api({...read,type:'GW_PORTAL_REUSE',b64:'YQ=='},editor)).ok,false);
  const first='A'.repeat(4*1024*1024);
  tabs.sendMessage=async(id,m)=>m.type==='GW_PORTAL_FINISH'?{id:m.id}:
    {ok:true,name:m.name,b64:m.offset?'YWJj':first,more:!m.offset};
  await api(read,editor);
  await api({...read,offset:3*1024*1024},editor);
  assert.equal((await api({...read,type:'GW_PORTAL_REUSE',b64:first+'YWJj'},editor)).ok,true);
  assert.equal((await api({...read,type:'GW_PORTAL_REUSE',b64:first+'YQ=='},editor)).ok,false);
  assert.doesNotMatch(JSON.stringify(mem),/SAMPLE|\.pdf|YWJj/);
  assert.ok((await api({type:'GW_PORTAL_CLOSE',id,no},editor)).ok);
  await new Promise(r=>setImmediate(r));
  assert.deepEqual(removed,[18]);
});
for(const scenario of ['正常','同時補兩件','換案','缺附件','上傳失敗','上傳大小不符','改名與欄數變動','重畫','切換分頁'])test('簽辦前只補缺件、存附件成功即接續 · '+scenario,async t=>{
  const missing=scenario==='同時補兩件'?[b,'第三份.pdf']:[b];
  const {w,doc,q,calls,attach}=sample(t,makeRow(a)+makeRow(extra,'會'),[a,...missing]);
  const field=q('[data-before="附件："]');
  field.textContent=field.textContent.replace('如說明四、六','如說明三');
  const steps=[];
  w.GW_SPEED_OPINION={inspect:()=>({ok:true})};
  w.DataTransfer=class{files=[];items={add:file=>this.files.push(file)}};
  doc.body.insertAdjacentHTML('afterbegin','<ul class="nav-list"><li class="sg-btn"><a id="files"><span class="sg-btn-txt">附件</span></a></li>'+
    '<li class="sg-btn"><a id="save"><span class="sg-btn-txt">存檔</span></a></li></ul>');
  const row=missing.map(name=>'<tr class="k-master-row"><td></td><td></td><td></td><td></td><td>簡稱</td><td>'+name+'</td><td>'+
      (scenario==='上傳大小不符'?300:data.length)+' B</td><td>參考附件</td></tr>').join('');
  let uploaded=false;
  q('#files').onclick=()=>{
    steps.push('附件');
    doc.body.insertAdjacentHTML('beforeend','<div class="k-overlay"></div><div class="k-window"><div id="tempPopWindow">'+
      '<div class="attchment-box"><span role="listbox">參考附件</span><input id="selectfiles" type=file multiple></div>'+
      '<div id="attachment-grid"><div class="k-grid-content"><table><tbody>'+(uploaded?row:'')+'</tbody></table></div></div>'+
      '<a class="btn btn-primary">確定</a><a class="btn">關閉</a></div></div>');
    const input=q('#selectfiles');Object.defineProperty(input,'files',{value:[],writable:true});
    input.onchange=()=>{
      assert.deepEqual(Array.from(input.files,f=>f.name),missing);
      steps.push('上傳');
      if(scenario==='換案')q('.desktop-title').textContent='公文文號：'+post;
      if(scenario==='切換分頁')Object.defineProperty(doc,'hidden',{value:true});
      if(scenario==='重畫'){
        for(const el of [q('.desktop-title'),q('.ContentEditor'),q('#attachment-grid')])el.replaceWith(el.cloneNode(true));
      }
      if(scenario==='上傳失敗')q('#attachment-grid').append('上傳失敗');
      if(scenario!=='缺附件')q('tbody').innerHTML=scenario==='改名與欄數變動'?'<tr class="k-master-row"><td>原站另取名.pdf</td></tr>':row;
    };
    const close=()=>{q('.k-window').remove();q('.k-overlay').remove();};
    q('.btn-primary').onclick=()=>{steps.push('確定');uploaded=true;close();};
    q('.btn:not(.btn-primary)').onclick=()=>{steps.push('關閉');close();};
  };
  q('#save').onclick=()=>{
    steps.push('存檔');
    // 存檔成功後，原站側欄尚未更新。
    doc.body.insertAdjacentHTML('beforeend','<div class="k-window">存檔成功<button type="button">關閉</button></div>');
    q('.k-window button').onclick=()=>q('.k-window').remove();
  };
  const res=await attach();
  if(!['缺附件','換案','上傳失敗'].includes(scenario)){
    assert.equal(res,true);
    assert.deepEqual(steps,['附件','上傳','確定','存檔']);
    assert.equal(w.GW_SPEED_RECEIPT.portalInfo(q('.ContentEditor'),no).ready,true);
    if(scenario!=='重畫')assert.equal(await attach(),true);
  }else{assert.notEqual(res,true);assert.deepEqual(steps,['附件','上傳']);}
  assert.deepEqual(calls,['GW_PORTAL_OPEN','CH_CASE_FILES',...missing.flatMap(n=>['GW_PORTAL_READ',n]),'GW_PORTAL_CLOSE']);
});
const makeRow=(name,role='承',id=no)=>'<li class="doc-sub-list-item style-7"><span class="doc-sub-list-content"><span class="doc-sub-list-label" data-before="'+role+'">參考附件</span>'+
  '<a href="/SPEED30/EditorFileIO/Download/sample/?docNumber='+id+'&amp;Sequence='+encodeURIComponent(name)+'&amp;fileName='+encodeURIComponent(name)+'">手打簡稱</a></span>'+
  '<span class="doc-sub-list-btn-list"><button class="icon-download" type="button"></button></span></li>';
const a='研習課程表.pdf',b='說明資料.pdf',extra='其他資料.pdf';
for(const kind of ['部分失效','已夾回','下載區補件','補件時同案補排','下載區失效','內會參考附件','無下載區','下載區同名','同名兩筆'])test('承辦存檔原函與參考附件 · '+kind,async t=>{
  const local=['內會參考附件','無下載區','下載區同名','同名兩筆'].includes(kind);
  const f=sample(t,makeRow(a,local?'參':'承')+makeRow(extra,'會')+(kind==='已夾回'?makeRow(b):'')+
    (kind==='同名兩筆'?makeRow(a,'核').replace('Sequence=', 'Sequence=2'):'')+makeRow('其他案件.pdf','會','1159900009'),kind==='下載區同名'?[a]:kind==='部分失效'?[a,'失效件.pdf',b]:[a,b]);
  if(kind==='無下載區'||kind==='同名兩筆')f.q('[data-before="附件："]').textContent='詳見說明';
  const {doc,w,calls}=f;
  doc.body.insertAdjacentHTML('afterbegin','<ul class="nav-list"><li><a id="navtop-dropdownmenulink">檔案處理</a>'+
    '<ul class="dropdown-menu nav-sub" style="opacity:1"><li class="nav-item"><a id="pdf">匯出PDF</a></li></ul></li></ul>');
  let count=0;
  f.q('#pdf').onclick=()=>++count;
  const bytes=[],send=w.chrome.runtime.sendMessage;
  w.chrome.runtime.sendMessage=async msg=>{
    if(['內會參考附件','下載區失效'].includes(kind) && msg.type==='GW_PORTAL_OPEN')return {ok:false};
    if(kind==='部分失效' && msg.type==='GW_PORTAL_READ' && msg.name==='失效件.pdf')return {ok:false};
    if(kind==='補件時同案補排' && msg.type==='GW_PORTAL_OPEN')f.src.append('頁次 1');
    if(msg.type==='GWL_FILE_BYTES'||msg.type==='NTPC_MAIL_BYTES')bytes.push(msg.name);
    if(msg.type==='NTPC_MAIL_DONE')return {ok:true,received:1};
    return send(msg);
  };
  const steps=[];
  const result=await f.files.fromList(doc,no,()=>true,w.crypto.randomUUID(),Date.now(),false,s=>steps.push(s));
  assert.ok(steps.some(s=>s.includes('正在存附件')));
  assert.ok(steps.some(s=>s.includes('匯出原函')));
  assert.ok(result.pdf,result.note);
  assert.equal(count,1);
  assert.equal(result.outside,['部分失效','下載區失效','內會參考附件'].includes(kind));
  assert.deepEqual(bytes,kind==='同名兩筆'?[a,extra,'研習課程表 (1).pdf']:local||kind==='下載區失效'?[a,extra]:kind==='已夾回'?[a,b,extra]:[a,extra,b]);
  const expected=kind.includes('補件')||kind==='部分失效'?1:0;
  assert.equal(calls.filter(c=>c==='GW_PORTAL_READ').length,expected);
  assert.equal(calls.filter(c=>c==='GW_PORTAL_OPEN').length,['下載區失效','內會參考附件','無下載區','同名兩筆'].includes(kind)?0:1);
});
function sample(t,rows=makeRow(a)+makeRow(b)+makeRow(extra,'會'),names=[a,b]){
  const w=new JSDOM('<body class="editor-normal"><div class="desktop-title noselect">公文文號：'+no+'</div>'+
    '<div class="ContentEditor"><div data-before="發文字號：">示例字第'+post+'號</div>'+
    '<div data-before="附件：">如說明四、六（請至附件下載區 '+base+' 下載檔案，驗證碼：'+token+'）</div>'+
    '<ul><li data-before="主旨：">示例研習活動。</li><li data-before="說明："><br></li><li><ul>'+
    '<li class="item-1" data-before="一、">研習議程如下，請參附件：</li><li class="item-1"><ul>'+
    '<li class="item-1" data-before="(一)">研習報名。</li><li class="item-1">報名網址：https://example.edu.tw/event</li>'+
    '<li class="item-1" data-before="(二)">附講義。</li></ul></li><li class="item-1" data-before="二、">請聯絡主辦單位，電話：(02)0000-0000分機1234，電子郵件：demo@example.edu.tw。</li>'+
    '</ul></li></ul></div><div class="doc-item-info u-scrollable"><div class="doc-title">來文1</div>'+
    '<ul class="doc-sub-list dropdown-menu">'+rows+'</ul></div><div id="panel"></div></body>',
    {url:'https://doc2-4.ntpc.gov.tw/SPEED30/SUPERDESK/SUPERDESK/Editor',runScripts:'outside-only',pretendToBeVisual:true}).window;
  const doc=w.document, q=s=>doc.querySelector(s),src=q('.ContentEditor'),calls=[];
  t.after(()=>w.close());
  w.HTMLElement.prototype.getClientRects=function(){return this.isConnected?[{}]:[];};
  const style=w.getComputedStyle.bind(w);
  w.getComputedStyle=(el,p)=>p?{content:JSON.stringify(el.dataset.before||'')}:style(el);
  const later=w.setTimeout.bind(w);
  w.setTimeout=(fn,ms)=>later(fn,ms>=3000?ms:1);
  for(const n of ['edition','parser','notice','notice-files','speed-reader','speed-receipt','speed-flow','ntpc-files'])w.eval(code(n));
  w.fetch=async url=>{calls.push(new URL(url).searchParams.get('fileName'));return new Response(data);};
  w.chrome={runtime:{sendMessage:async m=>{
    calls.push(m.type);
    if(m.type==='GW_PORTAL_OPEN'){
      assert.equal(m.post,post);assert.equal(m.token,token);assert.equal(m.no,no);
      return {ok:true,id:'demo',names};
    }
    if(m.type==='GW_PORTAL_READ'){calls.push(m.name);return {ok:true,b64:data.toString('base64')};}
    return {ok:true};
  }}};
  const files=w.GW_NTPC_FILES,checks=w.GW_SPEED_RECEIPT;
  return {w,doc,q,src,calls,files,checks,
    notice:()=>files.forNotice(doc,no,src,()=>true),
    attach:()=>files.attachPortal(doc,no,src,()=>true,()=>{})};
}
test('已夾回兩份，另有會辦附件，陳核、寄信及公告共用同案連結，免重查下載區',async t=>{
  const f=sample(t),{w,doc,q,src,checks,files}=f;
  const letter=w.GW_SPEED_READER.readNotice(doc);
  assert.ok(letter.ok,letter.message);
  assert.match(letter.body,/請參附件：/);assert.match(letter.body,/https:\/\/example.edu.tw/);
  assert.match(letter.body,/demo@example.edu.tw/);assert.doesNotMatch(letter.body,/驗證碼|SAMPLE|sodatt/);
  const announcement=w.GW_NOTICE.prepare({title:letter.subject,body:letter.body,mode:'html',code:Object.keys(w.GW_NOTICE.categories)[0]});
  assert.ok(announcement.ok,announcement.message);
  assert.equal(await f.attach(),true);
  assert.equal(checks.portalInfo(src,no).ready,true);
  assert.equal(await f.attach(),true);
  assert.equal(files.requirements(src).outside,false);
  const tools=files.mount(doc,q('#panel'),{docNo:no,source:src,current:()=>true});
  const mail=tools.mail(letter.subject);
  assert.deepEqual(Array.from(mail.choices,x=>x.name),['原函.pdf',a,b]);
  assert.deepEqual(f.calls.splice(0),['GW_PORTAL_OPEN','GW_PORTAL_CLOSE']);
  const result=await f.notice();
  assert.deepEqual(Array.from(result.files,x=>x.name),[a,b]);
  assert.deepEqual(f.calls,[a,b]);assert.equal(result.outside,false);
  q('.doc-sub-list-label').dataset.before='會';
  assert.equal(checks.portalInfo(src,no).ready,false);
});
test('下載區已夾回的秘字第函與議程皆可送校網，不需重抓或加入會辦附件',async t=>{
  const letter='示範校秘字第1159900003號.pdf';
  const f=sample(t,makeRow(letter)+makeRow(b)+makeRow(extra,'會'),[letter,b]);
  const packet=await f.notice();
  assert.deepEqual(f.calls,['GW_PORTAL_OPEN','GW_PORTAL_CLOSE',letter,b]);
  assert.equal(packet.skipped,0);
  const picked=f.w.GW_NOTICE_FILES.unpack(packet);
  assert.equal(picked.issue,'');
  assert.deepEqual(Array.from(picked.files,file=>file.name),[letter,b]);
});
test('沒有固定句、來源不明、非承辦、其他文號、非新北下載站不混入',t=>{
  const f=sample(t,makeRow(a,'會')+makeRow(b,'')+makeRow(extra,'核'));
  const info=()=>f.checks.portalInfo(f.src,no);
  assert.equal(info().rows.length,0);
  const list=f.q('.doc-sub-list');
  list.innerHTML=makeRow(a,'承',post);assert.equal(info().rows.length,0);
  list.innerHTML=makeRow(a).replace('/SPEED30','https://example.invalid/SPEED30');assert.equal(info().rows.length,0);
  list.innerHTML=makeRow(a);f.q('[data-before="附件："]').textContent='如說明';
  assert.equal(info(),null);
});
test('查詢只取缺少的一份，既有「承」沿用，寄信與校網不會加上「會」',async t=>{
  const f=sample(t,makeRow(a)+makeRow(extra,'會'));
  const result=await f.notice();
  assert.ok(result.ok);assert.deepEqual(Array.from(result.files,r=>r.name),[a,b]);
  assert.deepEqual(f.calls,['GW_PORTAL_OPEN',a,'GW_PORTAL_READ',b,'GW_PORTAL_CLOSE']);
  assert.equal(f.files.requirements(f.src).outside,false);
  const tools=f.files.mount(f.doc,f.q('#panel'),{docNo:no,source:f.src,current:()=>true});
  assert.deepEqual(Array.from(tools.mail('示例研習活動').choices,x=>x.name),['原函.pdf',a,b]);
});
test('已附齊可直接下載的檔案時仍提醒手動件，且公告保留既有附件',async t=>{
  const f=sample(t,makeRow(a),[a]);
  const send=f.w.chrome.runtime.sendMessage;
  f.w.chrome.runtime.sendMessage=async m=>m.type==='GW_PORTAL_OPEN'?
    {...await send(m),skipped:['另取.ods']}:send(m);
  const packet=await f.notice();
  assert.equal(packet.files.length,1);
  assert.equal(packet.outside,true);
  assert.ok(f.calls.includes('GW_PORTAL_CLOSE'));
});
test('下載區查詢失敗仍整理已有來文，保留外站提示',async t=>{
  const f=sample(t,makeRow(a),[]);
  const packet=await f.notice();
  assert.equal(packet.files.length,1);
  assert.equal(packet.outside,true);
});
test('下載區原生查詢與同源讀檔，驗證資料不在網址，不接受其他網站',async t=>{
  const w=new JSDOM('<form id="frmMain" method="post"><input type=text id="txtQueryPostCode"><input type=text id="txtQueryToken">'+
    '<input type=button id="btnClick" value="查詢"></form>',{url:base,runScripts:'outside-only'}).window;
  t.after(()=>w.close());let count=0,listener;
  const doc=w.document;
  w.HTMLElement.prototype.getClientRects=()=>[{}];
  w.chrome={runtime:{sendMessage:async()=>({ok:false})}};w.eval(code('ntpc-portal'));
  doc.querySelector('#btnClick').onclick=()=>{
    ++count;assert.equal(doc.querySelector('#txtQueryPostCode').value,post);
    assert.equal(doc.querySelector('#txtQueryToken').value,token);assert.equal(doc.URL,base);
    doc.body.insertAdjacentHTML('beforeend','<table><tr><td>'+a+'</td><td><a href="./Download.aspx?item=1">下載</a></td></tr>'+
      '<tr><td>其他.pdf</td><td><a href="https://example.invalid/x">下載</a></td></tr></table>');
  };
  const runtime={id:'demo',onMessage:{addListener:f=>listener=f},sendMessage:async m=>{
    if(m.type==='GW_PORTAL_HELLO')return {ok:true,id:'job',query:{post,token}};
    assert.deepEqual([...m.names],[a]);return {ok:true};
  }};
  await w.GW_NTPC_PORTAL.run(doc,runtime);
  assert.equal(count,1);
  const get=()=>new Promise(resolve=>listener({type:'GW_PORTAL_BYTES',id:'job',name:a},{id:'demo'},resolve));
  w.fetch=async()=>new Response(data);
  w.AbortSignal=AbortSignal;
  assert.equal((await get()).b64,data.toString('base64'));
  w.fetch=async()=>new Response('<html>錯誤</html>');
  assert.equal((await get()).ok,false);
});

for(const [field,existing,names,missing] of [
  ['如說明三',[],[a,b,'第三份.pdf'],[a,b,'第三份.pdf']],
  ['如說明三',[a],[a,b,'第三份.pdf'],[b,'第三份.pdf']],
  ['共1件',[a],[a,b],[b]],
  ['共5件',[a],[a,b],[b]],
  ['如說明三',['附件-甲.pdf'],['附件_甲.pdf','附件-甲.pdf'],['附件_甲.pdf']]
])test('下載區逐件補齊 '+field+' 已附 '+existing.length+' 件 '+names[0],async t=>{
  const f=sample(t,existing.map(n=>makeRow(n)).join('')+makeRow(extra,'會'),names);
  const label=f.q('[data-before="附件："]');
  label.textContent=label.textContent.replace('如說明四、六',field);
  const packet=await f.notice();
  assert.ok(packet.ok);
  assert.deepEqual(Array.from(packet.files,x=>x.name).sort(),[...names].sort());
  assert.deepEqual(f.calls.filter((v,i)=>f.calls[i-1]==='GW_PORTAL_READ'),missing);
  assert.equal(f.files.requirements(f.src).expected,names.length);
});

test('下載區同名不同連結各取一份，同網址不重抓，大檔跨 24 MiB 分段接回',async t=>{
  const {w,doc}=sample(t);
  w.eval(code('ntpc-portal'));
  w.AbortSignal=AbortSignal;
  w.btoa=text=>Buffer.from(text,'latin1').toString('base64');
  doc.body.innerHTML='<table>'+[1,2,2].map(i=>'<tr><td>計畫.pdf</td><td><a href="'+base+'Download.aspx?item='+i+'">下載</a></td></tr>').join('')+'</table>';
  doc.querySelector('tbody').insertAdjacentHTML('beforeend','<tr><td>手動件.pdf</td><td><button>下載</button></td></tr>');
  let listener;
  const runtime={id:'demo',onMessage:{addListener:f=>listener=f},sendMessage:async m=>{
    if(m.type==='GW_PORTAL_HELLO')return {ok:true,id:'job'};
    assert.deepEqual([...m.skipped],['手動件.pdf']);
    assert.deepEqual([...m.names],['計畫.pdf','計畫 (1).pdf']);return {ok:true};
  }};
  await w.GW_NTPC_PORTAL.run(doc,runtime);
  const large=Buffer.alloc(24*1024*1024+17,77);data.copy(large);
  const calls=[];
  w.fetch=async url=>{calls.push(url);return new Response(url.endsWith('=1')?large:data);};
  for(const [name,expected] of [['計畫.pdf',large],['計畫 (1).pdf',data]]){
    let offset=0;
    for(;;){
      const response=await new Promise(reply=>listener({type:'GW_PORTAL_BYTES',id:'job',name,offset},{id:'demo'},reply));
      assert.ok(response.ok);
      const part=Buffer.from(response.b64,'base64');
      assert.ok(part.equals(expected.subarray(offset,offset+part.length)));
      offset+=part.length;
      if(!response.more)break;
    }
    assert.equal(offset,expected.length);
  }
  assert.deepEqual(calls,[base+'Download.aspx?item=1',base+'Download.aspx?item=2']);
});
test('清單重畫換連結及晚到的無 href 按鈕均依最終下載列取檔',async t=>{
  const w=new JSDOM('<body><table><tr><td>計畫.doc</td><td><a href="Download.aspx?id=1">下載</a></td></tr></table></body>',
    {url:base,runScripts:'outside-only'}).window;
  t.after(()=>w.close());
  w.HTMLElement.prototype.getClientRects=()=>[{}];
  w.chrome={runtime:{sendMessage:async()=>({ok:false})}};w.eval(code('ntpc-portal'));
  let files,listener;
  const runtime={id:'demo',onMessage:{addListener:f=>listener=f},sendMessage:async m=>{
    if(m.type==='GW_PORTAL_HELLO')return {ok:true,id:'job'};
    files=m;return {ok:true};
  }};
  w.setTimeout(()=>{
    w.document.querySelector('a').href='UpdateFileDownload.aspx?id=2';
    w.document.querySelector('tbody').insertAdjacentHTML('beforeend','<tr><td>表格.ods</td><td><button>下載</button></td></tr>');
    w.document.querySelector('button').setAttribute('onclick',"window.open('OpenFile.ashx?id=3')");
  },80);
  await w.GW_NTPC_PORTAL.run(w.document,runtime);
  assert.deepEqual([...files.names],['計畫.doc','表格.ods']);
  assert.deepEqual([...files.skipped],[]);
  w.AbortSignal=AbortSignal;
  let url;
  w.fetch=async u=>{url=u;return new Response('示範舊版文件');};
  const r=await new Promise(resolve=>listener({type:'GW_PORTAL_BYTES',id:'job',name:'計畫.doc'},{id:'demo'},resolve));
  assert.equal(r.ok,true);assert.equal(url,base+'UpdateFileDownload.aspx?id=2');
});
test('原函按順序組合下載區的分段內容',async t=>{
  const f=sample(t,'',[a]);
  const api=f.w.chrome.runtime,send=api.sendMessage,offsets=[];
  api.sendMessage=async m=>{
    if(m.type!=='GW_PORTAL_READ')return send(m);
    offsets.push(m.offset);
    return {ok:true,b64:data.subarray(m.offset,m.offset+9).toString('base64'),more:m.offset+9<data.length};
  };
  const packet=await f.notice();
  assert.deepEqual(offsets,[0,9]);
  assert.equal(packet.files[0].b64,data.toString('base64'));
});
test('下載區 OpenFile 按鈕直接讀兩份 PDF 及一份 ODS，略過其他站及重複網址',async t=>{
  const w=new JSDOM('<body></body>',{url:base,runScripts:'outside-only'}).window;
  t.after(()=>w.close());
  w.HTMLElement.prototype.getClientRects=()=>[{}];
  w.chrome={runtime:{sendMessage:async()=>({ok:false})}};w.eval(code('ntpc-portal'));
  const names=['計畫.pdf','補充.pdf','試算.ods'];
  const table=w.document.body.appendChild(w.document.createElement('table'));
  for(const [i,name] of [...names,'重複.pdf','外站.pdf'].entries()){
    const el=w.document.createElement('a');
    el.href="javascript:__doPostBack('test','')";
    el.setAttribute('onclick',"javascript:window.open('"+(i===4?'https://example.invalid/':'')+"OpenFile.ashx?key="+(i===3?0:i)+"');return false;");
    const row=table.insertRow();
    row.insertCell().textContent=String(i+1);
    el.textContent=name;row.insertCell().append(el);
  }
  const files=w.GW_NTPC_PORTAL.scan(w.document);
  assert.deepEqual([...files.keys()],names);
  assert.deepEqual([...files.skipped],['外站.pdf']);
  let listener;
  const runtime={id:'demo',onMessage:{addListener:f=>listener=f},sendMessage:async m=>m.type==='GW_PORTAL_HELLO'?{ok:true,id:'demo'}:{ok:true}};
  await w.GW_NTPC_PORTAL.run(w.document,runtime);
  w.AbortSignal=AbortSignal;
  const got=[];w.fetch=async url=>{got.push(String(url));return new Response(got.length===3?'PK-ods':data);};
  for(const name of names){
    const reply=await new Promise(r=>listener({type:'GW_PORTAL_BYTES',id:'demo',name},{id:'demo'},r));
    assert.ok(reply.ok);
  }
  assert.deepEqual(got,names.map((_,i)=>base+'OpenFile.ashx?key='+i));
});
for(const reuse of [false,true])test('內會兩份既有附件，下載區延遲不擋原函與歷程，第三份'+(reuse?'沿用':'補存'),async t=>{
  const third='附件三.ods',f=sample(t,makeRow(a)+makeRow(b),[a,b,third]);
  const {doc,w}=f;
  doc.body.insertAdjacentHTML('afterbegin','<ul class="nav-list"><li><a id="navtop-dropdownmenulink">檔案處理</a>'+
    '<ul class="dropdown-menu nav-sub" style="opacity:1"><li class="nav-item"><a id="pdf">匯出PDF</a></li></ul></li></ul>');
  let release,read=0,history=false;
  const hold=new Promise(r=>release=r),steps=[],saved=[],send=w.chrome.runtime.sendMessage;
  f.q('#pdf').onclick=()=>steps.push('pdf');
  w.chrome.runtime.sendMessage=async msg=>{
    if(msg.type==='GW_PORTAL_OPEN')await hold;
    if(msg.type==='CH_CASE_FILES' && msg.names.includes(third) && reuse)return {ok:true,files:[null,null,null,{b64:'UEs='}]};
    if(msg.type==='GW_PORTAL_READ'){read++;return {ok:true,b64:'UEs='};}
    if(msg.type==='NTPC_MAIL_DONE')return {ok:true,received:1};
    if(msg.type==='GWL_FILE_BYTES'||msg.type==='NTPC_MAIL_BYTES')saved.push(msg.name);
    return send(msg);
  };
  const result=await f.files.fromList(doc,no,()=>true,w.crypto.randomUUID(),Date.now(),false,s=>{
    if(s.includes('處理簽辦歷程'))history=true;
    if(s.includes('原函已處理'))release();
  });
  assert.ok(history);assert.deepEqual(steps,['pdf']);assert.ok(result.ok);assert.equal(result.outside,false);
  assert.equal(read,reuse?0:1);assert.equal(result.portalSaved,reuse?0:1);assert.equal(result.portalReused,reuse?1:0);
  assert.deepEqual(saved,reuse?[a,b]:[a,b,third]);
});
