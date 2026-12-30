// 載入正式清單、背景、判存和原函讀取器，只在記憶體使用虛構網站，無網路。
'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {readFileSync}=require('node:fs');
const {randomUUID}=require('node:crypto');
const vm=require('node:vm');
const read=file=>readFileSync(require('node:path').join(__dirname,'../extension',file),'utf8');
const manifest=JSON.parse(read('manifest.json'));
const id='a'.repeat(32),host='https://doc2-4.ntpc.gov.tw',url=manifest.content_scripts[0].matches[0];
const editor=manifest.content_scripts[2].matches[0],annotation=host+'/NTPC_SOD20/ODCM/Demo.aspx';
const ext={id,url:'chrome-extension://'+id+'/background.js'};
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function event(){
  const set=new Set();
  return {addListener:f=>set.add(f),removeListener:f=>set.delete(f),fire:(...args)=>{for(const f of set)f(...args);},
    call:(m,s)=>new Promise(resolve=>{
      let wait=false;
      for(const f of set)if(f(m,s,resolve)===true)wait=true;
      if(!wait)resolve(null);
    })};
}
function fixture(t,mode){
  const tabs=new Map(),calls=[],actions=[],errors=[],labels=new Map();
  let next=1,doc,latest,updates=0,switches=0,menu,click=new WeakMap();
  const cases=Array.from({length:mode==='longList'?13:3},(_,i)=>String(1159900001+i));
  const reconnect=mode.startsWith('resume');
  const supervisor=mode.startsWith('manager')?(mode.includes('Co')?'SubPreFlowArea':'WaitAuditArea'):null;
  const consult=!!supervisor||mode.startsWith('consult'),filters=[];
  const verifyBatch=mode.startsWith('emptyVerifyBatch');
  const nativeForm=reconnect || mode.startsWith('empty') || mode==='postback'||mode==='notifyEarly';
  const subject=no=>(reconnect||mode==='emptyFunds'||mode==='postback'?'測試經費調整案':mode==='emptyWorkshop'||mode.startsWith('emptyVerify')||mode.startsWith('emptyRead')?'測試教師研習':mode==='notifyEarly'?'測試教師活動與課務':'測試主題')+no.slice(-1);
  let finishCheck;
  const focused=[],progress=[];
  let registered;
  const saved={},stats={},changes=event();
  const storage={get:async k=>({[k]:k==='gwStats'?stats.local:saved[k]}),set:async delta=>{
    for(const [key,value] of Object.entries(delta)){
      if(key==='gwStats'){stats.local=structuredClone(value);continue;}
      assert.ok(key.startsWith('ntpcArchive'));
      saved[key]=structuredClone(value);
      changes.fire({[key]:{newValue:saved[key]}},'local');
    }
  }};
  const api={runtime:{id,onInstalled:event(),onMessage:event()},action:{onClicked:event()},
    storage:{local:storage},tabs:{onCreated:event(),onRemoved:event(),onUpdated:event(),
      query:async()=>[...tabs.values()].map(t=>t.tab),sendMessage:async(n,m,opt)=>{
        if(n!==1 || opt.frameId!==frame && opt.documentId!==tabs.get(n).key)throw Error();
        if(m.type==='GWA_PROGRESS'){latest=m.state;progress.push(m.state.message);}
        return tabs.get(n).window.chrome.runtime.onMessage.call(structuredClone(m),ext);
      }},scripting:{
        getRegisteredContentScripts:async()=>registered?[registered]:[],
        registerContentScripts:async rules=>{
          assert.equal(rules.length,1);
          const [r]=rules,route=host+'/NTPC_SOD20/ODCM/ODCMSETFILLDATA_1.aspx';
          assert.deepEqual([...r.matches],[route,route+'?*']);
          assert.equal(r.runAt,'document_start');
          assert.equal(r.world,'MAIN');assert.equal(r.persistAcrossSessions,false);assert.equal(r.allFrames,false);
          assert.deepEqual([...r.js],['ntpc-archive-notice.js']);
          registered=r;
        },
        unregisterContentScripts:async({ids})=>{assert.equal(registered.id,ids[0]);registered=null;},
        executeScript:async({func,target,args,world,files})=>{
        const r=tabs.get(target.tabId);
        if(!r || target.documentIds && target.documentIds[0]!==r.key)throw Error();
        if(files){
          assert.deepEqual([...files],['parser.js','speed-reader.js','speed-receipt.js']);
          assert.equal(world,'ISOLATED');
          assert.equal(target.documentIds[0],r.key);
          for(const f of files)r.window.eval(read(f));
          calls.push('readers');return [];
        }
        const [phase]=args;
        calls.push(phase);
        if(phase==='preview' && ['managerLive','consultLive','peekLive'].includes(mode) && !r.started){
          r.started=true;
          const d=r.window.document;
          // SPEED 先畫出右欄，原函本文和標題可能較晚才重排。
          r.window.setTimeout(()=>{
            const body=d.querySelector('.ContentEditor');
            body.append('補排原函頁尾');
            if(target.tabId===4 || mode!=='managerLive'){
              for(const sel of ['.desktop-title','.ContentEditor']){
                const el=d.querySelector(sel);el.replaceWith(el.cloneNode(true));
              }
            }
          },95);
        }
        if(mode==='emptyReadRebind' && ['prepare','confirm'].includes(phase)){
          r.key=randomUUID();
          if(phase==='prepare')delete r.window.GW_ARCHIVE_ACTIVE;
        }
        if(phase==='confirm' && mode.startsWith('emptyReadRepaint')){
          const d=r.window.document;
          d.querySelector('input[value="10"]').value='5';
          d.body.append(d.querySelector('button').cloneNode(true));
        }
        if(phase==='prepare' && mode==='emptyVerifyBatchCache' && !r.prepared){
          r.prepared=true;
          const source=r.window.document.querySelector('.ContentEditor'), parent=source.parentNode;
          source.remove();
          setTimeout(()=>parent.append(source),300);
        }
        if(phase==='confirm' && mode==='emptyVerifyBatchCache' && !r.redrawn){
          r.redrawn=true;
          const d=r.window.document, button=d.querySelector('button');
          button.remove();
          d.querySelector('table').insertAdjacentHTML('beforeend','<tr><td>主旨</td><td>示範</td></tr>');
          setTimeout(()=>d.body.append(button),310);
        }
        if(phase==='confirm' && mode==='emptyReadConfirmMismatch')
          r.window.document.querySelector('tr td:nth-child(2)').textContent='1159900099';
        if(phase==='editor' && mode==='emptyReadInFlight' && target.tabId===2)await delay(250);
        assert.equal(world,phase==='confirm'?'MAIN':'ISOLATED');
        let result;
        try{result=await r.window.eval('('+func.toString()+')')(...structuredClone(args));}
        catch(e){errors.push(String(e));throw e;}
        if(phase==='preview' && ['managerExisting','managerRedraw','managerCo','peekLive'].includes(mode)){
          const banner=r.window.document.querySelector('#gw-reading-banner');
          if(mode==='managerExisting')assert.equal(banner,null);
          else{
            assert.ok(banner);
            assert.equal(banner.style.pointerEvents,'none');
            assert.match(banner.textContent,mode==='peekLive'?/正在讀取主管批示/:/正在讀取承辦與會辦意見/);
            assert.match(banner.textContent,/[123] \/ 3.*自動關閉.*不用操作/);
          }
        }
        if(mode==='emptyVerifyBatchAria' && phase==='result' && result?.afterConfirm){
          const old=r.window.document.querySelector('#close-kendo-modal'),fresh=old.cloneNode(true);
          fresh.onclick=old.onclick;
          old.onclick=()=>errors.push('點到已被替換的按鈕');
          old.replaceWith(fresh);
        }
        if(phase==='preview' && target.tabId===3){
          const d=r.window.document;
          if(mode==='peekLostReply')throw Error('response lost');
          if(mode==='peekHang')return new Promise(()=>{});
          if(mode==='peekRerender'){
            for(const sel of ['.desktop-title','.ContentEditor']){
              const el=d.querySelector(sel);el.replaceWith(el.cloneNode(true));
            }
          }
          if(mode==='peekMask'){
            const mask=d.createElement('div');mask.className='k-loading-mask';d.body.append(mask);
            r.window.setTimeout(()=>mask.remove(),280);
          }
        }
        return [{result:structuredClone(result),frameId:0,documentId:r.key}];
      }}};
  api.tabs.get=async n=>tabs.get(n)?.tab;
  api.tabs.remove=async n=>{
    const r=tabs.get(n);
    if(!r || n!==3 || !['peekIgnored','peekFailed','peekNoBody','peekLostReply','peekHang','peekRetry'].includes(mode)){
      errors.push('誤關分頁 '+n);return;
    }
    actions.push('補關'+n);
    if(mode==='peekRetry' && actions.filter(a=>a==='補關3').length===1)throw Error('tab busy');
    tabs.delete(n);
    api.tabs.onRemoved.fire(n);
  };
  api.windows={update:async (id,opts)=>{assert.equal(opts.focused,true);focused.push(id);}};
  const temporary={};
  if(consult||mode==='session'||mode==='leaders'||mode==='storageFailure')api.storage.session={
    get:async k=>{if(mode==='storageFailure')throw Error('storage unavailable');return structuredClone({[k]:temporary[k]});},
    set:async v=>{if(mode==='storageFailure')throw Error('storage unavailable');Object.assign(temporary,structuredClone(v));},
    remove:async k=>{delete temporary[k];}
  };
  let bg,frame=0;
  function boot(){
    api.runtime.onMessage=event();
    api.tabs.onRemoved=event();
    api.tabs.onCreated=event();
    api.tabs.onUpdated=event();
    // 背景的八小時暫存計時器不應在測試結束後繼續占用 Node。
    bg=vm.createContext({URL,chrome:api,crypto:{randomUUID},setTimeout:(fn,ms,...args)=>{
      const timer=setTimeout(fn,ms,...args);
      if(ms>=180000)timer.unref();
      return timer;
    },clearTimeout,
      // 未開窗案例縮短等待，仍經過正式的逾時處理。
      importScripts:name=>vm.runInContext(mode==='emptyReadNoForm' ? read(name).replace('ms=180000','ms=2000') : read(name),bg)});
    vm.runInContext(read('background.js'),bg);
  }
  boot();
  function page(html,link,n,parent){
    const w=new JSDOM(html,{url:link,pretendToBeVisual:true,runScripts:'outside-only'}).window;
    const oldClose=w.close.bind(w);
    t.after(oldClose);
    w.fetch=w.open=w.XMLHttpRequest.prototype.open=w.confirm=()=>errors.push('禁止連線');
    w.alert=()=>errors.push('未知原生對話框');
    const tab={url:link,id:n,status:'complete',openerTabId:parent,active:true,windowId:100+n},key=randomUUID();
    const origin={id,url:link,origin:host,frameId:0,tab,documentId:key};
    if(frame && n===1){
      origin.frameId=frame;
      tab.url=host+'/ntpc_sod20/OdMainFrame.aspx';
    }
    const proto=w.HTMLElement.prototype,attach=proto.attachShadow,on=proto.addEventListener,style=w.getComputedStyle.bind(w);
    proto.getClientRects=function(){return this.isConnected && !this.closest('[hidden]')?[{}]:[];};
    proto.attachShadow=function(o){const root=attach.call(this,o);if(this.className==='gw-ntpc-archive-dialog')menu=root;
      if(['gw-ntpc-decision','gw-ntpc-consult','gw-ntpc-review-notes'].includes(this.className))labels.set(this.closest('tr').querySelector('a').textContent,root);
      return root;};
    proto.addEventListener=function(type,fn,...rest){if(type==='click')click.set(this,fn);on.call(this,type,fn,...rest);};
    w.getComputedStyle=(e,pseudo)=>pseudo?{content:e.dataset.before?JSON.stringify(e.dataset.before):'none'}:style(e);
    w.chrome={runtime:{id,getManifest:()=>manifest,onMessage:event(),sendMessage:m=>{
      if(m.type==='GWA_CONTROL' && m.action==='start' && m.items.some(x=>'notified' in x || 'notify' in x))errors.push('判存夾帶通知狀態');
      if(!['GWA_CONTROL','GWA_PEEK','GWA_RESTORE','GWA_RECEIPT'].includes(m.type))return Promise.resolve({ok:false});
      if(m.type==='GWA_PEEK' && (mode.startsWith('empty') || ['batch','single','onlySelect','mail','wrong','alertOnly','partial','all','receiptRedraw','mixed','postback'].includes(mode)))
        return Promise.resolve({ok:true,note:'如擬',docNo:m.docNo,subject:m.subject});
      return api.runtime.onMessage.call(structuredClone(m),origin);
    }},storage:{local:storage,onChanged:changes}};
    tabs.set(n,{window:w,key,tab});
    if((mode==='emptyVerifyBatchAria' && link===annotation) || (['emptyReadLateOpener','peekLoading'].includes(mode) && link===editor)){
      api.tabs.onCreated.fire({...tab,url:'about:blank',openerTabId:undefined});
    }else api.tabs.onCreated.fire(tab);
    return w;
  }
  function form(no,opener,success){
    const html='<button type=button>確定</button><table>'+[
      ['公文文號',mode==='wrong'||mode==='partial'&&updates?'1159900009':no],['主旨',mode.startsWith('emptyReadRepaint')?'測試簡稱':subject(no)],
      ['分類號','<input type=text value=0101><select><option>0101-甲</option><option>0202-乙</option></select>'],
      ['案次號','<input type=text value=1><select><option>1-測試案</option></select>'],
      ['保存年限','<input type=text value=10>'],['併同歸檔紙本類型','<input type=checkbox>紙本來文']
    ].map(([k,v])=>'<tr><td>'+k+'</td><td>'+v+'</td></tr>').join('')+'</table>';
    const w=page(html,nativeForm?host+'/NTPC_SOD20/ODCM/ODCMSETFILLDATA_1.aspx':annotation,++next,opener),d=w.document;
    if(mode==='onlySelect'){
      d.querySelectorAll('input[type=text]')[1].remove();
      d.querySelector('input[type=text]').remove();
    }
    d.querySelector('select').onchange=()=>{d.querySelector('input').value='0202';};
    if(nativeForm){
      d.querySelector('button').id='ctl00_SubPlace_bbtnSAVE';
      const [cls,seq]=d.querySelectorAll('select'),[a,b,y]=d.querySelectorAll('input[type=text]');
      cls.id='ctl00_SubPlace_cboFILE_CODE_drpCodeName';
      seq.id='ctl00_SubPlace_cboFILE_CASE_drpCodeName';
      y.id='ctl00_SubPlace_txtSAVE_YEAR';
      a.value=b.value=y.value='';
      cls.innerHTML='<option></option><option>1102-全盤教育計畫</option><option>1109-教師專業成長</option>'+
        '<option value="opaque">0101－示例分類</option><option disabled>0000-停用</option>';
      if(mode==='emptyReadRenamed')cls.options[2].textContent='1109-測試變更後的分類名稱';
      seq.innerHTML='<option></option>';
      cls.onchange=()=>{
        a.value=cls.selectedOptions[0].textContent.split('-')[0];
        b.value='1';y.value='10';
        if(mode.startsWith('emptyReadRepaint')){
          y.value='5';
          const speed=tabs.get(opener).window.document;
          for(const selector of ['.desktop-title','.ContentEditor']){
            const el=speed.querySelector(selector);el.replaceWith(el.cloneNode(true));
          }
          speed.querySelector('.ContentEditor').append('頁次 1');
        }
        seq.innerHTML='<option>1-測試案</option>';
      };
    }
    if(mode==='postback')w.opener=tabs.get(opener).window;
    d.querySelector('button').onclick=()=>{
      actions.push('確定'+no+' '+(mode==='onlySelect'?d.querySelector('select').selectedOptions[0].textContent.split('-')[0]:d.querySelector('input').value));
      if(mode==='postback'){
        w.dispatchEvent(new w.Event('pagehide'));
        w.alert=()=>errors.push('換頁提示未由同案接手');
        w.eval(read(registered.js[0]));
      }
      if(mode==='emptyVerifyBatchCache'){
        const cell=d.querySelector('tr td:nth-child(2)');
        cell.replaceWith(cell.cloneNode(true));
      }
      w.alert('存檔作業完成');
      if(mode==='alertOnly')return;
      if(mode.startsWith('emptyVerify')){
        tabs.delete(next);
        const owner=tabs.get(opener).window.document;
        owner.body.insertAdjacentHTML('beforeend','<div class="k-window process"><div class="modal-body">加簽處理中，請稍候</div></div>'+
          '<div class="k-window proof"><div class="modal-body">PinCode【注意】PinCode錯誤三次會鎖卡！<input type="password"></div><button>確定</button></div>');
        const proof=owner.querySelector('.proof');
        Object.defineProperty(proof.querySelector('input'),'value',{
          get(){errors.push('讀取驗證欄');throw Error();},set(){errors.push('寫入驗證欄');throw Error();}
        });
        proof.querySelector('button').onclick=()=>errors.push('按下驗證按鈕');
        finishCheck=()=>{
          if(mode==='emptyVerifyBatchRefresh'){
            tabs.delete(opener);api.tabs.onRemoved.fire(opener);
            doc.defaultView.dispatchEvent(new doc.defaultView.Event('pagehide'));updates++;build();
            return;
          }
          if(mode==='emptyVerifyClosed'||mode==='emptyVerifyBatchClosed'){
            tabs.delete(opener);api.tabs.onRemoved.fire(opener);return;
          }
          if(mode==='emptyVerifyBatchNoCard'){
            owner.querySelector('.process').remove();
            proof.querySelector('.modal-body').textContent='未偵測到讀卡機';
            return;
          }
          proof.remove();
          finishCheck=()=>{
            owner.querySelector('.process').remove();
            cases.splice(cases.indexOf(no),1);
            success();
          };
        };
        return;
      }
      cases.splice(cases.indexOf(no),1);
      success();
    };
  }
  function open(no){
    actions.push('開'+no);
    const editorId=++next;
    const content='<body class=editor-normal><div class="noselect desktop-title">公文文號：'+no+'</div>'+
      '<div class=ContentEditor><div data-before="附件：">無</div><ul><li data-before="主旨：">'+subject(no)+'</li>'+
      '<li data-before="說明："><br></li><li><ul><li class=item-1 data-before="一、">示範說明。</li></ul></li></ul></div>'+
      '<ul class="nav-list"><li class=sg-btn><a>核判存查</a></li></ul>'+
      '<div class="aside-mod flow-list active"><ul class=flow-list-group><li class=comment-list-item>示範歷程</li></ul></div>'+
      '<div class="aside-mod comment-list active"><div class="aside-mod-header"></div></div>'+
      '<div class="aside-mod comment-list active"><div class=aside-mod-content><div class=comment-filter>'+
      ['承辦','會辦','核判'].map((x,i)=>'<div class="tag comment-type-'+[2,1,4][i]+'">'+x+'</div>').join('')+
      '</div><ul class=comment-list-group></ul></div></div>';
    const w=page(content,editor,editorId,1),d=w.document;
    if(editorId===2 && mode==='emptyReadLoading')tabs.get(editorId).tab.status='loading';
    if(mode==='openRedraw'){
      doc.defaultView.dispatchEvent(new doc.defaultView.Event('pagehide'));
      updates++;build();
    }
    w.close=()=>{
      assert.equal(d.querySelector('#gw-reading-banner'),null);
      if(editorId===3 && ['peekIgnored','peekFailed','peekNoBody','peekLostReply','peekHang','peekRetry','peekEdit','peekSwap','peekPin','peekRedirect','peekDialog'].includes(mode)){
        actions.push('原頁未關'+no);
        if(mode==='peekEdit')d.body.insertAdjacentHTML('beforeend','<textarea id="flow-opinion-input">尚未儲存</textarea>');
        if(mode==='peekSwap')d.querySelector('.desktop-title').textContent='公文文號：1159900099';
        if(mode==='peekPin')tabs.get(editorId).tab.pinned=true;
        if(mode==='peekRedirect')tabs.get(editorId).key=randomUUID();
        if(mode==='peekDialog')d.body.insertAdjacentHTML('beforeend','<div role="dialog">尚未儲存</div>');
        return;
      }
      tabs.delete(editorId);
      if(!actions.includes('判'+no))actions.push('讀畢關窗'+no);
      if(mode==='redraw'||mode==='consultRedraw'||mode==='managerRedraw'){
        doc.defaultView.dispatchEvent(new doc.defaultView.Event('pagehide'));
        if(++updates<5)build();
      }
    };
    for(const f of ['parser.js','speed-reader.js','speed-receipt.js'])w.eval(read(f));
    assert.equal(w.GW_SPEED_READER.read(d).subject,subject(no));
    if(mode.startsWith('emptyReadRepaint') && latest?.status==='running'){
      d.querySelector('.ContentEditor li').textContent='測試原函主旨與清單不同';
      d.body.insertAdjacentHTML('beforeend','<div id="flow-opinion-input">已存擬辦</div>');
    }
    if(editorId===3 && ['peekBlank','peekLoading'].includes(mode))tabs.get(editorId).tab.status='loading';
    if(editorId===3 && mode==='peekBlank'){
      d.querySelector('.ContentEditor').remove();
      d.querySelector('.desktop-title').remove();
    }
    if(editorId===3 && mode==='peekNoBody')d.querySelector('.ContentEditor').remove();
    if(editorId===3 && mode==='peekFailed')w.GW_SPEED_READER={read:()=>({blocked:true})};
    if(mode==='stale' || mode==='emptyReadMissing'){
      delete w.GW_SPEED_READER;delete w.GongwenParser;delete w.GW_SPEED_RECEIPT;
    }
    const tags=[...d.querySelectorAll('.tag')];
    tags.forEach((b,i)=>b.onclick=()=>{
      if(i===1 && !consult && mode==='allOpinions'){
        for(const el of tags)el.classList.toggle('active',el===b);
        d.querySelector('.comment-list-group').innerHTML=['請轉知。','核銷另辦。'].map((body,j)=>
          '<li class="comment-list-item comment-type-1"><div class=commtent-list-item-head><div class=comment-info><span class=dep>'+['甲處','乙處'][j]+'</span></div></div><div class=commtent-list-item-body>'+body+'</div></li>').join('');
        return;
      }
      if(consult)filters.push([no,i]);
      for(const el of tags)el.classList.toggle('active',el===b);
      if(consult && i===1){
        const list=d.querySelector('.comment-list-group');
        const item=(unit,body)=>'<li class="comment-list-item comment-type-1"><div class=commtent-list-item-head>'+
          '<div class=comment-info><span class=dep>'+unit+'</span><span class=author>測試職務</span></div></div>'+
          '<div class=commtent-list-item-body>'+body+'</div></li>';
        if(mode==='consultEmpty' || supervisor && no.endsWith('2'))list.replaceChildren();
        else {
          if(mode==='managerLive')list.replaceChildren();
          w.setTimeout(()=>{
            list.innerHTML=item('甲處','請辦理測試。<a>...顯示全部</a>')+item('甲處','如擬')+item('乙處','如擬')+
              item('乙處','如擬')+(mode==='consultLong'?item('丙處','長文'.repeat(1100)+'完畢'):'')+
              (mode==='consultMixed'?item('丁處',''):'');
            if(supervisor)list.querySelector('a').onclick=e=>e.target.replaceWith('完整內容。');
          },mode==='managerLive'?950:220);
        }
        return;
      }
      const leave=mode==='leaveNotify'||mode==='leaveOnly';
      const notify=i===1 && mode==='leaveNotify';
      d.querySelector('.comment-list-group').innerHTML=i===1 && !notify?'':'<li class="comment-list-item comment-type-'+[2,1,4][i]+'">'+
        '<div class=commtent-list-item-head><div class=comment-info><span class=author>測試職務</span>'+
        '<span class=date>115/12/22 10:10</span></div></div><div class=commtent-list-item-body>'+
        (i===2?(leave?'核予公假。':'如擬')+'<a>...顯示全部</a>':notify||mode==='mail'||mode==='notifyEarly'?'請通知參加人員。':'閱後存查。')+'</div></li>';
      if((supervisor || mode==='allOpinions') && i===0 && no.endsWith('1')){
        const group=d.querySelector('.comment-list-group');
        for(const note of ['原案補充','原案補充']){
          const row=group.firstElementChild.cloneNode(true);
          row.querySelector('.comment-info').insertAdjacentHTML('afterbegin','<span class=dep>承辦處室</span>');
          row.querySelector('.commtent-list-item-body').innerHTML=note+'<a>...顯示全部</a>';
          row.querySelector('a').onclick=e=>e.target.replaceWith('完整內容。');
          group.append(row);
        }
      }
      if(mode==='missingNote' && no.endsWith('2') && i===2)d.querySelector('.comment-list-group').replaceChildren();
      if(mode==='multiNotes' && i===2){
        d.querySelector('.comment-list-group').innerHTML=['已補正，准予存查','如擬，請轉知'].map(v=>
          '<li class="comment-list-item comment-type-4"><div class=commtent-list-item-body>'+v+'</div></li>').join('');
      }
      if(mode==='leaders' || mode==='leadersDelay' || mode==='leadersReset'){
        const list=d.querySelector('.comment-list-group');
        const row=(title,body)=>'<li class="comment-list-item comment-type-'+(i===0 && title.includes('主任')?3:[2,1,4][i])+'">'+
          '<div class=commtent-list-item-head><div class=comment-info><span class=dep>教務處</span>'+
          '<span class=author>'+title+'-虛構代號</span></div></div><div class=commtent-list-item-body>'+body+'</div></li>';
        if(mode==='leadersReset'){
          const body=d.querySelector('.ContentEditor');
          if(i===2){
            list.innerHTML=row('校長','如擬');
            if(!filters.some(([n])=>n===no)){
              const content=body.innerHTML;
              body.replaceChildren();
              w.setTimeout(()=>{body.innerHTML=content;},550);
            }
          }else if(i===0){
            filters.push([no,!!body.textContent]);
            list.innerHTML=row('教學組長','承辦草稿');
            if(filters.filter(([n])=>n===no).length===1)w.setTimeout(()=>tags[2].click(),270);
            else list.insertAdjacentHTML('beforeend',row('主任','請轉知'));
          }
          return;
        }
        if(mode==='leadersDelay'){
          if(i===2)list.innerHTML=row('校長','如擬');
          if(i===0){
            list.innerHTML=row('教學組長','承辦草稿');
            const owner=list.firstElementChild;
            w.setTimeout(()=>{
              if(owner.isConnected)list.insertAdjacentHTML('beforeend',row('教務主任','如擬'));
            },[0,300,3400,4700][Number(no.slice(-1))]);
          }
          return;
        }
        if(i===2)list.innerHTML=no.endsWith('2')?row('主任','准予公假。'):row('校長','如擬');
        if(i===0){
          list.innerHTML=row('教學組長','承辦草稿')+(no.endsWith('3')?'':row('教務主任','請通知<a>...顯示全部</a>')+row('總務主任（代理）','請留意時限。'));
          const link=list.querySelector('a');
          if(link)link.onclick=()=>link.replaceWith('參加人員。');
        }
      }
      if(['lateDecision','emptyReadLate'].includes(mode) && i===2 && no.endsWith('1')){
        const list=d.querySelector('.comment-list-group'),row=list.firstElementChild;
        row.remove();
        w.setTimeout(()=>list.append(row),800);
      }
      if(mode==='allOpinions' && i===2){
        const next=b.cloneNode(true);
        b.replaceWith(next);
        tags[i]=next;
      }
      if(mode==='mixed' && i!==2){
        const list=d.querySelector('.comment-list-group');
        list.replaceChildren();
        for(let j=0;j<i+2;j++)list.insertAdjacentHTML('beforeend','<li class="comment-list-item comment-type-'+
          (j?5:2+i)+'"><div class=commtent-list-item-body>閱悉。</div></li>');
      }
    });
    if(mode==='existing')tags[0].ownerDocument.body.insertAdjacentHTML('beforeend','<textarea id="flow-opinion-input">既有意見</textarea>');
    tags[mode==='leadersReset'||mode==='existing'||mode==='emptyReadLateOpener'?2:0].click();
    if(mode==='emptyReadLate' || mode==='emptyReadRenamed'){
      for(const tag of tags)tag.onclick=()=>errors.push('判存不應點意見標籤');
      d.querySelector('.flow-list-group').remove();
      if(mode==='emptyReadRenamed')d.querySelector('.comment-list.active .aside-mod-content').remove();
    }
    if(consult){
      d.querySelector('.flow-list-group').remove();
      const tool=d.createElement('button');tool.textContent='會辦';tool.onclick=()=>errors.push('不應送出會辦');
      d.querySelector('.nav-list').append(tool);
    }
    if(mode==='emptyReadAbsent')tags[1].remove();
    if(mode==='emptyReadStuck'||mode==='emptyVerifyBatchStuck'){
      tags[1].className='tag comment-type-1 active';
      tags[0].classList.remove('active');
      tags[1].onclick=()=>errors.push('切回無回應的會辦');
      const list=d.querySelector('.comment-list-group');
      list.innerHTML='<li class="comment-list-item comment-type-1">測試會辦</li>';
      Object.defineProperty(list.firstElementChild,'textContent',{get(){errors.push('讀取會辦內容');return '';}});
    }
    if(mode==='mixedHome'){
      tags[0].classList.remove('active');
      d.querySelector('.comment-list-group').insertAdjacentHTML('beforeend','<li class="comment-list-item comment-type-5">閱</li>');
      w.GW_SPEED_READER={read:()=>({ok:false})};
    }
    if(mode==='edited'){
      const field=d.createElement('textarea');field.id='flow-opinion-input';d.body.append(field);
      w.setTimeout(()=>{field.value='尚未儲存的測試意見';},290);
    }
    const showForm=()=>form(no,editorId,()=>{
        if(nativeForm)tabs.delete(next);
        if(mode==='postback'){
          d.body.insertAdjacentHTML('beforeend','<form><div class="k-widget k-window k-window-formbox">確認訊息'+
            '<div role="dialog" class="k-window-content"><p>核判存查作業成功</p><div class="modal-footer">'+
            '<a role="button" class="btn" id="close-kendo-modal" href="#">關閉</a></div></div></div></form>');
          d.querySelector('#close-kendo-modal').onclick=e=>{
            e.preventDefault();actions.push('關'+no);tabs.delete(editorId);
            doc.defaultView.dispatchEvent(new doc.defaultView.Event('pagehide'));updates++;build();
          };
          return;
        }
        d.body.insertAdjacentHTML('beforeend','<div class=k-window>確認訊息核判存查作業成功<button type=button>關閉</button></div>');
        if(mode==='emptyVerifyBatchReload' && no.endsWith('1')){
          tabs.get(editorId).key+='-after-pin';
          delete w.GW_ARCHIVE_ACTIVE;
          d.querySelector('.k-window').innerHTML='<div role="dialog" aria-label="確認訊息"><span>\uf071</span>核判存查作業成功<button type="button" id="close-kendo-modal">關閉</button></div>';
        }
        if(mode==='emptyVerifyBatchModal' && no.endsWith('1')){
          d.querySelector('.desktop-title').remove();
          d.querySelector('.ContentEditor').remove();
          d.querySelector('.k-window').innerHTML='<div role="dialog" aria-label="確認訊息"><span>\uf071</span>核判存查作業成功<button type="button" id="close-kendo-modal">關閉</button></div>';
        }
        if(mode==='emptyVerifyBatchFast' && no.endsWith('1')){
          queueMicrotask(()=>{
            tabs.delete(editorId);api.tabs.onRemoved.fire(editorId);
            doc.defaultView.dispatchEvent(new doc.defaultView.Event('pagehide'));updates++;build();
          });
          return;
        }
        if(mode==='emptyVerifyBatchAria'){
          const box=d.querySelector('.k-window');
          box.setAttribute('aria-hidden','true');
          box.classList.add('k-window-formbox');
          box.innerHTML='<div class="k-window-content" role="dialog"><span>系統提示</span><p class="modal-body">核判存查作業成功！</p><div class="modal-footer"><a role="button" class="btn" id="close-kendo-modal" href="#">關閉</a></div></div>';
          d.body.insertAdjacentHTML('beforeend','<div class="k-loading-mask"></div><div class="k-window">加簽處理中</div>');
        }
        d.querySelector(mode==='emptyVerifyBatchAria'?'#close-kendo-modal':'button').onclick=()=>{
          actions.push('關'+no);d.querySelector('.k-window').remove();
          if(mode==='receiptRedraw'||verifyBatch){
            // 關閉成功提示時原站也會關閉本案並重載原清單，早於背景要求刷新。
            tabs.delete(editorId);
            doc.defaultView.dispatchEvent(new doc.defaultView.PageTransitionEvent('pagehide',{persisted:mode==='emptyVerifyBatchCache'}));
            updates++;
            build();
          }
        };
      });
    if(reconnect)showForm();
    d.querySelector('.sg-btn a').onclick=()=>{
      actions.push('判'+no);
      if(mode!=='emptyReadNoForm')showForm();
    };
    if(editorId===2 && mode==='emptyReadWaiting')d.querySelector('.sg-btn').remove();
  }
  function build(){
    const w=page('<form id=aspnetForm><a class=mainlink target=FUNC href="OD4000040_2.ASPX?strFUN_ITEM_ID=x&amp;strFun_Name=y">&gt;待辦理區</a>'+
      '<input id=ctl00_MainPlace_bbtnSixSendArch disabled value=核判存查>'+
      (consult?require('./ntpc-clerk-page').page(supervisor || (mode==='consultInternal'?'InArea':'HdlArea')):
      require('./ntpc-clerk-page').page().replace('HdlArea','DeciWaitFill').replace('承辦(1)','已決待歸('+cases.length+')'))+'</form>',
      supervisor?manifest.content_scripts[0].matches[2]:url,1);
    w.name='FUNC';
    doc=w.document;
    if(mode==='emptyReadPartialList')doc.querySelector('#tblHead input').value='已決待歸(91)';
    if(updates && (verifyBatch||['batch','receiptRedraw'].includes(mode))){
      // 重新進待辦預設顯示其他分頁，需切回已決待歸。
      const tab=doc.querySelector('#ctl00_MainPlace_bbtnHeadDeciWaitFill');
      tab.className='glossyButton';
      const other=doc.createElement('input');
      other.id='ctl00_MainPlace_bbtnHeadHdlArea';other.value='承辦(0)';other.className='glossyButtonHover';
      tab.before(other);
      tab.onclick=()=>{
        switches++;other.className='glossyButton';tab.className='glossyButtonHover';
        const body=doc.querySelector('tbody');
        for(const tr of [...body.rows]){
          const row=tr.cloneNode(true),link=row.querySelector('a');
          row.querySelectorAll('.gw-btns').forEach(n=>n.remove());
          link.onclick=()=>open(link.textContent);tr.replaceWith(row);
        }
      };
    }
    const body=doc.querySelector('tbody'),tr=body.querySelector('tr');
    tr.remove();
    for(const no of cases){
      const row=tr.cloneNode(true);
      row.querySelector('a').textContent=no;row.cells[supervisor?7:5].textContent=subject(no);
      if(consult && !supervisor)row.cells[8].textContent=no.endsWith('1') || mode==='consultRedraw' && no.endsWith('3')?'會畢':no.endsWith('2')?'會辦中':'承辦';
      row.querySelector('a').onclick=()=>open(no);body.append(row);
    }
    doc.querySelector('.mainlink').onclick=e=>{
      e.preventDefault();updates++;
      if(mode==='emptyReadStaleList')return;
      w.dispatchEvent(new w.Event('pagehide'));build();
    };
    for(const f of manifest.content_scripts[0].js)w.eval(read(f));
  }
  build();
  const press=b=>click.get(b).call(b,{type:'click',isTrusted:true,preventDefault(){},stopPropagation(){}});
  async function until(check,ms=6500){
    const end=Date.now()+ms;
    while(Date.now()<end && !check())await delay(35);
    assert.ok(check(),JSON.stringify({actions,calls,errors,latest,ui:menu?.querySelector('#gw-bm-live')?.textContent}));
  }
  async function start(batch){
    await until(()=>doc.querySelector('.archive') && [...labels.values()].every(l=>l.textContent.includes('如擬')));
    const btn=doc.querySelector(batch?'.batch-archive':'.archive');
    assert.ok(btn.textContent.includes('判存'));
    press(btn);
    const boxes=Array.from(menu.querySelectorAll('.gw-batch-row > input'));
    if(batch){
      assert.equal(boxes.length,3);
      assert.ok(boxes.every(b=>b.checked && !b.disabled));
      press(menu.querySelector('#gw-bm-all'));
      assert.ok(boxes.every(b=>b.checked));
      press(menu.querySelector('#gw-bm-none'));
      assert.ok(boxes.every(b=>!b.checked));
      if(mode==='all')press(menu.querySelector('#gw-bm-all'));
      else for(const i of [0,2]){boxes[i].checked=true;boxes[i].dispatchEvent(new boxes[i].ownerDocument.defaultView.Event('change'));}
      if(verifyBatch || mode==='emptyReadRepaintBatch' || mode==='emptyReadPartialList' || mode==='emptyReadStaleList'){
        const categories=menu.querySelectorAll('.archive-category');
        assert.deepEqual(Array.from(categories,c=>c.value),['1109','1109','1109']);
        categories[2].value='1102';
        categories[2].dispatchEvent(new doc.defaultView.Event('change'));
      }else{
        assert.equal(menu.querySelector('.archive-code').hidden,true);
        press(menu.querySelector('.archive-change'));
        assert.equal(menu.querySelector('.archive-code').hidden,false);
        menu.querySelector('.archive-code').value='0202';
      }
    }
    assert.equal(menu.querySelector('.archive-notified,.archive-reminder'),null);
    assert.doesNotMatch(menu.textContent,/已通知|通知事項|Gmail 草稿/);
    const go=menu.querySelector('#gw-bm-go');
    assert.ok(!go.disabled,menu.textContent.slice(-300));
    if(mode==='emptyReadRepaintBatch'){
      const body=doc.querySelector('tbody');
      body.rows[1].cells[1].innerHTML='<input type=checkbox checked>';
      body.append(body.rows[1]);
    }
    press(go);press(go);
  }
  function saveProfile(office,title,classes,classRules=[],baseRules){
    saved.gwConfig={office,title,classes,classRules,baseRules,templates:[{label:'測試',text:'測試'}]};
    changes.fire({gwConfig:{newValue:saved.gwConfig}},'local');
  }
  return {actions,start,until,calls,labels,filters,open,saved,stats,saveProfile,get doc(){return doc;},get menu(){return menu;},press,tabs,
    finishCheck:()=>finishCheck(),focused,progress,
    expireJob:()=>vm.runInContext('Date.now = ((now) => () => now() + 180001)(Date.now)',bg),
    temporary,boot,closeSource:()=>api.tabs.onRemoved.fire(1),
    closeEditor(n){assert.equal(tabs.get(n)?.tab.url,editor);tabs.delete(n);api.tabs.onRemoved.fire(n);},
    redraw(newFrame=frame){doc.defaultView.dispatchEvent(new doc.defaultView.Event('pagehide'));frame=newFrame;build();},
    restore(items){return doc.defaultView.chrome.runtime.sendMessage({type:'GWA_RESTORE',rows:items});},
    get state(){return latest;},get count(){return updates;},get switches(){return switches;},get registered(){return registered;},errors};
}
for(const mode of ['consultLive','peekLive'])test('同案補載說明及換頁重排，讀取意見後關閉預覽 · '+mode,async t=>{
  const f=fixture(t,mode),consult=mode==='consultLive';
  const ready=()=>f.actions.length===(consult?2:6);
  await f.until(ready,15000);
  assert.match(f.labels.get('1159900001').textContent,consult?/會辦意見.*請辦理測試/s:/主管批示　如擬/);
  assert.deepEqual(f.actions,(consult?[1]:[1,2,3]).flatMap(i=>['開115990000'+i,'讀畢關窗115990000'+i]));
  assert.deepEqual(f.errors,[]);
});
for(const mode of ['managerExistingDraft','managerCoDraft'])test('主管抽回已有個人意見仍讀取兩組意見且不動草稿 · '+mode,async t=>{
  const f=fixture(t,mode), no='1159900001';
  f.open(no);
  const d=[...f.tabs.values()].find(r=>r.tab.url===editor).window.document;
  d.body.insertAdjacentHTML('beforeend','<div id="flow-opinion-input" contenteditable="true">先前意見。</div>');
  await f.until(()=>f.labels.get(no)?.textContent.includes('會辦意見\n【甲處】'));
  assert.match(f.labels.get(no).textContent,/承辦擬辦\n閱後存查。/);
  assert.equal(d.querySelector('#flow-opinion-input').textContent,'先前意見。');
  assert.deepEqual(f.actions,['開'+no]);
  assert.deepEqual(f.errors,[]);
});
test('主管待審核 · 開好的原函仍讀兩組意見、復原承辦標籤，不代關、不送件',async t=>{
  const f=fixture(t,'managerExisting'),no='1159900001';
  f.open(no);
  await f.until(()=>f.labels.get(no)?.textContent.includes('會辦意見\n【甲處】'));
  assert.match(f.labels.get(no).textContent,/承辦擬辦\n閱後存查。/);
  assert.deepEqual(f.filters.map(x=>x[1]),[0,1,0]);
  assert.deepEqual(f.actions,['開'+no]);
  assert.deepEqual(f.errors,[]);
});
test('主管待審核 · 同案原函重排、承辦一筆會辦空白、另案會辦延遲載入',async t=>{
  const f=fixture(t,'managerLive');
  await f.until(()=>f.actions.length===6 && f.labels.size===3,19500);
  const notes=i=>f.labels.get('115990000'+i).textContent.trim();
  assert.match(notes(2),/^承辦擬辦\n閱後存查。\n會辦意見　目前無意見$/);
  for(const i of [1,3]){
    assert.match(notes(i),/^承辦擬辦\n閱後存查。/);
    assert.match(notes(i),/會辦意見\n【甲處】請辦理測試。完整內容。\n【甲處】如擬\n【乙處】如擬\n【乙處】如擬$/);
  }
  assert.deepEqual(f.filters.map(x=>x[1]),[0,1,0,1,0,1]);
  assert.deepEqual(f.actions,[1,2,3].flatMap(i=>['開115990000'+i,'讀畢關窗115990000'+i]));
  assert.deepEqual(f.errors,[]);
});
for(const mode of ['managerRedraw','managerCo'])test('主管清單兩組意見、三筆承辦四筆會辦、空白會辦、開關窗與重載 · '+mode,async t=>{
  const f=fixture(t,mode), no='1159900001';
  const ready=()=>f.actions.length===6 && f.labels.size===3 && [...f.labels.values()].every(v=>
    v.host.isConnected && v.textContent.includes('承辦擬辦\n閱後存查。'));
  await f.until(ready,16000);
  assert.equal(f.doc.querySelector('.archive,.batch-archive'),null);
  assert.equal(f.doc.querySelector('tbody tr').cells[7].textContent,'測試主題1');
  assert.equal(f.stats.local.consultRead,2);
  const owners='承辦擬辦\n閱後存查。\n【承辦處室】原案補充完整內容。\n【承辦處室】原案補充完整內容。\n';
  assert.ok(f.labels.get(no).textContent.startsWith(owners+'會辦意見\n'),f.labels.get(no).textContent);
  assert.doesNotMatch(f.labels.get(no).textContent,/顯示全部|測試職務/);
  assert.match(f.labels.get(no).textContent,/會辦意見\n【甲處】請辦理測試。完整內容。\n【甲處】如擬\n【乙處】如擬\n【乙處】如擬/);
  assert.match(f.labels.get('1159900002').textContent,/會辦意見　目前無意見/);
  assert.deepEqual(f.actions,[1,2,3].flatMap(i=>['開115990000'+i,'讀畢關窗115990000'+i]));
  assert.deepEqual(f.filters.map(x=>x[1]),[0,1,0,1,0,1]);
  assert.equal((await f.doc.defaultView.chrome.runtime.sendMessage({type:'GWA_CONTROL',action:'start',items:[]})).ok,false);
  f.boot();f.redraw(9);
  await f.until(ready,1800);
  assert.ok(f.labels.get(no).textContent.startsWith(owners+'會辦意見\n'));
  assert.deepEqual(f.errors,[]);
  assert.deepEqual(f.saved,{});
});
for(const mode of ['emptyReadLoading','emptyReadWaiting','emptyReadInFlight'])
  test('單案原函提早關閉，解除占用、重畫後顯示原因，重新確認才再開 · '+mode,async t=>{
    const f=fixture(t,mode);
    await f.start(false);
    await f.until(()=>mode==='emptyReadLoading'?f.tabs.has(2):mode==='emptyReadWaiting'?
      f.state?.message.includes('未辨識到可用'):f.calls.includes('editor'));
    f.closeEditor(2);
    await f.until(()=>f.state?.status==='stopped',700);
    assert.match(f.state.message,/原函已關閉.*未按/);
    assert.equal(f.state.remaining.length+f.state.unknown.length,0);
    f.redraw(6);
    await f.until(()=>f.doc.querySelector('.gw-archive-progress')?.textContent.includes('原函已關閉'));
    assert.deepEqual(f.actions,['開1159900001']);
    assert.ok(!f.calls.includes('prepare'));
    await f.start(false);
    await f.until(()=>f.state?.status==='done',10500);
    assert.deepEqual(f.actions,['開1159900001','開1159900001','判1159900001','確定1159900001 1109','關1159900001']);
    assert.deepEqual(f.errors,[]);
  });
