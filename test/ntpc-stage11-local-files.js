// 測試只使用記憶體中的 File、資料夾與寫入串流。沒有呼叫作業系統的檔案選擇器。
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {File} = require('node:buffer');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const script = readFileSync(path.join(__dirname,'../extension/ntpc-local-files.js'),'utf8');
const docNo = '1159900001', first = '虛構表格.odt', second = '虛構簡章.pdf';
const metadata = [{name:first,size:4},{name:second,size:'1.25 MB'}];
const data = (name,size,fill=17) => new File([new Uint8Array(size).fill(fill)], name, {lastModified:1});
const sources = () => [data(second,1310720,9),data(first,4,7)];
const error = name => Object.assign(new Error(),{name});

function setup(t, files = structuredClone(metadata), opts = {}) {
  const {window:w} = new JSDOM('<div id="host"></div>',{runScripts:'outside-only',pretendToBeVisual:true});
  const doc = w.document, container = doc.querySelector('div').attachShadow({mode:'closed'}).appendChild(doc.createElement('div'));
  const f = {w,files,container,valid:true,pickers:[],directories:[],calls:[],output:new Map(),
    created:[],writes:[],closed:[],aborted:[],checks:[],other:[],modes:[]};
  w.Date.now = () => Date.UTC(2026,11,31,16); // 臺灣已是次年一月。
  const events = new WeakMap(), add = w.HTMLElement.prototype.addEventListener;
  w.HTMLElement.prototype.addEventListener = function(type,fn,options) {
    if (type === 'click' || type === 'change') events.set(this,fn);
    add.call(this,type,fn,options);
  };
  const forbidden = () => f.other.push('不應提交、刪除、讀取設定或連線');
  w.fetch = w.open = w.XMLHttpRequest.prototype.open = w.HTMLFormElement.prototype.submit =
    w.HTMLFormElement.prototype.requestSubmit = w.Storage.prototype.setItem = forbidden;
  w.chrome = {runtime:{sendMessage:forbidden},storage:{local:{set:forbidden}}};
  const dir = {
    removeEntry:forbidden,
    async getDirectoryHandle(name, options) {
      f.directories.push([name,options.create]);
      f.onDirectory?.();
      return dir;
    },
    async getFileHandle(name,{create}) {
      f.calls.push([name,create]);
      if (f.rejectAccess) throw error('NotAllowedError');
      if (f.directoryAsFile) throw error('TypeMismatchError');
      if (!create) {
        f.onCheck?.(name);
        if (!f.output.has(name)) throw error('NotFoundError');
      } else {
        f.created.push(name);
        if (!f.output.has(name)) f.output.set(name,data(name,0));
        f.onCreate?.(name);
      }
      return {
        async getFile() {
          f.checks.push(name);
          return f.output.get(name);
        },
        async createWritable(options) {
          f.modes.push(options.mode);
          let next;
          return {
            async write(file) {
              f.writes.push(file.name);
              next = new Uint8Array(await file.arrayBuffer());
              if (f.failAt === name) throw error('QuotaExceededError');
              if (f.corrupt === name) next[next.length - 1] ^= 1;
              f.onWrite?.(name);
            },
            async close() {
              f.closed.push(name);
              if (f.truncate === name) next = next.slice(1);
              f.output.set(name,new File([next],name,{lastModified:4}));
            },
            async abort(){ f.aborted.push(name); }
          };
        }
      };
    }
  };
  if (!opts.unsupported) w.showDirectoryPicker = async options => {
    f.pickers.push(options.mode);
    await f.onPicker?.();
    return dir;
  };
  w.eval(script);
  f.dispose = w.GW_NTPC_LOCAL_FILES.mount(doc,container,{
    docNo:opts.docNo ?? docNo, current:()=>f.valid, files
  });
  f.button = container.querySelector('button');
  f.input = container.querySelector('input[type=file]');
  f.status = () => container.querySelector('.local-status')?.textContent;
  f.set = list => Object.defineProperty(f.input,'files',{configurable:true,value:list});
  f.select = (list = sources()) => {
    f.set(list);
    return events.get(f.input)?.({isTrusted:true,stopPropagation(){}});
  };
  f.save = () => events.get(f.button)?.({isTrusted:true,stopPropagation(){}});
  t.after(() => {
    f.dispose();
    w.close();
    assert.deepEqual(f.other,[]);
  });
  return f;
}

