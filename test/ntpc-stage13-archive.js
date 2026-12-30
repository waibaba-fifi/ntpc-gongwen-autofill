// 單案與批次核心離線測試。只用虛擬畫面、事件及時鐘，沒有網頁、網路或正式動作。
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const script = new vm.Script(readFileSync(path.join(__dirname,'../extension/ntpc-archive.js'),'utf8'));
const row = (docNo='1159900001') => ({docNo,subject:'示範活動資料',role:'DeciWaitFill',
  note:'如擬',classification:'示範分類',fileNo:'示範檔號',caseNo:'001',retention:'05年'});
const rows = () => [row(),row('1159900002'),row('1159900003')];
const click = () => ({isTrusted:true,type:'click'});
const sequence = ['list','editor','prepare','form','confirm','alert','dismiss','result'];
const acts = ['prepare','confirm','dismiss'];
function screen(phase,item) {
  const {docNo,subject,role} = item;
  const shared = {verified:true,clear:true,phase,docNo,source:'原清單',editor:'本案原函'};
  const details = {...item,method:'存查',historyComplete:true,authorized:true,classificationVerified:true,
    notice:{required:false},mail:{required:false}};
  const values = {
    list:{role,subject,enabled:true,eligible:true,unique:true,method:'存查',version:'原始清單'},
    editor:details,
    prepare:{ok:true},
    form:{...details,defaultsVerified:true,enabled:true,action:'確定'},
    confirm:{ok:true},
    alert:{kind:'alert',message:'存檔作業完成',afterConfirm:true},
    dismiss:{ok:true},
    result:{message:'核判存查作業成功',afterConfirm:true}
  };
  return {...shared,...values[phase]};
}
function setup() {
  const f = {time:900000,timers:new Set(),calls:[],actions:[],guards:[],valid:true};
  const sandbox = {
    Date:{now:()=>f.time},
    setTimeout(fn,ms) {
      const timer = {fn,ms};
      f.timers.add(timer);
      return timer;
    },
    clearTimeout(timer) { f.timers.delete(timer); }
  };
  script.runInNewContext(sandbox);
  function serve(action,phase,item,ctx) {
    if (action) f.actions.push(phase);
    f.calls.push({phase,docNo:item.docNo,startedAt:ctx.startedAt,action});
    f.guards.push(ctx.valid);
    const result = screen(phase,item);
    return f.hook?.(result,item,ctx) || result;
  }
  f.io = {
    verifiedScreen:true, current:()=>f.valid,
    read:(...a)=>serve(false,...a), act:(...a)=>serve(true,...a)
  };
  f.api = sandbox.GW_NTPC_ARCHIVE;
  f.adapter = f.api.create(f.io);
  f.run = async (items=[row()],event=click()) => structuredClone(await f.adapter.start(items,event));
  f.resume = async (event=click()) => structuredClone(await f.adapter.resume(event));
  return f;
}

