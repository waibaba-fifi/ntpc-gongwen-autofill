// 假資料與封閉測試頁，所有開窗及剪貼簿操作由記憶體替身接收。
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
function create(t,mail) {
  const w = new JSDOM('<main><button>開啟</button></main>',{
    runScripts:'outside-only',pretendToBeVisual:true
  }).window;
  t.after(()=>w.close());
  const doc=w.document;
  let shadow, fresh=true;
  const actions=new WeakMap(), calls=[], copied=[], records=[], files=[];
  const base=w.HTMLElement.prototype, attach=base.attachShadow, bind=base.addEventListener;
  base.attachShadow=function(opts){ assert.equal(opts.mode,'closed');return shadow=attach.call(this,opts); };
  base.addEventListener=function(type,fn,...rest){
    if(type==='click')actions.set(this,fn);
    bind.call(this,type,fn,...rest);
  };
  w.open=(...args)=>calls.push(args);
  w.navigator.clipboard={writeText:async s=>copied.push(s)};
  w.GW_NTPC_STATS={record:k=>records.push(k)};
  for (const file of ['edition.js','parser.js','notice.js','ntpc-notify.js'])
    w.eval(readFileSync(path.join(__dirname,'../extension',file),'utf8'));
  w.GW_EMAIL_GROUPS=[{name:'示範群組',to:'one@example.invalid, two@example.invalid'}];
  const parent=doc.querySelector('main'), button=doc.querySelector('button');
  const source={mail,subject:'示範研習',body:'一、活動時間：116年6月12日下午2時至4時。\n二、地點：示範教室。',
    speed:'速件',docNo:'1159900001',current:()=>fresh,files:()=>files.push('查看')};
  const open=()=>w.GW_NTPC_NOTIFY.open(doc,parent,button,source);
  const ui=open();
  const $=s=>shadow.querySelector('.'+s);
  const press=s=>actions.get($(s))({isTrusted:true});
  const edit=(s,v)=>{ $(s).value=v; $(s).dispatchEvent(new w.Event('input')); };
  return {w,$,press,edit,ui,open,source,calls,copied,records,files,button,expire:()=>{fresh=false;}};
}
function exampleMail(gmail){
  return {gmail,choices:[{name:'示範原函.pdf',pdf:true,disabled:true},{name:'示範指引.png'}],
    history:async()=>{},saveDraft:async()=>{},forwardDraft:async()=>{}};
}
test('中和高中寄信僅一份附件清單。展開更多功能也沒有重複存檔、本機郵件檔或純文字信箱',async t=>{
  const {$,press,edit,copied,ui}=create(t,exampleMail(async()=>{}));
  const more=$('mail-more');
  assert.equal(more.tagName,'DETAILS');
  assert.equal(more.querySelector('summary').textContent,'更多功能');
  assert.equal(more.open,false);
  assert.deepEqual([...$('mail-main').children].map(el=>el.textContent),['寄信','開啟資料夾','加入日曆']);
  assert.equal($('mail-folder').hidden,true);
  for(const cls of ['recipient','group','subject','body','mail-summary','mail-gmail','mail-folder','calendar','feedback']){
    assert.equal($(cls).closest('details'),null,cls);
  }
  for(const cls of ['mail-local','mail-picks','mail-choice','mail-save','mail-approval','mail-forward','mail-eml','mailto','gmail']){
    assert.equal($(cls),null,cls);
  }
  for(const cls of ['mail-history-only','history-pdf','copy','copy-html','copy-number','files']){
    assert.equal($(cls).closest('details'),more,cls);
  }
  assert.deepEqual([...more.querySelectorAll('button')].map(b=>b.textContent),
    ['只存簽辦歷程','複製內文','複製無障礙 HTML','複製文號與主旨','查看原函與附件']);
  assert.doesNotMatch(more.textContent,/\.eml|本機存檔|預設信箱|Gmail 純文字|勾選附件/);
  assert.equal($('mail-summary').querySelectorAll('li').length,3);
  assert.match($('mail-summary').textContent,/原函.*簽辦歷程表.*指引/);
  assert.equal($('mail-summary').classList.contains('confirmed'),false);
  assert.equal(ui.completed(),false);
  edit('body','示範文字');
  more.querySelector('summary').click();
  assert.ok(more.open);
  await press('copy');
  assert.deepEqual(copied,['示範文字']);
  more.querySelector('summary').click();
  assert.equal(more.open,false);
  assert.equal($('body').value,'示範文字');
});
test('核對成功才顯示 Gmail 實際檔名及同案資料夾，進度及結果各只顯示一次',async t=>{
  const fileNames=['示範原函_核對.pdf','示範簽辦歷程表.pdf','附件_示範指引.png'];
  let opened=0;
  const {$,ui,press,edit,expire}=create(t,exampleMail(async (message,current,report,say)=>{
    assert.ok(current() && report());
    assert.equal(message.to,'');
    say('正在核對附件');
    assert.equal($('mail').textContent.split('正在核對附件').length,2);
    assert.ok(!$('mail-summary').classList.contains('confirmed'));
    return {ok:true,count:3,fileNames,reveal:async()=>{opened++;return {ok:true};}};
  }));
  assert.equal($('mail-choice'),null);
  assert.equal((await ui.startGmail()).count,3);
  assert.ok(ui.completed());
  assert.equal(ui.pristine(),false);
  assert.equal($('mail').textContent.split('已建立 Gmail 草稿').length,2);
  assert.match($('feedback').textContent,/3 份檔案.*尚未寄出/);
  assert.ok($('mail-summary').classList.contains('confirmed'));
  assert.deepEqual([...$('mail-summary').querySelectorAll('li')].map(el=>el.textContent),fileNames);
  assert.equal($('mail-folder').hidden,false);
  await press('mail-folder');
  assert.equal(opened,1);
  edit('body','編輯中');
  assert.equal(ui.completed(),false);
  expire();
  await press('mail-folder');
  assert.equal(opened,1);
});
test('缺件提示留在第一層，失敗不顯示已附檔、不顯示未取得的資料夾',async t=>{
  const mail=exampleMail(async()=>({ok:false,code:'attachments',message:'附件清單仍待核對，未上傳。'}));
  mail.missing=true;
  mail.externalNames=['外站_示範.pdf'];
  const {$,press,ui}=create(t,mail);
  assert.equal($('mail-warning').closest('details'),null);
  assert.equal($('mail-warning').hidden,false);
  assert.match($('mail-summary').textContent,/外站_示範.pdf/);
  await press('mail-gmail');
  assert.equal($('mail-warning').hidden,true);
  assert.match($('feedback').textContent,/附件清單仍待核對/);
  assert.equal($('mail-folder').hidden,true);
  assert.equal($('mail-summary').classList.contains('confirmed'),false);
  assert.equal(ui.completed(),false);
  assert.equal($('mail-more').open,false);
});
test('載入原函速別與主旨，群組合併去重，無背景收件或外送',t=>{
  const {$,press,ui,calls,copied,records}=create(t);
  assert.ok(ui.visible());
  assert.match($('subject').value,/速件.*示範研習/);
  assert.match($('body').value,/速別：速件/);
  assert.doesNotMatch($('body').value,/1159900001/);
  $('recipient').value='ONE@example.invalid';
  press('group');press('group');
  assert.equal($('recipient').value,'one@example.invalid, two@example.invalid');
  for(const which of ['gmail','mailto','calendar','copy']) $(which).click();
  assert.deepEqual([calls,copied,records],[[],[],[]]);
});
test('信件內容複製成功只記一次。改稿採用編輯文字，文號另行複製',async t=>{
  const {$,press,edit,calls,copied,records}=create(t);
  await press('copy');
  assert.equal(copied[0],$('body').value);
  edit('body','一、示範甲。\n二、示範乙。');
  await press('copy');
  await press('copy-number');
  await press('copy-html');
  assert.equal(copied[1],$('body').value);
  assert.equal(copied[2],'1159900001｜示範研習');
  assert.match(copied[3],/<ol/);
  assert.match(copied[3],/示範乙/);
  assert.doesNotMatch(copied[3],/示範教室/);
  assert.deepEqual(records,['email']);
  assert.deepEqual(calls,[]);
});
test('保留雙格式剪貼簿，拒絕時退回純文字，兩者均失敗不計數',async t=>{
  const {w,$,press,copied,records}=create(t);
  w.ClipboardItem=class {constructor(value){this.data=value;}};
  const board=w.navigator.clipboard, write=board.writeText;
  const denied=async()=>{throw new Error('denied');};
  board.write=board.writeText=denied;
  await press('copy');
  assert.match($('feedback').textContent,/未能複製/);
  assert.deepEqual(records,[]);
  board.writeText=write;
  await press('copy');
  assert.equal(copied[0],$('body').value);
  board.write=async items=>copied.push(Object.keys(items[0].data));
  await press('copy');
  assert.deepEqual(copied[1],['text/plain','text/html']);
  assert.deepEqual(records,['email']);
});
test('明確選寫信才預填，保留換行及特殊符號，不帶文號，沒有寄送操作',t=>{
  const {$,press,edit,calls}=create(t);
  press('group');
  edit('subject','示範 & 測試');
  edit('body','範例 + 確認\n活動 A & B');
  press('gmail');press('mailto');
  assert.equal(calls.length,2,$('feedback').textContent);
  const [mail,client]=calls.map(([url,target,features])=>{
    assert.equal(target,'_blank');assert.equal(features,'noopener,noreferrer');
    assert.doesNotMatch(url,/1159900001/);
    const u=new URL(url);assert.equal(u.searchParams.get('body'),$('body').value);return u;
  });
  assert.equal(mail.origin,'https://mail.google.com');
  assert.equal(mail.searchParams.get('to'),$('recipient').value);
  assert.equal(mail.searchParams.get('su'),$('subject').value);
  assert.equal(client.protocol,'mailto:');
  assert.equal(client.searchParams.get('subject'),$('subject').value);
  assert.equal(decodeURIComponent(client.pathname),'one@example.invalid,two@example.invalid');
});
test('日曆只帶行程欄位。單獨的報名期限不可作為活動日期',t=>{
  const {$,press,edit,calls}=create(t);
  press('group');
  assert.equal($('calendar').disabled,false);
  press('calendar');
  assert.equal(calls.length,1,$('feedback').textContent);
  const cal=new URL(calls[0][0]);
  assert.equal(cal.origin,'https://calendar.google.com');
  assert.equal(cal.searchParams.get('action'),'TEMPLATE');
  assert.equal(cal.searchParams.get('dates'),'20270612T140000/20270612T160000');
  assert.equal(cal.searchParams.get('location'),'示範教室');
  assert.equal(cal.searchParams.has('details'),false);
  assert.doesNotMatch(cal.href,/1159900001|example.invalid/);
  edit('body','請於116年6月12日前報名。');
  assert.equal($('calendar').disabled,true);
  press('calendar');assert.equal(calls.length,1);
});
test('不接受錯誤收件人、偽造標頭與過長網址，內文用語不擋',t=>{
  const {$,press,edit,calls}=create(t);
  for (const addr of ['bad address','one@example.invalid?bcc=more@example.invalid','one@example.invalid%0Acc=x']) {
    edit('recipient',addr);press('gmail');press('mailto');
    assert.match($('feedback').textContent,/收件人/);
  }
  edit('recipient','');
  edit('body','限閱。活動時間：116年6月12日。');
  press('gmail');press('calendar');
  assert.equal(calls.length,2);
  calls.length=0;
  edit('body','長'.repeat(2000));press('mailto');press('gmail');
  assert.equal(calls.length,2);
  for (const [url] of calls) assert.equal(new URL(url).searchParams.has('body'),false);
  edit('recipient',Array.from({length:450},(_,i)=>'t'+i+'@example.invalid').join(','));
  press('mailto');press('gmail');
  assert.equal(calls.length,2);
  assert.match($('feedback').textContent,/過長/);
});
test('切案、關閉、失去來源後不可複製、取檔、開啟外部頁面或重開失效信件',async t=>{
  const {w,$,ui,open,button,expire,press,calls,copied,files}=create(t);
  expire();
  for(const k of ['gmail','calendar','copy','files']) await press(k);
  assert.match($('feedback').textContent,/變更/);
  $('mail').dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape'}));
  assert.equal(ui.visible(),false);
  assert.equal(button,w.document.activeElement);
  assert.equal(open(),undefined);
  assert.deepEqual([calls,copied,files],[[],[],[]]);
});
test('檢視附件回到原面板，離開頁面時清掉轉寄草稿',t=>{
  const {w,ui,open,files,calls,press}=create(t);
  press('files');
  assert.deepEqual(files,['查看']);
  assert.equal(ui.visible(),false);
  const other=open();
  w.dispatchEvent(new w.Event('pagehide'));
  assert.equal(other.visible(),false);
  assert.deepEqual(calls,[]);
});

test('開 Gmail 前複製長文完整內容，僅複製目前編輯內容，日曆不動剪貼簿',async t=>{
  const {$,press,edit,calls,copied,records}=create(t);
  await press('calendar');
  assert.equal(copied.length,0);
  const text='研習示範內容'.repeat(500);
  edit('body',text);
  await press('gmail');
  assert.equal(copied[0],text);
  assert.equal(new URL(calls[1][0]).searchParams.has('body'),false);
  assert.match($('feedback').textContent,/完整內文已複製/);
  assert.deepEqual(records,['email']);
  edit('body','擬辦：內部意見。');
  await press('gmail');
  assert.equal(copied.at(-1),'擬辦：內部意見。');
  assert.equal(calls.length,3);
});

test('寄信面板已收到本人點擊，原函退到背景仍接續一次',async t=>{
  let invoked=0;
  const {w,press}=create(t,exampleMail(async()=>{invoked++;return {ok:false,message:'模擬'};}));
  Object.defineProperty(w.document,'hidden',{value:true});
  await press('mail-gmail');
  assert.equal(invoked,1);
});
