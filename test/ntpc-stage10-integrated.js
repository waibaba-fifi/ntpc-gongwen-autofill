// 由 manifest 載入 SPEED、背景和兩種流程頁。僅模擬 Chrome 傳訊及網站，禁止對外連線。
'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {randomUUID}=require('node:crypto');
const {JSDOM}=require('jsdom');
const read=f=>readFileSync(path.resolve(__dirname,'../extension',f),'utf8');
const ext=JSON.parse(read('manifest.json'));
const id='a'.repeat(32), host='https://doc2-4.ntpc.gov.tw';
const no='1159900001', editor=host+'/SPEED30/SUPERDESK/SUPERDESK/Editor';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const p='ctl00_SubPlace_', op='擬請協助辦理研習。';
const history=()=>`<li class="comment-list-item comment-type-2">
  <div class="commtent-list-item-head"><div class="comment-info"><span class="dep">示範處</span>
  <span class="author">示範職務</span><span class="date">`+
  new Date(Date.now()+28800000).toISOString().slice(0,16).replaceAll('-','/').replace('T','　')+
  '</span></div></div><div class="commtent-list-item-body">'+op+'</div></li>';
const letter=`<body class="editor-normal"><div class="noselect desktop-title">公文文號：`+no+`</div>
  <div class="ContentEditor"><div data-before="密等及解密條件或保密期限："><br></div>
  <div data-before="附件：">無</div>
  <ul><li data-before="主旨：">示範研習</li><li data-before="說明："><br></li>
  <li><ul><li class="item-1" data-before="一、">請協助宣導。</li></ul></li></ul></div>
  <div class="comment-text-input"><div id="flow-opinion-input" class="comment-text-input-area" contenteditable="true"><br></div>
  <div id="unit-opinion-input" class="comment-text-input-area" contenteditable="true"></div></div>
  <div class="aside-mod comment-list active"><div class="aside-mod-content"><ul class="comment-list-group"></ul></div></div>
  <ul class="nav-list"><li class="sg-btn"><a><span class="sg-btn-txt">存檔</span></a></li>
  <li class="sg-btn"><a><span class="sg-btn-txt">會辦</span></a></li></ul>
  <div class="aside-mod-content"><div class="content-row-small align-left"><a class="k-button k-primary" role="button">陳核</a></div></div>`;
function radio(s,g,v,on) {
  return '<input type=radio name="ctl00$SubPlace$'+g+'" id="'+p+s+'" '+(on?'checked':'')+'><label for="'+p+s+'">'+v+'</label>';
}
const rev=`<title>請選擇陳核速別</title><form id="aspnetForm">
  <span id="ctl00_SubPlace_clblFlow">陳核速別</span>`+
  radio('rdoGeneral','Speed','普通',true)+radio('rdoSpeed','Speed','速')+radio('rdoSteepest','Speed','最速')+
  `<span id="ctl00_SubPlace_clblDeciFlow">陳核流程</span>
  <select id="ctl00_SubPlace_drpDeciFlowName_drpCodeName"><option selected>示範主管(示範甲)</option></select>
  <span id="ctl00_SubPlace_clblDeciFlowName">示範主管(示範甲)</span>
  <input type=submit value="確定" id="ctl00_SubPlace_bbtnSure"></form>`;
const co=`<title>會辦</title><form id="aspnetForm">
  <select id="ctl00_SubPlace_cdrpDept_drpCodeName"><option>示範處</option><option>示範室</option></select>
  <select multiple id="ctl00_SubPlace_dlReadUsr_LeftListBox"></select>
  <select multiple id="ctl00_SubPlace_dlReadUsr_RightListBox"></select>
  <table id="dlReadUsr_middle_button"><tr><td><a><img src="icon-fwd.gif"></a></td></tr></table>`+
  radio('rdoFlow','Flow','順會',true)+radio('rdoSub','Flow','並會')+
  '<input type=submit value="送出會辦" id="ctl00_SubPlace_bbtnSendFlow"></form>';
