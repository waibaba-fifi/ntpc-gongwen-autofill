// 無網路。以每份虛構文件各自的隔離環境執行檢查函式及 manifest 的真實腳本。
'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');
const {page}=require('./ntpc-clerk-page');
const read=name=>readFileSync(path.join(__dirname,'../extension',name),'utf8');
const manifest=JSON.parse(read('manifest.json'));
const key='ntpcReconnectPagesV1';
const doc='https://doc2-4.ntpc.gov.tw';
const clerk=doc+'/NTPC_SOD20/OD40/OD4000040_2.ASPX', manager=clerk.replace('0040_2','0080_2');
const shell=doc+'/ntpc_sod20/OdMainFrame.aspx';
const school='https://www.chshs.ntpc.edu.tw/platform/home.php';
const wait=()=>new Promise(resolve=>setImmediate(resolve));
test('立即更新接受另一份已儲存的設定，失聯不阻擋手動更新，未存或換頁仍說明原因',async t=>{
  const f=fixture(t),api=f.load(),request={tabId:42,documentId:randomUUID()};
  const settings={...request,contextType:'TAB',frameId:0,documentUrl:'chrome-extension://local/options.html#sec-me'};
  assert.equal(await api.busy(false,request),true);
  f.contexts.push(settings);
  assert.equal(await api.busy(),false);
  assert.equal(api.reopen(),true);
  assert.equal(await api.busy(true,request),false);
  assert.equal(await api.busy(true,{...request,documentId:randomUUID()}),true);
  f.contexts.push({...settings,tabId:43});
  assert.equal(await api.busy(true,request),false);
  assert.equal(await api.busy(),true);
  assert.match(api.reason(),/設定.*沒有回應/);
  f.dirty=true;
  assert.equal(await api.busy(false,request),true);
  assert.match(api.reason(),/設定.*未儲存/);
  f.dirty=false;
  assert.equal(await api.busy(true,request),false);
  assert.equal(await api.busy(true),false);
  f.contexts.pop();
  settings.documentUrl='chrome-extension://local/local-preview.html';
  assert.equal(await api.busy(true,request),true);
});
function fixture(t){
  const tabs=[],contexts=[{contextType:'BACKGROUND'}],frames=[],calls=[],effects=[],local={};
  const forbid=m=>effects.push('不准傳送資料、導頁、發布或送件 '+m?.type);
  const f={tabs,contexts,frames,calls,local};
  const chrome={
    permissions:{contains:async()=>true},
    runtime:{getContexts:async()=>contexts,getManifest:()=>manifest,getURL:file=>'chrome-extension://local/'+file,sendMessage:async m=>{if(m.type!=='NTPC_UPDATE_SETTINGS_STATE'||![42,43,93].includes(m.tabId)||Object.keys(m).length!==2)return forbid();return {dirty:m.tabId===43?f.dirty:false};}},
    tabs:{query:async({url})=>{assert.ok(url.every(s=>s.startsWith('https://')));return tabs;},reload:forbid,remove:forbid,update:forbid},
    storage:{local:{
      get:async k=>({[k]:k==='gwConfig'?{createUrl:school}:structuredClone(local[k])}),
      set:async data=>{if(f.failWrite)throw Error();Object.assign(local,structuredClone(data));},
      remove:async k=>{delete local[k];}
    }},
    scripting:{async executeScript({target,world,func,args,files}){
      assert.equal(world,'ISOLATED');
      if(files)assert.equal(target.documentIds.length,1);
      calls.push(structuredClone({target,action:args?.[1],files}));
      const rows=frames.filter(p=>p.tabId===target.tabId &&
        (target.documentIds?target.documentIds.includes(p.documentId):target.allFrames||p.frameId===0));
      return Promise.all(rows.map(async p=>{
        f.before?.(args?.[1],p);
        if(files)for(const file of files)p.run(file);
        const result=func && await p.w.eval('('+func.toString()+')')(...structuredClone(args));
        return {documentId:p.documentId,frameId:p.frameId,result};
      }));
    }}
  };
  f.load=()=>vm.runInNewContext(read('edition.js')+'\n'+read('ntpc-update-pages.js')+'\nGW_NTPC_UPDATE_PAGES',{chrome,URL});
  f.add=async(url,outer)=>{
    const tabId=outer?.tabId??tabs.length+1;
    const tab={id:tabId,url:url+'?source=demo',status:'complete'};
    if(!outer)tabs.push(tab);
    const dom=new JSDOM(url===school||url===shell?'<main></main>':page(url===manager?'SubPreFlowArea':'HdlArea'),{
      url:tab.url,runScripts:'outside-only',pretendToBeVisual:true
    });
    const w=dom.window;
    // 讓所有檔案共用頂層 lexical scope，重新注入若重複宣告 const 即會拋錯。
    const run=file=>vm.runInContext(read(file),dom.getInternalVMContext(),{filename:file});
    const p={tabId,tab,w,run,documentId:randomUUID(),frameId:outer?2:0};
    frames.push(p);
    t.after(()=>w.close());
    if(outer){
      const frame=outer.w.document.createElement('frame');
      frame.id='FUNC';outer.w.document.body.append(frame);
      Object.defineProperty(frame,'contentDocument',{value:w.document});
      Object.defineProperty(w,'frameElement',{value:frame});
      dom.reconfigure({windowTop:outer.w});
    }
    const noop={addListener(){},removeListener(){}};
    w.chrome={runtime:{id:'a'.repeat(32),onMessage:noop,sendMessage:m=>m.type==="GWL_RECHECK"?Promise.resolve({ok:false}):forbid(m)},
      storage:{local:{get:async()=>({}),set:forbid},onChanged:noop}};
    w.fetch=w.open=w.confirm=w.HTMLFormElement.prototype.submit=forbid;
    w.HTMLElement.prototype.getClientRects=function(){return this.isConnected?[{}]:[];};
    for(const file of url===school?vm.runInNewContext(read('edition.js')+'\nGW_EDITION.schoolScripts'):manifest.content_scripts.find(g=>g.matches.includes(url))?.js||[])run(file);
    await wait();
    return p;
  };
  f.freshWorld=()=>{
    for(const {w} of frames){
      delete w.GW_NTPC_UPDATE_BUSY;
      delete w.GW_NTPC_UPDATE_CLEANUP;
    }
  };
  t.after(()=>assert.deepEqual(effects,[]));
  return f;
}
test('未開工作頁可更新，擴充功能設定、預覽或彈窗均延後',async t=>{
  const f=fixture(t),api=f.load();
  assert.equal(await api.busy(),false);
  assert.equal(await api.busy(true),false);
  assert.equal(await api.reconnect(),true);
  for(const contextType of ['TAB','POPUP','SIDE_PANEL','OFFSCREEN_DOCUMENT']){
    f.contexts.push({contextType});
    assert.equal(await api.busy(true),true);f.contexts.pop();
  }
  assert.deepEqual(f.calls,[]);
  assert.deepEqual(f.local,{});
});
test('更新只詢問 SPEED 與流程工作狀態，略過報表、查詢與登入',async t=>{
  const f=fixture(t),api=f.load();
  for(const url of [doc+'/SPEED30/SUPERDESK/SUPERDESK/Editor',doc+'/NTPC_SOD20/ODCM/ODCMPRESETFLOW.aspx',
    doc+'/NTPC_SOD20/OdPub/ReportViewer.aspx',doc+'/other',school.replace('home','index')]){
    f.tabs[0]={id:1,url,status:'complete'};
    assert.equal(await api.busy(),false);
  }
  for(const extra of [{status:'loading'},{incognito:true},{pendingUrl:school}]){
    f.tabs[0]={id:1,url:clerk,status:'complete',...extra};
    assert.equal(await api.busy(),true);
  }
  for(const extra of [{frozen:true},{discarded:true}]){
    f.tabs[0]={id:1,url:clerk,status:'complete',...extra};
    assert.equal(await api.busy(),false);
  }
  assert.equal(f.calls.length,2);
});
test('有勾選、選單、表單、附件、已收合校網草稿或無法檢查時都不先移除按鈕',async t=>{
  const f=fixture(t),api=f.load(),a=await f.add(clerk),b=await f.add(school);
  for(const [p,tag] of [[a,'<input type=checkbox checked>'],[a,'<dialog open></dialog>'],[a,'<textarea></textarea>'],
    [a,'<details open class="gw-ntpc-more"></details>'],[a,'<div class="gw-ntpc-archive-dialog"></div>'],
    [b,'<form hidden id="C11_RightList_FullForm"><input id="TB_pt_name" value="試填"></form>'],[b,'<textarea name="TB_pt_detail">草稿</textarea>'],[b,'<aside id="gw-ntpc-notice-review"></aside>']]){
    const el=p.w.document.createElement('div');el.innerHTML=tag;p.w.document.body.append(el);
    assert.equal(await api.busy(true),true,tag);el.remove();
  }
  b.w.GW_NTPC_UPDATE_BUSY=()=>{throw Error();};
  assert.equal(await api.busy(true),true);
  assert.ok(a.w.document.querySelector('.gw-ntpc-sign'));
  assert.ok(f.calls.every(x=>x.action==='check'));
  assert.deepEqual(f.local,{});
});
test('管理頁曾重載，未刷新且沒有連線的空白校網首頁可在下次更新時接回',async t=>{
  const f=fixture(t),api=f.load(),p=await f.add(school);
  // 保留校網原分頁，模擬原擴充功能已卸載，本版隔離世界尚未載入接手程式。
  p.w.GW_NTPC_UPDATE_CLEANUP();
  delete p.w.__gongwenPanel;
  f.freshWorld();
  const original=p.w.document.body.innerHTML;
  assert.equal(await api.busy(),false);
  assert.equal(await api.busy(true),false);
  assert.equal(p.w.document.body.innerHTML,original);
  assert.equal(f.calls.some(x=>x.files),false);
  assert.equal(await f.load().reconnect(),true);
  assert.equal(p.w.__gongwenPanel,true);
  assert.equal(f.calls.filter(x=>x.files).length,1);
  assert.equal(p.w.document.body.innerHTML,original);
});
test('斷線的校網頁有試填稿或已選附件時仍暫緩，絕不重新注入',async t=>{
  const f=fixture(t),api=f.load(),p=await f.add(school);
  p.w.GW_NTPC_UPDATE_CLEANUP();
  delete p.w.__gongwenPanel;
  f.freshWorld();
  for(const tag of ['<input id="TB_pt_name" hidden value="測試">','<input type="file" name="ptaFile_1">','<textarea name="TB_pt_detail">內容</textarea>',
    '<form id="C11_RightList_FullForm"><div contenteditable="true">試填</div></form>']){
    p.w.document.body.innerHTML=tag;
    const node=p.w.document.body.firstChild;
    if(node.type==='file')Object.defineProperty(node,'files',{value:[{}]});
    assert.equal(await api.busy(true),true);
    assert.equal(p.w.document.body.firstChild,node);
  }
  assert.deepEqual(f.local,{});
  assert.equal(f.calls.some(x=>x.files||x.action==='clean'),false);
});
test('失聯的承辦列或半載入的校網不可視為空白首頁',async t=>{
  for(const kind of [clerk,school]){
    const f=fixture(t),api=f.load(),p=await f.add(kind);
    delete p.w.GW_NTPC_UPDATE_CLEANUP;
    delete p.w.__gongwenPanel;
    delete p.w.__gongwenOdis;
    assert.equal(await api.busy(true),true);
    assert.deepEqual(f.local,{});
  }
});
test('只清理最後一次檢查的閒置文件，重新載入後照原清單或校網 manifest 各注入一次',async t=>{
  const f=fixture(t),api=f.load(),a=await f.add(clerk,await f.add(shell)),b=await f.add(school),c=await f.add(manager);
  assert.equal(await api.busy(),false);
  assert.ok(a.w.document.querySelector('.gw-ntpc-sign'));
  assert.equal(await api.busy(true),false);
  assert.equal(a.w.document.querySelector('.gw-ntpc-sign'),null);
  for(const p of [a,b,c]){
    p.w.dispatchEvent(new p.w.Event('pageshow'));
    p.w.dispatchEvent(new p.w.Event('gw-config-changed'));
    p.w.document.dispatchEvent(new p.w.Event('visibilitychange'));
  }
  assert.equal(a.w.document.querySelector('.gw-ntpc-sign'),null);
  assert.deepEqual(f.local[key].pages.map(x=>Object.keys(x).sort()),[a,b,c].map(()=>['documentId','kind','tabId']));
  assert.doesNotMatch(JSON.stringify(f.local),/https|demo|虛構|1159900001/);
  f.freshWorld();
  const next=f.load();
  assert.equal(await next.reconnect(),true);
  assert.equal(await next.reconnect(),true);
  assert.equal(a.w.document.querySelectorAll('.gw-ntpc-sign').length,1);
  assert.equal(c.w.document.querySelectorAll('.gw-ntpc-review').length,1);
  assert.equal(b.w.GW_NTPC_UPDATE_BUSY(),false);
  assert.equal(await next.busy(),false);
  assert.deepEqual(f.calls.filter(x=>x.files).map(x=>x.target.documentIds[0]).sort(),[a,b,c].map(p=>p.documentId).sort());
  assert.deepEqual(f.local,{});
});
test('背景重啟時即使舊版全域變數仍在也要完整載入新版腳本',async t=>{
  const f=fixture(t),api=f.load(),p=await f.add(clerk);
  assert.equal(await api.busy(true),false);
  assert.equal(await f.load().reconnect(),true);
  assert.deepEqual(f.calls.find(c=>c.files).files,manifest.content_scripts[0].js);
  assert.equal(p.w.document.querySelectorAll('.gw-ntpc-sign').length,1);
});
test('第二頁在清理前開始操作，第一頁就地復原，不碰新稿',async t=>{
  const f=fixture(t),api=f.load(),a=await f.add(clerk),b=await f.add(school);
  f.before=(action,p)=>{
    if(action==='clean' && p===b)b.w.document.body.innerHTML='<form id="C11_RightList_FullForm"><input id="TB_pt_name" value="試填"></form>';
  };
  assert.equal(await api.busy(true),true);
  assert.equal(a.w.document.querySelectorAll('.gw-ntpc-sign').length,1);
  assert.ok(b.w.document.querySelector('form'));
  assert.deepEqual(f.calls.filter(x=>x.files).map(x=>x.files),[['odis.js']]);
  assert.deepEqual(f.local,{});
});
for(const mode of ['改頁','新稿','逾期','偽造類型','寫入失敗'])test('接回同一份頁面不依賴時間，已改頁不注入 · '+mode,async t=>{
  const f=fixture(t),api=f.load(),p=await f.add(school);
  f.failWrite=mode==='寫入失敗';
  assert.equal(await api.busy(true),f.failWrite);
  if(f.failWrite)assert.equal(p.w.__gongwenPanel,true);
  else{
    f.freshWorld();
    if(mode==='改頁')p.documentId=randomUUID();
    if(mode==='新稿')p.w.document.body.innerHTML='<input id="TB_pt_name" value="草稿">';
    if(mode==='逾期'){f.local[key].at-=180000;assert.equal(await f.load().reconnect(),true);assert.ok(f.calls.some(x=>x.files));return;}
    if(mode==='偽造類型')f.local[key].pages[0].kind='editor';
    assert.equal(await f.load().reconnect(),false);
  }
  assert.equal(f.calls.some(x=>x.files),false);
  assert.deepEqual(f.local,{});
});

