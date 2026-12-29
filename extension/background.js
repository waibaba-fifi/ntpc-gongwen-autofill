// 新北版。SPEED 傳送限已由本人啟動的單次工作，清單只能交接校網試填。正式發布由校網按鈕獨立處理。
'use strict';

try { importScripts('edition.js'); } catch (e) { /* 設定載入失敗時仍拒絕工作訊息 */ }
const EDITION = globalThis.GW_EDITION || {};
if (EDITION.id === 'ntpc-chshs' && EDITION.stage === 16) {
  try { importScripts('parser.js'); } catch { /* 以主旨前段命名 */ }
  try { importScripts('ntpc-draft-store.js'); importScripts('ntpc-draft-worker.js'); } catch { /* 保留本機郵件功能 */ }
  try { importScripts('ntpc-downloads.js'); } catch { /* 沿用 Chrome 預設下載 */ }
  try { importScripts('ntpc-stats.js'); } catch { /* 統計不影響其他操作 */ }
  try { importScripts('ntpc-launch.js'); } catch { /* 缺少清單接手程式時仍可使用編輯器 */ }
  try { importScripts('ntpc-broker.js'); } catch { /* 無法載入時保留原本預覽與試填 */ }
  try { importScripts('ntpc-archive.js'); importScripts('ntpc-archive-worker.js'); } catch { /* 保留清單查閱 */ }
  try { importScripts('ntpc-portal.js'); } catch { /* 仍可沿用同案既有的附件 */ }
}

// 只清除舊版的待辦、跨頁提示及自動傳送旗標。保留 gwConfig 與其他使用者偏好。
const LEGACY_TASK_KEYS = [
  'pendingSign', 'pendingSendOnly', 'pendingArchive', 'archiveBatch', 'pendingHandoff',
  'signAutoSend', 'lastSign', 'lastArchive', 'gwFix', 'needCreateUrlHint',
  'pendingUpdateVer', 'justUpdatedFromOptions', 'justUpdatedBannerVer',
];

async function discardLegacyTasks() {
  try {
    await chrome.storage.local.remove(LEGACY_TASK_KEYS);
  } catch (e) {
    // 即使儲存空間失效，也不得恢復執行任何待辦。
    console.warn('舊版待辦未能清除，已停用所有工作。');
  }
}

chrome.runtime.onInstalled.addListener(async (details) => {
  await discardLegacyTasks();
  if (details?.reason === 'install' && EDITION.id === 'ntpc-chshs' && EDITION.openOptionsOnInstall) {
    await chrome.runtime.openOptionsPage();
  }
});
chrome.runtime.onStartup?.addListener(discardLegacyTasks);
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

// 每一份新稿只接受一個進行中的試填。背景休眠後既有驗證一律失效，不寫入儲存區。
const CLERK_PAGE = 'https://doc2-4.ntpc.gov.tw/NTPC_SOD20/OD40/OD4000040_2.ASPX';
const MANAGER_PAGE = 'https://doc2-4.ntpc.gov.tw/NTPC_SOD20/OD40/OD4000080_2.ASPX';
const MAIN_PAGE = 'https://doc2-4.ntpc.gov.tw/ntpc_sod20/OdMainFrame.aspx';
const EDITOR_PAGE = 'https://doc2-4.ntpc.gov.tw/SPEED30/SUPERDESK/SUPERDESK/Editor';
const PREVIEW_TTL = 180000;
const seenRequests = new Set();
let pendingPreview = null;
let pendingEditor = null;
// 只暫存來源文件與一次性識別碼，不保存文號、內文、檔名、網址或檔案。
const noticeSources = new Map();

const refused = (message = '試填已取消或失效，請重新核對清單與校網新稿。') => ({ ok: false, message });
const uuid = (s) => typeof s === 'string' && /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/.test(s);
const onlyFields = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));

function validNotice(n) {
  // HTML 模式傳入的仍是純文字。由目標頁在確認模式後跳脫並產生無障礙標記。
  return onlyFields(n, ['title', 'body', 'code', 'mode']) &&
    typeof n.title === 'string' && n.title.trim() && !/[\x00-\x1f\x7f]/.test(n.title) &&
    typeof n.body === 'string' && n.body.trim() && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(n.body) &&
    ['text', 'html'].includes(n.mode) && typeof n.code === 'string' &&
    /^\d+$/.test(n.code);
}

function atPage(url, page, origin) {
  try {
    const u = new URL(url);
    const validHash = !u.hash || (page === EDITION.normalizeCreateUrl(u.origin) && u.hash === EDITION.announcementHash);
    return !u.username && !u.password && validHash && u.origin + u.pathname === page &&
      (origin === undefined || u.origin === origin);
  } catch { return false; }
}

function validSender(sender) {
  return !!chrome.runtime.id && sender?.id === chrome.runtime.id &&
    Number.isSafeInteger(sender.tab?.id) && sender.tab.id >= 0 &&
    Number.isSafeInteger(sender.frameId) && sender.frameId >= 0 &&
    typeof sender.documentId === 'string' && !!sender.documentId.trim() &&
    (!sender.documentLifecycle || sender.documentLifecycle === 'active') &&
    !sender.tab.discarded && !sender.tab.pendingUrl;
}

function isClerk(sender) {
  return atPage(sender.url, CLERK_PAGE, sender.origin) &&
    atPage(sender.tab.url, sender.frameId === 0 ? CLERK_PAGE : MAIN_PAGE);
}
function isManager(sender) {
  return atPage(sender.url, MANAGER_PAGE, sender.origin) &&
    atPage(sender.tab.url, sender.frameId === 0 ? MANAGER_PAGE : MAIN_PAGE);
}

function isTarget(job, sender, targetId) {
  return sender.tab.id === job.targetTab && sender.frameId === 0 &&
    atPage(sender.url, job.home, sender.origin) && atPage(sender.tab.url, job.home) &&
    uuid(targetId) && job.targetId === targetId && (!job.targetDoc || sender.documentId === job.targetDoc);
}

function live(job) {
  const age = Date.now() - job.startedAt;
  return pendingPreview === job && age >= 0 && (job.direct || age < PREVIEW_TTL);
}

const missingReceiver = err=>/Receiving end does not exist/i.test(err?.message||'');
// 更新後留在 Chrome 的舊頁可能不只一份。先以不帶案情、不開新稿的訊息識別。
// 排除名單只屬於這次操作。不能略過中途新增的分頁或把工作改交另一頁。
// 只有使用者啟動本校試填時才載入面板。登入頁和其他學校不會收到內容。
async function schoolMessage(job,tabId,msg){
  const send=()=>chrome.tabs.sendMessage(tabId,msg,{frameId:0});
  try{return await send();}catch(err){
    if(!live(job) || !missingReceiver(err) || !chrome.scripting?.executeScript)throw err;
    const [page]=await chrome.scripting.executeScript({
      target:{tabId,frameIds:[0]},world:'ISOLATED',
      func:home=>window===window.top && location.origin+location.pathname===home && !window.__gongwenPanel,
      args:[job.home]
    });
    if(!live(job) || !page?.documentId || !page.result)throw err;
    await chrome.scripting.executeScript({
      target:{tabId,documentIds:[page.documentId]},world:'ISOLATED',files:EDITION.schoolScripts
    });
    if(!live(job))throw err;
    return chrome.tabs.sendMessage(tabId,msg,{documentId:page.documentId});
  }
}
async function protectOldPages(job,rows){
  if(!job.direct || job.targetTab!==undefined || job.parked.size)return;
  for(const tab of rows){
    if(!live(job) || !atPage(tab.url,job.home) || tab.status!=='complete' || tab.pendingUrl ||
       tab.discarded || tab.frozen || !!tab.incognito!==job.incognito || !Number.isSafeInteger(tab.id))continue;
    try {
      const state=await schoolMessage(job,tab.id,{type:'NTPC_RPAGE_STATUS'});
      // 只有一頁時也保留已有內容的舊稿。唯一一份空白新稿仍交給表單端核對分類。
      if(state?.occupied===true && !(rows.length===1 && state.blank===true))job.parked.add(tab.id);
    }catch(err){
      if(missingReceiver(err))job.parked.add(tab.id);
    }
  }
}
async function uniqueRPage(job) {
  if (!live(job)) return false;
  const tabs = await chrome.tabs.query({ url: job.home + '*' });
  // 同一個後台即使暫時在別的模組也算第二頁，不可忽略。
  const pages = tabs.filter((tab) => {
    if(job.parked.has(tab.id))return false;
    try {
      const url = new URL(tab.url);
      return url.origin + url.pathname === job.home;
    } catch { return false; }
  });
  const page = pages[0];
  if (!live(job) || pages.length !== 1 || !atPage(page.url, job.home) || !Number.isSafeInteger(page.id) || page.id < 0 ||
      page.discarded || page.pendingUrl || !!page.incognito !== job.incognito ||
      page.id === job.sourceTab || (job.targetTab !== undefined && page.id !== job.targetTab)) return false;
  job.targetTab = page.id;
  return true;
}

async function stillCurrent(job) {
  if (!live(job)) return false;
  const result = await chrome.tabs.sendMessage(job.sourceTab,
    { type: 'NTPC_CURRENT', nonce: job.nonce }, { documentId: job.sourceDoc });
  return live(job) && result?.ok === true;
}

// 校網清單即使還看得見，按下新增後仍可能回到登入頁。只辨識分頁路徑，
// 不注入登入頁、不接觸帳密。只有在尚未交付內文時才能接回同一份工作。
const loginPage=(job,url)=>atPage(url,job.login) ||
  (typeof url==='string' && url.endsWith(EDITION.announcementHash) &&
   atPage(url.slice(0,-EDITION.announcementHash.length),job.login));
