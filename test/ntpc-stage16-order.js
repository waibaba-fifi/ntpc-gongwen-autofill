// 只在 jsdom 的小幫手清單測試，不連線、不提交，也不從磁碟挑檔。
'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const code=['parser','notice-files','ntpc-attachment-order'].map(name=>
  fs.readFileSync(path.join(__dirname,'../extension',name+'.js'),'utf8'));
const names=files=>Array.from(files,file=>file.name);
const original=['示範簡章.PDF','研習課表.odt','活動海報.png'];

function setup(t,fileNames=original,context) {
  const w=new JSDOM('<form><input type="file"><button>新增</button></form><div id="host"></div>',
    {runScripts:'outside-only',pretendToBeVisual:true}).window;
  const doc=w.document;
  const shadow=doc.getElementById('host').attachShadow({mode:'closed'});
  const list=shadow.appendChild(doc.createElement('ol'));
  const wrong=[],block=()=>wrong.push('不得提交、開啟網頁、儲存或讀取其他欄位');
  w.fetch=w.open=w.confirm=w.XMLHttpRequest.prototype.open=w.HTMLFormElement.prototype.submit=
    w.HTMLFormElement.prototype.requestSubmit=block;
  doc.addEventListener('submit',e=>{ e.preventDefault();block(); });
  doc.addEventListener('click',block);
  Object.defineProperty(doc.querySelector('input[type=file]'),'files',{get:block,set:block});
  const events=new WeakMap(),bind=w.HTMLElement.prototype.addEventListener;
  w.HTMLElement.prototype.addEventListener=function(type,fn,options) {
    const handlers=events.get(this) || {};
    handlers[type]=fn;
    events.set(this,handlers);
    bind.call(this,type,fn,options);
  };
  for(const script of code) w.eval(script);
  const source=fileNames.map((name,i)=>new w.File(['本機測試'+i],name,{
    type:/\.pdf$/i.test(name)?'application/pdf':'application/octet-stream',lastModified:1000+i
  }));
  const changed=[];
  if(context?.automatic===true)context={...context,automatic:new WeakSet(source)};
  const ui=w.GW_NTPC_ATTACHMENT_ORDER.mount(list,source,files=>changed.push(files),context);
  const action=(el,type='click',options={})=>events.get(el)[type]({
    isTrusted:true,preventDefault(){},stopPropagation(){},...options
  });
  const q=(selector,index=0)=>list.children[index]?.querySelector(selector);
  const click=(selector,index)=>action(q(selector,index));
  const edit=(name,index=0,key=null)=>{
    const input=q('.order-name',index);
    input.value=name;
    if(key) action(input,'keydown',{key});
    else action(input,'change');
  };
  t.after(()=>{ui.destroy();w.close();assert.deepEqual(wrong,[]);});
  return {w,list,source,changed,ui,q,action,edit,click};
}
const readText=(w,file)=>new Promise((resolve,reject)=>{
  const reader=new w.FileReader();
  reader.onload=()=>resolve(reader.result);
  reader.onerror=reject;
  reader.readAsText(file);
});

test('依選檔順序顯示，邊界停用，移動僅改副本排列且保留檔案身分',t=>{
  const f=setup(t);
  assert.equal(f.list.querySelectorAll('.order-row').length,3);
  assert.equal(f.q('.ord-up').disabled,true);
  assert.equal(f.q('.ord-down',2).disabled,true);
  assert.equal(f.q('.order-original').disabled,true);
  assert.ok([...f.list.querySelectorAll('button')].every(b=>b.type==='button'));
  assert.deepEqual(names(f.ui.files()),original);
  f.click('.ord-up'); f.click('.ord-down',2);
  assert.equal(f.changed.length,0);
  f.click('.ord-down');
  assert.deepEqual(names(f.changed[0]),[original[1],original[0],original[2]]);
  assert.equal(f.ui.files()[1],f.source[0]);
  f.click('.ord-up',1);
  assert.deepEqual(names(f.ui.files()),original);
  assert.deepEqual(names(f.source),original);
  assert.equal(f.changed.length,2);
});

