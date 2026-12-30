// 離線假分頁驗證。背景僅接收事件和回覆，不能自行開頁、送件或儲存。
'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const vm=require('node:vm');
const script=readFileSync(path.join(__dirname,'../extension/ntpc-launch.js'),'utf8');
const host='https://doc2-4.ntpc.gov.tw';
const list=host+'/NTPC_SOD20/OD40/OD4000040_2.ASPX';
const supervisor=host+'/NTPC_SOD20/OD40/OD4000080_2.ASPX';
const shell=host+'/ntpc_sod20/OdMainFrame.aspx';
const editor=host+'/SPEED30/SUPERDESK/SUPERDESK/Editor';
const docNo='1159900001', ext='a'.repeat(32);
const deny=async p=>assert.deepEqual(await p,{ok:false});
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function delayed(){
  let finish;
  const wait=new Promise(resolve=>{finish=resolve;});
  return {wait,finish};
}

function fixture(t){
  const listeners=new Map(),timers=new Map(),unexpected=[];
  const event=name=>({
    addListener(fn){assert.equal(listeners.has(name),false);listeners.set(name,fn);},
    removeListener(fn){assert.equal(listeners.get(name),fn);listeners.delete(name);}
  });
  const forbidden=()=>{unexpected.push('非預期操作');throw Error('禁止');};
  const base={id:ext,origin:host,documentLifecycle:'active'};
  const f={
    now:300000, calls:[], queries:[], targetId:randomUUID(),newTabs:new Set(),
    source:{...base,tab:{id:4,url:shell},frameId:3,documentId:randomUUID(),url:list},
    child:{...base,tab:{id:8,url:editor,openerTabId:4,status:'complete'},frameId:0,documentId:randomUUID(),url:editor},
    start:{type:'GWL_START',nonce:randomUUID(),docNo,due:'115/12/31 15:00',index:0,autoSend:true,
      template:{label:'研習',text:'擬轉知{活動}。\n擬請核示。',coUnits:[{unit:'測試對象',parent:'模擬處室'}]}},
    pages:new Map(), emit:(name,...args)=>listeners.get(name)?.(...args),
    quiet:()=>!listeners.size && !timers.size,
    expire:ms=>{for(const [fn,n] of timers) if(ms===n){timers.delete(fn);fn();}},
    query:()=>[...f.pages.values()],
    respond:()=>({ok:true})
  };
  f.stats=[];
  const ctx=vm.createContext({GW_NTPC_STATS:{bump:k=>f.stats.push(k)},URL,Date:{now:()=>f.now},
    setTimeout(fn,ms){timers.set(fn,ms);return fn;},clearTimeout(fn){timers.delete(fn);},
    fetch:forbidden,console:{log:forbidden,error:forbidden,warn:forbidden},
    chrome:{runtime:{id:ext},storage:{local:{get:forbidden,set:forbidden}},tabs:{
      onCreated:event('create'),onUpdated:event('update'),onRemoved:event('remove'),
      create:forbidden,update:forbidden,reload:forbidden,remove:forbidden,
      async query(filter){f.queries.push(structuredClone(filter));return structuredClone(await f.query());},
      async sendMessage(id,m,options){
        f.calls.push(structuredClone({id,m,options}));
        if(m.type==='NTPC_IDENTIFY' && f.newTabs.has(id) && f.start.type!=='GWL_FILES')
          return f.identify?f.identify():{ok:true,docNo,targetId:f.targetId};
        return f.respond(m.type);
      }
    }}
  });
  vm.runInContext(readFileSync(path.join(__dirname,'../extension/edition.js'),'utf8'),ctx);
  vm.runInContext(script,ctx);
  f.busy=ctx.GW_NTPC_WORK_BUSY.launch;
  const handle=(m,s)=>ctx.GW_NTPC_LAUNCH.handle(structuredClone(m),structuredClone(s)).then(structuredClone);
  f.result=(change={},s=f.child)=>handle({type:'GWL_RESULT',docNo,nonce:f.start.nonce,result:'sent',...change},s);
  f.check=s=>handle({type:'GWL_RECHECK'},s);
  f.batch=(op,params={},s=f.source)=>handle({type:'GWL_BATCH',op,batchId:f.batchId,...params},s);
  f.reuse=focus=>{
    ctx.chrome.tabs.update=focus;
    return handle({type:'GWL_REUSE',nonce:f.start.nonce},f.source);
  };
  f.connectFiles=(begin)=>{ctx.GW_NTPC_DOWNLOADS={begin};return handle;};
  f.begin=(change={},s=f.source)=>handle({...f.start,...change},s);
  f.cancel=(s=f.source,nonce=f.start.nonce)=>handle({type:'GWL_CANCEL',nonce},s);
  f.claim=(change={},s=f.child)=>handle({type:'GWL_CLAIM',docNo,sameOpener:false,
    ...(f.calls.some(x=>x.m.type==='GWL_PROBE' && x.m.targetId===f.targetId)?{targetId:f.targetId}:{}),...change},s);
  f.create=(tab=f.child.tab)=>{f.newTabs.add(tab.id);f.pages.set(tab.id,tab);f.emit('create',structuredClone(tab));};
  f.update=async(tab=f.child.tab,change={status:'complete'})=>{
    f.emit('update',tab.id,structuredClone(change),structuredClone(tab));await settle();
  };
  f.open=async()=>{assert.deepEqual(await f.begin(),{ok:true,startedAt:f.now});f.create();await f.update();};
  f.callsOf=type=>f.calls.filter(x=>x.m.type===type).length;
  t.after(()=>{
    f.expire(180000);
    assert.ok(f.quiet());
    assert.deepEqual(unexpected,[]);
  });
  return f;
}

test('陳核、順會與並會試跑均需原清單確認試跑且只接受 tested 或 stopped',async t=>{
  const people=[{unit:'示範甲',parent:'教務處'},{unit:'示範乙',parent:'人事室'}];
  for(const n of [0,1,2])for(const result of ['tested','stopped']){
    const f=fixture(t);
    const {nonce,due}=f.start;
    const selection=n?{override:people.slice(0,n)}:{};
    f.start={type:'GWL_TRIAL',nonce,docNo,due,autoSend:true,...selection};
    f.respond=type=>type==='GWL_CURRENT'?{ok:true,trialOnly:true}:{ok:true};
    for(const delta of [{autoSend:false},{index:0},{text:'新增意見'},{trialOnly:false},{trialOnly:true},
        {resumeOnly:true},{override:[]},{override:[people[0],people[0]]}])await deny(f.begin(delta));
    await f.open();
    assert.deepEqual(await f.claim({supportsTrial:true}),{ok:true,nonce,docNo,due,startedAt:f.now,
      resumeOnly:true,trialOnly:true,autoSend:true,...selection});
    assert.deepEqual(f.calls.find(x=>x.m.type==='GWL_CURRENT').m,{type:'GWL_CURRENT',nonce,trialOnly:true});
    await deny(f.claim({supportsTrial:true}));
    await deny(f.result());
    await deny(f.result({result:'filled'}));
    assert.equal(f.callsOf('GWL_STATUS'),0);
    assert.deepEqual(await f.result({result}),{ok:true});
    assert.deepEqual(f.calls.at(-1).m,{type:'GWL_STATUS',nonce,result});
    await deny(f.check({...f.source,documentId:randomUUID()}));
  }
});

test('只有新版 SPEED 能領試跑，舊版和錯誤旗標均不得降級為正式流程',async t=>{
  for(const flags of [{},{supportsTrial:false},{supportsTrial:1},{supportsTrial:true,trialOnly:true}]){
    const f=fixture(t);
    f.start={type:'GWL_TRIAL',nonce:f.start.nonce,docNo,due:f.start.due,autoSend:true};
    await f.open();
    await deny(f.claim(flags));
    await deny(f.claim({supportsTrial:true}));
    assert.equal(f.callsOf('GWL_CURRENT'),0);
  }
  for(const type of ['GWL_TRIAL','GWL_RESUME']){
    const f=fixture(t);
    f.start={type,nonce:f.start.nonce,docNo,due:f.start.due,autoSend:true};
    f.respond=msg=>msg==='GWL_CURRENT' && type==='GWL_RESUME'?{ok:true,trialOnly:true}:{ok:true};
    await f.open();
    await deny(f.claim({supportsTrial:true}));
    await deny(f.result());
  }
  const f=fixture(t);
  await f.open();
  const {type,...data}=f.start;
  assert.deepEqual(await f.claim({supportsTrial:true}),{ok:true,startedAt:f.now,newReviewWindow:true,...data});
  await deny(f.result({result:'tested'}));
  assert.deepEqual(await f.result(),{ok:true});
});