test('同案兩個原函，沿用清單最近開啟的視窗，只執行一次',async t=>{
  const f=fixture(t,'emptyReadDuplicate');
  f.open('1159900001');f.open('1159900001');
  f.tabs.get(3).tab.lastAccessed=Date.now();
  await f.start(false);
  await f.until(()=>f.state?.status==='done',10500);
  assert.deepEqual(f.actions.filter(s=>/^(判|確定)/.test(s)),['判1159900001','確定1159900001 1109']);
  assert.equal(f.tabs.has(2),true);
  assert.deepEqual(f.errors,[]);
});
test('清單換頁後再按同案顯示目前步驟，不重開也不送出',async t=>{
  const f=fixture(t,'emptyReadWaiting');
  await f.start(false);
  await f.until(()=>f.state?.message.includes('未辨識到可用'));
  f.redraw(4);
  await f.start(false);
  await f.until(()=>f.menu.querySelector('#gw-bm-live')?.textContent.includes('同案判存'));
  assert.match(f.menu.querySelector('#gw-bm-live').textContent,/未辨識到可用.*未重複啟動/);
  assert.match(f.tabs.get(2).window.document.querySelector('[role=status]').textContent,/未辨識到可用/);
  assert.deepEqual(f.actions,['開1159900001']);
  f.closeEditor(2);
  await f.until(()=>f.menu.querySelector('#gw-bm-live')?.textContent.includes('原函已關閉'),700);
  assert.match(f.doc.querySelector('.gw-archive-progress').textContent,/未辨識到可用.*原函已關閉.*未按/);
  assert.deepEqual(f.errors,[]);
});
for(const mode of ['emptyReadLate','emptyReadRenamed','emptyReadRebind'])test('正式判存不切意見分頁、不等歷程、分類代碼相同即可 · '+mode,async t=>{
  const f=fixture(t,mode);
  await f.start(false);
  await f.until(()=>f.state?.status==='done',10500);
  assert.deepEqual(f.actions,['開1159900001','判1159900001','確定1159900001 1109','關1159900001']);
  assert.deepEqual(f.errors,[]);
});
test('清單比關窗事件先重畫，舊工作只交還停止原因，不會續辦',async t=>{
  const f=fixture(t,'emptyReadWaiting');
  await f.start(false);
  await f.until(()=>f.state?.message.includes('未辨識到可用'));
  f.redraw(8);
  await f.until(()=>f.labels.get('1159900001')?.textContent.includes('如擬'));
  await f.until(()=>f.doc.querySelector('.gw-archive-progress')?.textContent.includes('未辨識到可用'),900);
  assert.match(f.doc.querySelector('.gw-archive-progress').textContent,/判存進度.*0001/);
  assert.doesNotMatch(f.doc.querySelector('.gw-archive-progress').textContent,/暫停|繼續/);
  f.closeEditor(2);
  await f.until(()=>f.doc.querySelector('.gw-archive-progress')?.textContent.includes('原函已關閉'),900);
  assert.ok(!f.calls.includes('prepare'));
  assert.deepEqual(f.actions,['開1159900001']);
  assert.deepEqual(f.errors,[]);
});
for(const mode of ['emptyReadLateOpener','emptyReadMissing'])test('開原函後來源較晚出現或原函讀取器尚未掛上，仍只接手本案一次 · '+mode,async t=>{
  const f=fixture(t,mode);
  await f.start(false);
  await f.until(()=>f.state?.status==='done',11000);
  assert.ok(!f.calls.includes('readers'));
  assert.equal(f.calls.filter(s=>s==='prepare').length,1);
  assert.equal(f.calls.filter(s=>s==='confirm').length,1);
  assert.deepEqual(f.actions,['開1159900001','判1159900001','確定1159900001 1109','關1159900001']);
  assert.deepEqual(f.errors,[]);
});
test('批次第一案仍在讀原函，清單重畫自動顯示原步驟，不必另按判存',async t=>{
  const f=fixture(t,'emptyReadWaiting');
  await f.start(true);
  await f.until(()=>f.state?.message.includes('未辨識到可用'));
  f.redraw(9);
  await f.until(()=>f.doc.querySelector('.gw-archive-progress')?.textContent.includes('未辨識到可用'));
  assert.match(f.doc.querySelector('.gw-archive-progress').textContent,/已完成 0／2 件/);
  f.closeEditor(2);
  await f.until(()=>!f.doc.querySelector('.gw-archive-progress')?.textContent.includes('判存進度'),1500);
  assert.deepEqual(f.actions,['開1159900001']);
  assert.ok(!f.calls.includes('prepare'));
});
test('確認後關窗保留待查，清單重整不自動重按，重新選案可辦',async t=>{
  const f=fixture(t,'emptyVerifyClosed');
  await f.start(false);
  await f.until(()=>f.state?.message.includes('親自完成憑證驗證'));
  f.finishCheck();
  await f.until(()=>f.state?.status==='stopped');
  assert.deepEqual([...f.state.unknown],['1159900001']);
  f.redraw(2);
  await f.until(()=>f.doc.querySelector('.archive'));
  assert.deepEqual(f.actions,['開1159900001','判1159900001','確定1159900001 1109']);
  await f.start(false);
  await f.until(()=>f.actions.filter(x=>x==='確定1159900001 1109').length===2);
  f.finishCheck();
  assert.deepEqual(f.errors,[]);
});
for(const mode of ['emptyReadAbsent','emptyReadStuck'])test('判存跳過會辦，沒有會辦標籤或原函停在無回應的會辦都能到核判 · '+mode,async t=>{
  const f=fixture(t,mode);
  if(mode==='emptyReadStuck')f.open('1159900001');
  await f.start(false);
  await f.until(()=>f.state?.status==='done',10000);
  assert.deepEqual(f.actions,['開1159900001','判1159900001','確定1159900001 1109','關1159900001']);
  assert.deepEqual(f.errors,[]);
});
test('批次判存不點會辦，讀到第一案核判後仍停等本人憑證',async t=>{
  const f=fixture(t,'emptyVerifyBatchStuck');
  await f.start(true);
  await f.until(()=>f.state?.message.includes('親自完成憑證驗證'));
  assert.deepEqual(f.actions,['開1159900001','判1159900001','確定1159900001 1109']);
  assert.deepEqual([...f.state.remaining],['1159900003']);
  assert.deepEqual(f.errors,[]);
});
for(const mode of ['leaveNotify','leaveOnly'])test('公假案顯示批示，會辦提及通知也能直接確認判存 · '+mode,async t=>{
  const f=fixture(t,mode);
  await f.until(()=>f.labels.get('1159900001')?.textContent.includes('核予公假'));
  f.press(f.doc.querySelector('.archive'));
  const q=sel=>f.menu.querySelector(sel);
  assert.equal(q('.archive-notified,.archive-reminder'),null);
  assert.equal(q('#gw-bm-go').disabled,false);
  assert.match(q('.gw-note-pill').textContent,/核予公假/);
  assert.equal(f.actions.filter(a=>a==='開1159900001').length,1);
  assert.ok(!f.calls.includes('prepare') && !f.calls.includes('confirm'));
  f.press(q('#gw-bm-go'));
  await f.until(()=>f.state?.status==='done',10000);
  assert.deepEqual(f.actions.filter(a=>a.startsWith('確定')),['確定1159900001 0101']);
  assert.deepEqual(f.errors,[]);
});
test('批次判存遇到通知字樣，只辦選定兩案且不另確認通知',async t=>{
  const f=fixture(t,'mail');
  await f.start(true);
  await f.until(()=>f.state?.status==='done',12000);
  assert.deepEqual([...f.state.done],['1159900001','1159900003']);
  assert.deepEqual(f.actions.filter(a=>a.startsWith('確定')),['確定1159900001 0202','確定1159900003 0101']);
  assert.equal(f.stats.local.archive,2);
  assert.ok(!f.progress.some(s=>s.includes('已通知')));
  assert.deepEqual(f.errors,[]);
});
for(const mode of ['emptyVerify','emptyVerifyClosed'])test('加簽與憑證視窗並存，只等本人驗證，收妥最終回條才關窗 · '+mode,async t=>{
  const f=fixture(t,mode);
  await f.start(false);
  await f.until(()=>f.state?.message.includes('親自完成憑證驗證'));
  assert.match(f.menu.querySelector('#gw-bm-live').textContent,/親自完成憑證驗證/);
  await delay(580);
  assert.deepEqual(f.focused,[102]);
  assert.equal(f.state.done.length,0);
  assert.deepEqual(f.actions,['開1159900001','判1159900001','確定1159900001 1109']);
  f.finishCheck();
  if(mode==='emptyVerifyClosed'){
    await f.until(()=>f.state?.status==='stopped');
    assert.match(f.state.message,/成功訊息前已關閉/);
    assert.deepEqual([...f.state.unknown],['1159900001']);
    assert.equal(f.actions.length,3);
  }else{
    await f.until(()=>f.state?.message.includes('加簽處理中'));
    assert.equal(f.actions.length,3);
    f.finishCheck();
    await f.until(()=>f.state?.status==='done');
    assert.deepEqual([...f.state.done],['1159900001']);
    assert.equal(f.actions.at(-1),'關1159900001');
  }
  assert.equal(f.calls.filter(x=>x==='confirm').length,1);
  assert.equal(f.progress.filter(x=>x?.includes('親自完成憑證驗證')).length,1);
  assert.deepEqual(f.errors,[]);
});
for(const mode of ['emptyVerifyBatchAria','emptyVerifyBatchFast','emptyVerifyBatchRefresh','emptyVerifyBatchModal','emptyVerifyBatchReload','emptyVerifyBatchCache'])test(mode,async t=>{
  const f=fixture(t,mode);
  await f.start(true);
  await f.until(()=>f.state?.message.includes('親自完成憑證驗證'));
  f.finishCheck();
  if(mode!=='emptyVerifyBatchRefresh'){
    f.finishCheck();
    await f.until(()=>f.state?.current==='1159900003' && f.state.message.includes('親自完成憑證驗證'),12000);
    f.finishCheck();f.finishCheck();
    await f.until(()=>f.state?.status==='done');
    assert.deepEqual([...f.state.done],['1159900001','1159900003']);
    assert.deepEqual(f.actions.filter(x=>x.startsWith('確定')).map(x=>x.split(' ')[0]),['確定1159900001','確定1159900003']);
    if(mode==='emptyVerifyBatchCache')assert.ok(f.calls.filter(x=>x==='confirm').length>2);
    if(mode==='emptyVerifyBatchAria')assert.deepEqual(f.actions.filter(x=>x.startsWith('關')),['關1159900001','關1159900003']);
  }else{
    await f.until(()=>f.state?.status==='paused' && f.doc.querySelector('.gw-archive-progress')?.textContent.includes('繼續'));
    assert.deepEqual([...f.state.unknown],['1159900001']);
    assert.deepEqual([...f.state.remaining],['1159900003']);
    assert.equal(f.calls.filter(x=>x==='confirm').length,1);
    f.press([...f.doc.querySelectorAll('.gw-archive-progress button')].find(b=>b.textContent==='繼續'));
    await f.until(()=>f.state?.current==='1159900003' && f.state.message.includes('親自完成憑證驗證'));
    assert.deepEqual(f.actions.filter(x=>x.startsWith('確定')),['確定1159900001 1109','確定1159900003 1102']);
  }
  assert.deepEqual(f.errors,[]);
});
for(const mode of ['emptyVerifyBatchClosed','emptyVerifyBatchNoCard','emptyVerifyBatchNext'])
  test('批次遇到憑證只等待本案，關窗或逾時停止，成功回條與清單核對後才繼續 · '+mode,async t=>{
    const f=fixture(t,mode),first='1159900001',next='1159900003';
    const atPrompt=no=>f.state?.current===no && f.state.message.includes('親自完成憑證驗證');
    const initial=['開'+first,'判'+first,'確定'+first+' 1109'];
    await f.start(true);
    await f.until(()=>atPrompt(first));
    await delay(550);
    assert.deepEqual(f.actions,initial);
    assert.deepEqual([...f.state.remaining],[next]);
    assert.equal(f.state.done.length,0);
    assert.equal(f.count,0);
    assert.deepEqual(f.focused,[102]);
    if(mode==='emptyVerifyBatchNext'){
      f.expireJob();
      await delay(550);
      assert.ok(atPrompt(first));
    }
    f.finishCheck();
    if(mode==='emptyVerifyBatchNext'){
      await f.until(()=>f.state?.message.includes('加簽處理中'));
      assert.deepEqual(f.actions,initial);
      assert.equal(f.state.done.length,0);
      f.finishCheck(); // 僅在虛構網站產生第一件成功回條。
      await f.until(()=>atPrompt(next),12000);
      assert.equal(f.count,1);
      assert.equal(f.switches,1);
      assert.deepEqual([...f.state.done],[first]);
      assert.deepEqual(f.actions,[...initial,'關'+first,'開'+next,'判'+next,'確定'+next+' 1102']);
      assert.equal(f.calls.filter(x=>x==='confirm').length,2);
      assert.deepEqual(f.focused,[102,104]);
      f.finishCheck();
      await f.until(()=>f.state?.message.includes('加簽處理中'));
      assert.deepEqual([...f.state.done],[first]);
      f.finishCheck();
      await f.until(()=>f.state?.status==='done');
      assert.deepEqual([...f.state.done],[first,next]);
      assert.equal(f.state.remaining.length+f.state.unknown.length,0);
      assert.equal(f.count,2);
      assert.equal(f.switches,2);
      assert.deepEqual(f.actions,[...initial,'關'+first,'開'+next,'判'+next,'確定'+next+' 1102','關'+next]);
    }else{
      if(mode==='emptyVerifyBatchNoCard'){
        await f.until(()=>f.state?.message.includes('請查看本案 SPEED 提示'));
        f.expireJob();
      }
      await f.until(()=>f.state?.status==='paused');
      assert.match(f.state.message,mode==='emptyVerifyBatchClosed'?/成功訊息前已關閉/:/三分鐘/);
      assert.deepEqual([...f.state.unknown],[first]);
      assert.deepEqual([...f.state.remaining],[next]);
      assert.equal(f.state.done.length,0);
      assert.deepEqual(f.actions,initial);
      assert.equal(f.calls.filter(x=>x==='confirm').length,1);
      assert.equal(f.count,0);
    }
    assert.deepEqual(f.errors,[]);
  });
