// 離線核對清單工具，不讀真實頁面或系統剪貼簿。
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const code = readFileSync(path.join(__dirname,'../extension/ntpc-list-tools.js'),'utf8');
const no = '1159900001', other = String(Number(no)+1);
const settle = () => new Promise(resolve=>setImmediate(resolve));

async function page(t,{config={},late=false,initial='承辦'}={}) {
  const w = new JSDOM(`<div id="tblHead"><input class="glossyButtonHover"></div>
    <div id="gw-ntpc-bar">測試清單</div><form><table><tbody></tbody></table></form>`,
    {runScripts:'outside-only',pretendToBeVisual:true}).window;
  const doc = w.document, q = s=>doc.querySelector(s);
  const active = q('input'), bar = q('#gw-ntpc-bar'), body=q('tbody');
  active.value=initial+'(2)';
  const received=[],writes=[],effects=[],listeners=new Set(),actions=new WeakMap();
  const f = {w,doc,q,bar,body,active,received,writes,listeners,entries:[]};
  const bind=w.HTMLElement.prototype.addEventListener;
  w.HTMLElement.prototype.addEventListener=function(type,fn,opts) {
    if (type==='click' && this.tagName==='BUTTON') actions.set(this,fn);
    bind.call(this,type,fn,opts);
  };
  w.chrome = {storage:{
    local:{
      get:async keys => {
        assert.deepEqual([...keys].sort(),['gwConfig','odisCompact','odisHidden']);
        if (late) return new Promise(r=>{ f.release=()=>r(config); });
        return config;
      },
      set:async change => {
        writes.push(structuredClone(change));
        if (f.failSetting) throw Error('測試唯讀');
      }
    },
    onChanged:{addListener:fn=>listeners.add(fn),removeListener:fn=>listeners.delete(fn)}
  }};
  f.sync = (key,newValue,area='local')=>{
    for (const listener of listeners) listener({[key]:{newValue}},area);
  };
  Object.defineProperty(w.navigator,'clipboard',{value:{
    writeText:async text=>{
      if (f.error) throw Error('測試拒絕');
      received.push(text);
      if (f.wait) await f.wait;
    }
  }});
  const external=()=>effects.push('非預期操作');
  w.open=w.fetch=w.XMLHttpRequest.prototype.open=w.HTMLFormElement.prototype.submit=
    w.HTMLFormElement.prototype.requestSubmit=external;
  doc.addEventListener('submit',e=>{e.preventDefault(); external();});
  const add = (parent,tag,cls,label) => {
    const n=doc.createElement(tag);
    if (cls) n.className=cls;
    if (label) n.textContent=label;
    parent.append(n);
    return n;
  };
  f.add = (docNo,subject,date)=>{
    const tr=add(body,'tr'), numberCell=add(tr,'td');
    const link=add(add(numberCell,'div'),'a','',docNo);
    const wrap=add(numberCell,'span','gw-btns');
    const button=add(wrap,'button','gw-btn gw-ntpc-post','送校網');
    const sign=add(wrap,'span','gw-ntpc-sign','簽辦');
    const review=add(wrap,'span','gw-ntpc-review','內會');
    const subjectCell=add(tr,'td','',subject), dueCell=add(tr,'td','',date);
    add(dueCell,'span','gw-due-pill','到期提醒');
    button.type='button';
    link.addEventListener('click',external);
    button.addEventListener('click',external);
    tr.addEventListener('click',external);
    const item={tr,link,docNo,numberCell,subjectCell,subject,dueCell,date,wrap,button,sign,review};
    f.entries.push(item);
    return item;
  };
  f.a=f.add(no,'虛構 測試主旨','116/02/03');
  f.b=f.add(other,'<b>文字</b>','待核對');
  w.eval(code);
  f.previews=[];
  f.mount=()=>f.api=w.GW_NTPC_LIST_TOOLS.mount(doc,bar,()=>f.entries.slice(),
    (entry,button)=>f.previews.push({entry,button}));
  f.mount();
  f.refresh=()=>f.api.refresh();
  f.button=(name,parent=doc)=>[...parent.querySelectorAll('button')].find(el=>
    (el.getAttribute('aria-label') || el.textContent)===name);
  f.start=(name,parent=doc)=>{
    const node=typeof name==='string'?f.button(name,parent):name;
    assert.ok(node,'找不到測試控制項');
    actions.get(node)({isTrusted:true,stopPropagation(){},preventDefault(){}});
  };
  f.press=async (...args)=>{ f.start(...args);await settle(); };
  f.message=()=>q('.gw-ntpc-tools [role=status]').textContent;
  f.hidden=el=>w.getComputedStyle(el).display==='none';
  t.after(()=>{ f.api.destroy(); w.close(); assert.deepEqual(effects,[]); });
  await settle();
  return f;
}

