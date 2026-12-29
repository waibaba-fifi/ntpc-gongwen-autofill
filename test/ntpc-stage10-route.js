// 只載入本機程式和虛構的 JSDOM 表單。時間、跨頁授權和提交均由測試替身處理。
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {JSDOM} = require('jsdom');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const scripts = ['speed-flow','ntpc-co','ntpc-route'].map(name =>
  readFileSync(path.join(__dirname,'../extension',name + '.js'),'utf8'));
const host = 'https://doc2-4.ntpc.gov.tw';
const review = host + '/NTPC_SOD20/ODCM/ODCMSETDECISPEED.aspx';
const co = host + '/NTPC_SOD20/ODCM/ODCMPRESETFLOW.aspx';
const no = '1159900001', other = String(Number(no) + 1);
const reviewUrl = review + '?ACT_DATA=' + encodeURIComponent('demo@' + no + '@demo');
const coUrl = co + '?CNO_CODE=' + no;
const p = 'ctl00_SubPlace_', group = 'ctl00$SubPlace$';
const d1 = '示範甲處', d2 = '示範乙處', a = '虛構甲', b = '虛構乙';
const display = (n,s) => 'zz' + String(n).padStart(4,'0') + '_' + s;
const ma = display(1,a), mb = display(2,b), duplicate = display(3,b);
const first = {parent:d1,unit:a}, second = {parent:d2,unit:b};
const heading = '示範主管（虛構甲）';
const modes = [['rdoGeneral','普通'],['rdoSpeed','速'],['rdoSteepest','最速']];
const radio = (name,id,label,selected) => `<input type="radio" name="${group}${name}" id="${p}${id}"
  value="${id}" ${selected ? 'checked' : ''}><label for="${p}${id}">${label}</label>`;
const reviewForm = speed => `<title>請選擇陳核速別</title><form id="aspnetForm">
  <span id="${p}clblFlow">陳核速別</span>
  ${modes.map(([id,label])=>radio('Speed',id,label,label===speed)).join('')}
  <span id="${p}clblDeciFlow">陳核流程</span>
  <select id="${p}drpDeciFlowName_drpCodeName">
    <option value="other">示範主管（虛構乙）</option><option selected value="chosen">${heading}</option>
  </select><span id="${p}clblDeciFlowName">${heading}</span>
  <input type="submit" id="${p}bbtnSure" value="確定">
  <input type="submit" id="${p}bbtnOther" value="確定">
</form>`;
const coForm = `<title>會辦</title><form id="aspnetForm">
  <input type="submit" id="${p}bbtnPreFlow" value="預設流程">
  <input type="submit" id="${p}bbtnHeadBetweenUnit" value="內會">
  <input type="submit" id="${p}bbtnSendFlow" value="送出會辦">
  ${radio('Flow','rdoFlow','順會',false)}${radio('Flow','rdoSub','並會',false)}
  <select id="${p}cdrpDept_drpCodeName"><option>${d1}</option><option>${d2}</option></select>
  <select multiple id="${p}dlReadUsr_LeftListBox"></select>
  <table id="dlReadUsr_middle_button"><tbody><tr><td>
    <a id="forward"><img src="icons/icon-fwd.gif"></a>
  </td></tr></tbody></table>
  <select multiple id="${p}dlReadUsr_RightListBox"></select>
</form>`;

// 模擬只核發一次的步驟授權。跨頁保留序號及右移過的選項，不保留 DOM。
function broker(targets=[]) {
  return {targets,now:100000,startedAt:100000,sequence:0,prior:[],steps:[],claims:[],aborts:[],spent:false};
}