test('換頁的原生通知與 SPEED 連結式成功鈕只各處理一次，再核對新清單',async t=>{
  const f=fixture(t,'postback');
  await f.start(false);
  await f.until(()=>f.state?.status==='done',11000);
  assert.deepEqual(f.errors,[]);
  assert.equal(f.registered,null);
  assert.equal(f.tabs.size,1);
  assert.deepEqual(f.actions,['開1159900001','判1159900001','確定1159900001 1102','關1159900001']);
  assert.equal(f.count,1);
});
for(const mode of ['openRedraw','missingNote','mixedHome'])test('唯讀預覽不中斷後案，清單換頁與單件無批示 · '+mode,async t=>{
  const f=fixture(t,mode);
  await f.until(()=>f.actions.length===6 && f.labels.get('1159900003')?.textContent.includes('如擬'),16000);
  assert.deepEqual(f.errors,[]);
  assert.deepEqual(f.actions,[1,2,3].flatMap(n=>['開115990000'+n,'讀畢關窗115990000'+n]));
  assert.equal(f.tabs.size,1);
  assert.equal(f.labels.get('1159900001').firstElementChild.textContent,'主管批示　如擬');
  assert.ok(f.labels.get('1159900002').textContent.includes(mode==='missingNote'?'未讀到':'如擬'));
  assert.ok(!f.calls.includes('prepare')&&!f.calls.includes('confirm'));
});
test('依主旨建議分類，區分研習報名與研習經費，沒有把握保持沿用',()=>{
  const ui=vm.createContext({});
  vm.runInContext(read('edition.js'),ui);
  vm.runInContext(read('ntpc-archive.js'),ui);
  vm.runInContext(read('ntpc-archive-ui.js'),ui);
  const r=ui.GW_NTPC_ARCHIVE_UI.recommend;
  assert.equal(r('學習扶助經費調整案'),'1102');
  assert.equal(r('教師研習活動，請報名'),'1109');
  assert.equal(r('教師研習經費核銷'),'1102');
  assert.equal(r('教師研習經費'),'1102');
  assert.equal(r('邀請參加研習，提供交通經費'),'1109');
  assert.equal(r('經費研習'),'');
  assert.equal(r('一般公文'),'');
  for(const [id,subjects] of Object.entries({
    '1102':['辦理研習補助款申請','教學活動經費核銷','經費核撥','教學補助款核定'],
    '1103':['課程計畫備查','教學研究計畫','調整部定課程','轉知課綱說明會'],
    '1104':['調代課作業','學期排課及課表','課務處理','課程補課事宜'],
    '1105':['教學活動','課程成果分享會','教學成果發表會','教學觀摩'],
    '1106':['學生英語競賽','學藝比賽','全國科展','語文競賽報名'],
    '1108':['學習成就評量','學科能力測驗','學期考試','高中段考命題'],
    '1109':['教師研習報名','課程設計工作坊','評量增能','教師參加研習，補助交通經費']
  }))for(const s of subjects)assert.equal(r(s),id,s);
  assert.equal(r('教師研習',{byTopic:{training:'1199'}}),'1199');
  assert.equal(r('課務處理',{byTopic:{training:'1199'}}),'1104');
  assert.equal(r('一般公文',{last:'1109'}),'');
});
test('個人關鍵字依列序優先，寬窄字與空格等同，特殊符號比對字面，不改寫同類偏好',async()=>{
  const ui=vm.createContext({});
  for(const file of ['edition.js','ntpc-archive.js'])vm.runInContext(read(file),ui);
  const core=ui.GW_NTPC_ARCHIVE,data={};
  const storage={get:async k=>({[k]:data[k]}),set:async changes=>Object.assign(data,changes)};
  const rules=[{keywords:'C++，ＳＴＥＡＭ、數學研習',cls:'1103'},{keywords:'研習',cls:'1109'}];
  const memory={byTopic:{training:'1104'}};
  for(const subject of ['C++ 研習','steam研習','數學 研習'])assert.equal(core.suggestion(subject,memory,{classRules:rules}).preferred,'1103');
  assert.equal(core.suggestion('教師研習',memory,{classRules:rules}).preferred,'1109');
  assert.equal(core.suggestion('教師研習',memory,{}).preferred,'1104');
  assert.equal(core.suggestion('一般公文',memory,{classRules:rules}).preferred,'');
  data[core.memoryKey]=memory;
  await core.rememberClass(storage,{subject:'數學研習',classification:'1103'},'1103',core.memoryKey,rules);
  assert.equal(data[core.memoryKey].last,'1103');
  assert.equal(data[core.memoryKey].byTopic.training,'1104');
});
test('個人關鍵字套用到單件和批次，逐案依主旨預選，手動改選保留',async t=>{
  const f=fixture(t,'emptyWorkshop');
  const q=sel=>f.menu.querySelector(sel);
  await f.until(()=>f.doc.querySelector('.archive') && f.labels.size===3 &&
    [...f.labels.values()].every(l=>l.textContent.includes('如擬')),10000);
  f.saveProfile('教務處','教學組長',[],[{keywords:'研習1',cls:'1102'},{keywords:'研習2',cls:'2203'}]);
  f.press(f.doc.querySelector('.archive'));
  await f.until(()=>q('.archive-category')?.value==='1102');
  assert.match(q('.archive-category').selectedOptions[0].textContent,/關鍵字「研習1」/);
  f.press(q('#gw-bm-cancel'));
  f.press(f.doc.querySelector('.batch-archive'));
  const picks=[...f.menu.querySelectorAll('.archive-category')];
  assert.deepEqual(picks.map(s=>s.value),['1102','2203','1109']);
  picks[0].value='1104';
  picks[0].dispatchEvent(new f.doc.defaultView.Event('change'));
  f.press(q('#gw-class-view'));
  assert.equal(picks[0].value,'1104');
  f.press(q('#gw-bm-cancel'));
  f.press(f.doc.querySelector('.archive'));
  assert.equal(q('.archive-category').value,'1104');
  f.press(q('#gw-bm-cancel'));
});
test('修改預設列優先於同類記憶，刪除關鍵字或整組後不再回退到隱藏規則',async()=>{
  const ui=vm.createContext({});
  for(const file of ['edition.js','ntpc-archive.js'])vm.runInContext(read(file),ui);
  const core=ui.GW_NTPC_ARCHIVE,ed=ui.GW_EDITION;
  const baseRules=ed.baseRules(),profile={office:'學務處',title:'組長',baseRules};
  const memory={byTopic:{training:'0101',funds:'1103',sharing:'1102'}};
  const r=title=>{
    const result=core.suggestion(title,memory,profile);
    return result.preferred||result.standard;
  };
  assert.equal(r('研習'),'0101');
  const training=baseRules.find(r=>r.id==='training');
  training.cls='2203';
  assert.equal(r('研習'),'2203');
  training.keywords='講座、研修';
  assert.equal(r('研習'),'');
  assert.equal(r('講座'),'2203');
  assert.equal(r('工作坊'),'');
  profile.classRules=[{keywords:'專題講座',cls:'91'}];
  assert.equal(r('專題講座'),'91');
  const data={[core.memoryKey]:memory};
  const store={get:async k=>({[k]:data[k]}),set:async v=>Object.assign(data,v)};
  await core.rememberClass(store,{subject:'講座',classification:'2203'},'2203',core.memoryKey,profile.classRules,baseRules);
  assert.equal(data[core.memoryKey].byTopic.training,'0101');
  assert.equal(r('成果交流分享'),'1102');
  baseRules.find(r=>r.id==='sharing').keywords='成果發表';
  assert.equal(r('成果交流分享'),'');
  profile.baseRules=baseRules.filter(r=>r.id!=='funds');
  assert.equal(r('經費核銷'),'');
  profile.baseRules=[];
  for(const s of ['核銷','課務','課程','課綱','研習','期末考','成果分享','活動經費','講座'])assert.equal(r(s),'',s);
  assert.equal(r('專題講座'),'91');
  assert.equal(ed.baseRules().find(r=>r.id==='training').cls,'1109');
});
test('原清單重開單件或批次判存會採用已修改的預設列，刪除後不再推薦',async t=>{
  const f=fixture(t,'emptyWorkshop');
  const q=sel=>f.menu.querySelector(sel);
  await f.until(()=>f.doc.querySelector('.archive') && f.labels.size===3 &&
    [...f.labels.values()].every(l=>l.textContent.includes('如擬')),10000);
  const role=['學務處','測試職務',[],[]];
  f.saveProfile(...role);
  f.press(f.doc.querySelector('.archive'));
  await f.until(()=>q('.archive-category')?.value==='1109' && !q('.archive-category').disabled);
  const old=q('.archive-category');
  old.value='2203';
  old.dispatchEvent(new f.doc.defaultView.Event('change'));
  f.saveProfile(...role,[{id:'training',keywords:'研習、講座',cls:'2501'}]);
  assert.equal(old.value,'2203');
  f.press(q('#gw-bm-cancel'));
  f.press(f.doc.querySelector('.batch-archive'));
  const values=()=>[...f.menu.querySelectorAll('.archive-category')].map(el=>el.value);
  assert.deepEqual(values(),['2501','2501','2501']);
  assert.match(q('.archive-category').selectedOptions[0].textContent,/關鍵字「研習」/);
  f.press(q('#gw-bm-cancel'));
  f.press(f.doc.querySelector('.archive'));
  assert.equal(q('.archive-category').value,'2501');
  f.press(q('#gw-bm-cancel'));
  f.saveProfile(...role,[]);
  f.press(f.doc.querySelector('.batch-archive'));
  assert.deepEqual(values(),['','','']);
  f.press(q('#gw-bm-cancel'));
  assert.deepEqual(f.actions,[]);
});
test('各處室共用起始分類，依職務分開學習，不借用他人的選擇',async()=>{
  const ui=vm.createContext({});
  for(const file of ['edition.js','ntpc-archive.js'])vm.runInContext(read(file),ui);
  const core=ui.GW_NTPC_ARCHIVE,data={};
  const storage={get:async k=>({[k]:data[k]}),set:async changes=>Object.assign(data,changes)};
  const a={office:'學務處',title:'組長'},b={office:'學務處',title:'主任'};
  const k=core.memoryFor(a),other=core.memoryFor(b);
  assert.notEqual(k,other);
  assert.equal(core.suggestion('教師研習',{},a).standard,'1109');
  await core.rememberClass(storage,{subject:'教師研習',classification:'0101'},'0101',k);
  assert.equal(core.suggestion('教師研習',await core.readClasses(storage,k),a).preferred,'0101');
  assert.equal(core.suggestion('教師研習',await core.readClasses(storage,other),b).preferred,'');
  assert.equal(core.suggestion('教師研習',await core.readClasses(storage)).standard,'1109');
  assert.equal(JSON.stringify(data).includes('教師研習'),false);
});
test('儲存處室設定後連動原清單的單筆及批次判存，核對中保留原選擇',async t=>{
  const f=fixture(t,'emptyWorkshop');
  const q=sel=>f.menu.querySelector(sel);
  const ready=()=>f.until(()=>f.doc.querySelector('.archive') && f.labels.size===3 &&
    [...f.labels.values()].every(l=>l.textContent.includes('如擬')),10000);
  await ready();
  assert.ok(f.doc.querySelector('#gw-ntpc-bar').title.endsWith(manifest.version));
  f.press(f.doc.querySelector('.archive'));
  const select=q('.archive-category');
  assert.equal(select.value,'1109');
  select.value='1102';
  f.saveProfile('學務處','測試職務',[{cls:'2203',name:'交通安全'},{cls:'91',name:'校長會議'}]);
  await delay(100);
  assert.equal(q('.archive-category'),select);
  assert.equal(select.value,'1102');
  assert.equal(select.disabled,false);
  f.press(q('#gw-bm-cancel'));
  await ready();
  f.press(f.doc.querySelector('.batch-archive'));
  await f.until(()=>!q('.archive-category').disabled);
  assert.match(f.menu.textContent,/學務處/);
  const selects=[...f.menu.querySelectorAll('.archive-category')];
  assert.equal(selects.length,3);
  for(const s of selects){
    assert.equal(s.value,'1109');
    assert.equal(s.options[1].value,'1109');
    assert.equal(s.options[2].value,'2203');
    assert.equal(s.options[3].value,'91');
    assert.equal(s.options.length,27);
    assert.match(s.textContent,/2501 軍護行政/);
    assert.doesNotMatch(s.textContent,/7101 實習輔導/);
    assert.match(s.textContent,/1109 教師專業成長/);
  }
  assert.equal(f.menu.querySelectorAll('input:checked').length,f.menu.querySelectorAll('.gw-note-pill.good').length);
  f.press(q('#gw-class-view'));
  assert.equal(selects[0].options.length,163);
  selects[0].value='0101';
  f.press(q('#gw-class-view'));
  assert.equal(selects[0].value,'0101');
  assert.equal(selects[1].value,'1109');
  assert.equal(f.menu.querySelectorAll('input:checked').length,f.menu.querySelectorAll('.gw-note-pill.good').length);
  f.press(q('#gw-bm-cancel'));
  f.press(f.doc.querySelector('.archive'));
  assert.equal(q('.archive-category').options[1].value,'1109');
  assert.equal(q('.archive-category').options[2].value,'2203');
  assert.equal(q('.archive-category').value,'1109');
  f.press(q('#gw-bm-cancel'));
  assert.deepEqual(f.actions,[]);
  assert.deepEqual(f.errors,[]);
});
test('成功後才記住手動變更，換頁後同類優先，取消不覆寫',async t=>{
  const f=fixture(t,'emptyWorkshop');
  await f.until(()=>f.doc.querySelector('.archive') && f.labels.size===3 &&
    [...f.labels.values()].every(l=>l.textContent.includes('如擬')));
  f.press(f.doc.querySelector('.archive'));
  const q=sel=>f.menu.querySelector(sel);
  assert.equal(q('.archive-category').value,'1109');
  q('.archive-category').value='1102';
  assert.deepEqual(f.saved,{});
  f.press(q('#gw-bm-go'));
  await f.until(()=>f.state?.status==='done',10000);
  assert.deepEqual(f.saved.ntpcArchiveClassesV1,{last:'1102',byTopic:{training:'1102'}});
  assert.deepEqual(f.saved.ntpcArchiveCatalogV1,[{cls:'1102',name:'全盤教育計畫'},{cls:'1109',name:'教師專業成長'},{cls:'0101',name:'示例分類'}]);
  await f.until(()=>f.doc.querySelector('.batch-archive'));
  f.press(f.doc.querySelector('.batch-archive'));
  await f.until(()=>q('.archive-category')?.value==='1102');
  assert.match(q('.archive-category').selectedOptions[0].textContent,/上次同類/);
  if(!q('#gw-class-view').hidden)f.press(q('#gw-class-view'));
  assert.match(q('.archive-category').textContent,/0101 示例分類/);
  assert.equal(f.menu.querySelectorAll('input:checked').length,f.menu.querySelectorAll('.gw-note-pill.good').length);
  q('.archive-category').value='1109';
  f.press(q('#gw-bm-cancel'));
  assert.equal(f.saved.ntpcArchiveClassesV1.last,'1102');
});
for(const [mode,code] of [['emptyFunds','1102'],['emptyWorkshop','1109'],['emptyUnknown','']]){
  test('原站初始三欄空白，選定分類才帶出案次及年限 · '+mode,async t=>{
    const f=fixture(t,mode);
    await f.start(false);
    await f.until(()=>['done','paused','cancelled'].includes(f.state?.status),11000);
    assert.deepEqual(f.errors,[]);
    assert.equal(f.state.status,code?'done':'cancelled',JSON.stringify(f.state));
    assert.deepEqual(f.actions,['開1159900001','判1159900001',...(code?['確定1159900001 '+code,'關1159900001']:[])]);
    if(!code)assert.match(f.state.message,/沒有預設分類/);
  });
}
for(const mode of ['resume','resumeChanged','resumeClosed'])test('單件接續原歸檔註記，不重新核判存查 · '+mode,async t=>{
  const f=fixture(t,mode);
  f.open('1159900001');
  await f.until(()=>f.labels.get('1159900001')?.textContent.includes('如擬'));
  f.press(f.doc.querySelector('.archive'));
  const q=s=>f.menu.querySelector(s);
  assert.equal(q('.archive-category').value,'1102');
  await f.until(()=>q('#gw-bm-go').textContent==='確認接續歸檔' && !q('#gw-bm-go').disabled);
  if(mode==='resumeChanged')f.tabs.get(3).key=randomUUID();
  if(mode==='resumeClosed')f.tabs.delete(3);
  f.press(q('#gw-bm-go'));
  await f.until(()=>['done','stopped'].includes(f.state?.status),11000);
  assert.ok(!f.calls.includes('prepare'));
  assert.deepEqual(f.errors,[]);
  if(mode!=='resumeClosed'){
    assert.deepEqual(f.actions,['開1159900001','確定1159900001 1102','關1159900001']);
    assert.equal(f.state.status,'done');
  }else{
    assert.deepEqual(f.actions,['開1159900001']);
    assert.equal(f.state.status,'stopped');
  }
});
test('會畢預覽 · 只有承辦會畢列切至會辦，逐筆保留同單位及重複文字，不混入主旨或待歸',async t=>{
  const f=fixture(t,'consult'),no='1159900001',row=f.doc.querySelector('tbody tr');
  const expected='會辦意見\n【甲處】請辦理測試。\n【甲處】如擬\n【乙處】如擬\n【乙處】如擬';
  const ready=()=>f.labels.get(no)?.host.isConnected && f.labels.get(no)?.textContent===expected;
  await f.until(ready);
  assert.equal(f.doc.querySelectorAll('.gw-ntpc-consult').length,1);
  assert.equal(f.doc.querySelector('.batch-archive,.gw-ntpc-decision,.archive'),null);
  assert.equal(f.labels.get(no).host.parentNode,row.cells[5]);
  assert.equal(row.cells[5].textContent,'測試主題1');
  assert.deepEqual(f.filters.map(x=>x[1]),[0,1]); // 自開原函立即關閉，既有視窗才復原篩選
  assert.deepEqual(f.actions,['開'+no,'讀畢關窗'+no]);
  const hit=await f.restore([{docNo:no,subject:'測試主題1'}]);
  assert.equal(hit.rows.length,0);
  assert.deepEqual(f.saved,{});
  const cached=Object.values(f.temporary)[0][0];
  assert.equal(cached.consult,true);
  cached.time-=7*60*60*1000;
  f.boot();f.redraw(9);
  await f.until(ready,1500);
  assert.equal(f.actions.length,2);
  cached.time-=60*60*1000;
  f.boot();f.redraw(10);
  await f.until(ready);
  assert.equal(f.actions.length,4);
  assert.deepEqual(f.errors,[]);
});
test('會畢預覽 · 原站關窗重整後接續下一件，跳過會辦中，兩筆均不重開',async t=>{
  const f=fixture(t,'consultRedraw');
  await f.until(()=>f.count===2 && [...f.labels.values()].every(r=>r.host.isConnected && r.textContent.includes('乙處')),10000);
  assert.deepEqual(f.actions,[1,3].flatMap(i=>['開115990000'+i,'讀畢關窗115990000'+i]));
  assert.ok(f.calls.every(v=>['preview','release'].includes(v)));
  assert.deepEqual(f.errors,[]);
});
test('會畢預覽 · 內會即使顯示會畢也不讀，承辦狀態改變後不開原函',async t=>{
  const f=fixture(t,'consultInternal'),g=fixture(t,'consult');
  g.doc.querySelector('tbody tr').cells[8].textContent='尚未會畢';
  await delay(850);
  for(const a of [f,g]){
    assert.deepEqual(a.actions,[]);
    assert.equal(a.doc.querySelector('.gw-ntpc-consult'),null);
  }
});
test('會畢預覽 · 既有原函只切換及復原右側篩選，長意見不截斷，不關閉既有視窗',async t=>{
  const f=fixture(t,'consultLong');
  f.open('1159900001');
  await f.until(()=>f.labels.get('1159900001')?.textContent.endsWith('完畢'));
  assert.deepEqual(f.actions,['開1159900001']);
  assert.deepEqual(f.filters.map(x=>x[1]),[0,1,0]);
  assert.deepEqual(f.errors,[]);
});
test('會畢預覽 · 空意見只提示，仍可使用簽辦，從未核判或送出',async t=>{
  const f=fixture(t,'consultEmpty');
  await f.until(()=>f.labels.get('1159900001')?.textContent.includes('未讀到會辦意見'),10000);
  assert.deepEqual(f.actions,['開1159900001','讀畢關窗1159900001']);
  assert.ok(f.doc.querySelector('.gw-ntpc-sign'));
  assert.ok(f.calls.every(v=>['preview','release'].includes(v)));
  assert.deepEqual(f.errors,[]);
});
test('會畢預覽 · 部分關卡空白仍顯示其餘四筆，狀態變更立即撤下',async t=>{
  const f=fixture(t,'consultMixed'),no='1159900001';
  await f.until(()=>f.labels.get(no)?.textContent.includes('乙處'));
  assert.equal(f.labels.get(no).textContent.split('\n').length,5);
  f.doc.querySelector('tbody tr').cells[8].textContent='會辦中';
  await f.until(()=>!f.doc.querySelector('.gw-ntpc-consult'));
  assert.deepEqual(f.actions,['開'+no,'讀畢關窗'+no]);
  assert.deepEqual(f.errors,[]);
});
test('會畢預覽 · 切換內會再回承辦只恢復會畢列，不再開窗',async t=>{
  const f=fixture(t,'consult'),no='1159900001';
  const ready=()=>f.labels.get(no)?.host.isConnected && f.labels.get(no)?.textContent.includes('甲處');
  await f.until(ready);
  const tab=f.doc.querySelector('#tblHead input'),body=f.doc.querySelector('tbody');
  const switchTo=(id,title)=>{
    tab.id='ctl00_MainPlace_bbtnHead'+id;
    tab.value=title+'(3)';
    for(const tr of [...body.rows]){
      const replacement=tr.cloneNode(true);
      replacement.querySelectorAll('.gw-btns,.gw-ntpc-consult,.gw-due-pill').forEach(el=>el.remove());
      replacement.querySelector('a').onclick=()=>f.open(replacement.querySelector('a').textContent);
      tr.replaceWith(replacement);
    }
  };
  switchTo('InArea','內會');
  await f.until(()=>f.doc.querySelector('#gw-ntpc-bar').textContent.includes('內會'));
  assert.equal(f.doc.querySelector('.gw-ntpc-consult'),null);
  switchTo('HdlArea','承辦');
  await f.until(ready,1700);
  await delay(650);
  assert.equal(f.doc.querySelectorAll('.gw-ntpc-consult').length,1);
  assert.deepEqual(f.actions,['開'+no,'讀畢關窗'+no]);
  assert.deepEqual(f.errors,[]);
});
for(const mode of ['peekIgnored','peekFailed','peekRetry','peekNoBody','peekLostReply','peekHang','peekRerender','peekMask','peekBlank','peekLoading']){
  test('批示預覽 · 中間一件讀完或失敗都要關窗並接續後案 · '+mode,async t=>{
    const f=fixture(t,mode);
    await f.until(()=>f.labels.get('1159900003')?.textContent.includes('如擬') ||
      f.labels.get('1159900003')?.textContent.includes('其他原函'),30000);
    assert.equal(f.labels.get('1159900003').firstElementChild.textContent,'主管批示　如擬');
    const second=f.labels.get('1159900002').textContent;
    if(['peekNoBody','peekLostReply','peekHang','peekBlank'].includes(mode))assert.doesNotMatch(second,/如擬|讀取中/);
    else assert.equal(second,'主管批示　如擬承辦擬辦　閱後存查。');
    assert.deepEqual(f.actions.filter(s=>s.startsWith('開')),['開1159900001','開1159900002','開1159900003']);
    assert.equal(f.actions.filter(s=>s==='補關3').length,['peekRerender','peekMask','peekBlank','peekLoading'].includes(mode)?0:mode==='peekRetry'?2:1);
    assert.equal(f.tabs.size,1);
    assert.deepEqual(f.errors,[]);
    assert.ok(!f.calls.some(p=>['prepare','confirm','editor'].includes(p)));
  });
}
for(const mode of ['peekEdit','peekSwap','peekPin','peekRedirect','peekDialog']){
  test('批示預覽 · 關窗途中有人編輯、換案、固定分頁、換頁或出現對話框就保留 · '+mode,async t=>{
    const f=fixture(t,mode);
    await f.until(()=>f.labels.get('1159900003')?.textContent.includes('其他原函'),10000);
    assert.ok(f.tabs.has(3));
    assert.deepEqual(f.actions,['開1159900001','讀畢關窗1159900001','開1159900002','原頁未關1159900002']);
    assert.deepEqual(f.errors,[]);
  });
}
test('進待歸自動預勾後續讀到的如擬，取消全選後不再補勾',async t=>{
  const f=fixture(t,'peek');
  await f.until(()=>f.doc.querySelector('.batch-archive') && f.calls.includes('preview'));
  f.press(f.doc.querySelector('.batch-archive'));
  const picked=()=>f.menu.querySelectorAll('.gw-batch-row > input:checked').length;
  await f.until(()=>picked()===1 && !f.menu.querySelector('#gw-bm-none').disabled);
  f.press(f.menu.querySelector('#gw-bm-none'));
  await f.until(()=>f.actions.length===6 && [...f.labels.values()].every(r=>r.firstElementChild.textContent==='主管批示　如擬'),11000);
  assert.equal(picked(),0);
  assert.ok(!f.calls.includes('prepare'));
});
test('進待歸自動逐件讀批示，關閉本次原函，不改主旨、不啟動判存',async t=>{
  const f=fixture(t,'peek');
  await f.until(()=>f.actions.length===6 && [...f.labels.values()].every(r=>r.firstElementChild.textContent==='主管批示　如擬'),11000);
  assert.deepEqual(f.actions,[1,2,3].flatMap(i=>['開115990000'+i,'讀畢關窗115990000'+i]));
  assert.ok(f.calls.every(x=>['preview','release'].includes(x)));
  assert.equal(f.stats.local.decisionRead,3);
  assert.equal(f.doc.querySelector('tbody tr').cells[5].textContent,'測試主題1');
  f.press(f.doc.querySelector('.batch-archive'));
  assert.deepEqual([...f.menu.querySelectorAll('.gw-note-pill')].map(n=>n.textContent),['如擬','如擬','如擬']);
  assert.equal(f.menu.querySelectorAll('input:checked').length,3);
  assert.equal(f.menu.querySelector('.archive-code').hidden,true);
  assert.equal(f.menu.querySelector('.gw-ntpc-mail'),null);
  assert.deepEqual(f.errors,[]);
});
test('清單重畫後整批恢復批示，同文號不受主旨顯示影響，不再開窗、按批示預勾',async t=>{
  const f=fixture(t,'peek');
  await f.until(()=>[...f.labels.values()].length===3 && [...f.labels.values()].every(r=>r.textContent.includes('如擬')),11000);
  const r=await f.restore([{docNo:'1159900001',subject:'其他主旨'},{docNo:'1159900003',subject:'測試主題3'}]);
  assert.deepEqual(Array.from(r.rows,row=>row.docNo),['1159900001','1159900003']);
  f.redraw();
  await f.until(()=>[...f.labels.values()].every(r=>r.host.isConnected && r.textContent.includes('如擬')),1000);
  f.press(f.doc.querySelector('.batch-archive'));
  assert.equal(f.menu.querySelectorAll('input:checked').length,3);
  assert.equal(f.menu.querySelector('#gw-bm-all').disabled,false);
  assert.equal(f.actions.length,6);
  assert.deepEqual(f.errors,[]);
});
test('重進已決待歸，休眠喚醒及外框換號後只補讀過期的案',async t=>{
  const f=fixture(t,'session');
  const ready=()=>f.labels.size===3 && [...f.labels.values()].every(r=>r.host.isConnected && r.firstElementChild.textContent==='主管批示　如擬');
  await f.until(ready,12000);
  assert.deepEqual(f.saved,{});
  assert.equal(f.actions.length,6);
  const key=Object.keys(f.temporary)[0],rows=f.temporary[key];
  assert.equal(rows.length,3);
  for(const r of rows){
    assert.deepEqual(Object.keys(r).sort(),['details','docNo','note','subject','time']);
    r.notify=true; // 舊版留下的提示旗標不影響新版
    r.time-=4*60*60*1000;
  }
  f.boot();
  f.redraw(7);
  await f.until(ready,1800);
  f.redraw(9);
  await f.until(ready,1800);
  f.press(f.doc.querySelector('.batch-archive'));
  assert.equal(f.menu.querySelectorAll('.gw-note-pill.good').length,3);
  assert.equal(f.menu.querySelectorAll('input:checked').length,3);
  f.press(f.menu.querySelector('#gw-bm-cancel'));
  assert.equal(f.actions.length,6);
  rows.find(r=>r.docNo.endsWith('1')).time-=4*60*60*1000;
  rows.find(r=>r.docNo.endsWith('3')).subject='不同的主旨';
  f.boot();
  f.redraw(12);
  await f.until(ready,11000);
  assert.deepEqual(f.actions.slice(6),['開1159900001','讀畢關窗1159900001']);
  assert.ok(f.calls.every(x=>['preview','release'].includes(x)));
  f.boot();
  f.closeSource();
  assert.equal(f.temporary[key],undefined);
  assert.ok(Object.keys(f.temporary).every(k=>k.startsWith('gwRead:') && f.temporary[k]===true));
  assert.deepEqual(f.errors,[]);
});
for(const mode of ['lateDecision','storageFailure'])test('核判內容較晚才出現或暫存無法使用，同窗完成讀取，清單重整不重開 · '+mode,async t=>{
  const f=fixture(t,mode);
  const ready=()=>f.labels.size===3 && [...f.labels.values()].every(r=>r.host.isConnected && r.firstElementChild.textContent==='主管批示　如擬');
  await f.until(ready,13000);
  f.redraw();
  await f.until(ready,1500);
  assert.equal(f.actions.length,6);
  assert.equal(f.calls.filter(x=>x==='preview').length,3);
  assert.deepEqual(f.errors,[]);
});
test('單案分類在重開時保留，承辦有通知字樣也無須勾選通知',async t=>{
  const f=fixture(t,'notifyEarly');
  await f.until(()=>f.labels.get('1159900001')?.textContent.includes('如擬'));
  const single=()=>f.press(f.doc.querySelector('.archive')),q=s=>f.menu.querySelector(s);
  single();
  const select=q('.archive-category');
  assert.equal(select.value,'1104');
  select.value='1109';select.dispatchEvent(new f.doc.defaultView.Event('change'));
  assert.equal(q('.archive-notified,.archive-reminder'),null);
  assert.equal(q('#gw-bm-go').disabled,false);
  f.press(q('#gw-bm-cancel'));
  single();
  assert.equal(q('.archive-category').value,'1109');
  assert.equal(q('.archive-notified,.archive-reminder'),null);
  assert.equal(q('#gw-bm-go').disabled,false);
  assert.ok(!f.calls.includes('prepare')&&!f.calls.includes('confirm'));
  assert.deepEqual(f.saved,{});
  f.press(q('#gw-bm-go'));
  await f.until(()=>f.state?.status==='done',11000);
  assert.deepEqual(f.actions,['開1159900001','讀畢關窗1159900001','開1159900001','判1159900001','確定1159900001 1109','關1159900001']);
  assert.equal(f.calls.filter(v=>v==='confirm').length,1);
  assert.deepEqual(f.errors,[]);
});
test('十三件待歸一次接回，重整後批次視窗不逐件重等、不勾任何一案',async t=>{
  const f=fixture(t,'longList');
  const ready=()=>f.labels.size===13 && [...f.labels.values()].every(r=>r.host.isConnected && r.textContent.includes('如擬'));
  await f.until(ready,50000);
  f.redraw();
  await f.until(ready,2600);
  f.press(f.doc.querySelector('.batch-archive'));
  assert.equal(f.menu.querySelectorAll('.gw-note-pill.good').length,13);
  assert.equal(f.menu.querySelectorAll('input:checked').length,13);
  assert.equal(f.actions.length,26);
  assert.ok(!f.calls.includes('prepare') && !f.calls.includes('confirm'));
  assert.deepEqual(f.errors,[]);
});
for(const mode of ['existing','stale'])test('已開同案原函只讀不關，其他案件不覆蓋原視窗 · '+mode,async t=>{
  const f=fixture(t,mode);
  f.open('1159900001');
  await f.until(()=>f.labels.get('1159900003')?.textContent.includes('其他原函'));
  assert.equal(f.labels.get('1159900001').firstElementChild.textContent,'主管批示　如擬');
  assert.deepEqual(f.actions,['開1159900001']);
  assert.equal(f.calls.includes('release'),false);
  assert.ok(!f.calls.includes('readers'));
});
test('其他原函占用時保留原窗，回清單補讀兩筆缺漏，不重讀第一筆',async t=>{
  const f=fixture(t,'session');
  f.open('1159900001');
  await f.until(()=>f.labels.get('1159900003')?.textContent.includes('其他原函'));
  assert.deepEqual(f.actions,['開1159900001']);
  assert.equal(f.calls.includes('release'),false);
  f.tabs.delete(2);
  const w=f.doc.defaultView;
  w.dispatchEvent(new w.Event('focus'));
  await f.until(()=>[...f.labels.values()].every(r=>r.textContent.includes('如擬')),9500);
  assert.deepEqual(f.actions,['開1159900001','開1159900002','讀畢關窗1159900002','開1159900003','讀畢關窗1159900003']);
  assert.deepEqual(f.errors,[]);
});
test('預覽與正式原函的批示不同仍可直接判存，原函只開一次',async t=>{
  const f=fixture(t,'session');
  await f.until(()=>f.labels.size===3 && [...f.labels.values()].every(r=>r.textContent.includes('如擬')),11500);
  f.temporary[Object.keys(f.temporary)[0]].find(r=>r.docNo.endsWith('1')).note='舊批示';
  f.boot();
  f.redraw();
  await f.until(()=>f.labels.get('1159900001')?.textContent.includes('舊批示'));
  f.press(f.doc.querySelector('.archive'));
  f.press(f.menu.querySelector('#gw-bm-go'));
  await f.until(()=>f.state?.status==='done');
  assert.deepEqual(f.actions.slice(6),['開1159900001','判1159900001','確定1159900001 0101','關1159900001']);
  assert.deepEqual(f.errors,[]);
});
test('承辦跳回核判時，等原函載入後點承辦，跳回只補點一次',async t=>{
  const f=fixture(t,'leadersReset');
  await f.until(()=>f.actions.includes('讀畢關窗1159900001'),6000);
  assert.deepEqual(f.filters.filter(([n])=>n==='1159900001'),[['1159900001',true],['1159900001',true]]);
  assert.equal(f.labels.get('1159900001')?.firstElementChild.textContent,'教務主任　請轉知\n校長決行　如擬');
  assert.deepEqual(f.errors,[]);
});
test('校長決行補讀主任意見四秒，快案提早結束，逾時仍列校長決行',async t=>{
  const f=fixture(t,'leadersDelay');
  await f.until(()=>f.actions.includes('讀畢關窗1159900001'),3500);
  await f.until(()=>f.actions.length===6,15000);
  assert.deepEqual([1,2,3].map(i=>f.labels.get('115990000'+i)?.firstElementChild.textContent),
    ['教務主任　如擬\n校長決行　如擬','教務主任　如擬\n校長決行　如擬','校長決行　如擬']);
  assert.deepEqual(f.errors,[]);
});
test('校長決行附多筆主任意見，主任決行只顯示決行，缺主任不擋批示，快選只看決行',async t=>{
  const f=fixture(t,'leaders');
  const expected=['教務主任　請通知參加人員。\n總務主任(代理)　請留意時限。\n校長決行　如擬','教務主任決行　准予公假。','校長決行　如擬'];
  const displayed=()=>[1,2,3].map(i=>f.labels.get('115990000'+i)?.firstElementChild.textContent);
  await f.until(()=>f.actions.length===6,13000);
  assert.deepEqual(displayed(),expected);
  assert.doesNotMatch(JSON.stringify(f.temporary),/虛構代號/);
  assert.match(f.labels.get('1159900001').textContent,/承辦擬辦　【教務處】承辦草稿/);
  f.boot();f.redraw(9);
  await f.until(()=>[...f.labels.values()].every(r=>r.host.isConnected) && displayed().every((s,i)=>s===expected[i]),2500);
  f.press(f.doc.querySelector('.batch-archive'));
  assert.deepEqual([...f.menu.querySelectorAll('.gw-note-pill')].map(n=>n.textContent),expected);
  assert.equal(f.menu.querySelectorAll('input:checked').length,2);
  f.press(f.menu.querySelector('#gw-bm-all'));
  assert.equal(f.menu.querySelectorAll('input:checked').length,3);
  f.press(f.menu.querySelector('#gw-bm-only-ok'));
  assert.equal(f.menu.querySelectorAll('input:checked').length,2);
  assert.equal(f.actions.length,6);
  assert.deepEqual(f.errors,[]);
});
test('多筆核判照常顯示，附條件的如擬不預勾也不快選，仍能手動全選判存',async t=>{
  const f=fixture(t,'multiNotes');
  await f.until(()=>f.labels.size===3 && [...f.labels.values()].every(r=>r.firstElementChild.textContent==='主管批示　已補正，准予存查\n如擬，請轉知'),11000);
  f.press(f.doc.querySelector('.batch-archive'));
  assert.equal(f.menu.querySelector('input:checked'),null);
  assert.equal(f.menu.querySelector('#gw-bm-only-ok').disabled,true);
  assert.equal(f.menu.querySelector('input:checked'),null);
  f.press(f.menu.querySelector('#gw-bm-all'));
  assert.equal(f.menu.querySelectorAll('input:checked').length,3);
  f.press(f.menu.querySelector('#gw-bm-go'));
  await f.until(()=>f.state?.status==='done',12000);
  assert.equal(f.state.done.length,3);
  assert.deepEqual(f.errors,[]);
});
for(const batch of [false,true])test('歸檔註記已核對同案，原函重畫後直接確定並收成功通知 · '+(batch?'批次':'單案'),async t=>{
  const f=fixture(t,batch?'emptyReadRepaintBatch':'emptyReadRepaint');
  await f.start(batch);
  await f.until(()=>['stopped','done','paused'].includes(f.state?.status),12500);
  assert.equal(f.state.status,'done',f.state.message);
  assert.deepEqual([...f.state.done],batch?['1159900001','1159900003']:['1159900001']);
  assert.equal(f.calls.includes('check'),false);
  assert.equal(f.calls.filter(x=>x==='read').length,batch?2:1);
  assert.deepEqual(f.actions.filter(s=>s.startsWith('確定')),batch?['確定1159900001 1109','確定1159900003 1102']:['確定1159900001 1109']);
  assert.equal(f.actions.filter(s=>s.startsWith('關')).length,batch?2:1);
  assert.deepEqual(f.errors,[]);
});
test('歸檔註記按鍵前換了文號，明示尚未按確定，不列為已送待查',async t=>{
  const f=fixture(t,'emptyReadConfirmMismatch');
  await f.start(false);
  await f.until(()=>['cancelled','stopped'].includes(f.state?.status));
  assert.match(f.state.message,/文號.*未按.*確定/);
  assert.doesNotMatch(f.state.message,/結果待查|未按「核判存查」/);
  assert.deepEqual([...f.state.unknown],[]);
  assert.deepEqual(f.actions,['開1159900001','判1159900001']);
  assert.deepEqual(f.errors,[]);
});
for(const mode of ['emptyReadPartialList','emptyReadStaleList'])test('批次只看同案成功回條，總數不同或前案仍留清單也能接下一件 · '+mode,async t=>{
  const f=fixture(t,mode);
  await f.start(true);
  await f.until(()=>f.state?.status==='done',12000);
  assert.deepEqual([...f.state.done],['1159900001','1159900003']);
  assert.equal(f.state.unknown.length,0);
  assert.equal(f.actions.filter(s=>s.startsWith('確定')).length,2);
  assert.deepEqual(f.errors,[]);
});
test('原站每次關閉原函整頁重載，三案各開一次，保留三筆批示且不判存',async t=>{
  const f=fixture(t,'redraw');
  await f.until(()=>f.count===3 && f.labels.size===3 &&
    [...f.labels.values()].every(r=>r.host.isConnected && r.firstElementChild.textContent==='主管批示　如擬'),15000);
  await delay(800);
  assert.equal(f.count,3);
  assert.deepEqual(f.actions,[1,2,3].flatMap(i=>['開115990000'+i,'讀畢關窗115990000'+i]));
  assert.deepEqual(f.errors,[]);
});
test('點判存後可立刻確認，正在讀批示時讓出原函',async t=>{
  const f=fixture(t,'redraw');
  await f.until(()=>f.doc.querySelector('.archive') && f.calls.includes('preview'));
  f.press(f.doc.querySelector('.archive'));
  const go=f.menu.querySelector('#gw-bm-go');
  assert.ok(!go.disabled);
  f.press(go);
  await f.until(()=>['stopped','done','paused'].includes(f.state?.status),12500);
  assert.equal(f.state.status,'done',f.state.message);
  assert.equal(f.actions.filter(s=>s.startsWith('確定')).length,1);
  assert.deepEqual(f.errors,[]);
});
for(const timing of ['early','inFlight'])test('點判存後核對窗不被讀取批示的重整吃掉 · '+timing,async t=>{
  const f=fixture(t,'redraw');
  await f.until(()=>f.doc.querySelector('.archive') && (timing==='early'||f.calls.includes('preview')));
  f.press(f.doc.querySelector('.archive'));
  await f.until(()=>f.actions.includes('讀畢關窗1159900001') && f.menu?.host.isConnected && f.menu.querySelector('dialog').open,8000);
  assert.ok(f.menu?.host.isConnected && f.menu.querySelector('dialog').open,JSON.stringify(f.actions));
  assert.match(f.menu.querySelector('.gw-batch-subj').textContent,/1159900001/);
  assert.ok(!f.calls.some(p=>['prepare','confirm'].includes(p)));
  assert.deepEqual(f.errors,[]);
});
test('讀取期間有未存內容，保留本次新開的原函，不再開下一件',async t=>{
  const f=fixture(t,'edited');
  await f.until(()=>f.labels.get('1159900003')?.textContent.includes('其他原函'));
  assert.deepEqual(f.actions,['開1159900001']);
  assert.ok(!f.calls.includes('prepare'));
});
for(const mode of ['batch','single','receiptRedraw','mixed','onlySelect','mail','wrong','alertOnly','partial','all']){
  test('新北待歸清單至原函、歸檔註記、成功回條與整頁重載 · '+mode,async t=>{
    const f=fixture(t,mode);
    await f.start(['batch','partial','alertOnly','all'].includes(mode));
    if(mode==='alertOnly'){
      await f.until(()=>f.calls.includes('result'));
      assert.deepEqual(f.saved,{});
      assert.equal(f.count,0);
      assert.equal(f.state.status,'running');
      assert.equal(f.actions.length,3);
    }else if(mode==='partial'){
      await f.until(()=>f.state?.status==='paused');
      assert.deepEqual(f.saved,{ntpcArchiveClassesV1:{last:'0202',byTopic:{}}});
      assert.deepEqual([...f.state.done],['1159900001']);
      assert.deepEqual([...f.state.unknown],[]);
      assert.deepEqual([...f.state.remaining],['1159900003']);
      assert.equal(f.count,1);
      assert.deepEqual(f.actions,['開1159900001','判1159900001','確定1159900001 0202','關1159900001','開1159900003','判1159900003']);
    }else if(mode==='wrong'){
      await f.until(()=>f.state?.status==='cancelled');
      assert.equal(f.count,0);
      assert.equal(f.actions.length,2);
      assert.match(f.state.message,/文號/);
    }else{
      await f.until(()=>f.state?.status==='done',10500);
      const numbers=mode==='all'?['1159900001','1159900002','1159900003']:
        mode==='batch'?['1159900001','1159900003']:['1159900001'];
      assert.equal(f.count,numbers.length);
      if(mode==='batch')assert.equal(f.switches,2);
      if(mode==='receiptRedraw')assert.equal(f.switches,1);
      assert.deepEqual([...f.state.done],numbers);
      assert.deepEqual(f.actions,numbers.flatMap((n,i)=>['開'+n,'判'+n,'確定'+n+' '+(numbers.length>1&&!i?'0202':'0101'),'關'+n]));
    }
    assert.deepEqual(f.errors,[]);
  });
}

