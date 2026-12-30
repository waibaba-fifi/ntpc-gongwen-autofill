// 僅以虛構 DOM 模擬 RPage 頁籤與空欄，不提供上傳器或提交功能。
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {JSDOM} = require('jsdom');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const {draftPage} = require('./ntpc-stage6-draft');
const script = readFileSync(path.join(__dirname,'../extension/notice-files.js'),'utf8');
const slot = i => '<input type="file" id="C11_RightList_ptaFile_'+i+'" name="ptaFile_'+i+'">';
const zip = '<input type="file" id="C11_RightList_ptazip" name="ptazip">';
const more = '<a href="#" onclick="addAttachment()">上傳更多附件</a>';

function fixture(t) {
  const dom = new JSDOM(draftPage('159'),{runScripts:'outside-only',pretendToBeVisual:true,
    url:'https://www.chshs.ntpc.edu.tw/platform/home.php#mobilercgptmt'});
  const w=dom.window, doc=w.document, q=selector=>doc.querySelector(selector);
  const form=q('#C11_RightList_FullForm'), basic=q('#C11_RightList_sm_basic');
  const files=q('#C11_RightList_sm_ptattach'), block=q('#C11_RightList_sm_div_ptattach');
  const title=q('#TB_pt_name'), body=q('#pt_FCKeditor2_fckid_text');
  title.value='示範研習';
  body.value='活動時間及報名方式';
  q('#pt_acti2').checked=true;
  const forbidden=[], blockAction=()=>forbidden.push('禁止操作');
  w.HTMLFormElement.prototype.submit=w.HTMLFormElement.prototype.requestSubmit=
    w.fetch=w.open=w.XMLHttpRequest.prototype.open=w.confirm=blockAction;
  w.DataTransfer=class { constructor(){ blockAction(); } };
  const fileLists=new WeakMap();
  Object.defineProperty(w.HTMLInputElement.prototype,'files',{
    get(){ return fileLists.get(this)||[]; }, set:blockAction
  });
  w.HTMLElement.prototype.getClientRects=function(){
    return this.isConnected && !this.closest('[hidden]') ? [{}] : [];
  };
  const timer=w.setTimeout.bind(w);
  w.setTimeout=(fn,ms)=>timer(fn,ms===75 ? 0 : ms);
  const f={w,doc,form,q,block,basic,files,title,body,clicks:[],allowed:true,
    fields:()=>[...form.querySelectorAll('input[type=file][name^=ptaFile_]')],
    supply:el=>fileLists.set(el,[new w.File(['測試'],'活動簡章.pdf')])};
  f.open=()=>{
    basic.classList.remove('active');
    files.classList.add('active');
    block.hidden=false;
    if(!f.fields().length) block.innerHTML=slot(0)+zip+more;
  };
  f.add=()=>block.insertAdjacentHTML('beforeend',slot(f.fields().length));
  f.back=()=>{
    files.classList.remove('active');
    basic.classList.add('active');
    block.hidden=true;
  };
  doc.addEventListener('click',e=>{
    if(!e.defaultPrevented) blockAction();
    e.preventDefault();
    if(e.target===files) {
      f.clicks.push('附件');
      f.open();
    } else if(e.target===basic) {
      f.clicks.push('基本資料');
      f.back();
    } else if(e.target.matches('a') && block.contains(e.target) && e.target.textContent==='上傳更多附件') {
      f.clicks.push('加欄');
      f.add();
    } else blockAction();
  });
  for (const event of ['input','change','submit']) doc.addEventListener(event,e=>{
    e.preventDefault();
    blockAction();
  });
  w.eval(script);
  f.current=()=>f.allowed && form.isConnected && title.value==='示範研習' && body.value==='活動時間及報名方式';
  f.run=(count,check=f.current)=>w.GW_NOTICE_FILES.prepareSlots(form,count,check);
  t.after(()=>{
    assert.deepEqual(forbidden,[]);
    assert.equal(form.querySelector('#pt_acti2').checked,true);
    w.close();
  });
  return f;
}

