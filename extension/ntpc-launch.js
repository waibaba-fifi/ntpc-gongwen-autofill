// 公文清單 → 新開、重新載入或剛由原清單重新核對的同案 SPEED。重啟不續辦。
(function(root){
  'use strict';
  const host = 'https://doc2-4.ntpc.gov.tw';
  const list = host + '/NTPC_SOD20/OD40/OD4000040_2.ASPX';
  const supervisor = host + '/NTPC_SOD20/OD40/OD4000080_2.ASPX';
  const shell = host + '/ntpc_sod20/OdMainFrame.aspx';
  const editor = host + '/SPEED30/SUPERDESK/SUPERDESK/Editor';
  const ttl = 180000;
  let pending = null;
  const used = new Map();
  // 只記本次清單和編輯器的文件身分與回報路徑，不保留擬辦文字或會辦名單。
  const outcomes=new Map();
  // 主管清單會在 SPEED 關窗時重載。只在本次背景記憶體保留所選文號與進度，
  // 批次 startedAt 記錄本人確認時間，用來保留後續手打意見。各件時效從自己的 GWL_REVIEW 起算。
  let batch=null;
  const uuid=value=>typeof value==='string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
  const running=b=>!!b && b.phase!=='done' && b.phase!=='stopped';
  // SPEED 關窗後主管清單可能重建 FUNC。批次跟著原分頁，不綁舊 frameId。
  const owns=(b,s)=>!!b && fromList(s,supervisor) && b.tab===s.tab.id &&
    b.incognito===!!s.tab.incognito;
  function finishBatch(b,reason){
    b.phase=b.done===b.numbers.length?'done':'stopped';
    b.reason=b.phase==='done'?'':reason;
    b.stoppedNo=b.numbers[b.done];
    b.expires=Date.now()+20000;
    b.numbers=[];
  }
  function currentBatch(){
    const now=Date.now();
    if(batch && (now>=batch.expires)){
      if(running(batch))finishBatch(batch,batch.phase==='sending'?'unknown':'expired');
      else batch=null;
    }
    return batch;
  }
  function progress(b){
    const {batchId,role,reviewAction,startedAt,done,total,phase,reason,last,stopAfter}=b;
    return {ok:true,batch:{batchId,role,reviewAction,startedAt,done,total,phase,reason,last,stopAfter,
      docNo:b.numbers[done] || b.stoppedNo || ''}};
  }
  async function batchCommand(m,s){
    if(!fromList(s,supervisor) || !uuid(m.batchId))return deny();
    const b=currentBatch();
    if(m.op==='begin'){
      const {batchId,role,reviewAction,numbers}=m;
      if(!exact(m,['type','op','batchId','role','reviewAction','numbers']) || running(b) || live(pending) ||
         !manager(role) || !(role==='SubPreFlowArea'?['決行']:['陳核','決行']).includes(reviewAction) || !Array.isArray(numbers) ||
         !numbers.length || !numbers.every(n=>typeof n==='string' && /^\d{10}$/.test(n)) ||
         used.get(batchId)>Date.now())return deny();
      const startedAt=Date.now();
      for(const x of outcomes.values())if(!x.done && !x.fillOnly && !x.trialOnly &&
        x.expires>startedAt && x.incognito===!!s.tab.incognito && numbers.includes(x.no))return deny();
      used.set(batchId,startedAt+ttl);
      batch={batchId,role,reviewAction,numbers:[...new Set(numbers)],total:new Set(numbers).size,done:0,startedAt,
        expires:startedAt+ttl,tab:s.tab.id,frame:s.frameId,incognito:!!s.tab.incognito,phase:'ready'};
      return progress(batch);
    }
    if(!owns(b,s) || m.batchId!==b.batchId || !exact(m,['type','op','batchId']))return deny();
    if(m.op==='stop'){
      if(b.phase==='sending' || b.phase==='opening')b.stopAfter=true;
      else if(running(b))finishBatch(b,'cancelled');
    }else if(m.op==='return'){
      // 重整後自動回到該批所屬的主管清單。
      if(b.phase!=='ready' || !b.done)return deny();
      return {ok:true};
    }else if(m.op!=='state')return deny();
    return progress(b);
  }
  // 更新檢查只讀取忙碌狀態。領案後仍應讓原清單收到結果，含重載後的短暫回查期。
  (root.GW_NTPC_WORK_BUSY ??= Object.create(null)).launch=()=>{
    if(pending || running(currentBatch()))return true;
    const now=Date.now();
    for(const x of outcomes.values())if(now<x.expires && !x.done)return true;
    return false;
  };
  function prune(now){
    for(const [key,x] of outcomes)if(now>=x.expires)outcomes.delete(key);
  }
  async function outcome(m,s) {
    const now=Date.now();
    prune(now);
    const x=outcomes.get(m.nonce);
    const detail=Object.hasOwn(m,'reason');
    if(!x || x.done || (m.result!=='sent' && (!exact(m,['type','nonce','docNo','result',...(detail?['reason']:[])]) ||
       (detail && (m.result!=='stopped' || x.fillOnly || !root.GW_EDITION?.signStop?.(m.reason))))) ||
       !(x.trialOnly ? ['tested','stopped'] : x.openTool ? ['opened','stopped'] : x.fillOnly ? ['filled','stopped'] : ['sent','stopped']).includes(m.result) || m.docNo!==x.no ||
       (s.documentId!==x.editorDoc && m.result!=='sent') || s.frameId!==0 || s.tab.id!==x.editorTab ||
       !!s.tab.incognito!==x.incognito || !at(s.url,editor) || !at(s.tab.url,editor))return deny();
    outcomes.delete(m.nonce);
    const sent=m.result==='sent';
    if(x.batch){
      const b=x.batch;
      if(b===batch && b.nonce===m.nonce && b.phase==='sending'){
        if(sent){
          b.last=x.no;
          b.done++;
          if(b.done===b.total || b.stopAfter)finishBatch(b,'cancelled');
          else {
            // 原站成功回條即可交接，下一件在開案時重新起算。
            b.phase='ready';
            delete b.expires;
          }
        }else finishBatch(b,detail?'notSent':'unknown');
      }
      return {ok:true};
    }
    if(sent){
      x.done=true;
      x.since=now;
      // 只留結果供原框架更新後回查。即使在三分鐘將屆前成功，也不延長任何傳送權。
      x.expires=now+20000;
      outcomes.set(m.nonce,x);
      // 若先重整、後收到成功通知，原清單的監聽器已不存在。只交給新清單顯示。
      if(x.newList){
        try{
          chrome.tabs.sendMessage(x.tab,{type:'GWL_RECEIPT',...displayResult(x)},
            {documentId:x.newList}).catch(()=>{});
        }catch{ /* 已再次切頁，下一頁仍可讀回 */ }
      }
    }
    try{
      const reply=await chrome.tabs.sendMessage(x.tab,{type:'GWL_STATUS',nonce:m.nonce,result:m.result,
        ...(detail && !sent?{reason:m.reason}:{})},
        {documentId:x.doc});
      if(sent || ack(reply))return {ok:true};
    }catch{
      // 清單可能在回覆送抵前就被原站重載，不能因此抹去已核對的成功訊息。
      if(sent)return {ok:true};
    }
    outcomes.delete(m.nonce);
    return deny();
  }
  const manager=role=>role==='WaitAuditArea'||role==='SubPreFlowArea';
  const displayResult=x=>({ok:true,docNo:x.no,method:x.method,...(manager(x.role)?{role:x.role}:{})});
  function recheck(m,s){
    const now=Date.now();
    prune(now);
    if(!exact(m,['type']))return deny();
    const b=currentBatch();
    if(owns(b,s) && running(b))return progress(b);
    for(const x of [...outcomes.values()].reverse()){
      if(!fromList(s,manager(x.role)?supervisor:list) || s.tab.id!==x.tab || x.doc===s.documentId ||
         !!s.tab.incognito!==x.incognito)continue;
      if(!x.done){x.newList=s.documentId;continue;}
      // SPEED 關窗和待辦刷新可能各重載一次。20 秒內各新清單可讀同一回條，不重送。
      if(x.lastReader===s.documentId)continue;
      x.lastReader=s.documentId;
      return displayResult(x);
    }
    return owns(b,s)?progress(b):deny();
  }
  const deny = () => ({ok:false});
  const exact = (o,fields) => o && typeof o==='object' && !Array.isArray(o) &&
    Object.keys(o).length===fields.length && fields.every(k=>Object.hasOwn(o,k));
  const ack = value => value?.ok===true;
  const id = n => Number.isSafeInteger(n) && n>=0;
  function at(url,page) {
    try {
      const u = new URL(url);
      return !u.username && !u.password && u.origin+u.pathname===page;
    } catch {return false;}
  }
  function active(sender) {
    return !!chrome.runtime.id && sender?.id===chrome.runtime.id && sender.origin===host &&
      id(sender.tab?.id) && id(sender.frameId) && typeof sender.documentId==='string' &&
      !!sender.documentId.trim() && (!sender.documentLifecycle || sender.documentLifecycle==='active') &&
      !sender.tab.discarded;
  }
  const fromList = (s,page) => at(s.url,page) && at(s.tab.url,s.frameId===0?page:shell);
  function date(value) {
    if(value==='待核對') return true;
    const m = typeof value==='string' && value.length<=19 &&
      /^(\d{2,4})([/-])(\d{1,2})\2(\d{1,2})(?: (?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)?$/.exec(value);
    if (!m) return false;
    const y = +m[1]+(m[1].length===4?0:1911);
    const leap = y%4===0 && (y%100!==0 || y%400===0);
    return y>=1912 && +m[4]>0 && +m[4]<=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31][+m[3]-1];
  }
  function valid(m) {
    const review=m.type==='GWL_REVIEW';
    const files=m.type==='GWL_FILES', resume=m.type==='GWL_RESUME'||m.type==='GWL_TRIAL';
    const native=review && Object.hasOwn(m,'openTool');
    const fields=resume ? ['type','nonce','docNo','due','autoSend'] : files ? ['type','nonce','docNo','due'] : review ? ['type','nonce','role','docNo','due',native?'openTool':'text'] :
      ['type','nonce','docNo','due','index','template','autoSend'];
    if(review && Object.hasOwn(m,'reviewAction')){
      if(manager(m.role)?!['陳核','決行','會辦'].includes(m.reviewAction):
        m.role!=='InArea' || !['陳核','會畢'].includes(m.reviewAction))return false;
      fields.push('reviewAction');
    }
    if(files && Object.hasOwn(m,'role')){
      if(!manager(m.role) && !['InArea','DeciWaitFill'].includes(m.role))return false;
      fields.push('role');
    }
    const consult=review && m.reviewAction==='會辦';
    const override=consult || ((resume || m.type==='GWL_START') && Object.hasOwn(m,'override'));
    if(override) fields.push('override');
    if((m.type==='GWL_START' || review && manager(m.role) && m.reviewAction) && Object.hasOwn(m,'clickedAt')){
      if(!id(m.clickedAt))return false;
      fields.push('clickedAt');
    }
    if(resume && !override && Object.hasOwn(m,'returned')){
      if(m.returned!==true)return false;
      fields.push('returned');
    }
    if(review && Object.hasOwn(m,'batchId')){
      if(!uuid(m.batchId) || !manager(m.role) || !['決行','陳核'].includes(m.reviewAction) || m.text!==(m.role==='SubPreFlowArea'?'敬悉。':'如擬。'))return false;
      fields.push('batchId');
    }
    if(!exact(m,fields) || !uuid(m.nonce) ||
        typeof m.docNo!=='string' || !/^\d{10}$/.test(m.docNo)) return false;
    if(files) return true;
    if(native)return !Object.hasOwn(m,'reviewAction') && manager(m.role) &&
      (m.openTool==='會辦' || (m.role==='WaitAuditArea' && m.openTool==='變更陳核流程'));
    const p=m.template;
    const single=s=>typeof s==='string' && s.trim()===s && !/[\x00-\x1f\x7f]/.test(s);
    // 主辦和主管共用本案選取的會辦名單。
    if(override && (!Array.isArray(m.override) || !m.override.length ||
        !m.override.every(t=>exact(t,['parent','unit']) && single(t.unit) && !!t.unit &&
          single(t.parent) && !!t.parent && !/[|｜{}｛｝]|請改姓名|範例|待填|未指定/.test(t.unit+t.parent)) ||
        new Set(m.override.map(t=>t.unit)).size!==m.override.length))return false;
    if(review) {
      return (m.role==='InArea' || manager(m.role)) &&
        typeof m.text==='string' && !!m.text.trim() &&
        !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]|[｛{][^｝}\n]+[｝}]|[（(]待填[^）)]*[）)]|^\s*(?:待填|請改姓名|請填寫)[。！\s]*$|<\/?[a-z][^>]*>|<!--|<!doctype/i.test(m.text);
    }
    if(resume ? m.autoSend!==true : (!id(m.index) || typeof m.autoSend!=='boolean')) return false;
    if(resume)return true;
    return exact(p,['label','text','coUnits']) && single(p.label) && !!p.label &&
      typeof p.text==='string' && !!p.text.trim() && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(p.text) &&
      Array.isArray(p.coUnits) && p.coUnits.every(t=>exact(t,['parent','unit']) &&
        single(t.unit) && !!t.unit && single(t.parent)) &&
      new Set(p.coUnits.map(t=>t.unit)).size===p.coUnits.length;
  }

  function clear(j,code) {
    if (!j || pending!==j) return;
    pending=null;
    if(j.batch && !j.delivered && j.batch.phase==='opening')finishBatch(j.batch,'notSent');
    clearTimeout(j.openTimer);
    j.temp?.end();
    // 原函核對失敗或遲遲沒有領案時，立刻解除原列的等待。禁止重點原函或改走其他路線。
    if(!j.batch && !j.filesJob && !j.delivered && (j.started || j.target!=null || j.noWindow)){
      try{
        const stop={type:'GWL_STOP',nonce:j.nonce};
        if(code && !j.data?.role && !j.claiming)stop.code=code;
        chrome.tabs.sendMessage(j.source,stop,{documentId:j.document}).catch(()=>{});
      }catch{ /* 原清單已離開 */ }
    }
    j.download?.end();
    j.data=null;
    j.cancel(false);
    clearTimeout(j.timer);
    clearTimeout(j.retry);
    clearTimeout(j.discover);
    if (!j.filesJob) {
      chrome.tabs.onCreated.removeListener(j.created);
      chrome.tabs.onUpdated.removeListener(j.updated);
      chrome.tabs.onRemoved.removeListener(j.removed);
    }
    j.createdTabs.clear();
  }
  function live(j) {
    if(!j || pending!==j) return false;
    const now=Date.now();
    if(j.batch && (currentBatch()!==j.batch || j.batch.phase!=='opening')){clear(j);return false;}
    if(!id(now) || now-j.startedAt>=ttl) {clear(j);return false;}
    j.last=Math.max(j.last,now);
    return true;
  }
  const parentOK = (tab,j) => !!tab.incognito===j.incognito &&
    (tab.openerTabId==null || tab.openerTabId===j.source);
  // 重載須同一來源與新的文件時間。未重載的原頁另核對本次領取碼。
  const validParent=(t,j)=>parentOK(t,j) && (!j.reloaded.has(t.id) || t.openerTabId===j.source);
  function openedByList(j,tabs){
    return tabs.filter(t=>t.id===j.target && j.createdTabs.has(t.id) && at(t.url,editor));
  }
  async function unique(j) {
    const revision=j.revision;
    while(live(j) && revision===j.revision){
      const tabs=await chrome.tabs.query({url:[editor,editor+'?*']});
      const t=openedByList(j,tabs)[0];
      if(!t || !validParent(t,j) || t.discarded)return false;
      if(!t.pendingUrl && !t.frozen && t.status!=='loading')return live(j) && revision===j.revision;
      await Promise.race([new Promise(resolve=>{j.retry=setTimeout(resolve,400);}),j.stopped]);
    }
    return false;
  }
  async function probe(j,revision) {
    // 首次開窗可能先回報空白頁 complete。只查本次建立的唯一 SPEED，
    // 取得文號與該文件專屬的一次性識別碼後，才依已開視窗的方式領取。
    if(!j.reuseId && !j.reloaded.has(j.target) && !j.data.role){
      for(let i=0;live(j);i++){
        if(i)await Promise.race([new Promise(resolve=>{j.retry=setTimeout(resolve,400);}),j.stopped]);
        if(!live(j) || j.revision!==revision)return false;
        const tabs=await chrome.tabs.query({url:[editor,editor+'?*']});
        if(!live(j))return false;
        const found=openedByList(j,tabs);
        const tab=found[0];
        if(!tab || tab.id!==j.target || !validParent(tab,j) || tab.discarded)return false;
        if(tab.frozen || tab.pendingUrl || tab.status!=='complete')continue;
        let r;
        try{r=await chrome.tabs.sendMessage(j.target,{type:'NTPC_IDENTIFY',nonce:j.nonce},{frameId:0});}
        catch(error){
          if(/Receiving end does not exist|message port closed|message channel closed/i.test(error?.message||''))continue;
          return false;
        }
        if(!live(j) || j.revision!==revision)return false;
        if(r?.loading===true)continue;
        if(!ack(r) || r.docNo!==j.data.docNo ||
           typeof r.targetId!=='string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(r.targetId)){
          clear(j,'identity');return false;
        }
        j.reuseId=r.targetId;
        j.freshId=true;
        break;
      }
    }
    // 只有已選定的分頁可收到探測訊息。訊息沒有文號、主旨、人員或範本。
    // 接收端載入較慢時沿用本件時效，不重開、不重送。
    const supervisorSign=manager(j.data.role) && !!j.data.reviewAction;
    for (let i=0;live(j);i++) {
      const wait=i===0?0:i===1?120:300;
      if (wait) await Promise.race([new Promise(resolve=>{j.retry=setTimeout(resolve,wait);}),j.stopped]);
      if(!live(j) || j.revision!==revision || !await unique(j) || !live(j) || j.revision!==revision) return false;
      try {
        j.probed=true;
        const msg={type:'GWL_PROBE',nonce:j.nonce};
        if(j.reuseId)msg.targetId=j.reuseId;
        if(supervisorSign || (j.reuseId && manager(j.data.role)))msg.reviewRole=j.data.role;
        if(j.reloaded.has(j.target))msg.reloadAt=j.startedAt;
        const response=await chrome.tabs.sendMessage(j.target,msg,{frameId:0});
        return ack(response) && live(j);
      } catch {
        // 僅限接收腳本尚未就緒。領取、驗證和交付本身都不重試。
        if(!live(j) || j.claiming) return false;
      }
    }
    return false;
  }
  // SPEED 可能沿用同一視窗或先開空白頁再導向。下載工作主動核對文號，
  // 不依賴 onCreated/onUpdated 的先後次序，簽辦與下載不共用執行權。
  async function findEditor(j,sign=false) {
    const tabs=(await chrome.tabs.query({url:[editor,editor+'?*']})).filter(t=>
      t.id!==j.source && at(t.url,editor) && !!t.incognito===j.incognito);
    if(!live(j))return null;
    const candidates=[...new Map(tabs.map(t=>[t.id,t])).values()];
    const found=[];
    let interrupt;
    const ready=new Promise(resolve=>{interrupt=resolve;});
    const collection=Promise.all(candidates.map(async t=>{
      if(t.pendingUrl||t.discarded||t.frozen||t.status==='loading'||sign && t.status!=='complete')return null;
      try {
        const r=await chrome.tabs.sendMessage(t.id,{type:'NTPC_IDENTIFY',nonce:j.nonce},{frameId:0});
        if(r?.ok && r.docNo===j.data?.docNo && /^[a-f0-9-]{36}$/.test(r.targetId)){
          found.push({tab:t.id,targetId:r.targetId,opener:t.openerTabId});
          if(t.openerTabId===j.source)interrupt();
        }
      } catch { /* 編輯器可能仍在載入。 */ }
      return null;
    }));
    await Promise.race([collection,ready,j.stopped]);
    if(!live(j))return null;
    j.beforeOpen??=new Set(tabs.map(t=>t.id));
    const chosen=found.filter(Boolean);
    const own=chosen.filter(x=>x.opener===j.source), fresh=own.filter(x=>!j.beforeOpen.has(x.tab));
    const rank=new Map(tabs.map(t=>[t.id,t]));
    const pool=fresh.length?fresh:own.length?own:chosen;
    return pool.sort((x,y)=>{
      const a=rank.get(x.tab),b=rank.get(y.tab);
      return Number(!!b.active)-Number(!!a.active)||(b.lastAccessed||0)-(a.lastAccessed||0);
    })[0]||null;
  }
  // 清單可被 SPEED 重整，已核對的同案工作不依賴舊框架仍在線。
  async function filesCurrent(j){
    const reply=await chrome.tabs.sendMessage(j.source,{type:'GWL_FILE_CHECK',nonce:j.nonce},{documentId:j.document}).catch(()=>null);
    return live(j) && (reply==null || ack(reply));
  }
  async function beginFiles(j,watch) {
    const relay=msg=>chrome.tabs.sendMessage(j.source,{...msg,nonce:j.nonce},{documentId:j.document});
    const finish=async (ok,message,complete=false)=>{
      if(!live(j))return;
      try{
        if(ok)root.GW_NTPC_STATS?.bump('files');
        await relay({type:'GWL_FILE_DONE',ok,message}).catch(()=>{});
        if(complete && live(j))await j.temp?.finish(j.saving,j.nonce,'files');
      }catch{}finally{clear(j);}
    };
    const run=async()=>{
      while(live(j)){
        const candidate=await findEditor(j);
        if(!live(j))return;
        if(candidate && j.prior===candidate.tab) {
          if(!await filesCurrent(j))return clear(j);
          // 僅能交付剛才核對的原函，內容腳本再次驗證標題、文號、時效和附件。
          j.saving=candidate.tab;
          const reply=await chrome.tabs.sendMessage(candidate.tab,{type:'NTPC_EXPORT',nonce:j.nonce,
            docNo:j.data.docNo,due:j.data.due,targetId:candidate.targetId,startedAt:j.startedAt,...(j.data.decided?{decided:true}:{})},{frameId:0});
          const supplement=reply?.portalSaved?'下載區補存 '+reply.portalSaved+' 件。':'';
          const reusedPortal=reply?.portalReused?'下載區沿用 '+reply.portalReused+' 件。':'';
          if(!j.download && ['loading','changed','unsettled'].includes(reply?.code)){await wait();continue;}
          if(j.cachedDoc){
            const {reused=0,added=0,history}=reply||{};
            if(!reply?.ok || !reply.pdf || !['reused','memory','saved'].includes(history))
              return finish(false,(reply?.note || '同案檔案未能核對，請查看資料夾。')+supplement+reusedPortal);
            const note=history==='saved'?'已存最新歷程':history==='memory'?'未決行，保留原歷程':'沿用歷程';
            const warning=reply.opinionWarning?'簽核意見有差異，請核對歷程 PDF。':'';
            return finish(true,'✓ 沿用 '+reused+' 件、補存 '+added+' 件，'+note+'。'+supplement+reusedPortal+warning+
              (reply.outside?'下載區或外站仍有附件待核對。':''),history!=='memory' && !reply.outside);
          }
          const check=(reply?.pdf || reply?.count) ? j.receipt || await j.download?.done() : null;
          if(reply?.ok===true && reply.pdf===true && Number.isSafeInteger(reply.count) && reply.count===reply.total){
            const outside=check?.webRequested?'另有外站直連 '+check.webRequested+' 件，已存 '+check.webSaved+' 件。':'';
            const alert=supplement+reusedPortal+outside+(check?.warning||'')+(reply.outside?'請核對外站檔案及是否須補附，詳見原函。':reply.missing?'附件欄推估 '+(reply.count+reply.missing)+' 件，系統列 '+reply.count+' 件，件數待核對。':'');
            if(check?.ok && check.received===reply.count+1){
              const result=reply.history;
              const noHistory=result==='unavailable'?'未取得可核對的簽核意見，未存歷程。':'歷程 PDF 未確認存入。';
              const summary=j.receipt?.ok && j.proofChecked && result==='saved'?'簽辦歷程 PDF 1 件。':
                result==='receipt'?'原函下載回報未通過清單核對，未存歷程。':
                result==='changed'?'簽核流程、意見或原案已變更，未存歷程。':
                result==='menu'?'歷程報表未就緒或已有匯出視窗。':
                result==='settings'?'歷程未匯出，無法核對 PDF 和所有頁面。':
                result==='post'?'未接到歷程匯出表單。請先查「下載」中的 crvPHBM PDF，避免重複下載。':
                result==='response'?'報表未回傳完整歷程 PDF。':
                result==='report'?'報表未完成匯出，未存歷程。':
                result==='verify'?'歷程 PDF 核對或存檔未完成，請查同案資料夾。':noHistory;
              const warning=result==='saved' && reply.opinionWarning?'簽核意見有差異，請核對歷程 PDF。':'';
              return finish(true,'已存入下載／公文，原函 1 件、附件 '+reply.count+' 件。'+summary+warning+alert,
                !!j.receipt?.ok && j.proofChecked && result==='saved' && !reply.outside && !reply.missing && !check.webRequested);
            }
            if(check)return finish(false,'分案未完成。預計 '+(reply.count+1)+' 件，辨識附件檔名 '+check.listed+' 件，符合 '+check.matched+' 件，已存 '+check.received+' 件。'+check.reason+alert);
            return finish(true,'已要求原函 PDF、附件 '+reply.count+' 件。未啟用分案，請查看下載紀錄。'+alert);
          }
          if(reply?.code==='already')return finish(false,'本案先前已要求下載，請核對下載紀錄。');
          if(reply?.code==='restricted')return finish(false,'原函有限閱標示，停止下載。');
          return finish(false,(reply?.note || reply?.message || '不能核對原函或下載結果，請查看 SPEED。')+supplement+reusedPortal);
        }
        j.prior=candidate?.tab;
        await wait();
      }
      return finish(false,'未接上同案原函，請檢查是否允許開啟視窗，或重新載入原函。');
    };
    const wait=()=>Promise.race([new Promise(r=>{j.retry=setTimeout(r,400);}),j.stopped]);
    try{
      const existing=await findEditor(j);
      if(!live(j)){clear(j);return deny();}
      if(!existing)j.temp=watch?.();
      j.retry=setTimeout(()=>run().catch(()=>finish(false,'下載連線中斷，請核對原函及附件。')),200);
      return {ok:true,startedAt:j.startedAt,reuse:!!existing};
    }catch{clear(j);return deny();}
  }
  function offer(j){
    clearTimeout(j.openTimer);
    const revision=j.revision=(j.revision||0)+1;
    j.probe=probe(j,revision).catch(()=>false);
    j.probe.then(ok=>{
      if(!ok && revision===j.revision)return clear(j,'probe');
    });
  }
  // 等清單取得起始時間、複核所選流向，才喚回已開著的同案。失敗不再另點文號。
  async function reuse(j,m,s){
    if(!j.reuseId || j.probe || j.attaching || !exact(m,['type','nonce']) || m.nonce!==j.nonce ||
       !fromList(s,j.page) || s.tab.id!==j.source || s.frameId!==j.frame || s.documentId!==j.document ||
       !!s.tab.incognito!==j.incognito)return deny();
    j.attaching=true;
    try{
      if(!await unique(j) || !live(j)){clear(j);return deny();}
      const tab=await chrome.tabs.update(j.target,{active:true});
      if(!live(j))return deny();
      if(Number.isSafeInteger(tab?.windowId))await chrome.windows?.update(tab.windowId,{focused:true}).catch(()=>{});
      if(!live(j))return deny();
      offer(j);
      return {ok:true};
    }catch{clear(j);return deny();}
  }
  async function start(m,s,archiveWorker) {
    const now=Date.now();
    const review=m.type==='GWL_REVIEW';
    const page=(review || m.type==='GWL_FILES') && manager(m.role) ? supervisor : list;
    if (!fromList(s,page) || !valid(m) || !id(now) || live(pending)) return deny();
    for(const [key,expires] of used) if (now>=expires) used.delete(key);
    if(used.has(m.nonce)) return deny();
    prune(now);
    const b=currentBatch();
    if(m.batchId){
      if(!owns(b,s) || b.phase!=='ready' || b.batchId!==m.batchId || b.role!==m.role ||
         b.reviewAction!==m.reviewAction || b.numbers[b.done]!==m.docNo)return deny();
    }else if(owns(b,s)){
      if(running(b))return deny();
      batch=null;
    }
    // 領案後 pending 已清空。第二次點同案不能取代正在等候的正式回報。
    if((m.autoSend===true || (review && m.reviewAction)) && m.type!=='GWL_TRIAL'){
      for(const x of outcomes.values())if(!x.done && !x.fillOnly && !x.trialOnly &&
          x.no===m.docNo && x.incognito===!!s.tab.incognito)return deny();
    }
    archiveWorker?.yieldPreview?.(s.tab.id,m.docNo);
    used.set(m.nonce,now+ttl);
    const {nonce,docNo,index,template,autoSend}=m;
    const due=date(m.due)?m.due:'待核對';
    // 明選動作才傳送，僅快填時保持 autoSend 為 false。
    const data=m.type==='GWL_FILES' ? {docNo,due,filesOnly:true,decided:m.role==='DeciWaitFill'} :
      review && m.openTool ? {docNo,due,role:m.role,openTool:m.openTool,autoSend:false} :
      review ? {docNo,due,role:m.role,text:m.text,autoSend:!!m.reviewAction,
        ...(m.reviewAction?{reviewAction:m.reviewAction}:{})} :
      m.type==='GWL_TRIAL' ? {docNo,due,resumeOnly:true,trialOnly:true,autoSend:true} :
      m.type==='GWL_RESUME' ? {docNo,due,resumeOnly:true,autoSend:true} :
      {docNo,due,index,autoSend,template:{label:template.label,text:template.text,
        coUnits:template.coUnits.map(({unit,parent})=>({unit,parent}))}};
    // 以清單點選的時間區分新手打內容，包含等待背景程式啟動的時間。
    if(m.batchId)data.clickedAt=b.startedAt;
    else if(m.clickedAt!==undefined)data.clickedAt=Math.min(m.clickedAt,now);
    if(m.override) data.override=m.override.map(({unit,parent})=>({unit,parent}));
    // 僅在本次領案記憶體交接，不放進後續清單回報或持久設定。
    if(data.resumeOnly && m.returned)data.returned=true;
    const j=pending={nonce,page,data,source:s.tab.id,frame:s.frameId,document:s.documentId,
      incognito:!!s.tab.incognito,startedAt:now,last:now,createdTabs:new Map(),reloaded:new Set()};
    if(m.batchId){
      j.batch=b;
      b.phase='opening';
      b.expires=j.startedAt+ttl;
      b.nonce=nonce;
    }
    j.stopped=new Promise(resolve=>{j.cancel=resolve;});
    j.created=tab=>{
      if(!live(j) || !id(tab.id) || tab.id===j.source || !parentOK(tab,j)) return;
      j.createdTabs.set(tab.id,tab.openerTabId===j.source);
      // 新視窗可能已載入而沒有後續 complete 事件。只補查本次建立的分頁。
      if(!j.discover && j.target==null){
        const discover=async()=>{
          if(!live(j) || j.target!=null)return;
          try{
            const tabs=await chrome.tabs.query({url:[editor,editor+'?*']});
            if(!live(j) || j.target!=null)return;
            const candidates=tabs.filter(t=>j.createdTabs.has(t.id) && at(t.url,editor) && parentOK(t,j));
            const t=candidates.find(v=>v.status==='complete'&&!v.pendingUrl&&!v.discarded&&!v.frozen);
            if(t?.status==='complete' && !t.pendingUrl && !t.discarded && !t.frozen)
              return j.updated(t.id,{status:'complete'},t);
          }catch{ /* 仍可由原生分頁事件接手。 */ }
          if(live(j) && j.target==null)j.discover=setTimeout(discover,400);
        };
        j.discover=setTimeout(discover,350);
      }
    };
    j.removed=tabId=>{
      if(tabId===j.source || tabId===j.target) clear(j);
      else j.createdTabs.delete(tabId);
    };
    j.updated=(tabId,change,tab)=>{
      if(!live(j)) return;
      const changed=change.status==='loading' || change.url!=null || change.discarded || change.frozen;
      if(tabId===j.source || tabId===j.target) {
        if(tabId===j.source)return;
        if(j.reconnecting && change.status==='complete' && !tab.pendingUrl && at(tab.url,editor)){
          j.reconnecting=false;
          return offer(j);
        }
        if(!changed)return;
        if(!j.claiming && !change.discarded && validParent(tab,j) && at(tab.pendingUrl||change.url||tab.url,editor)){
          if(change.status==='loading' && j.probed){
            j.revision++;
            j.probed=false;
            j.reconnecting=true;
            j.reuseId=null;
            j.freshId=false;
            clearTimeout(j.retry);
          }
          return;
        }
        // 原清單有時在開窗時同步回報 loading。交接前仍以原 documentId 回查原列。
        if(!j.probed && !j.reuseId && !change.discarded && !change.frozen &&
           (tabId===j.source || (validParent(tab,j) && at(tab.pendingUrl||change.url||tab.url,editor))))return;
        clear(j,'changed');
        return;
      }
      if(!tab || tab.id!==tabId)return;
      if(!j.createdTabs.has(tabId)){
        // 主辦和受會都可接手同清單重載的新文件。受會不承接主辦流向。
        if(change.status!=='loading' || tab.openerTabId!==j.source ||
            !parentOK(tab,j) || !at(tab.pendingUrl||change.url||tab.url,editor) ||
            tab.frozen || tab.discarded)return;
        j.reloaded.add(tabId);
        j.created(tab);
        return;
      }
      if(!validParent(tab,j)) {j.createdTabs.delete(tabId);return;}
      if(!at(tab.url,editor) || (change.status || tab.status)!=='complete') return;
      if(tab.pendingUrl)return;
      if(j.target!=null || tab.discarded || tab.frozen)return;
      clearTimeout(j.discover);
      j.target=tabId;
      offer(j);
    };
    try {
      if(data.filesOnly){
        j.filesJob=true;
        j.timer=setTimeout(()=>clear(j),ttl);
        return beginFiles(j,m.role?null:()=>root.GW_NTPC_TEMP?.watch(s,docNo,nonce));
      }
      chrome.tabs.onCreated.addListener(j.created);
      chrome.tabs.onRemoved.addListener(j.removed);
      chrome.tabs.onUpdated.addListener(j.updated);
      // 原站有時只把舊視窗移到前景，或被快顯視窗設定擋下，沒有新的文件可領案。
      j.openTimer=setTimeout(()=>{
        if(live(j) && !j.probe && !j.createdTabs.size){j.noWindow=true;clear(j,'window');}
      },ttl);
      j.timer=setTimeout(()=>clear(j,j.probed?'claim':'loading'),ttl);
      if(!review || manager(data.role) && data.reviewAction){
        const existing=await findEditor(j,true);
        if(!live(j))return deny();
        if(existing){
          if(j.target!=null || existing.opener!=null && existing.opener!==j.source){
            clear(j);return {ok:false,code:'source'};
          }
          j.target=existing.tab;
          j.reuseId=existing.targetId;
          j.createdTabs.set(j.target,existing.opener===j.source);
          return {ok:true,startedAt:now,reuse:true};
        }
      }
      j.started=true;
      return {ok:true,startedAt:now};
    } catch {clear(j);return deny();}
  }
  async function claim(j,m,s) {
    if(j.claiming || !j.probed || s.tab.id!==j.target || s.frameId!==0 ||
        !at(s.url,editor) || !at(s.tab.url,editor) || !validParent(s.tab,j)) return deny();
    // 試跑必須由新版 SPEED 領取，且原清單須回覆同一個試跑旗標，否則不交付。
    const trialOnly=j.data.trialOnly===true;
    const fields=['type','docNo','sameOpener'];
    if(j.reuseId)fields.push('targetId');
    if(m.supportsTrial===true)fields.push('supportsTrial');
    if(!exact(m,fields) || (trialOnly && m.supportsTrial!==true) ||
        (j.reuseId && j.reuseId!==m.targetId) || typeof m.sameOpener!=='boolean' ||
        m.docNo!==j.data.docNo || (!j.freshId && !j.createdTabs.get(j.target) && s.tab.openerTabId==null && !m.sameOpener)) {
      clear(j,trialOnly && m.supportsTrial!==true?'version':'identity');return deny();
    }
    j.claiming=true;
    try {
      if (!await Promise.race([j.probe,j.stopped]) || !live(j)) return deny();
      const boss=manager(j.data.role);
      // 批次已由背景保存勾選順序、流向與意見。原函依文號領取，不向已卸載的清單索取第二次同意。
      if(!j.batch){
        const current={type:'GWL_CURRENT',nonce:j.nonce};
        if(trialOnly)current.trialOnly=true;
        if(j.data.reviewAction)current.reviewAction=j.data.reviewAction;
        if(boss && j.data.reviewAction)current.reviewRole=j.data.role;
        const response=await Promise.race([j.stopped,chrome.tabs.sendMessage(j.source,current,{documentId:j.document}).catch(()=>null)]);
        if(!live(j))return deny();
        const confirmed=response==null || (j.data.reviewAction ?
          (!boss || response.reviewRole===j.data.role) && response.ok===true &&
          response.reviewAction===j.data.reviewAction :
          trialOnly ? response.ok===true && response.trialOnly===true : ack(response) && !response.trialOnly);
        if(!confirmed || !live(j) || !await Promise.race([unique(j),j.stopped]) || !live(j)) return deny();
      }
      if(!j.data.filesOnly){
        const count=(j.data.override || j.data.template?.coUnits || []).length;
        if(j.batch){
          j.batch.phase='sending';
          j.batch.editorTab=j.target;
        }
        outcomes.set(j.nonce,{tab:j.source,frame:j.frame,doc:j.document,incognito:j.incognito,batch:j.batch,
          editorTab:j.target,editorDoc:s.documentId,no:j.data.docNo,trialOnly,fillOnly:j.data.autoSend===false,
          role:j.data.role,openTool:j.data.openTool,method:j.data.autoSend===false ? null : boss?'主管'+(count?(count===1?'順會':'並會'):j.data.reviewAction):
            j.data.reviewAction ? (j.data.reviewAction==='會畢'?'會畢':'內會陳核') :
            count===0?'陳核':count===1?'順會':'並會',
          since:j.last,expires:j.startedAt+ttl});
      }
      j.delivered=true;
      const newReviewWindow=j.data.autoSend && !j.data.trialOnly && j.createdTabs.get(j.target)===true &&
        !j.reloaded.has(j.target) && (!j.reuseId || j.freshId) && s.tab.openerTabId===j.source;
      return {ok:true,nonce:j.nonce,startedAt:j.startedAt,...j.data,...(newReviewWindow?{newReviewWindow:true}:{})};
    } catch {return deny();}
    finally {clear(j);}
  }
  async function handle(m,s,archiveWorker) {
    if(!m || !active(s)) return deny();
    if(m.type==='GWL_RESULT')return outcome(m,s);
    if(m.type==='GWL_WAITING'){
      // 只延續接收結果的通道，不能重新領取、送件或延長簽辦授權。
      const x=outcomes.get(m.nonce);
      if(!x || x.done || x.no!==m.docNo || x.editorTab!==s.tab.id || s.frameId!==0 || !at(s.url,editor))return deny();
      x.expires=Date.now()+ttl;
      if(x.batch){
        if(x.batch===batch && batch.phase==='sending' && batch.nonce===m.nonce)batch.expires=x.expires;
      }else{
        try{await chrome.tabs.sendMessage(x.tab,{type:'GWL_WAITING',nonce:m.nonce},{documentId:x.doc});}catch{}
      }
      return {ok:true};
    }
    if(m.type==='GWL_BATCH')return batchCommand(m,s);
    if(m.type==='GWL_RECHECK')return recheck(m,s);
    if(m.type==='GWL_START' || m.type==='GWL_RESUME' || m.type==='GWL_TRIAL' || m.type==='GWL_REVIEW' || m.type==='GWL_FILES') return start(m,s,archiveWorker);
    const j=pending;
    if(!live(j)) return deny();
    if(m.type==='GWL_REUSE')return reuse(j,m,s);
    if(m.type==='GWL_FILE_CACHED'){
      if(!j.filesJob || j.download || j.saving!==s.tab.id || s.frameId!==0 || !s.documentId ||
         j.cachedDoc && j.cachedDoc!==s.documentId || !at(s.url,editor) || !at(s.tab.url,editor) ||
         !!s.tab.incognito!==j.incognito || !exact(m,['type','nonce']) || m.nonce!==j.nonce)return deny();
      j.cachedDoc=s.documentId;
      return await filesCurrent(j)?{ok:true}:deny();
    }
    // 先核對原函與附件的下載 ID，再釋放同案下載佇列給歷程。資料不經清單。
    if(m.type==='GWL_FILE_RECEIPT' || m.type==='GWL_FILE_CURRENT'){
      if(!j.filesJob || j.saving!==s.tab.id || j.savingDoc!==s.documentId || s.frameId!==0 ||
         !at(s.url,editor) || !at(s.tab.url,editor) || !!s.tab.incognito!==j.incognito ||
         !exact(m,['type','nonce']) || m.nonce!==j.nonce || !j.download || j.checking)return deny();
      const first=m.type==='GWL_FILE_RECEIPT';
      if(first ? j.receipt : (!j.receipt?.ok || !j.verified || j.proofChecked))return deny();
      j.checking=true;
      let originals;
      try{
        if(first){
          j.receipt=await j.download.done();
          if(j.receipt?.ok)originals=j.download.originals?.();
          j.download.end();
          if(!live(j) || !j.receipt?.ok || j.receipt.received!==j.expected)return deny();
        }
        if(!await filesCurrent(j))return deny();
        if(first)j.verified=true;
        else j.proofChecked=true;
        // 僅回覆同一份 SPEED 文件。清單端只收到件數與結果。
        return originals?{ok:true,originals}:{ok:true};
      }finally{j.checking=false;}
    }
    if(m.type==='GWL_FILE_PUBLIC'){
      if(!j.filesJob || j.saving!==s.tab.id || j.savingDoc!==s.documentId ||
        s.frameId!==0 || !at(s.url,editor) || !at(s.tab.url,editor) ||
        !exact(m,['type','nonce','url']) || m.nonce!==j.nonce || j.checking || j.receipt || !j.download?.publicFile ||
        !!s.tab.incognito!==j.incognito || !root.GW_EDITION?.publicAttachment?.(m.url))return deny();
      if(!await filesCurrent(j))return deny();
      // 下載與原函匯出並行。完成與否由 download.done() 按各自的 ID 回報。
      j.download.publicFile(m.url).catch(()=>{});
      return {ok:true};
    }
    if(m.type==='GWL_FILE_BYTES'){
      if(!j.filesJob || j.saving!==s.tab.id || s.frameId!==0 || !at(s.url,editor) || !at(s.tab.url,editor) ||
         !exact(m,['type','nonce','name','b64']) || m.nonce!==j.nonce || j.checking || j.receipt || !j.download || j.savingDoc!==s.documentId ||
         !!s.tab.incognito!==j.incognito)return deny();
      return {ok:await j.download.save(m.name,m.b64)};
    }
    if(m.type==='GWL_FILE_PLAN'){
      const fields=['type','nonce','subject','names','count'];
      if(Object.hasOwn(m,'mainName'))fields.push('mainName');
      if(Object.hasOwn(m,'renames'))fields.push('renames');
      if(!j.filesJob || j.saving!==s.tab.id || s.frameId!==0 || !at(s.url,editor) || !at(s.tab.url,editor) ||
         !exact(m,fields) || m.nonce!==j.nonce || j.download || j.cachedDoc ||
         !!s.tab.incognito!==j.incognito || !root.GW_NTPC_DOWNLOADS)return deny();
      j.savingDoc=s.documentId;
      j.expected=m.count+1;
      j.download=root.GW_NTPC_DOWNLOADS.begin({no:j.data.docNo,subject:m.subject,names:m.names,
        count:m.count,incognito:j.incognito,renames:m.renames,...(m.mainName===undefined?{}:{mainName:m.mainName})},()=>live(j));
      return {ok:!!j.download,...await j.download?.prepare?.(s)};
    }
    if(m.type==='GWL_CANCEL' && exact(m,['type','nonce']) && m.nonce===j.nonce &&
        fromList(s,j.page) && s.tab.id===j.source && s.frameId===j.frame && s.documentId===j.document &&
        !!s.tab.incognito===j.incognito) {clear(j);return {ok:true};}
    if(m.type==='GWL_CLAIM') return claim(j,m,s);
    return deny();
  }
  root.GW_NTPC_LAUNCH=Object.freeze({handle});
})(globalThis);