test('未接畫面、未授權的呼叫及重複事件均不執行，停用原因可供核對窗顯示',async()=>{
  const f=setup();
  for (const io of [undefined,{}, {...f.io,verifiedScreen:false},{...f.io,act:null},{...f.io,current:null}]) {
    const api=f.api.create(io);
    assert.equal(api.check(row()).ok,false);
    assert.match(api.check(row()).message,/畫面/);
    await api.start([row()],click());
  }
  await f.run([row()],{isTrusted:false});
  await f.run([row()],{isTrusted:true,type:'keydown'});
  const event=click();
  await f.run([],event);
  await f.run([row()],event);
  assert.deepEqual(f.calls,[]);
});
test('單案核對原清單、同案原函、註記、一次確定、一次存檔提示與最終成功訊息',async()=>{
  const f=setup();
  let credentialRead=false;
  f.hook = e=>{ Object.defineProperty(e,'pin',{get(){credentialRead=true;}}); };
  assert.equal(f.adapter.check(row()).ok,true);
  const result=await f.run();
  assert.equal(result.status,'done');
  assert.deepEqual(result.done,[row().docNo]);
  assert.deepEqual(result.unknown,[]);
  assert.deepEqual(f.calls.map(x=>x.phase),sequence);
  assert.deepEqual(f.actions,acts);
  assert.equal(credentialRead,false);
  assert.equal(f.guards.every(valid=>!valid()),true);
  assert.equal(f.timers.size,0);
  assert.equal(f.api.create(f.io).check(row()).ok,true);
});
test('成功後五件抽回再進待歸，新批次每案各送一次',async()=>{
  const f=setup(), jobs=[...rows(),row('1159900004'),row('1159900005')];
  await f.run(jobs);
  const second=await f.api.create(f.io).start(jobs,click());
  assert.deepEqual([...second.done],jobs.map(x=>x.docNo));
  for(const item of jobs)assert.equal(f.calls.filter(x=>x.docNo===item.docNo && x.phase==='confirm').length,2);
});
test('清單來源、十碼文號與歸檔欄位不可缺，同批重號只辦一次，拒絕非字串案次',async()=>{
  const f=setup();
  for (const change of [{role:'DeciWaitSend'},{role:'HdlArea'},{docNo:'錯案'},
    {subject:''},{classification:'待核對'},{caseNo:1},{fileNo:''},{retention:5}]) {
    const bad={...row(),...change};
    assert.equal(f.adapter.check(bad).ok,false);
    await f.run([rows()[1],bad]);
  }
  assert.deepEqual(f.calls,[]);
  await f.run([row(),row()]);
  assert.deepEqual(f.actions,acts);
  assert.ok(f.adapter.check(rows()[1]).ok);
});
test('待發、涉及發文、非唯一或按鈕不可用都會在原清單止步',async()=>{
  for (const patch of [{role:'DeciWaitSend'},{method:'發文'},{eligible:false},{unique:false},
    {enabled:false},{subject:'另一主旨'},{version:''}]) {
    const f=setup();
    f.hook=e=>{if(e.phase==='list')Object.assign(e,patch);};
    const result=await f.run();
    assert.equal(result.status,'paused');
    assert.deepEqual(f.actions,[]);
    assert.deepEqual(result.remaining,[row().docNo]);
  }
});
test('所有步驟都須是同案、同一開啟來源、清楚未受阻擋的明確證據，不可填補缺漏',async()=>{
  for (const phase of sequence) {
    const patches = [{verified:false},{docNo:'1159900008'},{clear:false},{phase:'其他'}];
    if (phase!=='list') patches.push({source:'另一清單'});
    if (!['list','editor'].includes(phase)) patches.push({editor:'另一原函'});
    for (const patch of patches) {
      const f=setup();
      f.hook=e=>{if(e.phase===phase)Object.assign(e,patch);};
      const result=await f.run();
      assert.equal(result.status,'paused',phase);
      assert.equal(f.calls.at(-1).phase,phase);
      assert.equal(result.unknown.length,sequence.indexOf(phase)>=sequence.indexOf('confirm')?1:0);
      assert.deepEqual(result.done,[]);
    }
  }
});
test('核判前與註記頁都要核對原始字串，案次和年限保留前導零，僅有日期或狀態不足',async()=>{
  for (const phase of ['editor','form']) {
    for (const patch of [{fileNo:'另一檔號'},{classification:'其他'},{caseNo:'1'},{retention:'5年'},
      {classificationVerified:false},{authorized:false},{method:'發文'},{subject:'換案'}]) {
      const f=setup();
      f.hook=e=>{if(e.phase===phase)Object.assign(e,patch);};
      const result=await f.run();
      assert.equal(result.status,'paused');
      assert.deepEqual(f.actions,phase==='editor'?[]:['prepare']);
    }
  }
  for (const patch of [{defaultsVerified:false},{enabled:false},{action:'儲存'}]) {
    const f=setup();
    f.hook=e=>{if(e.phase==='form')Object.assign(e,patch);};
    await f.run();
    assert.deepEqual(f.actions,['prepare']);
  }
});
test('判存不依賴通知及郵件紀錄',async()=>{
  const f=setup();
  f.hook=e=>{delete e.notice;delete e.mail;};
  assert.equal((await f.run()).status,'done');
});
test('提示類型與文字要吻合本次動作。不能把存檔成功、處理中或舊訊息當作歸檔成功',async()=>{
  for (const phase of ['alert','result']) {
    for (const patch of [{afterConfirm:false},{message:'加簽／處理中'},
      phase==='alert'?{kind:'confirm'}:{message:'存檔作業完成'}]) {
      const f=setup();
      f.hook=e=>{if(e.phase===phase)Object.assign(e,patch);};
      const result=await f.run();
      assert.deepEqual(result.unknown,[row().docNo]);
      assert.equal(f.actions.includes('dismiss'),phase!=='alert');
      assert.equal(f.actions.filter(x=>x==='confirm').length,1);
      assert.equal(f.calls.at(-1).phase,phase);
    }
  }
});
test('意見只供顯示，無批示、多筆或批示變動均可判存，同案回條後不再要求整份待歸清單',async()=>{
  for (const note of [undefined,'未讀到批示','如擬\n請轉知','已補正，准予存查']) {
    const f=setup();
    f.hook=e=>{if(e.phase==='editor')Object.assign(e,{note:'更新的意見',historyComplete:false});};
    const result=await f.run([{...row(),note}]);
    assert.deepEqual(result.unknown,[]);
    assert.deepEqual(result.done,[row().docNo]);
    assert.equal(f.calls.at(-1).phase,'result');
  }
});
test('各階段校時仍完成，滿三分鐘停止，超時當下不重試，僅進入確認的動作列待查',async()=>{
  for (const phase of sequence) {
    for (const diff of [-1,180000]) {
      const f=setup();
      f.hook=e=>{if(e.phase===phase)f.time+=diff;};
      const result=await f.run();
      if(diff<0){assert.equal(result.status,'done');assert.deepEqual(f.actions,acts);continue;}
      assert.equal(result.status,'paused');
      assert.match(result.message,/三分鐘/);
      assert.equal(f.calls.at(-1).phase,phase);
      assert.equal(result.unknown.length,sequence.indexOf(phase)>=sequence.indexOf('confirm')?1:0);
      assert.equal(f.timers.size,0);
    }
  }
});
test('每件獨立時效，逐案串行，不重複啟動或覆寫顯示進度',async()=>{
  const f=setup(), log=[];
  const unsubscribe=f.adapter.subscribe(s=>{log.push(s.current);s.done.push('外部更動');});
  f.hook=(e,item,ctx)=>{
    if (e.phase==='editor') f.time+=179999;
    if (!ctx.valid()) f.valid=false;
  };
  const jobs=rows();
  const [state]=await Promise.all([f.run(jobs),f.run(jobs)]);
  unsubscribe();
  assert.deepEqual(state.done,jobs.map(x=>x.docNo));
  assert.deepEqual(log,['',...jobs.map(x=>x.docNo),'']);
  assert.deepEqual(f.calls.filter(x=>x.phase==='list').map(x=>x.startedAt),[900000,1079999,1259998]);
  assert.deepEqual(f.actions,[...acts,...acts,...acts]);
  assert.equal(f.timers.size,0);
});
test('異常或未回覆不自動重按，結束後經本人重新選案可再辦',async()=>{
  for (const phase of acts) {
    for (const mode of ['fail','throw','hang']) {
      const f=setup();
      f.hook=e=>{
        if(e.phase!==phase)return;
        if(mode==='fail')e.ok=false;
        if(mode==='throw')throw new Error('不可顯示原始錯誤');
        if(mode==='hang') {
          queueMicrotask(()=>[...f.timers][0].fn());
          return new Promise(()=>{});
        }
      };
      const result=await f.run();
      assert.doesNotMatch(result.message,/不可顯示/);
      assert.deepEqual(result.unknown,phase==="prepare"?[]:[row().docNo]);
      assert.equal(f.actions.filter(a=>a===phase).length,1);
      await f.adapter.cancel();
      f.hook=()=>{};
      const other=f.api.create(f.io);
      assert.equal((await other.start([row()],click())).status,"done");
      assert.equal(f.actions.filter(a=>a===phase).length,2);
      assert.equal(f.timers.size,0);
    }
  }
});
test('核判前暫停，只有本人按繼續才為未執行案件重新計時',async()=>{
  const f=setup();
  f.hook=e=>{if(e.phase==='editor')f.adapter.pause();};
  const before=await f.run();
  assert.equal(before.status,'paused');
  assert.deepEqual(before.remaining,[row().docNo]);
  f.hook=null;
  await f.resume({isTrusted:false});
  assert.deepEqual(f.actions,[]);
  f.time+=180000;
  const after=await f.resume();
  assert.equal(after.status,'done');
  assert.deepEqual(f.actions,acts);
  assert.deepEqual(after.done,[row().docNo]);
});
test('已按確定時暫停只完成本案核對，續辦從下一案開始，重複續辦也不重送',async()=>{
  const f=setup(), jobs=rows();
  f.hook=e=>{if(e.phase==='confirm')f.adapter.pause();};
  const before=await f.run(jobs);
  assert.equal(before.status,'paused');
  assert.deepEqual(before.done,[jobs[0].docNo]);
  f.hook=null;
  const [after]=await Promise.all([f.resume(),f.resume()]);
  assert.equal(after.status,'done');
  assert.deepEqual(after.done,jobs.map(x=>x.docNo));
  assert.deepEqual(f.actions,[...acts,...acts,...acts]);
});
test('待查案件不再進入佇列，續辦只處理同批未啟動的其餘案件',async()=>{
  const f=setup(), jobs=rows();
  f.hook=e=>{if(e.phase==='result' && e.docNo===jobs[1].docNo)e.message='存檔作業完成';};
  const before=await f.run(jobs);
  assert.equal(before.status,'paused');
  assert.deepEqual(before.unknown,[jobs[1].docNo]);
  assert.deepEqual(before.remaining,[jobs[2].docNo]);
  const after=await f.resume();
  assert.deepEqual(after.done,[jobs[0].docNo,jobs[2].docNo]);
  assert.deepEqual(after.unknown,[jobs[1].docNo]);
  assert.deepEqual(f.actions,[...acts,...acts,...acts]);
});
test('取消等待中的工作立即失效，不再按下一步，已啟動但未確認的案件不重送',async()=>{
  for (const phase of ['editor','form']) {
    const f=setup(), jobs=rows();
    f.hook=e=>{
      if(e.phase===phase) {
        queueMicrotask(()=>f.adapter.cancel());
        return new Promise(()=>{});
      }
    };
    const result=await f.run(jobs);
    assert.equal(result.status,'cancelled');
    assert.deepEqual(f.actions,phase==='editor'?[]:['prepare']);
    assert.equal(f.adapter.check(jobs[0]).ok,true);
    assert.equal(f.adapter.check(jobs[1]).ok,true);
    assert.equal(f.timers.size,0);
  }
});
test('同案不能被不同控制器重複領取，來源失效、項目更改或頁面換案會停止',async()=>{
  for (const mode of ['lost','changed','replaced']) {
    const f=setup(), jobs=rows();
    let blocked;
    f.hook=e=>{
      if(e.phase==='editor') {
        blocked=!f.api.create(f.io).check(jobs[1]).ok;
        if(mode==='lost')f.valid=false;
        if(mode==='changed')jobs[0].caseNo='01';
        if(mode==='replaced')f.io.verifiedScreen=false;
      }
    };
    const result=await f.run(jobs);
    assert.ok(blocked);
    assert.deepEqual(f.actions,[]);
    assert.equal(result.status,'paused');
    assert.equal(result.remaining.length,3);
    f.adapter.cancel();
    f.io.verifiedScreen=true;
    assert.ok(f.api.create(f.io).check(jobs[1]).ok);
  }
});

for(const phase of ['prepare','form','confirm','result'])test('原站介面中斷後不自動重送，重新選案不受舊文號鎖定 · '+phase,async()=>{
  const f=setup(),item={...row(),method:'存查'};
  Object.assign(f.io,{liveForm:true,consume:e=>e.isTrusted});
  const engine=f.api.create(f.io);
  f.hook=e=>{
    if(e.phase===phase)throw Error('模擬頁面重整');
  };
  const stopped=await engine.start([item],click());
  assert.equal(stopped.status,'stopped');
  const clicked=['confirm','result'].includes(phase);
  assert.deepEqual([...stopped.unknown],clicked?[item.docNo]:[]);
  if(!clicked)assert.match(stopped.message,/尚未按歸檔/);
  const count=()=>f.actions.filter(x=>x==='confirm').length;
  await engine.resume(click());
  assert.equal(count(),Number(clicked));
  f.hook=()=>{};
  assert.equal(engine.check(item).ok,true);
  const retried=await engine.start([item],click());
  assert.deepEqual([...retried.done],[item.docNo]);
  assert.equal(count(),Number(clicked)+1);
  assert.ok(engine.check(item).ok);
});
