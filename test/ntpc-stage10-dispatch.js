// 在 jsdom 執行 SPEED 正式腳本。背景與流程頁只用記憶體回呼，絕不連線或真的送件。
'use strict';
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const {JSDOM, VirtualConsole} = require('jsdom');
const files = ['speed-opinion.js','speed-flow.js','speed-receipt.js','speed-dispatch.js'];
const scripts = files.map(name=>readFileSync(path.join(__dirname,'../extension',name),'utf8'));
const docNo='1159900001', other=String(Number(docNo)+1);
const ext='x'.repeat(32), sender={id:ext,url:'chrome-extension://'+ext+'/background.js'};
const text='擬轉知教學研習。', saved='<li class="comment-list-item comment-type-2">'+
  '<div class="commtent-list-item-head"><div class="comment-info"><span class="dep">模擬處室</span>'+
  '<span class="author">模擬承辦</span><span class="date">116/05/11　10:33</span></div></div>'+
  '<div class="commtent-list-item-body">'+text+'</div></li>';
const grid=`<div id="tempPopWindow" class="k-window" role="dialog"><div id="attachment-grid">
  <table><thead><tr><th hidden></th><th></th><th></th><th></th><th data-field="Description"></th>
  <th data-field="FileNameDisplay"></th><th data-field="Size"></th><th data-field="AttKind"></th></tr></thead></table>
  <div class="k-grid-content"><table class="k-selectable"><tbody><tr class="k-master-row">
  <td hidden></td><td></td><td></td><td></td><td>甲檔</td><td>示例簡章.pdf</td><td>1.23MB</td>
  <td>電子來文附件</td></tr></tbody></table></div></div><a class="btn">關閉</a></div>`;

