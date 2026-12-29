// 離線 Chrome：真實點擊及背景派件，SPEED 以虛構分頁回傳領案和送件結果。
'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {page}=require('./ntpc-clerk-page');
const manifest=require('../extension/manifest.json');
const manager=manifest.content_scripts[0].matches[2];
const origin=new URL(manager).origin;
const shell=origin+'/ntpc_sod20/OdMainFrame.aspx';
const editor=origin+'/SPEED30/SUPERDESK/SUPERDESK/Editor';
const id='a'.repeat(32);
const numbers=['1159900001','1159900002','1159900003'];
const read=file=>fs.readFileSync(path.join(__dirname,'../extension',file),'utf8');

async function fixture(t,role,width){
  const browser=await chromium.launch({channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const ctx=await browser.newContext({offline:true,serviceWorkers:'block',viewport:{width,height:640}});
  const top=await ctx.newPage(), errors=[], events={}, calls=[], claims=[];
  top.on('pageerror',e=>errors.push(e.message));
  const event=name=>({addListener(fn){events[name]=fn;},removeListener(fn){if(events[name]===fn)delete events[name];}});
  let list,source,child=null,html,nonce,offset=0;
  const bg=vm.createContext({URL,setTimeout,clearTimeout,Date:{now:()=>Date.now()+offset},chrome:{runtime:{id},tabs:{
    onRemoved:event('removed'),onUpdated:event('updated'),onCreated:event('created'),
    query:async()=>child?[child.tab]:[],
    sendMessage:async(tab,m)=>{
      if(tab===1){
        if(m.type==='GWL_PROBE')nonce=m.nonce;
        return {ok:true};
      }
      return list.evaluate(m=>window.reply(m),m);
    }
  }}});
  vm.runInContext(read('ntpc-launch.js'),bg);
  const handle=(m,s)=>bg.GW_NTPC_LAUNCH.handle(m,s);
  await top.exposeFunction('requestFromList',async m=>{
    if(m.type==='GWA_PEEK')return {ok:true,docNo:m.docNo,subject:m.subject,note:'承辦擬辦\n示範擬辦。\n會辦意見\n敬悉。'};
    const reply=await handle(m,source);
    if(m.type==='GWL_REVIEW' && reply.ok){
      // 背景回覆前，整列按鈕已被網站重建。
      await list.evaluate(no=>{
        const old=[...document.querySelectorAll('tbody a')].find(a=>a.textContent===no);
        const link=old.cloneNode(true);
        link.onclick=()=>openLetter(no);
        old.replaceWith(link);
      },m.docNo);
    }
    if(m.type==='GWL_REVIEW' && calls.length && reply.ok)reply.startedAt+=(m.reviewAction==='陳核'?-50:50);
    return reply;
  });
  await top.exposeFunction('openLetter',async docNo=>{
    calls.push(docNo);
    assert.equal(child,null,'前件尚未關窗');
    const tab={id:1,url:editor,openerTabId:3,status:'complete'};
    child={tab,frameId:0,id,origin,url:editor,documentId:randomUUID()};
    // SPEED 開窗後，原清單可能只重畫該列，下一次領案要使用新列。
    await list.evaluate(no=>{
      const link=[...document.querySelectorAll('tbody a')].find(a=>a.textContent===no);
      const row=link.closest('tr'), next=row.cloneNode(true);
      next.querySelectorAll('.gw-btns,.gw-ntpc-review-notes').forEach(el=>el.remove());
      row.replaceWith(next);
    },docNo);
    events.created(tab);
    events.updated(tab.id,{status:'complete'},tab);
    await new Promise(r=>setImmediate(r));
    const task=await handle({type:'GWL_CLAIM',docNo,sameOpener:true},child);
    claims.push(task);
  });
  await ctx.route('**/*',route=>{
    const url=route.request().url();
    const body=url===manager?html:url===shell?'<!doctype html><frameset rows="*"><frame id="FUNC" name="FUNC" src="'+manager+'"></frameset>':null;
    return body?route.fulfill({body,contentType:'text/html;charset=utf-8'}):route.abort();
  });
  async function load(rows,reset=false,hidden=false){
    const model=page(role);
    const row=model.match(/<tbody>(.+)<\/tbody>/)[1];
    html='<!doctype html><meta charset="utf-8"><style>body{margin:0}</style>'+model.replace(row,
      rows.map(no=>row.replace(numbers[0],no).replace('demo_',no+'_')).join(''));
    if(!list){await top.goto(shell);list=top.frame('FUNC');}
    else await list.goto(manager);
    source={tab:{id:3,url:shell},frameId:7+calls.length,documentId:randomUUID(),url:manager,origin,id};
    await list.evaluate(({id,reset,offset,hidden})=>{
      if(hidden)Object.defineProperty(document,"hidden",{value:true});
      const now=Date.now;
      window.timeOffset=offset;
      Date.now=()=>now()+window.timeOffset;
      if(reset){
        const tab=document.querySelector('#tblHead input'),other=tab.cloneNode(true);
        other.id='ctl00_MainPlace_bbtnHeadWaitAuditArea';
        other.value='待審核(0)';
        tab.className='glossyButton';
        tab.before(other);
        const body=document.querySelector('tbody'),rows=[...body.rows];
        body.replaceChildren();
        tab.onclick=()=>{
          other.className='glossyButton';
          tab.className='glossyButtonHover';
          body.replaceChildren(...rows);
          window.returns=(window.returns||0)+1;
        };
        window.mockRows=rows;
      }
      const attach=Element.prototype.attachShadow;
      Element.prototype.attachShadow=function(o){
        return attach.call(this,['gw-ntpc-review-batch','gw-ntpc-review-notes'].includes(this.className)?{mode:'open'}:o);
      };
      const listeners=new Set();
      window.reply=m=>new Promise(resolve=>{
        for(const fn of listeners)fn(m,{id},resolve);
        resolve(null);
      });
      window.chrome={runtime:{id,sendMessage:m=>requestFromList(m),getManifest:()=>({}),
        onMessage:{addListener:l=>listeners.add(l),removeListener:l=>listeners.delete(l)}},
        storage:{local:{get:async(keys,cb)=>{cb?.({});return {}; }},onChanged:{addListener(){},removeListener(){}}}};
      for(const tr of window.mockRows||document.querySelectorAll('tbody tr')){
        const a=tr.querySelector('a');
        a.onclick=()=>openLetter(a.textContent);
      }
    },{id,reset,offset,hidden});
    for(const f of manifest.content_scripts[0].js)await list.addScriptTag({content:read(f)});
  }
  await load(numbers);
  const root=list.locator('.gw-ntpc-review-batch');
  const press=name=>root.getByRole('button',{name,exact:true}).click({timeout:3000});
  const bar=list.locator('#gw-ntpc-bar');
  async function select(action,all=false){
    await list.locator('.gw-ntpc-review-notes').filter({hasText:'示範擬辦'}).nth(2).waitFor({timeout:5000});
    if(role==='SubPreFlowArea')assert.equal(await root.getByRole('button',{name:'批次陳核'}).count(),0);
    await press('批次'+action);
    const dialog=root.getByRole('dialog');
    assert.equal(await dialog.getByRole('checkbox',{checked:true}).count(),0);
    assert.ok(await dialog.getByRole('button',{name:/確認/}).isDisabled());
    assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().bottom<=innerHeight));
    assert.equal(await dialog.getByText(/示範擬辦/).count(),3);
    await press('全選');
    assert.equal(await dialog.getByRole('checkbox',{checked:true}).count(),3);
    if(all)return press('確認'+action+'（3 件）');
    await press('取消全選');
    await dialog.getByRole('checkbox').nth(0).check();
    await dialog.getByRole('checkbox').nth(2).check();
    assert.deepEqual(calls,[]);
    await press('確認'+action+'（2 件）');
  }
  async function claim(i,action,expected=numbers[i*2]){
    const end=Date.now()+5500;
    while(claims.length<i+1 && Date.now()<end)await new Promise(r=>setTimeout(r,40));
    const result=claims[i];
    assert.deepEqual([result?.docNo,result?.role,result?.reviewAction,result?.text,result?.autoSend],
      [expected,role,action,role==='SubPreFlowArea'?'敬悉。':'如擬。',true],JSON.stringify([calls,errors,await bar.textContent()]));
  }
  async function respond(result='sent'){
    const r=await handle({type:'GWL_RESULT',docNo:calls.at(-1),result,nonce},child);
    assert.equal(r.ok,true);
  }
  const close=()=>{child=null;};
  async function elapse(ms){
    offset+=ms;
    await list.evaluate(value=>{ window.timeOffset=value; },offset);
  }
  return {load,select,claim,respond,close,calls,errors,press,bar,root,list,claims,elapse};
}

