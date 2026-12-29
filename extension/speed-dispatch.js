// SPEED 原頁保管意見與核對資料。流程頁只能在這次一鍵操作中，請原頁核對目標一次。
(function(root){
  'use strict';
  const flow=root.GW_SPEED_FLOW, receipt=root.GW_SPEED_RECEIPT;
  const screen='.k-window-content,.k-window,.k-dialog,.k-notification,dialog[open],[role=dialog],[role=alert],[role=status],[role=alertdialog]';
  const text=flow.noticeText;
  const visible=e=>e?.isConnected && e.getClientRects().length && !e.closest('[hidden],[inert],[aria-hidden=true]') &&
    e.ownerDocument.defaultView.getComputedStyle(e).visibility==='visible';
  const shown=(doc,s)=>[...doc.querySelectorAll(s)].filter(visible);
  const painted=e=>visible(e) && (!e.checkVisibility || e.checkVisibility({visibilityProperty:true,opacityProperty:true}));
  const notify=(doc)=>shown(doc,screen).filter(e=>!e.querySelector('input[type=password]'));
  const single=nodes=>nodes.length===1?nodes[0]:null;
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const uncertain='傳送結果待查，請核對簽核流程與系統提示，勿重送。';
  let running;
  const sentDocs=new Set();
  // 成功後可由新的清單簽辦工作接手，舊工作不會自行重送。
  const completed=new Set();
  const unavailable=(message)=>({ok:false,state:'stopped',message});
  async function until(check,valid,timeout=6000) {
    const start=Date.now();
    while (valid() && Date.now()-start<timeout) {
      const value=check();
      if (value) return value;
      await delay(120);
    }
    return null;
  }
  function noticeButton(node,kind) {
    if (!visible(node)) return;
    const parent=node.closest('.k-window,.k-dialog') || node.closest('[role=dialog]') || node;
    if (!kind.test(text(parent)) || parent.querySelector('input,textarea,select')) return;
    const button=single(shown(parent,'a,button,#close-kendo-modal[role=button]').filter(b=>text(b)==='關閉' && !b.matches(':disabled,[aria-disabled=true]')));
    if(!button || button.closest('[inert],.disabled,.k-disabled') ||
       (button.closest('form') && !button.matches('button#close-kendo-modal[type=button]')) ||
       button.matches('[form],[formaction],[download],[target],[ping],button[type=submit],button[type=reset]'))return;
    const href=button.getAttribute('href');
    if(href && !/^(?:#|javascript:void\(0\);?)$/i.test(href.trim()))return;
    return button;
  }
  // 只對送出後的成功回報按實際畫面辨識。原站常保留 aria-hidden 和加簽遮罩。
  const rendered=e=>e?.isConnected && e.getClientRects().length && !e.closest('[hidden],[inert]') &&
    e.ownerDocument.defaultView.getComputedStyle(e).visibility==='visible';
  const receiptText=e=>text(e).replace(/[\uf071。！!，,：:．.]+/g,'');
  const closeButton=node=>[...node.querySelectorAll('a,button,[role=button],input[type=button]')].find(b=>
    rendered(b) && (b.matches('input[type=button]')?b.value.trim():text(b))==='關閉' &&
    !b.matches(':disabled,[aria-disabled=true],[form],[formaction],[download],[target],[ping],button[type=submit],button[type=reset]') &&
    !(b.tagName==='BUTTON' && b.form && b.type==='submit') &&
    /^(?:#|javascript:(?:void\(0\))?;?)?$/i.test((b.getAttribute('href')||'').trim()));
  const saving=flow.savedNotice;
  // 動作分別比對，不接受只寫「確定」或包含其他動作的對話框。
  const decisionQuestion=/^(?:確認訊息)?(?:請問)?(?:是否(?:確定)?|確定|確認)(?:要|執行|進行)?決行(?:作業)?[?？。]?(?:確定取消|取消確定)$/;
  const finishQuestion=/^(?:確認訊息)?(?:請問)?(?:是否(?:確定)?|確定|確認)(?:要|執行|進行)?會畢(?:作業)?[?？。]?(?:確定取消|取消確定)$/;
  function finishButton(node){
    if(!node?.matches('.k-window,.k-dialog') || !painted(node) || node.querySelector('input,textarea,select'))return;
    const controls=shown(node,'a,button,[role=button]').filter(b=>text(b));
    if(controls.length!==2 || !controls.some(b=>text(b)==='取消'))return;
    const button=controls.find(b=>text(b)==='確定');
    if(!button?.matches('a,button[type=button]') || !painted(button) ||
       button.closest('form,[aria-disabled=true],:disabled,.disabled,.k-disabled') ||
       button.matches('[form],[formaction],[download],[target],[ping]') ||
       !/^(?:#|javascript:void\(0\);?)?$/i.test((button.getAttribute('href')||'').trim()))return;
    return button;
  }
  const busy=doc=>flow.overlays(doc).length || flow.hasPrompt(doc) ||
    shown(doc,'.k-loading-mask,[aria-busy=true],[role=dialog],.k-window').length;
  const modalSelector='.k-window,.k-dialog,dialog[open],[role=dialog],[role=alertdialog]';
  const priorNotices=doc=>new Map([...doc.querySelectorAll(screen)].filter(e=>!e.querySelector('input[type=password]'))
    .map(e=>[e,text(e)]));
  function outcome(doc,seen,kind) {
    if(kind!==saving && kind!==decisionQuestion && kind!==finishQuestion){
      const live=[...doc.querySelectorAll(screen)].filter(rendered);
      if(live.some(e=>seen.get(e)!==text(e) && /失敗|取消作業|作業錯誤|異常|逾時|無法傳送/.test(text(e))))
        return {failed:true};
      // 同一結果可同時顯示在狀態列及彈窗。只取本次新出現的結果，優先用彈窗收尾。
      const matches=live.filter(e=>seen.get(e)!==text(e) && kind.test(receiptText(e)));
      return {node:matches.find(e=>e.matches(modalSelector)) || matches[0]};
    }
    const notices=notify(doc);
    if(notices.some(e=>seen.get(e)!==text(e) && /失敗|取消作業|作業錯誤|異常|逾時|無法傳送/.test(text(e))))
      return {failed:true};
    const matches=notices.filter(e=>kind.test(text(e)));
    // 同一 Kendo 視窗的外框與內文常同時命中，兩個獨立視窗則不能混用。
    const node=single(matches.filter(e=>!matches.some(n=>n!==e && e.contains(n))));
    if(!node || matches.some(e=>seen.get(e)===text(e)) ||
        flow.hasPrompt(doc) || shown(doc,'.k-loading-mask,[aria-busy=true]').length)return {};
    const modal=node.closest('.k-window,.k-dialog') || node.closest(modalSelector), overlay=flow.overlays(doc);
    if((overlay.length && (!flow.singleOverlay(doc,modal,overlay) || !kind.test(text(modal)))) ||
        shown(doc,modalSelector).some(e=>!e.contains(node) && !node.contains(e)))return {};
    const exact=!!modal && kind.test(text(modal));
    // 以下只供存檔或實際送出前的確認窗使用。
    const anchor=kind!==saving && exact && modal.matches('.k-window,.k-dialog') ? modal : node;
    return {node:anchor,modal:exact && overlay.length===1};
  }
  async function saveAndRestore(doc,proof,io,valid) {
    const seen=priorNotices(doc);
    const saved=await io.save();
    if(!saved?.saved || saved.docNo!==proof.docNo || !saved.notice)return saved;
    const {node,modal}=outcome(doc,seen,saving);
    if(!node || !saved.notice.contains(node))return null;
    // 此後備驗證只可用來關閉這次的純存檔通知；後續一律恢復原有的完整檢查。
    if(!valid() && !(modal && io.current()==null && io.sameOutcome?.(proof.docNo)===true))return null;
    noticeButton(node,saving)?.click();
    const restored=await until(()=>!busy(doc) && (!modal || !visible(node)) && valid(),()=>doc.body.isConnected);
    return restored ? saved : null;
  }
  // 流程子視窗可在原頁收到回報前關閉。只認同一份 SPEED 原頁本次新增或改字的成功訊息。
  function waitForResult(doc,j,task,io,done,authorize) {
    const body=doc.body, heading=single(shown(doc,'div.noselect.desktop-title'));
    const source=single(shown(doc,'.ContentEditor'));
    const wrapper=heading?.closest('div.wrapper.l-a4');
    const seen=priorNotices(doc);
    // 送出後的等待從本次送出計時，不再使用交接時效判定成功回條。
    const deadline=Date.now()+180000;
    return new Promise(resolve=>{
      let ended=false,timer,last=Date.now(),confirmed=false;
      const obs=new doc.defaultView.MutationObserver(check);
      const samePage=()=>{
        const title=doc.querySelector('div.noselect.desktop-title');
        return !j.left && running===j && doc.body===body && title &&
          text(title).match(/公文文號[：:]?(\d{10})(?!\d)/)?.[1]===task.docNo;
      };
      function finish(node,problem){
        if(ended)return;
        if(!node && problem)j.problem=problem;
        ended=true;
        obs.disconnect();
        clearTimeout(timer);
        j.cancelWait=null;
        resolve(node);
      }
      function tick(){timer=null;check();}
      function poll(ms){
        if(timer==null)timer=setTimeout(tick,Math.min(ms,deadline-last));
      }
      // 已在本頁授權送出，SPEED 會清空意見及重建右欄。成功只認本次對應動作的回報。
      function check(){
        if(ended)return;
        try {
          const now=Date.now();
          if(!samePage())return finish(null,'原頁或文號已更換');
          if(now>=deadline)return finish(null,'未在時限內收到本次成功通知');
          last=Math.max(last,now);
          // 已授權一次後只等系統回報。使用者操作憑證與加簽時原頁可能暫時
          // 無法核對，既不讀寫憑證，也不因遮罩消失重新授權或重新計時。
          const {node,failed}=outcome(doc,seen,done);
          if(failed)return finish(null,'SPEED 另有錯誤提示');
          const masked=task.reviewAction==='決行'
            ? !!doc.querySelector('div.wrapper.l-a4[aria-hidden=true] .desktop-title')
            : wrapper?.matches('[aria-hidden=true]') && wrapper.contains(heading) && wrapper.contains(source);
          if(['會畢','決行'].includes(task.reviewAction) && !confirmed && !node && masked){
            const prompt=outcome(doc,seen,task.reviewAction==='決行'?decisionQuestion:finishQuestion);
            const button=prompt.modal && finishButton(prompt.node);
            if(button){
              if(io.sameOutcome?.(task.docNo,'confirm')!==true)return finish(null,task.reviewAction+'確認時原案已變動');
              confirmed=true;
              button.click();
              return poll(120);
            }
          }
          if(node){
            const same=io.sameOutcome ? io.sameOutcome(task.docNo,'sent') : io.current()===task.docNo;
            if(!same && io.current()!==task.docNo){
              if(masked && !io.sameOutcome)return poll(120);
              return finish(null,'原頁或文號已更換');
            }
            return finish(node);
          }
          poll(250);
        } catch {finish(null,'讀取傳送回報時發生錯誤');}
      }
      j.cancelWait=()=>finish(null);
      obs.observe(body,{childList:true,subtree:true,characterData:true,attributes:true,
        attributeFilter:['class','style','hidden','aria-hidden','aria-busy','inert']});
      // 清單回報可能非同步。只關本次已核對的同一提示，交給原站關閉 SPEED。
      j.closeSuccess=async node=>{
        const current=()=>outcome(doc,seen,done).node;
        const stillValid=()=>samePage() && Date.now()<deadline;
        if(!stillValid())return;
        if(node.matches('.k-window-formbox'))await delay(100);
        // 原站重畫按鈕時重新找當次成功通知。僅按「關閉」，不再觸發送件。
        const close=await until(()=>{
          const live=current();
          if(!live)return !rendered(node);
          return closeButton(live) || !live.matches(modalSelector);
        },stillValid,3000);
        if(!stillValid() || !close)return;
        if(close===true)return true;
        close.click();
        return !!await until(()=>!current(),samePage,1200);
      };
      if(!samePage() || last>=task.startedAt+180000){
        finish(null);
        authorize({ok:false});
        return;
      }
      try{authorize({ok:true});check();}catch{finish(null);}
    });
  }
  function receive(m,s,respond) {
    const j=running, r=root.chrome?.runtime;
    if (!j || !r?.id || s?.id!==r.id || s.tab || (s.url && s.url!=='chrome-extension://'+r.id+'/background.js') ||
        m.type!=='GWS_CHECK' || m.nonce!==j.nonce) { respond({ok:false}); return false; }
    if (m.phase==='stop') {
      j.stopReason=m.reason;
      if(j.coOpened && ['prefilled','person','closed','changed'].includes(m.reason))
        j.phase?.(({prefilled:'coList',person:'coPerson',closed:'coClosed',changed:'coChanged'})[m.reason]);
      j.reason=({closed:'流程視窗已關閉。',review:'找不到陳核的下一關或確定鍵。',
        prefilled:'原站已選的會辦名單與本次設定不符或無法核對，已保留原名單。',
        person:'會辦對象、處室或右側名單無法唯一核對。',duplicate:'流程步驟已執行，不重複操作。'})[m.reason] ||
        '案件、欄位或流程已變動。';
      j.finish?.(null);
      j.cancelWait?.();
      respond({ok:false});
      return false;
    }
    // 速別窗直接送來 commit / trial，會辦先送 check。遮罩消退後只接續原請求一次。
    if(j.routeOpened && j.finish && !j.confirm && j.loading()){
      const waiting=()=>running===j && !j.left && !!j.finish && !j.confirm;
      until(()=>!j.loading(),waiting,2500).then(ready=>{
        if(!ready || !waiting())return respond({ok:false});
        acceptRoute(j,m,respond);
      },()=>respond({ok:false}));
      return true;
    }
    return acceptRoute(j,m,respond);
  }
  function acceptRoute(j,m,respond){
    if (!j.finish || j.confirm || !j.valid()) {respond({ok:false});return false;}
    if (m.phase==='check') {respond({ok:true});return false;}
    if (!m.route || (j.trialOnly ? m.phase!=='trial' || m.trialOnly!==true :
        m.phase!=='commit' || Object.hasOwn(m,'trialOnly'))) {respond({ok:false});return false;}
    j.confirm=respond;
    j.route=m.route;
    j.finish(m.route);
    return true;
  }
  // 只存檔也須核對承辦歷程，成功後才能把目前意見當成已存稿。
  async function saveOnly(doc,task,io,say) {
    if(running || !task.byUser || task.resume || !io.save || sentDocs.has(task.docNo) ||
        io.current()!==task.docNo)return unavailable('目前無法核對本案，未要求存檔。');
    const proof={docNo:task.docNo,text:task.text};
    proof.before=receipt.capture(doc,proof);
    const valid=()=>io.current()===proof.docNo && io.matches(proof.text);
    let checked=false;
    const result=await flow.run(task,{
      current:io.current,fill:io.fill,matches:io.matches,canSave:io.canSave,
      save:async()=>{
        const saved=await saveAndRestore(doc,proof,io,valid);
        if(!saved?.saved || saved.docNo!==proof.docNo || !valid())return saved;
        if(receipt.hasHistory(proof.before)){
          say('存檔完成，正在核對本次承辦歷程…');
          checked=!!await until(()=>!busy(doc) && receipt.read(doc,proof).historyMatches,valid);
        }
        return saved;
      }
    });
    if(!result.ok || result.state!=='saved')return result;
    if(!checked || !valid() || !receipt.read(doc,proof).historyMatches)
      return {ok:false,state:'unverified',message:'系統顯示存檔完成，但未核對到本次承辦歷程。尚未送出，請查看原頁，勿重按存檔。'};
    return {...result,message:'存檔完成，已核對本次承辦歷程。尚未送出。'};
  }
  async function run(doc,task,io,say) {
    const {docNo,plan,startedAt,resume}=task;
    const trialOnly=task.trialOnly===true;
    if(Object.hasOwn(task,'trialOnly') && (!trialOnly || resume!==true))
      return unavailable('測試流程只可核對已存擬辦。');
    if (!flow || !plan || !task.byUser || running || sentDocs.has(docNo) ||
        plan.targets.some(t=>!t.parent || t.unit===t.parent) || io.current()!==docNo)
      return unavailable('無法啟動或本案已嘗試傳送，請查看系統歷程。');
    io.phase?.('entry');
    const entry=()=>flow.button(doc,plan.action,task.reviewAction);
    // 原站切換工具列時重新取得入口，等待期間不點擊。
    for(let i=0;i<40 && (!entry() || busy(doc)) && io.current()===docNo && !flow.hasPrompt(doc);i++)
      await new Promise(resolve=>setTimeout(resolve,100));
    if (!entry() || busy(doc)) return unavailable('找不到唯一可用的'+plan.action+'入口。');
    const directDraft=task.directDraft===true;
    const internal=Object.hasOwn(task,'reviewAction');
    const finish=['會畢','決行'].includes(task.reviewAction);
    if(internal && (!flow.matchesReview(task) || task.returned || !directDraft || trialOnly || resume))
      return unavailable('角色與簽核動作不符，未送出。');
    if(!internal && ['會畢','決行'].includes(plan.action))return unavailable('沒有本案簽核工作，未送出。');
    if(directDraft && !finish && (trialOnly || resume || plan.action!==(plan.targets.length?'會辦':'陳核') ||
        plan.method!==(plan.targets.length>1?'並會':plan.targets.length?'順會':'陳核')))
      return unavailable('無法核對簽辦流向，未送出。');
    if(task.returned && (!resume || directDraft || plan.action!=='陳核' || plan.method!=='陳核' || plan.targets.length))
      return unavailable('會畢原稿只供同案陳核，未送出。');

    io.phase?.('draft');
    const nonce=root.crypto.randomUUID(), api=root.chrome.runtime;
    const j=running={nonce,trialOnly,phase:io.phase,reason:'未取得本案流程視窗，請核對彈出視窗與系統提示。'};
    // 正式簽辦與「只存檔」分流，不讀取承辦歷程或附件清單。
    const current=()=>j.left || running!==j ? null : j.successNotice ? docNo : io.current();
    const valid=()=>{
      const elapsed=Date.now()-startedAt;
      return elapsed<180000 && current()===docNo && (!io.hasOpinion || io.hasOpinion());
    };
    // 只在開窗前找入口。進入速別或會辦流程後原頁工具列可重畫。
    const verified=()=>valid() && !busy(doc) && (j.routeOpened || !!entry());
    j.valid=verified;
    j.loading=()=>!flow.hasPrompt(doc) && (shown(doc,'.k-loading-mask,[aria-busy=true]').length>0 ||
      !!doc.querySelector('div.wrapper.l-a4[aria-hidden=true] .desktop-title'));
    const send=m=>api.sendMessage({...m,nonce});
    let timer,linked=false;
    const stop=()=>{ if(j.finish) j.finish(null); };
    const release=()=>{if(linked) send({type:'GWS_END'}).catch(()=>{}); linked=false;};
    const leave=()=>{j.left=true;stop();j.cancelWait?.();release();};
    doc.defaultView.addEventListener('pagehide',leave,{once:true});
    try {
      const result=await flow.run(task,{
        ...io,current,
        fill:trialOnly ? ()=>({ok:valid()}) : io.fill,
        reason:()=>j.reason+' 未送出。',
        save:async()=>saveAndRestore(doc,{docNo},io,valid),
        route:async()=>{
          io.phase?.('route');
          if (!verified()) return null;
          const opened=await send({type:'GWS_START',docNo,startedAt,plan,...(trialOnly?{trialOnly:true}:{})});
          if (!opened?.ok) {
            if(opened?.reason==='existing')io.phase?.('existing');
            j.reason=opened?.reason==='existing'?'已有其他會辦或陳核視窗，未操作原有視窗。':'本案送件工作無法啟動。';
            return null;
          }
          linked=true;
          if(opened.trialOnly!==(trialOnly?true:undefined))return null;
          if (!verified()) return null;
          say('正在核對'+plan.method+'對象及流程…');
          return new Promise(resolve=>{
            j.finish=value=>{clearTimeout(timer);j.finish=null;resolve(value);};
            timer=setTimeout(stop,Math.min(60000,Math.max(0,180000-(Date.now()-startedAt))));
            const button=entry();
            j.routeOpened=true;
            io.onRouteOpen?.();
            if(plan.action==='會辦'){
              j.coOpened=true;
              io.onCoOpen?.();
              io.phase?.('coWindow');
            }
            button.click();
          });
        },
        sameRoute:route=>verified() && route===j.route && !!j.confirm,
        tested:route=>{
          if(!trialOnly || !resume || route!==j.route || !verified() || !j.confirm)return false;
          const ack=j.confirm;
          j.confirm=null;
          ack({ok:true,trialOnly:true});
          linked=false; // 背景收到原頁核對回覆才結束試跑。
          return true;
        },
        send:route=>{
          if (finish || trialOnly || route!==j.route || !verified() || !j.confirm) return null;
          const authorize=j.confirm;
          j.confirm=null;
          return submit(authorize);
        },
        finishReview:()=>{
          if(!finish || !verified())return null;
          return submit(answer=>{if(answer.ok)entry().click();});
        }
      });
      async function submit(authorize){
        if(sentDocs.has(docNo))return null;
        const done=task.reviewAction==='決行'?/^(?:確認訊息)?決行(?:作業)?(?:成功|完成)[。！!]?(?:關閉)?$/:
          finish?/^(?:確認訊息)?(?:會畢|會辦完畢)(?:作業)?(?:完成|成功)[。！!]?(?:關閉)?$/:
          plan.action==='陳核'?/^(?:確認訊息)?陳核(?:作業)?(?:成功|完成)[。！!]?(?:關閉)?$/:
          /^(?:確認訊息)?(?:(?:送出)?會辦(?:作業)?成功|送出會辦(?:作業)?完成)[。！!]?(?:關閉)?$/;
        sentDocs.add(docNo);
        say('已核對'+plan.method+'流程，等待公文系統回報。如需憑證請自行操作，勿重送。');
        const node=await waitForResult(doc,j,task,io,done,authorize);
        if (!node || j.left) return null;
        j.successNotice=node;
        return {success:true,docNo,action:plan.action};
      }
      if (result.state==='sent') {
        completed.add(docNo);
        result.message='系統回報'+plan.method+'成功。';
        say(result.message);
        // 關閉提示可能立即刷新 SPEED。先等清單收到結果，回報或關窗異常也不推翻成功。
        try{await io.onSent?.();}catch{ /* 已核對成功，不重送。 */ }
        let closed;
        try{closed=await j.closeSuccess?.(j.successNotice);}catch{closed=false;}
        if(closed===true)result.noticeClosed=true;
        if(closed===false){
          result.message='系統回報'+plan.method+'成功。若成功通知仍在，請只按「關閉」，勿重送。';
          say(result.message);
        }
      }
      else if (sentDocs.has(docNo)) result.message=j.problem?
        '傳送結果待查。'+j.problem+'，請核對最新簽核歷程，勿重送。':j.successNotice?
          '傳送結果待查。已看到成功通知，後續原頁狀態變動。請核對最新簽核歷程，勿重送。':uncertain;
      if(j.stopReason==='prefilled' && !sentDocs.has(docNo) && !result.ok)result.stopReason=j.stopReason;
      return result;
    } catch {
      return unavailable(sentDocs.has(docNo)?uncertain:'無法完整核對，流程已停止。請查看原頁及已存意見。');
    } finally {
      clearTimeout(timer);
      doc.defaultView.removeEventListener('pagehide',leave);
      running=null;
      release();
      if (j.confirm) j.confirm({ok:false});
    }
  }
  root.GW_SPEED_DISPATCH=Object.freeze({run,saveOnly,receive,completed:id=>completed.has(id),begin(id){if(!running && completed.delete(id))sentDocs.delete(id);},attempted:id=>sentDocs.has(id)});
})(globalThis);