test('只在本人點擊時複製本頁，保留實際順序與限辦日，排除 HTML、到期標籤及原生按鈕副作用',async t=>{
  const f=await page(t);
  f.button('複製清單').click();
  f.button('複製文號',f.q('.gw-ntpc-more')).click();
  assert.deepEqual(f.received,[]);
  assert.equal(f.q('.gw-ntpc-copy b'),null);
  assert.equal(f.q('.gw-ntpc-tools b'),null);
  f.body.prepend(f.b.tr);
  f.refresh();
  await f.press('複製清單');
  assert.deepEqual(f.received,['【承辦｜共 2 件】\n1. '+other+' <b>文字</b>\n2. '+no+'（限辦 116/02/03） 虛構 測試主旨']);
  assert.match(f.message(),/已複製 2 件/);
  f.a.dueCell.firstChild.data=f.a.date='2027-02-03 16:30';
  f.refresh();
  await f.press('複製清單');
  assert.match(f.received.at(-1),/（限辦 2027-02-03 16:30）/);
  assert.deepEqual(f.writes,[]);
  assert.ok([...f.doc.querySelectorAll('.gw-ntpc-copy button,.gw-ntpc-tools button')].every(b=>b.type==='button'));
});

test('個別複製只取該列文號、主旨或文號＋主旨，支援內會及主管分頁',async t=>{
  for (const initial of ['內會','會辦陳核']) {
    const f=await page(t,{initial});
    await f.press('複製文號',f.b.wrap);
    await f.press('複製主旨',f.a.wrap);
    await f.press('複製文號＋主旨',f.b.wrap);
    assert.deepEqual(f.received,[other,'虛構 測試主旨',other+'｜<b>文字</b>']);
    await f.press('複製清單');
    assert.ok(f.received.at(-1).startsWith('【'+initial+'｜共 2 件】'));
  }
});