function setup(t,state=broker(),settings={}) {
  const isCo = state.targets.length > 0;
  const url = settings.url || (isCo ? coUrl : reviewUrl);
  const w = new JSDOM(isCo ? coForm : reviewForm(settings.speed || '普通'),
    {url,runScripts:'outside-only',pretendToBeVisual:true}).window;
  t.after(()=>w.close());
  const doc = w.document, get = id => doc.getElementById(p+id);
  w.HTMLElement.prototype.getClientRects = function () { return this.closest('[hidden]') ? [] : [{}]; };
  const opener = doc.implementation.createHTMLDocument();
  opener.body.innerHTML = '<div class="noselect desktop-title">公文文號：' + no + '</div>';
  w.opener = {document:opener,closed:false,
    location:new URL(host+'/SPEED30/SUPERDESK/SUPERDESK/Editor')};
  w.Date.now = () => state.now;
  for (const code of scripts) w.eval(code);
  const route = w.GW_NTPC_ROUTE, plan = w.GW_SPEED_FLOW.plan({coUnits:state.targets});
  const f = {w,doc,get,state,route,plan,clicks:[],submits:[],waits:0,
    list:get('drpDeciFlowName_drpCodeName'),label:get('clblDeciFlowName'),dept:get('cdrpDept_drpCodeName'),
    left:get('dlReadUsr_LeftListBox'),right:get('dlReadUsr_RightListBox')};
  f.hide = () => {
    Object.defineProperty(doc,'hidden',{value:true,configurable:true});
    w.dispatchEvent(new w.Event('pagehide'));
  };
  f.load = (select,...labels) => select.replaceChildren(...labels.map(s => new w.Option(s)));
  if (isCo) {
    f.load(f.left,ma);
    doc.getElementById('forward').addEventListener('click',() => {
      for (const option of [...f.left.selectedOptions]) f.right.append(option);
    });
  }
  doc.addEventListener('click',e => {
    const key = e.target.id.replace(p,'');
    f.clicks.push(key);
    if (e.target.type==='submit') {
      e.preventDefault();
      f.submits.push(key);
    }
  });
  doc.addEventListener('submit',e => {e.preventDefault(); f.submits.push('unexpected');});
  w.confirm = () => { f.clicks.push('unexpected'); return false; };
  w.setTimeout = (next,ms) => {
    assert.ok(++f.waits <= 1801 * 2,'流程未停止');
    state.now += ms;
    f.tick?.();
    queueMicrotask(next);
  };
  f.api = {id:'local-test',async sendMessage(m) {
    if (m.type==='GWS_CLAIM') {
      state.claims.push(m);
      if (state.spent || !m.sameOpener) return {ok:false};
      return {ok:true,nonce:'local',docNo:no,sequence:state.sequence,startedAt:state.startedAt,
        plan,prior:state.prior.slice(),...f.claim};
    }
    assert.equal(m.sequence,state.sequence);
    assert.equal(m.nonce,'local');
    if (m.type==='GWS_ABORT') {
      state.aborts.push(m.reason);
      return {ok:false};
    }
    assert.equal(m.type,'GWS_STEP');
    assert.equal(m.index,state.prior.length);
    assert.equal(state.spent,false);
    state.steps.push(m);
    const override = f.beforeReply?.(m);
    if (override) return override;
    if (m.phase==='reuse') state.prior.push(...m.choices);
    if (m.phase==='move') state.prior.push(m.choice);
    if (m.phase==='ready') state.spent = true;
    return {ok:true,sequence:++state.sequence,...(f.claim?.trialOnly===true?{trialOnly:true}:{})};
  }};
  f.run = () => route.run(w,f.api,w.GW_NTPC_CO);
  return f;
}

test('試跑會走完選人及模式，停在陳核確定或送出會辦之前，不關視窗',async t=>{
  for (const [targets,method,clicks] of [
    [[], '陳核', []], [[first],'順會',['forward','rdoFlow']],
    [[first,second],'並會',['forward','forward','rdoSub']]
  ]) {
    const f=setup(t,broker(targets));
    f.claim={trialOnly:true};
    f.dept?.addEventListener('change',()=>f.load(f.left,mb));
    await f.run();
    assert.equal(f.state.claims[0].acceptsTrial,true);
    assert.ok(f.state.steps.every(s=>s.trialOnly===true));
    assert.equal(f.state.steps.at(-1).phase,'ready');
    assert.equal(f.state.steps.at(-1).route.method,method);
    assert.deepEqual(f.state.prior,[ma,mb].slice(0,targets.length));
    assert.deepEqual(f.state.aborts,[]);
    assert.deepEqual(f.clicks,clicks);
    assert.deepEqual(f.submits,[]);
    assert.equal(f.w.document,f.doc);
  }
});