function event(){
  const f=new Set();
  return {addListener:l=>f.add(l),removeListener:l=>f.delete(l),fire:(...a)=>{for (const fn of f) fn(...a);},
    request:(m,s)=>new Promise(resolve=>{
      let async=false;
      for(const fn of f) if(fn(structuredClone(m),s,r=>resolve(structuredClone(r)))===true) async=true;
      if(!async) resolve(null);
    })};
}
async function simulate(t,count,resume,fromList=null,pick=false,noticeMode='',decorated=false,saveOnly=false,prefilled=false,replaceDraft=false) {
  const native=noticeMode==='原生接續';
  const preopened=noticeMode==='已手打'||noticeMode==='交接中手打';
  const afterFill=noticeMode==='先快填';
  const anotherRound=noticeMode==='承辦會畢後主任另會';
  const reused=preopened||afterFill;
  let beforeEdit;
  const updated=event(), newTab={id:1,url:editor,openerTabId:3,status:'complete'};
  let list,menu,batchRoot;
  const batch=fromList?.includes('-batch-');
  const people=[{parent:'示範處',unit:'示範甲'},{parent:'示範室',unit:'示範乙'}];
  if(prefilled)people.forEach((p,i)=>p.unit='zz000'+(i+1)+'_'+p.unit);
  const cfg={gwConfig:{contacts:pick?people:[],templates:[{label:'示範擬辦',text:op,coUnits:
    pick?[]:people.slice(0,count)}]}};
  const savedFlow=fromList?.startsWith('saved');
  const returned=fromList?.startsWith('saved-back');
  const grouped=fromList==='saved-back-group';
  const trialOnly=fromList==='saved-trial'||fromList==='saved-back-trial';
  if(savedFlow)cfg.gwConfig.templates[0].text='不同的建議擬辦，不得套用。';
  if(fromList==='draft') cfg.ntpcAutoSend=false;
  const steps=[], sent=[], events=event(), created=event(), removed=event(), background={id,url:'chrome-extension://'+id+'/background.js'};
  const api={runtime:{id,onInstalled:event(),onMessage:events},action:{onClicked:event()},
    tabs:{onCreated:created,onRemoved:removed,onUpdated:updated,
      update:async(tabId,props)=>{
        assert.ok(reused);assert.equal(tabId,newTab.id);assert.equal(props.active,true);
        return newTab;
      },
      query:async({url})=>fromList&&url.includes(editor)?[newTab]:[],
      sendMessage:(i,m)=>(i===3?list:main).chrome.runtime.onMessage.request(m,background)}};
  const context=vm.createContext({chrome:api,URL,setTimeout,clearTimeout,importScripts:file=>vm.runInContext(read(file),context)});
  vm.runInContext(read('background.js'),context);
  const click=new WeakMap(),change=new WeakMap();
  const addPerson=(picker,index)=>{
    assert.equal(picker.disabled,false);
    assert.equal(picker.options[index+1].disabled,false);
    picker.selectedIndex=index+1;
    change.get(picker)({isTrusted:true});
    assert.equal(picker.selectedIndex,0);
  };
  let shadow;
  function page(html,url,i) {
    const w=new JSDOM(html,{url,pretendToBeVisual:true,runScripts:'outside-only'}).window;
    t.after(()=>w.close());
    if(i===1 && preopened){
      const bindDoc=w.document.addEventListener.bind(w.document);
      w.document.addEventListener=(type,fn,options)=>{
        if(type==='beforeinput' && options===true)beforeEdit=fn;
        bindDoc(type,fn,options);
      };
    }
    w.fetch=w.open=w.XMLHttpRequest.prototype.open=()=>assert.fail('禁止外部連線');
    w.HTMLElement.prototype.getClientRects=function(){return this.isConnected && !this.closest('[hidden]')?[{}]:[];};
    const normal=w.getComputedStyle.bind(w);
    w.getComputedStyle=(el,pseudo)=>pseudo?{content:el.dataset.before?JSON.stringify(el.dataset.before):'none'}:normal(el);
    const bind=w.HTMLElement.prototype.addEventListener;
    w.HTMLElement.prototype.addEventListener=function(type,f,opt){
      if(type==='click')click.set(this,f);
      if(type==='change')change.set(this,f);
      bind.call(this,type,f,opt);
    };
    const attach=w.HTMLElement.prototype.attachShadow;
    w.HTMLElement.prototype.attachShadow=function(o){const root=attach.call(this,o);
      if(i===3 && this.className==='gw-ntpc-review-batch')batchRoot=root;
      if(i===1)shadow=root;
      if(i===3 && ['gw-ntpc-sign','gw-ntpc-review'].includes(this.className))menu=root;
      return root;};
    const tab=i===1&&fromList?newTab:{id:i,url,...(i===2?{openerTabId:1}:{})};
    const source={id,tab,frameId:0,documentId:randomUUID(),origin:host,url};
    w.chrome={runtime:{id,onMessage:event(),sendMessage:m=>{if (m.type==='NTPC_STAT') assert.ok(m.kind===((fromList+'').includes('-auto-') && /^(audit|supervisor)/.test(fromList) ?
          fromList.includes('consult')?'consult':fromList.includes('finish')?'decide':'review':
          /^review-auto-finish/.test(fromList)?'finish':count?'consult':'submit') && Object.keys(m).length===2);
        if(m.type!=='GWL_RECHECK')steps.push(m.phase||m.type);
        if(m.type==='GWL_REVIEW' && noticeMode==='交接中手打'){
          beforeEdit({isTrusted:true,type:'beforeinput',target:input});
          input.textContent='點選後另打的意見';
        }
        const response=events.request(m,source);
        if(m.type==='GWL_CLAIM' && (fromList==='saved-back-hide' || (batch && noticeMode==='原函背景')))
          Object.defineProperty(d,'hidden',{configurable:true,value:true});
        if(m.type==='GWL_CLAIM' && noticeMode==='主管重畫'){
          const layer=d.querySelector('.wrapper.l-a4');
          layer.setAttribute('aria-hidden','true');
          main.setTimeout(()=>{
            const title=layer.querySelector('.desktop-title');
            const fresh=title.cloneNode(true);
            fresh.append('（待審核）');
            title.replaceWith(fresh);
            const source=layer.querySelector('.ContentEditor');
            source.replaceWith(source.cloneNode(true));
            layer.removeAttribute('aria-hidden');
          },350);
        }
        if(m.type==='GWL_CLAIM' && fromList?.startsWith('saved-back-cover')){
          const layer=d.querySelector('.wrapper.l-a4');
          layer.setAttribute('aria-hidden','true');
          if(fromList!=='saved-back-cover-stuck')main.setTimeout(()=>{
            if(fromList==='saved-back-cover-changed')layer.querySelector('[data-before="主旨："]').textContent='不同主旨';
            if(fromList==='saved-back-cover-number')d.querySelector('.desktop-title').textContent='公文文號：1159900002';
            if(fromList==='saved-back-cover-replaced'){
              const original=layer.querySelector('.ContentEditor');
              original.replaceWith(original.cloneNode(true));
            }
            layer.removeAttribute('aria-hidden');
          },350);
        }
        return response;}},
      storage:{local:{get:async()=>fromList||pick?structuredClone(cfg):{}},onChanged:event()}};
    if(i===2)created.fire(tab);
    if(!w.crypto.randomUUID) w.crypto.randomUUID=randomUUID;
    return w;
  }
  function inject(w) {
    const bundle=ext.content_scripts.find(e=>e.matches.some(path=>path===w.location.href||
      path.endsWith('?*')&&w.location.href.startsWith(path.slice(0,-1))));
    for(const f of bundle.js) w.eval(read(f));
  }
  const main=page(letter,editor,1),d=main.document, log=d.querySelector('.comment-list-group');
  const input=d.getElementById('flow-opinion-input');
  let saves=0,opened=0,routed;
  const closed=[];
  let reportedBeforeClose=false;
  function mountWindow(dialog,overlay) {
    const roots=decorated?[...d.body.children].filter(el=>!el.hasAttribute('aria-hidden')):[];
    if(decorated){
      main.history.replaceState(null,'',editor+'#');
      for(const el of roots)el.setAttribute('aria-hidden','true');
      overlay.setAttribute('aria-hidden','true');
      overlay.style.height='700px';
      dialog.className='k-widget k-window k-display-inline-flex k-state-focused k-window-formbox';
      assert.ok(d.querySelector('#gw-sign-host[aria-hidden=true]'));
      assert.ok(d.querySelector('.wrapper.l-a4[aria-hidden=true]'));
    }
    d.body.append(overlay,dialog);
    return ()=>{
      dialog.remove();overlay.remove();
      for(const el of roots)el.removeAttribute('aria-hidden');
      d.querySelector('.wrapper.l-a4').removeAttribute('aria-hidden');
    };
  }
  function outcome(message){
    const wrapper=d.querySelector('.wrapper.l-a4'),overlay=d.createElement('div'),dialog=d.createElement('div');
    wrapper.setAttribute('aria-hidden','true');
    overlay.className='k-overlay';
    dialog.className='k-window k-window-formbox';
    dialog.innerHTML='<span class="k-window-title">確認訊息</span><div class="k-window-content" role="dialog"><p>'+
      (native && !decorated?'<span>\uf071</span> ':'')+message+'</p></div>';
    const close=d.createElement(decorated?'a':'button');
    if(decorated){close.href='#';close.className='btn';close.setAttribute('role','button');}
    else close.type='button';
    close.id='close-kendo-modal';close.textContent='關閉';
    if(noticeMode==='可見但標隱藏')dialog.setAttribute('aria-hidden','true');
    const unmount=mountWindow(dialog,overlay);
    close.onclick=()=>{
      closed.push(message);
      reportedBeforeClose=steps.includes('GWL_RESULT');
      if(noticeMode==='關閉無反應')return;
      unmount();
    };
    const mount=()=>dialog.querySelector('.k-window-content').append(close);
    if(noticeMode==='慢速關閉鍵')main.setTimeout(mount,2300);
    else if(['關閉前換案','關閉前換窗','整窗先到'].includes(noticeMode))mount();
    else if(decorated)main.setTimeout(mount,160);
    else if(native)main.setTimeout(mount,90);
    else mount();
    // 同一輪畫面更新即使彈出正確字樣，原頁若已變動也不能採信或關掉別案的提示。
    if(noticeMode==='淡入' || noticeMode==='回流收尾淡入'){
      // Chrome 已有佈局，但動畫的第一幀 checkVisibility({opacityProperty:true}) 仍為 false。
      dialog.style.opacity='0';
      dialog.checkVisibility=dialog.querySelector('[role=dialog]').checkVisibility=opts=>
        !(opts?.opacityProperty && dialog.style.opacity==='0');
      main.setTimeout(()=>{dialog.style.opacity='1';},290);
    }
    if(noticeMode==='關閉前換案')main.setTimeout(()=>{
      wrapper.querySelector('.desktop-title').textContent='公文文號：1159900002';
    },40);
    if(noticeMode==='關閉前換窗')main.setTimeout(()=>{
      const other=dialog.cloneNode(true);
      other.querySelector('a').onclick=()=>{closed.push(message);other.remove();overlay.remove();};
      dialog.replaceWith(other);
    },40);
    if(noticeMode==='延後遮罩' || noticeMode==='整窗先到'){
      // 通知已插入，而無障礙遮罩與右欄重建發生在下一個 microtask。
      wrapper.removeAttribute('aria-hidden');
      overlay.remove();
      main.queueMicrotask(()=>{
        d.body.insertBefore(overlay,dialog);
        wrapper.setAttribute('aria-hidden','true');
        input.replaceWith(input.cloneNode(true));
        log.innerHTML=history();
      });
    }
    if(noticeMode==='文號')wrapper.querySelector('.desktop-title').textContent='公文文號：1159900002';
    if(noticeMode==='意見')input.textContent='其他擬辦意見。';
    if(noticeMode.startsWith('回流收尾')){
      const panel=input.parentElement, draftRows=log.innerHTML;
      panel.replaceWith(panel.cloneNode(true));
      if(noticeMode==='回流收尾重畫訊息'){
        // 外框和結果相同，Kendo 於第一輪通知後重建內層，最後才裝上關閉鍵。
        main.queueMicrotask(()=>{
          const inner=dialog.querySelector('.k-window-content');
          inner.replaceWith(inner.cloneNode(true));
        });
      }
      if(noticeMode==='回流收尾顯示全部' || noticeMode==='回流收尾摺疊異文'){
        const opinion=log.querySelector('.commtent-list-item-body');
        if(noticeMode==='回流收尾摺疊異文')opinion.textContent='一、測試原擬辦。';
        opinion.insertAdjacentHTML('beforeend','<a href="#">...顯示全部</a>');
      }
      if(noticeMode==='回流收尾唯讀'){
        d.body.className='editor-read-doc';
        d.querySelector('.comment-text-input').remove();
      }
      if(noticeMode==='回流收尾重畫'){
        log.replaceChildren();
        main.setTimeout(()=>{log.innerHTML=draftRows;},420);
      }
      if(noticeMode==='回流收尾改稿')d.getElementById('flow-opinion-input').textContent='另一份擬辦';
      if(noticeMode==='回流收尾換人')log.querySelector('.author').textContent='測試乙';
      if(noticeMode==='回流收尾異文')log.querySelector('.commtent-list-item-body').textContent='其他承辦擬辦';
      if(noticeMode==='回流收尾換案')d.querySelector('.desktop-title').textContent='公文文號：1159900002';
      if(noticeMode==='回流收尾撤欄')log.replaceChildren();
      if(noticeMode==='回流收尾添列')log.insertAdjacentHTML('beforeend',draftRows);
    }
    if(noticeMode.startsWith('送後重繪')){
      const field=input.cloneNode(true);
      input.replaceWith(field);
      if(noticeMode==='送後重繪改稿')field.textContent='其他擬辦意見。';
      if(noticeMode==='送後重繪稍後補上')main.setTimeout(()=>{log.innerHTML=history();},420);
      else if(noticeMode!=='送後重繪無歷程'){
        log.innerHTML=history().replace(op,noticeMode==='送後重繪歷程不同'?'另一則意見。':op);
      }
      if(noticeMode==='送後重繪唯讀')d.body.className='editor-read-doc';
    }
    if(noticeMode==='原函節點'||noticeMode==='回流收尾原函節點'){
      const source=wrapper.querySelector('.ContentEditor');
      source.replaceWith(source.cloneNode(true));
    }
  }
  const coRedraw=typeof prefilled==='string' && prefilled.startsWith('redraw');
  function popup(){
    opened++;
    if(coRedraw){
      // 同案 SPEED 開啟會辦窗時重畫原函，右欄已有人，左欄仍停在自己的處室。
      main.history.replaceState(null,'',editor+'#');
      const original=d.querySelector('.ContentEditor');
      original.replaceWith(original.cloneNode(true));
      if(prefilled!=='redraw-letter'){
        const heading=d.querySelector('.desktop-title');
        heading.replaceWith(heading.cloneNode(true));
        d.querySelector('.nav-list .sg-btn:last-child').hidden=true;
      }
      if(prefilled==='redraw-cover'){
        const wrapper=d.querySelector('.wrapper');
        wrapper.setAttribute('aria-hidden','true');
        main.setTimeout(()=>wrapper.removeAttribute('aria-hidden'),330);
      }
      if(prefilled==='redraw-busy'){
        const busy=d.createElement('div');
        busy.className='k-loading-mask';
        d.body.append(busy);
        main.setTimeout(()=>busy.remove(),480);
      }
      if(prefilled==='redraw-changed')d.querySelector('.desktop-title').textContent='公文文號：1159900002';
      if(prefilled==='redraw-edit')input.textContent='使用者另行修改';
    }
    const url=host+'/NTPC_SOD20/ODCM/'+(count?'ODCMPRESETFLOW.aspx?CNO_CODE='+no:'ODCMSETDECISPEED.aspx?ACT_DATA=sample@'+no+'@test');
    const w=page(count?co:rev,url,2), doc=w.document, by=k=>doc.getElementById(p+k);
    routed=doc;
    const left=by('dlReadUsr_LeftListBox'),right=by('dlReadUsr_RightListBox'),dept=by('cdrpDept_drpCodeName');
    if(count) {
      const load=()=>{const i=dept.selectedIndex;left.replaceChildren(new w.Option('zz'+String(i+1).padStart(4,'0')+'_'+['示範甲','示範乙'][i]));};
      load();dept.addEventListener('change',load);
      if(prefilled){
        left.replaceChildren(new w.Option('zz0003_示範丙'));
        for(const person of people.slice(0,count))right.add(new w.Option(person.unit));
        if(coRedraw){
          dept.add(new w.Option('模擬承辦處'));
          dept.selectedIndex=dept.options.length-1;
          right.selectedIndex=-1;
        }
        if(prefilled==='mismatch'||prefilled==='redraw-mismatch')right.options[0].text='zz0003_示範甲';
      }
      doc.querySelector('a').addEventListener('click',()=>right.add(left.selectedOptions[0].cloneNode(true)));
    }
    doc.addEventListener('submit',e=>{
      e.preventDefault();
      sent.push([e.submitter.value,right?.options.length||0,!!by('rdoSub')?.checked]);
      if(native) {
        // 真人驗證期間有獨立遮罩。不得觸碰欄位，也不可再開一次傳送流程。
        const panel=d.createElement('div'), wrapper=d.querySelector('.wrapper');
        wrapper.setAttribute('aria-hidden','true');
        panel.className='k-window';
        panel.innerHTML='<div role="dialog">加簽處理中，請稍候<input type="password"></div>';
        const forbidden=()=>assert.fail('不可操作憑證');
        const auth=panel.querySelector('input');
        Object.defineProperty(auth,'value',{get:forbidden,set:forbidden});
        auth.addEventListener('click',forbidden);
        d.body.append(panel);
        main.setTimeout(()=>{
          panel.remove();
          main.setTimeout(()=>outcome(count?'送出會辦作業成功':'陳核作業成功'),100);
        },300);
        return;
      }
      if(noticeMode==='手冊完成')return outcome(count?'送出會辦完成':'陳核作業完成');
      if(noticeMode==='未成功')return outcome('陳核作業失敗');
      if(noticeMode)return outcome(count?'送出會辦作業成功':'陳核作業成功');
      const el=d.createElement('div');el.className='k-window-content';
      el.textContent=count?'送出會辦作業成功':'陳核作業成功';
      d.body.append(el);
    });
    inject(w);
  }
  let grids=0, edits=0;
  if (resume) {input.textContent=op;log.innerHTML=history();}
  if(returned){
    if(fromList!=='saved-back' && fromList!=='saved-back-group' && !trialOnly)d.querySelector('li[data-before="說明："]').remove();
    input.replaceChildren();
    log.innerHTML=history().replace('示範職務','示範職務-測試甲')
      .replace(op,'一、測試原擬辦。<br>二、請會相關單位。<br>三、依限辦理。<br>四、文陳閱後存查。');
    const stamp='115/01/01　08:00';
    const steps=['測試甲','測試乙','測試丙','測試丁','測試甲'].map((name,i)=>
      '<li class="comment-list-item"><div class="commtent-list-item-head"><div class="comment-info">'+
      '<span class="dep">示範處</span><span class="author">示範職務-'+name+'</span>'+
      '<span class="date">簽收時間：'+stamp+'</span><span class="date">送出時間：'+(i===4?'':stamp)+'</span></div></div></li>');
    d.body.insertAdjacentHTML('beforeend','<div class="aside-mod flow-list active"><div class="aside-mod-content">'+
      '<ul class="flow-list-group">'+steps.join('')+'</ul></div></div>');
  }
  if (savedFlow || native && !saveOnly || replaceDraft) {
    input.addEventListener('input',()=>edits++);
    if(fromList==='saved-unconfirmed')log.querySelector('.commtent-list-item-body').textContent='其他意見';
    if(fromList==='saved-back'){
      d.querySelector('.flow-list-group')?.remove();
      log.querySelector('.date')?.remove();
    }
    d.querySelector('[data-before="附件："]').textContent='如說明（測試檔.pdf）';
    d.body.insertAdjacentHTML('beforeend','<div class="doc-item-info u-scrollable"><ul class="doc-sub-list dropdown-menu"><li class="doc-sub-list-item"><span class="doc-sub-list-content"><span class="doc-sub-list-label">來文附件</span><a download="">115E0000001</a></span><span class="doc-sub-list-btn-list"><button class="icon-download"></button></span></li></ul></div>');
    d.querySelector('.nav-list').insertAdjacentHTML('beforeend','<li class="sg-btn"><a><span class="sg-btn-txt">附件</span></a></li>');
    d.querySelector('.nav-list li:last-child a').onclick=()=>{grids++;};
  }
  if(savedFlow || noticeMode){
    // SPEED 只會遮住原頁；稍後小幫手自行加入的節點仍位於 wrapper 外。
    const wrapper=d.createElement('div');
    wrapper.className='wrapper l-a4';
    wrapper.append(...d.body.childNodes);
    d.body.append(wrapper);
  }
  d.querySelector('.nav-list a').addEventListener('click',()=>{
    saves++;log.innerHTML=history();
    if(native){
      d.querySelector('.wrapper').setAttribute('aria-hidden','true');
      main.setTimeout(()=>outcome('存檔成功！'),90);
      return;
    }
    if(noticeMode)return outcome('存檔作業完成');
    const msg=d.createElement('div');msg.className='k-window';
    msg.innerHTML='<div class="k-window-content">存檔作業完成<button>關閉</button></div>';
    msg.querySelector('button').onclick=()=>msg.remove();
    d.body.append(msg);
  });
  d.querySelector('.nav-list li:nth-child(2) a').onclick=popup;
  d.querySelector('a.k-primary').onclick=popup;
  const el=s=>shadow.querySelector(s),press=s=>click.get(el(s))({isTrusted:true});
  if(fromList) {
    const until=async (check,ms=4000)=>{
      const limit=Date.now()+ms;
      while(!check() && Date.now()<limit) await wait(30);
      assert.ok(check(),steps.join('/')+' '+(menu?.querySelector('.gw-btn')?.title||'')+' '+(shadow && el('.status')?.textContent));
    };
    const role=fromList.startsWith('review')?'InArea':fromList.startsWith('supervisor')?'SubPreFlowArea':
      fromList.startsWith('audit')?'WaitAuditArea':'HdlArea';
    const boss=role==='WaitAuditArea'||role==='SubPreFlowArea';
    const reviewer=role!=='HdlArea';
    const suffix=boss?'OD4000080_2.ASPX':'OD4000040_2.ASPX';
    list=page(require('./ntpc-clerk-page').page(role),host+'/NTPC_SOD20/OD40/'+suffix,3);
    let reloads=0;
    const inbox=win=>{
      win.name='FUNC';
      win.document.body.insertAdjacentHTML('beforeend','<form id="aspnetForm"><a class="mainlink" target="FUNC" href="'+suffix+'?&amp;strFUN_ITEM_ID=test&amp;strFun_Name=test">&gt;待辦理區</a></form>');
      win.document.querySelector('a.mainlink').addEventListener('click',e=>{e.preventDefault();reloads++;});
    };
    const internal=/^(review|supervisor|audit)-auto-/.test(fromList);
    const finish=internal && fromList.includes('finish');
    const finalLabel=boss?'決行':'會畢';
    let editorCloses=0;
    {
      const original=main.close.bind(main);
      main.close=()=>{editorCloses++;};
      t.after(original);
    }
    if(!reviewer || internal)inbox(list);
    const origin=list.document.querySelector('[id$="_CNO_CODE"] > a');
    if(returned){
      const head=list.document.querySelector('thead tr').cells,cells=origin.closest('tr').cells;
      head[10].textContent='承辦單位';
      head[10].hidden=cells[10].hidden=true;
      head[11].textContent='承辦人員';head[12].textContent='陳核流程';
      cells[8].textContent='會畢';cells[9].textContent='示範處';cells[11].textContent='測試甲';
    }
    const prior='先前的意見請保留';
    if(anotherRound){
      log.innerHTML=history()+['第一輪意見。','補充意見。'].map(value=>
        history().replace('comment-type-2','comment-type-3').replace('示範處','前次會辦處室').replace(op,value)
      ).join('')+history().replace(op,'已依意見修正，陳請核示。');
      input.textContent=prior;
      d.getElementById('unit-opinion-input').textContent='原單位意見。';
    }
    if(replaceDraft||fromList==='review-prior') input.textContent=prior;
    if(reviewer && !internal) d.querySelector('ul.nav-list li').remove();
    let confirmations=0;
    if(internal){
      if(fromList.endsWith('missingfile')){
        d.querySelector('[data-before="附件："]').textContent='如說明（未附測試檔.pdf）';
      }
      if(fromList.endsWith('nohistory')){
        log.remove();
        d.querySelector('[data-before="附件："]').textContent='另有參考附件';
        input.addEventListener('input',()=>{
          const row=d.createElement('p');
          row.textContent=input.textContent;
          input.replaceChildren(row);
        });
      }
      const action=d.createElement('a');
      action.className='k-button';
      action.setAttribute('role','button');
      action.textContent=finalLabel;
      action.onclick=()=>{
        sent.push([finalLabel]);
        if(fromList.endsWith('confirm') || fromList.endsWith('other')){
          const other=fromList.endsWith('other');
          const dialog=d.createElement('div'),overlay=d.createElement('div');
          overlay.className='k-overlay';
          dialog.innerHTML='<span class="k-window-title">確認訊息</span><div class="k-window-content" role="dialog"><p>\uf071 是否確定'+
            (other?'退回':finalLabel)+'？</p><button type="button">確定</button><button type="button">取消</button></div>';
          const unmount=mountWindow(dialog,overlay);
          if(noticeMode==='決行確認重畫'){
            for(const selector of ['.desktop-title','.ContentEditor']){
              const node=d.querySelector(selector);
              node.replaceWith(node.cloneNode(true));
            }
          }
          dialog.querySelector('button').onclick=()=>{
            confirmations++;
            unmount();
            outcome(finalLabel+'作業成功');
          };
          dialog.querySelector('button:last-child').onclick=()=>confirmations+=10;
          if(other)main.setTimeout(()=>{d.querySelector('.desktop-title').textContent='公文文號：1159900002';},360);
          return;
        }
        if(fromList.endsWith('redraw'))input.textContent='';
        if(fromList.endsWith('readonly')){
          d.body.className='editor-read-doc';
          d.querySelector('.comment-text-input').remove();
        }
        if(fromList.endsWith('mismatch')){
          outcome('陳核作業成功');
          main.setTimeout(()=>{d.querySelector('.desktop-title').textContent='公文文號：1159900002';},540);
          return;
        }
        outcome(finalLabel+(noticeMode==='手冊完成'?'作業完成':'作業成功'));
      };
      d.querySelector('a.k-primary').after(action);
      if(fromList.endsWith('secondary'))d.querySelector('a.k-primary').classList.remove('k-primary');
      if(fromList.endsWith('prior'))input.textContent=prior;
    }
    let links=0;
    origin.addEventListener('click',()=>{
      links++;
      if(fromList.endsWith('-reload')){
        Object.defineProperty(main.performance,'timeOrigin',{value:Date.now()});
        updated.fire(1,{status:'loading'},{...newTab,status:'loading'});
      }else created.fire(newTab);
      if(fromList==='changed') cfg.gwConfig.templates[0].text='不同的範本內容';
      if(fromList==='missing'||fromList==='saved-missing') cfg.gwConfig.contacts=[];
      if(fromList==='moved'||fromList==='review-moved') d.querySelector('.desktop-title').textContent='公文文號：1159900002';
      if(grouped){
        const li=d.querySelector('.doc-sub-list-item'),other=li.cloneNode(true);
        d.querySelector('[data-before="附件："]').textContent='116年度研習計畫、Demo_宣導資料(115-001-1.pdf、115-001-2.pdf)';
        for(const [i,item] of [li,other].entries()){
          const a=item.querySelector('a');
          a.textContent='115E000000'+(i+1);
          a.href='/SPEED30/EditorFileIO/Download/demo?docNumber='+no+'&fileName=115-001-'+(i+1)+'.pdf';
        }
        setTimeout(()=>li.after(other),800);
      }else if(trialOnly){
        const li=d.querySelector('.doc-sub-list-item'),parent=li.parentElement;
        li.querySelector('a').href='/SPEED30/EditorFileIO/Download/demo?docNumber='+no+'&fileName='+encodeURIComponent('測試檔.pdf');
        li.remove();
        setTimeout(()=>parent.append(li),850);
      }
      inject(main);
      setTimeout(()=>updated.fire(1,{status:'complete'},newTab),15);
    });
    if(preopened){
      inject(main);
      await until(()=>beforeEdit);
      beforeEdit({isTrusted:true,type:'beforeinput',target:input});
      input.textContent='這是點選前手打的意見。';
      await wait(10);
    }
    inject(list);
    await until(()=>menu?.querySelector('.gw-btn'));
    const choose=sel=>click.get(menu.querySelector(sel))({isTrusted:true});
    assert.ok(list.document.querySelector('.gw-ntpc-tools'));
    assert.equal(list.document.querySelectorAll('.gw-ntpc-copy').length,1);
    if(afterFill){
      choose('.gw-btn');
      if(!boss)choose('.only-fill');
      await until(()=>menu.querySelector('.quick-fill:not(:disabled)'));
      const first=[...menu.querySelectorAll('.quick-fill')].find(b=>b.textContent==='敬悉');
      click.get(first)({isTrusted:true});
      await until(()=>/已填入並核對/.test(menu.querySelector('.status')?.textContent));
      assert.equal(input.textContent.trim(),'敬悉。');
      assert.equal(sent.length+saves,0);
      assert.equal(links,1);
      choose('.gw-btn');
      steps.length=0;
    }
    if(boss && /-auto-(consult|tool|change)/.test(fromList)){
      const nativeChange=fromList.endsWith('-change'), viaSite=nativeChange || fromList.endsWith('-tool');
      if(nativeChange){
        const li=d.querySelector('.nav-list li:nth-child(2)').cloneNode(true);
        li.querySelector('span').textContent='變更陳核流程';
        li.querySelector('a').onclick=()=>opened++;
        d.querySelector('.nav-list').append(li);
      }
      choose('.gw-btn');
      await until(()=>menu.querySelector('.quick-choice:not(:disabled)'));
      if(!nativeChange){
        const consult=[...menu.querySelectorAll('.mode')].find(b=>b.textContent==='會辦');
        assert.ok(consult);
        click.get(consult)({isTrusted:true});
        await until(()=>menu.querySelector('.consult-picker') && menu.querySelector('.quick-fill'));
        assert.ok(menu.querySelector('.quick-fill').disabled);
      }
      if(viaSite){
        choose('.native-tool');
        await until(()=>steps.includes('GWL_RESULT'));
        assert.match(list.document.getElementById('gw-ntpc-bar').textContent,/已點選原站/);
        assert.equal(opened,1);
        assert.equal(input.textContent.trim(),'');
        assert.equal(saves+sent.length+reloads+editorCloses,0);
        assert.equal(steps.includes('GWS_START'),false);
        return;
      }
      const picker=menu.querySelector('.consult-picker');
      addPerson(picker,0);
      assert.equal(picker.options[1].disabled,true);
      choose('.remove-person');
      assert.ok(menu.querySelector('.quick-fill').disabled);
      for(let i=0;i<count;i++)addPerson(picker,i);
      assert.equal(menu.querySelector('.fill').textContent,count===1?'填入並送出（順會）':'填入並送出（並會）');
      const b=menu.querySelector('.quick-fill');
      assert.equal(b.disabled,false);
      const custom=anotherRound && count===2;
      const opinion=custom?'請續會其他單位。':b.title.match(/「(.+?)」/)[1];
      const previous=log.innerHTML;
      if(custom){
        choose('.quick-choice');
        const draft=menu.querySelector('.draft');
        draft.value=opinion;
        draft.dispatchEvent(new list.Event('input'));
        choose('.fill');
      }else{
        click.get(b)({isTrusted:true});click.get(b)({isTrusted:true});
      }
      await until(()=>steps.includes('GWL_RESULT'),7000);
      assert.equal(links,preopened?0:1);assert.equal(saves,0);
      if(reused)assert.equal(steps.filter(s=>s==='GWL_REUSE').length,1);
      assert.equal(input.textContent.trim(),opinion);
      if(anotherRound){
        assert.equal(log.innerHTML,previous);
        assert.equal(d.getElementById('unit-opinion-input').textContent,'原單位意見。');
        assert.deepEqual([...routed.querySelectorAll('[id$="RightListBox"] option')].map(o=>o.text),
          ['zz0001_示範甲','zz0002_示範乙'].slice(0,count));
      }
      assert.deepEqual(sent,[['送出會辦',count,count===2]],steps.join('/')+' '+el('.status').textContent);
      assert.equal(opened,1);
      await until(()=>closed.length>0,1800);
      assert.equal(reportedBeforeClose,true);
      assert.deepEqual(closed,[noticeMode==='手冊完成'?'送出會辦完成':'送出會辦作業成功']);
      assert.equal(reloads,1);
      assert.match(list.document.getElementById('gw-ntpc-bar').textContent,count===1?/主管順會成功/:/主管並會成功/);
      if(!reused && !anotherRound)await until(()=>editorCloses===1,2000);
      return;
    }
    const directBoss=internal && boss;
    const selector=internal?(finish?(boss?'.review-decision':'.review-finish'):'.review-send'):'.gw-btn';
    if(directBoss)assert.equal(menu.querySelector(selector).textContent,role==='SubPreFlowArea'?'敬悉決行':finish?'如擬決行':'如擬陳核');
    if(batch){
      const pressBatch=selector=>click.get(batchRoot.querySelector(selector))({isTrusted:true});
      list.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
      list.HTMLDialogElement.prototype.close=function(){this.open=false;};
      pressBatch(finish?'.decide':'.send');
      assert.equal(batchRoot.querySelector('input').checked,false);
      assert.equal(batchRoot.querySelector('footer button:last-child').disabled,true);
      pressBatch('.all');
      pressBatch('footer button:last-child');
    }else choose(selector);
    if(reviewer) {
      assert.equal(list.document.querySelector('.gw-ntpc-sign,.gw-ntpc-preview'),null);
      if(!directBoss)await until(()=>menu.querySelector('.quick-choice:not(:disabled)'));
      if(role==='InArea' && !internal){
        choose('.only-fill');
        await until(()=>menu.querySelector('.quick-choice:not(:disabled)'));
      }
      assert.equal(menu.querySelector('#gw-auto'),null);
      if(internal){
        assert.equal(!!list.document.querySelector('.gw-ntpc-gmail'),!boss);
        if(boss){
          assert.ok(list.document.querySelector('.gw-ntpc-save'));
          assert.equal(menu.querySelector('.panel'),null);
          if(!batch)choose(selector); // 連點同一按鈕不產生第二次送件
        }
        const custom=fromList.endsWith('custom');
        if(custom){
          choose('.quick-choice');
          const draft=menu.querySelector('.draft');
          assert.equal(draft.value,'敬悉。');
          draft.value='敬悉，請核示。';
          draft.dispatchEvent(new list.Event('input'));
        }
        if(!boss){
          const button=custom?menu.querySelector('.fill'):[...menu.querySelectorAll('.quick-fill')].find(b=>b.textContent==='知悉');
          for(let i=0;i<2;i++)click.get(button)({isTrusted:true});
        }
        await until(()=>steps.includes('GWL_RESULT'),6500);
        assert.equal(links,preopened?0:1);
        if(reused)assert.equal(steps.filter(s=>s==='GWL_REUSE').length,1);
        assert.equal(saves,0);
        assert.equal(steps.filter(t=>t==='GWL_RESULT').length,1);
        assert.equal(confirmations,fromList.endsWith('confirm')?1:0);
        if(noticeMode==='未成功'){
          assert.equal(sent.length,1);
          assert.equal(closed.length+editorCloses+reloads,0);
          assert.doesNotMatch(list.document.getElementById('gw-ntpc-bar').textContent,/系統回報.*成功/);
          assert.equal(steps.includes('NTPC_STAT'),false);
          return;
        }
        if(fromList.endsWith('other')||fromList.endsWith('mismatch')){
          assert.equal(opened+closed.length+reloads,0);
          assert.equal(sent.length,1);
          assert.equal(steps.includes('NTPC_STAT'),false);
          return;
        }
        if(noticeMode==='交接中手打'){
          assert.equal(input.textContent,'點選後另打的意見');
          assert.equal(sent.length+opened+closed.length+reloads,0);
          return;
        }
        await until(()=>closed.length && steps.includes('NTPC_STAT') && (batch || reloads));
        assert.equal(steps.filter(s=>s==='NTPC_STAT').length,1);
        assert.equal(input.textContent.trim(),custom?'敬悉，請核示。':fromList.endsWith('redraw')?'':role==='SubPreFlowArea'?'敬悉。':boss?'如擬。':'知悉。');
        assert.equal(menu.querySelector('.panel'),null);
        assert.deepEqual(sent,finish?[[finalLabel]]:[['確定',0,false]]);
        assert.equal(opened,finish?0:1);
        assert.equal(reportedBeforeClose,true);
        assert.deepEqual(closed,[(finish?finalLabel:'陳核')+(noticeMode==='手冊完成'?'作業完成':'作業成功')]);
        assert.equal(reloads,batch?0:1);
        if(batch)await until(()=>list.document.getElementById('gw-ntpc-bar').textContent.includes('批次'+(finish?'決行':'陳核')+'成功，共 1 件'));
        else assert.match(list.document.getElementById('gw-ntpc-bar').textContent,boss?(finish?/主管決行成功/:/主管陳核成功/):finish?/會畢成功/:/內會陳核成功/);
        if(fromList.endsWith('changed'))input.textContent='已另外修改';
        if(reused || fromList.endsWith('changed') || fromList.endsWith('reload')){
          await wait(1110);
          assert.equal(editorCloses,0);
        }else await until(()=>editorCloses===1,1900);
        return;
      }
      const quickOpinion=role==='WaitAuditArea'?'如擬。':'敬悉。';
      if(fromList.includes('direct')){
        choose('.quick-fill');choose('.quick-fill');
      }else{
        choose('.quick-choice');
        assert.equal(menu.querySelector('.draft').value,quickOpinion);
        assert.equal(menu.querySelector('.fill')?.disabled,false);
        choose('.fill'); choose('.fill');
      }
      await until(()=>steps.includes('GWL_CLAIM'));
      assert.equal(links,preopened?0:1);
      const handoff=preopened?['GWL_REVIEW','GWL_REUSE','GWL_CLAIM']:['GWL_REVIEW','GWL_CLAIM'];
      assert.deepEqual(steps.slice(0,handoff.length),handoff);
      const moved=fromList==='review-moved';
      await until(()=>moved?/無法|失效/.test(el('.status').textContent):
          input.textContent.trim()===quickOpinion && el('.time').textContent.includes('未存檔'));
      assert.equal(input.textContent.trim(),moved?'':quickOpinion);
      if(!moved){
        assert.ok(el('.send-draft').hidden && el('.send-draft').disabled);
        assert.ok(el('.save-draft').hidden && el('.save-draft').disabled);
        press('.read');
        assert.equal(el('.send-draft').hidden,true);
        await press('.send-draft');
        if(preopened){
          assert.equal(el('.quick button').disabled,false);
          press('.quick button');
          const revised=el('.opinion-draft').value.trim();
          assert.notEqual(revised,quickOpinion);
          await press('.fill');
          assert.equal(input.textContent.trim(),revised);
        }
      }
      assert.equal(saves,0); assert.equal(sent.length,0); assert.equal(opened,0);
      const status=()=>menu.querySelector('.status')?.textContent || '';
      if(moved){
        await until(()=>/已停止/.test(status()));
        assert.deepEqual(steps,['GWL_REVIEW','GWL_CLAIM']);
        assert.equal(menu.querySelector('.quick-fill').disabled,false);
      }else{
        const expected=role==='InArea'?/已填入並核對內會意見/:/已填入並核對會核意見/;
        await until(()=>expected.test(status()));
        assert.match(list.document.getElementById('gw-ntpc-bar').textContent,expected);
        assert.deepEqual(steps,[...handoff,'GWL_RESULT']);
      }
      assert.equal(reloads,0);
      removed.fire(1);
      return;
    }
    await until(()=>menu.querySelector('.gw-sm-tpl'));
    assert.equal(menu.querySelector('#gw-auto').checked,fromList!=='draft');
    assert.equal(menu.querySelector('.gw-sm-tpl').disabled,false);
    if(pick) {
      if(fromList!=='draft')assert.match(menu.querySelector('.gw-sm-tpl').textContent,/正式陳核/);
      for(let i=0;i<count;i++)addPerson(menu.querySelector('.gw-sm-contact'),i);
      if(fromList!=='draft')assert.match(menu.querySelector('.gw-sm-tpl').textContent,count===1?/正式順會/:/正式並會/);
    }
    if(replaceDraft)assert.equal(input.textContent,prior);
    if(fromList==='draft')assert.equal(menu.querySelector('.gw-sm-resume'),null);
    if(trialOnly){
      menu.querySelector('.gw-sm-check').open=true;
      assert.equal(menu.querySelector('.gw-sm-trial').textContent,'測試'+['陳核','順會','並會'][count]+'，不送出');
      choose('.gw-sm-trial');
    }else if(savedFlow){
      const action=menu.querySelector('.gw-sm-resume');
      assert.equal(action.textContent,returned?'沿用原擬辦，直接陳核':'沿用已存擬辦，直接'+['陳核','順會','並會'][count]);
      choose('.gw-sm-resume');choose('.gw-sm-resume');
    }else{choose('.gw-sm-tpl'); if(!native)choose('.gw-sm-tpl');}
    if(fromList==='moved'){
      // 首開與沿用同案都先驗文號。錯案現在會在領案之前就停止。
      const button=menu.querySelector('.gw-btn');
      await until(()=>/已停止/.test(button.textContent));
      assert.match(button.title,/文號或原函識別碼/);
      assert.equal(button.disabled,false);
      assert.equal(links,1);
      assert.equal(steps.includes('GWL_CLAIM'),false);
      assert.equal(steps.includes('GWS_START'),false);
      assert.equal(steps.includes('NTPC_STAT'),false);
      assert.equal(input.textContent.trim(),'');
      assert.equal(edits+saves+opened+sent.length+reloads,0);
      removed.fire(1);return;
    }
    await until(()=>steps.includes('GWL_CLAIM'));
    assert.equal(links,1);
    assert.equal(steps.filter(s=>s==='GWL_CLAIM').length,1);
    if(prefilled==='redraw-changed'||prefilled==='redraw-edit'){
      await until(()=>steps.includes('GWS_END'));
      assert.equal(sent.length+saves+reloads,0);
      assert.ok(!steps.includes('ready'));
      if(prefilled==='redraw-edit')assert.equal(input.textContent,'使用者另行修改');
      removed.fire(2);removed.fire(1);return;
    }
    if(prefilled==='mismatch'||prefilled==='redraw-mismatch'){
      await until(()=>steps.includes('GWS_END'));
      assert.match(el('.status').textContent,/原站已選的會辦名單.*已保留原名單.*未送出/);
      assert.equal(routed.getElementById(p+'dlReadUsr_RightListBox').options[0].text,'zz0003_示範甲');
      assert.equal(steps.some(x=>['person','move','mode','ready'].includes(x)),false);
      assert.equal(sent.length+saves+reloads,0);
      removed.fire(2);removed.fire(1);return;
    }
    if(fromList==='saved-back-cover-stuck'){
      await until(()=>d.querySelector('.wrapper[aria-hidden=true]'));
      await wait(500);
      assert.equal(saves+opened+sent.length,0);
      d.querySelector('.wrapper').removeAttribute('aria-hidden');
    }
    if(fromList==='saved-back-cover-number'){
      const reason=/文號、原函或編輯頁已變更/;
      const bar=()=>list.document.getElementById('gw-ntpc-bar').textContent;
      await until(()=>bar().includes('小幫手本次未按送出'),5000);
      assert.match(bar(),reason);
      assert.equal(steps.filter(s=>s==='GWL_RESULT').length,1);
      assert.equal(steps.includes('GWS_START'),false);
      assert.equal(edits+saves+opened+grids+sent.length+reloads,0);

      assert.equal(edits+saves+opened+grids+sent.length+reloads,0);
      removed.fire(1);return;
    }
    if(fromList==='saved-back-uncertain'||fromList==='saved-back-reject'){
      const bar=()=>list.document.getElementById('gw-ntpc-bar').textContent;
      await until(()=>bar().includes('尚未確認陳核成功'),9000);
      assert.match(bar(),/勿重送/);
      assert.doesNotMatch(bar(),/未按送出/);
      const reason=/原頁或文號已更換/;
      assert.match(el('.status').textContent,reason);
      assert.equal(sent.length,1);
      assert.equal(reloads+saves+edits+closed.length,0);
      removed.fire(2);removed.fire(1);return;
    }
    if(trialOnly){
      await until(()=>steps.includes('ready') && list.document.getElementById('gw-ntpc-bar')?.textContent.includes('測試停在送出前'),10000);
      assert.equal(edits+saves+sent.length+reloads,0);
      assert.equal(input.textContent.trim(),returned?'':op);
      assert.equal(grids,0);assert.equal(opened,1);
      assert.equal(d.querySelector('.wrapper.l-a4[aria-hidden=true],.k-overlay,#tempPopWindow'),null);
      assert.equal(steps.includes('NTPC_STAT'),false);
      assert.equal(steps.includes('GWL_TRIAL'),true);
      assert.equal(steps.includes('GWL_RESUME'),false);
      assert.equal(main.GW_SPEED_DISPATCH.attempted(no),false);
      if(count){
        const right=routed.getElementById(p+'dlReadUsr_RightListBox');
        assert.deepEqual([...right.options].map(o=>prefilled?o.text:o.text.split('_')[1]),people.slice(0,count).map(t=>t.unit));
        if(prefilled)assert.deepEqual(steps.filter(s=>['reuse','person','move'].includes(s)),['reuse']);
        assert.equal(routed.getElementById(p+'rdoFlow').checked,count===1);
        assert.equal(routed.getElementById(p+'rdoSub').checked,count===2);
      }
      removed.fire(2);removed.fire(1);return;
    }
    if(savedFlow && !['saved','saved-unconfirmed'].includes(fromList) && !returned){
      await until(()=>/失效|找不到可沿用|無法確認已存/.test(el('.status').textContent),8200);
      assert.equal(input.textContent.trim(),resume?op:'');
      assert.equal(edits+saves+opened+sent.length,0);
      assert.equal(steps.includes('GWS_START'),false);
      removed.fire(1);
      return;
    }
    if(!savedFlow && !['send','changed'].includes(fromList)){
      await until(()=>fromList==='draft'?input.textContent.trim()===op:
        /失效|原稿|無法|暫停|覆寫/.test(el('.status').textContent));
      assert.equal(input.textContent.trim(),fromList==='draft'?op:'');
      if(pick && fromList==='draft')assert.equal(el('.co-input').value,'示範處｜示範甲');
      assert.equal(saves,0); assert.equal(opened,0); assert.equal(sent.length,0);
      assert.equal(steps.includes('GWS_START'),false);
      assert.equal(steps.includes('NTPC_STAT'),false);
      assert.equal(reloads,0);
      if(fromList==='draft'){
        if(replaceDraft)assert.equal(edits,1);
        await until(()=>list.document.getElementById('gw-ntpc-bar').textContent.includes('已填入並核對擬辦'));
        assert.equal(steps.filter(s=>s==='GWL_RESULT').length,1);
        assert.equal(reloads,0);
      }
      removed.fire(1);
      return;
    }
    if(pick && count===1)list.document.body.insertAdjacentHTML('beforeend','<input type="checkbox" checked>');
    if(pick && count===2){
      if(savedFlow)list.document.dispatchEvent(new list.Event('input'));
      else list.document.querySelector('a.mainlink').href='https://example.invalid/not-inbox';
    }
    if(coRedraw){
      await until(()=>steps.includes('GWS_END'));
      assert.equal(sent.length,1,steps.join('/')+' '+el('.status').textContent);
    }
    await until(()=>steps.includes('GWS_END') && /系統回報.+成功|傳送結果待查/.test(el('.status').textContent),9500);
    assert.match(el('.status').textContent,/系統回報.+成功/);
    await until(()=>list.document.getElementById('gw-ntpc-bar').textContent.includes('系統回報'));
    const resultText=no+' 系統回報'+['陳核','順會','並會'][count]+'成功';
    assert.ok(list.document.getElementById('gw-ntpc-bar').textContent.includes(resultText));
    assert.equal(reloads,pick?0:1);
    assert.equal(steps.filter(s=>s==='GWL_RESULT').length,1);
    if(!pick){
      const again=page(require('./ntpc-clerk-page').page(),host+'/NTPC_SOD20/OD40/'+suffix,3);
      inbox(again);
      if(count!==1)again.document.querySelector('[id$="_CNO_CODE"] > a').textContent='1159900002';
      inject(again);
      const bar=()=>again.document.getElementById('gw-ntpc-bar')?.textContent||'';
      await until(()=>bar().includes(resultText));
      assert.match(bar(),count===1?/仍列在承辦清單/:/已更新待辦理區/);
      if(count===2){
        again.document.querySelector('[id$="_CNO_CODE"] > a').textContent=no;
        await until(()=>bar().includes('仍列在承辦清單'));
      }
      assert.equal(reloads,1);
    }
    assert.equal(input.textContent.trim(),returned?'':op);
    if(replaceDraft)assert.equal(edits,1);
    if(noticeMode==='同案' || native)
      await until(()=>editorCloses===1,1900);
    if(returned)assert.equal(el('.opinion-draft').value,'一、測試原擬辦。\n二、請會相關單位。\n三、依限辦理。\n四、文陳閱後存查。');
  } else {
  inject(main);
  await wait(25);
  press('.fab-sign');
  function edit(sel,value) {el(sel).value=value;el(sel).dispatchEvent(new main.Event('input'));}
  if(!resume) edit('.opinion-draft',op);
  if(pick) {
    assert.equal(el('.co-input').value,'');
    addPerson(el('.co-picker'),0);
    assert.equal(el('.co-input').value,'示範處｜示範甲');
    assert.equal(el('.co-picker').options[1].disabled,true);
    assert.equal(el('.send-draft').textContent,'一鍵順會');
    press('.co-clear');
    assert.equal(el('.co-input').value,'');
    assert.equal(el('.send-draft').textContent,'一鍵陳核');
    edit('.co-input','示範處｜示範甲');
    addPerson(el('.co-picker'),1);
    assert.equal(el('.co-input').value,'示範處｜示範甲\n示範室｜示範乙');
    assert.equal(el('.send-draft').textContent,'一鍵並會');
  } else edit('.co-input',['示範處｜示範甲','示範室｜示範乙'].slice(0,count).join('\n'));
  const trigger=saveOnly?'.save-draft':'.send-draft';
  assert.equal(el(trigger).disabled,false,el('.status').textContent);
  const result=press(trigger);
  await press(trigger);
  await result;
  }
  if(saveOnly && noticeMode==='原函節點'){
    assert.equal(saves,1);assert.equal(sent.length,0);assert.deepEqual(closed,['存檔作業完成']);return;
  }
  if(saveOnly && native){
    assert.equal(saves,1);
    assert.equal(opened+sent.length,0);
    assert.deepEqual(closed,['存檔成功！'],el('.status').textContent);
    assert.equal(d.querySelector('.wrapper[aria-hidden=true],.k-overlay,.k-window-content'),null);
    assert.match(el('.status').textContent,/存檔完成|已存檔/);
    assert.equal(el('.opinion-draft').value,op);
    assert.ok(el('.subject').textContent.includes('示範研習'));
    return;
  }
  if(noticeMode==='關閉無反應'){
    d.querySelector('.k-window').classList.add('k-state-focused-after-click');
    await wait(250);
    assert.match(el('.status').textContent,/系統回報陳核成功.*只按「關閉」/);
    assert.deepEqual(closed,['陳核作業成功']);
    assert.equal(reportedBeforeClose,true);
    assert.equal(sent.length,1);
    assert.equal(steps.filter(s=>s==='NTPC_STAT').length,1);
    d.querySelector('.desktop-title').textContent='公文文號：1159900002';
    await wait(250);
    assert.doesNotMatch(el('.status').textContent,/系統回報陳核成功/);
    assert.equal(sent.length,1);
    return;
  }
  if(['關閉前換案','關閉前換窗'].includes(noticeMode)){
    assert.equal(sent.length,1);
    assert.deepEqual(closed,noticeMode==='關閉前換窗'?['陳核作業成功']:[],'同案重畫後仍關閉，換案不關');
    assert.equal(steps.filter(s=>s==='NTPC_STAT').length,1);
    return;
  }
  if(saveOnly && noticeMode==='意見'){
    assert.equal(saves,1);
    assert.equal(sent.length,0);
    assert.deepEqual(closed,['存檔作業完成']);
    assert.equal(input.textContent,'其他擬辦意見。');
    return;
  }
  if(noticeMode && (saveOnly || noticeMode!=='意見') && !['送後重繪改稿','送後重繪無歷程','送後重繪歷程不同','同案','附件晚恢復','送後重繪','送後重繪唯讀','送後重繪稍後補上','淡入','延後遮罩','整窗先到','慢速關閉鍵'].includes(noticeMode) && !native && !noticeMode.startsWith('回流收尾')){
    assert.equal(saves,saveOnly?1:0);
    assert.equal(opened,saveOnly?0:1);
    assert.equal(sent.length,saveOnly?0:1);
    assert.deepEqual(closed,[]);
    assert.ok(d.querySelector('.k-window-content'));
    assert.doesNotMatch(el('.status').textContent,/系統回報.+成功/);
    assert.equal(steps.includes('NTPC_STAT'),false);
    return;
  }
  if(noticeMode){
    assert.deepEqual(closed,[count?'送出會辦作業成功':'陳核作業成功']);
    if(fromList)assert.equal(reportedBeforeClose,true,'關閉成功提示之前先回報清單，避免原頁重載漏報');
    assert.equal(d.querySelector('.wrapper[aria-hidden=true],.k-overlay,.k-window-content'),null);
  }
  if(native){
    assert.equal(edits,1);
    assert.equal(grids,0);
    assert.equal(steps.filter(x=>x==='GWL_START').length,1);
    assert.equal(steps.includes('GWL_RESUME'),false);
    assert.equal(el('.opinion-draft').value,op);
    assert.ok(el('.subject').textContent.includes('示範研習'));
  }
  if(savedFlow){
    assert.equal(edits,0);assert.equal(grids,0);
    assert.equal(steps.filter(s=>s==='GWL_RESUME').length,1);
    assert.equal(steps.includes('GWL_START'),false);
  }
  assert.equal(saves,0,el('.status').textContent);
  assert.equal(opened,1,el('.status').textContent);
  assert.deepEqual(sent,[[count?'送出會辦':'確定',count,count===2]],steps.join('/')+' '+el('.status').textContent);
  assert.match(el('.status').textContent,/系統回報.+成功/);
  if(prefilled && count){
    assert.equal(steps.filter(x=>x==='reuse').length,1);
    assert.equal(steps.some(x=>['department','person','move'].includes(x)),false);
  }
  assert.equal(steps.filter(x=>x==='ready').length,1);
  assert.deepEqual(steps.filter(x=>!['GWL_RESULT','GWL_RECHECK'].includes(x)).slice(-2),['NTPC_STAT','GWS_END']);
  if(!fromList)assert.equal(steps.includes('GWL_RESULT'),false);
  assert.equal(steps.filter(x=>x==='NTPC_STAT').length,1);
}
for(const group of ['audit','supervisor']){
  if(group==='audit')for(const count of [1,2])test('主任另會 · '+group+' '+count,{timeout:13500},
    t=>simulate(t,count,false,group+'-auto-consult',true,'手冊完成',false,false,count===2,true));
  for(const mode of group==='audit'?['submit','finish']:['finish'])test('主任手冊回報 · '+group+' '+mode,{timeout:13000},
    t=>simulate(t,0,false,group+'-auto-'+mode,false,'手冊完成'));
  if(group==='audit')test('主任原站會辦 · '+group,t=>simulate(t,1,false,group+'-auto-tool'));
}
test('主任原站變更陳核流程',t=>simulate(t,0,false,'audit-auto-change'));
for(const count of [1,2])test('主任另會 · 承辦會畢後另選本輪人員、保留兩筆承辦與兩筆會辦 · '+count,
  {timeout:13500},t=>simulate(t,count,false,'audit-auto-consult',true,'承辦會畢後主任另會'));
