// 更新前僅檢查本擴充功能的頁面。跨版本只暫存文件識別碼，絕不存放網址、表單或案件內容。
(function(root){
  'use strict';
  const key='ntpcReconnectPagesV1';
  let prepared;
  const doc='https://doc2-4.ntpc.gov.tw';
  const paths={
    shell:doc+'/ntpc_sod20/OdMainFrame.aspx',
    clerk:doc+'/NTPC_SOD20/OD40/OD4000040_2.ASPX',
    manager:doc+'/NTPC_SOD20/OD40/OD4000080_2.ASPX',
    school:''
  };
  async function schoolPath(){
    const cfg=(await chrome.storage.local.get('gwConfig')).gwConfig;
    const home=root.GW_EDITION.normalizeCreateUrl(cfg?.createUrl);
    paths.school=home && await chrome.permissions.contains({origins:[root.GW_EDITION.schoolPattern(home)]})?home:'';
  }
  const supported=kind=>['clerk','manager','school'].includes(kind);
  const valid=p=>Number.isSafeInteger(p?.tabId) && p.tabId>=0 && supported(p.kind) &&
    typeof p.documentId==='string' && !!p.documentId.trim();
  // 手動更新只取工作狀態，不收集網址、表單值、檔名或信件內容。
  async function inspect(paths,action,expected,manual){
    const path=location.origin+location.pathname;
    const kind=Object.keys(paths).find(k=>paths[k]===path);
    const stop=reason=>({reason});
    const speed=/\/SPEED30\/SUPERDESK\/SUPERDESK\/Editor$/i.test(path);
    if(speed){
      const reason=globalThis.GW_NTPC_EDITOR_UPDATE_REASON?.();
      return reason?stop(reason):'other';
    }
    {
      const flow=path.match(/\/ODCM(PRESETFLOW|SETDECISPEED|SETFILLDATA_1)\.aspx$/i);
      if(flow){
        const label={PRESETFLOW:'會辦設定',SETDECISPEED:'陳核速別',SETFILLDATA_1:'歸檔註記'}[flow[1].toUpperCase()];
        if(manual)return 'other';
        return stop('公務雲的「'+label+'」視窗仍開啟，請先完成或取消該流程。');
      }
    }
    if(window!==window.top){
      if(!window.frameElement?.matches('frame#FUNC')){
        return !manual && /\/SPEED30\/|\/ODCM(?:PRESETFLOW|SETDECISPEED)\.aspx|\/ReportViewer\.aspx/i.test(path)?'busy':'other';
      }
      const top=window.top;
      if(!['clerk','manager'].includes(kind))return manual?'other':'busy';
      if(top.location.origin+top.location.pathname!==paths.shell ||
        top.document.querySelectorAll('frame#FUNC').length!==1 || window.frameElement.contentDocument!==document)return manual?'other':'busy';
    }else if(kind==='shell')return 'other';
    if(!kind || kind==='shell' || (expected && kind!==expected) || document.readyState!=='complete')return 'busy';
    const school=kind==='school';
    const mounted=()=>!!(school?window.__gongwenPanel:window.__gongwenOdis);
    const wired=()=>typeof globalThis.GW_NTPC_UPDATE_BUSY==='function' && typeof globalThis.GW_NTPC_UPDATE_CLEANUP==='function';
    if(action==='verify'){
      if(!school)await globalThis.GW_CONFIG_READY;
      return mounted() && wired()?kind:'busy';
    }
    if(school){
      if(document.getElementById('gw-ntpc-notice-review'))
        return stop('校網有公告試填稿，請先保留內容並結束試填。');
      // 只檢查公告欄是否有內容，不讀取登入表單。不因版型預建空欄位而暫緩。
      if([...document.querySelectorAll('[id$="_RightList_FullForm"] input[type=file],input[type=file][name^="ptaFile_"]')].some(el=>el.files?.length))
        return stop('校網公告已選擇附件，請先完成這份稿件。');
      if([...document.querySelectorAll('input#TB_pt_name:not([type=password]),textarea[name=TB_pt_detail],textarea#TB_pt_detail')].some(el=>el.value.trim().length) ||
        [...document.querySelectorAll('[id$="_RightList_FullForm"] [contenteditable=true]')].some(el=>el.textContent.trim() || el.querySelector('img,video')))
        return stop('校網公告已有標題或內文，請先保留這份稿件。');
    }
    const idleHome=school && window.__gongwenPanel===undefined &&
      globalThis.GW_NTPC_UPDATE_BUSY===undefined && globalThis.GW_NTPC_UPDATE_CLEANUP===undefined;
    if(idleHome && document.querySelector('input[type=password]'))return 'other';
    if(action==='restore' || action==='cleared' || idleHome){
      if(!manual && !school && [...document.querySelectorAll('textarea,[contenteditable=true]')].some(n=>(n.value||n.textContent||'').trim()))return 'busy';
      if(mounted())return action==='restore' && wired()?'present':'busy';
      if(!manual && !school && document.querySelector('input[type=checkbox]:checked,dialog[open],'+
          '[role=dialog]:not([hidden],[aria-hidden=true]),[aria-busy=true],#gw-ntpc-dialog,.gw-ntpc-archive-dialog,'+
          '#gw-ntpc-notice-review,[id$="_RightList_FullForm"],#TB_pt_name,[name=TB_pt_detail]'+
          (school?',input[type=file],input[type=password],[contenteditable=""],[contenteditable=plaintext-only]':'')))return 'busy';
      if(manual && action==='cleared' && !wired() && !idleHome)return 'other';
      return action==='restore'?(wired()?'resume':'inject'):kind;
    }
    if(manual){
      const reason=globalThis.GW_NTPC_UPDATE_REASON?.();
      if(reason)return stop(reason);
      if(!wired() || !mounted())return 'other';
    }else if(!mounted() || !wired() || globalThis.GW_NTPC_UPDATE_BUSY()!==false)return 'busy';
    if(action==='clean' && globalThis.GW_NTPC_UPDATE_CLEANUP(manual)!==true)return 'busy';
    return kind;
  }
  const target=({tabId,documentId})=>({tabId,documentIds:[documentId]});
  const inspectTarget=(target,action,kind='',manual=false)=>chrome.scripting.executeScript({
    target,world:'ISOLATED',func:inspect,args:[paths,action,kind,manual]
  });
  async function exact(page,action,manual){
    const results=await inspectTarget(target(page),action,page.kind,manual);
    return results.length===1 && results[0].documentId===page.documentId?results[0].result:'busy';
  }
  let reason='',reopen=false;
  function blocked(message){reason=message;return null;}
  async function scan(action,requester){
    const manual=!!requester;
    const contexts=await chrome.runtime.getContexts({});
    if(!Array.isArray(contexts))return blocked('Chrome 未回報小幫手分頁，請稍後再試。');
    const open=contexts.filter(c=>c.contextType!=='BACKGROUND');
    const options=c=>c.contextType==='TAB' && c.frameId===0 &&
      c.documentUrl?.split('#')[0]===chrome.runtime.getURL('options.html');
    reopen=open.some(options);
    if(open.length || manual){
      const current=manual && open.find(c=>options(c) && c.tabId===requester.tabId && c.documentId===requester.documentId);
      if(manual && !current)return blocked('提出更新的設定頁已切換，請在目前設定頁再試。');
      for(const c of open){
        if(c===current)continue;
        if(options(c)){
          let reply;
          try{reply=await chrome.runtime.sendMessage({type:'NTPC_UPDATE_SETTINGS_STATE',tabId:c.tabId});}catch{}
          if(reply?.dirty===true)return blocked('另一個「我的設定」分頁有未儲存的修改，請先儲存。');
          if(!manual && reply?.dirty!==false)return blocked('另一個「我的設定」分頁沒有回應，請確認內容已儲存再關閉該頁。');
        }else if(c.documentUrl?.split('#')[0]===chrome.runtime.getURL('local-preview.html')){
          return blocked('「本機預覽」仍開啟，重新載入會清除預覽內容，請先完成預覽。');
        }else if(c.documentUrl?.split('#')[0]!==chrome.runtime.getURL('mail-setup.html')){
          return blocked('另一個小幫手工具仍在使用，請先完成該工具的工作。');
        }
      }
    }
    await schoolPath();
    const tabs=await chrome.tabs.query({url:[doc+'/*',...(paths.school?[paths.school.replace('home.php','*')]:[]),
      'https://mail.google.com/mail/u/0/*fs=1*tf=cm*','https://mail.google.com/mail/u/0/*fs=1*tf=1*']});
    const pages=[];
    for(const tab of tabs){
      if(tab.discarded || tab.frozen || (manual && !tab.url))continue;
      if(!tab.url)return blocked('Chrome 尚未提供工作分頁的狀態。');
      const url=new URL(tab.url);
      const kind=Object.keys(paths).find(k=>paths[k]===url.origin+url.pathname);
      const speed=/\/SPEED30\/SUPERDESK\/SUPERDESK\/Editor$/i.test(url.pathname);
      const route=/\/ODCM(?:PRESETFLOW|SETDECISPEED|SETFILLDATA_1)\.aspx$/i.test(url.pathname);
      const label=kind==='school'?'校網公告':speed?'SPEED 原函':kind==='manager'?'主管清單':'公務雲清單';
      // 其他頁面由原站持有，不拆卸、不關閉，不把開著報表或 Gmail 視為傳送中。
      if(!kind && !speed && !route)continue;
      if(!Number.isSafeInteger(tab.id) || tab.id<0 || tab.incognito || tab.discarded || tab.frozen ||
         tab.pendingUrl || tab.status!=='complete' || url.username || url.password)
        return blocked(label+'尚在切換或載入，請等頁面就緒再試。');
      let results;
      try{
        results=await inspectTarget(kind==='shell'?{tabId:tab.id,allFrames:true}:{tabId:tab.id},action,'',manual);
      }catch{return blocked('Chrome 無法連接'+label+'，請先保留內容，完成該頁工作後再試。');}
      const rows=results.filter(r=>r.result!=='other');
      const pending=rows.find(r=>r.result?.reason);
      if(pending)return blocked(pending.result.reason);
      if(!rows.length)continue;
      if(rows.length!==1)return blocked(label+'正在切換頁面，請稍後再試。');
      const row=rows[0],page={tabId:tab.id,documentId:row.documentId,kind:row.result};
      if(!valid(page) || (kind==='shell' ? row.frameId===0 || page.kind==='school' : row.frameId!==0 || page.kind!==kind))
        return blocked(label+'尚未就緒或有開啟中的工作。');
      pages.push(page);
    }
    return pages.sort((a,b)=>a.tabId-b.tabId);
  }
  async function restore(page,sameWorker,manual){
    const mode=await exact(page,'restore',manual);
    if(mode==='present')return true;
    if(!['resume','inject'].includes(mode))return false;
    const entry=page.kind==='school'?'panel.js':'odis.js';
    const groups=page.kind==='school'?[{js:root.GW_EDITION.schoolScripts}]:chrome.runtime.getManifest().content_scripts.filter(g=>g.matches.includes(paths[page.kind]) &&
      (!g.world || g.world==='ISOLATED') && g.js?.at(-1)===entry);
    if(groups.length!==1)return false;
    // 同一環境中途中止只重建介面，避免再次註冊原有設定監聽器。
    const files=sameWorker && mode==='resume'?[entry]:groups[0].js;
    await chrome.scripting.executeScript({target:target(page),world:'ISOLATED',files});
    return await exact(page,'verify',manual)===page.kind;
  }
  async function reconnect(){
    try{
      const pending=prepared;
      prepared=undefined;
      const saved=pending || (await chrome.storage.local.get(key))[key];
      if(saved===undefined)return true;
      // 更新中斷時仍有同一個背景程序，儲存區暫時不可用也要嘗試復原。
      let removed=true;
      try{await chrome.storage.local.remove(key);}catch{removed=false;}
      if(!Array.isArray(saved.pages))return false;
      const pages=[...new Map(saved.pages.filter(valid).map(p=>[p.tabId+'|'+p.documentId,p])).values()];
      if(pages.some(p=>p.kind==='school'))await schoolPath().catch(()=>{paths.school='';});
      const results=await Promise.allSettled(pages.map(p=>restore(p,!!pending,saved.manual===true)));
      return removed && (pages.length>0 || !saved.pages.length) && results.every(r=>r.status==='fulfilled' && r.value===true);
    }catch{return false;}
  }
  async function busy(prepare=false,requester){
    reason='';
    let saved=false;
    try{
      const pages=await scan('check',requester);
      if(!pages || prepare!==true)return !pages;
      if(pages.length){
        // storage.session 在 reload 時清空。寫入失敗不能先拆掉按鈕。
        const snapshot={at:Date.now(),pages,...(requester?{manual:true}:{})};
        reason='無法暫存清單位置，請確認 Chrome 本機儲存空間。';
        await chrome.storage.local.set({[key]:snapshot});
        reason='';
        prepared=snapshot;
        saved=true;
        const results=await Promise.allSettled(pages.map(p=>exact(p,'clean',!!requester)));
        const index=results.findIndex((r,i)=>r.status!=='fulfilled' || r.value!==pages[i].kind);
        if(index!==-1){
          reason=results[index].value?.reason || (pages[index].kind==='school'?'校網公告':'公文清單')+'在更新前開始了新工作。';
          throw new Error();
        }
      }
      if(!await scan('cleared',requester))throw new Error();
      return false;
    }catch{
      reason ||= '工作頁在更新前已切換，請等頁面穩定再試。';
      if(saved)await reconnect();
      return true;
    }
  }
  root.GW_NTPC_UPDATE_PAGES=Object.freeze({busy,reconnect,reason:()=>reason,reopen:()=>reopen});
})(globalThis);