test('試跑及正式頁面的授權不可混用，回覆僅 ok 或旗標變更都不送出',async t=>{
  for (const targets of [[],[first]]) {
    for(const [claim,reply] of [[{trialOnly:true},{}],[{trialOnly:true},{trialOnly:false}],[{},{trialOnly:true}],[{trialOnly:'true'},{}]]) {
      const f=setup(t,broker(targets));
      f.claim=claim;
      f.beforeReply=m=>m.phase==='ready'?{ok:true,sequence:m.sequence+1,...reply}:undefined;
      await f.run();
      assert.deepEqual(f.submits,[]);
      if(claim.trialOnly==='true') assert.deepEqual(f.state.steps,[]);
      else assert.equal(f.state.steps.at(-1).phase,'ready');
    }
  }
});

test('只接受指定網域、路徑、唯一 ACT_DATA 分段文號或完整 CNO_CODE',t => {
  const {identify} = setup(t).route;
  assert.equal(identify(reviewUrl).docNo,no);
  assert.equal(identify(review+'?ACT_DATA=@'+no+'@').review,true);
  assert.equal(identify(coUrl).review,false);
  assert.equal(identify(coUrl).docNo,no);
  assert.equal(identify(coUrl+'#step').docNo,no);
  for (const u of [
    review+'?ACT_DATA='+no,review+'?ACT_DATA=@'+no+'@'+other+'@',reviewUrl+'&ACT_DATA=@'+no+'@',
    review+'?ACT_DATA=@'+no+'1@',review+'?CNO_CODE='+no,coUrl+'&CNO_CODE='+no,coUrl+'0',
    reviewUrl+'&CNO_CODE='+other,coUrl+'&ACT_DATA=@'+other+'@',
    coUrl.replace('https:','http:'),coUrl.replace(host,'https://example.invalid'),
    coUrl.replace('ODCMPRESETFLOW','OTHER'),co+'?ACT_DATA=@'+no+'@','無效網址'
  ]) assert.equal(identify(u),null);
});

test('陳核使用網站勾選的速別及預設下一關，不選第一列，不另彈出確認，也不重送',async t => {
  for (const [,speed] of modes) {
    const f = setup(t,broker(),{speed});
    await f.run();
    await f.run();
    assert.deepEqual(f.clicks,['bbtnSure']);
    assert.equal(f.state.steps.length,1);
    assert.deepEqual(structuredClone(f.state.steps[0].route),{
      docNo:no,action:'陳核',method:'陳核',speed,targets:[{unit:a,parent:'示範主管'}],
      defaultRecipient:true,nextLevel:'示範主管'
    });
  }
});

test('陳核沿用目前選擇，沒有括號、重複標籤或固定三個速別也能送出一次',async t=>{
  for(const change of [
    f=>{f.list.options[1].text='教務處主任';f.label.remove();},
    f=>{f.list.options[1].defaultSelected=false;f.list.selectedIndex=1;},
    f=>{f.list.append(new f.w.Option(heading));f.get('clblDeciFlow').remove();},
    f=>{f.get('rdoSpeed').checked=true;f.get('rdoGeneral').remove();},
    f=>{f.doc.querySelectorAll('input[type=radio]').forEach(e=>e.remove());}
  ]){
    const f=setup(t,broker());change(f);
    const index=f.list.selectedIndex;
    await f.run();
    assert.deepEqual(f.clicks,['bbtnSure']);
    assert.equal(f.list.selectedIndex,index);
  }
});
test('陳核缺少接收對象、動作不同或確定鍵無法辨識時不傳送',t=>{
  for(const mutate of [
    f=>f.list.options[1].disabled=true, f=>f.list.selectedIndex=-1,
    f=>f.list.options[1].text='請選擇（未指定）', f=>f.list.options[1].text='退回',
    f=>f.get('bbtnSure').value='取消', f=>f.get('bbtnSure').after(f.get('bbtnSure').cloneNode()),
    f=>f.get('bbtnSure').setAttribute('form','other'), f=>f.list.setAttribute('form','other')
  ]){
    const f=setup(t);mutate(f);
    assert.equal(f.route.inspectReview(f.doc),null);
  }
});