test('僅從本人多選檔案及另存指令開始，依原檔名配對、臺灣年月與文號分層，逐位元組讀回相符',async t=>{
  const f=setup(t);
  assert.ok(f.input.multiple);
  assert.equal(f.button.type,'button');
  assert.match(f.container.textContent,/無法驗證下載來源/);
  f.set(sources());
  f.input.dispatchEvent(new f.w.Event('change'));
  assert.ok(f.button.disabled);
  await f.save();
  f.select();
  assert.match(f.status(),/檔名相符/);
  f.button.click();
  assert.deepEqual(f.pickers,[]);
  await Promise.all([f.save(),f.save()]);
  assert.deepEqual(f.pickers,['readwrite']);
  assert.deepEqual(f.directories,[['116年01月',true],[docNo,true]]);
  assert.deepEqual(f.calls.slice(0,2),[[first,false],[second,false]]);
  assert.deepEqual(f.created,[first,second]);
  assert.deepEqual(f.closed,[first,second]);
  assert.deepEqual(f.aborted,[]);
  assert.deepEqual(f.modes,['exclusive','exclusive']);
  assert.ok(f.checks.filter(name=>name===first).length>=3);
  assert.equal(new Uint8Array(await f.output.get(first).arrayBuffer())[0],7);
  assert.match(f.status(),/2 件已逐一讀回/);
  assert.ok(f.button.disabled);
  await f.save();
  assert.equal(f.pickers.length,1);
});

test('SPEED 大小未列或經過四捨五入仍可選取非空附件',t=>{
  for(const size of ['','0 B','? KB','1.25 KB',null]){
    const bytes=1286;
    const f=setup(t,[{name:first,size}]);
    f.select([data(first,bytes)]);
    assert.equal(!f.button.disabled,true,String(size)+' '+bytes);
    assert.doesNotMatch(f.status(),/差異超過/);
    assert.deepEqual(f.pickers,[]);
  }
});