test('試跑接手同案已開 SPEED 須同時核對原視窗、本次能力、文號及三分鐘時效',async t=>{
  for(const mode of ['正確','換窗','舊版','換案','逾時']){
    const f=fixture(t);
    const {nonce,due}=f.start,targetId=randomUUID();
    f.start={type:'GWL_TRIAL',nonce,docNo,due,autoSend:true};
    if(mode==='正確')f.pages.set(77,{...f.child.tab,id:77,openerTabId:99});
    f.pages.set(f.child.tab.id,f.child.tab);
    f.respond=type=>type==='NTPC_IDENTIFY'?{ok:true,docNo,targetId}:
      type==='GWL_CURRENT'?{ok:true,trialOnly:true}:{ok:true};
    assert.deepEqual(await f.begin(),{ok:true,startedAt:f.now,reuse:true});
    const focused=[];
    assert.deepEqual(await f.reuse(async (id,options)=>{focused.push(structuredClone({id,options}));return f.child.tab;}),{ok:true});
    await settle();
    assert.deepEqual(focused,[{id:f.child.tab.id,options:{active:true}}]);
    assert.deepEqual(f.calls.find(x=>x.m.type==='GWL_PROBE').m,{type:'GWL_PROBE',nonce,targetId});
    if(mode==='逾時')f.now+=180000;
    const job=await f.claim({targetId:mode==='換窗'?randomUUID():targetId,docNo:mode==='換案'?'1159900002':docNo,
      ...(mode==='舊版'?{}:{supportsTrial:true})});
    if(mode==='正確'){
      assert.deepEqual(job,{ok:true,startedAt:f.now,nonce,docNo,due,autoSend:true,resumeOnly:true,trialOnly:true});
    }else{
      assert.deepEqual(job,{ok:false});
      assert.equal(f.callsOf('GWL_CURRENT'),0);
    }
    await deny(f.claim({targetId,supportsTrial:true}));
  }
});

test('承辦從內框開新視窗，只傳探測碼，回查原清單文件後精確交付一次',async t=>{
  const f=fixture(t);
  f.pages.set(2,{id:2,url:editor});
  await f.open();
  await deny(f.claim({}, {...f.child,tab:f.pages.get(2)}));
  const {type,...data}=f.start;
  assert.deepEqual(await f.claim(),{ok:true,startedAt:f.now,newReviewWindow:true,...data});
  assert.deepEqual(f.calls,[
    {id:8,m:{type:'NTPC_IDENTIFY',nonce:f.start.nonce},options:{frameId:0}},
    {id:8,m:{type:'GWL_PROBE',nonce:f.start.nonce,targetId:f.targetId},options:{frameId:0}},
    {id:4,m:{type:'GWL_CURRENT',nonce:f.start.nonce},options:{documentId:f.source.documentId}}
  ]);
  // 點擊前找既有同案、交接前及領取時各檢查一次。
  assert.deepEqual(f.queries,Array.from({length:4},()=>({url:[editor,editor+'?*']})));
  await deny(f.claim());
  await deny(f.begin());
  assert.ok(f.quiet());
});

test('獨立開啟的承辦清單可選僅填入，限辦日、順序、文字和會辦名單不被改寫',async t=>{
  const f=fixture(t);
  f.source.frameId=0;
  f.source.tab.url=list;
  f.start.autoSend=false;
  f.start.index=2;
  f.start.due='待核對';
  f.start.clickedAt=f.now-300;
  f.start.template.coUnits.push({unit:'測試乙',parent:'第二處室'});
  await f.open();
  const {type,...data}=f.start;
  assert.deepEqual(await f.claim(),{ok:true,startedAt:f.now,...data});
});

test('不接受其他來源、框架、隱私模式、內含主旨的額外欄位或不完整範本',async t=>{
  const f=fixture(t),s=f.source,p=f.start.template;
  for(const change of [
    {id:'b'.repeat(32)},{origin:'https://example.org'},{documentLifecycle:'prerender'},{documentId:''},
    {url:shell},{url:list.replace('0040','0080')},{frameId:-1},{frameId:0},
    {tab:{...s.tab,url:editor}},{tab:{...s.tab,discarded:true}},
  ]) await deny(f.begin({}, {...s,...change}));
  for(const change of [
    {nonce:'abc'},{docNo:'123'},{docNo:Number(docNo)},
    {index:-1},{index:1.5},{subject:'不得傳送主旨'},{autoSend:'true'},{template:{...p,other:[]}},
    {template:{...p,text:''}},{template:{...p,coUnits:[{parent:'測試'}]}},
    {template:{...p,coUnits:[p.coUnits[0],p.coUnits[0]]}},{template:{...p,coUnits:[{...p.coUnits[0],other:1}]}}
  ]) await deny(f.begin(change));
  assert.ok(f.quiet());
  await f.open();
  for(const change of [
    {frameId:1},{documentId:''},{tab:{...f.child.tab,url:shell}},
    {tab:{...f.child.tab,incognito:true}},{tab:{...f.child.tab,openerTabId:88}}
  ]) await deny(f.claim({sameOpener:true},{...f.child,...change}));
  assert.equal(f.callsOf('GWL_CURRENT'),0);
});

test('非本次建立、錯誤 opener、不同主機、隱私模式或尚未載入完成者均不探測',async t=>{
  const f=fixture(t);
  await deny(f.claim());
  assert.equal((await f.begin()).ok,true);
  await f.update();
  await deny(f.claim());
  for(const change of [
    {openerTabId:5},{incognito:true},{url:editor.replace(host,'https://example.org')},{status:'loading'}
  ]) {
    const tab={...f.child.tab,...change};
    f.create(tab);
    await f.update(tab,{status:tab.status});
    await deny(f.claim({sameOpener:true}));
  }
  assert.deepEqual(f.calls,[]);
});

test('本次新建且核對唯一原函可無 opener，錯案或不明文件不可重試',async t=>{
  for(const mode of ['same','unknown','different','missing','changed']){
    const f=fixture(t);
    delete f.child.tab.openerTabId;
    await f.open();
    const result=await f.claim({sameOpener:mode==='missing'?undefined:mode!=='unknown',
      ...(mode==='changed'?{targetId:randomUUID()}:{}),
      docNo:mode==='different'?String(Number(docNo)+1):docNo});
    assert.equal(result.ok,['same','unknown'].includes(mode));
    assert.equal(f.callsOf('GWL_CURRENT'),result.ok?1:0);
    await deny(f.claim({sameOpener:true}));
    assert.ok(f.quiet());
  }
});

test('試跑首開空白視窗、無 opener、清單 loading、pendingUrl、初次載入與晚到接收器後只交接一次',async t=>{
  const f=fixture(t);
  delete f.child.tab.openerTabId;
  const {nonce,due}=f.start;
  f.start={type:'GWL_TRIAL',nonce,docNo,due,autoSend:true};
  f.respond=type=>type==='GWL_CURRENT'?{ok:true,trialOnly:true}:{ok:true};
  let tries=0;
  f.identify=()=>{
    if(++tries===1)throw Error('Receiving end does not exist.');
    if(tries===2)return {ok:false,loading:true};
    return {ok:true,docNo,targetId:f.targetId};
  };
  assert.ok((await f.begin()).ok);
  await f.update(f.source.tab,{status:'loading'});
  await f.update(f.source.tab,{url:shell+'#new'});
  f.create({...f.child.tab,url:'about:blank'});
  await f.update({...f.child.tab,pendingUrl:editor});
  f.pages.set(8,f.child.tab);
  f.expire(350);await settle();
  assert.equal(tries,1);
  f.pages.set(8,{...f.child.tab,frozen:true});
  f.expire(400);await settle();
  assert.equal(tries,1);
  f.pages.set(8,f.child.tab);
  f.now+=65000;f.expire(60000);
  await f.update(f.child.tab,{status:'loading'});
  await f.update();
  f.expire(400);await settle();
  assert.equal(f.callsOf('GWL_PROBE'),0);
  f.expire(400);await settle();
  assert.equal(f.callsOf('GWL_PROBE'),1);
  assert.equal((await f.claim({supportsTrial:true})).trialOnly,true);
  await deny(f.result());
  assert.deepEqual(await f.result({result:'tested'}),{ok:true});
  assert.equal(f.callsOf('GWL_STOP'),0);
});
test('首次文號不符、識別未回應及舊頁沒有 opener 均不得交付',async t=>{
  for(const mode of ['wrong','silent','existing']){
    const f=fixture(t);
    delete f.child.tab.openerTabId;
    if(mode==='existing'){
      f.pages.set(8,f.child.tab);
      f.respond=type=>type==='NTPC_IDENTIFY'?{ok:true,docNo,targetId:f.targetId}:{ok:true};
      assert.equal((await f.begin()).reuse,true);
      assert.ok((await f.reuse(async()=>f.child.tab)).ok);
      await settle();
    }else{
      f.identify=()=>mode==='wrong'?{ok:true,docNo:'1159900002',targetId:f.targetId}:new Promise(()=>{});
      await f.open();
      f.expire(180000);
      assert.equal(f.callsOf('GWL_PROBE'),0);
    }
    await deny(f.claim({supportsTrial:true}));
    assert.equal(f.callsOf('GWL_CURRENT'),0);
    assert.equal(f.callsOf('GWL_STOP'),1);
    assert.equal(f.calls.at(-1).m.code,mode==='silent'?'loading':'identity');
  }
});