test('授權期間同值重建確定按鈕，僅點新按鈕一次',async t=>{
  const f=setup(t);
  f.beforeReply=()=>f.get('bbtnSure').replaceWith(f.get('bbtnSure').cloneNode());
  await f.run();
  assert.deepEqual(f.clicks,['bbtnSure']);
  assert.deepEqual(f.state.aborts,[]);
});

test('流程視窗授權前後短暫遮罩消失後只送一次',async t=>{
  for(const late of [true,false]){
    const f=setup(t);
    const show=()=>{f.doc.body.insertAdjacentHTML('beforeend','<div class="k-overlay"></div>');};
    if(late)f.beforeReply=show;else show();
    f.tick=()=>f.doc.querySelector('.k-overlay')?.remove();
    await f.run();
    assert.deepEqual(f.clicks,['bbtnSure']);
    assert.deepEqual(f.state.aborts,[]);
    assert.equal(f.state.steps.length,1);
  }
});
test('等待陳核授權時切換人員、速別、文號或有對話框就停止',async t => {
  for (const mutate of [
    f=>f.label.textContent=f.list.options[1].text='示範主管（虛構乙）',
    f=>f.list.options[0].selected=true, f=>f.get('rdoSpeed').checked=true,
    f=>f.get('rdoGeneral').value='changed',
    f=>f.w.history.replaceState(null,'',reviewUrl.replace(no,other)),
    f=>f.doc.body.insertAdjacentHTML('beforeend','<dialog open></dialog>'),f=>f.api.id=''
  ]) {
    const f = setup(t);
    f.beforeReply = () => {mutate(f);};
    await f.run();
    assert.deepEqual(f.clicks,[]);
    assert.deepEqual(f.state.aborts,['changed']);
  }
});

test('無授權、舊來源、異案、模式錯誤、拒絕、序號及通訊錯誤都不送出',async t => {
  for (const mutate of [
    f=>f.w.opener.closed=true, f=>f.w.opener.document.body.textContent='',
    f=>f.w.opener.document.querySelector('div').textContent='公文文號：'+other,
    f=>f.claim={ok:false}, f=>f.claim={docNo:other}, f=>f.claim={plan:{method:'順會'}},
    f=>f.beforeReply=()=>({ok:false}), f=>f.beforeReply=()=>({ok:true,sequence:0}),
    f=>f.beforeReply=()=>{throw new Error('測試通訊中斷');}
  ]) {
    const f = setup(t);
    mutate(f);
    await f.run().catch(err=>assert.equal(err.message,'測試通訊中斷'));
    assert.deepEqual(f.clicks,[]);
    assert.ok(f.state.steps.length<=1);
  }
});

test('剛好滿三分鐘、等待中逾期與已離頁不得動作',async t => {
  for (const mutate of [
    f=>f.state.now += 180000,
    f=>f.beforeReply=()=>{f.state.now += 180000;},

    f=>f.beforeReply=()=>{f.hide();}
  ]) {
    const f = setup(t);
    mutate(f);
    await f.run();
    assert.deepEqual(f.clicks,[]);
  }
  const f = setup(t);
  f.state.now += 179899; // 加上最後兩次核對的間隔，距離逾時仍剩一毫秒。
  await f.run();
  assert.deepEqual(f.submits,['bbtnSure']);
});