test('主任陳核失敗不回報成功、不關窗',t=>simulate(t,0,false,'audit-auto-submit',false,'未成功'));
for(const group of ['audit','supervisor'])for(const mode of group==='supervisor'?['finish']:['finish','submit']){
  test('主管批次整合 · '+group+' '+mode,{timeout:14000},t=>simulate(t,0,false,group+'-auto-batch-'+mode+'-prior',false,'同案',true));
}
for(const group of ['audit','supervisor','review'])for(const mode of group==='supervisor'?['finish']:['finish','submit']){
  test('實機樣式 · '+group+' '+mode,{timeout:16000},t=>simulate(t,0,false,group+'-auto-'+(group==='review'?'':'batch-')+mode,false,'可見但標隱藏',true));
}
test('主管重畫 · 決行確認窗重建原函元件',t=>simulate(t,0,false,'audit-auto-batch-finish-confirm',false,'決行確認重畫',true));
for(const route of ['audit-auto-batch-finish','audit-auto-batch-submit','supervisor-auto-batch-finish','audit-auto-submit'])
  test('主管重畫 · 同案抬頭及本文重新建立 '+route,{timeout:14000},t=>simulate(t,0,false,route,false,'主管重畫',true));
for(const mode of ['finish','submit'])test('主管批次整合 · 原函交接時轉到背景 '+mode,
  t=>simulate(t,0,false,'audit-auto-batch-'+mode,false,'原函背景',true));