test('手動另存允許部分、多選、同名和改名，僅空選或空檔不寫入',async t=>{
  const f=setup(t);
  const [a,b]=sources();
  for(const list of [[a],[a,b,b],[a,a],[a,b,data('額外.pdf',1)],[a,data('虛構表格 (1).odt',4)]]){
    f.select(list);assert.equal(f.button.disabled,false);assert.match(f.status(),/按所選/);
  }
  for(const list of [[],[a,data(first,0)]]){
    f.select(list);
    assert.ok(f.button.disabled);
    await f.save();
  }
  assert.equal(f.pickers.length,0);
});
test('同名附件分別另存並讀回，保留兩份',async t=>{
  const f=setup(t,[metadata[0],metadata[0]]);
  const a=data(first,4);
  f.select([a,a]);await f.save();
  assert.equal(new Set(f.created).size,2);
});
test('不接受無效文號、空清單或可能越出目標資料夾的檔名',t=>{
  const invalid = [[],
    ...['../附件','.', '..', '資料夾\\檔案.pdf','附件:資料','頁尾.','CON.pdf','nul',' 空白'].map(name=>[{name,size:4}])];
  for (const list of invalid) {
    const f=setup(t,list);
    assert.ok(f.input.disabled && f.button.disabled);
    assert.equal(f.pickers.length,0);
  }
  assert.ok(setup(t,metadata,{docNo:'其他'}).button.disabled);
});
test('同名項目略過並處理其餘檔案，包括空檔和目錄。權限錯誤不當成缺檔',async t=>{
  for (const condition of ['zero','full','directoryAsFile','rejectAccess']) {
    const f=setup(t);
    if (condition === 'zero' || condition === 'full') f.output.set(second,data(second,condition==='zero'?0:4));
    else f[condition]=true;
    f.select();
    await f.save();
    const partial=['zero','full'].includes(condition);
    assert.deepEqual(f.created,partial?[first]:[]);
    assert.deepEqual(f.writes,partial?[first]:[]);
    assert.match(f.status(),partial?/略過 1 件/:/未寫入附件/);
  }
});
test('預查之後才出現的項目不覆蓋，取得把手後或寫入期間有其他內容也停止',async t=>{
  for (const stage of ['onCheck','onCreate','onWrite']) {
    const f=setup(t);
    const race = data(first,9);
    f[stage]= name=>{
      if (name===first && (stage!=='onCheck' || f.calls.length>2)) f.output.set(name,race);
    };
    f.select();
    await f.save();
    assert.equal(f.output.get(first),race);
    assert.deepEqual(f.closed,[]);
    assert.deepEqual(f.aborted,stage==='onWrite'?[first]:[]);
    assert.match(f.status(),/未覆蓋/);
  }
});
test('讀回能攔下超過 1 MiB 後的最後一個位元組不符、長度不符及寫入失敗',async t=>{
  for (const mode of ['corrupt','truncate','failAt']) {
    const f=setup(t);
    f[mode]=second;
    f.select();
    await f.save();
    assert.match(f.status(),/已核對 1 件/);
    assert.doesNotMatch(f.status(),/逐位元組相符/);
    assert.deepEqual(f.aborted,mode==='failAt'?[second]:[]);
    assert.ok(f.button.disabled);
  }
});
test('選取後換案不啟動另存，同案清單重繪沿用本人選取',async t=>{
  for (const change of [f=>{f.valid=false;}, f=>{f.files[0].name=second;}, f=>f.set(sources())]) {
    const f=setup(t);
    f.select();
    change(f);
    await f.save();
    assert.equal(f.pickers.length,f.valid?1:0);
    assert.match(f.status(),f.valid?/逐位元組相符/:/已改變/);
  }
});
test('選擇資料夾後、建立目錄時或寫入中換案，關閉面板及離開頁面都不繼續寫入',async t=>{
  for (const stage of ['onPicker','onDirectory','onWrite','dispose','pagehide']) {
    const f=setup(t);
    if (stage==='dispose') f.onPicker=()=>f.dispose();
    else if (stage==='pagehide') f.onPicker=()=>f.w.dispatchEvent(new f.w.Event('pagehide'));
    else f[stage]=()=>{f.valid=false;};
    f.select();
    await f.save();
    assert.deepEqual(f.closed,[]);
    assert.deepEqual(f.aborted,stage==='onWrite'?[first]:[]);
    if (stage!=='onWrite') assert.deepEqual(f.created,[]);
  }
});
test('取消資料夾不會重試，瀏覽器無法另存時保留核對功能',async t=>{
  const f=setup(t);
  f.onPicker=()=>{throw error('AbortError');};
  f.select();
  await f.save();
  assert.match(f.status(),/已取消另存/);
  assert.deepEqual(f.pickers,['readwrite']);
  assert.deepEqual(f.created,[]);
  const g=setup(t,metadata,{unsupported:true});
  g.select();
  await g.save();
  assert.match(g.status(),/僅能核對/);
  assert.deepEqual(g.pickers,[]);
});
test('與 SPEED 附件清單串接，配對系統原檔名後才掛載，換案時不沿用選取結果',async t=>{
  for (const stale of [false,true]) {
    const f=setup(t);
    f.dispose();
    const doc=f.w.document;
    f.w.HTMLElement.prototype.getClientRects=function() {return this.isConnected?[{}]:[];};
    doc.body.insertAdjacentHTML('beforeend',
      '<div class="noselect desktop-title">公文文號：'+docNo+'</div><section class="ContentEditor"></section>'+
      '<div class="doc-item-info u-scrollable"><ul class="doc-sub-list dropdown-menu">'+
      '<li class="doc-sub-list-item"><span class="doc-sub-list-content">'+
      '<span class="doc-sub-list-label">來文附件</span><a download>甲檔</a></span>'+
      '<div class="doc-sub-list-btn-list"><button class="icon-download" type="button"></button></div></li></ul></div>'+
      '<div id="tempPopWindow" role="dialog"><div id="attachment-grid">'+
      '<table><thead><tr><th hidden></th><th></th><th></th><th></th><th data-field="Description"></th>'+
      '<th data-field="FileNameDisplay"></th><th data-field="Size"></th><th data-field="AttKind"></th></tr></thead></table>'+
      '<div class="k-grid-content"><table class="k-selectable"><tbody><tr class="k-master-row">'+
      '<td hidden></td><td></td><td></td><td></td><td>甲檔</td><td>'+first+'</td><td>4 B</td>'+
      '<td>電子來文附件</td></tr></tbody></table></div></div></div>');
    f.w.eval(readFileSync(path.join(__dirname,'../extension/ntpc-files.js'),'utf8'));
    const dispose=f.w.GW_NTPC_FILES.mount(doc,f.container,{
      docNo,current:()=>true,source:doc.querySelector('.ContentEditor')
    });
    f.container.querySelector('details').open=true;
    doc.querySelector('#tempPopWindow').remove();
    f.button=f.container.querySelector('.local-save');
    f.input=f.container.querySelector('.local-select');
    assert.ok(f.button && f.input);
    f.select([data(first,4)]);
    assert.ok(!f.button.disabled);
    if (stale) doc.querySelector('.desktop-title').textContent='其他公文';
    await f.save();
    assert.deepEqual(f.closed,stale?[]:[first]);
    assert.match(f.status(),stale?/已改變/:/逐位元組相符/);
    dispose();
  }
});