function setup(t,{count=0,resume=false,attachment=false}={}) {
  const errs=[], console=new VirtualConsole();
  console.on('jsdomError',err=>errs.push(err.message));
  const html=`<body class="editor-normal">
    <div class="noselect desktop-title">公文文號：`+docNo+`</div>
    <section class="ContentEditor"><div class="MarginLeft3for12pt" data-before="附件">`+
      (attachment?'如說明(示例簡章.pdf)':'無')+`</div></section>
    <ul class="nav-list">
      <li class="sg-btn"><a id="save"><span class="sg-btn-txt">存檔</span></a></li>
      <li class="sg-btn"><a id="open"><span class="sg-btn-txt">附件</span></a></li>
      <li class="sg-btn"><a id="co"><span class="sg-btn-txt">會辦</span></a></li>
    </ul>
    <div class="aside-mod-content"><div class="content-row-small align-left">
      <a class="k-button k-primary" id="review" role="button">陳核</a>
    </div></div>
    <div class="doc-item-info u-scrollable"><ul class="doc-sub-list dropdown-menu" style="display:none">`+
    (attachment?`<li class="doc-sub-list-item"><span class="doc-sub-list-content">
      <span class="doc-sub-list-label">來文附件</span><a download>甲檔</a></span>
      <div class="doc-sub-list-btn-list"><button class="icon-download">下載</button></div></li>`:'')+`</ul></div>
    <aside class="aside-mod comment-input active"><div class="comment-text-input">
      <div id="flow-opinion-input" class="comment-text-input-area" contenteditable="true">`+
      (resume?text:'')+`</div><div id="unit-opinion-input" class="comment-text-input-area" contenteditable="true">單位原稿</div></div></aside>
    <aside class="aside-mod comment-list active"><div class="aside-mod-content">
      <div class="comment-filter"><span class="tag comment-type-2">承辦</span></div>
      <ul class="comment-list-group">`+(resume?saved:'')+`</ul>
    </div></aside><input type="password" hidden>
  </body>`;
  const w=new JSDOM(html,{runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:console}).window;
  const doc=w.document, q=s=>doc.querySelector(s), field=q('#flow-opinion-input');
  const f={w,doc,q,field,now:Date.UTC(2027,4,11,2,33,9),events:[],checks:[],notes:[],sent:0,grid};
  w.Date.now=()=>f.now;
  if (!w.crypto.randomUUID) w.crypto.randomUUID=randomUUID;
  const css=w.getComputedStyle.bind(w);
  w.getComputedStyle=(el,pseudo)=>pseudo ? {content:JSON.stringify(el.dataset.before || '')} : css(el);
  w.HTMLElement.prototype.getClientRects=function(){
    return this.isConnected && !this.closest('[hidden],[style*="display:none"]') ? [{}] : [];
  };
  const forbidden=()=>errs.push('意外的網路、對話框、憑證或外部操作');
  w.fetch=w.open=w.alert=w.confirm=w.XMLHttpRequest.prototype.open=w.HTMLFormElement.prototype.submit=forbidden;
  Object.defineProperty(q('input'), 'value', {get:forbidden});
  q('.icon-download')?.addEventListener('click',forbidden);

  // 長計時器由測試指定觸發。短輪詢用虛擬時間執行，讓 DOM 與 Promise 先完成更新。
  const timers=new Map();
  w.setTimeout=(fn,ms)=>{
    timers.set(fn,ms);
    if (ms<1000) queueMicrotask(()=>{
      if (timers.delete(fn)){f.now+=3000;fn();}
    });
    return fn;
  };
  w.clearTimeout=fn=>timers.delete(fn);
  f.expire=ms=>{
    for (const [fn,n] of [...timers]) if (n===ms){timers.delete(fn);f.now+=n;fn();}
  };
  f.api=async msg=>{
    f.events.push(msg.type);
    if (msg.type==='GWS_START'){
      if (msg.docNo!==docNo || msg.plan.method!==f.task.plan.method || Object.hasOwn(msg,'text')) forbidden();
      f.nonce=msg.nonce;
      return {ok:true};
    }
    if(msg.type!=='GWS_END' || msg.nonce!==f.nonce) forbidden();
    return {ok:true};
  };
  w.chrome={runtime:{id:ext,sendMessage:msg=>f.api(structuredClone(msg))}};
  for(const src of scripts) w.eval(src);
  const flow=w.GW_SPEED_FLOW, dispatch=w.GW_SPEED_DISPATCH;
  const coUnits=Array.from({length:count},(_,i)=>({parent:'模擬處室'+i,unit:'測試對象'+i}));
  const plan=flow.plan({coUnits});
  f.task={byUser:true,docNo,startedAt:f.now,plan,text,resume};
  f.route={docNo,method:plan.method,action:plan.action,speed:count?'沿用系統會辦設定':'普通',
    targets:count?coUnits:[{parent:'模擬主管',unit:'測試對象'}]};
  if (!count) Object.assign(f.route,{defaultRecipient:true,nextLevel:'模擬主管'});
  f.add=markup=>doc.body.insertAdjacentHTML('beforeend',markup);
  f.changeDoc=()=>{q('.desktop-title').textContent='公文文號：'+other;};
  f.notice=()=>f.add('<div class="k-notification">'+(count?'送出會辦':'陳核')+'作業成功！</div>');
  f.saved=()=>{
    q('.comment-list-group').innerHTML=saved;
    f.add('<div class="k-window"><div class="k-window-content">確認訊息 存檔作業完成！<a>關閉</a></div></div>');
    q('.k-window a').onclick=()=>{f.events.push('關存檔');q('.k-window').remove();};
  };
  q('#save').onclick=()=>{f.events.push('存檔');f.saved();};
  q('#open').onclick=()=>{
    f.events.push('查附件');
    f.add(f.grid);
    q('#tempPopWindow a.btn').onclick=()=>{f.events.push('關附件');q('#tempPopWindow').remove();};
  };
  f.ask=(phase,patch={},source=sender)=>{
    const msg={type:'GWS_CHECK',phase,nonce:f.nonce,...patch};
    dispatch.receive(structuredClone(msg),source,response=>{
      f.checks.push([phase,response.ok]);
      if(phase==='commit' && response.ok){f.sent++;f.notice();}
    });
  };
  f.popup=()=>{
    f.ask('check');
    if (!f.checks.at(-1)?.[1]) return f.ask('stop',{reason:'changed'});
    f.ask('commit',{route:f.route});
  };
  for(const id of ['co','review']) q('#'+id).onclick=()=>{f.events.push(id);f.popup();};
  const opinion=w.GW_SPEED_OPINION;
  const snapshot=opinion.inspect(doc), existing=resume?opinion.existing(doc):null;
  assert.equal(snapshot.ok,!resume);
  field.addEventListener('input',()=>f.events.push('填入'));
  f.io={
    current:()=>q('.desktop-title').textContent.endsWith(docNo)?docNo:null,
    fill:()=>resume?{ok:existing.matches()}:opinion.fill(doc,snapshot,text,()=>f.io.current()===docNo),
    matches:value=>resume?existing.matches(true):opinion.retained(doc,snapshot,value),
    canSave:()=>resume?existing.matches():opinion.retained(doc,snapshot,text,true),
    save:()=>flow.save(doc,flow.button(doc,'存檔'),f.io.current)
  };
  f.dispatch=dispatch;
  f.run=(task=f.task)=>dispatch.run(doc,task,f.io,message=>f.notes.push(message));
  t.after(()=>{
    assert.equal(timers.size,0);
    assert.equal(q('#unit-opinion-input').textContent,'單位原稿');
    assert.deepEqual(errs,[]);
    w.close();
  });
  return f;
}