const isLoginTab=(job,tab)=>loginPage(job,tab?.url) || loginPage(job,tab?.pendingUrl);
// 校網分頁可能在另一個 Chrome 視窗。使用者切到公文後，光選取分頁不會讓該視窗浮上來。
async function showNoticeTab(job,page){
  if(!live(job) || job.targetTab===job.sourceTab || !Number.isSafeInteger(job.targetTab))return;
  if(page && page.active!==false && page.windowId===job.sourceWindow)return;
  try{
    const tab=await chrome.tabs.update(job.targetTab,{active:true});
    const windowId=tab?.windowId??page?.windowId;
    if(live(job) && Number.isSafeInteger(windowId))await chrome.windows?.update(windowId,{focused:true});
  }catch{ /* 切換失敗不會重複試填。 */ }
}
const schoolTransition=(job,url)=>{
  if(!url || url==='about:blank')return true;
  try{
    const u=new URL(url);
    return !u.username && !u.password && u.origin===new URL(job.home).origin &&
      (u.pathname==='/' || u.pathname.startsWith('/platform/')) && u.origin+u.pathname!==job.home &&
      (!u.hash || u.hash===EDITION.announcementHash);
  }catch{return false;}
};
async function waitingForLogin(job){
  if(!job.direct || job.resumed || job.phase!=='probing' || !live(job) ||
     !Number.isSafeInteger(job.targetTab) || !chrome.tabs.get)return false;
  // 在舊文件卸載和新頁確定網址間，訊息通道可能先關閉。
  for(let i=0;i<12 && live(job);i++){
    const tab=await chrome.tabs.get(job.targetTab).catch(()=>null);
    if(!tab || tab.id!==job.targetTab || !!tab.incognito!==job.incognito || tab.discarded)return false;
    if(isLoginTab(job,tab))return true;
    if(!atPage(tab.url,job.home) && !schoolTransition(job,tab.url))return false;
    if(!tab.pendingUrl && tab.status==='complete' && !job.navigationChecks && !job.newTab &&
       atPage(tab.url,job.home) && i>=2)return false;
    await new Promise(resolve=>setTimeout(resolve,150));
  }
  return false;
}
// 通知原函浮窗即可，不等待回覆，也不影響校網接續。
function noticeProgressToEditor(job,stage){
  const src=job.progress;
  if(!src)return;
  try{
    chrome.tabs.sendMessage(src.editor,{type:'NTPC_NOTICE_PROGRESS',nonce:src.nonce,targetId:src.targetId,stage},
      {frameId:0}).catch(()=>{});
  }catch{/* 原函已關閉，繼續試填。 */}
}
async function resumeAfterLogin(job){
  if(!job.direct || job.resumed || !live(job) || job.phase!=='probing' || job.targetId ||
     job.targetTab===job.sourceTab || !await stillCurrent(job))return false;
  job.resumed=true;
  job.phase='login';
  noticeProgressToEditor(job,'login');
  const loginId=job.targetTab;
  await showNoticeTab(job);
  if(!live(job))return false;
  const reply=await chrome.tabs.sendMessage(job.sourceTab,
    {type:'NTPC_CURRENT',nonce:job.nonce,waitingLogin:true},{documentId:job.sourceDoc});
  if(!live(job) || reply?.ok!==true)return false;
  // 跳轉時瀏覽器可能暫時沒有網址。只對已載入的後台查詢狀態，不向登入或過渡頁傳送案情。
  while(live(job)){
    let page=await chrome.tabs.get(job.targetTab).catch(()=>null);
    if(!live(job))return false;
    if(page && (page.id!==job.targetTab || page.discarded || !!page.incognito!==job.incognito))return false;
    if(page && ![page.url,page.pendingUrl].every(url=>atPage(url,job.home) || loginPage(job,url) || schoolTransition(job,url)))return false;
    // 有些登入流程另開後台。僅接手登入頁直接開出的唯一新分頁，排除本次之前的舊稿。
    if(!page || isLoginTab(job,page)){
      const children=(await chrome.tabs.query({url:job.home+'*'})).filter(t=>
        t.openerTabId===job.targetTab && t.id!==job.targetTab && !job.parked.has(t.id));
      if(children.length===1 && children[0].status==='complete' && !children[0].pendingUrl &&
         atPage(children[0].url,job.home) && !!children[0].incognito===job.incognito && !children[0].discarded){
        page=children[0];
        job.targetTab=page.id;
      }
    }
    if(!page)return false;
    if(!page.pendingUrl && atPage(page.url,job.home) && page.status==='complete'){
      const state=await schoolMessage(job,job.targetTab,{type:'NTPC_RPAGE_STATUS'}).catch(()=>null);
      if(!state || state.loginRequired){
        await new Promise(resolve=>setTimeout(resolve,250));
        continue;
      }
      if(state.occupied || !await stillCurrent(job) || !await uniqueRPage(job) || !live(job))return false;
      await showNoticeTab(job,page.id!==loginId?undefined:page);
      job.beforeLoginDoc=job.targetDoc;
      delete job.targetDoc;
      job.navigationChecks=0;
      job.moduleChecked=false;
      job.tabChecked=false;
      job.newTab=true;
      job.phase='probing';
      noticeProgressToEditor(job,'resume');
      return true;
    }
    await new Promise(resolve=>setTimeout(resolve,500));
  }
  return false;
}
// 承辦列直送只開本校固定公告模組，不帶公文參數。已開的分頁原樣保留。
async function openNoticeTab(job) {
  const rows=await chrome.tabs.query({url:job.home+'*'});
  await protectOldPages(job,rows);
  if(!live(job))return false;
  const available=rows.filter(t=>!job.parked.has(t.id));
  if(available.length){
    if(available.length!==1 || !await stillCurrent(job))return false;
    const page=available[0];
    if(!atPage(page.url,job.home) || !!page.incognito!==job.incognito || page.discarded)return false;
    job.targetTab=page.id;
    await showNoticeTab(job,page);
    if(page.pendingUrl || page.status==='loading')return waitForNoticeHome(job);
    if(await uniqueRPage(job))return true;
    // 休眠分頁在切到前景後才可能導往登入頁。
    return await waitingForLogin(job) && resumeAfterLogin(job);
  }
  if(!await stillCurrent(job) || !live(job))return false;
  const logins=(await chrome.tabs.query({url:job.login+'*'})).filter(t=>
    !job.parked.has(t.id) && isLoginTab(job,t) && !!t.incognito===job.incognito);
  if(logins.length){
    if(logins.length!==1 || !Number.isSafeInteger(logins[0].id) || logins[0].discarded || !live(job))return false;
    job.targetTab=logins[0].id;
    return resumeAfterLogin(job);
  }
  if(!live(job))return false;
  const tab=await chrome.tabs.create({url:job.home+EDITION.announcementHash,active:true});
  if(!live(job) || !Number.isSafeInteger(tab?.id) || job.parked.has(tab.id) || !!tab.incognito!==job.incognito)return false;
  job.targetTab=tab.id;
  job.newTab=true;
  return waitForNoticeHome(job);
}
async function waitForNoticeHome(job){
  for(let i=0;i<48 && live(job);i++){
    const pages=(await chrome.tabs.query({url:job.home+'*'})).filter(t=>!job.parked.has(t.id));
    if(pages.length>1 || !live(job))return false;
    if((!pages.length || isLoginTab(job,pages[0])) && await waitingForLogin(job))return resumeAfterLogin(job);
    if(pages.length===1 && pages[0].id===job.targetTab && pages[0].status==='complete' &&
        !pages[0].pendingUrl && atPage(pages[0].url,job.home)) {
      return await stillCurrent(job) && await uniqueRPage(job);
    }
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  return false;
}
// 沿用原版的 saveCopy 偏好。只在清單直送已完成、校網回讀成功後，才向原來的 SPEED 頁要求一份本機副本。
async function copyPreference(){
  if(!globalThis.GW_NTPC_DOWNLOADS || !chrome.storage?.local)return false;
  try{
    const settings=await chrome.storage.local.get(['gwConfig','saveCopy']);
    return typeof settings.gwConfig?.saveCopy==='boolean'?settings.gwConfig.saveCopy:settings.saveCopy!==false;
  }catch{return false;}
}
async function saveNoticeCopy(job){
  const src=job.copy;
  job.copy=null;
  const failed='本機副本未確認，請查看下載紀錄。';
  try{
    if(!src || !live(job) || !await copyPreference() || !await stillCurrent(job) ||
       !(await editorTabs({incognito:job.incognito},null,true))?.has(src.editor) ||
       !live(job) || Date.now()<src.start)return failed;
    const receipt=await chrome.tabs.sendMessage(src.editor,
      {type:'NTPC_NOTICE_COPY',nonce:src.nonce,targetId:src.targetId},{frameId:0});
    if(receipt?.ok===false && receipt.conflict===true)return '本機同名附件和原函附件內容不同，已保留原檔，請核對。';
    if(receipt?.ok!==true || !Number.isSafeInteger(receipt.count) || receipt.count<0)return failed;
    if(['reused','memory','saved'].includes(receipt.historyMode) &&
       [receipt.reused,receipt.added].every(n=>Number.isSafeInteger(n) && n>=0) && receipt.reused+receipt.added===receipt.count+1){
      const history=receipt.historyMode==='saved'?'已存最新歷程':receipt.historyMode==='memory'?'未決行，保留原歷程':'沿用歷程';
      return '本機沿用 '+receipt.reused+' 件、補存 '+receipt.added+' 件，'+history+'。';
    }
    const extra=receipt.partial?'另有未存附件或外站檔案，請核對原函。':'';
    const history=receipt.history===true?'簽辦歷程 PDF 1 件。':'未存歷程，請核對原頁。';
    return '已存入下載／公文，原函 1 件、附件 '+receipt.count+' 件。'+history+extra;
  }catch{return failed;}
}
// 趁同案原函就緒先取檔，避免 RPage 換分類期間 SPEED 重繪。只留在本次試填記憶體。
async function takeNoticeFiles(src){
  const copy=await copyPreference();
  try{
    const packet=await chrome.tabs.sendMessage(src.editor,
      {type:'NTPC_NOTICE_FILES',nonce:src.nonce,targetId:src.targetId,...(copy?{copy:true}:{})},{frameId:0});
    return {packet,copy};
  }catch{return {};}
}
async function prepareNoticeFiles(job) {
  const src=job.files;
  const {packet,copy}=await (src.prepared ||= takeNoticeFiles(src));
  job.packet=packet;
  delete src.prepared;
  if(copy && packet?.ok)job.copy=src;
}
async function dispatchPreview(job, notice) {
  if(job.files)await prepareNoticeFiles(job);
  if(!live(job))return refused();
  if(job.direct && !await openNoticeTab(job))return refused(job.resumed ?
    '登入後未能接回原分頁。請保留一個校網後台分頁，再按「校網」。' :
    '請確認校網後台已登入，只保留一個公告模組分頁，再按試填公告。');
  if (!await uniqueRPage(job)) return refused('請只開啟一個校網後台分頁，停在公告模組清單或空白新稿。');
  const { nonce } = job;
  const connect=()=>schoolMessage(job,job.targetTab,
    {type:'NTPC_PROBE',nonce,code:notice.code,...(job.label?{label:job.label}:{}),...(job.direct?{waitForModule:true}:{})});
  let probe, retries=0;
  // 新開的替代分頁也可能先顯示首頁、稍後才轉往登入。所有分支只在交付前接續。
  while(live(job) && job.phase==='probing'){
    let failure;
    probe=null;
    try{probe=await connect();}catch(err){failure=err;}
    if(probe?.ok===true)break;
    if(probe?.loginRequired || await waitingForLogin(job)){
      if(!await resumeAfterLogin(job))return refused('校網登入未完成或原案已變更，請重新按「校網」。');
      retries=0;
      continue;
    }
    if(!failure)break;
    if(!job.direct || !missingReceiver(failure) || job.navigationChecks || job.moduleChecked ||
       !live(job) || job.phase!=='probing' || !await uniqueRPage(job))
      return refused('校網公告模組未回應，未確認新稿狀態。請檢查公告分頁，未重送。');
    if(job.newTab){
      // 分頁 complete 早於 document_idle 時，只重試尚未被接收的探測。
      if(++retries>6)return refused('新開的校網後台未連線，請檢查是否已登入。');
      await new Promise(resolve=>setTimeout(resolve,250));
      if(!await stillCurrent(job) || !await uniqueRPage(job))return refused();
      continue;
    }
    job.parked.add(job.targetTab);
    delete job.targetTab;
    if(!await openNoticeTab(job) || !job.newTab || !await stillCurrent(job))
      return refused(job.resumed?'登入期間原分頁或公文已變更，未傳送公告內容。':'無法接上新版公告模組，未傳送公告內容。');
  }
  if (!live(job) || job.phase!=='probing') return refused();
  if (probe?.ok === false && typeof probe.message === 'string') return refused(probe.message);
  if (probe?.ok !== true || !uuid(probe.targetId)) return refused('校網新稿未就緒，請重新確認。');
  if(job.resumed && !job.targetDoc)return refused('未核對登入後的新稿，請檢查公告模組。');
  job.targetId = probe.targetId;
  if (!await stillCurrent(job) || !await uniqueRPage(job) || !live(job)) return refused();

  // 只送一次。工作紀錄只含路由資訊、時效及驗證進度，絕不暫存正文。
  job.phase = 'ready';
  job.startedFill=true;
  const fill = chrome.tabs.sendMessage(job.targetTab,
    { type: 'NTPC_FILL', nonce, notice, targetId: job.targetId, startedAt:job.resumed?Date.now():job.startedAt, ...(job.files?.warning?{warning:job.files.warning}:{}),
      ...(job.files?.issued?{issued:job.files.issued}:{}) }, { frameId: 0 });
  notice = null;
  let result;
  try{result=await fill;}catch{return refused('校網填入後未回應，請先檢查新稿，未重送。');}
  if (!live(job) || typeof result?.ok !== 'boolean' || typeof result.message !== 'string' ||
      (result.ok && job.phase !== 'consumed')) return refused('試填結果無法核對，請直接檢查校網新稿。');
  // 匯出歷程會開新視窗。待本機工作回報後再切到試填稿，方便直接核稿。
  if(result.ok && job.copy)noticeProgressToEditor(job,'copy');
  const copy=result.ok && job.copy ? await saveNoticeCopy(job) : '';
  if (result.ok) {
    globalThis.GW_NTPC_STATS?.bump('post');
    if(job.direct && await uniqueRPage(job).catch(()=>false))await showNoticeTab(job);
  }
  return { ok: result.ok, message: result.message+(copy?' '+copy:'') };
}

async function startPreview(msg, sender) {
  const collect=msg.type==='NTPC_DIRECT' && Object.hasOwn(msg,'filesFor');
  const keys=['type','nonce','notice'];
  if(collect)keys.push('filesFor');
  const selected=Object.hasOwn(msg,'home');
  if(selected)keys.push('home','label');
  if (!isClerk(sender) || !onlyFields(msg,keys) || !validNotice(msg.notice) ||
      seenRequests.has(msg.nonce)) return refused('請確認公告欄位並重新發起試填。');
  const board=EDITION.schoolConfig((await chrome.storage.local.get('gwConfig')).gwConfig);
  const home=board.home, label=board.categories[msg.notice.code];
  if(!home || !label || (selected ? msg.home!==home || msg.label!==label :
      home!==EDITION.defaultCreateUrl || label!==EDITION.announcement.categories[msg.notice.code]))
    return refused('請到「我的設定 → 校網公告」讀取分類並儲存，再重新開啟校網功能。');
  if(!await chrome.permissions.contains({origins:[EDITION.schoolPattern(home)]}))
    return refused('請到「我的設定 → 校網公告」按「讀取公告分類」，授權這個校網。');
  if(seenRequests.has(msg.nonce))return refused();
  if (pendingPreview) {
    if (live(pendingPreview)) return refused('已有試填進行中，請先核對上一份新稿。');
    pendingPreview.cancel();
  }
  const job = {
    home,login:home.replace(/home\.php$/,'index.php'),label:selected?label:'',
    direct: msg.type==='NTPC_DIRECT', parked:new Set(), nonce: msg.nonce, startedAt: Date.now(), phase: 'probing', code: msg.notice.code, incognito: !!sender.tab.incognito,
    sourceTab: sender.tab.id, sourceWindow:sender.tab.windowId, sourceFrame: sender.frameId, sourceDoc: sender.documentId,
  };
  if(collect){
    const src=noticeSources.get(msg.filesFor);
    if(!src || src.tab!==job.sourceTab || src.frame!==job.sourceFrame || src.doc!==job.sourceDoc ||
       src.incognito!==job.incognito || job.startedAt<src.start)
      return refused('同案附件連線已失效，請重新按「校網」。');
    noticeSources.delete(msg.filesFor);
    job.files=src;
    job.progress=src;
  }
  pendingPreview = job;
  seenRequests.add(job.nonce);
  const cancelled = new Promise((resolve) => {
    job.cancel = () => {
      if (pendingPreview === job) pendingPreview = null;
      resolve(refused());
    };
  });
  const timer = job.direct ? null : setTimeout(job.cancel, PREVIEW_TTL);
  try {
    const delivery = dispatchPreview(job, msg.notice);
    msg = null;
    return job.outcome=await Promise.race([delivery, cancelled]);
  } finally {
    clearTimeout(timer);
    if (pendingPreview === job) pendingPreview = null;
    const src=job.progress;
    if(src)try{
      chrome.tabs.sendMessage(src.editor,{type:'NTPC_NOTICE_END',nonce:src.nonce,targetId:src.targetId,fillStarted:job.startedFill===true,ok:!!job.outcome?.ok,message:job.outcome?.message||'試填未完成，請查看校網公告頁。'},
        {frameId:0}).catch(()=>{});
    }catch{ /* 原函已關閉，不影響試填結果。 */ }
  }
}

async function confirmPreview(msg, sender) {
  const job = pendingPreview;
  if (!job || !live(job) || job.nonce !== msg.nonce || job.phase === 'consumed') return refused();
  // 只在既有試填的探測期，允許同一份公告模組清單核對後開一份新稿。
  // 訊息只帶分類和識別碼。新稿核對完成前不交付標題及內文。
  if (msg.type === 'NTPC_NEW_DRAFT') {
    const entering=msg.enterModule===true, tab=msg.enterTab===true;
    const fields=['type','nonce','code'];
    if(entering || tab)fields.push(tab?'enterTab':'enterModule');
    if (job.phase!=='probing' || !onlyFields(msg,fields) ||
        msg.code!==job.code || !Number.isSafeInteger(job.targetTab) ||
        sender.tab.id!==job.targetTab || sender.frameId!==0 || sender.tab.frozen ||
        !atPage(sender.url,job.home,sender.origin) || !atPage(sender.tab.url,job.home) ||
        !!sender.tab.incognito!==job.incognito || sender.documentId===job.beforeLoginDoc || (job.targetDoc && job.targetDoc!==sender.documentId) ||
        // atPage 已限定無片段或精確的公告片段。網址帶片段不代表清單已經載入。
        (tab ? job.tabChecked || job.navigationChecks :
          entering ? job.moduleChecked || job.navigationChecks :
          (job.navigationChecks||0)>=3)) return refused();
    job.targetDoc=sender.documentId;
    if(tab){job.tabChecked=true;job.moduleChecked=true;}
    else if(entering)job.moduleChecked=true;
    else job.navigationChecks=(job.navigationChecks||0)+1;
    job.phase='openingDraft';
    if (!await stillCurrent(job) || !await uniqueRPage(job) || !live(job)) { job.cancel(); return refused(); }
    job.phase='probing';
    return {ok:true};
  }
  if (msg.type === 'NTPC_CANCEL') {
    const fromSource = onlyFields(msg, ['type', 'nonce']) && isClerk(sender) &&
      job.sourceTab === sender.tab.id && job.sourceFrame === sender.frameId && job.sourceDoc === sender.documentId;
    const fromTarget = onlyFields(msg, ['type', 'nonce', 'targetId']) && isTarget(job, sender, msg.targetId);
    if (!fromSource && !fromTarget) return refused();
    job.cancel();
    return { ok: true };
  }
  // 寫入前綁定文件，讀回後只可核銷一次。每次等待期間仍可能發生取消或換頁。
  if (!onlyFields(msg, ['type', 'nonce', 'targetId', 'consume']) || !isTarget(job, sender, msg.targetId) ||
      typeof msg.consume !== 'boolean' || job.phase !== (msg.consume ? 'verified' : 'ready')) return refused();
  job.targetDoc = sender.documentId;
  job.phase = 'checking';
  try {
    if (!await stillCurrent(job) || !await uniqueRPage(job) || !live(job)) return refused();
    if(msg.consume && job.files) {
      const src=job.files;
      job.files=null;
      const packet=job.packet;
      job.packet=null;
      if(!live(job) || !await stillCurrent(job) || !await uniqueRPage(job) || !live(job))return refused();
      job.phase='consumed';
      const elapsed=Date.now()-src.start;
      return {ok:true,attachments:elapsed>=0 && packet?.ok===true &&
        onlyFields(packet,['ok','files','skipped','outside']) ? packet : {ok:false}};
    }
    job.phase = msg.consume ? 'consumed' : 'verified';
    return { ok: true };
  } finally {
    if (job.phase === 'checking') job.phase = 'invalid';
  }
}

// SPEED 只接收清單上已查證的日期，不接受任意字串或公文內文。
const validDocNo = (value) => typeof value === 'string' && /^\d{10}$/.test(value);
// 僅在清單即將按文號時觀察本次新開的 SPEED，不能只靠文號或現有分頁推定所有權。
// 每個清單視窗最多一個觀察者。背景休眠或不確定時保留原頁。
const mailOpenings=new Map(), inactiveTemp=Object.freeze({end(){},async finish(){return false;}});
globalThis.GW_NTPC_TEMP=(()=>{
  const observers=new Map();
  function watch(sender,docNo,nonce){
    const tabs=chrome.tabs;
    if(!validSender(sender) || !isClerk(sender) || !sender.origin || sender.tab.incognito!==false || sender.tab.frozen ||
       !uuid(nonce) || !validDocNo(docNo) || !tabs?.get ||
       ![tabs.onCreated,tabs.onRemoved,tabs.onUpdated].every(e=>e?.addListener && e.removeListener))return inactiveTemp;
    const source=sender.tab.id, frame=sender.frameId, start=Date.now();
    if(observers.has(source)){observers.get(source).end();return inactiveTemp;}
    let id,ended=false,finishing=false,entered=false,complete=false,last=start,timer;
    const live=()=>{
      const now=Date.now();
      if(ended || !Number.isSafeInteger(now) || now<last || now-start>=PREVIEW_TTL)return false;
      last=now;
      return true;
    };
    const eligible=t=>t?.openerTabId===source && t.incognito===false && !t.discarded && !t.frozen && !t.pinned;
    function end(){
      if(ended)return;
      ended=true;
      clearTimeout(timer);
      observers.delete(source);
      if(mailOpenings.get(source)?.tracker===tracker)mailOpenings.delete(source);
      tabs.onCreated.removeListener(created);
      tabs.onUpdated.removeListener(updated);
      tabs.onRemoved.removeListener(removed);
      tabs.onReplaced?.removeListener?.(replaced);
    }
    function inspect(tab,change){
      if(!live() || !eligible(tab) || tab.id!==id)return end();
      // 允許最初的空白頁。離開 SPEED、換網址或重新導頁後不再取得關窗資格。
      if(complete && (change?.url!=null || tab.pendingUrl) ||
          tab.status==='complete' && !tab.url && !tab.pendingUrl)return end();
      for(const url of [tab.url,tab.pendingUrl,change?.url]){
        if(url==null)continue;
        if(!entered && (!url || url==='about:blank'))continue;
        if(!atPage(url,EDITOR_PAGE))return end();
      }
      if(atPage(tab.url,EDITOR_PAGE)){
        entered=true;
        if(tab.status==='complete' && !tab.pendingUrl)complete=true;
      }else if(entered)return end();
    }
    function created(tab){
      if(tab?.openerTabId!==source)return;
      if(!live() || last-start>3000 || id!=null || !Number.isSafeInteger(tab.id) || tab.id<0 || tab.id===source)return end();
      id=tab.id;
      inspect(tab);
    }
    function updated(tabId,change,tab){
      if(tabId===source && (change.url!=null || change.status==='loading' || change.discarded || change.frozen || tab?.pendingUrl))return end();
      if(tabId===id)inspect(tab,change);
    }
    function removed(tabId){if(tabId===source || tabId===id)end();}
    function replaced(added,removedId){removed(removedId);}
    async function finish(tabId,token,kind){
      if(ended || finishing)return false;
      finishing=true;
      try{
        if(!live() || id==null || id!==tabId || !complete || !uuid(token) ||
           !(kind==='files' && token===nonce || kind==='gmail' && token!==nonce))return false;
        const [origin,editor]=await Promise.all([tabs.get(source),tabs.get(id)]);
        if(!live() || origin?.id!==source || origin.incognito!==false || origin.pendingUrl || origin.frozen ||
           origin.discarded || !atPage(origin.url,frame===0?CLERK_PAGE:MAIN_PAGE) ||
           editor?.id!==id || !eligible(editor) || editor.status!=='complete' || editor.pendingUrl ||
           !atPage(editor.url,EDITOR_PAGE))return false;
        // 只請原文件以本次工作識別碼再核對。關窗與否不影響已完成的存檔或草稿。
        const reply=await tabs.sendMessage(id,{type:'GWL_RELEASE_EDITOR',docNo,nonce:token,kind},{frameId:0});
        return reply?.ok===true;
      }catch{return false;}
      finally{end();}
    }
    const tracker=Object.freeze({end,finish});
    try{
      observers.set(source,tracker);
      tabs.onCreated.addListener(created);
      tabs.onUpdated.addListener(updated);
      tabs.onRemoved.addListener(removed);
      tabs.onReplaced?.addListener?.(replaced);
      timer=setTimeout(end,PREVIEW_TTL);
    }catch{end();return inactiveTemp;}
    return tracker;
  }
  return Object.freeze({watch,busy:()=>observers.size>0});
})();

function validDue(value) {
  if (value === '待核對') return true;
  if (typeof value !== 'string' || value.length > 19) return false;
  const date = /^(\d{2,4})([/-])(\d{1,2})\2(\d{1,2})(?: (?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)?$/.exec(value);
  if (!date) return false;
  const year = Number(date[1]) + (date[1].length === 4 ? 0 : 1911);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return year >= 1912 && +date[4] >= 1 && +date[4] <= days[+date[3] - 1];
}

async function editorTabs(source,progress,notice=false) {
  const tabs = await chrome.tabs.query({ url: [EDITOR_PAGE, EDITOR_PAGE + '?*'] });
  const ids = new Set();
  for (const tab of tabs) {
    if (!atPage(tab.url, EDITOR_PAGE) || !!tab.incognito !== !!source.incognito) continue;
    if(notice && (tab.discarded || tab.frozen))continue;
    // 記下仍在載入的原函，先比對已就緒的分頁。沒有匹配時再等候，避免重開。
    if(notice && (tab.pendingUrl || tab.status==='loading')){
      if(progress)progress.loading=true;
      continue;
    }
    if(progress && (tab.pendingUrl || tab.status==='loading'))progress.loading=true;
    if (!Number.isSafeInteger(tab.id) || tab.id < 0 || tab.id === source.id || ids.has(tab.id) ||
        tab.discarded || tab.frozen || tab.pendingUrl || tab.status === 'loading') return null;
    ids.add(tab.id);
    if(progress && tab.openerTabId===source.id)(progress.own??=new Set()).add(tab.id);
  }
  return ids;
}

const editorStopped = () => refused('無法確認同案或預覽已失效，請核對承辦清單及已開啟的公文視窗。');
function editorLive(job) {
  const now = Date.now();
  if (pendingEditor !== job || !Number.isSafeInteger(now) ||
      now < job.lastCheck || now - job.startedAt >= PREVIEW_TTL) return false;
  job.lastCheck = now;
  return true;
}

const lastEditors=new Map();
async function matchEditor(job, { type, nonce, docNo, due }, source) {
  const progress={};
  const candidates = await editorTabs(source.tab,progress,type==='NTPC_READ_NOTICE');
  const continuing=type==='NTPC_CONTINUE_MAIL',gmail=type==='NTPC_OPEN_GMAIL';
  const mail=continuing || type==='NTPC_OPEN_MAIL' || type==='NTPC_OPEN_GMAIL',decision=type==='NTPC_READ_DECISION';
  const notice=type==='NTPC_READ_NOTICE';
  const noticeLoading=r=>notice && onlyFields(r,['ok','loading']) && r.ok===false && r.loading===true;
  if (!editorLive(job))return editorStopped();
  if (!candidates)return (mail || decision || notice) && progress.loading?{ok:false,loading:true}:editorStopped();
  const last=lastEditors.get(source.tab.id);
  const prior=last?.doc===source.documentId && last.no===docNo ? last.ids : null;
  if(!prior)lastEditors.set(source.tab.id,{doc:source.documentId,no:docNo,ids:candidates});
  if (notice && !candidates.size && progress.loading)return {ok:false,loading:true};
  if (!candidates.size && (mail || decision || notice)) return {ok:false,needEditor:true};
  if (!candidates.size) return refused('請先開啟這份公文的 SPEED 編輯器，再從承辦清單預覽。');
  // 一律先向各視窗取得自己的識別結果，不把選案文號廣播給其他案件。
  const matches = await Promise.all([...candidates].map(async (tabId) => {
    job.tabs.add(tabId);
    let result;
    try{
      const reply=chrome.tabs.sendMessage(tabId, { type: 'NTPC_IDENTIFY', nonce }, { frameId: 0 });
      if(notice){
        // 更新前的舊頁可能沒有接收器，或一直未回覆。只交給有回覆且文號相符的頁面。
        let timer;
        try{
          result=await Promise.race([reply,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),1500);})]);
        }finally{clearTimeout(timer);}
        if(result==null)return false;
      }else result=await reply;
    }catch(error){
      if(notice && (missingReceiver(error) || /message (?:port|channel) closed|No tab with id/i.test(error?.message||'')))return false;
      if(!gmail)throw error;
      progress.noReceiver=true;
      return null;
    }
    if(noticeLoading(result)){
      progress.loading=true;
      return false;
    }
    if (!onlyFields(result, ['ok', 'docNo', 'targetId']) || result.ok !== true ||
        !validDocNo(result.docNo) || !uuid(result.targetId)) return null;
    return result.docNo === docNo ? { tabId, targetId: result.targetId } : false;
  }));
  if (!editorLive(job))return editorStopped();
  // SPEED 分頁可能先顯示 complete。校網只接受明確的「載入中」，拒絕讀取或重複文號立即停止。
  if(matches.includes(null) && !((gmail || notice) && matches.some(Boolean)))return gmail?{ok:false,loading:true,code:progress.noReceiver?'noReceiver':'heading'}:editorStopped();
  const matched = matches.filter(Boolean), own=matched.filter(x=>progress.own?.has(x.tabId));
  const fresh=prior?own.filter(x=>!prior.has(x.tabId)):[];
  const selected=fresh.length===1?fresh:own.length===1?own:matched;
  if(selected.length)lastEditors.delete(source.tab.id);
  if(notice && !selected.length && progress.loading)return {ok:false,loading:true};
  if (!selected.length && (mail || notice)) return {ok:false,needEditor:true};
  if((gmail || notice) && selected.length>1)return {ok:false,code:'duplicate'};
  if (selected.length !== 1) return refused('找不到唯一相符的公文視窗，請核對文號並排除重複視窗。');
  const current = await chrome.tabs.sendMessage(source.tab.id,
    { type: 'NTPC_SOURCE_CURRENT', nonce }, { documentId: source.documentId });
  if (!editorLive(job) || !onlyFields(current, ['ok']) || current.ok !== true) return editorStopped();
  const latest = await editorTabs(source.tab,null,notice);
  if (!editorLive(job) || !latest?.has(selected[0].tabId))return editorStopped();
  if (!notice && !gmail && (latest.size !== candidates.size ||
      [...candidates].some((id) => !latest.has(id)))) return editorStopped();
  const { tabId, targetId } = selected[0];
  if(decision){
    // 一次性唯讀回覆。批示只給啟動此工作的清單，不建立公告、郵件或簽辦作業。
    const data=await chrome.tabs.sendMessage(tabId,
      {type:'NTPC_DECISION_TEXT',nonce,docNo,due,targetId,startedAt:job.startedAt},{frameId:0});
    if(!editorLive(job) || !onlyFields(data,['ok','subject','note']) || data.ok!==true ||
       typeof data.subject!=='string' || !data.subject.trim() ||
       typeof data.note!=='string' || !data.note.trim() || data.note.length>2000)return editorStopped();
    const check=await chrome.tabs.sendMessage(source.tab.id,{type:'NTPC_SOURCE_CURRENT',nonce},{documentId:source.documentId});
    if(!editorLive(job) || !onlyFields(check,['ok']) || check.ok!==true)return editorStopped();
    return {ok:true,subject:data.subject,note:data.note};
  }
  if (notice) {
    // 只回覆啟動這項工作的同一份清單，並與校網試填分開。原文不進入儲存區。
    const text=await chrome.tabs.sendMessage(tabId,
      {type:'NTPC_NOTICE_TEXT',nonce,docNo,due,targetId,startedAt:job.startedAt},{frameId:0});
    if (noticeLoading(text) && editorLive(job)) return {ok:false,loading:true};
    if (editorLive(job) && onlyFields(text,['ok','code']) && text.ok===false &&
        ['partial','restricted','unreadable','unstable'].includes(text.code)) return {ok:false,code:text.code};
    const warning=['subject','partial','long','truncated'].includes(text?.warning)?{warning:text.warning}:{};
    // 發文日只供側欄推算下架時間，不寫進公告標題、本文或附件。
    const issue=typeof text?.issued==='string' && /^(?:中華民國|民國)?\d{2,3}[年./-]\d{1,2}[月./-]\d{1,2}日?$/.test(text.issued)?{issued:text.issued}:{};
    if (!editorLive(job) || !onlyFields(text,['ok','subject','body',...Object.keys(warning),...Object.keys(issue)]) || text.ok!==true ||
        typeof text.subject!=='string' || !text.subject.trim() ||
        typeof text.body!=='string' || !text.body.trim()) return editorStopped();
    const check=await chrome.tabs.sendMessage(source.tab.id,{type:'NTPC_SOURCE_CURRENT',nonce},{documentId:source.documentId});
    if (!editorLive(job) || !onlyFields(check,['ok']) || check.ok!==true) return editorStopped();
    for(const [key,src] of noticeSources)if(src.tab===source.tab.id && src.frame===source.frameId)noticeSources.delete(key);
    noticeSources.set(nonce,{tab:source.tab.id,frame:source.frameId,doc:source.documentId,
      editor:tabId,nonce,targetId,start:job.startedAt,incognito:!!source.tab.incognito,...warning,...issue});

    return {ok:true,subject:text.subject,body:text.body,...warning};
  }
  if(mail){
    // 下載期間若已切去別處，不搶走焦點。只從清單、本案或本次報表接續。
    if(continuing){
      const [front,...rest]=await chrome.tabs.query({active:true,lastFocusedWindow:true});
      const proof=lastReport;
      const sameReport=proof && proof.editor===tabId && front?.id===proof.report &&
        front?.windowId===proof.window && atPage(front?.url,reportPage) &&
        Date.now()>=proof.time && Date.now()-proof.time<30000;
      if(!editorLive(job) || !front || rest.length || front.pendingUrl || front.discarded ||
         front.frozen || !!front.incognito!==!!source.tab.incognito ||
         (front.id!==source.tab.id && front.id!==tabId && !sameReport))return {ok:false,away:true};
    }
    // 就地開啟轉寄面板，原函、郵件內容及附件不回傳清單。
    const tab=await chrome.tabs.update(tabId,{active:true});
    if(Number.isSafeInteger(tab?.windowId))await chrome.windows?.update(tab.windowId,{focused:true});
    if(!editorLive(job))return editorStopped();
    const recheck=await chrome.tabs.sendMessage(source.tab.id,
      {type:'NTPC_SOURCE_CURRENT',nonce},{documentId:source.documentId});
    if(!editorLive(job) || !onlyFields(recheck,['ok']) || recheck.ok!==true)return editorStopped();
    if(gmail){
      const failure=(r)=>({ok:false,code:['changed','connection','loading','busy','letter','existing','attachments','noHistory',
        'folder','size','ambiguous','identity','original','unavailable','download','history','gmail'].includes(r?.code)?r.code:'changed'});
      const ask=type=>chrome.tabs.sendMessage(tabId,{type,nonce,docNo,due,targetId,startedAt:job.startedAt,
        ...(type==='NTPC_SHOW_GMAIL' && job.decided?{decided:true}:{})},{frameId:0});
      const ready=await ask('NTPC_GMAIL_READY');
      if(!ready?.ok || !onlyFields(ready,['ok']))return failure(ready);
      // 等待期間可能已換案，開始下載或傳到 Gmail 前再確認同一份來源和編輯器。
      const pages=await editorTabs(source.tab);
      if(!editorLive(job) || !pages?.has(tabId))return failure();
      const again=await chrome.tabs.sendMessage(source.tab.id,{type:'NTPC_SOURCE_CURRENT',nonce},{documentId:source.documentId});
      if(!editorLive(job)||!onlyFields(again,['ok'])||again.ok!==true)return failure();
      // 匯出報表時，SPEED 的子框架載入也會引發分頁 loading。
      // 交接後以原文件的單次回覆核對結果。主頁離開、丟棄、關閉或逾時仍作廢。
      job.gmailHandoff=true;
      const result=await ask('NTPC_SHOW_GMAIL');
      if(!editorLive(job)||result?.ok!==true || !onlyFields(result,['ok','count','reused','added',
          ...(['memory','saved','reused'].includes(result.historyMode)?['historyMode']:[]),
          ...(result.opinionWarning===true?['opinionWarning']:[])]) ||
          ![result.count,result.reused,result.added].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=102) ||
          result.count<2 || result.reused+result.added+1!==result.count)return failure(result);
      job.gmailEditor=tabId;
      return result;
    }
    const result=await chrome.tabs.sendMessage(tabId,
      {type:'NTPC_SHOW_MAIL',nonce,docNo,due,targetId,startedAt:job.startedAt},{frameId:0});
    if(!editorLive(job) || !onlyFields(result,['ok']))return editorStopped();
    return {ok:result.ok===true};
  }
  const result = await chrome.tabs.sendMessage(tabId,
    { type: 'NTPC_SHOW', nonce, docNo, due, targetId, startedAt: job.startedAt }, { frameId: 0 });
  if (!editorLive(job) || !onlyFields(result, ['ok', 'message']) || typeof result.ok !== 'boolean' ||
      typeof result.message !== 'string' || !result.message.trim() ||
      result.message.length > 300 || /\d{10}/.test(result.message)) return editorStopped();
  return { ok: result.ok, message: result.message };
}

