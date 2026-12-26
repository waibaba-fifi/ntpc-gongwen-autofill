// 只模擬原清單收到簽辦回報，不連網、不開 SPEED、無送件操作。
'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {page}=require('./ntpc-clerk-page');
const script=readFileSync(join(__dirname,'../extension/odis.js'),'utf8');
const id='a'.repeat(32), docNo='1159900001';
const flush=()=>new Promise(resolve=>setImmediate(resolve));
async function fixture(t,receipt){
  const w=new JSDOM(page(),{pretendToBeVisual:true,runScripts:'outside-only',
    url:'https://doc2-4.ntpc.gov.tw/NTPC_SOD20/OD40/OD4000040_2.ASPX'}).window;
  const doc=w.document,listeners=new Set(),timers=new Map();
  t.after(()=>w.close());
  w.name='FUNC';
  w.eval(readFileSync(join(__dirname,'../extension/edition.js'),'utf8'));
  w.HTMLElement.prototype.getClientRects=function(){return this.isConnected?[{}]:[];};
  w.setTimeout=(fn,ms)=>{timers.set(fn,ms);return fn;};
  w.clearTimeout=fn=>timers.delete(fn);
  const f={reloads:0,bar:()=>doc.querySelector('#gw-ntpc-bar')?.textContent,
    success:()=>!!doc.querySelector('#gw-ntpc-bar.gw-sent'),
    late:(s,m)=>{for(const listener of listeners)listener({type:'GWL_RECEIPT',ok:true,docNo,method:m},s,()=>{});},
    expire:ms=>{for(const [fn,delay] of timers)if(delay<=ms){timers.delete(fn);fn();}},
    send:(result,fields={})=>{
      let response;
      for(const listener of listeners)listener({type:'GWL_STATUS',nonce:'demo',result,...fields},{id},r=>{response=r.ok;});
      return response;
    }};
  w.chrome={runtime:{id,onMessage:{addListener:fn=>listeners.add(fn),removeListener:fn=>listeners.delete(fn)},
    sendMessage:async m=>{assert.equal(m.type,'GWL_RECHECK');return receipt;} }};
  w.GW_NTPC_MENU={mount:(_d,_wrap,item,current,follow)=>{
    f.begin=()=>follow('demo',w.Date.now(),item.docNo,'陳核',current);
    f.remove=()=>item.tr.remove();
  }};
  if(!receipt){
    doc.body.insertAdjacentHTML('beforeend','<form id="aspnetForm"><a class="mainlink" target="FUNC" href="?strFUN_ITEM_ID=test&amp;strFun_Name=test">&gt;待辦理區</a></form>');
    doc.querySelector('a.mainlink').addEventListener('click',e=>{e.preventDefault();f.reloads++;});
  }
  w.eval(script);
  await flush();
  return f;
}
for(const moved of [false,true])test('正式成功僅在原列仍在時刷新，成功文字留存 · '+moved,async t=>{
  const f=await fixture(t);
  f.begin();
  if(moved)f.remove();
  assert.equal(f.send('sent'),true);
  assert.equal(f.send('stopped'),undefined);
  f.expire(180000);
  assert.match(f.bar(),/1159900001 系統回報陳核成功/);
  assert.ok(f.success());
  assert.equal(f.reloads,moved?0:1);
});
test('原站連結尚未建立也可取回成功回報，清單仍有該案不作重送',async t=>{
  const f=await fixture(t,{ok:true,docNo,method:'並會'});
  f.expire(180000);
  assert.match(f.bar(),/系統回報並會成功.*仍列在承辦清單.*勿重送/);
  assert.ok(f.success());
  assert.equal(f.reloads,0);
});
test('清單早於成功通知重載，遲到的結果只能顯示、不重整不傳送',async t=>{
  const f=await fixture(t);
  f.late({id,tab:{id:2}},'陳核');
  assert.equal(f.success(),false);
  f.late({id},'陳核');
  assert.ok(f.success());
  assert.match(f.bar(),/系統回報陳核成功/);
  assert.equal(f.reloads,0);
});
test('清單只顯示核可的停止階段，任意字串及帶原因的成功回報均被拒絕',async t=>{
  const f=await fixture(t);
  f.begin();
  assert.equal(f.send('sent',{reason:'history'}),undefined);
  for(const reason of ['原文','__proto__',null,['entry']])assert.equal(f.send('stopped',{reason}),undefined);
  for(const reason of ['files','history','returnDates','returnOwner'])assert.equal(f.send('stopped',{reason}),undefined);
  assert.equal(f.send('stopped',{reason:'route'}),true);
  assert.match(f.bar(),/流程.*本次未按送出/);
  assert.equal(f.reloads,0);
});
test('流程停止與長時間未回報有不同提示，均不刷新或重送',async t=>{
  const f=await fixture(t);
  f.begin();
  assert.equal(f.send('stopped'),true);
  f.expire(180000);
  assert.match(f.bar(),/流程已停止.*若已送出/);
  assert.equal(f.success(),false);
  f.begin();
  f.expire(180000);
  assert.match(f.bar(),/未收到陳核結果.*勿重送/);
  assert.equal(f.success(),false);
  assert.equal(f.send('sent'),undefined);
  assert.equal(f.reloads,0);
});