test('同時有兩個新原函，僅本次鎖定的文號領取一次',async t=>{
  for (const before of [true,false]){
    const f=fixture(t);
    await f.begin();f.create();
    if(!before) await f.update();
    f.create({...f.child.tab,id:9});
    if(before) await f.update();
    assert.equal((await f.claim()).ok,true);
    await deny(f.claim());
    assert.equal(f.callsOf('GWL_PROBE'),1);
  }
});

test('未領取工作可經原分頁、框架和文件取消，其他來源不可取消或搶占',async t=>{
  const f=fixture(t),s=f.source;
  await f.open();
  await deny(f.begin({nonce:randomUUID()}));
  await deny(f.cancel({...s,documentId:randomUUID()}));
  await deny(f.cancel({...s,frameId:4}));
  await deny(f.cancel({...s,tab:{...s.tab,id:10}}));
  await deny(f.cancel(s,randomUUID()));
  assert.deepEqual(await f.cancel(),{ok:true});
  await deny(f.claim());
  await deny(f.cancel());
  assert.ok(f.quiet());
});

test('等待原清單回覆時拒絕重複領取，變更、關閉、重新載入、取消或過期均無法交付',async t=>{
  for (const stop of [
    f=>f.cancel(), f=>f.emit('remove',4), f=>f.emit('remove',8),
    f=>f.update(f.child.tab,{status:'loading'}),
    f=>f.update(f.child.tab,{url:editor+'?test=2'}), f=>f.expire(180000)
  ]) {
    const f=fixture(t), delayedReply=delayed();
    await f.open();
    f.respond=()=>delayedReply.wait;
    const pending=f.claim();
    await settle();
    await deny(f.claim());
    assert.equal(f.callsOf('GWL_CURRENT'),1);
    await stop(f);
    await deny(pending);
    delayedReply.finish({ok:true});
    await deny(f.claim());
    assert.ok(f.quiet());
  }
});

test('期限從點選清單範本開始，校時不中斷，滿三分鐘或反查期間過期仍失效',async t=>{
  for(const elapsed of [179999,180000,-1]){
    const f=fixture(t);
    await f.open();
    f.now+=elapsed;
    assert.equal((await f.claim()).ok,elapsed<180000);
    assert.ok(f.quiet());
  }
  const f=fixture(t);
  await f.open();
  f.respond=()=>{f.now+=180000;return {ok:true};};
  await deny(f.claim());
  assert.ok(f.quiet());
});

test('探測遇到接收端未就緒才短暫重試，確認原函與交付工作不重試',async t=>{
  const f=fixture(t);
  f.respond=type=>{
    if (type==='GWL_PROBE' && f.callsOf('GWL_PROBE')<3) throw Error('頁面尚未載入');
    if (type==='GWL_CURRENT') throw Error('原清單已離開');
    return {ok:true};
  };
  await f.open();
  f.expire(120);await settle();
  f.expire(300);await settle();
  assert.equal((await f.claim()).ok,true);
  await deny(f.claim());
  assert.equal(f.callsOf('GWL_PROBE'),3);
  assert.equal(f.callsOf('GWL_CURRENT'),1);
  assert.ok(f.quiet());
  const miss=fixture(t);
  miss.respond=()=>{throw Error('未就緒');};
  await miss.open();
  miss.expire(120);await settle();
  miss.expire(300);await settle();
  assert.equal(miss.callsOf('GWL_STOP'),0);
  miss.expire(180000);await settle();
  assert.ok(miss.quiet());
  assert.deepEqual(miss.calls.map(c=>[c.id,c.m.type]),[
    [8,'NTPC_IDENTIFY'],[8,'GWL_PROBE'],[8,'GWL_PROBE'],[8,'GWL_PROBE'],[4,'GWL_STOP']
  ]);
  assert.deepEqual(miss.calls.at(-1).options,{documentId:miss.source.documentId});
});

test('清單重整與額外回覆欄位不打斷同案，成功只傳結果給重建的框架',async t=>{
  const f=fixture(t);
  f.start.due='另行通知';
  f.source.url+='#x';
  f.source.tab.pendingUrl=shell;
  f.respond=type=>{if(type==='GWL_CURRENT')throw Error('frame removed');return {ok:true,extra:1};};
  await f.open();
  await f.update(f.source.tab,{status:'loading'});
  assert.equal((await f.claim({}, {...f.child,url:editor+'#x'})).due,'待核對');
  assert.ok((await f.result({extra:1},{...f.child,documentId:randomUUID()})).ok);
  assert.equal((await f.check({...f.source,frameId:9,documentId:randomUUID()})).docNo,docNo);
});
test('領取前 SPEED 重載時重新探測，只交付一次',async t=>{
  const f=fixture(t);
  await f.open();
  await f.update(f.child.tab,{status:'loading'});
  await deny(f.claim());
  f.targetId=randomUUID();
  await f.update();
  assert.equal(f.callsOf('GWL_PROBE'),2);
  assert.equal((await f.claim()).docNo,docNo);
  await deny(f.claim());
});
test('探測無接手或清單明確取消才停止交接',async t=>{
  for(const phase of ['GWL_PROBE','GWL_CURRENT']){
    for(const response of phase==='GWL_PROBE'?[{ok:false},undefined]:[{ok:false}]){
      const f=fixture(t);
      f.respond=type=>type===phase?response:{ok:true};
      await f.open();
      await deny(f.claim());
      assert.ok(f.quiet());
      assert.equal(f.callsOf(phase),1);
    }
  }
});

test('探測與領取同時發生也要等原分頁回覆，不繞過原清單核對',async t=>{
  const f=fixture(t), reply=delayed();
  f.respond=type=>type==='GWL_PROBE'?reply.wait:{ok:true};
  await f.open();
  const first=f.claim();
  await deny(f.claim());
  assert.equal(f.callsOf('GWL_CURRENT'),0);
  reply.finish({ok:true});
  assert.equal((await first).ok,true);
  assert.equal(f.callsOf('GWL_CURRENT'),1);
  assert.ok(f.quiet());
});

function review(t,role) {
  const f=fixture(t);
  f.source.url=role==='InArea'?list:supervisor;
  f.start={type:'GWL_REVIEW',nonce:randomUUID(),role,docNo,due:'115/12/31',text:'敬悉。\n配合辦理。'};
  return f;
}

function filesTask(t) {
  const f=fixture(t);
  f.start={type:'GWL_FILES',nonce:randomUUID(),docNo,due:'115/12/31 08:10'};
  return f;
}

function supervisorBatch(t,role='WaitAuditArea',reviewAction='陳核'){
  const f=review(t,role);
  const numbers=[docNo,'1159900003'];
  f.batchId=randomUUID();
  f.createBatch=(change={},s)=>f.batch('begin',{role,reviewAction,numbers,...change},s);
  Object.assign(f.start,{reviewAction,text:role==='SubPreFlowArea'?'敬悉。':'如擬。',clickedAt:f.now,batchId:f.batchId});
  f.respond=type=>type==='GWL_CURRENT'?{ok:true,reviewRole:role,reviewAction}:{ok:true};
  return f;
}