test('改名保留檔案位元、格式、大小、最後修改時間與原副檔名，還原後使用原物件',async t=>{
  const f=setup(t);
  const input=f.source[0];
  f.edit('公開課程簡章.pdf');
  const copy=f.ui.files()[0];
  assert.notEqual(copy,input);
  assert.equal(copy,f.ui.files()[0]);
  assert.equal(copy.name,'公開課程簡章.PDF');
  assert.equal(copy.type,input.type);
  assert.equal(copy.lastModified,input.lastModified);
  assert.equal(copy.size,input.size);
  assert.equal(await readText(f.w,copy),await readText(f.w,input));
  assert.equal(input.name,original[0]);
  assert.match(f.q('.order-meta').textContent,/原檔/);
  f.click('.ord-down');
  f.click('.order-original',1);
  assert.equal(f.ui.files()[1],input);
  assert.equal(f.changed.length,3);
  assert.deepEqual(names(f.source),original);
});

test('禁止副檔名變更、空檔名、藏匿格式、及路徑',t=>{
  const f=setup(t,['簡章.pdf','議程.PDF']);
  for(const invalid of ['新檔.docx','新檔','簡章.PDF.exe','.pdf',' .pdf','改名..pdf','隱藏.js.pdf',
    '../簡章.pdf','<b>簡章</b>.pdf','a\u202eb.pdf']) {
    f.edit(invalid);
    assert.equal(f.q('.order-name').value,'簡章.pdf');
    assert.equal(f.ui.files()[0],f.source[0]);
    assert.equal(f.changed.length,0);
  }
  f.edit('議程.pdf');
  assert.equal(f.ui.files()[0].name,'議程 (1).pdf');
  f.edit('姓名名冊.pdf');
  assert.equal(f.changed.length,2);
  assert.equal(f.ui.files()[0].name,'姓名名冊.pdf');
  assert.equal(f.list.querySelector('b'),null);
});

test('原檔不合規不能透過改名放行，移除後其餘可用，再復原仍須核對原件',t=>{
  const f=setup(t,['範例.exe','研習資料.pdf']);
  f.edit('活動資料.pdf');
  assert.equal(f.changed.length,0);
  assert.equal(f.q('.order-suggest'),null);
  assert.equal(f.w.GW_NOTICE_FILES.review(f.ui.files()).ok,false);
  f.click('.order-remove');
  assert.equal(f.w.GW_NOTICE_FILES.review(f.ui.files()).ok,true);
  assert.deepEqual(names(f.ui.files()),['研習資料.pdf']);
  f.click('.order-remove');
  assert.equal(f.ui.files().length,0);
  f.click('.order-reset');
  assert.equal(f.ui.files()[0],f.source[0]);
  assert.equal(f.w.GW_NOTICE_FILES.review(f.ui.files()).ok,false);
  assert.equal(f.changed.length,3);
});

test('原解析器依公開說明提供檔名建議，移動後仍屬原附件，只有本人按下才套用',t=>{
  const f=setup(t,['附件1.pdf','附件2.pdf'],{subject:'示範研習',body:'附件1：研習流程表。附件2：課程簡章。'});
  assert.equal(f.ui.files()[0].name,'附件1.pdf');
  assert.match(f.q('.order-suggest').textContent,/研習流程表\.pdf/);
  assert.equal(f.changed.length,0);
  f.click('.ord-down');
  f.click('.order-suggest');
  assert.equal(f.ui.files()[0].name,'課程簡章.pdf');
  f.click('.order-suggest',1);
  assert.equal(f.ui.files()[1].name,'研習流程表.pdf');
  f.click('.order-reset',1);
  assert.deepEqual(names(f.ui.files()),['附件1.pdf','附件2.pdf']);
  assert.ok(f.ui.files().every((file,i)=>file===f.source[i]));
});

test('不再建議加註格式，仍保留無障礙提示且不會觸發其他動作',t=>{
  const f=setup(t,['附件1.pdf','海報.png','<b>無效</b>.pdf']);
  assert.match(f.q('.order-note').textContent,/WCAG/);
  assert.equal(f.q('.order-suggest'),null);
  assert.equal(f.q('.order-suggest',1),null);
  assert.match(f.q('.order-note',1).textContent,/圖片/);
  assert.equal(f.list.querySelector('b'),null);
  assert.equal(f.q('.order-suggest',2),null);
  assert.equal(f.changed.length,0);
});