test('同案所有頁面可讀，時間、欄位位移及意見數量不影響匯出',t=>{
  const {window:w}=new JSDOM('',{runScripts:'outside-only'});t.after(()=>w.close());w.eval(script);
  const mock=(page,author,body)=>({page,width:595,height:842,items:[
    [54,769,'示範簽辦歷程表'],[367,748,'頁次：第'+page+'頁/共2頁'],[54,704,'公文文號'],[121,703,docNo],
    [66,646,'主旨'],[121,647,'示範案件'],[275,593,'意見'],[206,562,author],[274,562,body],[474,562,'115/12/01 10:22']
  ].map(([x,y,str])=>({x,y,str}))});
  const pdf={numPages:2,pages:[mock(1,'虛構甲','一、請核示。'),mock(2,'虛構乙','如擬。')]};
  const source={docNo,subject:'示範案件',comments:[{author:'虛構甲',body:'一、請核示。',date:'115/12/01 10:22'},
    {author:'虛構乙',body:'如擬。',date:'2026/12/01 10:22'}]};
  const check=(p,s)=>w.GW_NTPC_HISTORY.inspect(p,s);
  assert.deepEqual({...check(pdf,source)},{ok:true,pages:2});
  assert.equal(check(pdf,{...source,comments:source.comments.slice(0,1)}).ok,true);
  const mixed=structuredClone(pdf);mixed.pages[1].items[3].str='1159900002';
  assert.equal(check(mixed,source).ok,false);
  assert.equal(check({...pdf,numPages:3},source).ok,false);
  const pages=Array.from({length:33},()=>({...pdf.pages[0],width:850,height:595}));
  assert.equal(check({numPages:pages.length,pages},source).ok,true);
  for(const change of [
    p=>p.pages[1].items[9].str='115/12/01 10:23',p=>p.pages[1].items[8].x=136,
    p=>p.pages[1].items[7].str='虛構甲',p=>p.pages[1].items[8].str='如擬。另有批示',
    (p,s)=>s.comments.push({...s.comments[0]}), (p,s)=>s.comments=[]
  ]){
    const p=structuredClone(pdf),s=structuredClone(source);change(p,s);
    assert.equal(check(p,s).ok,true,String(change));
  }
});
test('簽辦歷程預覽依序繪製每一頁，換案停止且釋放文件',async t=>{
  const {window:w}=new JSDOM('<div></div>',{runScripts:'outside-only'});t.after(()=>w.close());w.eval(script);
  const target=w.document.querySelector('div'),seen=[];
  w.HTMLCanvasElement.prototype.getContext=()=>({});
  let clean=0;
  w.pdfjsLib={getDocument(opts){
    assert.equal(opts.isEvalSupported,false);
    return {promise:Promise.resolve({numPages:2,getPage:async i=>({getViewport:()=>({width:770,height:1092}),
      render:()=>{seen.push(i);return {promise:Promise.resolve()};}})}),destroy:()=>clean++};
  }};
  assert.equal(await w.GW_NTPC_HISTORY.render(new Uint8Array(),target,()=>true),true);
  assert.deepEqual(seen,[1,2]);
  assert.equal(target.querySelectorAll('canvas').length,2);
  seen.length=0;target.replaceChildren();
  assert.equal(await w.GW_NTPC_HISTORY.render(new Uint8Array(),target,()=>!seen.length),false);
  assert.equal(clean,2);
  assert.deepEqual(seen,[1]);
  assert.equal(target.childElementCount,0);
});

