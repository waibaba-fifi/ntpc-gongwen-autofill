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
const grid = (entries = [['甲檔','說明簡章.pdf'],['乙檔','課表.pdf']]) => `<div id="tempPopWindow">
  <div id="attachment-grid"><table><thead><tr><th hidden data-field="No"></th><th></th><th></th><th></th>
    <th data-field="Description"></th><th data-field="FileNameDisplay"></th>
    <th data-field="Size"></th><th data-field="AttKind"></th></tr></thead></table>
  <div class="k-grid-content"><table class="k-selectable"><tbody>` +
  entries.map(([id,name]) => `<tr class="k-master-row"><td hidden></td><td></td><td></td><td></td>
    <td>${id}</td><td>${name}</td><td>1.23MB</td><td>電子來文附件</td></tr>`).join('') +
  '</tbody></table></div></div></div>';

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
  const f = {
    query,list,doc,clock: time=>{clock=time;}, add: html=>list.insertAdjacentHTML('beforeend',html||record()),
    show: html=>doc.body.insertAdjacentHTML('beforeend',html||grid()),
    capture:()=>api.capture(doc,{docNo,text,resume}),
    waiting:()=>api.waitingForAttachments(doc,docNo),
    check:(change={})=>{
      const markup = doc.body.innerHTML;
      const result = structuredClone(api.read(doc,{docNo,text,resume,before:f.before,...change}));
      assert.equal(doc.body.innerHTML,markup);
      assert.doesNotMatch(JSON.stringify(result),/示範職稱|擬轉知|說明簡章/);
      return result;
    }
  };
  f.before=f.capture();
  assert.ok(f.before);
  return f;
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
const attached={field:'如說明(說明簡章.pdf、課表.pdf)',ids:['甲檔','乙檔']};
const serial='115A234567_1_21234567890.pdf', id='115E0000001';
const doubleName='115年示範教學實施計畫.pdf('+serial+')';
const link=(name=serial,no=docNo)=>'/SPEED30/EditorFileIO/Download/demo?docNumber='+no+'&fileName='+encodeURIComponent(name);

function inlineFixture(t,field=doubleName,hrefs=[link()]){
  const f=setup(t,{field,ids:[id,'115E0000002'].slice(0,hrefs.length),history:record(),resume:true});
  const anchors=[...f.doc.querySelectorAll('a[download]')];
  hrefs.forEach((href,i)=>{if(href!==null)anchors[i].setAttribute('href',href);});
  const proof={docNo,text,resume:true,inline:true};
  f.before=f.doc.defaultView.GW_SPEED_RECEIPT.capture(f.doc,proof);
  return {...f,anchors,read:()=>f.check({inline:true})};
}

const groupNames=['115-001-1.pdf','115-001-2.pdf'];
const groupLabels='116年度示範說明資料、Demo_第2份活動計畫';
test('兩項說明共用一組括號列兩個檔名，清單完整後就緒，不開附件窗',t=>{
  for(const listing of ['('+groupNames.join('、')+')','（'+groupNames.join('，')+'）']){
    const f=inlineFixture(t,groupLabels+listing,groupNames.map(n=>link(n)).reverse());
    assert.equal(f.waiting(),false);
    assert.equal(f.read().attachmentsReady,true);
    assert.equal(f.read().needsGrid,false);
  }
});
test('共用括號不可掩蓋缺件、重複檔、混案、額外下載或夾帶檔名',t=>{
  const links=groupNames.map(n=>link(n)),files='('+groupNames.join('、')+')';
  for(const [field,hrefs] of [
    [groupLabels+files,links.slice(1)],[groupLabels+files,[links[0],links[0]]],
    [groupLabels+files,[links[0],link(groupNames[1],'1159900002')]],
    ['另行下載、計畫'+files,links],['遺漏.pdf、計畫'+files,links],
    [groupLabels+files+'另有附件',links]
  ])assert.equal(inlineFixture(t,field,hrefs).read().attachmentsReady,false);
  for(const [field,hrefs] of [[groupLabels+files,[links[0],link('115-002-2.pdf')]],
    ['第一案、第二案、第三案'+files,links],[groupLabels+'('+groupNames.join('、')+'）',links]])
    assert.equal(inlineFixture(t,field,hrefs).read().attachmentsReady,true);
});
test('直接核對同案雙名及多件附件連結，原函順序不同仍不需開窗',t=>{
  for(const f of [inlineFixture(t),inlineFixture(t,'如附件（說明簡章.pdf、課表.pdf）',[link('課表.pdf'),link('說明簡章.pdf')])]){
    assert.equal(f.query('#attachment-grid'),null);
    const result=f.read();
    assert.equal(result.historyMatches,true);
    assert.equal(result.attachmentsReady,true);
    assert.equal(result.needsGrid,false);
  }
});

