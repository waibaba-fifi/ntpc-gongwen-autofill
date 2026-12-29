// 只在記憶體內執行背景程式。沒有真實網址參數、收件人、網路或公文操作。
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const script = file => readFileSync(path.join(__dirname,'../extension',file),'utf8');
const host = 'https://doc2-4.ntpc.gov.tw';
const editor = host + '/SPEED30/SUPERDESK/SUPERDESK/Editor';
const co = host + '/NTPC_SOD20/ODCM/ODCMPRESETFLOW.aspx';
const review = host + '/NTPC_SOD20/ODCM/ODCMSETDECISPEED.aspx';
const extId = 'b'.repeat(32), docNo = '1159900001', other = String(Number(docNo)+1);
const fresh = (id,url) => ({ id:extId, origin:host, frameId:0, documentId:randomUUID(), documentLifecycle:'active',
  url, tab:{ id, url, incognito:false } });
const gate = () => {
  let release;
  const promise = new Promise(done => { release=done; });
  return {promise,release};
};

function worker(t,count=0) {
  const targets = Array.from({length:count}, (_,i)=>({ unit:'測試對象'+i, parent:'模擬處室'+i }));
  const plan = {action:count?'會辦':'陳核',method:['陳核','順會','並會'][count],targets};
  const route = {docNo, ...plan, speed:count?'沿用系統會辦設定':'普通'};
  if (!count) Object.assign(route,{defaultRecipient:true,nextLevel:'模擬主管',targets:[{parent:'模擬主管',unit:'測試對象'}]});
  const listeners = new Map(), timers = new Map(), violations = [];
  const event = name => ({
    addListener(fn) { assert.ok(!listeners.has(name)); listeners.set(name,fn); },
    removeListener(fn) { assert.equal(listeners.get(name),fn); listeners.delete(name); },
  });
  const prohibited = () => { violations.push('非測試動作'); throw Error(); };
  const f = {
    now:500000, pages:[], checks:[], queries:[], source:fresh(12,editor), plan, route,
    child:fresh(16,count ? co+'?CNO_CODE='+docNo : review+'?ACT_DATA=demo%40'+docNo+'%40item'),
    choices:targets.map((v,i)=>'zz'+String(i).padStart(4,'0')+'_'+v.unit),
    start:{type:'GWS_START',startedAt:500000,nonce:randomUUID(),docNo,plan},
    verify:m=>({ok:m.phase!=='commit' || JSON.stringify(m.route)===JSON.stringify(f.route)}),
    query:()=>f.pages,
    send(msg,s=f.child) {
      return new Promise(resolve=>{
        const pending=listeners.get('message')(structuredClone(msg),structuredClone(s),r=>resolve(structuredClone(r)));
        if (!pending) resolve(null);
      });
    },
    begin:(patch={},source=f.source)=>f.send({...f.start,...patch},source),
    create:(tab=f.child.tab)=>listeners.get('created')?.(structuredClone(tab)),
    remove:(id=f.child.tab.id)=>listeners.get('removed')?.(id),
    expire:()=>{for(const fn of timers.keys()) fn();},
    timeout:()=>[...timers.values()],
    claim:(s=f.child,patch={})=>f.send({type:'GWS_CLAIM',...patch},s),
    end:(s=f.source,id=f.start.nonce)=>f.send({type:'GWS_END',nonce:id},s),
    abort:(sequence=0)=>f.send({type:'GWS_ABORT',sequence,nonce:f.start.nonce,reason:'person'}),
    step:(phase,index,sequence,patch={},s=f.child)=>f.send({type:'GWS_STEP',phase,index,sequence,nonce:f.start.nonce,
      route:phase==='ready'?route:null,...(phase==='move'?{choice:f.choices[index]}:{}),...patch},s),
    open:async()=>{assert.equal((await f.begin()).ok,true);f.create();},
    run:async()=>{await f.open();assert.equal((await f.claim()).ok,true);},
    reload:()=>{f.child.documentId=randomUUID();return f.claim();},
    commits:()=>f.checks.filter(x=>x==='commit').length,
  };
  f.child.tab.openerTabId=f.source.tab.id;
  const ctx=vm.createContext({
    URL,Date:{now:()=>f.now},
    setTimeout(fn,delay){timers.set(fn,delay);return fn;},
    clearTimeout(fn){timers.delete(fn);},
    importScripts:name=>vm.runInContext(script(name),ctx),
    fetch:prohibited,console:{log:prohibited,warn:prohibited,error:prohibited},
    chrome:{
      action:{onClicked:event('click')},
      runtime:{id:extId,onInstalled:event('install'),onStartup:event('startup'),onMessage:event('message')},
      storage:{local:{get:prohibited,set:prohibited,remove:prohibited}},
      tabs:{
        onCreated:event('created'),onRemoved:event('removed'),
        create:prohibited,remove:prohibited,update:prohibited,reload:prohibited,
        async query(filter){f.queries.push(structuredClone(filter));return structuredClone(await f.query());},
        async sendMessage(id,msg,opts){
          if (id!==f.source.tab.id || opts.documentId!==f.source.documentId || msg.nonce!==f.start.nonce ||
              msg.type!=='GWS_CHECK' || !['check','stop','commit','trial'].includes(msg.phase)) return prohibited();
          f.checks.push(msg.phase);
          return f.verify(structuredClone(msg));
        }
      }
    }
  });
  vm.runInContext(script('background.js'),ctx);
  assert.ok(ctx.GW_NTPC_BROKER);
  f.busy=ctx.GW_NTPC_WORK_BUSY.broker;
  t.after(()=>{
    f.remove(f.source.tab.id);
    assert.equal(timers.size,0);
    assert.ok(!listeners.has('created') && !listeners.has('removed'));
    assert.deepEqual(violations,[]);
  });
  return f;
}