test('跨分鐘與空白關卡不阻擋，正文差異只提醒',t=>{
  const {window:w}=new JSDOM('',{runScripts:'outside-only'});t.after(()=>w.close());w.eval(script);
  const pdf={numPages:1,pages:[{page:1,width:595,height:842,items:[
    [54,769,'示範簽辦歷程表'],[367,748,'頁次：第1頁/共1頁'],[54,704,'公文文號'],[121,703,docNo],
    [66,646,'主旨'],[121,647,'示範案件'],[275,593,'意見'],
    [206,562,'承辦甲'],[274,562,'敬請核示。'],[474,545,'115/12/01 11:00'],[474,563,'115/12/01 10:05'],
    [206,510,'會辦乙'],[474,510,'115/12/01'],[532,510,'11:12'],
    [206,470,'主管丙'],[274,470,'如擬。'],[474,470,'115/12/01 11:50']
  ].map(([x,y,str])=>({x,y,str}))}]};
  const comments=[{author:'承辦甲',body:'敬請核示。',date:'115/12/01 10:05'},
    {author:'主管丙',body:'如擬。',date:'2026/12/1 11:50'}];
  const flow=['承辦甲','會辦乙','主管丙'].map((author,i)=>({author,
    received:'115/12/01 '+['09:00','11:01','11:13'][i],sent:'115/12/01 '+['11:00','11:12','11:50'][i]}));
  const proof={docNo,subject:'示範案件',comments,flow};
  const verify=w.GW_NTPC_HISTORY.inspect;
  assert.equal(verify(pdf,proof).ok,true);
  const typed=structuredClone(proof);
  typed.comments[0].date='115/12/01 19:04';
  typed.flow[0].sent='115/12/01 19:05';
  assert.equal(verify(pdf,typed).ok,true);
  typed.comments[0].body='另一則示範意見';
  const advisory=verify(pdf,typed);
  assert.equal(advisory.ok,true);
  assert.equal(advisory.opinionWarning,true);
  assert.equal(verify(pdf,{docNo}).ok,true);
  const back=structuredClone(pdf),again=structuredClone(proof);
  back.pages[0].items.push({x:206,y:425,str:'承辦甲'},{x:274,y:425,str:'敬請核示。'},{x:474,y:425,str:'115/12/01 11:52'});
  again.flow.push({author:'承辦甲',received:'115/12/01 11:52',sent:''});
  assert.equal(verify(back,again).ok,true);
  again.comments.push({author:'承辦甲',body:'敬請核示。',date:'115/12/01 11:52'});
  assert.equal(verify(back,again).ok,true);
  for(const change of [
    (p,s)=>s.comments.pop(),(p,s)=>s.flow.splice(1,1),(p,s)=>delete s.flow,
    (p,s)=>s.flow[1].author='會辦丁',(p,s)=>s.flow[0].sent='115/12/01 11:01',
    (p,s)=>s.flow[1].received='115/12/01 11:15',(p,s)=>s.flow[0].sent='',
    p=>p.pages[0].items[9].str='115/02/30 11:00',p=>p.pages[0].items.splice(11,3),
    p=>p.pages[0].items.push({x:274,y:510,str:'另有意見'})
  ]){
    const [a,b]=structuredClone([pdf,proof]);change(a,b);
    assert.equal(verify(a,b).ok,true,String(change));
  }
});

test('待送出關卡不依賴列印時間',t=>{
  const {window:w}=new JSDOM('',{runScripts:'outside-only'});t.after(()=>w.close());w.eval(script);
  const at=Date.parse('2026-12-01T11:05:30+08:00');w.Date.now=()=>at+3000;
  const pdf={numPages:1,pages:[{page:1,width:595,height:842,items:[
    [54,769,'示範簽辦歷程表'],[367,748,'頁次：第1頁/共1頁'],[54,704,'公文文號'],[121,703,docNo],
    [66,646,'主旨'],[121,647,'示範案件'],[275,593,'意見'],
    [206,562,'虛構甲'],[274,562,'擬存查。'],[474,563,'115/12/01 11:05'],
    [367,728,'列印日期：'],[427,728,'115/12/01 11:05']
  ].map(([x,y,str])=>({x,y,str}))}]};
  const proof={docNo,subject:'示範案件',reportAt:at,
    comments:[{author:'虛構甲',body:'擬存查。',date:'115/11/30 16:20'}],
    flow:[{author:'虛構甲',received:'115/11/28 09:30',sent:''}]};
  const verify=w.GW_NTPC_HISTORY.inspect;
  assert.equal(verify(pdf,proof).ok,true);
  for(const change of [
    (p,s)=>s.reportAt-=180000,(p,s)=>delete s.reportAt,(p,s)=>s.flow[0].sent='115/11/30 16:30',
    (p,s)=>s.comments[0].date='115/12/01 11:10',(p,s)=>s.comments[0].date='115/11/20 15:00',
    (p,s)=>s.comments[0].author='虛構乙',(p,s)=>s.comments[0].body+='補充',
    p=>p.pages[0].items.pop(),p=>p.pages[0].items[9].str='115/12/01 11:04'
  ]){
    const [a,b]=structuredClone([pdf,proof]);change(a,b);
    assert.equal(verify(a,b).ok,true,String(change));
  }
  pdf.pages[0].items.splice(8,1);
  assert.equal(verify(pdf,{...proof,comments:[]}).ok,true);
});