test('主管批次整合 · 原站未成功不關窗',t=>simulate(t,0,false,'audit-auto-batch-submit',false,'未成功'));
for(const group of ['audit','supervisor'])for(const mode of group==='audit'?
    ['finish','submit','finish-prior','submit-prior','finish-confirm','finish-other','finish-mismatch','finish-missingfile','finish-redraw','finish-readonly','finish-changed','submit-reload']:
    ['finish-confirm','finish-prior']){
  test('主管快捷流程 · '+group+' '+mode,{timeout:13000},t=>simulate(t,0,false,group+'-auto-'+mode,false,'同案',true));
}
for(const group of ['audit','supervisor']){
  for(const mode of group==='supervisor'?['finish']:['finish','submit']){
    for(const note of ['已手打','交接中手打','先快填'])
      test('主管覆蓋 · '+group+' '+mode+' '+note,{timeout:15000},t=>simulate(t,0,false,group+'-auto-'+mode,false,note,true));
  }
  if(group==='audit')for(const count of [1,2])for(const note of ['已手打','先快填'])
    test('主任另會覆蓋 · '+group+' '+count+' '+note,{timeout:15000},
      t=>simulate(t,count,false,group+'-auto-consult',true,note,false,false,count===2));
}
for(const mode of ['finish','submit'])
  for(const note of ['已手打','交接中手打','先快填'])
    test('內會覆蓋 · '+mode+' '+note,{timeout:15000},t=>simulate(t,0,false,'review-auto-'+mode,false,note,true));
