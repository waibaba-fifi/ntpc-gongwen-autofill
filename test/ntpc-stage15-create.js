// RPage 只以 jsdom 與虛構資料演練，不開網頁也不提交表單。
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { draftPage,categories } = require('./ntpc-stage6-draft');
const read = file => readFileSync(path.join(__dirname,'../extension',file+'.js'),'utf8');
const home = 'https://www.chshs.ntpc.edu.tw/platform/home.php';
const hash = '#mobilercgptmt';

function fixture(t, code='159', url=home+hash, observeDefault=false) {
  const dom = new JSDOM(draftPage(code),{url,runScripts:'outside-only',pretendToBeVisual:true});
  const w = dom.window, doc = w.document;
  const q = s => doc.querySelector(s);
  const forbidden = [], block = () => forbidden.push('不得操作');
  w.chrome = {runtime:{id:'a'.repeat(32),sendMessage:block},storage:{local:{set:block,get:block}}};
  w.HTMLFormElement.prototype.submit = w.HTMLFormElement.prototype.requestSubmit =
    w.open = w.confirm = w.fetch = w.XMLHttpRequest.prototype.open = block;
  w.HTMLElement.prototype.getClientRects = function() {
    return this.isConnected && !this.closest('[hidden]') ? [{}] : [];
  };
  const timer = w.setTimeout.bind(w);
  w.setTimeout = (fn,ms) => timer(fn,ms===100 ? 0 : ms);
  const form = q('#C11_RightList_FullForm'), heading = q('h4'), right = q('#C11_RightList');
  form.remove();
  heading.remove();
  const left = q('[id="'+code+'-+-rcg_name-+-td"] a');
  const title = q('h2'), list = q('#C11_RightList_ListDiv'), add = list.querySelector('a');
  list.hidden = false;
  title.textContent = '所有資訊';
  add.title = '新增';
  add.textContent = 'add 新增';
  list.insertAdjacentHTML('beforeend','<a href="#">刪除</a><a href="#" hidden>新增</a>'+
    '<form><a href="#">新增</a><input type="submit" value="新增"></form>');
  const f = {w,doc,q,form,left,title,list,add,code,clicks:[],checks:0};
  f.show = () => { list.hidden=true; right.append(heading,form); };
  f.select = () => { title.textContent = categories[code]+' '+categories[code]; };
  doc.addEventListener('click',e=>{
    if (!observeDefault) e.preventDefault();
    if (e.target===left) {
      f.clicks.push('分類');
      f.select();
    } else if (e.target===f.add) {
      f.clicks.push('清單新增');
      f.show();
    } else block();
  },true);
  for(const event of ['input','change','submit']) doc.addEventListener(event,block,true);
  for(const file of ['edition','rpage-create']) w.eval(read(file));
  f.valid = () => true;
  f.current = () => { f.checks++; return f.valid(); };
  f.run = (current=f.current) => w.GW_RPAGE_CREATE.open(doc,code,current);
  t.after(()=>{
    assert.deepEqual(forbidden,[]);
    w.close();
  });
  return f;
}
async function refused(result) {
  const value = await result;
  assert.equal(value.ok,false);
  assert.ok(value.message);
}

test('九個分類各自核對代碼與名稱，僅點選分類與清單新增，不更改新稿任何欄位',async t=>{
  for (const code of Object.keys(categories)) {
    const f=fixture(t,code), before=f.form.outerHTML;
    const result=await f.run();
    assert.equal(result.ok,true);
    assert.deepEqual(f.clicks,['分類','清單新增']);
    assert.equal(f.checks,3);
    assert.equal(f.form.outerHTML,before);
    assert.equal(f.q('#TB_pt_name').value,'');
    assert.equal(f.q('#pt_FCKeditor2_fckid_text').value,'');
    assert.equal(f.q('#pt_acti1').checked,true);
    assert.equal(f.q('#pt_acti2').checked,false);
  }
});

test('已選正確分類直接進入清單新增，支援原入口和非同步切換，不重複點入口',async t=>{
  const f=fixture(t,'155',home);
  f.title.textContent=categories[f.code];
  const show=f.show;
  f.show=()=>setImmediate(show);
  f.add.removeAttribute('href');
  f.add.textContent='新增';
  f.valid=async()=>true;
  assert.equal((await f.run()).ok,true);
  assert.deepEqual(f.clicks,['清單新增']);
  assert.equal(f.checks,2);
  await refused(f.run());
  assert.deepEqual(f.clicks,['清單新增']);
  const g=fixture(t);
  const select=g.select;
  g.select=()=>setImmediate(select);
  assert.equal((await g.run()).ok,true);
  assert.deepEqual(g.clicks,['分類','清單新增']);
});