for (const [count,method] of ['陳核','順會','並會'].entries()) {
  test(method+'相容存檔後開一次流程、等候本次成功回報',async t=>{
    const f=setup(t,{count});
    const result=await f.run();
    assert.equal(result.state,'sent',result.message);
    assert.equal(result.ok,true);
    assert.ok(result.message.includes(method));
    assert.equal(f.sent,1);
    assert.deepEqual(f.events,['填入','存檔','關存檔','GWS_START',count?'co':'review','GWS_END']);
    assert.deepEqual(f.checks,[['check',true],['commit',true]]);
    assert.equal(f.dispatch.attempted(docNo),true);
    assert.equal((await f.run({...f.task})).ok,false);
    f.dispatch.begin(docNo);
    assert.equal(f.dispatch.attempted(docNo),false);
    f.ask('commit',{route:f.route});
    assert.equal(f.sent,1);
  });
}

for(const [count,method] of ['陳核','順會','並會'].entries()){
  for(const resume of [true,false])test(method+(resume?'沿用':'新稿')+'不檢查附件、歷程、速別或逐字比對',async t=>{
    const f=setup(t,{count,resume,attachment:true});
    f.task.directDraft=!resume;
    f.q('.comment-list-group').remove();
    f.q('.MarginLeft3for12pt').textContent='如說明，另有兩份附件';
    f.q('#open').remove();
    f.route.speed='原站設定';
    delete f.route.nextLevel;
    delete f.route.defaultRecipient;
    f.io.matches=()=>{throw Error('不得逐字比對');};
    const api=f.api;
    f.api=async msg=>{
      if(msg.type==='GWS_START'){
        const button=f.q(count?'#co':'#review'), next=button.cloneNode(true);
        next.onclick=button.onclick;
        button.replaceWith(next);
      }
      return api(msg);
    };
    const popup=f.popup;
    f.popup=()=>{f.field.textContent='不同的排版';popup();};
    const result=await f.run();
    assert.equal(result.state,'sent',result.message);
    assert.deepEqual(f.events,[...(resume?[]:['填入']),'GWS_START',count?'co':'review','GWS_END']);
    assert.equal(f.sent,1);
  });
}
test('相容存檔流程只看存檔成功，沒有歷程也能送出一次',async t=>{
  const f=setup(t);
  f.saved=()=>f.add('<div role="status">存檔成功</div>');
  assert.equal((await f.run()).ok,true);
  assert.equal(f.sent,1);
});

test('舊提示、存檔失敗或未回應不開流程，不能重複使用本次動作',async t=>{
  for (const failed of [true,false]){
    const f=setup(t);
    f.add('<div role="status">存檔成功</div>');
    f.saved=()=>failed?f.add('<div role="alert">存檔失敗</div>'):f.expire(12000);
    const result=await f.run();
    assert.equal(result.ok,false);
    assert.ok(result.message.includes('結果待查'));
    assert.equal((await f.run()).ok,false);
    assert.deepEqual(f.events,['填入','存檔']);
    assert.equal(f.sent,0);
  }
});

test('流程頁交回錯號、退回、空白或不同會辦人時不授權',async t=>{
  for(const [count,change] of [
    [0,r=>{r.docNo=other;}],[0,r=>{r.targets[0].unit='退回';}],
    [0,r=>{r.targets[0].unit='';}],[1,r=>{r.targets[0].unit='不同對象';}],
    [2,r=>{r.targets.reverse();}],[2,r=>{r.method='順會';}]
  ]){
    const f=setup(t,{count,resume:true});
    change(f.route);
    assert.equal((await f.run()).ok,false);
    assert.equal(f.sent,0);
    assert.deepEqual(f.checks,[['check',true],['commit',false]]);
    assert.equal(f.events.at(-1),'GWS_END');
  }
});

test('跨頁核對期間換案、欄位變動、步驟超時或流程窗關閉均不授權',async t=>{
  for(const change of [
    f=>f.changeDoc(), f=>{f.field.textContent='';}, f=>{f.now+=180000;}, f=>f.add('<div class="k-overlay"></div>')
  ]){
    const f=setup(t,{resume:true});
    f.io.hasOpinion=()=>!!f.field.textContent.trim();
    f.popup=()=>{change(f);f.ask('check');f.ask('stop',{reason:'closed'});};
    assert.equal((await f.run()).ok,false);
    assert.deepEqual(f.checks,[['check',false],['stop',false]]);
    assert.equal(f.sent,0);
  }
});