for(const mode of ['finish','submit','finish-prior','submit-prior','finish-confirm','finish-other','finish-redraw','submit-custom',
  'finish-changed','finish-reload','submit-secondary','finish-nohistory','submit-nohistory'])
  test('內會自動流程 · '+mode,{timeout:13000},t=>simulate(t,0,false,'review-auto-'+mode,false,'同案',true));
for(const count of [1,2]){
  test('抽回再會辦，沿用已存擬辦及原站既有名單 · '+count,
    {timeout:15000},t=>simulate(t,count,true,'saved',true,'同案',true,false,true));
  test('抽回再會辦，試跑核對既有名單後停在送件前 · '+count,
    {timeout:15000},t=>simulate(t,count,true,'saved-trial',true,'',false,false,true));
}
for(const [i,label] of ['陳核','順會','並會'].entries()){
  test('換範本只改寫一次，沿用既有人員自動'+label+'成功並關窗',
    {timeout:16000},t=>simulate(t,i,false,'send',i>0,'同案',true,false,i>0,true));
}
test('換範本且關閉自動傳送，只替換不存不送',
  {timeout:9500},t=>simulate(t,0,false,'draft',false,'',false,false,false,true));
for(const mode of ['redraw-letter','redraw-cover','redraw-busy','redraw','redraw-changed','redraw-edit']){
  test('抽回再陳核 · 明選新範本覆蓋舊稿 · '+mode,{timeout:16000},
    t=>simulate(t,0,false,'send',false,/changed|edit/.test(mode)?'':'同案',true,false,mode,true));
}
for(const [mode,count,resume] of [['redraw-letter',1,false],['redraw-cover',1,false],['redraw',1,true],['redraw',2,false],
    ['redraw-mismatch',1,false],['redraw-changed',1,false],['redraw-edit',1,false]]){
  test('已有人員開窗重繪 · '+mode+' '+count,{timeout:13000},
    t=>simulate(t,count,resume,resume?'saved':'send',true,['redraw','redraw-letter','redraw-cover'].includes(mode)?'同案':'',true,false,mode,!resume));
}
test('已有人員開窗重繪 · 試跑不送出',{timeout:13000},
  t=>simulate(t,1,true,'saved-trial',true,'',false,false,'redraw'));