test('原先有表單時，包含空白、已編輯或被隱藏的表單，一律不導航',async t=>{
  for (const kind of ['empty','edit','hidden']) {
    const f=fixture(t);
    f.show();
    f.list.hidden=false;
    if (kind==='edit') f.q('#TB_pt_name').value='手動編輯';
    if (kind==='hidden') f.form.hidden=true;
    await refused(f.run());
    assert.equal(f.q('#TB_pt_name').value,kind==='edit'?'手動編輯':'');
    assert.deepEqual(f.clicks,[]);
  }
});

test('分類代碼和名稱必須同時符合，錯頁、登入逾時、重複分類及隱藏連結不得點選',async t=>{
  for (const mutate of [
    f=>{ f.w.history.replaceState({},'','/platform/'); },
    f=>{ f.w.history.replaceState({},'',home+'#other'); },
    f=>{ f.w.chrome.runtime.id=undefined; },
    f=>{ f.doc.body.insertAdjacentHTML('beforeend','<div id="signin"></div>'); },
    f=>{ f.doc.body.insertAdjacentHTML('beforeend','<div role="dialog"></div>'); },
    f=>{ f.left.textContent=categories['155']; },
    f=>{ f.left.parentElement.id='155-+-rcg_name-+-td'; },
    f=>{ f.left.after(f.left.cloneNode(true)); },
    f=>{ f.left.style.visibility='hidden'; },
    f=>{ f.left.parentElement.hidden=true; },
    f=>{ f.left.setAttribute('aria-disabled','true'); },
    f=>{ f.left.href='https://example.org/'; }
  ]) {
    const f=fixture(t);
    mutate(f);
    await refused(f.run());
    assert.deepEqual(f.clicks,[]);
  }
  const g=fixture(t);
  for (const code of ['999','constructor','159 ',159])
    await refused(g.w.GW_RPAGE_CREATE.open(g.doc,code,g.current));
  await refused(g.w.GW_RPAGE_CREATE.open(g.doc,g.code));
  assert.deepEqual(g.clicks,[]);
  const offsite=fixture(t,'155','https://example.org/platform/home.php');
  await refused(offsite.run());
  assert.deepEqual(offsite.clicks,[]);
});

test('右側不是唯一可見的非表單新增或指向其他頁時，不點任何控制項',async t=>{
  for (const mutate of [
    f=>f.add.remove(),
    f=>f.add.after(f.add.cloneNode(true)),
    f=>{ f.add.textContent='新增並返回'; },
    f=>{ f.add.title='儲存'; },
    f=>{ f.add.hidden=true; },
    f=>{ f.add.style.pointerEvents='none'; },
    f=>{ f.add.setAttribute('aria-label','發布'); },
    f=>{ f.add.setAttribute('form','existing'); },
    f=>{ f.add.href='/platform/save.php'; },
    f=>{ f.add.target='_blank'; },
    f=>{ f.q('#C11_RightList_ListForm').append(f.add); },
    f=>{ f.q('form').append(f.add); }
  ]) {
    const f=fixture(t);
    f.select();
    mutate(f);
    await refused(f.run());
    assert.deepEqual(f.clicks,[]);
  }
});

test('同分類的新增連結重繪仍只開一次',async t=>{
  const f=fixture(t);
  f.valid=async()=>{ if(f.checks===2){const copy=f.add.cloneNode(true);f.add.replaceWith(copy);f.add=copy;}return true; };
  assert.equal((await f.run()).ok,true);
  assert.deepEqual(f.clicks,['分類','清單新增']);
});
test('每次點擊前及開啟後再次核對，工作過期、無回覆或分類改變即停止',async t=>{
  for (const failedAt of [1,2,3]) {
    const f=fixture(t);
    f.valid=async()=>f.checks!==failedAt;
    await refused(f.run());
    assert.deepEqual(f.clicks,['分類','清單新增'].slice(0,failedAt-1));
  }
  for(const mutate of [
    f=>{f.show();f.q("#TB_pt_name").value="手動草稿";},
    f=>f.w.dispatchEvent(new f.w.Event('pagehide')),
    f=>f.w.history.replaceState({},'',home),
    f=>f.doc.body.insertAdjacentHTML('beforeend','<div id="ckCode"></div>'),
    f=>{ f.title.textContent=categories['160']; },
    ()=>{ throw Error('已停止'); }
  ]) {
    const f=fixture(t);
    f.valid=async()=>{ if(f.checks===2) mutate(f); return true; };
    await refused(f.run());
    assert.deepEqual(f.clicks,['分類']);
  }
});