async function viewEditor(msg, sender, afterReply) {
  const gmail=msg.type==='NTPC_OPEN_GMAIL', retry=gmail && Object.hasOwn(msg,'openingNonce');
  const keys=['type','nonce','docNo','due'];
  if(retry)keys.push('openingNonce');
  if(gmail && msg.decided===true)keys.push('decided');
  if (!isClerk(sender) || !onlyFields(msg,keys) || retry && (!uuid(msg.openingNonce) || msg.openingNonce===msg.nonce) ||
      !validDocNo(msg.docNo) || !validDue(msg.due) || seenRequests.has(msg.nonce)) return editorStopped();
  if (pendingEditor) {
    if (editorLive(pendingEditor)) return refused('正在核對公文視窗，請勿重複操作。');
    pendingEditor.stop();
  }
  const startedAt = Date.now();
  if (!Number.isSafeInteger(startedAt)) return editorStopped();
  // 背景工作只記錄時效與分頁，不保存個案資料。切案、換頁與逾時一律停下。
  const job = { startedAt, lastCheck: startedAt, tabs: new Set([sender.tab.id]),decided:msg.decided===true };
  pendingEditor = job;
  seenRequests.add(msg.nonce);
  const stopped = new Promise((resolve) => {
    job.stop = () => {
      if (pendingEditor === job) pendingEditor = null;
      resolve(editorStopped());
    };
  });
  const changed = (id, info) => {
    if (job.tabs.has(id) && (info.url || info.discarded || (info.status === 'loading' && !job.gmailHandoff))) job.stop();
  };
  const removed = (id) => { if (job.tabs.has(id)) job.stop(); };
  const timer = setTimeout(job.stop, PREVIEW_TTL);
  const source=sender.tab.id, opening=mailOpenings.get(source);
  const sameOpening=retry && opening && opening.nonce===msg.openingNonce && opening.doc===sender.documentId &&
    opening.frame===sender.frameId && opening.docNo===msg.docNo && opening.due===msg.due && sender.tab.incognito===false;
  if(opening && !sameOpening)opening.tracker.end();
  try {
    chrome.tabs.onUpdated?.addListener(changed);
    chrome.tabs.onRemoved?.addListener(removed);
    const result=await Promise.race([matchEditor(job, msg, sender), stopped]);
    if(gmail && !retry && result.needEditor===true){
      const tracker=GW_NTPC_TEMP.watch(sender,msg.docNo,msg.nonce);
      if(tracker!==inactiveTemp)mailOpenings.set(source,{tracker,doc:sender.documentId,frame:sender.frameId,
        docNo:msg.docNo,due:msg.due,nonce:msg.nonce});
    }else if(sameOpening && mailOpenings.get(source)===opening){
      if(result.ok && job.gmailEditor!=null){
        mailOpenings.delete(source);
        afterReply(()=>opening.tracker.finish(job.gmailEditor,msg.nonce,'gmail'));
      }else if(!result.loading && !result.needEditor)opening.tracker.end();
    }
    return result;
  } catch(error) {
    if(sameOpening)opening.tracker.end();
    throw error;
  } finally {
    if (pendingEditor === job) pendingEditor = null;
    clearTimeout(timer);
    chrome.tabs.onUpdated?.removeListener(changed);
    chrome.tabs.onRemoved?.removeListener(removed);
  }
}