test('速別窗等待中校時一毫秒仍接續',async t=>{
  const f=setup(t);
  f.beforeReply=()=>{f.state.now--;};
  await f.run();
  assert.deepEqual(f.submits,['bbtnSure']);
});
test('初次開窗暫時未就緒只重查 CLAIM，沿用本案時效且不重送 STEP',async t=>{
  for(const transient of [2,15,100,201]) {
    const f=setup(t), send=f.api.sendMessage;
    let claims=0,steps=0;
    f.api.sendMessage=async m=>{
      if(m.type==='GWS_CLAIM' && ++claims<=transient) return {ok:false,retryClaim:true};
      if(m.type==='GWS_STEP') {steps++;return {ok:false,retryClaim:true};}
      return send(m);
    };
    await f.run();
    assert.equal(claims,transient+1);
    assert.equal(steps,1);
    assert.deepEqual(f.clicks,[]);
  }
});

test('同案新視窗遇到 pendingUrl 的拒絕回覆，只在重新核對成功後才可接續',async t=>{
  for(const loading of [2,12,31]) {
    const f=setup(t), send=f.api.sendMessage;
    let claims=0;
    f.claim={trialOnly:true};
    f.api.sendMessage=async m=>{
      if(m.type==='GWS_CLAIM' && ++claims<=loading) return {ok:false};
      return send(m);
    };
    await f.run();
    assert.equal(claims,loading+1);
    assert.deepEqual(f.state.steps.map(s=>s.phase),['ready']);
    assert.deepEqual(f.clicks,[]);
  }
});

test('送出授權前兩次核對，同值按鈕重建可繼續，會辦方式或右欄代碼變動就停止',async t=>{
  for(const key of ['submit','mode','right']) {
    const f=setup(t,broker(key==='submit'?[]:[first]));
    f.tick=()=>{
      if(key==='submit') f.get('bbtnSure').replaceWith(f.get('bbtnSure').cloneNode());
      else if(f.waits===4 && f.get('rdoFlow').checked) {
        if(key==='mode') f.get('rdoSub').checked=true;
        else f.right.options[0].value+='x';
      }
    };
    await f.run();
    if(key==='submit'){
      assert.equal(f.state.steps.filter(s=>s.phase==='ready').length,1);
      assert.deepEqual(f.state.aborts,[]);
      assert.equal(f.clicks.filter(x=>x==='bbtnSure').length,1);
      continue;
    }
    assert.ok(!f.state.steps.some(s=>s.phase==='ready'));
    assert.deepEqual(f.state.aborts,['changed']);
    assert.deepEqual(f.submits,[]);
  }
});

test('順會核對右側人員、順會模式及原件，只觸發指定送出會辦一次',async t => {
  const f = setup(t,broker([first]));
  await f.run();
  await f.run();
  assert.deepEqual(f.state.steps.map(s=>s.phase),['person','move','mode','ready']);
  assert.deepEqual(f.state.prior,[ma]);
  assert.deepEqual(f.clicks,['forward','rdoFlow','bbtnSendFlow']);
  assert.equal(f.state.steps.at(-1).route.method,'順會');
});

test('並會依序切換兩處室。等動態名單載完才可選人，舊處室同名者不得加入',async t => {
  const f = setup(t,broker([first,second]));
  f.load(f.left,ma,duplicate);
  let waiting = 0;
  f.dept.addEventListener('change',()=>{waiting=1;});
  f.tick = () => {
    if (waiting && ++waiting===4) f.load(f.left,mb);
  };
  await f.run();
  assert.deepEqual(f.state.prior,[ma,mb]);
  assert.deepEqual(f.state.steps.map(s=>s.phase),['person','move','department','person','move','mode','ready']);
  assert.deepEqual(f.clicks,['forward','forward','rdoSub','bbtnSendFlow']);
  assert.equal(f.state.steps.at(-1).route.method,'並會');
});