for(const role of ['WaitAuditArea','SubPreFlowArea'])for(const action of role==='SubPreFlowArea'?['決行']:['決行','陳核']){
  test('批次主管 '+role+' '+action+' 只交付勾選的兩筆，先等原站成功與關窗，重載只續辦未辦的文號',async t=>{
    const f=supervisorBatch(t,role,action);
    assert.equal((await f.createBatch()).batch.phase,'ready');
    await deny(f.createBatch());
    for(const change of [{docNo:'1159900002'},{docNo:'1159900003'},{reviewAction:action==='陳核'?'決行':'陳核'},
      {role:role==='WaitAuditArea'?'SubPreFlowArea':'WaitAuditArea'},{text:'同意。'},{batchId:randomUUID()}])await deny(f.begin(change));
    await f.open();
    assert.equal((await f.batch('state')).batch.phase,'opening');
    const claim=await f.claim();
    assert.deepEqual([claim.text,claim.autoSend,claim.reviewAction,claim.role],[f.start.text,true,action,role]);
    assert.equal(claim.batchId,undefined);
    assert.equal((await f.batch('state')).batch.phase,'sending');
    f.source.documentId=randomUUID();
    assert.equal((await f.check(f.source)).batch.phase,'sending');
    await deny(f.result({docNo:'1159900003'}));
    assert.equal((await f.result()).ok,true);
    await deny(f.result());
    const b=(await f.batch('state')).batch;
    assert.deepEqual([b.done,b.last,b.phase],[1,docNo,'ready']);
    f.pages.clear();
    f.source.documentId=randomUUID();
    assert.equal((await f.batch('state')).batch.phase,'ready');
    await deny(f.begin({nonce:randomUUID()}));
    f.start.docNo='1159900003';
    f.start.nonce=randomUUID();
    f.child.tab.id++;
    f.child.documentId=randomUUID();
    await f.open();
    assert.equal((await f.claim({docNo:f.start.docNo})).ok,true);
    assert.equal((await f.result({docNo:f.start.docNo})).ok,true);
    const end=(await f.check(f.source)).batch;
    assert.deepEqual([end.done,end.total,end.phase],[2,2,'done']);
    assert.equal(f.busy(),false);
    await deny(f.begin({nonce:randomUUID()}));
  });
}

for(const action of ['陳核','決行']){
  test('批次'+action+' 逐件給三分鐘，接近期限才成功、關窗跨過期限、清單重載仍能續辦',async t=>{
    const f=supervisorBatch(t,'WaitAuditArea',action);
    const confirmed=f.now;
    const numbers=[docNo,'1159900003','1159900004','1159900005'];
    await f.createBatch({numbers});
    for(const [i,no] of numbers.entries()){
      Object.assign(f.start,{nonce:randomUUID(),docNo:no});
      f.child.tab.id++;
      f.child.documentId=randomUUID();
      const launched=f.now;
      await f.open();
      f.now+=1000;
      const claim=await f.claim({docNo:no});
      assert.deepEqual([claim.docNo,claim.startedAt,claim.clickedAt],[no,launched,confirmed]);
      f.now+=178999;
      assert.equal((await f.result({docNo:no})).ok,true);
      if(i===numbers.length-1)break;
      f.now+=5000;
      f.source.documentId=randomUUID();
      assert.equal((await f.check(f.source)).batch.phase,'ready');
      f.pages.clear();
      assert.equal((await f.batch('state')).batch.phase,'ready');
      f.now+=10000;
    }
    const end=(await f.check(f.source)).batch;
    assert.deepEqual([end.done,end.phase],[4,'done']);
    assert.equal(f.busy(),false);
  });
}

test('第二件送件中重查與重載不展延，滿三分鐘結果未明就停止，不啟動第三件',async t=>{
  const f=supervisorBatch(t,'SubPreFlowArea','決行');
  await f.createBatch({numbers:[docNo,'1159900003','1159900004']});
  await f.open();
  assert.equal((await f.claim()).ok,true);
  f.now+=150000;
  await f.result();
  f.pages.clear();
  assert.equal((await f.batch('state')).batch.phase,'ready');
  f.now+=50000;
  Object.assign(f.start,{nonce:randomUUID(),docNo:'1159900003'});
  await f.open();
  assert.equal((await f.claim({docNo:f.start.docNo})).ok,true);
  f.now+=179999;
  f.source.documentId=randomUUID();
  assert.equal((await f.check(f.source)).batch.phase,'sending');
  assert.equal((await f.batch('state')).batch.phase,'sending');
  f.now++;
  const end=(await f.batch('state')).batch;
  assert.deepEqual([end.done,end.phase,end.reason,end.docNo],[1,'stopped','unknown',f.start.docNo]);
  await deny(f.result({docNo:f.start.docNo}));
  await deny(f.begin({nonce:randomUUID(),docNo:'1159900004'}));
});

test('前件成功後不等關窗，清單三分鐘後接回仍可啟動下一件',async t=>{
  for(const closed of [false,true]){
    const f=supervisorBatch(t);
    await f.createBatch();
    await f.open();
    await f.claim();
    f.now+=90000;
    assert.equal((await f.result()).ok,true);
    if(closed)f.pages.clear();
    f.now+=179999;
    assert.equal((await f.batch('state')).batch.phase,'ready');
    f.now++;
    const b=(await f.check(f.source)).batch;
    assert.deepEqual([b.phase,b.reason,b.done,b.docNo],['ready',undefined,1,'1159900003']);
    assert.ok((await f.begin({nonce:randomUUID(),docNo:b.docNo})).ok);
  }
});

test('主管批次不接受未選、未授權動作、跨身分、跨清單或已逾時的工作',async t=>{
  const f=supervisorBatch(t);
  for(const x of [{numbers:[]},{numbers:[1]},{role:'InArea'},{reviewAction:'會辦'},
    {reviewAction:'退回'},{role:'WaitSendDocArea'},{text:'如擬。'}])await deny(f.createBatch(x));
  const duplicate=supervisorBatch(t);
  assert.equal((await duplicate.createBatch({numbers:[docNo,docNo]})).batch.total,1);
  await deny(f.createBatch({},{...f.source,url:list}));
  assert.equal((await f.createBatch()).ok,true);
  assert.equal((await f.check({...f.source,frameId:5,documentId:randomUUID()})).batch.phase,'ready');
  for(const s of [{...f.source,tab:{...f.source.tab,id:99}}]){
    await deny(f.check(s));await deny(f.batch('stop',{},s));await deny(f.begin({},s));
  }
  f.now+=180000;
  assert.equal((await f.batch('state')).batch.reason,'expired');
  await deny(f.begin());
  assert.equal(f.busy(),false);
});
test('主管單件點擊比背景快一毫秒仍可陳核',async t=>{
  const f=review(t,'WaitAuditArea');
  Object.assign(f.start,{reviewAction:'陳核',clickedAt:f.now+1});
  f.respond=type=>type==='GWL_CURRENT'?{ok:true,reviewRole:'WaitAuditArea',reviewAction:'陳核'}:{ok:true};
  await f.open();
  assert.equal((await f.claim()).clickedAt,f.now);
  await f.result();
});
test('主管批次接收端較慢，等到第五次探測才就緒，領案和成功各一次',async t=>{
  const f=supervisorBatch(t);
  await f.createBatch();
  f.respond=type=>{
    if(type==='GWL_PROBE' && f.callsOf(type)<5)throw Error('載入中');
    return {ok:true};
  };
  await f.open();
  for(const ms of [120,300,300,300]){f.now+=ms;f.expire(ms);await settle();}
  assert.equal(f.callsOf('GWL_PROBE'),5);
  assert.equal((await f.claim()).ok,true);
  await deny(f.claim());
  assert.equal((await f.result()).ok,true);
  await deny(f.result());
  await f.batch('stop');
});

for(const action of ['陳核','決行'])test('主管批次開窗後原清單重整，不必回查已卸載的舊內頁 · '+action,async t=>{
  const f=supervisorBatch(t,'WaitAuditArea',action);
  await f.createBatch();
  await f.open();
  f.source.documentId=randomUUID();
  f.source.frameId++;
  await f.update(f.source.tab,{status:'loading'});
  assert.equal((await f.check(f.source)).batch.phase,'opening');
  const data=await f.claim();
  assert.equal(data.reviewAction,action);
  assert.equal(f.callsOf('GWL_CURRENT'),0);
  assert.equal((await f.result()).ok,true);
  f.pages.clear();
  assert.equal((await f.batch('state')).batch.docNo,'1159900003');
  await f.batch('stop');
});