test('抽回再會辦，右側同名不同帳號保留列表並回報原因，未送出',
  {timeout:11000},t=>simulate(t,1,false,'send',true,'',false,false,'mismatch'));
for(const count of [1,2])test('抽回再會辦，原站已選完整名單，從承辦列沿用並自動完成一次 · '+count,
  {timeout:16000},t=>simulate(t,count,false,'send',true,'同案',true,false,true));
for (const [i,label] of ['陳核','順會','跨處室並會'].entries()) {
  test('整合實際面板、背景、流程及回報，連按只執行一次 · '+label,{timeout:12000},t=>simulate(t,i,false));
}
for(const [i,route] of ['陳核','順會','並會'].entries()){
  test('送後重繪個人意見欄 · 同案成功直接關閉 · '+route,{timeout:16000},
    t=>simulate(t,i,false,'send',false,'送後重繪',true));
}
for(const [i,route] of ['順會','並會'].entries())
  test('原站成功通知分段更新 · '+route,{timeout:16000},t=>simulate(t,i+1,false,'send',false,'延後遮罩',true));
for(const mode of ['關閉前換案','關閉前換窗'])
  test('原站成功通知分段更新 · '+mode,{timeout:12000},t=>simulate(t,0,false,null,false,mode,true));
for(const mode of ['淡入','延後遮罩','整窗先到','慢速關閉鍵','關閉無反應','回流收尾淡入'])
  test('原站成功通知分段更新 · '+mode,{timeout:16000},t=>mode.startsWith('回流')?
    simulate(t,0,true,'saved-back-end',false,mode,true):simulate(t,0,false,'send',false,mode,true));