test('會辦跨頁時沿用同案的序號與已核對完整帳號，不重複右移',async t => {
  const state = broker([first,second]);
  const f = setup(t,state);
  f.dept.addEventListener('change',f.hide);
  await f.run();
  assert.deepEqual(state.prior,[ma]);
  assert.deepEqual(f.clicks,['forward']);
  assert.deepEqual(state.aborts,[]);
  const next = setup(t,state);
  next.dept.options[1].selected = true;
  next.load(next.left,mb);
  next.load(next.right,ma);
  await next.run();
  assert.deepEqual(state.prior,[ma,mb]);
  assert.deepEqual(next.clicks,['forward','rdoSub','bbtnSendFlow']);
  assert.deepEqual(state.steps.map(m=>m.sequence),[0,1,2,3,4,5,6]);
});

test('原站已選名單符合本次指定對象，順會與並會都不重選，試跑維持不送出',async t=>{
  for(const count of [1,2])for(const trial of [true,false]){
    const labels=[ma,mb].slice(0,count);
    const f=setup(t,broker([{...first,unit:ma},{...second,unit:mb}].slice(0,count)));
    f.load(f.left);f.load(f.right,...labels);
    f.get('rdoFlow').checked=true;
    if(trial)f.claim={trialOnly:true};
    await f.run();
    assert.deepEqual(f.state.prior,labels);
    assert.deepEqual(f.state.steps.map(s=>s.phase),count===1?['reuse','ready']:['reuse','mode','ready']);
    assert.deepEqual(f.submits,trial?[]:['bbtnSendFlow']);
    assert.ok(!f.clicks.includes('forward'));
    assert.deepEqual(f.state.aborts,[]);
  }
});
test('既有名單核對過程中變更，不能取得送出授權或重選',async t=>{
  const f=setup(t,broker([{...first,unit:ma}]));
  f.load(f.right,ma);
  f.beforeReply=m=>{if(m.phase==='reuse')f.load(f.right,mb);};
  await f.run();
  assert.deepEqual(f.submits,[]);
  assert.deepEqual(f.clicks,[]);
  assert.deepEqual(f.state.aborts,['changed']);
});
test('已存在未核對的右欄、同名人員、未載入人員與授權中變更的名單均不能直接送件',async t => {
  for (const mutate of [
    f=>f.load(f.right,mb), f=>f.load(f.left,ma,display(4,a)),
    f=>{f.load(f.left);f.tick=()=>{f.state.now += 12000;};},
    f=>f.beforeReply=m=>{if (m.phase==='move') f.load(f.left,display(4,a));},
    f=>f.beforeReply=m=>{if (m.phase==='ready') f.load(f.right,display(4,a));},
    f=>f.beforeReply=m=>{if (m.phase==='ready') f.get('rdoSub').checked=true;},
    f=>f.beforeReply=m=>{if (m.phase==='ready') f.state.now += 180000;}
  ]) {
    const f = setup(t,broker([first]));
    mutate(f);
    await f.run();
    assert.deepEqual(f.submits,[]);
    assert.equal(f.state.aborts.length,1);
  }
});

test('流程表單不完整只等待到時限，子框架、缺少文號及其他網域不會請求授權',async t => {
  const f = setup(t);
  f.list.remove();
  f.tick = () => { f.state.now += 12000; };
  await f.run();
  assert.deepEqual(f.state.aborts,['changed']);
  assert.deepEqual(f.clicks,[]);
  const nested = setup(t);
  await nested.route.run({document:nested.doc,location:nested.w.location,top:{}},nested.api,nested.w.GW_NTPC_CO);
  assert.equal(nested.state.claims.length,0);
  for (const url of [review,co,reviewUrl.replace(host,'https://example.invalid')]) {
    const wrong = setup(t,broker(),{url});
    await wrong.run();
    assert.equal(wrong.state.claims.length,0);
    assert.deepEqual(wrong.clicks,[]);
  }
});