test('直接核對接受手打名稱不同，仍排除缺連結、異案、外站與互相矛盾的檔案格式',t=>{
  assert.equal(inlineFixture(t,doubleName,[link('其他.pdf')]).read().attachmentsReady,true);
  assert.equal(inlineFixture(t,'隨文檢附活動說明資料',[link('其他.pdf')]).read().attachmentsReady,true);
  for(const href of [null,'',link(serial,'1159900002'),'https://example.invalid'+link()]){
    const f=inlineFixture(t,doubleName,[href]);
    assert.equal(f.read().attachmentsReady,false,String(href));
  }
  assert.equal(inlineFixture(t,doubleName.replace('.pdf(','.docx(')).read().attachmentsReady,false);
});

test('直接核對逐件比對，不將兩個代碼下的重複檔名合併，也不略過未載入的列',t=>{
  for(const field of [doubleName,doubleName+'、課表.pdf']){
    for(const hrefs of [[link(),link()],[link(),null]]){
      assert.equal(inlineFixture(t,field,hrefs).read().attachmentsReady,false);
    }
  }
});

test('直接核對不能沿用換案、換列、原函或下載檔名已改動的快照',t=>{
  for(const change of [
    f=>{f.query('.desktop-title').textContent='公文文號：1159900002';},
    f=>{f.anchors[0].textContent='115E0000002';},
    f=>{f.anchors[0].href=link(serial,'1159900002');},
    f=>{f.query('[data-before]').textContent='另一個標題.pdf('+serial+')';},
    f=>{f.query('[data-before]').textContent='新檔.pdf';f.anchors[0].href=link('新檔.pdf');},
  ]){
    const f=inlineFixture(t);
    assert.equal(f.read().attachmentsReady,true);
    change(f);
    assert.equal(f.read().attachmentsReady,false);
  }
});

test('初次開啟等待完整附件列，原函中文檔名加括號內系統檔名仍須核對表格',t=>{
  const f=setup(t,{field:doubleName});
  assert.deepEqual([doubleName.length,serial.length,id.length],[46,28,11]);
  assert.equal(f.waiting(),true);
  f.query('.doc-sub-list').innerHTML=row(id);
  const anchor=f.query('a[download]');
  assert.equal(anchor.getAttribute('download'),'');
  anchor.setAttribute('href','');
  assert.equal(f.waiting(),true);
  anchor.href=link();
  assert.equal(f.waiting(),false);
  const fresh=f.capture();
  f.add();
  assert.equal(f.check().attachmentsReady,false); // 空清單時提早截取的基準不可用
  f.before=fresh;
  assert.equal(f.check().needsGrid,true);
  assert.equal(f.check().attachmentsReady,false);
  f.show(grid([[id,serial]]));
  assert.equal(f.check().attachmentsReady,true);
  f.query('#tempPopWindow').remove();
  assert.equal(f.check().attachmentsReady,true);
  anchor.href=link('另一份.pdf');
  assert.equal(f.check().attachmentsReady,false);
  anchor.href=link();
  assert.equal(f.check().needsGrid,true);
});

test('一般無附件稿不空等，多件如附件等清單齊全，舊版無連結仍能核對',t=>{
  for(const field of ['無','無附件',''])assert.equal(setup(t,{field}).waiting(),false);
  const f=setup(t,{field:'如附件（說明簡章.pdf、課表.pdf）',ids:['甲檔']});
  assert.equal(f.waiting(),true);
  f.query('a[download]').href=link('說明簡章.pdf');
  assert.equal(f.waiting(),true);
  f.query('.doc-sub-list').insertAdjacentHTML('beforeend',row('乙檔'));
  assert.equal(f.waiting(),false);
  f.query('li:last-child a[download]').href=link('課表.pdf');
  assert.equal(f.waiting(),false);
  f.before=f.capture();
  f.add();f.show();
  assert.equal(f.check().attachmentsReady,true);
  const names=f.doc.querySelectorAll('td:nth-child(6)');
  names[0].textContent='課表.pdf';names[1].textContent='說明簡章.pdf';
  assert.equal(f.check().attachmentsReady,false);
});