for(const scenario of ['未交接','原站無結果','關窗無結果','停止後續','送出前停止','開窗後逾期']){
  test('主管批次不會重送或接下一件 · '+scenario,async t=>{
    const f=supervisorBatch(t);
    await f.createBatch();
    if(scenario==='送出前停止')await f.batch('stop');
    else{
      await f.open();
      if(scenario==='未交接')await deny(f.claim({docNo:'1159900004'}));
      else if(scenario==='開窗後逾期'){f.now+=180000;await deny(f.claim());}
      else{
        assert.equal((await f.claim()).ok,true);
        if(scenario==='關窗無結果'){
          f.pages.clear();
          assert.equal((await f.batch('state')).batch.phase,'sending');
          f.now+=2000;
          assert.equal((await f.batch('state')).batch.phase,'sending');
          f.now+=13000;
          assert.equal((await f.batch('state')).batch.phase,'sending');
          f.now+=165000;
        }else if(scenario==='停止後續'){
          assert.equal((await f.batch('stop')).batch.stopAfter,true);
          await f.result();
        }else await f.result({result:'stopped'});
      }
    }
    const end=(await f.batch('state')).batch;
    assert.equal(end.phase,'stopped');
    assert.equal(end.done,scenario==='停止後續'?1:0);
    await deny(f.begin({nonce:randomUUID(),docNo:'1159900003'}));
  });
}

test('清單存檔只交付文號與限辦資訊一次，無意見、簽辦路線及傳送設定',async t=>{
  for (const separate of [false,true]) {
    const f=filesTask(t);
    if (separate) {
      f.source.frameId=0;
      f.source.tab.url=list;
      f.start.due='待核對';
    }
    const {nonce,due}=f.start, targetId=randomUUID();
    f.respond=type=>type==='NTPC_IDENTIFY'?{ok:true,docNo,targetId}:
      type==='NTPC_EXPORT'?{ok:true,pdf:true,count:1,total:1}:{ok:true};
    if(separate)f.pages.set(8,f.child.tab);
    assert.deepEqual(await f.begin(),{ok:true,startedAt:f.now,reuse:separate});
    f.pages.set(8,f.child.tab);
    f.expire(200);await settle();f.expire(400);await settle();
    assert.deepEqual(f.calls.filter(c=>c.m.type==='NTPC_EXPORT'),[
      {id:8,m:{type:'NTPC_EXPORT',nonce,docNo,due,startedAt:f.now,targetId},options:{frameId:0}}
    ]);
    assert.equal(f.callsOf('GWL_FILE_CHECK'),1);
    assert.equal(f.callsOf('GWL_FILE_DONE'),1);
    assert.equal(f.callsOf('GWL_PROBE'),0);
    await deny(f.claim());
    await deny(f.begin());
    assert.ok(f.quiet());
  }
});

test('承辦存檔禁止主管頁、偽造清單、額外欄位、錯案、逾時及任何混用簽辦設定',async t=>{
  const f=filesTask(t);
  for (const change of [{url:supervisor},{frameId:0},{documentId:''},{id:'b'.repeat(32)}])
    await deny(f.begin({},{...f.source,...change}));
  for (const change of [{docNo:123},{nonce:'bad'},{role:'DeciWaitSend'},{role:'SubPreFlowArea'},{role:'WaitAuditArea'},{autoSend:false},
    {text:'擬辦'},{autoSend:true},{filesOnly:true},{template:{}},{index:0},{type:'GWL_START'},{type:'GWL_REVIEW'}])
    await deny(f.begin(change));
  assert.ok(f.quiet());
  for(const mode of ['time','wrong','revoke','current','extra','reload']) {
    const g=filesTask(t);
    assert.equal((await g.begin()).ok,true);
    g.pages.set(8,g.child.tab);
    g.respond=type=>type==='NTPC_IDENTIFY'?{ok:true,docNo:mode==='wrong'?'1159900002':docNo,targetId:randomUUID()}:
      mode==='extra'?{ok:true,autoSend:true}:mode==='reload' && type==='GWL_FILE_CHECK'?undefined:{ok:false};
    if(mode==='time') g.now+=180000;
    if(mode==='revoke') await g.cancel();
    g.expire(200);await settle();g.expire(400);await settle();
    await deny(g.claim());
    const exports=g.calls.filter(x=>x.m.type==='NTPC_EXPORT');
    assert.equal(exports.length,['extra','reload'].includes(mode)?1:0);
    assert.ok(exports.every(x=>!Object.hasOwn(x.m,'autoSend')));
    if(mode==='wrong')await g.cancel();
    assert.ok(g.quiet());
  }
});