// 寄信面板使用同一下載管理員。只允許已核對的 SPEED 原頁逐一交付勾選檔案。
let mailDownload,mailReceipt;
async function mailFiles(msg,sender){
  const fail={ok:false}, manager=globalThis.GW_NTPC_DOWNLOADS;
  if(!manager || !validSender(sender) || sender.frameId!==0 || sender.tab.frozen || !uuid(msg.nonce) ||
    !atPage(sender.url,EDITOR_PAGE,sender.origin) || !atPage(sender.tab.url,EDITOR_PAGE))return fail;
  if(msg.type==='NTPC_MAIL_REVEAL'){
    const r=mailReceipt;
    if(!r || !onlyFields(msg,['type','nonce']) || r.nonce!==msg.nonce || r.tab!==sender.tab.id ||
       r.doc!==sender.documentId || Date.now()<r.start || Date.now()-r.start>=PREVIEW_TTL)return fail;
    await chrome.downloads.show(r.id);
    return {ok:true};
  }
  let j=mailDownload;
  if(j && !j.live())j.end();
  if(msg.type==='NTPC_MAIL_PLAN'){
    const fields=['type','nonce','docNo','subject','names','pdf'];
    if(msg.pdf && Object.hasOwn(msg,'mainName'))fields.push('mainName');
    if(Object.hasOwn(msg,'renames'))fields.push('renames');
    if(mailDownload || !onlyFields(msg,fields) ||
       !validDocNo(msg.docNo) || typeof msg.pdf!=='boolean' || !Array.isArray(msg.names) ||
       !msg.names.every(n=>typeof n==='string') || !msg.names.length&&!msg.pdf ||
       new Set(msg.names.map(n=>n.toLowerCase())).size!==msg.names.length)return fail;
    const start=Date.now();
    j={tab:sender.tab.id,doc:sender.documentId,nonce:msg.nonce,live:()=>mailDownload===j &&
      Date.now()>=start && Date.now()-start<PREVIEW_TTL};
    j.download=manager.begin({no:msg.docNo,subject:msg.subject,names:msg.names,count:msg.names.length,
      incognito:!!sender.tab.incognito,includePdf:msg.pdf,mailOnly:true,mainName:msg.mainName,renames:msg.renames,
      priorFolder:globalThis.CH_CASE_PATH?.(sender,msg.docNo,msg.subject)},j.live);
    if(!j.download)return fail;
    mailReceipt=null;
    mailDownload=j;
    j.end=()=>{clearTimeout(j.timer);j.download.end();if(mailDownload===j)mailDownload=null;};
    j.timer=setTimeout(j.end,PREVIEW_TTL);
    return {ok:true,...await j.download.prepare?.(sender)};
  }
  if(!j?.live() || j.nonce!==msg.nonce || j.tab!==sender.tab.id || j.doc!==sender.documentId || j.busy)return fail;
  j.busy=true;
  try{
    if(msg.type==='NTPC_MAIL_BYTES' && onlyFields(msg,['type','nonce','name','b64']))
      return {ok:await j.download.save(msg.name,msg.b64)};
    if(msg.type==='NTPC_MAIL_EML' && onlyFields(msg,['type','nonce','name','b64']))
      return {ok:await j.download.save(msg.name,msg.b64,true)};
    if(msg.type==='NTPC_MAIL_PDF' && onlyFields(msg,['type','nonce','compose']) && msg.compose===true){
      j.compose=true;
      return {ok:j.download.arm()};
    }
    if(!onlyFields(msg,['type','nonce']))return fail;
    if(msg.type==='NTPC_MAIL_PDF')return {ok:j.download.arm()};
    if(msg.type==='NTPC_MAIL_END'){j.end();return {ok:true};}
    if(msg.type==='NTPC_MAIL_DONE'){
      try{
        const result=await j.download.done();
        const id=result.ok && j.download.receipt?.();
        if(result.ok && j.compose)result.originals=j.download.originals?.();
        if(Number.isSafeInteger(id))mailReceipt={id,tab:j.tab,doc:j.doc,nonce:j.nonce,start:Date.now()};
        return result;
      }finally{j.end();}
    }
    return fail;
  }catch{j.end();return fail;}finally{j.busy=false;}
}