test('表格檔名一致仍拒絕異案、站外、錯誤位置、含糊參數、不同副檔名或失效連結',t=>{
  const f=setup(t,{field:doubleName,ids:[id],resume:true,history:record()});
  f.show(grid([[id,serial]]));
  const anchor=f.query('a[download]');
  for(const href of [link(serial,'1159900002'),'https://example.invalid'+link(),link().replace('Download','Other'),
    link()+'&docNumber='+docNo,link()+'&fileName='+serial,link().split('&')[0],link('其他檔案.pdf'),'#','']){
    anchor.setAttribute('href',href);
    f.before=f.capture();
    assert.equal(f.check().attachmentsReady,false,href);
  }
  anchor.href=link();
  anchor.download='其他檔案.pdf';
  f.before=f.capture();
  assert.equal(f.check().attachmentsReady,false);
  anchor.download=serial;
  f.before=f.capture();
  assert.equal(f.check().attachmentsReady,true);
  f.query('[data-before]').textContent=doubleName.replace('.pdf(','.docx(');
  f.before=f.capture();
  assert.equal(f.check().attachmentsReady,false);
});

test('新存要有本次完整的承辦紀錄。只有輸入欄、存檔提示和簽核流程不能通過',t=>{
  const f=setup(t);
  assert.equal(f.check().historyMatches,false);
  f.add();
  assert.equal(f.check().historyMatches,true);
  assert.equal(f.check().attachmentsReady,true);
  assert.equal(f.check().needsGrid,false);
});

test('不同角色、隱藏、模糊時間及可編輯欄位不能充當已存意見',t=>{
  const f=setup(t);
  for(const html of [record('擬轉知研習資訊。'),record('擬轉知研習資訊。陳請核示。'),record(undefined,'115/01/02　01:02'),
    record(undefined,'116/02/31　10:33'),record(undefined,'116/05/11'),record(undefined,'116/05/11　10:40'),
    record().replace('comment-type-2','comment-type-3'),record().replace('<li ','<li hidden '),
    record().replace('示範職稱',''),record().replace('示範處室',''),record()+record(),
    record().replace('class="commtent-list-item-body"', 'contenteditable="true" class="commtent-list-item-body"')]) {
    f.list.innerHTML=html;
    assert.equal(f.check().historyMatches,false,html);
  }
  f.list.innerHTML=record();
  f.query('.tag').textContent='會辦';
  assert.equal(f.check().historyMatches,false);
});

test('既存同文意見重繪不算新存。接續已存稿須在前後核對最新記錄與個人欄',t=>{
  const f=setup(t,{history:record()});
  f.list.innerHTML=record();
  assert.equal(f.check().historyMatches,false);
  const r=setup(t,{resume:true,history:record(undefined,'115/04/01　09:00')});
  assert.equal(r.check().historyMatches,true);
  r.add(record('另案意見'));
  assert.equal(r.check().historyMatches,false);
  r.list.lastElementChild.remove();
  r.query('#flow-opinion-input').textContent='手動修改';
  assert.equal(r.check().historyMatches,false);
  assert.equal(r.check({resume:false}).historyMatches,false);
});

test('校時仍可核對傳送結果',t=>{
  const f=setup(t);f.add();f.clock(now-1);
  assert.equal(f.check().historyMatches,true);
});

test('缺基準、異案、改稿、可見重複文號、換頁或逾時不可繼續',t=>{
  for(const mutate of [
    f=>{f.before=null;}, f=>f.query('.desktop-title').textContent='公文文號：'+String(Number(docNo)+1),
    f=>f.query('.desktop-title').after(f.query('.desktop-title').cloneNode(true)),
    f=>f.query('.ContentEditor').replaceWith(f.query('.ContentEditor').cloneNode(true)),
    f=>f.clock(now+180000)
  ]) {
    const f=setup(t);f.add();mutate(f);
    const r=f.check();
    assert.equal(r.historyMatches || r.attachmentsReady,false);
  }
  const f=setup(t);f.add();
  assert.equal(f.check({text:'不同擬辦'}).historyMatches,false);
});

test('已存稿接續時核對原函括號內的完整檔名及附件表格的代碼',t=>{
  const f=setup(t,{resume:true,history:record(),field:'如說明(0000000_說明簡章.pdf)',ids:['甲檔']});
  assert.equal(f.check().historyMatches,true);
  assert.equal(f.check().needsGrid,true);
  f.show(grid([['甲檔','0000000_說明簡章.pdf']]));
  assert.equal(f.check().attachmentsReady,true);
  f.query('td:nth-child(6)').textContent='說明簡章.pdf';
  assert.equal(f.check().attachmentsReady,false);
  f.query('#tempPopWindow').remove();
  assert.equal(f.check().needsGrid,true);
});

