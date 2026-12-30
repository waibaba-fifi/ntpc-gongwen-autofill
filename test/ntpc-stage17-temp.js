// 記憶體模擬 Chrome 事件與已核對的草稿結果，不操作瀏覽器、下載或郵件。
'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const vm=require('node:vm');
const path=require('node:path');
const code=require('node:fs').readFileSync(path.join(__dirname,'../extension/background.js'),'utf8');
const origin='https://doc2-4.ntpc.gov.tw', editor=origin+'/SPEED30/SUPERDESK/SUPERDESK/Editor';
const list=origin+'/NTPC_SOD20/OD40/OD4000040_2.ASPX',shell=origin+'/ntpc_sod20/OdMainFrame.aspx';
const docNo='1159900001',due='待核對',id='a'.repeat(32);
const result={ok:true,count:3,reused:2,added:0};
const settle=()=>new Promise(resolve=>setImmediate(resolve));

function fixture(t){
  const timers=new Map(),events={},release=[],order=[];
  let receive,now=1000;
  const source={id:1,url:shell,status:'complete',incognito:false};
  const page={id:2,url:editor,status:'complete',incognito:false,openerTabId:1};
  const sender={id,origin,frameId:5,documentId:randomUUID(),url:list,tab:source};
  const f={release,order,page,source,sender,tick:delta=>now+=delta,events,result,open:false};
  for(const name of ['onCreated','onUpdated','onRemoved','onReplaced']){
    const set=new Set();
    events[name]={addListener:fn=>set.add(fn),removeListener:fn=>set.delete(fn),size:()=>set.size,
      emit:(...args)=>{for(const fn of set)fn(...args);}};
  }
  const tabs={...events,query:async()=>f.open?[page]:[],get:async i=>i===1?source:page,
    update:async()=>page,
    async sendMessage(i,m,opts){
      if(m.type==='NTPC_SOURCE_CURRENT'){
        assert.equal(i,source.id);return {ok:!f.changed};
      }
      assert.equal(i,page.id);
      if(m.type==='NTPC_IDENTIFY')return {ok:true,docNo:f.caseNo||docNo,targetId:randomUUID()};
      if(m.type==='NTPC_GMAIL_READY')return {ok:true};
      if(m.type==='NTPC_SHOW_GMAIL')return f.result;
      if(m.type==='GWL_RELEASE_EDITOR'){
        order.push('release');
        release.push(structuredClone({i,m,opts}));
        if(f.closed)throw Error('頁面已離開');
        return {ok:true};
      }
      throw Error('非預期操作');
    }
  };
  const nothing={addListener(){}};
  const ctx=vm.createContext({URL,Date:{now:()=>now},GW_EDITION:{id:'ntpc-chshs',stage:16},importScripts(){},
    setTimeout(fn,ms){timers.set(fn,ms);return fn;},clearTimeout(fn){timers.delete(fn);},
    chrome:{tabs,action:{onClicked:nothing},runtime:{id,onInstalled:nothing,onMessage:{addListener(fn){receive=fn;}}}}});
  vm.runInContext(code,ctx);
  f.nonce=randomUUID();
  f.watch=()=>ctx.GW_NTPC_TEMP.watch(sender,docNo,f.nonce);
  f.create=(tab=page)=>{f.open=true;events.onCreated.emit(tab);};
  f.updated=(tab,info={})=>events.onUpdated.emit(tab.id,info,tab);
  f.request=(opts={},from=sender)=>new Promise(resolve=>{
    receive({type:'NTPC_OPEN_GMAIL',nonce:randomUUID(),docNo,due,...opts},from,r=>{
      order.push('reply');resolve(structuredClone(r));
    });
  });
  f.first=async()=>assert.deepEqual(await f.request({nonce:f.nonce}),{ok:false,needEditor:true});
  f.retry=(opts={},from)=>f.request({openingNonce:f.nonce,...opts},from);
  t.after(()=>{
    for(const [fn,ms] of timers){assert.equal(ms,180000);fn();}
    assert.equal(timers.size,0);
    for(const event of Object.values(events))assert.equal(event.size(),0);
  });
  return f;
}

test('承辦存檔只通知本次由同清單開啟、由空白切入 SPEED 的原頁一次',async t=>{
  const f=fixture(t), tracker=f.watch();
  f.create({...f.page,url:'about:blank',status:'loading'});
  f.updated(f.page,{url:editor,status:'complete'});
  const finish=()=>tracker.finish(2,f.nonce,'files');
  assert.deepEqual(await Promise.all([finish(),finish()]),[true,false]);
  assert.equal(await finish(),false);
  assert.deepEqual(f.release,[{i:2,m:{type:'GWL_RELEASE_EDITOR',docNo,nonce:f.nonce,kind:'files'},opts:{frameId:0}}]);
});