for(const role of ['WaitAuditArea','SubPreFlowArea']){
  test('主任另會只交接本案選擇，回條只顯示順會或並會 · '+role,async t=>{
    for(const count of [1,2]){
      const f=review(t,role);
      f.start.reviewAction='會辦';
      f.start.override=[{parent:'示範處',unit:'示範甲'},{parent:'示範室',unit:'示範乙'}].slice(0,count);
      f.respond=type=>type==='GWL_CURRENT'?{ok:true,reviewRole:role,reviewAction:'會辦'}:{ok:true};
      await f.open();
      const r=await f.claim();
      assert.deepEqual(r.override,f.start.override);
      assert.equal(r.autoSend,true);
      assert.ok((await f.result()).ok);
      const x=await f.check({...f.source,documentId:randomUUID()});
      assert.deepEqual(x,{ok:true,docNo,method:count===1?'主管順會':'主管並會',role});
    }
  });
  test('主管原站入口無自動退件、改分、取消決行或送件 · '+role,async t=>{
    const f=review(t,role);
    delete f.start.text;
    for(const openTool of ['退承辦人','退件','取消決行','決行','陳核','改分','送出會辦'])await deny(f.begin({openTool}));
    if(role==='SubPreFlowArea')await deny(f.begin({openTool:'變更陳核流程'}));
    f.start.openTool='會辦';
    await f.open();
    const r=await f.claim();
    assert.equal(r.autoSend,false);
    assert.equal(r.openTool,'會辦');
    await deny(f.result());
    assert.ok((await f.result({result:'opened'})).ok);
    await deny(f.check({...f.source,documentId:randomUUID()}));
  });
}
test('會畢限承辦內會，決行限主管，原清單未回傳相同動作就不交付',async t=>{
  const boss=review(t,'SubPreFlowArea');
  for(const reviewAction of ['會畢','核判存查','退回','取消決行'])await deny(boss.begin({reviewAction}));
  const f=review(t,'InArea');
  await deny(f.begin({reviewAction:'決行'}));
  for(const change of [{reviewAction:'會辦'},{reviewAction:'退回'},{reviewAction:'陳核',autoSend:true},
      {reviewAction:'會畢',contacts:[]}])await deny(f.begin(change));
  f.start.reviewAction='會畢';
  await f.open();
  await deny(f.claim());
  assert.equal(f.calls.find(x=>x.m.type==='GWL_CURRENT').m.reviewAction,'會畢');
});
for(const role of ['WaitAuditArea','SubPreFlowArea'])for(const reviewAction of ['陳核','決行']){
  test(role+' '+reviewAction+' 只接同一分頁的同一動作，承辦清單不可代辦',async t=>{
    for(const testCase of ['changed','wrongAction','ok']){
      const f=review(t,role);
      f.start.reviewAction=reviewAction;
      await deny(f.begin({}, {...f.source,url:list}));
      await deny(f.begin({role:'CanCancelDeciArea'}));
      f.respond=type=>type==='GWL_CURRENT'?{ok:true,reviewRole:testCase==='changed'?
        (role==='WaitAuditArea'?'SubPreFlowArea':'WaitAuditArea'):role,
        reviewAction:testCase==='wrongAction'?(reviewAction==='決行'?'陳核':'決行'):reviewAction}:{ok:true};
      await f.open();
      const result=await f.claim();
      assert.equal(result.ok,testCase==='ok');
      if(result.ok){
        assert.equal(result.role,role);
        assert.equal(result.reviewAction,reviewAction);
        assert.equal(result.autoSend,true);
      }
      await deny(f.claim());
    }
  });
}
for(const role of ['InArea','SubPreFlowArea','WaitAuditArea']) {
  test(role+' 內框及獨立頁皆可只填入，探測與回查不帶內容，精確交付一次',async t=>{
    for(const standalone of [false,true]) {
      const f=review(t,role);
      if(standalone) {
        f.source.frameId=0;
        f.source.tab.url=f.source.url;
        f.start.due='待核對';
      }
      f.source.url+='?demo=1';
      await f.open();
      const {nonce,due,text}=f.start;
      assert.deepEqual(await f.claim(),{ok:true,nonce,startedAt:f.now,docNo,due,role,text,autoSend:false});
      assert.deepEqual(f.calls,[
        {id:8,m:{type:'GWL_PROBE',nonce},options:{frameId:0}},
        {id:4,m:{type:'GWL_CURRENT',nonce},options:{documentId:f.source.documentId}}
      ]);
      await deny(f.claim());
      await deny(f.begin());
      assert.ok(f.quiet());
    }
  });

  test(role+' 限定原頁、原框架與原文件撤銷，撤銷後不再交付',async t=>{
    const f=review(t,role),s=f.source;
    await f.open();
    await deny(f.cancel({...s,url:s.url===list?supervisor:list}));
    await deny(f.cancel({...s,documentId:randomUUID()}));
    await deny(f.cancel({...s,frameId:s.frameId+1}));
    await deny(f.cancel({...s,tab:{...s.tab,id:9}}));
    assert.deepEqual(await f.cancel(),{ok:true});
    await deny(f.claim());
    assert.equal(f.callsOf('GWL_CURRENT'),0);
    assert.ok(f.quiet());
  });

  test(role+' 不接受其他清單、夾帶傳送設定、範本名單、空稿、標記或錯誤欄位',async t=>{
    const f=review(t,role),s=f.source,other=s.url===list?supervisor:list;
    await deny(f.begin({}, {...s,url:other}));
    await deny(f.begin({}, {...s,frameId:0,tab:{...s.tab,url:other}}));
    for(const change of [
      {type:'GWL_START'},{role:'HdlArea'},{role:undefined},{role:role==='InArea'?'SubPreFlowArea':'InArea'},
      {docNo:123},{nonce:''},{subject:'示範'},{autoSend:true},{autoSend:false},
      {coUnits:[]},{template:{}},{index:0},{text:undefined},{text:[]},{text:1},{text:' \n\t'},
      {text:'敬悉。\0'},{text:'待填'},{text:'請改姓名。'},{text:'請填寫（待填日期）。'},{text:'{活動}'},
      {text:'｛時間｝'},{text:'<p>敬悉。</p>'}
    ]) await deny(f.begin(change));
    assert.ok(f.quiet());
    assert.deepEqual(f.calls,[]);
  });

  test(role+' 錯案、過期、原清單變動、領取夾帶傳送指令均使整件作廢',async t=>{
    for(const reason of ['number','ttl','changed','extra']) {
      const f=review(t,role);
      await f.open();
      if(reason==='ttl') f.now+=180000;
      if(reason==='changed') f.respond=()=>({ok:false});
      await deny(f.claim(reason==='number'?{docNo:'1159900002'}:reason==='extra'?{autoSend:true}:{}));
      await deny(f.claim());
      assert.ok(f.quiet());
    }
  });
}

test('主辦與受會工作共用單一名額，無法切換類型重用同一識別碼',async t=>{
  const f=fixture(t),primary=f.start;
  const message={type:'GWL_REVIEW',nonce:randomUUID(),role:'InArea',docNo,due:primary.due,text:'敬悉。'};
  await f.open();
  f.start=message;
  await deny(f.begin());
  const {type,...data}=primary;
  assert.deepEqual(await f.claim(),{ok:true,startedAt:f.now,newReviewWindow:true,...data});
  await deny(f.begin({nonce:primary.nonce}));
  assert.equal((await f.begin()).ok,true);
  f.start={...primary,nonce:randomUUID()};
  await deny(f.begin());
  assert.deepEqual(await f.cancel(f.source,message.nonce),{ok:true});
  await deny(f.begin({nonce:message.nonce}));
});

test('主辦可為單案改選一位或多位常用對象，保留原範本並只交接一次',async t=>{
  for (const n of [1,2]) {
    const f=fixture(t);
    const override=[{unit:'示範甲',parent:'教務處'},{unit:'示範乙',parent:'學務處'}].slice(0,n);
    const previous=structuredClone(f.start.template);
    f.start.override=override;
    await f.open();
    const claim=await f.claim();
    assert.deepEqual(claim.override,override);
    assert.deepEqual(claim.template,previous);
    assert.equal(claim.autoSend,f.start.autoSend);
    await deny(f.claim());
  }
});
test('空選取、重複名稱、未填名單、附加欄位及非主辦作業不得指定其他對象',async t=>{
  const f=fixture(t), entry={unit:'示範甲',parent:'示範處'};
  for(const override of [[],false,[entry,entry],[null],[{...entry,unit:'待填'}],[{...entry,parent:''}],
    [{...entry,parent:'有\n換行'}],[{...entry,unit:'　'}],[{...entry,unit:'甲｜乙'}],[{...entry,memo:'未核對'}]]) {
    await deny(f.begin({override}));
  }
  const {nonce,docNo,due}=f.start;
  f.start={type:'GWL_FILES',nonce,docNo,due,override:[entry]};
  await deny(f.begin());
  await deny(f.begin({type:'GWL_REVIEW',role:'InArea',text:'敬悉'}));
  assert.ok(f.quiet());
});

test('沿用擬辦只由承辦發起，不帶原稿或範本，核對本案後只交付一次',async t=>{
  const f=fixture(t);
  const {nonce,docNo,due}=f.start;
  f.start={type:'GWL_RESUME',nonce,docNo,due,autoSend:true};
  for(const delta of [{text:'另行改稿'},{role:'InArea'},{autoSend:false},{template:{}},{index:0},
    {override:[]},{override:[{unit:'示範甲',parent:''}]},{resumeOnly:true},{filesOnly:true}])await deny(f.begin(delta));
  await deny(f.begin({},f.child));
  await f.open();
  assert.deepEqual(await f.claim(),{nonce,ok:true,startedAt:f.now,newReviewWindow:true,docNo,due,resumeOnly:true,autoSend:true});
  await deny(f.claim());
});
test('會畢核對資料僅交付給同案沿用陳核與試跑，不出現在詢問、回報和其他工作',async t=>{
  for(const trial of [false,true]){
    const f=fixture(t), returned=true;
    const {nonce,due}=f.start;
    await deny(f.begin({returned}));
    f.start={type:trial?'GWL_TRIAL':'GWL_RESUME',nonce,docNo,due,autoSend:true,returned};
    for(const invalid of [null,false,[],{},'會畢',{unit:'示範處室',clerk:'測試甲'}])
      await deny(f.begin({returned:invalid}));
    await deny(f.begin({override:[{parent:'示範處',unit:'示範乙'}]}));
    const extra=trial?{trialOnly:true}:{};
    f.respond=type=>type==='GWL_CURRENT'?{ok:true,...extra}:{ok:true};
    await f.open();
    assert.deepEqual(await f.claim({supportsTrial:true}),{ok:true,nonce,docNo,due,startedAt:f.now,
      resumeOnly:true,autoSend:true,returned,...(trial?{}:{newReviewWindow:true}),...extra});
    await deny(f.claim({supportsTrial:true}));
    assert.deepEqual(await f.result({result:trial?'tested':'sent'}),{ok:true});
    assert.doesNotMatch(JSON.stringify(f.calls),/示範處室|測試甲|returned/);
  }
});
test('沿用擬辦的會辦名單不接受重複、過期或換案',async t=>{
  for(const bad of ['time','other']){
    const f=fixture(t);
    const {nonce,docNo,due}=f.start;
    const person={unit:'示範甲',parent:'示範處'};
    f.start={type:'GWL_RESUME',nonce,docNo,due,autoSend:true,override:[person]};
    await deny(f.begin({override:[person,person]}));
    await f.open();
    if(bad==='time')f.now+=180000;
    await deny(f.claim(bad==='other'?{docNo:'1159900002'}:{}));
    assert.ok(f.quiet());
  }
});