// 優先用 Chrome 的來源分頁配對。若新視窗沒有 openerTabId，只接受本次唯一無來源報表，
// 報表端還要核對本次開啟時間與文號，回傳後再比對原函、逐筆意見及時間。
// 等待文件載入可以重查，交付匯出後中斷則不可重送。
const reportPage='https://doc2-4.ntpc.gov.tw/NTPC_SOD20/OdPub/ReportViewer.aspx';
function historySource(sender){
  return validSender(sender) && sender.frameId===0 && !sender.tab.frozen &&
    atPage(sender.url,EDITOR_PAGE,sender.origin) && atPage(sender.tab.url,EDITOR_PAGE);
}
// SPEED 有時重用舊窗，新彈窗也可能漏掉動態註冊的 onCreated。
// 按列印前只取既有分頁編號。另由報表腳本核對新文件建立時間、文號和實際交付的 PDF。
const historyWindows=new Map();
async function watchHistory(msg,sender){
  if(!historySource(sender) || !onlyFields(msg,['type','docNo']) || !validDocNo(msg.docNo) ||
     !chrome.tabs.get || !chrome.tabs.remove)return false;
  const key=sender.documentId, editor=sender.tab.id;
  historyWindows.get(key)?.end();
  const prior=new Set((await chrome.tabs.query({})).map(tab=>tab.id));
  if(!prior.has(editor) || historyWindows.has(key))return false;
  const start=Date.now();
  const end=()=>{
    prior.clear();
    clearTimeout(timer);
    if(historyWindows.get(key)===job)historyWindows.delete(key);
  };
  const job={editor,docNo:msg.docNo,end,claim(target,time){
    if(job.target || !Number.isSafeInteger(target.id) || prior.has(target.id) || target.pinned ||
       (target.openerTabId!=null && target.openerTabId!==editor) ||
       !Number.isInteger(target.windowId) || time<start || Date.now()-time>=180000)return false;
    prior.clear();
    job.target={id:target.id,windowId:target.windowId,url:target.url.split('#')[0],opener:target.openerTabId,time};
    clearTimeout(timer);
    timer=setTimeout(end,180000);
    return true;
  }};
  let timer=setTimeout(end,90000);
  historyWindows.set(key,job);
  return true;
}
async function releaseHistory(msg,sender){
  if(!historySource(sender) || !onlyFields(msg,['type','time','docNo']))return false;
  const job=historyWindows.get(sender.documentId), target=job?.target;
  if(!target || job.editor!==sender.tab.id || job.docNo!==msg.docNo || target.time!==msg.time)return false;
  job.end();
  const current=tab=>Date.now()>=target.time && Date.now()-target.time<180000 &&
    tab?.id===target.id && tab.windowId===target.windowId && tab.url?.split('#')[0]===target.url && atPage(target.url,reportPage) &&
    tab.openerTabId===target.opener && (target.opener==null || target.opener===job.editor) &&
    !!tab.incognito===!!sender.tab.incognito && !tab.pinned && !tab.discarded && !tab.frozen &&
    !tab.pendingUrl && tab.status==='complete';
  if(!current(await chrome.tabs.get(target.id)))return false;
  const check=await chrome.tabs.sendMessage(target.id,
    {type:'NTPC_CRYSTAL_RELEASE',time:target.time,docNo:job.docNo},{frameId:0});
  if(check?.ok!==true || !current(await chrome.tabs.get(target.id)))return false;
  await chrome.tabs.remove(target.id);
  return true;
}
// 從郵件面板開報表後，若使用者仍在本次報表上，匯出成功就切回同一封信。
async function returnToMail(sender,target,time){
  try{
    if(target.openerTabId!==sender.tab.id || !Number.isInteger(sender.tab.windowId))return;
    const editor=await chrome.tabs.get(sender.tab.id);
    if(!editor || editor.windowId!==sender.tab.windowId || editor.status!=='complete' ||
        editor.discarded || editor.frozen || editor.pendingUrl || !atPage(editor.url,EDITOR_PAGE))return;
    const sameWindow=editor.windowId===target.windowId;
    if(!sameWindow && !editor.active)return;
    const ok=await chrome.tabs.sendMessage(editor.id,{type:'NTPC_MAIL_ACTIVE',time},{documentId:sender.documentId});
    if(ok?.ok!==true)return;
    const [top,...others]=await chrome.tabs.query({active:true,lastFocusedWindow:true});
    if(others.length || !top || top.id!==target.id || top.windowId!==target.windowId ||
        top.openerTabId!==editor.id || top.url!==target.url || top.status!=='complete' ||
        top.pendingUrl || top.discarded || top.frozen || Date.now()<time || Date.now()-time>=30000)return;
    if(sameWindow)await chrome.tabs.update(editor.id,{active:true});
    else await chrome.windows.update(editor.windowId,{focused:true});
  }catch{ /* 無法確認焦點時保留既有視窗，不重開報表。 */ }
}
let lastReport;
async function historyExport(msg,sender){
  const fail=message=>({ok:false,message});
  if(!historySource(sender)||!onlyFields(msg,msg.returnToMail===true?['type','time','docNo','returnToMail']:['type','time','docNo'])||
     !Number.isSafeInteger(msg.time)||!validDocNo(msg.docNo))return fail('無法辨識歷程來源。');
  const watcher=historyWindows.get(sender.documentId);
  const live=()=>Date.now()>=msg.time && Date.now()-msg.time<30000;
  let reason='none';
  while(live()){
    const pages=(await chrome.tabs.query({url:reportPage+'*'})).filter(t=>atPage(t.url,reportPage) &&
      t.id!==sender.tab.id && !!t.incognito===!!sender.tab.incognito);
    const tabs=pages.filter(t=>t.openerTabId===sender.tab.id);
    const candidates=tabs.length?tabs:pages.filter(t=>t.openerTabId==null);
    let target=candidates[0];
    if(candidates.length>1){
      // 同案再次存檔或連續辦案時，使用者可能保留前次的歷程。只排除明確早於此次開窗的文件。
      // 載入中的報表先等候，兩份同時建立、無回應或時間不明都不可用分頁順序猜測。
      const conflict=()=>fail(tabs.length?'同一原函開啟了多個報表，未匯出。':
        '同時有多個歷程視窗，無法判斷哪份是本次報表。');
      if(candidates.some(t=>t.discarded || t.frozen))return conflict();
      if(candidates.some(t=>t.status!=='complete'||t.pendingUrl)){
        reason='loading';await new Promise(r=>setTimeout(r,250));continue;
      }
      const periods=await Promise.all(candidates.map(async tab=>{
        try {
          const answer=await chrome.tabs.sendMessage(tab.id,{type:'NTPC_CRYSTAL_AGE',time:msg.time},{frameId:0});
          return answer?.period;
        } catch { return null; }
      }));
      if(periods.some(p=>p!=='old' && p!=='current'))return conflict();
      const current=candidates.filter((_,index)=>periods[index]==='current');
      if(current.length>1)return conflict();
      if(!current.length){reason='old';await new Promise(r=>setTimeout(r,250));continue;}
      target=current[0];
    }
    if(!target)reason=pages.length?'other':'none';
    else if(target.status!=='complete' || target.discarded || target.pendingUrl || target.frozen)reason='loading';
    if(live() && target?.status==='complete'&&!target.discarded&&!target.pendingUrl&&!target.frozen){
      let answer;
      try{answer=await chrome.tabs.sendMessage(target.id,{type:'NTPC_CRYSTAL_EXPORT',time:msg.time,docNo:msg.docNo},{frameId:0});}
      catch(err){
        if(!/Receiving end does not exist/i.test(err?.message||''))return fail('歷程匯出回應中斷，未重試。');
        answer={waiting:true,reason:'receiver'};
      }
      if(!answer?.waiting){
        if(answer?.ok && typeof answer.b64==='string' && answer.b64.startsWith('JVBERi0')){
          const proof=lastReport={editor:sender.tab.id,report:target.id,window:target.windowId,time:msg.time};
          setTimeout(()=>{if(lastReport===proof)lastReport=null;},30000);
          if(watcher && watcher===historyWindows.get(sender.documentId) && watcher.docNo===msg.docNo &&
              watcher.editor===sender.tab.id && watcher.claim(target,msg.time))answer.canRelease=true;
          if(msg.returnToMail===true)await returnToMail(sender,target,msg.time);
        }
        return answer || fail('無法核對報表匯出結果。');
      }
      reason=answer.reason;
    }
    await new Promise(r=>setTimeout(r,250));
  }
  const failures={
    other:'報表來源顯示為另一分頁，未匯出。',loading:'報表頁面尚未載入完成，未匯出。',
    old:'仍是前次開啟的報表，未匯出。',number:'無法從報表核對本案文號，未匯出。',
    receiver:'報表頁未載入本版小幫手，未匯出。'
  };
  return fail(failures[reason]||'未找到本次開啟且文號相符的歷程表，未自動存檔。');
}