test('沿用歷程與取得新歷程共用文號核對，不再逐關判斷',t=>{
  const {window:w}=new JSDOM('',{runScripts:'outside-only'});t.after(()=>w.close());w.eval(script);
  const at=Date.parse('2026-12-01T11:05:30+08:00');
  w.Date.now=()=>Date.parse('2026-12-02T08:45:30+08:00');
  const pdf={numPages:1,pages:[{page:1,width:595,height:842,items:[
    [54,769,'示範簽辦歷程表'],[367,748,'頁次：第1頁/共1頁'],[54,704,'公文文號'],[121,703,docNo],
    [66,646,'主旨'],[121,647,'示範案件'],[275,593,'意見'],
    [206,562,'虛構乙'],[274,562,'敬悉。'],[474,562,'115/12/01 09:00'],
    [162,510,'承辦'],[206,510,'虛構甲'],[274,510,'擬存查。'],[474,510,'115/12/01 11:05'],
    [367,728,'列印日期：'],[427,728,'115/12/01 11:05']
  ].map(([x,y,str])=>({x,y,str}))}]};
  const proof={docNo,subject:'示範案件',reuse:true,reportAt:at,
    comments:[{author:'虛構乙',body:'敬悉。',date:'115/12/01 09:00'},
      {author:'承辦-虛構甲',body:'擬存查。',date:'115/12/02 08:45'}],
    flow:[{author:'虛構乙',received:'115/12/01 08:45',sent:'115/12/01 09:00'},
      {author:'承辦-虛構甲',received:'115/12/01 09:30',sent:''}]};
  const verify=w.GW_NTPC_HISTORY.inspect;
  const result={ok:true,pages:1};
  assert.deepEqual({...verify(pdf,proof)},result);
  const edge=structuredClone(proof);
  edge.comments[1].date='115/12/02 08:46';
  edge.reportAt+=60000;
  assert.deepEqual({...verify(pdf,edge)},result);
  for(const change of [
    (p,s)=>delete s.reuse,(p,s)=>s.reuse='true',(p,s)=>s.reuse=false,(p,s)=>delete s.flow,
    (p,s)=>delete s.reportAt,(p,s)=>s.reportAt+=120000,(p,s)=>s.reportAt-=120000,
    (p,s)=>s.flow[1].received='115/12/01 11:06',(p,s)=>s.flow[1].sent='115/12/01 11:05',
    (p,s)=>s.flow[1].author='虛構丙',(p,s)=>s.comments[1].date='115/12/02 08:47',
    (p,s)=>s.comments[1].body+='修訂',(p,s)=>s.comments[1].author='虛構丙',
    (p,s)=>s.comments[0].date='115/12/01 09:01',(p,s)=>s.comments[0].body+='補充',
    (p,s)=>{s.flow[0].received='115/12/01 09:00';s.flow[0].sent='';},
    (p,s)=>{p.pages[0].items[7].str=s.flow[0].author=s.comments[0].author='虛構甲';},
    (p,s)=>{p.pages[0].items[12].str=s.comments[1].body='';},
    (p,s)=>{p.pages[0].items[13].str=s.flow[1].received;},
    p=>p.pages[0].items.pop(),
    p=>p.pages[0].items[5].str='另一件',p=>p.pages[0].items[13].str='115/12/01 11:04'
  ]){
    const [a,b]=structuredClone([pdf,proof]);change(a,b);
    assert.equal(verify(a,b).ok,true,String(change));
  }
});

test('原站大小差異選檔及寫入後都提醒，大小更新不擋另存',async t=>{
  const f=setup(t,[{name:first,size:'1.00 KB'}]);
  f.select([data(first,512)]);
  assert.match(f.status(),/差異超過 20%.*虛構表格.*512/);
  assert.equal(f.button.disabled,false);
  f.files[0].size='2,048 B';
  await f.save();
  assert.match(f.status(),/1 件已逐一讀回.*差異超過 20%.*2,048 B/);
  const g=setup(t,[{name:first,size:'1,000 bytes'}]);
  g.select([data(first,800)]);
  assert.doesNotMatch(g.status(),/差異超過/);
});