for(const [role,action,width] of [['WaitAuditArea','陳核',1180],['WaitAuditArea','決行',1150],['SubPreFlowArea','決行',360]]){
  test('主管批次跨重載和三分鐘，成功後關窗才續辦 · '+role+action,async t=>{
    const f=await fixture(t,role,width);
    await f.select(action);
    await f.claim(0,action);
    await f.elapse(150000);
    await f.load(numbers.slice(1).reverse(),role==='SubPreFlowArea');
    if(action==='決行')await f.list.evaluate(()=>Object.defineProperty(document,'hidden',{value:true}));
    await f.respond();
    await f.bar.filter({hasText:'關窗'}).waitFor({timeout:3000});
    assert.deepEqual(f.calls,[numbers[0]]);
    await f.elapse(45000);
    f.close();
    await f.claim(1,action);
    assert.ok(f.claims[1].startedAt-f.claims[0].startedAt>=195000);
    assert.equal(f.claims[1].clickedAt,f.claims[0].clickedAt);
    if(role==='SubPreFlowArea')assert.equal(await f.list.evaluate(()=>window.returns),1);
    await f.elapse(150000);
    await f.respond();
    f.close();
    await f.bar.filter({hasText:'批次'+action+'成功，共 2 件'}).waitFor({timeout:3500});
    await f.load([numbers[1]]);
    await f.bar.filter({hasText:'批次'+action+'成功，共 2 件'}).waitFor({timeout:3000});
    assert.deepEqual(f.calls,[numbers[0],numbers[2]]);
    assert.deepEqual(f.errors,[]);
  });
}
for(const action of ['陳核','決行'])test('主管背景清單每次關窗後重建，連續三件 · '+action,async t=>{
  const f=await fixture(t,'WaitAuditArea',1100);
  await f.select(action,true);
  for(const [i,no] of numbers.entries()){
    await f.claim(i,action,no);
    await f.respond();
    f.close();
    await f.load(numbers.slice(i+1).reverse(),false,true);
  }
  await f.bar.filter({hasText:'批次'+action+'成功，共 3 件'}).waitFor({timeout:3500});
  assert.deepEqual(f.calls,numbers);
  assert.deepEqual(f.errors,[]);
});

for(const stop of [true,false])test('主管批次只處理第一件 · '+(stop?'停止後續':'未見成功'),async t=>{
  const f=await fixture(t,'WaitAuditArea',960);
  await f.select('決行');
  await f.claim(0,'決行');
  if(stop)await f.press('停止後續');
  await f.respond(stop?'sent':'stopped');
  f.close();
  await f.bar.filter({hasText:stop?'已停止後續案件':'結果待查'}).waitFor({timeout:3500});
  assert.deepEqual(f.calls,[numbers[0]]);
  assert.deepEqual(f.errors,[]);
});