test('無附件或已有足夠空欄不切頁、不換欄，既有單檔欄及 ZIP 都不寫入',async t=>{
  const f=fixture(t);
  assert.equal((await f.run(0)).ok,true);
  f.block.innerHTML=slot(0)+slot(1)+zip+more;
  const fields=f.fields();
  assert.equal((await f.run(1)).ok,true);
  assert.equal((await f.run(2)).ok,true);
  assert.deepEqual(f.fields(),fields);
  assert.deepEqual(f.clicks,[]);
});

test('由基本資料切到附件，等待第一欄和 ZIP，逐次加欄，再回同一份基本資料',async t=>{
  for (const count of [1,3]) {
    const f=fixture(t);
    for(const key of ['open','add','back']) {
      const fn=f[key];
      f[key]=()=>setImmediate(fn);
    }
    const result=await f.run(count);
    assert.equal(result.ok,true,result.message);
    assert.equal(f.fields().length,count);
    assert.ok(f.fields().every(el=>el.files.length===0 && !el.value));
    assert.deepEqual(f.clicks,['附件',...Array(count-1).fill('加欄'),'基本資料']);
    assert.equal(f.basic.classList.contains('active'),true);
    assert.equal(f.block.hidden,true);
    assert.equal(f.current(),true);
  }
});

test('先前已載入單欄時保留原節點，只依欠缺數量增加空欄',async t=>{
  const f=fixture(t);
  f.block.innerHTML=slot(0)+zip+more;
  const first=f.fields()[0];
  assert.equal((await f.run(2)).ok,true);
  assert.equal(f.fields()[0],first);
  assert.deepEqual(f.clicks,['附件','加欄','基本資料']);
});

test('拒絕錯誤數量、非同步或無效核對、舊檔與其他區域選檔',async t=>{
  const f=fixture(t);
  for (const count of [-1,1.2,NaN,'1',null]) assert.equal((await f.run(count)).ok,false);
  for (const check of [null,()=>false,()=>{throw Error();},async()=>true])
    assert.equal((await f.run(1,check)).ok,false);
  for (const html of [slot(0)+'<a download>既有檔案</a>']) {
    f.block.innerHTML=html;
    assert.equal((await f.run(2)).ok,false);
  }
  f.block.innerHTML=slot(0);
  f.supply(f.fields()[0]);
  const original=f.fields()[0].files[0];
  assert.equal((await f.run(2)).ok,false);
  assert.equal(f.fields()[0].files[0],original);
  f.block.replaceChildren();
  f.supply(f.q('[name=small_Pic]'));
  assert.equal((await f.run(0)).ok,false);
  assert.deepEqual(f.clicks,[]);
});

test('頁籤非唯一、隱藏、指向外站、可提交或已離開基本資料，不點選',async t=>{
  for(const mutate of [
    f=>f.files.after(f.files.cloneNode(true)),
    f=>{ f.files.hidden=true; },
    f=>{ f.basic.href='https://example.org/'; },
    f=>{ f.files.setAttribute('onclick','submit()'); },
    f=>{ f.files.outerHTML='<button id="C11_RightList_sm_ptattach">附件</button>'; },
    f=>{ f.files.textContent='附件上傳'; },
    f=>{ f.basic.classList.remove('active'); },
    f=>f.doc.body.insertAdjacentHTML('beforeend','<div id="signin"></div>')
  ]){
    const f=fixture(t);
    mutate(f);
    assert.equal((await f.run(1)).ok,false);
    assert.deepEqual(f.clicks,[]);
  }
});

test('加欄入口不明或不安全時不按其他按鈕，原稿仍有效才回基本資料',async t=>{
  for (const unsafe of [
    '<input type="submit" value="上傳更多附件">','<button>上傳更多附件</button>',
    more.replace('addAttachment','submit'),more.replace('#','https://example.org/'),
    more.replace('<a ','<a hidden '),more.replace('更多','')
  ]) {
    const f=fixture(t);
    f.block.innerHTML=slot(0)+unsafe;
    const result=await f.run(2);
    assert.equal(result.ok,false);
    assert.equal(f.fields().length,1);
    assert.deepEqual(f.clicks,['附件','基本資料']);
  }
});