test('等待核對時不接手第二份工作，發生導頁時第一份亦不會恢復',async t=>{
  const f=fixture(t);
  let resume;
  const pending=f.run(()=>new Promise(resolve=>{ resume=resolve; }));
  await refused(f.run());
  f.w.dispatchEvent(new f.w.Event('popstate'));
  await refused(pending);
  resume(true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(f.clicks,[]);
});

test('分類沒有切換、表單未載入或缺少公告歸屬時，退回手動開稿且不重試',async t=>{
  const f=fixture(t);
  f.select=()=>{ f.title.textContent=categories['155']; };
  await refused(f.run());
  assert.deepEqual(f.clicks,['分類']);
  const g=fixture(t);
  g.show=()=>{};
  await refused(g.run());
  assert.deepEqual(g.clicks,['分類','清單新增']);
  const h=fixture(t);
  h.form.querySelector('#C11_RightList_parlist_rcg').replaceChildren();
  await refused(h.run());
  assert.deepEqual(h.clicks,['分類','清單新增']);
});

test('新稿出現後若換成已有內容的表單、發現舊文、附件、錯分類或多重分類，都不再交接',async t=>{
  for(const mutate of [
    f=>{ const next=f.form.cloneNode(true);next.querySelector("#TB_pt_name").value="既有內容";f.form.replaceWith(next); },
    f=>{ f.q('#TB_pt_name').value='草稿'; },
    f=>{ f.q('#TB_pt_url').value='https://example.org/'; },
    f=>{ f.q('textarea[name=TB_pt_desc]').value='摘要'; },
    f=>{ f.q('[name=TB_pt_mod_date]').value='2035-04-04'; },
    f=>{ f.q('#C11_RightList_sm_div_ptattach').innerHTML='<a download>既有附件</a>'; },
    f=>{ f.q('#C11_RightList_parlist_rcg_159').textContent=categories['155']; },
    f=>{ f.q('#C11_RightList_parlist_rcg_159').id='C11_RightList_parlist_rcg_155'; },
    f=>{ const tag=f.q('#C11_RightList_parlist_rcg_159'); tag.after(tag.cloneNode(true)); }
  ]) {
    const f=fixture(t);
    f.valid=async()=>{ if (f.checks===3) mutate(f); return true; };
    await refused(f.run());
    assert.deepEqual(f.clicks,['分類','清單新增']);
  }
});

test('校網分類和新增依原生監聽器換頁，取消 href 的多餘導覽',async t=>{
  const f=fixture(t,'159',home+hash,true),events=[];
  for (const el of [f.left,f.add]) {
    el.setAttribute('href','javascript:void(0)');
    el.addEventListener('click',e=>events.push(e.defaultPrevented));
  }
  assert.equal((await f.run()).ok,true);
  assert.deepEqual(events,[true,true]);
  assert.deepEqual(f.clicks,['分類','清單新增']);
});

test('公告模組編號在頁面載入後改為 10 或 23，依目前頁籤選分類並開新稿（預選有效）',async t=>{
  for(const n of ['10','23']){
    const f=fixture(t);
    for(const base of [f.doc,f.form])for(const el of [base,...base.querySelectorAll('[id]')])
      if(el.id?.startsWith('C11'))el.id='C'+n+el.id.slice(3);
    const box=f.doc.createElement('section');
    box.className='showThis';box.id='C'+n;
    box.append(f.q('#C'+n+'_LeftList_ListDiv'),f.q('#C'+n+'_RightList'));
    f.doc.body.append(box);
    f.doc.body.insertAdjacentHTML('afterbegin','<ul id="maintbul"><li id="T11"><a>其他</a></li><li id="T'+n+'" class="active"><a>公告模組</a></li></ul>');
    assert.equal((await f.run()).ok,true);
    assert.deepEqual(f.clicks,['分類','清單新增']);
  }
});

test('分類和新增按鈕晚到，接續讀取不重點',async t=>{
  const f=fixture(t);
  const cell=f.left.parentNode;
  f.left.remove();
  f.w.setTimeout(()=>cell.append(f.left),12);
  f.valid=async()=>{
    if(f.checks===2){
      f.add.remove();
      f.w.setTimeout(()=>f.list.append(f.add),15);
    }
    return true;
  };
  assert.equal((await f.run()).ok,true);
  assert.deepEqual(f.clicks,['分類','清單新增']);
});
test('分類後已打開空白稿，直接接續，不再新增',async t=>{
  const f=fixture(t);
  f.valid=async()=>{if(f.checks===2)f.show();return true;};
  assert.equal((await f.run()).ok,true);
  assert.deepEqual(f.clicks,['分類']);
});
test('同分類空白稿重繪仍只點一次新增',async t=>{
  const f=fixture(t);
  f.valid=async()=>{if(f.checks===3)f.form.replaceWith(f.form.cloneNode(true));return true;};
  assert.equal((await f.run()).ok,true);
  assert.deepEqual(f.clicks,['分類','清單新增']);
});