const denied=async reply=>assert.equal((await reply)?.ok,false);
const ok=async reply=>assert.equal((await reply)?.ok,true);

test('抽回後並會可沿用既有人員並補齊，仍需 ready 才正式授權',async t=>{
  const f=worker(t,2);
  f.plan.targets.forEach((p,i)=>p.unit=f.choices[i]);
  await f.run();
  await ok(f.step('reuse',0,0,{choices:f.choices}));
  assert.equal(f.commits(),0);
  await ok(f.step('mode',2,1));
  await ok(f.step('ready',2,2));
  assert.equal(f.commits(),1);
  assert.equal((await f.step('ready',2,3)).ok,false);
  const partial=worker(t,2);
  await partial.run();
  await ok(partial.step('reuse',0,0,{choices:partial.choices.slice(1)}));
  await ok(partial.step('move',1,1,{choice:partial.choices[0]}));
  await ok(partial.step('ready',2,2));assert.equal(partial.commits(),1);
  for(const mutate of [a=>[...a,a[0]],a=>[a[0],a[1].replace('zz0001','zz0003')],()=>null]){
    const g=worker(t,2);
    g.plan.targets.forEach((p,i)=>p.unit=g.choices[i]);
    await g.run();
    assert.equal((await g.step('reuse',0,0,{choices:mutate([...g.choices])})).ok,false);
    assert.equal(g.commits(),0);
  }
  const late=worker(t,1);
  await late.run();
  await ok(late.step('person',0,0));
  await ok(late.step('reuse',0,1,{choices:late.choices}));
});
test('新視窗尚未登記或網址切換中可重查 CLAIM，無法取得步驟授權',async t=>{
  const f=worker(t);
  await ok(f.begin());
  const retry={ok:false,retryClaim:true};
  assert.deepEqual(await f.claim(),retry);
  f.create();
  const loading={...f.child,tab:{...f.child.tab,url:'about:blank'}};
  const pending={...loading,tab:{...loading.tab,pendingUrl:f.child.url}};
  // 背景入口的 validSender 會先阻擋 pendingUrl，待原視窗載入完成再核對。
  assert.deepEqual(await f.claim(pending),{ok:false});
  assert.deepEqual(await f.step('ready',0,0,{},pending),{ok:false});
  assert.deepEqual(await f.claim(loading),retry);
  assert.deepEqual(await f.step('ready',0,0,{},loading),{ok:false});
  assert.deepEqual(f.checks,[]);
  await ok(f.claim());
  assert.deepEqual(await f.claim(loading),{ok:false});
});

test('試跑陳核、順會、並會跨頁保留模式，最後只向 SPEED 核對一次，不核發正式授權',async t=>{
  for (const count of [0,1,2]) {
    const f=worker(t,count), trial={trialOnly:true};
    const claim=()=>f.claim(f.child,{acceptsTrial:true});
    let last;
    f.verify=m=>{
      if (m.phase!=='trial') return {ok:m.phase==='check'};
      last=m;
      return {ok:true,...trial};
    };
    assert.deepEqual(await f.begin(trial),{ok:true,...trial});
    f.create();
    assert.equal((await claim()).trialOnly,true);
    let seq=0;
    const step=async (phase,index)=>{
      const result=await f.step(phase,index,seq,trial);
      assert.deepEqual(result,{ok:true,sequence:++seq,...trial});
    };
    for(let i=0;i<count;i++) {
      await step('person',i);
      await step('move',i);
      f.child.documentId=randomUUID();
      const next=await claim();
      assert.equal(next.trialOnly,true);
      assert.equal(next.sequence,seq);
      assert.deepEqual(next.prior,f.choices.slice(0,i+1));
    }
    if(count) await step('mode',count);
    await step('ready',count);
    assert.deepEqual(last,{type:'GWS_CHECK',nonce:f.start.nonce,phase:'trial',...trial,route:f.route});
    await denied(f.step('ready',count,seq,trial));
    await denied(f.step('ready',count,seq));
    assert.equal(f.commits(),0);
    assert.equal(f.checks.filter(p=>p==='trial').length,1);
    // 核對完試跑後背景自行釋放，無須等候正式傳送結果。
    await denied(f.end());
  }
});