test('同一清單原視窗發生載入與完成，主辦範本及沿用擬辦各交接一次',async t=>{
  for(const resume of [false,true]){
    const f=fixture(t);
    if(resume){
      f.start.type='GWL_RESUME';
      delete f.start.index;delete f.start.template;
    }
    const tab=f.child.tab;
    f.pages.set(tab.id,tab);
    assert.ok((await f.begin()).ok);
    await f.update({...tab,status:'loading'},{status:'loading'});
    assert.deepEqual(f.calls.map(x=>x.m.type),['NTPC_IDENTIFY']);
    await f.update();
    assert.deepEqual(f.calls[1].m,{type:'GWL_PROBE',nonce:f.start.nonce,reloadAt:f.now});
    const job=await f.claim();
    assert.equal(job.ok,true);
    assert.equal(job.resumeOnly, resume?true:undefined);
    assert.equal(job.docNo,docNo);
    assert.equal(job.autoSend,true);
    await deny(f.claim());
    assert.ok(f.quiet());
  }
});
for(const kind of ['opener','lost','elsewhere','frozen','private','late','review','second'])
test('原視窗重載容許延遲，仍拒絕不同來源 · '+kind,async t=>{
  const f=fixture(t),tab=f.child.tab;
  if(kind==='review'){
    f.start.type='GWL_REVIEW';f.start.role='InArea';f.start.text='敬悉。';
    for(const k of ['index','template','autoSend'])delete f.start[k];
  }
  f.pages.set(tab.id,tab);
  assert.ok((await f.begin()).ok);
  if(kind==='late')f.now+=10001;
  const load={...tab,status:'loading'};
  if(kind==='opener'||kind==='review')delete load.openerTabId;
  if(kind==='frozen')load.frozen=true;
  if(kind==='private')load.incognito=true;
  if(kind==='elsewhere')load.pendingUrl='https://example.invalid/';
  await f.update(load,{status:'loading'});
  if(kind==='lost')delete tab.openerTabId;
  if(kind==='second')f.create({...tab,id:12});
  await f.update();
  if(kind==='late'||kind==='second'){
    assert.equal(f.callsOf('GWL_PROBE'),1);
    assert.equal((await f.claim({sameOpener:true})).docNo,docNo);
    await deny(f.claim());
    return;
  }
  assert.equal(f.callsOf('GWL_PROBE'),0);
  await deny(f.claim({sameOpener:true}));
  assert.equal(f.callsOf('GWL_CURRENT'),0);
});

for(const role of ['InArea','SubPreFlowArea']) test(role+' 未辨識同案時接續原站重新載入，僅交接意見一次',async t=>{
  const f=review(t,role), tab=f.child.tab;
  f.pages.set(tab.id,tab);
  assert.ok((await f.begin()).ok);
  assert.equal(f.calls.shift().m.type,'NTPC_IDENTIFY');
  await f.update();
  assert.equal(f.calls.length,0);
  await f.update({...tab,status:'loading'},{status:'loading'});
  await f.update();
  const {nonce,due,text}=f.start;
  assert.deepEqual(f.calls[0].m,{type:'GWL_PROBE',nonce,reloadAt:f.now});
  assert.deepEqual(await f.claim(),{ok:true,nonce,startedAt:f.now,docNo,due,role,text,autoSend:false});
  await deny(f.claim());
  assert.ok(f.quiet());
});

test('只准從對應角色的清單存檔，不能夾帶主辦流程或受會文字',async t=>{
  for (const role of ['SubPreFlowArea','InArea','DeciWaitFill']){
    const f=filesTask(t);
    f.source.url=role==='SubPreFlowArea'?supervisor:list;
    f.start.role=role;
    await deny(f.begin({},{...f.source,url:f.source.url===supervisor?list:supervisor}));
    await deny(f.begin({autoSend:true}));
    await deny(f.begin({text:'敬悉。'}));
    assert.equal((await f.begin()).ok,true);
    assert.equal((await f.cancel()).ok,true);
    assert.ok(f.quiet());
  }
});

for(const mode of ['原函及歷程','拒絕不同原函','下載數量不足','取消作業','原案已換頁']){
  test('承辦存檔核對下載後才接續歷程 · '+mode,async t=>{
    const f=filesTask(t),nonce=f.start.nonce,targetId=randomUUID();
    const result=delayed(),events=[];
    const handle=f.connectFiles(()=>({
      done:async()=>{events.push('核對原函及附件');return {ok:true,received:mode==='下載數量不足'?1:2};},
      end:()=>events.push('結束本批')
    }));
    const send=(type,extra={},sender=f.child)=>handle({type,nonce,...extra},sender);
    f.respond=type=>type==='NTPC_IDENTIFY'?{ok:true,docNo,targetId}:type==='NTPC_EXPORT'?result.wait:
      {ok:mode!=='原案已換頁'||f.callsOf('GWL_FILE_CHECK')<3};
    f.pages.set(8,f.child.tab);
    assert.equal((await f.begin()).ok,true);
    f.expire(200);await settle();f.expire(400);await settle();
    assert.equal(f.callsOf('NTPC_EXPORT'),1);
    assert.deepEqual(await send('GWL_FILE_PLAN',{subject:'示範',names:['示範.pdf'],count:1}),{ok:true});
    await deny(send('GWL_FILE_CURRENT'));
    await deny(send('GWL_FILE_RECEIPT',{extra:1}));
    await deny(send('GWL_FILE_RECEIPT',{}, {...f.child,documentId:randomUUID()}));
    assert.deepEqual(events,[]);
    assert.equal((await send('GWL_FILE_RECEIPT')).ok,mode!=='下載數量不足');
    await deny(send('GWL_FILE_RECEIPT'));
    assert.deepEqual(events,['核對原函及附件','結束本批']);
    if(mode==='取消作業')await f.cancel();
    const other={...f.child,documentId:randomUUID()};
    await deny(send('GWL_FILE_CURRENT',{},other));
    if(mode!=='拒絕不同原函'){
      assert.equal((await send('GWL_FILE_CURRENT')).ok,mode==='原函及歷程');
      await deny(send('GWL_FILE_CURRENT'));
    }
    result.finish({ok:true,pdf:true,count:1,total:1,history:'saved'});
    await settle();
    assert.equal(events.filter(x=>x==='核對原函及附件').length,1);
    const final=f.calls.find(c=>c.m.type==='GWL_FILE_DONE');
    assert.deepEqual(f.stats,final?.m.ok?['files']:[]);
    if(mode==='取消作業')assert.equal(final,undefined);
    else {
      assert.equal(final.m.message.includes('簽辦歷程 PDF 1 件'),mode==='原函及歷程');
      assert.ok(final.m.message.length<=220);
    }
  });
}