test('切頁後工作失效、手動改稿、登入失效、換頁或換稿立即中止，不再點選',async t=>{
  for (const mutate of [
    f=>{ f.allowed=false; },
    f=>{ f.title.value='本人已改稿'; },
    f=>{ f.w.dispatchEvent(new f.w.Event('pagehide')); },

    f=>{ f.doc.body.insertAdjacentHTML('beforeend','<div id="ckCode"></div>'); },
    f=>{ f.form.replaceWith(f.form.cloneNode(true)); },

    f=>{ f.supply(f.q('[name=ptazip]')); }
  ]) {
    const f=fixture(t),open=f.open;
    f.open=()=>{ open(); mutate(f); };
    assert.equal((await f.run(2)).ok,false);
    assert.deepEqual(f.clicks,['附件']);
  }
});

test('RPage 切頁重繪、替換原欄、移除 ZIP 或一次增加多欄都能接續',async t=>{
  for(const mutate of [
    f=>f.block.insertAdjacentHTML('beforeend',slot(2)),
    f=>f.fields()[0].replaceWith(f.fields()[0].cloneNode(true)),
    f=>f.q('[name=ptazip]')?.remove(),
    f=>f.basic.replaceChildren('基本資料')
  ]){
    const f=fixture(t),add=f.add;
    f.add=()=>{add();mutate(f);};
    assert.ok((await f.run(3)).ok);
    assert.equal(f.clicks.at(-1),'基本資料');
  }
});

test('已有選檔或工作失效不繼續加欄',async t=>{
  for(const mutate of [
    f=>{ f.supply(f.fields()[1]); },
    f=>{ f.allowed=false; },

  ]) {
    const f=fixture(t),add=f.add;
    f.add=()=>{ add(); mutate(f); };
    assert.equal((await f.run(3)).ok,false);
    assert.deepEqual(f.clicks,['附件','加欄']);
  }
});

test('加欄沒有回應不重按，返回時若欄位消失或換稿不得交接',async t=>{
  const empty=fixture(t),open=empty.open;
  empty.open=()=>{ open(); empty.block.replaceChildren(); };
  assert.equal((await empty.run(1)).ok,false);
  assert.deepEqual(empty.clicks,['附件','基本資料']);
  for (const mode of ['noChange','missing','changed']) {
    const f=fixture(t),back=f.back;
    if(mode==='noChange') f.add=()=>{};
    if(mode==='missing') f.back=()=>{ back(); f.fields()[1].remove(); };
    if(mode==='changed') f.back=()=>{ back(); f.body.value='新稿'; };
    assert.equal((await f.run(2)).ok,false);
    assert.deepEqual(f.clicks,['附件','加欄','基本資料']);
  }
});

test('同一稿件未完成準備前不接受重入，切回基本資料後才可再次核對',async t=>{
  const f=fixture(t),open=f.open;
  f.open=()=>setImmediate(open);
  const pending=f.run(1);
  assert.equal((await f.run(1)).ok,false);
  assert.equal((await pending).ok,true);
  assert.equal((await f.run(1)).ok,true);
  assert.deepEqual(f.clicks,['附件','基本資料']);
});

test('欄位跳號、多檔欄、其他空欄、重複加欄連結及同頁更新網址不阻止帶檔',async t=>{
  const f=fixture(t);
  f.block.innerHTML=slot(3).replace('input','input multiple')+more+more;
  f.form.insertAdjacentHTML('beforeend','<input type=file name="banner">');
  const open=f.open;
  f.open=()=>{open();f.w.history.replaceState({},'','/platform/');};
  assert.equal((await f.run(2)).ok,true);
  assert.equal(f.fields().length,2);
});