test('試跑拒絕舊流程頁、模式不合及未回覆試跑旗標的 SPEED',async t=>{
  const trial={trialOnly:true};
  for (const flag of [false,1,'true',null]) await denied(worker(t).begin({trialOnly:flag}));
  const old=worker(t);
  await ok(old.begin(trial));
  old.create();
  await denied(old.claim());
  assert.deepEqual(old.checks,['stop']);
  for(const [start,step,answer] of [[trial,{},trial],[{},trial,{}],[trial,trial,{}],[trial,trial,{trialOnly:false}],[{}, {}, trial]]) {
    const f=worker(t);
    f.verify=m=>m.phase==='check'?{ok:true}:{ok:true,...answer};
    await ok(f.begin(start));
    f.create();
    await ok(f.claim(f.child,{acceptsTrial:true}));
    await denied(f.step('ready',0,0,step));
    assert.equal(f.checks.at(-1),'stop');
    if (start.trialOnly || step.trialOnly) assert.equal(f.commits(),0);
  }
});

test('陳核只在本次新開的流程視窗核銷一次，承辦頁收到最後一次對象檢查',async t=>{
  const f=worker(t);
  await f.open();
  assert.deepEqual(f.queries,[{url:[co+'*',review+'*']}]);
  const claim=await f.claim();
  assert.deepEqual(claim,{ok:true,nonce:f.start.nonce,startedAt:f.start.startedAt,docNo,plan:f.plan,prior:[],sequence:0});
  await denied(f.claim());
  await denied(f.step('department',0,0));
  await denied(f.step('ready',0,1));
  await denied(f.step('ready',0,0,{nonce:randomUUID()}));
  await denied(f.step('ready',0,0,{}, {...f.child,documentId:randomUUID()}));
  assert.deepEqual(await f.step('ready',0,0),{ok:true,sequence:1});
  await denied(f.step('ready',0,0));
  await denied(f.reload());
  await denied(f.begin());
  assert.deepEqual(f.checks,['check','commit']);
  await ok(f.end());
  await denied(f.end());
  await denied(f.claim());
});

test('只有原編輯文件能建立工作，拒絕未填、重複、錯誤方式和逾期設定',async t=>{
  const f=worker(t,2);
  const s=f.source;
  for(const diff of [
    {id:'c'.repeat(32)}, {frameId:1}, {origin:'https://example.org'}, {url:co}, {documentId:''},
    {documentLifecycle:'prerender'}, {tab:{...s.tab,url:co}}, {tab:{...s.tab,pendingUrl:co}},
    {tab:{...s.tab,discarded:true}}, {tab:null}
  ]) await denied(f.begin({}, {...s,...diff}));
  for (const patch of [
    {nonce:''},{docNo:'短號'},{startedAt:f.now-180000},
    {plan:{...f.plan,method:'順會'}},{plan:{...f.plan,action:'陳核'}},
    {plan:{...f.plan,targets:[f.plan.targets[0],f.plan.targets[0]]}},
    {plan:{...f.plan,targets:[f.plan.targets[0],{unit:'待填',parent:'測試'}]}},
    {plan:{...f.plan,targets:[f.plan.targets[0],{unit:'測試',parent:''}]}}
  ]) await denied(f.begin(patch));
  assert.equal(f.queries.length,0);
});

test('先前已開流程不阻止啟動，查詢失敗不綁定，查詢開始前後的舊頁不能取得授權',async t=>{
  for(const url of [co,review]) {
    const f=worker(t);
    f.pages=[{url,id:19}];
    await ok(f.begin());
    await denied(f.claim());
  }
  const fail=worker(t);
  fail.query=()=>{throw Error('查詢未完成');};
  await denied(fail.begin());
  assert.deepEqual(fail.timeout(),[]);
  const f=worker(t), pending=gate();
  f.query=()=>pending.promise;
  const start=f.begin();
  f.create();
  await denied(f.begin());
  pending.release([]);
  await ok(start);
  await denied(f.claim());
  assert.deepEqual(f.checks,[]);
});