test('既有頁、無法核對來源、一般與無痕混用、一次多開或非本案頁全部保留',async t=>{
  for(const action of [
    f=>f.updated(f.page,{status:'complete'}),
    f=>f.create({...f.page,openerTabId:undefined}),
    f=>f.create({...f.page,openerTabId:4}),
    f=>f.create({...f.page,incognito:true}),
    f=>f.create({...f.page,incognito:undefined}),
    f=>{f.create();f.create({...f.page,id:3});},
    f=>{f.create({...f.page,url:origin+'/other'});f.updated(f.page,{url:editor});},
    f=>{f.create();f.updated({...f.page,url:origin+'/other'},{url:origin+'/other'});f.updated(f.page,{url:editor});},
    f=>{f.create();f.events.onRemoved.emit(2);},
    f=>{f.create();f.events.onReplaced.emit(4,2);},
    f=>{f.create();f.page.pinned=true;},
    f=>{f.create();f.page.discarded=true;},
    f=>{f.create();f.page.openerTabId=4;},
    f=>{f.create();f.source.url=editor;},
    f=>{f.create();f.tick(180000);},
  ]){
    const f=fixture(t), tracker=f.watch();
    action(f);
    assert.equal(await tracker.finish(2,f.nonce,'files'),false,String(action));
    assert.deepEqual(f.release,[]);
  }
});

test('取消、識別碼與類型不符、錯頁或無痕來源不傳收尾訊息',async t=>{
  for(const key of ['end','nonce','kind','tab','private','origin']){
    const f=fixture(t);
    if(key==='private')f.source.incognito=true;
    if(key==='origin')f.sender.url=editor;
    const tracker=f.watch();
    f.create();
    if(key==='end')tracker.end();
    assert.equal(await tracker.finish(key==='tab'?3:2,key==='nonce'?randomUUID():f.nonce,key==='kind'?'send':'files'),false);
    assert.deepEqual(f.release,[]);
  }
});

test('Gmail 清單初次找不到原函，點文號後跨多次讀取，回覆成功後才用最後識別碼通知原頁',async t=>{
  const f=fixture(t);
  await f.first();
  f.page.status='loading';
  f.create();
  assert.deepEqual(await f.retry(),{ok:false,loading:true});
  f.page.status='complete';
  f.updated(f.page,{status:'complete'});
  const nonce=randomUUID();
  assert.deepEqual(await f.retry({nonce}),result);
  await settle();
  assert.deepEqual(f.order,['reply','reply','reply','release']);
  assert.deepEqual(f.release,[{i:2,m:{type:'GWL_RELEASE_EDITOR',docNo,nonce,kind:'gmail'},opts:{frameId:0}}]);
  assert.equal(f.events.onCreated.size(),0);
});

test('沿用舊 SPEED、只重載、不同來源清單或工作、附件核對失敗均不關頁',async t=>{
  for(const key of ['existing','reload','nonce','document','frame','case','date','noClick','incomplete','error','changed']){
    const f=fixture(t);
    if(key!=='existing')await f.first();
    if(key==='reload'||key==='existing')f.open=true;
    else f.create();
    const msg={},sender={...f.sender};
    if(key==='nonce')msg.openingNonce=randomUUID();
    if(key==='document')sender.documentId=randomUUID();
    if(key==='frame')sender.frameId++;
    if(key==='case')msg.docNo=f.caseNo='1159900002';
    if(key==='date')msg.due='116/03/10';
    if(key==='incomplete')f.result={...result,count:2};
    if(key==='error')f.result={ok:false,code:'gmail'};
    if(key==='changed')f.changed=true;
    const r=key==='existing'||key==='noClick'?await f.request():await f.retry(msg,sender);
    await settle();
    assert.equal(r.ok,!['error','changed'].includes(key),key);
    if(key==='incomplete'){assert.equal(f.release.length,1);continue;}
    assert.deepEqual(f.release,[],key);
  }
});

test('收尾訊息遭拒不影響已成功的 Gmail 草稿，不重試',async t=>{
  const f=fixture(t);
  await f.first();
  f.create();
  f.closed=true;
  assert.deepEqual(await f.retry(),result);
  await settle();
  assert.deepEqual(f.order,['reply','reply','release']);
  assert.equal(f.events.onCreated.size(),0);
});

test('慢開、原頁重載及時鐘校正後仍回收本次原函',async t=>{for(const action of [
    f=>{f.tick(3100);f.create();},
    f=>{f.create({...f.page,url:undefined});f.updated(f.page,{url:editor});},
    f=>{f.create();f.updated({...f.page,pendingUrl:editor},{status:'loading'});},
    f=>{f.create();f.updated(f.source,{url:shell});},
    f=>{f.create();f.updated(f.source,{status:'loading'});},
    f=>{f.create();f.tick(-1);}
]){const f=fixture(t),tracker=f.watch();action(f);assert.equal(await tracker.finish(2,f.nonce,'files'),true,String(action));}});