test('背景拒絕、斷線或等待彈窗逾時均不重開視窗',async t=>{
  for(const mode of ['existing','disconnect','timeout']){
    const f=setup(t,{resume:true});
    if(mode==='timeout') f.popup=()=>f.expire(180000-(f.now-f.task.startedAt));
    else f.api=async()=>{if(mode==='disconnect') throw Error(); return {ok:false,reason:'existing'};};
    assert.equal((await f.run()).ok,false);
    assert.deepEqual(f.events,mode==='timeout'?['GWS_START','review','GWS_END']:[]);
    assert.equal(f.sent,0);
  }
});

test('等候背景回應或核銷回呼時原頁離開，即使資料未變也不再開窗或傳送',async t=>{
  for(const stage of ['start','commit']){
    const f=setup(t,{resume:true});
    const leave=()=>f.w.dispatchEvent(new f.w.Event('pagehide'));
    if (stage==='start'){
      const call=f.api;
      f.api=async m=>{
        const result=await call(m);
        if(m.type==='GWS_START') leave();
        return result;
      };
    } else {
      const popup=f.popup;
      f.popup=()=>{popup();leave();};
    }
    assert.equal((await f.run()).ok,false);
    assert.equal(f.sent,0);
    assert.equal(f.events.filter(e=>e==='GWS_END').length,1);
    assert.equal(f.events.includes('review'),stage==='commit');
  }
});

test('拒絕外部分頁、錯誤識別碼及同時重複操作，流程頁核銷一次',async t=>{
  const f=setup(t,{resume:true});
  f.popup=()=>{
    f.ask('check',{}, {...sender,tab:{id:1}});
    f.ask('check',{}, {...sender,url:'https://example.org/'});
    f.ask('check',{}, {...sender,id:'其他'});
    f.ask('check',{nonce:randomUUID()});
    f.ask('commit',{route:f.route});
    f.ask('commit',{route:f.route});
  };
  const first=f.run();
  assert.equal((await f.run({...f.task})).ok,false);
  assert.equal((await first).ok,true);
  assert.deepEqual(f.checks,[['check',false],['check',false],['check',false],['check',false],
    ['commit',false],['commit',true]]);
  assert.equal(f.sent,1);
});

test('舊回報、不同流程的成功訊息、失敗、異案或無回報只算待查，禁止重送',async t=>{
  for (const notice of [
    f=>f.add('<div role="status">送出會辦作業成功</div>'),
    f=>f.add('<div role="alert">作業失敗</div>'), f=>f.changeDoc(), ()=>{}
  ]){
    const f=setup(t,{resume:true});
    f.notice();
    f.notice=()=>notice(f);
    f.io.onSent=()=>f.events.push('誤報成功');
    const result=await f.run();
    assert.equal(result.ok,false);
    assert.ok(result.message.includes('待查'));
    assert.equal(f.dispatch.attempted(docNo),true);
    assert.equal((await f.run({...f.task})).ok,false);
    assert.equal(f.sent,1);
    assert.deepEqual(f.events,['GWS_START','review','GWS_END']);
  }
});

test('舊提示、衝突、換案仍待查，殘留遮罩或其他欄位不擋成功',async t=>{
  for(const change of ['舊提示','遮罩','錯誤','先離頁','同步離頁','有密碼欄','更換文號','逾期']){
    const f=setup(t,{resume:true});
    let reported=0;
    f.io.onSent=()=>reported++;
    const success=f.notice, leave=()=>f.w.dispatchEvent(new f.w.Event('pagehide'));
    if(change==='舊提示')f.add('<div role="status" hidden>陳核作業成功</div>');
    f.notice=()=>{
      if(change==='舊提示'){f.q('[role=status]').hidden=false;return;}
      if(change==='先離頁')leave();
      success();
      if(change==='遮罩')f.add('<div class="k-overlay"></div>');
      if(change==='錯誤')f.add('<div role="alert">作業失敗</div>');
      if(change==='同步離頁')leave();
      if(change==='有密碼欄')f.q('input[type=password]').hidden=false;
      if(change==='更換文號')f.changeDoc();
      if(change==='逾期')f.now=f.task.startedAt+180000;
    };
    const result=await f.run();
    if(['遮罩','有密碼欄','錯誤','逾期'].includes(change)){
      assert.equal(result.state,'sent',change);
      assert.equal(reported,1);assert.equal(f.sent,1);continue;
    }
    assert.equal(result.ok,false,change);
    assert.match(result.message,/待查.*勿重送/);
    assert.equal(reported,0);
    assert.equal(f.events.filter(s=>s==='GWS_END').length,1);
    assert.equal((await f.run({...f.task})).ok,false);
    assert.equal(f.sent,1);
  }
});