test('送後重繪唯讀 · 只接受本次原稿及成功回報',{timeout:16000},
  t=>simulate(t,0,false,'send',false,'送後重繪唯讀',true));
test('送後重繪稍後補上 · 成功提示先到，不等歷程就關閉',{timeout:16000},
  t=>simulate(t,0,false,'send',false,'送後重繪稍後補上',true));
for(const reason of ['改稿','無歷程','歷程不同'])
  test('送後重繪原稿無法對應 · 原站成功即關閉，不補送 · '+reason,{timeout:12000},
    t=>simulate(t,0,false,null,false,'送後重繪'+reason,true));
test('接續已存擬辦，不覆寫也不再存一次',{timeout:12000},t=>simulate(t,0,true));
test('Kendo 遮罩下新稿直接陳核，僅關閉陳核成功提示',{timeout:12000},
  t=>simulate(t,0,false,null,false,'同案'));
test('手動選填入並存檔，裝飾遮罩下只關閉存檔成功提示，保留擬辦與主旨',{timeout:12000},
  t=>simulate(t,0,false,null,false,'原生接續',true,true));
for(const [i,route] of ['陳核','順會','並會'].entries())
  test('Kendo 遮罩下沿用已存擬辦，核對清單回報及關閉成功提示 · '+route,{timeout:15000},
    t=>simulate(t,i,true,'saved',i>0,'同案'));