test('收合附件代碼須開啟同案表格，以隱藏欄在內的索引逐筆配對，不動下載鍵',t=>{
  const f=setup(t,attached);
  f.add();
  assert.equal(f.check().needsGrid,true);
  assert.equal(f.check().attachmentsReady,false);
  f.show(grid([['乙檔','課表.pdf'],['甲檔','說明簡章.pdf']]));
  assert.equal(f.check().attachmentsReady,true);
  assert.equal(f.check().needsGrid,false);
  f.query('#tempPopWindow').remove();
  assert.equal(f.check().attachmentsReady,true);
  f.query('a[download]').textContent='丙檔';
  assert.equal(f.check().attachmentsReady,false);
  f.query('a[download]').textContent='甲檔';
  assert.equal(f.check().needsGrid,true);
});

test('未載入、表頭錯位、檔名不符、重複、缺件、零大小、類別不對一律不能通過',t=>{
  const f=setup(t,attached);
  f.add();
  for(const html of [grid([]),grid().replace('data-field="Size"',''),grid().replace('課表.pdf','說明簡章.pdf'),
    grid().replace('乙檔','甲檔'),grid().replace('甲檔','丙檔'),grid().replace('1.23MB','0MB'),
    grid().replace('課表.pdf','錯檔.pdf'),grid().replace('電子來文附件','其他附件'),grid([['乙檔','課表.pdf']])]) {
    f.show(html);
    assert.equal(f.check().attachmentsReady,false);
    f.query('#tempPopWindow').remove();
  }
});

test('原函附件標記不可缺漏，外部附件未核、附件列無下載鍵或異動時停止',t=>{
  for(const opts of [{field:'請至網站下載附件'}, {field:'如說明'}, {field:'無',ids:['甲檔']}, {...attached,ids:['甲檔']}]) {
    const f=setup(t,opts);f.add();
    assert.equal(f.check().attachmentsReady,false);
  }
  const f=setup(t,attached);f.add();f.show();
  f.query('.icon-download').disabled=true;
  assert.equal(f.check().attachmentsReady,false);
  const e=setup(t);e.add();
  e.query('.MarginLeft3for12pt').remove();
  assert.equal(e.check().attachmentsReady,false);
});

for (const field of ['如文（說明簡章.pdf）。','詳如附件（說明簡章.pdf）','如說明第２點（說明簡章.pdf）','如說明(說明簡章.pdf)。','如附件（說明簡章.pdf）']) {
  test('附件簡稱及句點仍核對原檔 · '+field,t=>{
    const f=setup(t,{field,ids:['甲檔']});f.add();
    f.show(grid([['甲檔','說明簡章.pdf']]));
    assert.equal(f.check().attachmentsReady,true);
    f.query('td:nth-child(6)').textContent='同名異版_說明簡章.pdf';
    assert.equal(f.check().attachmentsReady,false);
  });
}
test('檔名裡有頓號及括號，以表格逐個完整檔名核對，順序可互換',t=>{
  const f=setup(t,{field:'如文（研習、實作（第1梯）.pdf、說明,附件.pdf）',ids:['甲檔','乙檔']});
  f.add();f.show(grid([['乙檔','說明,附件.pdf'],['甲檔','研習、實作（第1梯）.pdf']]));
  assert.equal(f.check().attachmentsReady,true);
  f.query('td:nth-child(6)').textContent='說明.pdf';
  assert.equal(f.check().attachmentsReady,false);
});
test('漏件、檔名片段、網路另取、重複及不一致的括號都不當作配對完成',t=>{
  for(const field of ['如文（說明簡章.pdf、課表.pdf）','另至網站下載（說明簡章.pdf）',
    '如文（說明簡章.pdf、說明簡章.pdf）','如文（說明簡章.pdf)','如文（其他說明簡章.pdf）','如文（說明簡章.pdf）另有附件']){
    const f=setup(t,{field,ids:['甲檔']});f.add();f.show(grid([['甲檔','說明簡章.pdf']]));
    assert.equal(f.check().attachmentsReady,false,field);
  }
});

