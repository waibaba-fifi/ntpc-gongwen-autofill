'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..','extension',f+'.js'),'utf8');
const no='1159900001',subject='轉知「校園閱讀研習」活動訊息，請查照。',name='2531463_修改申請流程.png';
function context(){
  const event={addListener(){}};
  const c=vm.createContext({chrome:{downloads:{onChanged:event,onDeterminingFilename:event}},URL,btoa,atob,TextDecoder,TextEncoder});
  for(const f of ['edition','parser','ntpc-downloads','ntpc-draft-store'])vm.runInContext(read(f),c);
  return c;
}
test('整案命名依序取附件欄、說明、原名、附件編號，不因格式改變用途',()=>{
  const p=context().GongwenParser;
  const files=['1159900001_ATTACH1.pdf','1159900001_ATTACH2.docx','交通路線圖.png','1159900001_ATTACH4.pdf'];
  const given={field:'研習實施計畫（含課表）（'+files[0]+'）',
    body:'附件一：內文別名。附件二：出席回條。'};
  assert.deepEqual(Array.from(p.attachmentNames(files,given)),
    ['研習實施計畫（含課表）.pdf','出席回條.docx','交通路線圖.png','附件4.pdf']);
  const numeric=['1159900001.PDF','24680.png','9900003.xlsx','1234.docx','000001.webp','00123456.odg'];
  assert.deepEqual(Array.from(p.attachmentNames(numeric)),['附件1.PDF','附件2.png','附件3.xlsx','附件4.docx','附件5.webp','附件6.odg']);
  assert.deepEqual(Array.from(p.attachmentNames(['活動訊息.pdf'],{body:'詳如附件一：研習簡章。'})),['研習簡章.pdf']);
  assert.deepEqual(Array.from(p.attachmentNames(['123456.pdf'],{field:'如說明四、六（請至附件下載區下載，驗證碼：範例）'})),['附件1.pdf']);
});
test('同案多件與參考附件不錯配，重名保留兩份，原副檔名不改',()=>{
  const p=context().GongwenParser;
  const files=['1159900001_ATTACH2.pdf','1159900001_ATTACH1.pdf'];
  assert.deepEqual(Array.from(p.attachmentNames(files,{field:'計畫、海報'})),['海報.pdf','計畫.pdf']);
  assert.deepEqual(Array.from(p.attachmentNames(files,{field:'附件一：簡章、附件二：簡章'})),['簡章.pdf','簡章 (1).pdf']);
  assert.deepEqual(Array.from(p.attachmentNames([...files,'單位補充意見.pdf'],{
    references:[false,false,true],body:'附件一：課表。附件二：教材。附件三：學習單。'
  })),['教材.pdf','課表.pdf','單位補充意見.pdf']);
  assert.deepEqual(Array.from(p.attachmentNames(['1159900001_ATTACH1.pdf'],{field:'活動議程.docx'})),['活動議程.pdf']);
});
function directory(items){
  return {kind:'directory',name:'自訂目錄',queryPermission:async()=> 'granted',
    async *entries(){yield*Object.entries(items);},
    async getDirectoryHandle(name){if(items[name])return items[name];throw Object.assign(Error(),{name:'NotFoundError'});}};
}
function file(name,s){
  const bytes=new TextEncoder().encode(s);
  return {kind:'file',getFile:async()=>({name,size:bytes.length,arrayBuffer:async()=>bytes.buffer})};
}
test('相同案件舊日期原函與格式尾碼仍可沿用，新的 Gmail 檔名不帶尾碼',async()=>{
  const c=context(),mainName='1150312函-校園閱讀研習（公文）.pdf';
  const key=c.GW_NTPC_DOWNLOADS.folderFor(no,subject).split('/')[2];
  const old=mainName.replace('.pdf','(PDF).pdf'),annex='研習簡章(PDF).pdf';
  const items={[old]:file(old,'original'),[annex]:file(annex,'attachment')};
  const folder=directory({'115年01月':directory({[key]:directory(items)})});
  const renames=[['12345.pdf','研習簡章.pdf']];
  const local=await c.CH_FOLDER.read(folder,{no,subject,mainName,names:['12345.pdf'],renames});
  assert.equal(local.ok,true);
  assert.equal(atob(local.files[0].b64),'original');
  assert.equal(atob(local.files[1].b64),'attachment');
  const labels=c.GW_EDITION.archiveNames(no,subject,renames);
  assert.equal(labels.original,'原函.pdf');
  assert.equal(labels.attachment('12345.pdf'),'研習簡章.pdf');
});
test('短主旨只用於資料夾，檔案不重複文號和主旨',()=>{
  const c=context(),labels=c.GW_EDITION.archiveNames(no,subject);
  assert.equal(labels.stem,no+'_校園閱讀研習');
  assert.equal(labels.original,'原函.pdf');
  assert.equal(labels.history,'簽辦歷程表.pdf');
  assert.equal(labels.attachment(name),name);
  assert.equal(labels.legacyAttachment(name),no+'_校園閱讀研習_附件_修改申請流程_2531463.png');
  assert.ok(c.GW_NTPC_DOWNLOADS.folderFor(no,subject).endsWith('/'+labels.stem));
});
for(const legacy of [true,false])test('跨月限定同案，沿用原函及附件，歷程只送回原頁待核 '+legacy,async()=>{
  const c=context(),labels=c.GW_EDITION.archiveNames(no,subject);
  const key=c.GW_NTPC_DOWNLOADS.folderFor(no,subject,legacy).split('/')[2];
  const a=legacy?no+'_原函.pdf':labels.original,b=legacy?name:labels.attachment(name);
  const items={[a]:file(a,'pdf'),[b]:file(b,'png'),[labels.history]:file(labels.history,'old')};
  const folder=directory({'115年01月':directory({[key]:directory(items),['1159900002_別案']:directory({'另件.pdf':file('另件.pdf','other')})})});
  const read=()=>c.CH_FOLDER.read(folder,{no,subject,names:[name,'另件.pdf']});
  const r=await read();
  const retitled=await c.CH_FOLDER.read(folder,{no,subject:'主旨重排',names:[name]});
  assert.equal(retitled.reusePath,r.reusePath);
  assert.equal(r.history.name,labels.history);
  const prior=no+'_簽辦歷程表.pdf',next=labels.history.replace('.pdf',' (2).pdf');
  const timed=(name,text,when)=>({kind:'file',getFile:async()=>({...await file(name,text).getFile(),lastModified:when})});
  items[prior]=timed(prior,'old',Date.now()-120000);
  items[next]=timed(next,'updated',Date.now()-30000);
  items['1159900002_簽辦歷程表.pdf']=timed('1159900002_簽辦歷程表.pdf','unrelated',Date.now());
  const local=await read();
  assert.equal(local.history.name,next);
  assert.equal(atob(local.history.b64),'updated');
  assert.equal(local.files.length,3);
  assert.equal(r.reusePath,'公文/115年01月/'+key);
  assert.deepEqual(Array.from(r.files,f=>f?.b64),[btoa('pdf'),btoa('png'),undefined]);
  const copy=b.replace('.png',' (1).png');
  items[copy]=file(copy,'png');
  assert.ok((await read()).ok);
  items[copy]=file(copy,'different');
  assert.equal(atob((await read()).files[1].b64),'png');
});
test('同一案的新舊檔名均能沿用，部分補件仍保留原序號',async()=>{
  const c=context(),names=['1159900001_ATTACH1.pdf','1159900001_ATTACH2.pdf','1159900001_ATTACH3.pdf'];
  const shown=c.GongwenParser.attachmentNames(names,{field:'附件一：簡章、附件二：課表'});
  const renames=names.map((raw,i)=>[raw,shown[i]]);
  const labels=c.GW_EDITION.archiveNames(no,subject,renames);
  const items={};
  for(const [key,contents] of [[labels.stem+'_原函.pdf','main'],[labels.legacyAttachment(names[0]),'first'],[shown[2],'third']]){
    items[key]=file(key,contents);
  }
  const historyName=labels.stem+'_簽辦歷程表.pdf';
  items[historyName]={kind:'file',getFile:async()=>({...await file(historyName,'report').getFile(),lastModified:Date.now()})};
  const folder=directory({'115年01月':directory({[labels.stem]:directory(items)})});
  const read=()=>c.CH_FOLDER.read(folder,{no,subject,names,renames});
  const partial=await read();
  assert.equal(partial.history.name,historyName);
  assert.deepEqual(Array.from(partial.files,x=>x?atob(x.b64):null),['main','first',null,'third']);
  const missing=labels.attachment(names[1]);
  assert.equal(missing,'課表.pdf');
  items[missing]=file(missing,'second');
  assert.deepEqual(Array.from((await read()).files,x=>atob(x.b64)),['main','first','second','third']);
});
function savedCase(){
  const c=context(),labels=c.GW_EDITION.archiveNames(no,subject),items={};
  const key=c.GW_NTPC_DOWNLOADS.folderFor(no,subject).split('/')[2];
  const dir=directory({'115年02月':directory({[key]:directory(items)})});
  const load=(names=[])=>c.CH_FOLDER.read(dir,{no,subject,names});
  const put=(name,text,when,size)=>items[name]={kind:'file',getFile:async()=>({
    ...await file(name,text).getFile(),lastModified:when,
    ...(size?{size,arrayBuffer:async()=>assert.fail('超限前不得讀取檔案內容')}:{})
  })};
  return {load,put,labels,items};
}
test('原始檔名有 (1) 直接沿用，也可辨識同檔的 Chrome 副本',async()=>{
  const {load,put,items}=savedCase();
  const name='說明 (1).pdf',copy='說明 (1) (2).pdf';
  put(name,'original',Date.now());
  assert.equal((await load([name])).files[1].name,name);
  put(copy,'original',Date.now());
  delete items[name];
  assert.equal((await load([name])).files[1].name,copy);
  put(name,'different',Date.now());
  assert.equal(atob((await load([name])).files[1].b64),'different');
});
test('同名或改名後仍可處理本案',async()=>{
  const {load,labels}=savedCase();
  for(const names of [['說明.pdf','說明 (1).pdf'],[name,labels.legacyAttachment(name)],
    [labels.original.replace('.pdf',' (1).pdf')],[labels.history.replace('.pdf','_決行 (2).pdf')]]){
    assert.equal((await load(names)).ok,true);
  }
});
test('歷程超過 24 MiB 及多檔合計超過 16 MiB 都可讀取',async()=>{
  const {load,put,labels}=savedCase(),max=24*1024*1024,at=Date.now();
  put(labels.history,'h'.repeat(max+1),at);
  assert.equal((await load()).ok,true);
  put(labels.original,'pdf',at);
  put(name,'png',at);
  put(labels.history,'h'.repeat(9*1024*1024),at);
  put(name,'p'.repeat(8*1024*1024),at);
  assert.equal((await load([name])).ok,true);
  put(labels.history.replace('.pdf','_決行.pdf'),'new',at);
  assert.equal((await load([name])).history.decided,true);
});
for(const legacy of [false,true])test('歷程按修改時間選最新，同時才優先決行版 '+legacy,async()=>{
  const {load,put,labels}=savedCase(),at=Date.now()-60000;
  const name=(legacy?no+'_簽辦歷程表.pdf':labels.history).replace('.pdf','_決行 (2).pdf');
  put(labels.history,'normal',at);
  put(name,'final',at-1000);
  const ordinary=(await load()).history;
  assert.equal(ordinary.name,labels.history);
  assert.equal(ordinary.decided,undefined);
  for(const when of [at,at+1000]){
    put(name,'final',when);
    const chosen=(await load()).history;
    assert.equal(chosen.name,name);
    assert.equal(chosen.decided,true);
    assert.equal(atob(chosen.b64),'final');
  }
});
test('未授權資料夾與不合法檔名不回傳檔案',async()=>{
 const c=context();
 assert.equal((await c.CH_FOLDER.read(null,{no,subject,names:[]})).reason,'folder');
 assert.equal((await c.CH_FOLDER.read(directory({}),{no,subject,names:['../a.pdf']})).reason,'identity');
});
test('草稿僅給本次新開的 Gmail 收取一次，未帶公文參數，無寄送介面',async()=>{
 const c=context(),id='demo',url='chrome-extension://demo/mail-setup.html';
 c.chrome.runtime={id,getURL:f=>'chrome-extension://demo/'+f};
 c.chrome.storage={local:{get:async key=>{
   assert.equal(key,'gwConfig');
   return {gwConfig:{gmailAccount:' Teacher@Demo.Invalid '}};
 }}};
 c.crypto=require('node:crypto').webcrypto;
 c.setTimeout=f=>f();
 vm.runInContext(read('ntpc-draft-worker'),c);
 assert.equal(c.GW_NTPC_WORK_BUSY.draft(),false);
 const receive=(m,s)=>new Promise(ok=>c.CH_DRAFT_RECEIVE(m,{id,frameId:0,...s},ok));
 let created,got,repeated,other,attempts=0;
 c.chrome.windows={getLastFocused:async()=>({id:1})};
 c.chrome.tabs={create:async entry=>{created=entry;return {id:3};},sendMessage:async(tab,m)=>{
   if(++attempts<=80)throw Error('Receiving end does not exist');
   assert.equal(m.account,'teacher@demo.invalid');
   assert.equal(m.files,undefined);
   assert.equal(m.message,undefined);
   const get=id=>receive({type:'CH_GMAIL_TAKE',nonce:m.nonce},{tab:{id},url:created.url.replace('view=cm&fs=1&tf=1','fs=1&tf=cm')});
   other=await get(4);got=await get(tab);repeated=await get(tab);
   assert.equal(c.GW_NTPC_WORK_BUSY.draft(),true);
   return {ok:true,count:got.files.length};
 }};
 const labels=c.GW_EDITION.archiveNames(no,subject);
 const files=[labels.original,labels.history,labels.attachment(name)].map(name=>({name,b64:btoa('%PDF-1.5 demo')}));
 files.push({name:'活動表格.rtf',b64:btoa('{\\rtf1 sample}')});
 files.push({...files.at(-1)});
 const r=await receive({type:'CH_GMAIL_DRAFT',message:{title:'【小幫手測試】模擬',text:'示範',to:''},files,
   opinionWarning:true,detail:'只供小幫手面板使用'},{url,tab:{id:2}});
 assert.equal(got.files.at(-1).name,'活動表格 (2).rtf');
 assert.equal(got.opinionWarning,true);
 assert.equal(got.detail,undefined);
 assert.ok(r.ok,r.reason);assert.equal(got.files,files);assert.equal(other.ok,false);assert.equal(repeated.ok,false);
 assert.equal(c.GW_NTPC_WORK_BUSY.draft(),false);
 assert.equal(created.url,'https://mail.google.com/mail/u/0/?view=cm&fs=1&tf=1');
});
for(const [account,login,warn] of [
  ['','demo@mail2.chshs.ntpc.edu.tw',false],
  ['','demo@mail2.chshs.ntpc.edu.tw',true],
  ['demo+work@another.example.invalid','Demo+Work@Another.Example.Invalid',false],
  ['test@gmail.com','test@gmail.com',true]
])test('模擬 Gmail 寫信頁 · '+(account?'指定信箱':'沿用舊版')+'，三份附檔及乾淨正文，'+(warn?'另顯示差異提醒':'沒有差異提醒'),async t=>{
 const {JSDOM}=require('jsdom');
 const w=new JSDOM('<title>撰寫 - '+login+' - Gmail</title><input name="subjectbox">'+
   '<div class="Am" contenteditable="true" role="textbox"></div><input type="file" name="Filedata" multiple>'+
   '<button>傳送</button>',{runScripts:'outside-only',url:'https://mail.google.com/mail/u/0/?view=cm&fs=1&tf=1'}).window;
 t.after(()=>w.close());
 const doc=w.document,input=doc.querySelector('[type=file]'),editor=doc.querySelector('.Am');
 if(account && warn){doc.title='撰寫 - Gmail';const button=doc.createElement('button');button.setAttribute('aria-label','Google 帳戶：示範 ('+login+')');doc.body.append(button);}
 const message={title:'示範研習',text:'洽詢信箱 demo@example.invalid',to:''};
 const files=['示範原函.pdf','示範簽辦歷程表.pdf','示範附件.pdf'].map(name=>({name,type:'application/pdf',b64:btoa('%PDF-1.5 demo')}));
 let shadow,listener,sent=0;
 const attach=w.HTMLElement.prototype.attachShadow;
 w.HTMLElement.prototype.attachShadow=function(options){return shadow=attach.call(this,options);};
 w.setTimeout=fn=>queueMicrotask(fn);
 w.DataTransfer=class {files=[];items={add:f=>this.files.push(f)};};
 Object.defineProperty(doc.body,'innerText',{get(){return this.textContent;}});
 Object.defineProperty(input,'files',{value:[],writable:true});
 input.onchange=()=>{
   if(warn){
     doc.querySelector('[name=subjectbox]').value='自行編輯';
     doc.body.append('正在儲存…');
   }
   for(const file of input.files){
   const el=doc.createElement('span');el.className='aZo';el.textContent=warn?'附件…':file.name;doc.body.append(el);
 }};
 doc.querySelector('button').onclick=()=>sent++;
 w.chrome={runtime:{id:'demo',onMessage:{addListener(fn){listener=fn;}},sendMessage:async m=>{
   assert.equal(m.type,'CH_GMAIL_TAKE');
   return {ok:true,message,files,opinionWarning:warn};
 }}};
 w.eval(read('ntpc-gmail'));
 const response=await new Promise(resolve=>listener({type:'CH_GMAIL_OPEN',nonce:'demo',account},{id:'demo'},resolve));
 assert.ok(response.ok,response.reason);
 assert.equal(response.count,3);
 assert.deepEqual(input.files.map(f=>f.name),files.map(f=>f.name));
 assert.equal(doc.querySelector('[name=subjectbox]').value,warn?'自行編輯':message.title);
 assert.equal(editor.textContent,message.text);
 const aside=doc.querySelector('aside');
 assert.equal(!!aside,warn);
 if(warn){
   assert.ok(!editor.contains(aside));
   assert.match(shadow.querySelector('[role=alert]').textContent,/簽核意見有差異.*歷程 PDF/);
   shadow.querySelector('button').click();
   assert.ok(!aside.isConnected);
   assert.equal(editor.textContent,message.text);
 }
 assert.equal(sent,0);
});