test('未出現歸檔註記時不重按，不誤報欄位不一致或已送待查',async t=>{
  const f=fixture(t,'emptyReadNoForm');
  await f.start(false);
  await f.until(()=>f.state?.message.includes('未連接到歸檔註記'),26000);
  assert.match(f.state.message,/尚未按確定/);
  assert.doesNotMatch(f.state.message,/結果待查|未取得一致/);
  assert.equal(f.calls.filter(x=>x==='confirm').length,0);
  assert.equal(f.actions.filter(x=>x.startsWith('判')).length,1);
  assert.deepEqual(f.errors,[]);
});
test('待歸同窗讀完多筆承辦和會辦，重繪保留，快選只看決行',async t=>{
  const f=fixture(t,'allOpinions');
  await f.until(()=>f.actions.length===6,12000);
  const check=()=>{
    const first=f.labels.get('1159900001').textContent;
    assert.match(first,/主管批示　如擬/);
    assert.match(first,/承辦擬辦　閱後存查。/);
    assert.equal(first.split('原案補充完整內容。').length,3);
    assert.match(first,/會辦意見　【甲處】請轉知。\n【乙處】核銷另辦。/);
    assert.equal(f.doc.querySelector('tbody tr').cells[5].textContent,'測試主題1');
  };
  check();
  f.redraw(9);
  await f.until(()=>f.labels.get('1159900001')?.host.isConnected && f.labels.get('1159900001').textContent.includes('乙處'),1500);
  check();
  f.press(f.doc.querySelector('.batch-archive'));
  assert.equal(f.menu.querySelectorAll('input:checked').length,3);
  assert.equal(f.actions.length,6);
  assert.deepEqual(f.errors,[]);
});