let portalBroker,archiveWorker;
function receiveMessage(msg, sender, sendResponse) {
  if(msg?.type==='GWA_RECEIPT'){
    sendResponse({ok:validSender(sender) && !!archiveWorker?.receipt(msg,sender)});
    return false;
  }
  if(msg?.type==='GWA_CONTROL' || msg?.type==='GWA_PEEK' || msg?.type==='GWA_RESTORE'){
    // 主管清單只共用原函預覽，不接收判存指令。
    const permitted=validSender(sender) && (msg.reviewRole
      ? msg.type!=='GWA_CONTROL' && msg.consult===true && ['WaitAuditArea','SubPreFlowArea'].includes(msg.reviewRole) && isManager(sender)
      : isClerk(sender));
    if(!permitted || !globalThis.GW_ARCHIVE_WORKER || !globalThis.GW_NTPC_ARCHIVE){
      sendResponse({ok:false});return false;
    }
    archiveWorker??=globalThis.GW_ARCHIVE_WORKER.create(chrome);
    if(msg.type==='GWA_PEEK' || msg.type==='GWA_RESTORE'){
      const read=msg.type==='GWA_PEEK'?archiveWorker.peek:archiveWorker.restore;
      read(msg,sender).then(sendResponse,()=>sendResponse({ok:false}));
      return true;
    }
    sendResponse(archiveWorker(msg,sender));return false;
  }
  if(/^GW_PORTAL_(OPEN|HELLO|LIST|READ|REUSE|CLOSE)$/.test(msg?.type) && validSender(sender) && globalThis.GW_NTPC_PORTAL){
    portalBroker??=GW_NTPC_PORTAL.broker(chrome.tabs,historySource);
    portalBroker(msg,sender).then(sendResponse,()=>sendResponse({ok:false}));
    return true;
  }
  if(msg?.type==='NTPC_HISTORY_WATCH'){
    watchHistory(msg,sender).then(ok=>sendResponse({ok}),()=>sendResponse({ok:false}));
    return true;
  }
  if(msg?.type==='NTPC_HISTORY_COMPLETE'){
    releaseHistory(msg,sender).then(ok=>sendResponse({ok}),()=>sendResponse({ok:false}));
    return true;
  }
  if(msg?.type?.startsWith?.('CH_'))return globalThis.CH_DRAFT_RECEIVE?.(msg,sender,sendResponse)??false;
  if(msg?.type==='NTPC_HISTORY_EXPORT'){
    historyExport(msg,sender).then(sendResponse,()=>sendResponse({ok:false,message:'無法連接本次歷程報表。'}));
    return true;
  }
  if(['NTPC_MAIL_PLAN','NTPC_MAIL_BYTES','NTPC_MAIL_EML','NTPC_MAIL_PDF','NTPC_MAIL_END','NTPC_MAIL_DONE','NTPC_MAIL_REVEAL'].includes(msg?.type)){
    mailFiles(msg,sender).then(sendResponse,()=>sendResponse({ok:false}));
    return true;
  }
  if (msg?.type==='NTPC_STAT') {
    const stats=globalThis.GW_NTPC_STATS;
    const permitted=validSender(sender) && !sender.tab.frozen && onlyFields(msg,['type','kind']) &&
      ((isClerk(sender) && ['email','archive','reset'].includes(msg.kind)) ||
       (isManager(sender) && msg.kind==='reset') ||
       (sender.frameId===0 && atPage(sender.url,EDITOR_PAGE,sender.origin) && atPage(sender.tab.url,EDITOR_PAGE) &&
        ['sign','email','save','submit','consult','finish','review','decide','gmail'].includes(msg.kind)));
    if (!stats || !permitted) { sendResponse({ok:false}); return false; }
    stats.bump(msg.kind).then(sendResponse,()=>sendResponse({ok:false}));
    return true;
  }
  if (['GWL_START','GWL_REUSE','GWL_RESUME','GWL_TRIAL','GWL_REVIEW','GWL_BATCH','GWL_FILES','GWL_FILE_CACHED','GWL_FILE_PLAN','GWL_FILE_BYTES','GWL_FILE_PUBLIC','GWL_FILE_RECEIPT','GWL_FILE_CURRENT','GWL_CLAIM','GWL_CANCEL','GWL_RESULT','GWL_RECHECK'].includes(msg?.type) && globalThis.GW_NTPC_LAUNCH) {
    if (!validSender(sender) || EDITION.id !== 'ntpc-chshs' || EDITION.stage !== 16) {
      sendResponse({ok:false}); return false;
    }
    GW_NTPC_LAUNCH.handle(msg,sender).then(sendResponse,()=>sendResponse({ok:false}));
    return true;
  }
  if (typeof msg?.type === 'string' && msg.type.startsWith('GWS_') && globalThis.GW_NTPC_BROKER) {
    if (!validSender(sender) || sender.frameId !== 0 || EDITION.id !== 'ntpc-chshs' || EDITION.stage !== 16) {
      sendResponse({ok:false}); return false;
    }
    GW_NTPC_BROKER.handle(msg,sender).then(sendResponse, () => sendResponse({ok:false}));
    return true;
  }
  if(msg?.type==='NTPC_NOTICE_CARD'){
    const src=noticeSources.get(msg.nonce);
    if(!src || src.tab!==sender.tab?.id || src.doc!==sender.documentId)return false;
    src.prepared ||= takeNoticeFiles(src);
    src.prepared.then(()=>chrome.tabs.sendMessage(src.editor,{...msg,targetId:src.targetId},{frameId:0}))
      .then(sendResponse,()=>sendResponse({}));
    return true;
  }
  const editorView = msg?.type === 'NTPC_VIEW_EDITOR' || msg?.type === 'NTPC_READ_DECISION' || msg?.type === 'NTPC_READ_NOTICE' || msg?.type === 'NTPC_OPEN_MAIL' || msg?.type === 'NTPC_OPEN_GMAIL' || msg?.type === 'NTPC_CONTINUE_MAIL';
  const announcement = EDITION.announcement?.enabled && EDITION.announcement.categories &&
    ['NTPC_PREVIEW', 'NTPC_DIRECT', 'NTPC_VERIFY', 'NTPC_CANCEL', 'NTPC_NEW_DRAFT'].includes(msg?.type);
  if (EDITION.id !== 'ntpc-chshs' || EDITION.stage !== 16 || (!editorView && !announcement)) {
    sendResponse({ ok: false, code: 'STAGE_DISABLED', error: '此操作尚未開放。' });
    return false;
  }
  if (!validSender(sender) || !uuid(msg.nonce)) {
    sendResponse(editorView ? editorStopped() : refused());
    return false;
  }
  let afterReply;
  const work = editorView ? viewEditor(msg, sender,fn=>{afterReply=fn;})
    : ['NTPC_PREVIEW','NTPC_DIRECT'].includes(msg.type) ? startPreview(msg, sender) : confirmPreview(msg, sender);
  work.then(result=>{sendResponse(result);afterReply?.();}, () => sendResponse(editorView ? editorStopped() : refused('無法核對原公文或校網新稿，請檢查畫面後重新試填。')));
  return true;
}

// 即使在兩輪閒置檢查之間已回覆訊息，也延後本輪更新。
let updateSerial=0,activeMessages=0;
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if(msg?.type==='NTPC_OPTIONS_UPDATE' && globalThis.GW_NTPC_UPDATE?.request){
    // 更新要求本身不算進行中的簽辦。背景端另核對設定頁來源及文件身分。
    globalThis.GW_NTPC_UPDATE.request(msg,sender).then(reply,()=>reply({status:'unavailable'}));
    return true;
  }
  ++updateSerial;
  ++activeMessages;
  let done=false;
  function release(){if(!done){done=true;--activeMessages;}}
  let pending=false;
  try{
    const result=receiveMessage(msg,sender,value=>{release();reply(value);});
    pending=result===true;
    return result;
  }finally{if(!pending)release();}
});
if(EDITION.id==='ntpc-chshs' && EDITION.stage===16 && chrome.alarms?.onAlarm &&
   chrome.runtime.getContexts && chrome.scripting?.executeScript){
  try{
    importScripts('ntpc-update-pages.js');
    importScripts('ntpc-update.js');
    globalThis.GW_NTPC_UPDATE?.start({
      serial:()=>updateSerial,
      busy:()=>{
        if(archiveWorker?.busy())return '公文清單正在讀取意見、主管批示或辦理判存，請等本件完成。';
        if(pendingPreview || pendingEditor || noticeSources.size)return '公文與校網公告正在交接，請等試填完成。';
        if(mailOpenings.size || mailDownload)return '寄信正在準備同案檔案或開啟 Gmail。';
        if(GW_NTPC_TEMP.busy())return '小幫手正在處理暫存檔案。';
        const reasons={launch:'正在從清單開啟原函或接收工作結果。',broker:'SPEED 正在接續簽辦或會辦流程。',
          downloads:'正在下載原函、附件或歷程。',draft:'正在將附件帶入 Gmail 草稿。'};
        for(const [key,why] of Object.entries(reasons)){
          const task=globalThis.GW_NTPC_WORK_BUSY?.[key];
          if(!task)return '小幫手的工作狀態尚未就緒，請稍後再試。';
          if(task()!==false)return why;
        }
        return activeMessages?'正在處理小幫手的工作要求，請稍後再試。':false;
      }
    });
  }catch{ /* 更新模組無法啟用時保留現有功能 */ }
}

// 以下原版函式留作後續對接。啟用解析時才需在背景載入本機 pdf.js 和 parser.js。
const DEFAULT_CREATE_URL = '';
const DB_NAME = 'gongwen-handoff';
const STORE = 'jobs';
const MAX_AGE_MS = 30 * 60 * 1000; // 30 分鐘內沒取走就作廢