test('會辦後原頁被遮住，同案成功立即回報，不等遮罩解除',async t=>{
  for(const change of ['同案','換文號','替換原函','遮罩未解除','目標已變','原頁離開']){
    const f=setup(t,{resume:true,count:2}), wrapper=f.doc.createElement('div');
    wrapper.className='wrapper l-a4';
    wrapper.append(...f.doc.body.childNodes);
    f.doc.body.append(wrapper);
    const current=f.io.current,success=f.notice;
    let changed=false,reported=0;
    f.io.current=()=>changed || wrapper.hasAttribute('aria-hidden')?null:current();
    f.io.onSent=()=>{reported++;};
    f.notice=()=>{
      wrapper.setAttribute('aria-hidden','true');
      f.add('<div class="k-overlay"></div>');
      success();
      if(change==='遮罩未解除')return;
      f.w.setTimeout(()=>{
        if(change==='換文號')f.changeDoc();
        if(change==='替換原函')f.q('.ContentEditor').replaceWith(f.q('.ContentEditor').cloneNode(true));
        if(change==='目標已變')changed=true;
        if(change==='原頁離開')f.w.dispatchEvent(new f.w.Event('pagehide'));
        wrapper.removeAttribute('aria-hidden');
        f.q('.k-overlay').remove();
      },100);
    };
    const result=await f.run();
    const accepted=change!=='原頁離開';
    assert.equal(result.ok,accepted,change);
    assert.equal(reported,accepted?1:0);
    assert.equal(f.sent,1);
  }
});

test('輪詢間隔內短暫出現的同案成功提示由 DOM 事件核對，結果只回報一次',async t=>{
  const f=setup(t,{resume:true,count:1}), success=f.notice;
  let reported=0;
  f.io.onSent=()=>reported++;
  f.notice=()=>queueMicrotask(()=>{
    success();
    queueMicrotask(()=>f.q('.k-notification').remove());
  });
  const result=await f.run();
  assert.equal(result.state,'sent',result.message);
  assert.equal(reported,1);
  assert.equal(f.sent,1);
});

function maskedResult(f) {
  const wrapper=f.doc.createElement('div'), current=f.io.current;
  wrapper.className='wrapper l-a4';
  wrapper.append(...f.doc.body.childNodes);
  f.doc.body.append(wrapper);
  f.io.current=()=>wrapper.hasAttribute('aria-hidden')?null:current();
  f.io.sameOutcome=id=>id===docNo && current()===id && !f.changed && !!f.q('.k-overlay');
  f.showModal=(body,close)=>{
    wrapper.setAttribute('aria-hidden','true');
    f.add('<div class="k-overlay"></div><div class="k-window"><div class="k-window-content">'+
      '確認訊息 '+body+'！<button type="button">關閉</button></div></div>');
    f.q('.k-window button').onclick=()=>{
      f.q('.k-window').remove();
      f.q('.k-overlay').remove();
      close(()=>wrapper.removeAttribute('aria-hidden'));
    };
  };
}

test('成功視窗遮住原案，以同案後備核對再回報清單，最後關閉提示。陳核、順會、並會各一次',async t=>{
  for (const count of [0,1,2]) {
    const f=setup(t,{resume:true,count});
    maskedResult(f);
    f.io.onSent=()=>{f.events.push('通知清單');};
    f.notice=()=>f.showModal(count?'送出會辦作業成功':'陳核作業成功',()=>{
      f.events.push('關成功提示');
      f.w.dispatchEvent(new f.w.Event('pagehide'));
    });
    const result=await f.run();
    assert.equal(result.state,'sent',result.message);
    assert.deepEqual(f.events,['GWS_START',count?'co':'review','通知清單','關成功提示','GWS_END']);
    assert.equal(f.sent,1);
  }
});