test('腳本事件、換列前舊按鈕、脫離頁面的清單均不能變更選檔',t=>{
  const f=setup(t);
  const old=f.q('.order-remove');
  for(const button of f.list.querySelectorAll('button')) button.click();
  const input=f.q('.order-name');
  input.value='腳本更名.PDF';
  input.dispatchEvent(new f.w.Event('change'));
  input.dispatchEvent(new f.w.KeyboardEvent('keydown',{key:'Enter'}));
  assert.equal(f.changed.length,0);
  assert.deepEqual(names(f.ui.files()),original);
  f.click('.ord-down');
  f.action(old);
  f.list.remove();
  f.click('.order-remove');
  assert.equal(f.changed.length,1);
  assert.equal(f.ui.files().length,3);
});

test('鍵盤更名與取消，回傳快照不能改動清單，鎖住後連原有事件都不接受',t=>{
  const f=setup(t);
  f.edit('取消.PDF',0,'Escape');
  assert.equal(f.q('.order-name').value,original[0]);
  assert.equal(f.changed.length,0);
  f.edit('鍵盤更名.PDF',0,'Enter');
  f.changed[0].splice(0);
  f.ui.files().reverse();
  assert.equal(f.ui.files()[0].name,'鍵盤更名.PDF');
  f.ui.lock();f.ui.lock();
  assert.ok([...f.list.querySelectorAll('input,button')].every(x=>x.disabled));
  f.edit('不可更名.PDF');
  f.click('.order-remove');
  assert.equal(f.ui.files()[0].name,'鍵盤更名.PDF');
  assert.equal(f.changed.length,1);
  f.ui.destroy();f.ui.destroy();
  assert.equal(f.ui.files().length,0);
  assert.equal(f.list.childElementCount,0);
});

test('重新掛載自動解除舊清單，清空無檔時不觸發回呼',t=>{
  const f=setup(t),old=f.q('.ord-down');
  const next=f.w.GW_NTPC_ATTACHMENT_ORDER.mount(f.list,[],()=>assert.fail('不可自行變更'));
  f.action(old);
  assert.equal(f.ui.files().length,0);
  assert.equal(next.files().length,0);
  assert.equal(f.list.childElementCount,0);
  assert.equal(f.changed.length,0);
  next.destroy();
});

test('自動公告沿用附件對照並忽略舊格式偏好，原始檔案和副檔名不變',async t=>{
  const f=setup(t,['附件1.pdf','附件2.odt','活動海報.png'],{subject:'示範研習',body:'附件1：研習流程表。附件2：課程簡章。',automatic:true,appendFileType:true});
  assert.deepEqual(names(f.ui.files()),['研習流程表.pdf','課程簡章.odt','活動海報.png']);
  assert.deepEqual(names(f.source),['附件1.pdf','附件2.odt','活動海報.png']);
  for(const [i,file] of f.ui.files().entries()){
    assert.equal(await readText(f.w,file),'本機測試'+i);
    assert.equal(file.lastModified,1000+i);
    assert.equal(file.type,f.source[i].type);
  }
  f.click('.order-original');
  assert.equal(f.ui.files()[0],f.source[0]);
  f.click('.order-reset',2);
  assert.deepEqual(names(f.ui.files()),names(f.source));
});
test('關閉格式標示仍自動套用明列對照，但不替手選檔案直接改名',t=>{
  const data={body:'附件1：研習流程表。',subject:'示範研習'};
  const f=setup(t,['附件1.pdf','活動說明.pdf'],{...data,automatic:true,appendFileType:false});
  assert.deepEqual(names(f.ui.files()),['研習流程表.pdf','活動說明.pdf']);
  const manual=setup(t,['附件1.pdf'],{...data,appendFileType:true});
  assert.deepEqual(names(manual.ui.files()),['附件1.pdf']);
  assert.match(manual.q('.order-suggest').textContent,/研習流程表\.pdf/);
});
test('不重複標示、不用同名建議覆蓋其他公告附件，未通過檢查的檔案不能靠改名通過',t=>{
  const context={body:'附件1：研習流程表。',automatic:true,appendFileType:true};
  const f=setup(t,['附件1.pdf','研習流程表.pdf'],context);
  assert.deepEqual(names(f.ui.files()),['研習流程表 (1).pdf','研習流程表.pdf']);
  const blocked=setup(t,['範例.exe'],context);
  assert.equal(blocked.ui.files()[0],blocked.source[0]);
  assert.equal(blocked.w.GW_NOTICE_FILES.review(blocked.ui.files()).ok,false);
});
