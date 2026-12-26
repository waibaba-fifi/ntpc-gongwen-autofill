// 更新前僅檢查本擴充功能的頁面。跨版本只暫存文件識別碼，絕不存放網址、表單或案件內容。
(function(root){
  'use strict';
  const key='ntpcReconnectPagesV1', ttl=180000;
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
    typeof p.documentId==='string' && /^(?:[a-f\d]{32}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/i.test(p.documentId);
  // 在 ISOLATED 執行。外框只定位公文清單，其他子框不讀表單也不注入小幫手。
  async function inspect(paths,action,expected){
    const path=location.origin+location.pathname;
    const kind=Object.keys(paths).find(k=>paths[k]===path);
    if(window!==window.top){
      if(!window.frameElement?.matches('frame#FUNC')){
        return /\/SPEED30\/|\/ODCM(?:PRESETFLOW|SETDECISPEED)\.aspx|\/ReportViewer\.aspx/i.test(path)?'busy':'other';
      }
      const top=window.top;
      if(!['clerk','manager'].includes(kind) || top.location.origin+top.location.pathname!==paths.shell ||
        top.document.querySelectorAll('frame#FUNC').length!==1 || window.frameElement.contentDocument!==document)return 'busy';
    }else if(kind==='shell')return 'other';
    if(!kind || kind==='shell' || (expected && kind!==expected) || document.readyState!=='complete')return 'busy';
    const school=kind==='school';
    if(school && location.hash && location.hash!=='#mobilercgptmt')return 'busy';
    const mounted=()=>!!(school?window.__gongwenPanel:window.__gongwenOdis);
    const wired=()=>typeof globalThis.GW_NTPC_UPDATE_BUSY==='function' && typeof globalThis.GW_NTPC_UPDATE_CLEANUP==='function';
    if(action==='verify'){
      if(!school)await globalThis.GW_CONFIG_READY;
      return mounted() && wired()?kind:'busy';
    }
    // 在管理頁重載舊版後，保留的校網首頁可能沒有本版的隔離世界。
    // 只接回完全未掛載、沒有任何稿件的首頁，半載入或失聯的清單仍暫緩。
    const idleHome=school && window.__gongwenPanel===undefined &&
      globalThis.GW_NTPC_UPDATE_BUSY===undefined && globalThis.GW_NTPC_UPDATE_CLEANUP===undefined;
    if(action==='restore' || action==='cleared' || idleHome){
      if(mounted())return action==='restore' && wired()?'present':'busy';
      // 從清理到重接期間如有新工作，保留原頁，絕不操作現有稿件。
      if(document.querySelector('input[type=checkbox]:checked,textarea,[contenteditable=true],dialog[open],'+
          '[role=dialog]:not([hidden],[aria-hidden=true]),[aria-busy=true],#gw-ntpc-dialog,.gw-ntpc-archive-dialog,'+
          '#gw-ntpc-notice-review,#C11_RightList_FullForm,#TB_pt_name,[name=TB_pt_detail]'+
          (school?',input[type=file],input[type=password],[contenteditable=""],[contenteditable=plaintext-only]':'')))return 'busy';
      return action==='restore'?(wired()?'resume':'inject'):kind;
    }
    if(!mounted() || !wired() || globalThis.GW_NTPC_UPDATE_BUSY()!==false)return 'busy';
    if(action==='clean' && globalThis.GW_NTPC_UPDATE_CLEANUP()!==true)return 'busy';
    return kind;
  }
  const target=({tabId,documentId})=>({tabId,documentIds:[documentId]});
  const inspectTarget=(target,action,kind='')=>chrome.scripting.executeScript({
    target,world:'ISOLATED',func:inspect,args:[paths,action,kind]
  });
  async function exact(page,action){
    const results=await inspectTarget(target(page),action,page.kind);
    return results.length===1 && results[0].documentId===page.documentId?results[0].result:'busy';
  }
  async function scan(action,requester){
    const contexts=await chrome.runtime.getContexts({});
    if(!Array.isArray(contexts))return null;
    const open=contexts.filter(c=>c.contextType!=='BACKGROUND');
    // 只豁免已鎖定編輯、本人按下「立即更新」的那一份設定頁。換頁、另一份設定頁或其他工具仍會暫緩。
    if(requester){
      const [c]=open;
      if(open.length!==1 || c.contextType!=='TAB' || c.frameId!==0 ||
         c.tabId!==requester.tabId || c.documentId!==requester.documentId ||
         c.documentUrl?.split('#')[0]!==chrome.runtime.getURL('options.html'))return null;
    }else if(open.length)return null;
    // 只列出有關分頁。有編輯器、報表、流程或登入頁就延後，其他網站完全不查。
    await schoolPath();
    const tabs=await chrome.tabs.query({url:[doc+'/*',...(paths.school?[paths.school.replace('home.php','*')]:[]),
      'https://mail.google.com/mail/u/0/*fs=1*tf=cm*','https://mail.google.com/mail/u/0/*fs=1*tf=1*']});
    const pages=[];
    for(const tab of tabs){
      if(!Number.isSafeInteger(tab.id) || tab.id<0 || tab.incognito || tab.discarded || tab.frozen ||
         tab.pendingUrl || tab.status!=='complete' || !tab.url)return null;
      const url=new URL(tab.url);
      const kind=Object.keys(paths).find(k=>paths[k]===url.origin+url.pathname);
      if(!kind || url.username || url.password)return null;
      const results=await inspectTarget(kind==='shell'?{tabId:tab.id,allFrames:true}:{tabId:tab.id},action);
      const rows=results.filter(r=>r.result!=='other');
      if(rows.length!==1)return null;
      const row=rows[0],page={tabId:tab.id,documentId:row.documentId,kind:row.result};
      if(!valid(page) || (kind==='shell' ? row.frameId===0 || page.kind==='school' : row.frameId!==0 || page.kind!==kind))return null;
      pages.push(page);
    }
    return pages.sort((a,b)=>a.tabId-b.tabId);
  }
  async function restore(page,sameWorker){
    const mode=await exact(page,'restore');
    if(mode==='present')return true;
    if(!['resume','inject'].includes(mode))return false;
    const entry=page.kind==='school'?'panel.js':'odis.js';
    const groups=page.kind==='school'?[{js:root.GW_EDITION.schoolScripts}]:chrome.runtime.getManifest().content_scripts.filter(g=>g.matches.includes(paths[page.kind]) &&
      (!g.world || g.world==='ISOLATED') && g.js?.at(-1)===entry);
    if(groups.length!==1)return false;
    // 同一環境中途中止只重建介面，避免再次註冊原有設定監聽器。
    const files=sameWorker && mode==='resume'?[entry]:groups[0].js;
    await chrome.scripting.executeScript({target:target(page),world:'ISOLATED',files});
    return await exact(page,'verify')===page.kind;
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
      const age=Date.now()-saved.at;
      if(!Number.isSafeInteger(saved.at) || age<0 || age>=ttl || !Array.isArray(saved.pages) ||
         !saved.pages.every(valid) || new Set(saved.pages.map(p=>p.tabId)).size!==saved.pages.length)return false;
      if(saved.pages.some(p=>p.kind==='school'))await schoolPath();
      const results=await Promise.allSettled(saved.pages.map(p=>restore(p,!!pending)));
      return removed && results.every(r=>r.status==='fulfilled' && r.value===true);
    }catch{return false;}
  }
  async function busy(prepare=false,requester){
    let saved=false;
    try{
      const pages=await scan('check',requester);
      if(!pages || prepare!==true)return !pages;
      if(pages.length){
        // storage.session 在 reload 時清空。寫入失敗不能先拆掉按鈕。
        const snapshot={at:Date.now(),pages};
        await chrome.storage.local.set({[key]:snapshot});
        prepared=snapshot;
        saved=true;
        const results=await Promise.allSettled(pages.map(p=>exact(p,'clean')));
        if(results.some((r,i)=>r.status!=='fulfilled' || r.value!==pages[i].kind))throw new Error();
      }
      if(JSON.stringify(await scan('cleared',requester))!==JSON.stringify(pages))throw new Error();
      return false;
    }catch{
      if(saved)await reconnect();
      return true;
    }
  }
  root.GW_NTPC_UPDATE_PAGES=Object.freeze({busy,reconnect});
})(globalThis);