// 憑證步驟由測試站台自行替換畫面。擴充功能不得讀寫內容或代按任何控制項。
function signingPrompt(f,after) {
  const page=f.q('.wrapper.l-a4');
  f.notice=()=>{
    f.events.push('等待本人');
    f.add('<div class="k-window" role="dialog" id="challenge"><input type="password"><button>確定</button><button>關閉</button></div>');
    const prompt=f.q('#challenge'), field=prompt.querySelector('input');
    const touch=()=>f.events.push('誤碰憑證');
    Object.defineProperty(field,'value',{get:touch,set:touch});
    for(const name of ['click','input','change','focus'])prompt.addEventListener(name,touch,true);
    // 原頁先被隱藏，下一個畫面才補上遮罩。等待時間超出原有的 45 秒。
    page.setAttribute('aria-hidden','true');
    f.w.setTimeout(()=>{
      f.now+=50000;
      prompt.remove();
      f.events.push('加簽中');
      f.add('<div role="status" id="working">加簽處理中</div><div class="k-overlay"></div>');
      f.w.setTimeout(()=>{
        f.q('#working').remove();
        f.q('.k-overlay').remove();
        after();
      },100);
    },100);
  };
}
for(const [count,method] of ['陳核','順會','並會'].entries()){
  test(method+'核銷後被動等待本人操作與加簽，收到同案成功才通知清單並關閉一次',async t=>{
    const f=setup(t,{resume:true,count});
    maskedResult(f);
    f.io.onSent=async()=>{await Promise.resolve();f.events.push('清單收到');};
    signingPrompt(f,()=>{
      f.showModal(count?'送出會辦作業成功':'陳核作業成功',()=>{
        f.events.push('關成功提示');
        f.w.dispatchEvent(new f.w.Event('pagehide'));
      });
    });
    const result=await f.run();
    assert.equal(result.state,'sent',result.message);
    assert.equal((await f.run({...f.task})).ok,false);
    assert.deepEqual(f.events,['GWS_START',count?'co':'review','等待本人','加簽中','清單收到','關成功提示','GWS_END']);
    assert.deepEqual(f.checks,[['check',true],['commit',true]]);
    assert.equal(f.sent,1);
  });
}

test('加簽期間的取消、逾期、換案、錯誤流程或非原頁，皆不得回報成功或再次送件',async t=>{
  for(const mode of ['失敗','逾期','換案','換原函','原頁離開','錯誤流程','未核對原頁','未收到結果']){
    const f=setup(t,{resume:true});
    maskedResult(f);

    f.io.onSent=()=>f.events.push('誤報');
    signingPrompt(f,()=>{
      if(mode==='未收到結果')return;
      if(mode==='逾期')f.now+=180000; // 回報等待本身已逾時。
      if(mode==='失敗')f.add('<div role="alert">加簽失敗</div>');
      if(mode==='換案')f.changeDoc();
      if(mode==='換原函')f.q('.ContentEditor').replaceWith(f.q('.ContentEditor').cloneNode(true));
      if(mode==='原頁離開')f.w.dispatchEvent(new f.w.Event('pagehide'));
      if(mode==='未核對原頁')f.changed=true;
      f.showModal(mode==='錯誤流程'?'送出會辦作業成功':'陳核作業成功',()=>f.events.push('關本案'));
    });
    const result=await f.run();
    if(['換原函','未核對原頁','逾期','失敗'].includes(mode)){
      assert.equal(result.state,'sent');
      assert.equal(f.sent,1);
      assert.equal(f.events.filter(e=>e==='關本案').length,1);continue;
    }
    assert.equal(result.ok,false,mode);
    assert.match(result.message,/待查.*勿重送/);
    assert.equal((await f.run({...f.task,startedAt:f.now})).ok,false);
    assert.equal(f.sent,1);
    assert.deepEqual(f.events,['GWS_START','review','等待本人','加簽中','GWS_END']);
  }
});

test('核實成功後清單回報期間若彈窗或文號變動，保留已成功結果且不關錯視窗',async t=>{
  for (const mode of ['換案','另有視窗','過期','原頁已關']){
    const f=setup(t,{resume:true});
    f.notice=()=>{
      f.add('<div class="k-window">陳核作業成功！<button type="button">關閉</button></div>');
      f.q('.k-window button').onclick=()=>f.events.push('關本案');
    };
    f.io.onSent=async()=>{
      f.events.push('清單收到');
      await Promise.resolve();
      if(mode==='換案')f.changeDoc();
      if(mode==='另有視窗')f.add('<div role="dialog">其他視窗<button type=button>關閉</button></div>');
      if(mode==='過期')f.now=f.task.startedAt+180000;
      if(mode==='原頁已關')f.w.dispatchEvent(new f.w.Event('pagehide'));
    };
    assert.equal((await f.run()).state,'sent',mode);
    assert.deepEqual(f.events,['GWS_START','review','清單收到',...(['另有視窗','過期'].includes(mode)?['關本案']:[]),'GWS_END']);
    assert.equal(f.sent,1);
  }
});

