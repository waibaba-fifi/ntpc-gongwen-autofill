// 僅使用離線合成畫面。不能將輸入欄、其他會辦意見、舊提示或附件總數當作已完成的依據。
'use strict';
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const code = readFileSync(path.join(__dirname,'../extension/speed-receipt.js'),'utf8');
const docNo = '1159900001', text = '擬轉知研習資訊。\n陳請核示。';
const now = Date.UTC(2027,4,11,2,33,9);
const stamp = '116/05/11　10:33';
const record = (body = text.replace('\n','<br>'), date = stamp) => `<li class="comment-list-item comment-type-2">
  <div class="commtent-list-item-head"><div class="comment-info">
    <span class="dep">示範處室</span><span class="author">示範職稱</span><span class="date">${date}</span>
    <i class="icon icon-checkmark-circle icon-color-accepted"></i>
  </div></div><div class="commtent-list-item-body">${body}</div></li>`;
const row = key => `<li class="doc-sub-list-item"><span class="doc-sub-list-content">
  <span class="doc-sub-list-label">來文附件</span><a download>${key}</a>
  </span><div class="doc-sub-list-btn-list"><button class="icon-download">下載</button></div></li>`;
function setup(t, {field='無',ids=[],history='',resume=false,body='<li>示範活動說明。</li>'}={}) {
  const w = new JSDOM(`<body class="editor-normal">
    <div class="noselect desktop-title">公文文號：${docNo}</div>
    <section class="ContentEditor"><div class="MarginLeft3for12pt" data-before="附件：">${field}</div>
      <ul>${body}</ul></section>
    <div class="doc-item-info u-scrollable"><ul class="doc-sub-list dropdown-menu" style="display:none">${ids.map(row).join('')}</ul></div>
    <aside class="aside-mod comment-input active"><div class="comment-text-input">
      <div id="flow-opinion-input" class="comment-text-input-area" contenteditable="true">${text.replace('\n','<br>')}</div>
      <div id="unit-opinion-input" contenteditable="true"></div>
    </div></aside>
    <aside class="aside-mod comment-list active"><div class="aside-mod-content">
      <div class="comment-filter"><span class="tag comment-type-2">承辦</span></div>
      <ul class="comment-list-group">${history}</ul>
    </div></aside>
    <ul class="flow-list-group">${record()}</ul>
    <input type="password" hidden><div role="status">存檔成功</div>
  </body>`,{runScripts:'outside-only',pretendToBeVisual:true,
    url:'https://doc2-4.ntpc.gov.tw/SPEED30/SUPERDESK/SUPERDESK/Editor'}).window;
  const doc=w.document, query=s=>doc.querySelector(s), list=query('.comment-list-group');
  let clock=now;
  w.Date.now=()=>clock;
  const css=w.getComputedStyle.bind(w);
  w.getComputedStyle=(el,pseudo)=>pseudo ? {content:JSON.stringify(el.dataset.before || '')} : css(el);
  w.HTMLElement.prototype.getClientRects=function(){
    return this.isConnected && !this.closest('[hidden],[style*="display:none"]') ? [{}] : [];
  };
  let touched=0;
  Object.defineProperty(query('input'), 'value', { get(){ touched++; return ''; } });
  doc.addEventListener('click',()=>touched++);
  w.eval(code);
  const api=w.GW_SPEED_RECEIPT;
  t.after(()=>{w.close();assert.equal(touched,0);});
  return {query,list,doc};
}
function returnedFixture(t){
  const f=setup(t,{history:record().replace('示範職稱','示範職稱-測試甲'),resume:true});
  const w=f.doc.defaultView, api=w.GW_SPEED_RECEIPT;
  w.eval(readFileSync(path.join(__dirname,'../extension/speed-opinion.js'),'utf8'));
  const field=f.query('#flow-opinion-input');
  field.replaceChildren();
  f.query('#unit-opinion-input').className='comment-text-input-area';
  f.query('.flow-list-group').remove();
  const read=()=>api.returned(f.doc,docNo,true,w.GW_SPEED_OPINION.inspect(f.doc));
  assert.equal(read().text,text);
  return {...f,field,read};
}
test('會畢多筆承辦意見取最近日期，不取會辦文字',t=>{
  const f=returnedFixture(t);
  f.list.insertAdjacentHTML('beforeend',record('更新擬辦。','116/05/12　10:33'));
  assert.equal(f.read().text,'更新擬辦。');
});
test('會畢讀原稿不需任何流程關卡、時間及人員格式，不重填空欄',t=>{
  const f=returnedFixture(t);
  f.list.querySelector('.commtent-list-item-head').remove();
  const copy=f.read();
  f.list.replaceChildren();
  assert.equal(copy.text,text);
  assert.equal(copy.matches(),true);
  assert.equal(f.field.textContent,'');
});
test('會畢個人意見已有文字時先沿用，之後手動變更仍保留',t=>{
  const f=returnedFixture(t);f.field.textContent='新意見';
  const draft=f.read();assert.equal(draft.text,'新意見');
  f.field.textContent='稍後補充';assert.equal(draft.matches(),false);assert.equal(f.field.textContent,'稍後補充');
});
for(const [label,change] of [
  ['會辦意見冒充承辦',f=>f.query('.comment-type-2.comment-list-item').className='comment-list-item comment-type-3'],
  ['同案文號改變',f=>f.query('.desktop-title').textContent='公文文號：1159900002'],
]){
  test('會畢原稿不能用於陳核 · '+label,t=>{
    const f=returnedFixture(t);change(f);
    assert.equal(f.read(),null);
  });
}

test('同案承辦抬頭重繪，承辦意見帶秒數且換行仍可接續，不要求比對既存歷程',t=>{
  const f=returnedFixture(t);
  f.query('.desktop-title').append(' 其他號碼 1159900999');
  f.list.insertAdjacentHTML('beforeend',record('更新擬辦。','116/05/12 10:33:03'));
  assert.equal(f.read().text,'更新擬辦。');
  assert.equal(f.doc.defaultView.GW_SPEED_RECEIPT.waitingForAttachments,undefined);
});
test('決行批示不依賴署名、日期與分頁元件',t=>{
  const f=returnedFixture(t);
  f.list.insertAdjacentHTML('afterbegin','<li class="comment-type-4"><div class="commtent-list-item-body">如擬。</div></li>');
  assert.equal(f.doc.defaultView.GW_SPEED_RECEIPT.decision(f.doc),'如擬。');
});