test('中文名稱與系統檔名並列時，逐件核對括號中的完整檔名，不靠件數或排列順序',t=>{
  const f=setup(t,{...attached,field:'如文（說明簡章.pdf（115DEMO_1.pdf）、課表.PDF (115DEMO_2.pdf)）。'});
  f.add();
  assert.equal(f.check().needsGrid,true);
  f.show(grid([['乙檔','115DEMO_2.pdf'],['甲檔','115DEMO_1.pdf']]));
  assert.equal(f.check().attachmentsReady,true);
  f.query('td:nth-child(6)').textContent='課表.PDF';
  assert.equal(f.check().attachmentsReady,false);
  f.query('td:nth-child(6)').textContent='115DEMO_2.pdf';
  assert.equal(f.check().attachmentsReady,true);
  f.query('.MarginLeft3for12pt').textContent='說明簡章.pdf（115DEMO_1.pdf）';
  assert.equal(f.check().attachmentsReady,false);
});

test('雙名附件的型別、額外檔案、括號、外站與實際檔名任一不符都不通過',t=>{
  for(const field of ['研習.odt（115DEMO_1.pdf）','研習.pdf（115DEMO_1.pdf)',
    '遺漏.pdf、研習.pdf（115DEMO_1.pdf）','遺漏.pdf 研習.pdf（115DEMO_1.pdf）','研習.pdf（115DEMO_1.pdf、遺漏.pdf）',
    '研習.pdf（115DEMO_1.pdf）、遺漏.pdf','研習.pdf（115DEMO_1.pdf）另有附件',
    '研習.pdf（115DEMO_1.pdf）、研習.pdf（115DEMO_1.pdf）','研習.pdf（其他115DEMO_1.pdf）',
    '請至網站下載研習.pdf（115DEMO_1.pdf）','另行檢附研習.pdf（115DEMO_1.pdf）']){
    const f=setup(t,{field,ids:['甲檔']});f.add();f.show(grid([['甲檔','115DEMO_1.pdf']]));
    assert.equal(f.check().attachmentsReady,false,field);
  }
  const f=setup(t,{field:'研習.pdf（115DEMO_1.pdf）',ids:['甲檔'],body:'<li>另請至網站自行下載課表。</li>'});
  f.add();f.show(grid([['甲檔','115DEMO_1.pdf']]));
  assert.equal(f.check().attachmentsReady,false);
});

test('如文或如說明須取同一份本文可見的明列清單，仍以表格檔名逐一驗證',t=>{
  for(const field of ['如文','如說明。']){
    const f=setup(t,{...attached,field,resume:true,history:record(),
      body:'<li>示範活動。</li><li><ul><li>一、檢附說明簡章.pdf、課表.pdf。</li></ul></li>'});
    f.show();
    assert.equal(f.check().historyMatches,true);
    assert.equal(f.check().attachmentsReady,true);
    f.query('#tempPopWindow').remove();
    assert.equal(f.check().attachmentsReady,true);
    f.query('.ContentEditor ul ul li').textContent='一、檢附說明簡章.pdf、其他課表.pdf。';
    assert.equal(f.check().attachmentsReady,false);
  }
});

test('如文支援分列明示檔名，沒有附檔或連結的操作手冊參閱文字不算缺件',t=>{
  const f=setup(t,{...attached,field:'如文',body:'<li>請自行下載並參閱「示範操作手冊」。</li>'+
    '<li>檢附：說明簡章.pdf（115DEMO_1.pdf）。</li><li>隨函附課表.pdf。</li>'});
  f.add();f.show(grid([['乙檔','課表.pdf'],['甲檔','115DEMO_1.pdf']]));
  assert.equal(f.check().attachmentsReady,true);
});

test('如文缺少明示依據、內容隱藏、另需下載或另有未列出的檔案都停止',t=>{
  for(const body of ['<li>說明簡章.pdf</li>','<li>檢附說明簡章。</li>','<li>檢附其他說明簡章.pdf。</li>',
    '<li hidden>檢附說明簡章.pdf。</li>','<li>檢附<span hidden>說明簡章.pdf</span>。</li>',
    '<li>檢附說明簡章.pdf、課表.pdf。</li>',
    '<li>檢附說明簡章.pdf。</li><li>檢附課表另乙份。</li>',
    '<li>檢附說明簡章.pdf。</li><li>另請至網站自行下載課表。</li>',
    '<li>檢附說明簡章.pdf。</li><li>請下載並參閱「操作手冊.pdf」。</li>',
    '<li>檢附說明簡章.pdf。</li><li>請下載並參閱<a href="https://example.invalid/">操作手冊</a>。</li>',
    '<li>檢附說明簡章.pdf。</li><li>請自行下載並參閱操作手冊及附檔。</li>']){
    const f=setup(t,{field:'如文',ids:['甲檔'],body});f.add();f.show(grid([['甲檔','說明簡章.pdf']]));
    assert.equal(f.check().attachmentsReady,false,body);
  }
});