function normalizeCreateUrl(u) {
  if (EDITION.id !== 'general') return '';
  const raw = String(u || '').trim();
  if (!raw) return '';
  try {
    const s = /^https?:\/\//i.test(raw) ? raw : 'https://' + raw;
    const p = new URL(s);
    if (p.protocol !== 'https:' && p.protocol !== 'http:') return '';
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.tyc\.edu\.tw$/i.test(p.hostname)) return '';
    const tilde = p.pathname.match(/^\/(~[^/]+)/);
    const prefix = tilde ? '/' + tilde[1] : '';
    const t = (p.searchParams.get('type') || '').toLowerCase();
    if (/\/modules\/school\//i.test(p.pathname) && /op=school_content_create/i.test(p.search)) {
      // 若之前誤記到行事曆（type=calendar）等非公告頁，自動改回該校的新增公告網址
      if (!t || t === 'news') return `https://${p.host}${p.pathname}${p.search}`;
    } else if (/\/modules\/school\//i.test(p.pathname)) {
      // 老師直接貼貴校「處室公告頁」或「處室首頁」網址時，保留 department_id（與公告的 page_id），不再砍掉
      const d = (p.searchParams.get('department_id') || '').trim();
      const pg = (p.searchParams.get('page_id') || '').trim();
      if (/^\d+$/.test(d) && (!t || t === 'news')) {
        const qp = new URLSearchParams();
        qp.set('op', 'school_content_create');
        qp.set('department_id', d);
        if (/^\d+$/.test(pg)) qp.set('page_id', pg);
        qp.set('type', 'news');
        return `https://${p.host}${p.pathname}?${qp.toString()}`;
      }
    }
    return `https://${p.host}${prefix}/modules/school/index.php?op=school_content_create&type=news`;
  } catch (e) { return ''; }
}
function getDeptId(u) {
  try {
    const d = (new URL(u).searchParams.get('department_id') || '').trim();
    return /^\d+$/.test(d) ? d : '';
  } catch (e) { return ''; }
}
function hasFullNewsParams(u) {
  try {
    const p = new URL(u);
    const t = (p.searchParams.get('type') || '').toLowerCase();
    return /op=school_content_create/i.test(p.search) && !!p.searchParams.get('department_id') && !!p.searchParams.get('page_id') && (!t || t === 'news');
  } catch (e) { return false; }
}
function sameSchoolHost(a, b) {
  try { return new URL(a).host.toLowerCase() === new URL(b).host.toLowerCase(); } catch (e) { return false; }
}
function resolveCreateUrl(cfg, fallback) {
  const fromOpts = normalizeCreateUrl(cfg && cfg.gwConfig && cfg.gwConfig.createUrl);
  const fromAuto = normalizeCreateUrl(cfg && cfg.createUrl);
  if (fromOpts) {
    if (hasFullNewsParams(fromOpts)) return fromOpts;
    const optsDept = getDeptId(fromOpts);
    // 設定頁指定了處室（department_id）但缺 page_id：只有同校「同處室」的記憶才能補齊，絕不讓別處室的舊記憶蓋掉
    if (optsDept) {
      if (fromAuto && hasFullNewsParams(fromAuto) && sameSchoolHost(fromOpts, fromAuto) && getDeptId(fromAuto) === optsDept) {
        return fromAuto;
      }
      return fromOpts;
    }
    // 設定頁只貼了學校首頁（沒指定處室）：沿用同校已記憶的完整處室新增公告網址，避免 XOOPS 缺參數報 TypeError
    if (fromAuto && hasFullNewsParams(fromAuto) && sameSchoolHost(fromOpts, fromAuto)) {
      return fromAuto;
    }
    return fromOpts;
  }
  if (fromAuto) return fromAuto;
  return normalizeCreateUrl(fallback);
}
function officeMatchScore(label, officeName) {
  const text = String(label || '').replace(/<[^>]+>/g, '').replace(/\s+/g, '');
  const office = String(officeName || '').trim().replace(/\s+/g, '');
  if (!text || !office) return 0;
  if (text === office) return 3;
  if (text.includes(office)) return 2;
  const stem = office.replace(/[處室組]$/, '');
  if (stem.length >= 2 && text.includes(stem)) return 1;
  return 0;
}
function findOfficeDeptIdFromHtml(html, officeName) {
  const office = String(officeName || '').trim();
  if (!office) return '';
  const cleanHtml = String(html || '').replace(/&amp;/g, '&');
  const dre = /<a\b[^>]*href=["']([^"']*modules\/school\/index\.php\?[^"']*department_id=(\d+)[^"']*)["'][^>]*>([\s\S]{1,200}?)<\/a>/gi;
  let best = { score: 0, d: '' };
  let m;
  while ((m = dre.exec(cleanHtml))) {
    const score = officeMatchScore(m[3], office);
    if (score > best.score) best = { score, d: m[2] };
    if (score === 3) break;
  }
  return best.d;
}
// 從桃園市 XOOPS 校網 HTML 自動找出「新增公告」必備的 department_id 與 page_id（依指定處室編號或使用者處室優先對應）
function extractNewsCreateUrlFromHtml(html, baseUrl, officeName, preferredDeptId) {
  try {
    const p = new URL(baseUrl);
    const tilde = p.pathname.match(/^\/(~[^/]+)/);
    const prefix = tilde ? '/' + tilde[1] : '';
    const cleanHtml = String(html || '').replace(/&amp;/g, '&');
    const pairs = [];
    const re = /modules\/school\/index\.php\?([^"'<>\s]+)/gi;
    let m;
    while ((m = re.exec(cleanHtml))) {
      const q = new URLSearchParams(m[1]);
      if ((q.get('type') || '').toLowerCase() === 'news' && q.get('department_id') && q.get('page_id')) {
        const d = q.get('department_id');
        const pg = q.get('page_id');
        if (!pairs.some((x) => x.d === d && x.p === pg)) pairs.push({ d, p: pg });
      }
    }
    if (!pairs.length) return '';
    const wantDept = String(preferredDeptId || getDeptId(baseUrl) || '').trim();
    if (wantDept) {
      const exact = pairs.find((x) => x.d === wantDept);
      return exact
        ? `https://${p.host}${prefix}/modules/school/index.php?op=school_content_create&department_id=${exact.d}&page_id=${exact.p}&type=news`
        : '';
    }
    let chosen = null;
    const office = String(officeName || '').trim();
    if (office) {
      const matchedDept = findOfficeDeptIdFromHtml(cleanHtml, office);
      if (matchedDept) {
        chosen = pairs.find((x) => x.d === matchedDept) || null;
      }
    }
    if (!chosen) chosen = pairs.find((x) => x.d === '2') || pairs[0];
    return `https://${p.host}${prefix}/modules/school/index.php?op=school_content_create&department_id=${chosen.d}&page_id=${chosen.p}&type=news`;
  } catch (e) { return ''; }
}
async function fetchHtmlQuick(url, timeoutMs = 6000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { credentials: 'include', signal: ac.signal });
    return resp.ok ? await resp.text() : '';
  } catch (e) {
    return '';
  } finally {
    clearTimeout(timer);
  }
}
async function ensureFullNewsCreateUrl(targetUrl, officeName) {
  if (EDITION.id !== 'general') return '';
  if (!targetUrl || hasFullNewsParams(targetUrl)) return targetUrl;
  try {
    const p = new URL(targetUrl);
    const tilde = p.pathname.match(/^\/(~[^/]+)/);
    const prefix = tilde ? '/' + tilde[1] : '';
    const baseRoot = `https://${p.host}${prefix}`;
    const wantDept = getDeptId(targetUrl);

    // 1. 若老師貼的網址已指定處室編號（department_id），直接查該處室頁找真正的公告 page_id，絕不改回其他處室
    if (wantDept) {
      const deptHtml = await fetchHtmlQuick(`${baseRoot}/modules/school/index.php?department_id=${wantDept}`);
      const fromDept = extractNewsCreateUrlFromHtml(deptHtml, targetUrl, officeName, wantDept);
      if (fromDept) {
        chrome.storage.local.set({ createUrl: fromDept }).catch(() => {});
        return fromDept;
      }
      const homeHtml = await fetchHtmlQuick(`${baseRoot}/`);
      const fromHome = extractNewsCreateUrlFromHtml(homeHtml, targetUrl, officeName, wantDept);
      if (fromHome) {
        chrome.storage.local.set({ createUrl: fromHome }).catch(() => {});
        return fromHome;
      }
      // 查不到 page_id 時仍堅持保留老師指定的處室編號（不退回 department_id=2）
      return `${baseRoot}/modules/school/index.php?op=school_content_create&department_id=${wantDept}&page_id=2&type=news`;
    }

    // 2. 只有學校首頁：先查首頁 HTML
    const homeHtml = await fetchHtmlQuick(`${baseRoot}/`);
    // 若首頁選單有找到對應處室的 department_id，但首頁本身沒有該處室的 type=news&page_id，就再進該處室頁抓真正的 page_id
    const matchedDept = officeName ? findOfficeDeptIdFromHtml(homeHtml, officeName) : '';
    if (matchedDept) {
      const direct = extractNewsCreateUrlFromHtml(homeHtml, targetUrl, officeName, matchedDept);
      if (direct) {
        chrome.storage.local.set({ createUrl: direct }).catch(() => {});
        return direct;
      }
      const deptHtml = await fetchHtmlQuick(`${baseRoot}/modules/school/index.php?department_id=${matchedDept}`);
      const fromDept = extractNewsCreateUrlFromHtml(deptHtml, targetUrl, officeName, matchedDept);
      if (fromDept) {
        chrome.storage.local.set({ createUrl: fromDept }).catch(() => {});
        return fromDept;
      }
    }

    const found = extractNewsCreateUrlFromHtml(homeHtml, targetUrl, officeName);
    if (found) {
      chrome.storage.local.set({ createUrl: found }).catch(() => {});
      return found;
    }
    // 備援：XOOPS 校網模組無參數一定會拋 TypeError，改補標準預設公告參數（department_id=2&page_id=2）
    return `${baseRoot}/modules/school/index.php?op=school_content_create&department_id=2&page_id=2&type=news`;
  } catch (e) {
    return targetUrl;
  }
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function dbDo(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const out = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(out && 'result' in out ? out.result : undefined);
    tx.onerror = () => reject(tx.error);
  });
}