test('換案不關閉，同一成功訊息也顯示在狀態列時仍只關一次',async t=>{
  for(const mode of ['遭拒','換文號','重複成功','舊視窗']){
    const f=setup(t,{resume:true});
    maskedResult(f);
    const close=()=>f.events.push('關本案');
    f.io.onSent=()=>f.events.push('已回報');
    if(mode==='舊視窗')f.add('<div class="k-notification" hidden>陳核作業成功</div>');
    f.notice=()=>{
      f.showModal('陳核作業成功',close);
      if(mode==='遭拒')f.changed=true;
      if(mode==='換文號')f.changeDoc();
      if(mode==='重複成功')f.add('<div role="status">陳核作業成功</div>');
      if(mode==='舊視窗')f.q('.k-notification').hidden=false;

    };
    const result=await f.run();
    const success=mode!=='換文號';
    assert.equal(result.ok,success,mode);
    if(!success)assert.match(result.message,/待查/);
    assert.deepEqual(f.events,['GWS_START','review',...(success?['已回報','關本案']:[]),'GWS_END']);
    assert.equal(f.sent,1);
  }
});

test('成功回條不受遮罩層數、位置及 aria-hidden 影響，只關成功窗',async t=>{
  for(const conflict of ['雙遮罩','憑證','非空','錯位','視窗隱藏']){
    const f=setup(t,{resume:true});
    maskedResult(f);
    f.io.onSent=()=>f.events.push('已回報');
    f.notice=()=>{
      f.showModal('陳核作業成功',()=>f.events.push('關成功'));
      const layer=f.q('.k-overlay'), box=f.q('.k-window');
      layer.setAttribute('aria-hidden','true');
      box.classList.add('k-window-formbox');
      if(conflict==='雙遮罩')f.add('<div class="k-overlay" aria-hidden="true"></div>');
      if(conflict==='憑證')f.add('<input type="password" aria-hidden="true">');
      if(conflict==='非空')layer.append(f.doc.createElement('button'));
      if(conflict==='錯位')layer.after(f.doc.createElement('div'));
      if(conflict==='視窗隱藏')box.setAttribute('aria-hidden','true');
    };
    const result=await f.run();
    assert.equal(result.state,'sent',conflict);
    assert.deepEqual(f.events,['GWS_START','review','已回報','關成功','GWS_END']);
    assert.equal(f.sent,1);
  }
});

test('存檔通知關閉後仍需同案，不比對原稿與歷程',async t=>{
  for(const mode of ['同案','只存檔','遭拒','換文號','改意見','換歷程','未恢復']){
    const f=setup(t);
    maskedResult(f);
    const flow=f.w.GW_SPEED_FLOW;
    f.io.save=()=>flow.save(f.doc,flow.button(f.doc,'存檔'),f.io.current,f.io.sameOutcome);
    f.saved=()=>{
      f.changed=mode==='遭拒';
      if(f.changed)queueMicrotask(()=>f.expire(12000));
      f.showModal('存檔作業完成',restore=>{
        f.events.push('關存檔');
        queueMicrotask(()=>{
          f.q('.comment-list-group').innerHTML=saved;
          if(mode==='換文號')f.changeDoc();
          if(mode==='改意見')f.field.textContent='測試修改';
          if(mode==='換歷程')f.q('.commtent-list-item-body').textContent='另一段文字';
          if(mode!=='未恢復')restore();
        });
      });
    };
    const result=mode==='只存檔'?await f.dispatch.saveOnly(f.doc,f.task,f.io,()=>{}):await f.run();
    const send=['同案','改意見','換歷程'].includes(mode);
    assert.equal(result.ok,send||mode==='只存檔',mode+' '+f.events.join(' / ')+' '+result.message);
    assert.equal(f.events.includes('關存檔'),mode!=='遭拒');
    assert.equal(f.sent,send?1:0);
    assert.equal(f.events.includes('GWS_START'),send);
  }
});

for(const [count,method] of ['陳核','順會','並會'].entries()){
  test('如文附件不開清單直接'+method+'，不要求額外確認或重新存稿',async t=>{
    const f=setup(t,{attachment:true,resume:true,count});
    f.q('.MarginLeft3for12pt').textContent='如文（示例、簡章（研習）.pdf）。';
    f.grid=grid.replace('示例簡章.pdf','示例、簡章（研習）.pdf');
    const result=await f.run();
    assert.equal(result.state,'sent',result.message);
    assert.ok(result.message.includes(method));
    assert.deepEqual(f.events,['GWS_START',count?'co':'review','GWS_END']);
    assert.equal(f.sent,1);
  });
}
test('如文括號內多列一份未附檔，仍可會辦',async t=>{
  const f=setup(t,{attachment:true,resume:true,count:1});
  f.q('.MarginLeft3for12pt').textContent='如文（示例簡章.pdf、遺漏附件.odt）。';
  const result=await f.run();
  assert.equal(result.ok,true);
  assert.equal(f.sent,1);
  assert.ok(!f.events.includes('查附件'));
});