test('Kendo 成功時原站重寫意見，照常關閉陳核成功通知',{timeout:12000},
  t=>simulate(t,0,true,null,false,'意見',true));
for(const resume of [false,true])for(const change of resume?['文號']:['文號','意見','原函節點'])
  test('Kendo 遮罩下'+(resume?'送件':'存檔')+'提示出現時更換'+change+(change!=='文號'?'，同案仍收尾':'，不能採信或重試'),{timeout:20000},
    t=>simulate(t,0,resume,null,false,change,true,!resume));
for(const [i,route] of ['陳核','順會','並會'].entries())
  test('清單選範本直接傳送，裝飾遮罩下不開附件表並關閉成功提示 · '+route,
    {timeout:16000},t=>simulate(t,i,false,'send',i>0,'原生接續',true));
for(const [i,route] of ['陳核','順會','並會'].entries())
  test('一次選範本，原生警示圖示、延遲關閉鍵、附件重繪、加簽及自動收尾 · '+route,
    {timeout:16000},t=>simulate(t,i,false,'send',i>0,'原生接續'));
for(const [i,route] of ['陳核','順會','並會'].entries())
  test('簽辦測試流程，首次開案至傳送前，零改寫或送件 · '+route,{timeout:14500},t=>simulate(t,i,true,'saved-trial',i>0));
for(const [i,route] of ['陳核','順會','跨處室並會'].entries()) {
  test('承辦清單選範本到新 SPEED 及結果回報，免第二次確認 · '+route,{timeout:14000},t=>simulate(t,i,false,'send'));
}
for(const [kind,label] of Object.entries({draft:'取消自動傳送，只填不存',changed:'範本已變動',moved:'原函文號不符'})) {
  test('承辦清單到新 SPEED · '+label,{timeout:9000},t=>simulate(t,0,false,kind));
}

for(const role of ['review','supervisor','audit']) test('只快填覆蓋已開原函 · '+role,{timeout:12000},t=>simulate(t,2,false,role,false,'已手打'));
for(const [mode,label] of Object.entries({review:'內會',supervisor:'主管會核','review-direct':'一鍵內會','supervisor-direct':'一鍵會核','review-direct-reload':'一鍵內會重載','supervisor-direct-reload':'一鍵會核重載','review-prior':'覆蓋原稿','supervisor-prior':'主管覆蓋原稿','review-moved':'換案停止'})){
  test('受會清單到 SPEED 只快填個人意見，不存不傳 · '+label,{timeout:9500},t=>simulate(t,2,false,mode));
}
test('SPEED 從下拉追加、清除及手填混用，確認模擬並會對象',{timeout:12000},t=>simulate(t,2,false,null,true));
for(const [mode,count,label] of [['send',1,'順會'],['send',2,'跨處室並會'],['draft',1,'只填不送'],
  ['missing',1,'人員已移除'],['changed',1,'範本改動'],['moved',1,'文號不符']]) {
  test('選範本前下拉改選本案會辦人員，核對 SPEED 與背景 · '+label,
    {timeout:14000},t=>simulate(t,count,false,mode,true));
}

for (const [i,label] of ['陳核','順會','並會'].entries()) {
  test('沿用已存擬辦，不套另一範本，不開附件表直接傳送 · '+label,{timeout:15000},t=>simulate(t,i,true,'saved',i>0));
}
test('會畢回流 · 本人四行擬辦僅在歷程，空欄不重填、不另存、只陳核一次', {timeout:16000},
  t=>simulate(t,0,true,'saved-back',false,'同案',true));
test('會畢回流 · 兩項中文說明共用括號，不等第二件連結就陳核一次，自動關閉提示', {timeout:16000},
  t=>simulate(t,0,true,'saved-back-group',false,'同案',true));
test('會畢回流 · 測試陳核僅核對下一關、空欄不重填、不存檔及不送出', {timeout:16000},
  t=>simulate(t,0,true,'saved-back-trial'));
for(const kind of ['partial','cover'])
  test('會畢回流 · 說明缺少標記、保留原稿且只陳核一次 · '+kind,{timeout:16000},
    t=>simulate(t,0,true,'saved-back-'+kind,false,'同案',true));
test('會畢回流 · 同文號遮罩下主旨更新，沿用原稿只陳核一次並關窗',{timeout:16000},
  t=>simulate(t,0,true,'saved-back-cover-changed',false,'同案',true));
for(const kind of ['hide','cover-number','cover-replaced','cover-stuck'])
  test('會畢回流 · 同案重畫繼續、換文號停止 · '+kind,{timeout:22000},
    t=>simulate(t,0,true,'saved-back-'+kind,false,'同案',true));
test('會畢回流 · 同案原函重建仍辨識成功並關窗一次',{timeout:16000},
  t=>simulate(t,0,true,'saved-back-end',false,'回流收尾原函節點',true));
for(const mode of ['重建','唯讀','重畫','重畫訊息','顯示全部','換人','異文','添列','撤欄','改稿','摺疊異文'])
  test('會畢收尾 · 只認本次成功、回報清單、關閉一次 · '+mode,{timeout:16000},
    t=>simulate(t,0,true,'saved-back-end',false,'回流收尾'+mode,true));
for(const mode of ['換案'])
  test('會畢收尾 · 資料無法對應，不關閉、不重送 · '+mode,{timeout:16000},
    t=>simulate(t,0,true,'saved-back-reject',false,'回流收尾'+mode,true));
test('沿用已存擬辦，歷程文字不同仍直接陳核一次',{timeout:14000},t=>simulate(t,0,true,'saved-unconfirmed'));
for (const [kind,count] of [['saved-empty',0],['saved-missing',1]]) {
  test('沿用已存擬辦，空白或會辦對象消失不送 · '+kind,{timeout:14000},
    t=>simulate(t,count,kind!=='saved-empty',kind,count>0));
}