// 民國年月資料夾：「115/11/05」→「115年11月」
function rocMonth(dateText) {
  const m = String(dateText || '').match(/(\d{2,3})\/(\d{1,2})/);
  if (m) return `${m[1]}年${m[2].padStart(2, '0')}月`;
  const d = new Date();
  return `${d.getFullYear() - 1911}年${String(d.getMonth() + 1).padStart(2, '0')}月`;
}
const clean = (s, n) => String(s || '').replace(/[\\/:*?"<>|\r\n\t]+/g, '_').replace(/\s+/g, '').replace(/[.。]+$/, '').slice(0, n);

function shortTitle(meta) {
  if (!meta.subject) return '';
  try {
    if (self.GongwenParser) return self.GongwenParser.buildTitle({ subject: meta.subject, agency: meta.agency || '' }) || meta.subject;
  } catch (e) { /* ignore */ }
  return meta.subject;
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/*
 * 存檔用的中文檔名：讀公文本文的「附件：」欄
 *   …_print.pdf   → 〈公告標題〉（公文）.pdf
 *   …_ATTACH1.pdf → 研習簡章.pdf
 * 讀不到就保留原檔名（照樣存檔，不讓整個流程失敗）
 */
async function chineseNames(files, nameOpts = {}) {
  const P = self.GongwenParser;
  const lib = self.pdfjsLib;
  const names = files.map((f) => f.name);
  if (!P || !lib) return { names, g: null };
  try {
    const main = files.find((f) => P.isMainDocName(f.name));
    if (!main) return { names, g: null };
    const g = P.parseGongwen(await P.readPdf(lib, b64ToBytes(main.b64), { maxPages: 5 }));
    if (!g.subject) return { names, g: null };
    const others = files.filter((f) => f !== main);
    return {
      g,
      names: files.map((f) => (f === main ? P.mainDocFileName(g, nameOpts)
        : P.renameAttachment(f.name, g, { total: others.length, order: others.indexOf(f) + 1, appendFileType: !!nameOpts.appendFileType }))),
    };
  } catch (e) {
    return { names, g: null };
  }
}

// 同一資料夾裡檔名重複時加「(2)」
function uniqueNames(names) {
  const seen = new Set();
  return names.map((n) => {
    let out = n;
    const dot = n.lastIndexOf('.');
    for (let i = 2; seen.has(out.toLowerCase()); i++) out = dot > 0 ? `${n.slice(0, dot)}(${i})${n.slice(dot)}` : `${n}(${i})`;
    seen.add(out.toLowerCase());
    return out;
  });
}

function caseFolder(meta,title) {
  return ['公文', rocMonth(meta.date), clean([meta.docNo, clean(title || shortTitle(meta), 40)].filter(Boolean).join('_'), 70) || '未命名公文'].join('/');
}

async function saveCopies(meta, files, nameOpts = {}, speed = null) {
  const parsed = await chineseNames(files, nameOpts);
  const names = uniqueNames(parsed.names.map((n) => clean(n, 120)));
  // 資料夾名稱優先用公文 PDF 讀到的主旨與發文機關（清單欄位各頁不同，不一定準）
  let title = '';
  try { if (parsed.g) title = self.GongwenParser.buildTitle(parsed.g); } catch (e) { /* ignore */ }
  const folder = speed?.folder || caseFolder(meta,title);
  let n = 0;
  for (const [i, f] of files.entries()) {
    const downloadId = await chrome.downloads.download({
      url: `data:${f.type || 'application/octet-stream'};base64,${f.b64}`,
      filename: `${folder}/${speed ? f.name : names[i]}`,
      conflictAction: speed ? 'uniquify' : 'overwrite',
      saveAs: false,
    });
    speed?.record(downloadId,f.name);
    n++;
  }
  return { saved: n, folder };
}

async function handleHandoff(msg) {
  const { action, meta = {}, files = [] } = msg;
  if (!files.length) throw new Error('沒有收到檔案');
  const cfg = await chrome.storage.local.get(['createUrl', 'saveCopy', 'gwConfig']);
  let targetUrl = '';
  if (action === 'post') {
    targetUrl = resolveCreateUrl(cfg, DEFAULT_CREATE_URL);
    if (!targetUrl) {
      await chrome.storage.local.set({ needCreateUrlHint: Date.now() }).catch(() => {});
      chrome.runtime.openOptionsPage();
      throw new Error('請先在「我的設定」確認校網網址。');
    }
    targetUrl = await ensureFullNewsCreateUrl(targetUrl, cfg.gwConfig && cfg.gwConfig.office);
  }
  let saved = 0;
  let folder = '';
  const nameOpts = {
    appendFileType: !!(cfg.gwConfig && cfg.gwConfig.appendFileType),
    includeDocNoInMain: !!(cfg.gwConfig && cfg.gwConfig.includeDocNoInMain),
  };
  if (action === 'save' || (action === 'post' && cfg.saveCopy !== false)) {
    ({ saved, folder } = await saveCopies(meta, files, nameOpts));
  }
  if (action === 'post') {
    const id = Date.now();
    await dbDo('readwrite', (s) => { s.clear(); return s.put({ id, ts: id, meta, files }); });
    await chrome.storage.local.set({ pendingHandoff: id });
    await chrome.tabs.create({ url: targetUrl + '#gongwen-handoff' });
  }
  return { ok: true, saved, folder };
}

async function handleTake() {
  const { pendingHandoff } = await chrome.storage.local.get('pendingHandoff');
  if (!pendingHandoff) return { ok: true, files: [] };
  const rec = await dbDo('readonly', (s) => s.get(pendingHandoff));
  await dbDo('readwrite', (s) => s.delete(pendingHandoff));
  await chrome.storage.local.remove('pendingHandoff');
  if (!rec || Date.now() - rec.ts > MAX_AGE_MS) return { ok: true, files: [], expired: !!rec };
  return { ok: true, files: rec.files, meta: rec.meta };
}

// 決行公文「🗄 歸檔」最後的「確定」：公文系統按下後要開 localhost:61161 的簽章小視窗讀憑證卡，
// 桃園版的簽章操作需使用 chrome.debugger，以避免 P11 錯誤。
// 在公文製作視窗送一次真的滑鼠點擊，點完立刻解除。只接受公文製作頁（edms）發來的請求。
async function trustedClick(msg, sender) {
  const tabId = sender && sender.tab && sender.tab.id;
  if (!tabId || !/^https:\/\/edms\.tycg\.gov\.tw\/DocEditorHome/i.test(sender.url || sender.tab.url || '')) {
    return { ok: false, error: '只能在公文製作視窗使用' };
  }
  const x = Number(msg.x), y = Number(msg.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { ok: false, error: '按鈕位置不明' };
  const target = { tabId };
  await chrome.debugger.attach(target, '1.3');
  try {
    const send = (type, extra) => chrome.debugger.sendCommand(target, 'Input.dispatchMouseEvent',
      Object.assign({ type, x, y, button: 'left', clickCount: 1 }, extra || {}));
    await send('mouseMoved', { button: 'none', clickCount: 0 });
    await send('mousePressed');
    await new Promise((r) => setTimeout(r, 60));
    await send('mouseReleased');
    await new Promise((r) => setTimeout(r, 400));
  } finally {
    try { await chrome.debugger.detach(target); } catch (e) { /* 已解除 */ }
  }
  return { ok: true };
}

// Word／Excel／PowerPoint 附件轉 PDF：交給本機轉檔元件（native/gw-convert-host，呼叫 LibreOffice）。
// 元件傳回的訊息每則上限 1 MB，所以 PDF 會分段（chunk）送回再接起來。
// 轉檔元件名稱由 edition.js 決定：兩版名稱不同，裝在同一台電腦也不會互相蓋掉
const CONVERT_HOST = EDITION.convertHost || 'tw.edu.smes.gw_convert';
function convertOffice(msg) {
  return new Promise((resolve) => {
    let port;
    try { port = chrome.runtime.connectNative(CONVERT_HOST); } catch (e) {
      resolve({ ok: false, code: 'NO_HOST', error: String(e && e.message || e) });
      return;
    }
    const parts = [];
    let finished = false;
    const finish = (r) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try { port.disconnect(); } catch (e) { /* ignore */ }
      resolve(r);
    };
    const timer = setTimeout(() => finish({ ok: false, code: 'TIMEOUT', error: '轉檔超過 150 秒' }), 150000);
    port.onMessage.addListener((m) => {
      if (!m) return;
      if (m.type === 'chunk') parts[m.i] = m.data;
      else if (m.type === 'done') finish({ ok: true, data: parts.join(''), size: m.size });
      else if (m.type === 'error') finish({ ok: false, code: m.code || 'FAILED', error: m.message || '' });
    });
    port.onDisconnect.addListener(() => {
      const err = chrome.runtime.lastError;
      finish({ ok: false, code: 'NO_HOST', error: (err && err.message) || '轉檔元件沒有回應' });
    });
    port.postMessage({ type: 'convert', ext: msg.ext, data: msg.data });
  });
}

// 自動送出成功後關掉公文製作視窗：只關發出請求的那個公文製作分頁／視窗
async function closeEditor(sender) {
  const tab = sender && sender.tab;
  if (!tab || !/^https:\/\/edms\.tycg\.gov\.tw\/DocEditorHome/i.test(sender.url || tab.url || '')) return { ok: false };
  await chrome.tabs.remove(tab.id);
  return { ok: true };
}

async function openSchoolCreate(msg) {
  const raw = (msg && msg.createUrl) || '';
  const office = (msg && msg.office) || '';
  const cfg = await chrome.storage.local.get(['createUrl', 'gwConfig']);
  let url = normalizeCreateUrl(raw) || resolveCreateUrl(cfg, DEFAULT_CREATE_URL);
  if (!url) return { ok: false, error: '請先在「我的設定」確認校網網址。' };
  url = await ensureFullNewsCreateUrl(url, office || (cfg.gwConfig && cfg.gwConfig.office));
  await chrome.tabs.create({ url });
  return { ok: true, url };
}

// 打開「我的設定」；有帶 fix 代表哪一格出錯，先記下來讓設定頁停在那裡
async function openOptions(fix) {
  if (fix && ['unit', 'parent', 'cls'].includes(fix.field)) {
    const s = (v) => String(v || '').slice(0, 200);
    await chrome.storage.local.set({ gwFix: { field: fix.field, tpl: s(fix.tpl), unit: s(fix.unit), msg: s(fix.msg), ts: Date.now() } }).catch(() => {});
  }
  await chrome.runtime.openOptionsPage();
  return { ok: true };
}

async function prepareEmail(msg) {
  const { meta = {}, files = [] } = msg || {};
  const P = self.GongwenParser;
  const lib = self.pdfjsLib;
  if (!P) throw new Error('解析元件未載入');
  const cfg = await chrome.storage.local.get('gwConfig').catch(() => ({}));
  const nameOpts = {
    appendFileType: !!(cfg && cfg.gwConfig && cfg.gwConfig.appendFileType),
    includeDocNoInMain: !!(cfg && cfg.gwConfig && cfg.gwConfig.includeDocNoInMain),
  };
  const kept = [];
  const skipped = [];
  let main = null;
  let g = null;
  for (const f of files) {
    if (P.isNoiseAttachment && P.isNoiseAttachment(f.name)) {
      skipped.push(f.name);
      continue;
    }
    if (!main && P.isMainDocName(f.name)) main = f;
    kept.push(f);
  }
  if (!main && kept.length) main = kept.find((f) => /\.pdf$/i.test(f.name)) || null;
  if (main && lib) {
    try {
      const pdf = await P.readPdf(lib, b64ToBytes(main.b64), { maxPages: 10 });
      const parsed = P.parseGongwen(pdf);
      if (parsed && (parsed.subject || parsed.docNo || parsed.agency)) g = parsed;
    } catch (e) { /* 掃描檔或讀取失敗就改用清單 meta */ }
  }
  const usedNames = new Set();
  const others = kept.filter((f) => f !== main);
  const renamed = [];
  for (let i = 0; i < kept.length; i++) {
    const f = kept[i];
    if (f === main && g) {
      renamed.push({ origName: f.name, name: P.mainDocFileName(g, nameOpts), size: f.size || 0, type: f.type || 'application/pdf', isMain: true });
      continue;
    }
    const rmeta = {};
    let nm = g ? P.renameAttachment(f.name, g, { total: others.length, order: others.indexOf(f) + 1, usedNames, appendFileType: nameOpts.appendFileType, meta: rmeta }) : f.name;
    // 若仍為推測預設名且為 PDF，順便讀取第 1～2 頁標題
    if (rmeta.inferred && /\.pdf$/i.test(f.name) && lib && P.extractAttachmentTitle) {
      try {
        const apdf = await P.readPdf(lib, b64ToBytes(f.b64), { maxPages: 2 });
        const t = P.extractAttachmentTitle(apdf, { maxPages: 2 });
        if (t) {
          const ext = (nm.match(/\.[A-Za-z0-9]+$/) || ['.pdf'])[0];
          nm = P.applyFormatTag(P.sanitizeFileName(t) + ext, nameOpts.appendFileType);
        }
      } catch (e) { /* ignore */ }
    }
    renamed.push({ origName: f.name, name: nm, size: f.size || 0, type: f.type || 'application/octet-stream', isMain: f === main });
  }
  const uniq = uniqueNames(renamed.map((x) => clean(x.name, 120)));
  renamed.forEach((x, i) => { x.name = uniq[i]; });
  const draft = P.buildEmailDraft(g, meta, renamed.map((x) => x.name), skipped);
  return { ok: true, draft, files: renamed };
}

async function saveEmailFiles(msg) {
  const { subject = '', files = [] } = msg || {};
  if (!files.length) return { ok: true, saved: 0 };
  const folder = ['公文轉寄', clean(String(subject).replace(/^【(?:最速件|速件)】/, ''), 40) || '轉寄附件'].join('/');
  const names = uniqueNames(files.map((f) => clean(f.name, 120)));
  let n = 0;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (!f || !f.b64) continue;
    await chrome.downloads.download({
      url: `data:${f.type || 'application/octet-stream'};base64,${f.b64}`,
      filename: `${folder}/${names[i]}`,
      conflictAction: 'uniquify',
      saveAs: false,
    });
    n++;
  }
  return { ok: true, saved: n, folder };
}

async function emailFromText(msg) {
  const P = self.GongwenParser;
  if (!P) throw new Error('解析元件未載入');
  const { meta = {}, bodyText = '', attachmentNames = [] } = msg || {};
  const kept = [];
  const skipped = [];
  for (const nm of attachmentNames) {
    if (P.isNoiseAttachment && P.isNoiseAttachment(nm)) skipped.push(nm);
    else if (nm) kept.push(nm);
  }
  const paras = String(bodyText || '').split(/\n+/).map((s) => s.trim()).filter(Boolean).map((text) => ({ level: 0, text }));
  const g = {
    agency: meta.agency || '',
    date: meta.date || '',
    docNo: meta.docNo || '',
    speed: meta.speed || '',
    subject: meta.subject || '',
    sectionOrder: paras.length ? ['主旨', '說明'] : ['主旨'],
    paragraphs: paras.length ? { 說明: paras } : {},
    links: [],
  };
  return { ok: true, draft: P.buildEmailDraft(g, meta, kept, skipped) };
}

function probeConvertHost() {
  return new Promise((resolve) => {
    let port;
    try { port = chrome.runtime.connectNative(CONVERT_HOST); } catch (e) {
      resolve({ ok: true, installed: false, host: CONVERT_HOST });
      return;
    }
    let done = false;
    const finish = (installed) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { port.disconnect(); } catch (e) { /* ignore */ }
      resolve({ ok: true, installed, host: CONVERT_HOST });
    };
    const timer = setTimeout(() => finish(true), 700);
    port.onMessage.addListener(() => finish(true));
    port.onDisconnect.addListener(() => finish(false));
    try { port.postMessage({ type: 'ping' }); } catch (e) { finish(false); }
  });
}