test('承辦僅在清單上方按文號選案，複製及預覽指向同一列且不點原始連結',async t=>{
  const f=await page(t);
  const more=f.q('.gw-ntpc-tools details.gw-ntpc-more');
  assert.equal(more.querySelector('summary').textContent,'更多工具');
  assert.equal(more.open,false);
  assert.equal(f.q('tr .gw-ntpc-copy,tr .gw-ntpc-preview'),null);
  assert.equal(f.q('.gw-ntpc-case').closest('form'),null);
  more.querySelector('summary').click();
  assert.ok(more.open);
  const select=more.querySelector('select');
  assert.deepEqual([...select.options].map(o=>o.value),[no,other]);
  assert.match(select.options[0].textContent,/116\/02\/03/);
  assert.equal(more.querySelector('b'),null);
  select.value=other;
  const preview=more.querySelector('.gw-ntpc-preview');
  preview.click();
  assert.equal(f.previews.length,1);
  assert.equal(f.previews[0].entry,f.b);
  assert.equal(f.previews[0].button,preview);
  for (const key of ['複製文號','複製主旨','複製文號＋主旨']) await f.press(key,more);
  assert.deepEqual(f.received,[other,f.b.subject,other+'｜'+f.b.subject]);
  await f.press('精簡');
  assert.equal(f.a.wrap.hasAttribute('data-ntpc-compact'),true);
  assert.equal(f.a.wrap.querySelector('button'),f.a.button);
  await f.press('隱藏');
  await f.press('複製文號',more);
  assert.equal(f.received.at(-1),other);
  assert.equal(f.received.length,4);
  select.dispatchEvent(new f.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(more.open,false);
  assert.equal(f.doc.activeElement,more.querySelector('summary'));
});

test('工具列局部重繪保留同列選案，標題異動仍依文號預覽與複製，切頁撤除舊按鈕',async t=>{
  const f=await page(t);
  const more=f.q('.gw-ntpc-more'),old=f.q('.gw-ntpc-preview');
  more.open=true;
  f.q('.gw-ntpc-case').value=other;
  f.body.prepend(f.b.tr);
  f.refresh();
  assert.equal(old.isConnected,false);
  old.click();
  await f.press('複製主旨',more);
  const picker=f.q('.gw-ntpc-case');
  assert.equal(f.q('.gw-ntpc-more').open,true);
  assert.equal(picker.value,other);
  assert.equal(picker.selectedIndex,0);
  picker.options[0].textContent='異動後標題';
  f.q('.gw-ntpc-preview').click();
  await f.press('複製文號');
  assert.deepEqual(f.previews.map(p=>p.entry.docNo),[other]);
  assert.deepEqual(f.received,[other]);
  f.active.value='內會(2)';
  f.refresh();
  assert.equal(f.q('.gw-ntpc-more'),null);
  assert.ok(f.a.wrap.querySelector('.gw-ntpc-copy'));
  f.active.value='承辦(2)';
  f.refresh();
  assert.equal(f.q('tr .gw-ntpc-copy'),null);
  assert.equal(f.q('.gw-ntpc-case').value,other);
});

test('顯示偏好只影響小幫手。關閉簽辦不隱藏預覽，主辦與受會套用相同設定',async t=>{
  const f=await page(t,{config:{gwConfig:{uiButtons:{sign:false}}}});
  assert.equal(f.hidden(f.a.sign),true);
  assert.equal(f.hidden(f.a.review),true);
  assert.equal(f.hidden(f.a.button),false);
  assert.equal(f.hidden(f.a.link),false);
  f.sync('gwConfig',{uiButtons:{post:false,sign:true,save:false,email:false,archive:false}});
  assert.equal(f.hidden(f.a.sign),false);
  assert.equal(f.hidden(f.b.review),false);
  for (const cls of ['post','save','email','archive']) {
    const node=f.doc.createElement('span');
    node.className='gw-btn '+cls;
    f.a.wrap.append(node);
    assert.equal(f.hidden(node),true);
  }
  await f.press('隱藏');
  assert.equal(f.hidden(f.a.wrap),true);
  assert.equal(f.hidden(f.a.link),false);
  assert.ok(f.q('.gw-ntpc-tools').isConnected);
  await f.press('顯示');
  assert.equal(f.hidden(f.a.wrap),false);
  assert.equal(f.a.link.textContent,no);
  assert.deepEqual(f.writes,[{odisHidden:true},{odisHidden:false}]);
});

test('內會精簡模式收合獨立的複製選項，鍵盤 Escape、切換列和完成複製後收回',async t=>{
  const f=await page(t,{initial:'內會'});
  await f.press('精簡');
  const trigger=f.button('複製',f.a.wrap);
  const group=f.a.wrap.querySelector('.gw-ntpc-copy-group');
  assert.equal(group.hidden,true);
  await f.press(trigger);
  assert.equal(group.hidden,false);
  assert.equal(trigger.getAttribute('aria-expanded'),'true');
  trigger.dispatchEvent(new f.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(group.hidden,true);
  await f.press(trigger);
  await f.press('複製',f.b.wrap);
  assert.equal(group.hidden,true);
  await f.press('複製文號',f.b.wrap);
  assert.deepEqual(f.received,[other]);
  assert.equal(f.b.wrap.querySelector('.gw-ntpc-copy-group').hidden,true);
  await f.press('展開');
  assert.equal(group.hidden,false);
  assert.deepEqual(f.writes,[{odisCompact:true},{odisCompact:false}]);
});

test('同文號重繪後複製目前主旨及期限',async t=>{
  const f=await page(t);
  f.a.subjectCell.textContent='已更新';f.a.dueCell.firstChild.data='116/02/04';
  await f.press('複製清單');
  assert.match(f.received[0],/116\/02\/04.*已更新/);
});

test('清單保留有效列並去重，文號改變不複製失效列',async t=>{
  for (const change of [
    f=>f.a.link.textContent=other,
    f=>f.active.value='內會(2)',
    f=>f.entries.push(f.a)
  ]) {
    const f=await page(t);
    const old=f.button('複製文號',f.q('.gw-ntpc-more'));
    change(f);
    await f.press('複製清單');
    await f.press(old);
    if(f.a.link.textContent===other){
      assert.equal(f.received.length,1);
      assert.ok(f.received[0].includes(other) && !f.received[0].includes(no));
    }else if(f.entries.length>2){
      assert.ok(f.received[0].includes('共 2 件'));
    }else assert.deepEqual(f.received,[]);
  }
});

test('無變動時 refresh 不重排原頁或造成監聽器循環，換列與清空可回收',async t=>{
  const f=await page(t);
  const seen=[];
  const observer=new f.w.MutationObserver(records=>seen.push(...records));
  observer.observe(f.doc.documentElement,{attributes:true,childList:true,characterData:true,subtree:true});
  for(let i=0;i<12;i++) f.refresh();
  await settle();
  observer.disconnect();
  assert.equal(seen.length,0);
  f.bar.textContent='更新狀態';
  f.entries.shift();
  f.refresh();
  assert.equal(f.bar.textContent,'更新狀態');
  assert.equal(f.a.wrap.querySelector('.gw-ntpc-copy'),null);
  assert.equal(f.a.button.isConnected,true);
  assert.equal(f.doc.querySelectorAll('.gw-ntpc-tools').length,1);
  f.entries=[];
  f.refresh();
  assert.equal(f.button('複製清單').disabled,true);
  f.bar.remove();
  f.refresh();
  assert.equal(f.q('.gw-ntpc-tools'),null);
  f.doc.body.prepend(f.bar);
  f.entries=[f.a];
  f.refresh();
  assert.equal(f.doc.querySelectorAll('.gw-ntpc-copy').length,1);
  assert.equal(f.button('複製清單').disabled,false);
});

test('偏好延遲載入不覆蓋新選擇，其他分頁只同步本機布林設定',async t=>{
  const f=await page(t,{late:true,config:{odisHidden:false,odisCompact:true,gwConfig:{uiButtons:{sign:true}}}});
  await f.press('隱藏');
  f.sync('gwConfig',{uiButtons:{sign:false}});
  f.release();
  await settle();
  assert.equal(f.hidden(f.a.wrap),true);
  assert.equal(f.hidden(f.a.sign),true);
  assert.ok(f.button('展開'));
  f.sync('odisHidden',false,'sync');
  assert.equal(f.hidden(f.a.wrap),true);
  f.sync('odisHidden',false);
  assert.equal(f.hidden(f.a.wrap),false);
  f.sync('gwConfig',undefined);
  assert.equal(f.hidden(f.a.sign),false);
  assert.deepEqual(f.writes,[{odisHidden:true}]);
});

test('複製中禁止併發寫入，失敗不冒報成功。偏好無法儲存仍可在本頁切換',async t=>{
  const f=await page(t);
  f.error=true;
  await f.press('複製清單');
  assert.match(f.message(),/未能寫入/);
  f.error=false;
  let done;
  f.wait=new Promise(resolve=>{ done=resolve; });
  f.start('複製主旨',f.q('.gw-ntpc-more'));
  f.start('複製清單');
  done();
  await settle();
  assert.deepEqual(f.received,[f.a.subject]);
  f.failSetting=true;
  await f.press('精簡');
  assert.match(f.message(),/未能儲存/);
});

test('重複掛載、銷毀及舊偏好回傳都不留下多餘節點或監聽器',async t=>{
  const f=await page(t);
  const old=f.api;
  f.mount();
  old.refresh();
  assert.equal(f.listeners.size,1);
  assert.equal(f.doc.querySelectorAll('.gw-ntpc-tools').length,1);
  f.api.destroy();
  f.api.destroy();
  f.api.refresh();
  await settle();
  assert.equal(f.listeners.size,0);
  assert.equal(f.q('.gw-ntpc-tools,.gw-ntpc-copy,[data-ntpc-hide]'),null);
  assert.equal(f.a.button.isConnected,true);
  assert.equal(f.a.link.isConnected,true);
});