for(const count of [0,1,2])test('送件成功先完成清單回報，再關閉會令原頁刷新的純提示 · '+count+' 位會辦',async t=>{
  const f=setup(t,{count,resume:true});
  const label=(count?'送出會辦':'陳核')+'作業成功！';
  f.io.onSent=async()=>{
    f.events.push('通知清單');
    await Promise.resolve();
    f.events.push('清單收到');
  };
  f.notice=()=>{
    f.add('<div class="k-window"><div class="k-window-content">確認訊息 '+label+'<button type="button">關閉</button></div></div>');
    f.q('.k-window button').onclick=()=>{
      f.events.push('關成功提示');
      f.q('.k-window').remove();
      f.w.dispatchEvent(new f.w.Event('pagehide'));
    };
  };
  assert.equal((await f.run()).state,'sent');
  assert.deepEqual(f.events,['GWS_START',count?'co':'review','通知清單','清單收到','關成功提示','GWS_END']);
  assert.equal(f.sent,1);
  assert.equal(f.q('.k-window'),null);
  assert.match(f.notes.at(-1),/系統回報(?:陳核|順會|並會)成功/);
});
test('成功通知已核對但關閉鍵沒有反應，保留成功結果、只按一次',async t=>{
  const f=setup(t,{resume:true});
  maskedResult(f);
  let clicks=0;
  f.notice=()=>{
    f.showModal('陳核作業成功',()=>{});
    f.q('.k-window').classList.add('k-window-formbox');
    f.q('.k-window button').onclick=()=>{clicks++;};
  };
  const result=await f.run();
  assert.equal(result.state,'sent');
  assert.match(result.message,/系統回報陳核成功.*只按「關閉」/);
  assert.equal(clicks,1);
  assert.equal(f.sent,1);
});
test('清單回報拋錯或拒絕均保留已驗證的送件結果，關閉純提示且不重送',async t=>{
  for(const fail of [()=>{throw Error('清單已關閉');},async()=>{throw Error('連線已中斷');}]){
    const f=setup(t,{resume:true});
    f.io.onSent=()=>{f.events.push('通知清單');return fail();};
    f.notice=()=>{
      f.add('<div class="k-window">陳核作業成功！<a>關閉</a></div>');
      f.q('.k-window a').onclick=()=>{f.events.push('關成功提示');f.q('.k-window').remove();};
    };
    const result=await f.run();
    assert.equal(result.ok,true);
    assert.equal(result.state,'sent');
    assert.match(result.message,/系統回報陳核成功/);
    assert.equal((await f.run({...f.task})).ok,false);
    assert.deepEqual(f.events,['GWS_START','review','通知清單','關成功提示','GWS_END']);
    assert.equal(f.sent,1);
  }
});
test('不點擊可提交或跳轉的按鈕，無關欄位不擋關閉，也不把關閉異常當成傳送失敗',async t=>{
  for(const button of ['<button type="submit">關閉</button>','<a href="https://example.invalid/">關閉</a>',
    '<button type="button" form="another">關閉</button>','<a>關閉</a><input type="text">','<a>關閉</a>']){
    const f=setup(t,{resume:true});
    let clicked=0;
    f.notice=()=>{
      f.add('<div class="k-window">陳核作業成功！'+button+'</div>');
      f.q('.k-window a,.k-window button').click=()=>{clicked++;throw Error('關閉失敗');};
    };
    assert.equal((await f.run()).state,'sent');
    assert.equal(clicked,button.startsWith('<a>關閉</a>')?1:0);
    assert.equal(f.sent,1);
  }
});

test('已授權傳送後回報較晚，不因跨過舊工作的三分鐘而誤報待查',async t=>{
  for(const count of [0,1,2]){
    const f=setup(t,{resume:true,count});
    f.now+=175000;
    const show=f.notice;
    f.notice=()=>{f.now+=6000;show();};
    const result=await f.run();
    assert.equal(result.state,'sent',result.message);
    assert.equal(f.sent,1);
  }
});

test('實機樣式：成功窗 aria-hidden、殘留遮罩與其他視窗不擋陳核、順會、並會',async t=>{
  for(const count of [0,1,2]){
    const f=setup(t,{resume:true,count});
    maskedResult(f);
    f.notice=()=>{
      f.showModal(count?'送出會辦作業成功':'陳核作業成功',restore=>{restore();f.events.push('已關閉');});
      f.q('.k-window').setAttribute('aria-hidden','true');
      f.add('<div class="k-loading-mask"></div><div role="dialog">其他視窗</div>');
    };
    assert.equal((await f.run()).state,'sent');
    assert.equal(f.events.filter(v=>v==='已關閉').length,1);
    assert.equal(f.sent,1);
  }
});
