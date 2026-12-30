'use strict';
// 純離線模擬。已決待歸目前只確認過空表，以下欄位順序及內容均為虛構範例。
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {join} = require('node:path');
const {readFileSync} = require('node:fs');
const {JSDOM} = require('jsdom');
const source = readFileSync(join(__dirname,'../extension/ntpc-archive-ui.js'),'utf8');
const core = readFileSync(join(__dirname,'../extension/ntpc-archive.js'),'utf8');
const flush = ()=>new Promise(resolve=>setImmediate(resolve));

function fixture(t,mode='mock',url='https://doc2-4.ntpc.gov.tw/NTPC_SOD20/OD40/OD4000040_2.ASPX') {
  const dom = new JSDOM('<form><div id="bar">已決待歸</div><div id="tblHead">'+
    '<input class="glossyButtonHover" id="ctl00_MainPlace_bbtnHeadDeciWaitFill" value="已決待歸（4件）"></div>'+
    '<input id="ctl00_MainPlace_bbtnFifthSendArch" type="submit" value="核判存查">'+
    '<input id="ctl00_MainPlace_bbtnSixSendArch" type="submit" value="核判存查">'+
    '<table id="G_ctl00xMainPlacexugPARAMETER"><thead><tr></tr></thead><tbody></tbody></table></form>',
    {url,runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window, doc=w.document, proto=w.HTMLElement.prototype;
  const {addEventListener,attachShadow}=proto, clicks=new WeakMap(), shadows=new WeakMap();
  const f={w,doc,entries:[],opened:[],started:[],cancelled:0,bar:doc.querySelector('#bar'),
    tab:doc.querySelector('.glossyButtonHover'),action:doc.querySelector('[id$=SixSendArch]')};
  const unexpected=[];
  const forbid=()=>unexpected.push('不應連網、直接按原生核判存查、送出表單或另設確認');
  w.fetch=w.open=w.confirm=w.XMLHttpRequest=w.HTMLFormElement.prototype.submit=forbid;
  doc.addEventListener('submit',e=>{e.preventDefault();forbid();});
  for (const b of doc.querySelectorAll('[type=submit]')) b.addEventListener('click',forbid);
  proto.addEventListener=function(type,fn,...rest) {
    if (type==='click') clicks.set(this,fn);
    return addEventListener.call(this,type,fn,...rest);
  };
  proto.attachShadow=function(options) {
    const shadow=attachShadow.call(this,options);
    shadows.set(this,shadow);
    return shadow;
  };
  proto.getClientRects=function() {
    return this.isConnected && !this.closest('[hidden]') ? [{}] : [];
  };
  const head=doc.querySelector('thead tr');
  for (const name of ['公文文號','主旨','決行日期','決行人員','狀態','主管批示','檔號','分類號','案次','保存年限','結案方式','來文機關']) {
    const th=doc.createElement('th');
    th.textContent=name;
    head.append(th);
  }
  f.headers=head.cells;
  ['如擬。','閱','不如擬','如擬'].forEach((note,i)=>{
    const tr=doc.querySelector('tbody').insertRow();
    const numberCell=tr.insertCell(), docNo='115990000'+(i+1);
    const holder=doc.createElement('div');
    holder.id='demo_'+i+'_CNO_CODE';
    const link=doc.createElement('a');
    link.textContent=docNo;
    link.addEventListener('click',e=>{e.preventDefault();f.opened.push(docNo);});
    holder.append(link);
    const wrap=doc.createElement('span');
    wrap.className='gw-btns';
    numberCell.append(holder,wrap);
    const subject=['甲類示範 <img src=x>','乙類示範','丙類示範','丁類示範'][i];
    for (const text of [subject,'115/12/01','示範職稱','如擬',note,'115/0100/01','0100','01','5 年',
      i===3?'發文':'存查','示範機關']) tr.insertCell().textContent=text;
    f.entries.push({role:'DeciWaitFill',docNo,subject,link,wrap,tr,numberCell,subjectCell:tr.cells[1]});
  });
  if(mode==='pager')w.eval(readFileSync(join(__dirname,'../extension/edition.js'),'utf8'));
  w.eval(core);
  w.eval(source);
  const listeners=new Set();
  let state={status:'idle'};
  f.send=(status,more={})=>{
    state={status,...more};
    for (const fn of listeners) fn(state);
    return state;
  };
  const mock={
    check:()=>({ok:true}),state:()=>state,
    subscribe:fn=>{listeners.add(fn);fn(state);return ()=>listeners.delete(fn);},
    async start(items,event) {
      assert.equal(event.isTrusted,true);
      f.started.push(structuredClone(items));
      return f.send('running',{current:items[0].docNo,message:'正在核對'});
    },
    pause:()=>f.send('paused',{remaining:['1159900001'],message:'已暫停'}),
    async resume(event) {
      assert.equal(event.isTrusted,true);
      return f.send('running',{message:'繼續核對'});
    },
    cancel:()=>{f.cancelled++;return f.send('cancelled');}
  };
  f.adapter=mode==='pager'?{...mock,liveForm:true}:mode==='mock'?mock:mode==='unverified'?w.GW_NTPC_ARCHIVE.create():
    typeof mode==='object'?w.GW_NTPC_ARCHIVE.create(mode):undefined;
  f.notices=[];
  f.ui=w.GW_NTPC_ARCHIVE_UI.mount(doc,f.bar,()=>f.entries,f.adapter,(entry,button,valid)=>{
    if(valid())f.notices.push(entry.docNo);
  });
  f.press=el=>clicks.get(el).call(el,{type:'click',isTrusted:true,stopPropagation(){},preventDefault(){}});
  f.batch=()=>doc.querySelector('.batch-archive');
  f.reopened=()=>shadows.get(doc.querySelector('.gw-ntpc-archive-dialog'));
  f.open=i=>{
    f.press(i==null?f.batch():f.entries[i].wrap.querySelector('.archive'));
    const host=doc.querySelector('.gw-ntpc-archive-dialog');
    assert.equal(host.shadowRoot,null);
    f.root=shadows.get(host);
  };
  f.q=s=>f.root.querySelector(s);
  f.cmd=id=>f.press(f.q('#gw-bm-'+id));
  f.boxes=()=>[...f.root.querySelectorAll('[type=checkbox]')];
  f.checked=()=>f.boxes().map(box=>box.checked);
  f.filter=text=>{
    f.q('#gw-bm-search').value=text;
    f.q('#gw-bm-search').dispatchEvent(new w.Event('input'));
  };
  t.after(()=>{
    f.ui.destroy();
    assert.equal(listeners.size,0);
    assert.equal(doc.querySelector('.archive,.batch-archive,.gw-ntpc-archive-dialog'),null);
    assert.deepEqual(unexpected,[]);
    w.close();
  });
  return f;
}

function pager(t,pages=2){
  const f=fixture(t,'pager');
  f.tab.value='已決待歸（'+(pages*4)+'件）';
  const cell=f.doc.createElement('div');
  cell.id='ctl00$MainPlace$ugPARAMETER_pager';
  cell.innerHTML='每頁筆數<input id="ctl00_MainPlace_ugPARAMETER_PageSize" value="4">筆目前頁數'+
    '<select><option value="7">1</option>'+(pages===2?'<option value="15">2</option>':'')+'</select>/共計'+pages+'頁';
  f.doc.body.append(cell);
  f.changes=[];
  cell.addEventListener('change',event=>f.changes.push(event.target.value));
  f.ui.refresh();
  return f;
}
test('只有一頁或只辦單案時不增加換頁操作',t=>{
  const f=pager(t,1);
  f.open();
  assert.equal(f.q('#gw-bm-pages'),null);
  f.cmd('cancel');
  const g=pager(t);
  g.open(0);
  assert.equal(g.q('#gw-bm-pages'),null);
  assert.deepEqual(g.changes,[]);
});
for(const mode of ['expand','next'])test('多頁判存 · '+mode+' 只觸發原站換頁並重開核對，不沿用勾選或啟動送件',t=>{
  const f=pager(t);
  f.open();
  assert.match(f.q('#gw-bm-pages').textContent,/第 1 .* 2 頁/);
  f.cmd('all');
  f.cmd(mode);
  assert.deepEqual(f.changes,[mode==='expand'?'8':'15']);
  f.ui.refresh();
  assert.equal(f.reopened(),undefined);
  f.entries=f.entries.map(e=>({...e}));
  f.ui.refresh();
  f.root=f.reopened();
  assert.ok(f.root);
  assert.equal(f.boxes()[1].checked,false);
  assert.equal(f.boxes()[2].checked,false);
  if(mode==='next')assert.ok(f.q('#gw-bm-prev') && !f.q('#gw-bm-next'));
  assert.deepEqual(f.started,[]);
  assert.deepEqual(f.opened,[]);
});
test('多頁判存 · 處理中不換頁，完成後僅提示下一批',async t=>{
  const f=pager(t);
  f.open();
  f.cmd('all');
  f.cmd('go');
  await flush();
  assert.equal(f.started.length,1);
  f.cmd('next');
  assert.deepEqual(f.changes,[]);
  f.send('done',{message:'已完成'});
  assert.match(f.q('#gw-bm-live').textContent,/剩餘案件/);
  assert.equal(f.started.length,1);
});

test('篩選暫時排除隱藏列，清除搜尋可復原勾選，快選只作用於顯示列',async t=>{
  const f=fixture(t);
  f.batch().click();
  assert.equal(f.doc.querySelector('.gw-ntpc-archive-dialog'),null);
  f.open();
  const dialog=f.q('dialog');
  assert.equal(f.q('img'),null);
  assert.match(dialog.textContent,/甲類示範 <img src=x>/);
  assert.match(dialog.textContent,/檔號 115\/0100\/01｜分類號 0100｜案次 01｜保存年限 5 年/);
  assert.equal(f.q('.good').textContent,'如擬。');
  assert.deepEqual(f.checked(),[false,false,false,false]);
  assert.equal(f.boxes()[3].disabled,true);
  f.cmd('all');
  assert.deepEqual(f.checked(),[true,true,true,false]);
  f.filter('乙類');
  assert.deepEqual(f.checked(),[true,true,true,false]);
  assert.match(f.q('#gw-bm-count').textContent,/已選 1/);
  f.filter('');
  assert.deepEqual(f.checked(),[true,true,true,false]);
  f.filter('乙類');
  assert.equal(f.q('#gw-bm-only-ok').disabled,true);
  f.cmd('none');
  f.cmd('all');
  assert.deepEqual(f.checked(),[false,true,false,false]);
  f.filter('');
  assert.deepEqual(f.checked(),[false,true,false,false]);
  f.cmd('only-ok');
  assert.deepEqual(f.checked(),[true,false,false,false]);
  f.cmd('none');
  assert.equal(f.q('#gw-bm-go').disabled,true);
  f.filter('不會符合的關鍵字');
  assert.equal(f.q('#gw-bm-all').disabled,true);
  f.cmd('cancel');
  f.open();
  assert.deepEqual(f.checked(),[false,false,false,false]);
  assert.deepEqual(f.started,[]);
});

for(const [note,expected] of [['如擬',true],['如擬。',true],['准如擬',false],['如擬辦理，文存查。',false],
  ['115/12/23 13:15 如擬',false],['如擬，請轉知',false],['請修正後如擬',false],['不如擬',false],['悉',false]]){
  test('手動快選與預勾一致 · '+note,t=>{
    const f=fixture(t);
    f.entries[1].tr.cells[5].textContent=note;
    f.open();
    f.cmd('only-ok');
    assert.deepEqual(f.checked(),[true,expected,false,false]);
    assert.deepEqual(f.started,[]);
  });
}

test('只交接所選的可見合格案件，執行中防重複，支援暫停、續辦與結果待查',async t=>{
  const f=fixture(t);
  f.open();
  f.cmd('all');
  f.filter('乙類');
  assert.equal(f.q('#gw-bm-live').textContent,'1159900002');
  f.q('#gw-bm-go').click();
  assert.equal(f.started.length,0);
  f.cmd('go');
  f.cmd('go');
  await flush();
  assert.deepEqual(f.started,[[{docNo:'1159900002',subject:'乙類示範',role:'DeciWaitFill',note:'閱',
    fileNo:'115/0100/01',classification:'0100',caseNo:'01',retention:'5 年'}]]);
  assert.ok(f.boxes().every(b=>b.disabled));
  assert.match(f.q('#gw-bm-live').textContent,/正在核對/);
  f.cmd('pause');
  assert.equal(f.q('#gw-bm-resume').hidden,false);
  f.cmd('resume');
  await flush();
  assert.match(f.q('#gw-bm-live').textContent,/繼續核對/);
  f.send('done',{unknown:['1159900002']});
  assert.match(f.q('#gw-bm-live').textContent,/結果待查 1159900002/);
  f.cmd('cancel');
  assert.equal(f.cancelled,0);
});

test('單案獨立核對，預設不勾選，執行時按 Escape 也會停止後續案件',async t=>{
  const f=fixture(t);
  f.open(0);
  assert.deepEqual(f.checked(),[false]);
  assert.equal(f.q('.tools').hidden,true);
  f.boxes()[0].click();
  f.cmd('go');
  await flush();
  assert.equal(f.started[0][0].docNo,'1159900001');
  f.q('dialog').dispatchEvent(new f.w.KeyboardEvent('keydown',{key:'Escape'}));
  assert.equal(f.cancelled,1);
  assert.equal(f.doc.querySelector('dialog,.gw-ntpc-archive-dialog'),null);
});

test('搭配歸檔核心，逐案核對回條；末筆僅有存檔訊息不視為歸檔成功，不自動重送，另開核對窗可重新選取',async t=>{
  const acts=[];
  function simulate(phase,item,context) {
    assert.equal(context.valid(),true);
    const base={...item,phase,verified:true,clear:true,source:'虛構清單',editor:'虛構原函',
      method:'存查',enabled:true,classificationVerified:true,historyComplete:true,authorized:true,
      notice:{required:false},mail:{required:false}};
    if (phase==='list') return {...base,version:'初始',eligible:true,unique:true};
    if (phase==='form') return {...base,defaultsVerified:true,action:'確定'};
    if (phase==='alert') return {...base,kind:'alert',afterConfirm:true,message:'存檔作業完成'};
    if (phase==='result') return {...base,afterConfirm:true,
      message:item.docNo==='1159900001'?'核判存查作業成功':'存檔作業完成'};
    return base;
  }
  const f=fixture(t,{verifiedScreen:true,current:()=>true,read:simulate,
    act(phase,item,context) {
      acts.push(item.docNo+'-'+phase);
      return {...simulate(phase,item,context),ok:true};
    }});
  f.open();
  f.boxes()[0].click();
  f.boxes()[1].click();
  f.cmd('go');
  await flush();
  assert.deepEqual(acts,['1159900001-prepare','1159900001-confirm','1159900001-dismiss',
    '1159900002-prepare','1159900002-confirm','1159900002-dismiss']);
  assert.match(f.q('#gw-bm-live').textContent,/已確認 1159900001/);
  assert.match(f.q('#gw-bm-live').textContent,/結果待查 1159900002/);
  assert.equal(f.q('#gw-bm-resume').hidden,true);
  f.cmd('resume');
  f.cmd('cancel');
  f.open();
  f.cmd('all');
  // 新開核對窗時，已成功又回到待歸的案件可選，核對後第二案可由本人重新選取。
  assert.deepEqual(f.checked(),[true,true,true,false]);
  assert.equal(acts.length,6);
});

for (const mode of ['missing','unverified']) {
  test(mode+' 未串接時保留逐案查看原函與關閉，不能啟動歸檔',t=>{
    const f=fixture(t,mode);
    f.open();
    assert.match(f.q('dialog').textContent,/目前僅供核對/);
    assert.ok(f.boxes().every(box=>box.disabled && !box.checked));
    f.cmd('all');
    f.cmd('go');
    f.q('.original').click();
    assert.deepEqual(f.opened,[]);
    f.press(f.q('.original'));
    assert.deepEqual(f.opened,['1159900001']);
    f.press(f.q('.gw-modal-x'));
    assert.equal(f.doc.querySelector('.gw-ntpc-archive-dialog'),null);
    assert.deepEqual(f.started,[]);
  });
}

test('待發的同名按鈕、停用或不明的待歸按鈕均無法使案件合格',t=>{
  for (const change of [f=>f.action.remove(),f=>{f.action.disabled=true;},
    f=>{f.action.value='核判發文';},f=>f.bar.append(f.action.cloneNode(true))]) {
    const f=fixture(t);
    change(f);
    f.open();
    f.cmd('all');
    assert.ok(f.boxes().every(box=>box.disabled && !box.checked));
    assert.match(f.q('.reason:last-child')?.textContent || f.q('dialog').textContent,/核判存查|核對/);
    f.cmd('go');
    assert.deepEqual(f.started,[]);
  }
});

test('讀不到批示或只有狀態、日期仍可選案，批示變更也不擋歸檔',t=>{
  for (const change of [
    f=>{f.headers[5].textContent='決行狀態';},
    f=>{f.headers[3].textContent='批示';},
    f=>{f.entries[0].tr.cells[5].textContent='115/12/01 10:00';},
    f=>{f.entries[0].tr.cells[5].textContent='已決待歸';}
  ]){
    const f=fixture(t);
    change(f);
    f.open(0);
    assert.equal(f.boxes()[0].disabled,false);
    f.cmd('all');
    f.entries[0].tr.cells[5].textContent='如擬，請轉知';
    f.cmd('go');
    assert.equal(f.started.length,1);
  }
});
test('歸檔欄位或結案方式不足仍須提示核對',t=>{
  for (const change of [
    f=>{f.headers[7].hidden=true;},
    f=>{f.headers[8].textContent='限辦日期';},
    f=>{f.headers[9].textContent='年限備註';},
    f=>{f.entries[0].tr.cells[6].textContent='';},
    f=>{f.entries[0].tr.cells[10].textContent='';},
    f=>{f.adapter.check=()=>({ok:false,message:'請核對原函。'});}
  ]) {
    const f=fixture(t);
    change(f);
    f.open(0);
    assert.equal(f.boxes()[0].disabled,true);
    assert.match(f.q('.gw-batch-row .reason').textContent,/核對/);
    assert.equal(f.q('#gw-bm-go').disabled,true);
  }
});

test('同筆重繪只執行一次',t=>{
  const f=fixture(t);f.open();f.cmd('all');f.entries.push(f.entries[0]);f.cmd('go');
  assert.equal(f.started.length,1);
});

test('每次執行前主動回讀來源，換案或變更不依賴排程刷新',t=>{
  for (const change of [
    f=>{ f.entries[0].tr.cells[7].textContent='0110'; },
    f=>{ f.entries[0].role='DeciWaitSend'; },
    f=>{ f.entries[0].subjectCell.textContent='已換案'; },
    f=>{ f.entries[0].link.textContent='1159900002'; },
    f=>{ f.entries[0].tr.hidden=true; },
    f=>{ f.action.replaceWith(f.action.cloneNode(true)); },
    f=>{ f.tab.id='ctl00_MainPlace_bbtnHeadDeciWaitSend'; },
    f=>{ f.tab.classList.remove('glossyButtonHover'); }
  ]) {
    const f=fixture(t);
    f.open();
    f.cmd('all');
    change(f);
    f.cmd('go');
    assert.match(f.q('#gw-bm-live').textContent,/已變更/);
    assert.ok(f.boxes().every(box=>box.disabled && !box.checked));
    f.press(f.q('.original'));
    assert.deepEqual(f.opened,[]);
    assert.deepEqual(f.started,[]);
  }
});

test('僅承辦已決待歸掛載；更新不重複掛載，換頁、關閉設定及清空時移除',t=>{
  const f=fixture(t);
  const first=f.batch();
  f.ui.refresh();
  assert.equal(first,f.batch());
  assert.equal(f.doc.querySelectorAll('.gw-btn.archive').length,4);
  f.w.GW_UI_BUTTONS={archive:false};
  f.ui.refresh();
  assert.equal(f.batch(),null);
  f.w.GW_UI_BUTTONS.archive=true;
  f.ui.refresh();
  f.tab.id='ctl00_MainPlace_bbtnHeadDeciWaitSend';
  f.ui.refresh();
  assert.equal(f.batch(),null);
  f.tab.id='ctl00_MainPlace_bbtnHeadDeciWaitFill';
  f.entries=[];
  f.ui.refresh();
  assert.equal(f.batch(),null);
  assert.equal(f.doc.querySelector('.archive'),null);
  for (const url of ['https://doc2-4.ntpc.gov.tw/NTPC_SOD20/OD40/OD4000080_2.ASPX',
    'https://example.invalid/NTPC_SOD20/OD40/OD4000040_2.ASPX']) assert.equal(fixture(t,'mock',url).batch(),null);
});

test('從瀏覽器快取返回時可重新核對，舊勾選與未結案件不會沿用',t=>{
  const f=fixture(t);
  f.open();
  f.cmd('all');
  f.w.dispatchEvent(new f.w.PageTransitionEvent('pagehide',{persisted:true}));
  f.ui.refresh();
  f.open();
  assert.deepEqual(f.checked(),[false,false,false,false]);
  f.cmd('cancel');
  f.send('running');
  f.open();
  assert.ok(f.boxes().every(box=>box.disabled));
  f.w.dispatchEvent(new f.w.PageTransitionEvent('pagehide',{persisted:false}));
  assert.equal(f.batch(),null);
});

test('判存視窗不再另設郵件入口，開啟不勾選也不寄信',t=>{
  const f=fixture(t,'unverified');
  f.open();
  assert.equal(f.root.querySelector('.gw-ntpc-mail'),null);
  assert.deepEqual(f.notices,[]);
  assert.deepEqual(f.checked(),[false,false,false,false]);
  assert.deepEqual(f.started,[]);
});