test('檢查來源視窗、無痕模式、流程路徑和兩個文號網址，不符合者無法取得作業內容',async t=>{
  for(const n of [0,1]){
    const f=worker(t,n);
    await f.open();
    const child=f.child;
    const bad=n ? [co, co+'?CNO_CODE='+other,co+'?CNO_CODE='+docNo+'&CNO_CODE='+docNo,
      co+'?CNO_CODE='+docNo+'0',review+'?ACT_DATA=@'+docNo+'@'] :
      [review,review+'?ACT_DATA='+docNo,review+'?ACT_DATA=x@'+other+'@y',review+'?ACT_DATA=x@'+docNo+'@'+other+'@y',
       review+'?ACT_DATA=x@'+docNo+'@y&ACT_DATA=@'+docNo+'@',co+'?CNO_CODE='+docNo];
    bad.push(child.url.replace(host,'https://example.org'),child.url.replace('https:','http:'));
    for (const url of bad) {
      for(const s of [{...child,url},{...child,tab:{...child.tab,url}}]) {
        assert.deepEqual(await f.claim(s),{ok:false});
      }
    }
    for(const patch of [{id:91},{incognito:true},{openerTabId:99},{pendingUrl:child.url},{discarded:true}])
      await denied(f.claim({...child,tab:{...child.tab,...patch}},{sameOpener:true}));
    await denied(f.claim({...child,tab:{...child.tab,openerTabId:undefined}}));
    assert.equal(f.checks.length,0);
    await ok(f.claim());
  }
});

test('沒有 openerTabId 時仍須新開分頁且來源同案，已知來源不符不能用同案旗標取代',async t=>{
  const f=worker(t,1);
  await ok(f.begin());
  delete f.child.tab.openerTabId;
  await denied(f.claim(f.child,{sameOpener:true}));
  f.create({...f.child.tab,openerTabId:88});
  await denied(f.claim(f.child,{sameOpener:true}));
  f.create();
  await denied(f.claim());
  await ok(f.claim(f.child,{sameOpener:true}));
});

test('順會切處室及右移重載只恢復現在的名單，原文件與第二個視窗均不可繼續',async t=>{
  const f=worker(t,1);
  await f.open();
  const sibling={...f.child,documentId:randomUUID(),tab:{...f.child.tab,id:18}};
  f.create(sibling.tab);
  await ok(f.claim());
  const first=structuredClone(f.child);
  await ok(f.step('department',0,0));
  await denied(f.claim(first));
  await denied(f.claim(sibling));
  const second=await f.reload();
  assert.equal(second.sequence,1);
  assert.deepEqual(second.prior,[]);
  await denied(f.step('person',0,1,{},first));
  await ok(f.step('person',0,1));
  await denied(f.claim({...f.child,documentId:randomUUID()}));
  await ok(f.step('move',0,2));
  await denied(f.claim(first));
  const last=await f.reload();
  assert.deepEqual(last.prior,f.choices);
  assert.equal(last.sequence,3);
  await ok(f.step('ready',1,3));
  assert.equal(f.commits(),1);
});

test('並會依原順序右移，處室或人員已預選可略過，完整名單才可送出',async t=>{
  const f=worker(t,2);
  await f.run();
  await denied(f.step('ready',0,0));
  await denied(f.step('move',1,0));
  await denied(f.step('other',0,0));
  await ok(f.step('move',0,0));
  await denied(f.step('move',0,1));
  await denied(f.step('ready',1,1));
  await ok(f.step('department',1,1));
  await ok(f.step('move',1,2));
  await ok(f.step('mode',2,3));
  const applied=await f.reload();
  assert.deepEqual(applied.prior,f.choices);
  assert.equal(applied.sequence,4);
  await ok(f.step('ready',2,4));
  await denied(f.step('ready',2,5));
  assert.equal(f.commits(),1);
});

test('處室名單重畫可重選',async t=>{
  const f=worker(t,1);await f.run();await ok(f.step('department',0,0));await ok(f.step('department',0,1));assert.equal(f.commits(),0);
});
test('名單不完整不切換模式，滿額不可再選人',async t=>{
  for(const phases of [
    [['mode',0]], [['move',0],['person',1]]
  ]){
    const f=worker(t,1);
    await f.run();
    for(const [sequence,[phase,index]] of phases.entries()){
      const result=await f.step(phase,index,sequence);
      assert.equal(result.ok,sequence!==phases.length-1);
    }
    assert.equal(f.commits(),0);
    assert.equal(f.checks.at(-1),'stop');
    assert.deepEqual(f.timeout(),[]);
  }
});