for(const [label,account,login] of [
 ['同校另一帳號','teacher@demo.invalid','other@demo.invalid'],
 ['相同尾碼','teacher@demo.invalid','oldteacher@demo.invalid'],
 ['相似網域','teacher@demo.invalid','teacher@demo.invalid.example'],
 ['已指定外校','teacher@demo.invalid','demo@mail2.chshs.ntpc.edu.tw'],
 ['未設定外校','','teacher@demo.invalid']
]) test('第一個 Gmail 帳號不符時，不取公文或附檔 · '+label,async t=>{
 const {JSDOM}=require('jsdom');
 const w=new JSDOM('<title>撰寫 - '+login+' - Gmail</title><input name="subjectbox">'+
  '<div class="Am" contenteditable="true" role="textbox"></div><input type="file" name="Filedata" multiple>',
  {runScripts:'outside-only',url:'https://mail.google.com/mail/u/0/?view=cm&fs=1&tf=1'}).window;
 t.after(()=>w.close());
 let take=0,listener;
 w.setTimeout=fn=>queueMicrotask(fn);
 w.chrome={runtime:{id:'demo',onMessage:{addListener(fn){listener=fn;}},sendMessage:async()=>{take++;}}};
 w.eval(read('ntpc-gmail'));
 const r=await new Promise(resolve=>listener({type:'CH_GMAIL_OPEN',nonce:'demo',account},{id:'demo'},resolve));
 assert.equal(r.reason,account?'account':'stale');
 assert.equal(take,account?0:1);
 assert.equal(w.document.querySelector('[name=subjectbox]').value,'');
 assert.equal(w.document.querySelector('.Am').textContent,'');
 assert.equal(w.document.querySelector('input[type=file]').files.length,0);
});

test('案件資料夾優先完整引號，否則去開頭套語至第一個逗號，保留計畫字樣',async()=>{
  const c=context(),folder=(s,legacy)=>c.GW_NTPC_DOWNLOADS.folderFor(no,s,legacy).split('/')[2];
  const long='跨領域教師數位教學設計與多元評量實務工作坊暨課程成果分享會'.repeat(2);
  for(const [s,title] of [['轉知「甲」計畫','甲'],['檢送研習資訊，請報名『'+long+'』。',long],
    ['檢送教師研習實施計畫，請鼓勵教師參加，請查照。','教師研習實施計畫'],
    ['有關本局轉知'+long+'，請查照。',long],['函轉教師研習。請參閱附件','教師研習']]){
    assert.equal(folder(s),no+'_'+title);
  }
  const s='檢送'+long+'，請查照。',key=folder(s,'short');
  assert.notEqual(key,folder(s));
  const dir=directory({'115年01月':directory({[key]:directory({'原函.pdf':file('原函.pdf','original')})})});
  const local=await c.CH_FOLDER.read(dir,{no,subject:s,names:[]});
  assert.equal(atob(local.files[0].b64),'original');
});