test('主辦回報限制同案同分頁，重載後可接續，忽略無關欄位',async t=>{
  const f=fixture(t);
  await f.open();
  await deny(f.result());
  assert.ok((await f.claim()).ok);
  const other=randomUUID(),next={...f.source,documentId:other};
  for(const m of [{nonce:other},{docNo:'1159900002'},{result:'saved'}])await deny(f.result(m));
  for(const s of [{...f.child,tab:{...f.child.tab,id:77}},{...f.child,frameId:4},f.source])await deny(f.result({},s));
  await deny(f.check(next));
  assert.ok((await f.result({text:'無關資料'})).ok);
  await deny(f.result());
  assert.deepEqual(f.calls.at(-1),{id:4,m:{type:'GWL_STATUS',result:'sent',nonce:f.start.nonce},options:{documentId:f.source.documentId}});
  await deny(f.check(f.source));
  assert.deepEqual(await f.check({...next,frameId:6}),{ok:true,docNo,method:'順會'});
  await deny(f.check(next));
});
for(const result of ['sent','stopped'])test('先重整後收到回報，只有成功時交給新清單顯示 · '+result,async t=>{
  const f=fixture(t);
  await f.open();
  assert.ok((await f.claim()).ok);
  const next={...f.source,documentId:randomUUID()};
  await deny(f.check(next));
  next.frameId=5;next.documentId=randomUUID();
  await deny(f.check(next));
  assert.ok((await f.result({result})).ok);
  const receipts=f.calls.filter(c=>c.m.type==='GWL_RECEIPT');
  assert.deepEqual(receipts,result==='sent'?[{id:f.source.tab.id,options:{documentId:next.documentId},
    m:{type:'GWL_RECEIPT',ok:true,docNo,method:'順會'}}]:[]);
  await deny(f.result({result}));
});
for(const mode of ['closed','noReply']){
  test('正式成功後清單連續重載都能看到同一次結果，工作時效不延長 · '+mode,async t=>{
    const f=fixture(t);
    await f.open();
    assert.ok((await f.claim()).ok);
    f.now+=179999;
    f.respond=()=>{if(mode==='closed')throw Error('清單已離開');};
    assert.deepEqual(await f.result(),{ok:true});
    f.now+=3000;
    await deny(f.result());
    assert.ok((await f.check({...f.source,frameId:9,documentId:randomUUID()})).ok);
    const first={...f.source,documentId:randomUUID()};
    assert.deepEqual(await f.check(first),{ok:true,docNo,method:'順會'});
    await deny(f.check(first));
    f.now+=1000;
    assert.deepEqual(await f.check({...first,documentId:randomUUID()}),{ok:true,docNo,method:'順會'});
    f.now+=16000;
    await deny(f.check({...first,documentId:randomUUID()}));
    assert.equal(f.callsOf('GWL_STATUS'),1);
  });
}
test('送件成功即解除忙碌，仍可供重載清單回查',async t=>{
  for(const recheck of [true,false]){
    const f=fixture(t);
    assert.equal(f.busy(),false);
    await f.open();
    assert.equal(f.busy(),true);
    assert.ok((await f.claim()).ok);
    assert.equal(f.busy(),true);
    assert.ok((await f.result()).ok);
    f.now+=19999;
    assert.equal(f.busy(),false);
    if(recheck)assert.ok((await f.check({...f.source,documentId:randomUUID()})).ok);
    else f.now++;
    assert.equal(f.busy(),false);
  }
});
test('另一筆正式同案不能取代待回報工作，收到結果後可依新狀態再次辦理',async t=>{
  for(const result of ['sent','stopped']){
    const f=fixture(t);
    await f.open();
    assert.ok((await f.claim()).ok);
    const other={type:'GWL_RESUME',nonce:randomUUID(),docNo,due:f.start.due,autoSend:true};
    await deny(f.begin({nonce:other.nonce}));
    f.start={...other,nonce:f.start.nonce};
    await deny(f.begin({nonce:other.nonce}));
    assert.deepEqual(await f.result({result}),{ok:true});
    assert.ok((await f.begin({nonce:other.nonce})).ok);
    assert.ok((await f.cancel(f.source,other.nonce)).ok);
  }
});
test('只把已知的停止階段傳給原清單，不傳原文或接受偽造成功',async t=>{
  const f=fixture(t);
  await f.open();
  assert.ok((await f.claim()).ok);
  for(const reason of ['原文','__proto__',null,['entry']])await deny(f.result({result:'stopped',reason}));
  await deny(f.result({result:'stopped',reason:'route',text:'原文'}));
  assert.equal(f.callsOf('GWL_STATUS'),0);
  assert.ok((await f.result({result:'stopped',reason:'route'})).ok);
  assert.deepEqual(f.calls.at(-1).m,{type:'GWL_STATUS',nonce:f.start.nonce,result:'stopped',reason:'route'});
  await deny(f.result());
});
for(const mode of ['draft','stop','expired','late','gone']){
  test('不跨頁宣告成功 · '+mode,async t=>{
    const f=fixture(t);
    if(mode==='draft')f.start.autoSend=false;
    await f.open();
    assert.ok((await f.claim()).ok);
    if(mode==='expired')f.now+=180000;
    if(mode==='gone')f.respond=()=>({ok:false});
    const result=await f.result(mode==='stop'?{result:'stopped'}:{});
    assert.equal(result.ok,['stop','late','gone'].includes(mode));
    if(mode==='late')f.now+=20000;
    const reloaded=await f.check({...f.source,documentId:randomUUID()});
    assert.equal(reloaded.ok,mode==='gone');
    assert.equal(f.callsOf('GWL_STATUS'),['expired','draft'].includes(mode)?0:1);
  });
}

for(const role of ['HdlArea','InArea','SubPreFlowArea']){
  for(const outcome of ['filled','stopped'])test(role+' 只填意見 · 同案結果回原框架一次，不刷新或回報傳送 '+outcome,async t=>{
    const f=role==='HdlArea'?fixture(t):review(t,role);
    if(role==='HdlArea')f.start.autoSend=false;
    await f.open();
    assert.equal((await f.claim()).ok,true);
    await deny(f.result());
    await deny(f.result({result:outcome,docNo:'1159900002'}));
    await deny(f.result({result:outcome},{...f.child,documentId:randomUUID()}));
    await deny(f.result({result:outcome,text:'多餘欄位'}));
    assert.equal(f.callsOf('GWL_STATUS'),0);
    assert.equal((await f.result({result:outcome})).ok,true);
    assert.deepEqual(f.calls.at(-1),{id:4,m:{type:'GWL_STATUS',result:outcome,nonce:f.start.nonce},options:{documentId:f.source.documentId}});
    await deny(f.result({result:outcome}));
    await deny(f.check({...f.source,documentId:randomUUID()}));
    assert.equal(f.callsOf('GWL_STOP'),0);
    assert.equal(f.callsOf('GWL_STATUS'),1);
  });
}
test('正式傳送不能用填入取代成功回報',async t=>{
  const f=fixture(t);
  await f.open();
  assert.ok((await f.claim()).ok);
  await deny(f.result({result:'filled'}));
  assert.equal(f.callsOf('GWL_STATUS'),0);
  assert.ok((await f.result()).ok);
});
for(const mode of ['wrong','noClaim','closed','probe']){
  test('領案失敗立即回原清單解除等待，不執行第二次 · '+mode,async t=>{
    const f=fixture(t);
    if(mode==='probe')f.respond=type=>({ok:type!=='GWL_PROBE'});
    await f.open();
    if(mode==='wrong')await deny(f.claim({docNo:'1159900002'}));
    if(mode==='noClaim')f.expire(180000);
    if(mode==='closed')f.emit('remove',8);
    await settle();
    assert.equal(f.callsOf('GWL_STOP'),1);
    const code=({wrong:'identity',noClaim:'claim',probe:'probe'})[mode];
    assert.deepEqual(f.calls.at(-1),{id:4,m:{type:'GWL_STOP',nonce:f.start.nonce,...(code?{code}:{})},options:{documentId:f.source.documentId}});
    assert.equal(f.callsOf('GWL_PROBE'),1);
    assert.ok(f.quiet());
    await deny(f.claim());
    await deny(f.result());
    assert.equal(f.callsOf('GWL_STATUS'),0);
  });
}

for(const mode of ['blocked','old']){
  test('沒有新文件可領案，解除原列等待，遲到的頁面不得繼續 · '+mode,async t=>{
    const f=fixture(t);
    assert.ok((await f.begin()).ok);
    if(mode==='old')await f.update();
    f.expire(180000);
    await settle();
    assert.ok(f.quiet());
    assert.equal(f.callsOf('GWL_STOP'),1);
    await f.update();
    await deny(f.claim());
    assert.equal(f.callsOf('GWL_PROBE'),0);
    assert.equal(f.callsOf('GWL_CURRENT'),0);
    assert.equal(f.callsOf('GWL_STATUS'),0);
  });
}
test('原函已接手，開窗與領案計時不會中斷本次正式工作的回報',async t=>{
  const f=fixture(t);
  await f.open();
  assert.ok((await f.claim()).ok);
  f.now+=58000;
  f.expire(60000);
  assert.ok((await f.result()).ok);
  assert.equal(f.callsOf('GWL_STOP'),0);
  assert.equal(f.callsOf('GWL_STATUS'),1);
});

test('PIN 等候只維持接收結果，逾原三分鐘仍能回報成功，不得再次領案',async t=>{
  const f=fixture(t);
  await f.open();assert.ok((await f.claim()).ok);
  for(let i=0;i<4;i++){
    f.now+=90000;
    assert.ok((await f.result({type:'GWL_WAITING'})).ok);
  }
  assert.equal((await f.claim()).ok,false);
  assert.ok((await f.result()).ok);
  assert.equal(f.callsOf('GWL_STATUS'),1);
  assert.equal((await f.result({type:'GWL_WAITING'})).ok,false);
});