test('跨處室錯人、未選人員與來源拒絕均停止，不續用舊工作',async t=>{
  for(const choice of [undefined,'zz0001_測試對象1']){
    const f=worker(t,1);
    await f.run();
    await denied(f.step('move',0,0,{choice}));
    await denied(f.step('move',0,0));
    assert.equal(f.commits(),0);
    assert.deepEqual(f.checks,['check','stop']);
  }
  const f=worker(t);
  await f.run();
  await denied(f.step('ready',0,0,{route:{...f.route,docNo:other}}));
  await denied(f.step('ready',0,0));
  assert.deepEqual(f.checks,['check','commit','stop']);
});

test('來源停止、子視窗取消與關閉使這次工作作廢，相同識別碼不能再次開工',async t=>{
  for(const action of ['end','abort','close','sourceClose']) {
    const f=worker(t);
    await f.run();
    await denied(f.end({...f.source,documentId:randomUUID()}));
    await denied(f.end(f.source,randomUUID()));
    await denied(f.end(f.child));
    await denied(f.abort(1));
    assert.deepEqual(f.checks,['check']);
    if (action==='end') await ok(f.end());
    else if (action==='abort') await denied(f.abort());
    else f.remove(action==='close'?f.child.tab.id:f.source.tab.id);
    await denied(f.step('ready',0,0));
    await denied(f.begin());
    assert.deepEqual(f.timeout(),[]);
    assert.equal(f.commits(),0);
    assert.equal(f.checks.includes('stop'),action==='close' || action==='abort');
  }
});

test('發出單次授權後原生流程頁立即關閉，保留 SPEED 等候回報，不另發成功或失敗訊息',async t=>{
  for(const n of [0,1,2]) {
    const f=worker(t,n);
    assert.equal(f.busy(),false);
    await f.run();
    assert.equal(f.busy(),true);
    for(let i=0;i<n;i++)await ok(f.step('move',i,i));
    await ok(f.step('ready',n,n));
    f.remove();
    assert.equal(f.busy(),true);
    assert.deepEqual(f.checks,[...Array(n+1).fill('check'),'commit']);
    await denied(f.begin());
    await denied(f.step('ready',n,n+1));
    await denied(f.claim());
    assert.equal(f.commits(),1);
    await ok(f.end());
    assert.equal(f.busy(),false);
    assert.deepEqual(f.timeout(),[]);
  }
});

test('三分鐘從操作起算，跨頁重載不延長。到期、計時器均會取消',async t=>{
  for(const change of [f=>{f.now++;}, f=>f.expire()]){
    const f=worker(t,1);
    f.start.startedAt=f.now-179999;
    await f.run();
    assert.deepEqual(f.timeout(),[1]);
    await ok(f.step('move',0,0));
    await ok(f.reload());
    change(f);
    await denied(f.step('ready',1,1));
    assert.equal(f.commits(),0);
    assert.deepEqual(f.timeout(),[]);
  }
});

test('等候編輯器回應時重複申請、取消、換頁關閉或到期皆不重送',async t=>{
  for(const change of ['none','end','close','expired']){
    const f=worker(t);
    await f.run();
    const pending=gate();
    f.verify=m=>m.phase==='commit'?pending.promise:{ok:true};
    const first=f.step('ready',0,0);
    await denied(f.step('ready',0,0));
    await denied(f.claim());
    if (change==='end') await ok(f.end());
    if (change==='close') f.remove();
    if (change==='expired') f.now+=180000;
    pending.release({ok:true});
    assert.equal((await first).ok,change==='none');
    assert.equal(f.commits(),1);
    await denied(f.step('ready',0,0));
  }
});

test('背景收到錯誤、無回應或原編輯頁已無效，無法領取權限或取得最終執行許可',async t=>{
  for(const reply of [()=>undefined,()=>({ok:false}),()=>{throw Error('模擬關頁');}]){
    for(const phase of ['check','commit']) {
      const f=worker(t);
      await f.open();
      f.verify=msg=>msg.phase===phase?reply():{ok:true};
      if (phase==='check') await denied(f.claim());
      else {
        await ok(f.claim());
        await denied(f.step('ready',0,0));
      }
      assert.equal(f.checks.at(-1),'stop');
      await denied(f.claim());
      await denied(f.step('ready',0,0));
      assert.equal(f.commits(),phase==='check'?0:1);
      assert.deepEqual(f.timeout(),[]);
    }
  }
});