function manualRequest(f){
  const r={tabId:93,documentId:randomUUID()};
  f.contexts.push({...r,contextType:'TAB',frameId:0,documentUrl:'chrome-extension://local/options.html'});
  return r;
}
test('手動更新略過登入、查詢、報表、Gmail、休眠分頁，保留原站勾選並重新接回清單',async t=>{
  const f=fixture(t),api=f.load(),r=manualRequest(f),p=await f.add(clerk,await f.add(shell));
  for(const url of [doc+'/login',doc+'/query',doc+'/NTPC_SOD20/OdPub/ReportViewer.aspx',
      'https://mail.google.com/mail/u/0/?fs=1&tf=cm',school.replace('home','index')])
    f.tabs.push({id:f.tabs.length+1,url,status:'complete'});
  f.tabs.push({id:16,url:clerk,discarded:true});
  const el=p.w.document.createElement('section');
  el.innerHTML='<input type=checkbox checked><details open class="gw-ntpc-more"></details><textarea hidden></textarea>';
  p.w.document.body.append(el);
  assert.equal(await api.busy(false,r),false);
  assert.equal(await api.busy(true,r),false);
  assert.ok(f.calls.every(c=>c.target.tabId===1));
  assert.equal(el.firstChild.checked,true);
  assert.ok(!JSON.stringify(f.local).includes('https'));
  f.freshWorld();
  assert.equal(await f.load().reconnect(),true);
  assert.equal(p.w.document.querySelectorAll('.gw-ntpc-sign').length,1);
  assert.equal(el.firstChild.checked,true);
  assert.equal(await api.busy(),true);
});
test('手動更新讓查詢頁留在公務雲框架，空白校網欄位不影響更新',async t=>{
  const f=fixture(t),api=f.load(),r=manualRequest(f);
  await f.add(doc+'/query',await f.add(shell));
  const p=await f.add(school);
  p.w.document.body.innerHTML='<form hidden id="C11_RightList_FullForm"><input id="TB_pt_name"><textarea name="TB_pt_detail"></textarea><div contenteditable=true><p><br></p></div><input type=file></form>';
  assert.equal(await api.busy(true,r),false);
  f.freshWorld();
  assert.equal(await f.load().reconnect(),true);
  assert.equal(p.w.__gongwenPanel,true);
});
test('校網有內文、附件或試填稿時，暫緩原因清楚且不包含欄位值',async t=>{
  const f=fixture(t),api=f.load(),r=manualRequest(f),p=await f.add(school);
  for(const markup of ['<input id="TB_pt_name" value="TESTTEXT">','<textarea name="TB_pt_detail">TESTTEXT</textarea>',
      '<div hidden id="gw-ntpc-notice-review"></div>','<input type=file name=ptaFile_1>']){
    p.w.document.body.innerHTML=markup;
    if(markup.includes('type=file'))Object.defineProperty(p.w.document.body.firstChild,'files',{value:[{}]});
    assert.equal(await api.busy(true,r),true);
    assert.match(api.reason(),/校網.*(內文|試填稿|附件)/);
    assert.doesNotMatch(api.reason(),/TESTTEXT/);
  }
  assert.equal(f.calls.some(x=>x.action==='clean'),false);
});
test('SPEED 僅已開啟可手動更新，原函有修改或工作時保留視窗並說明',async t=>{
  const f=fixture(t),api=f.load(),r=manualRequest(f),p=await f.add(doc+'/SPEED30/SUPERDESK/SUPERDESK/Editor');
  p.w.GW_NTPC_EDITOR_UPDATE_REASON=()=>'';
  assert.equal(await api.busy(true,r),false);
  p.w.GW_NTPC_EDITOR_UPDATE_REASON=()=>'SPEED 原函有編輯紀錄';
  assert.equal(await api.busy(true,r),true);
  assert.match(api.reason(),/原函有編輯/);
  assert.equal(f.calls.some(x=>x.action==='clean'),false);
});
test('判存核對窗剛在清理前打開時，保留選擇與操作按鈕',async t=>{
  const f=fixture(t),api=f.load(),r=manualRequest(f),p=await f.add(clerk);
  f.before=(action,frame)=>{
    if(action==='clean')frame.w.document.body.insertAdjacentHTML('beforeend','<div class="gw-ntpc-archive-dialog"></div>');
  };
  assert.equal(await api.busy(true,r),true);
  assert.match(api.reason(),/判存核對窗/);
  assert.ok(p.w.document.querySelector('.gw-ntpc-sign'));
  assert.ok(p.w.document.querySelector('.gw-ntpc-archive-dialog'));
});

test('手動更新略過閒置的流程頁，背景更新仍等候',async t=>{
  for(const [type,name] of [['PRESETFLOW','會辦設定'],['SETDECISPEED','陳核速別'],['SETFILLDATA_1','歸檔註記']]){
    const f=fixture(t),api=f.load(),r=manualRequest(f);
    await f.add(doc+'/NTPC_SOD20/ODCM/ODCM'+type+'.aspx');
    assert.equal(await api.busy(false,r),false);
    assert.equal(await api.busy(false),true);
    assert.ok(api.reason().includes(name));
  }
});
