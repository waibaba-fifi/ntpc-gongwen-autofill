// 只在兩種流程新視窗使用。未從同案 SPEED 取得一次性授權時不碰網頁。
(function (root) {
  'use strict';
  const host='https://doc2-4.ntpc.gov.tw';
  const co='/NTPC_SOD20/ODCM/ODCMPRESETFLOW.aspx';
  const review='/NTPC_SOD20/ODCM/ODCMSETDECISPEED.aspx';
  const prefix='ctl00_SubPlace_';
  const txt=e=>(e?.innerText ?? e?.textContent ?? '').trim();
  const one=(root,s)=>{return [...root.querySelectorAll(s)].find(visible);};
  const visible=e=>!!e?.isConnected && e.getClientRects().length>0 &&
    !e.closest('[hidden],[inert],[aria-hidden=true],[aria-disabled=true],:disabled,.disabled') &&
    e.ownerDocument.defaultView.getComputedStyle(e).visibility==='visible' &&
    (!e.checkVisibility || e.checkVisibility({opacityProperty:true,visibilityProperty:true}));
  function identify(url) {
    try {
      const u=new URL(url);
      if (u.origin!==host || u.username || u.password || ![review,co].includes(u.pathname)) return null;
      const r=u.pathname===review;
      const fields=u.searchParams.getAll(r?'ACT_DATA':'CNO_CODE');
      if (new Set(fields).size!==1 || u.searchParams.has(r?'CNO_CODE':'ACT_DATA')) return null;
      const parts=r?fields[0].split('@').slice(1,-1).filter(x=>/^\d{10}$/.test(x)):fields;
      if (new Set(parts).size!==1 || !/^\d{10}$/.test(parts[0])) return null;
      return {review:r,docNo:parts[0]};
    } catch {return null;}
  }
  function inspectReview(doc) {
    const form=one(doc,'form#aspnetForm');
    if (!form) return null;
    const get=id=>one(form,'#'+prefix+id);
    const submit=get('bbtnSure'), list=get('drpDeciFlowName_drpCodeName');
    if (!visible(submit) || !visible(list) || submit.form!==form || list.form!==form ||
        !submit.matches('input[type=submit],button[type=submit]') || (txt(submit)||submit.value?.trim())!=='確定' ||
        !list.matches('select:not([multiple])')) return null;
    // 沿用原站目前選定的下一關。職稱、姓名、速別只用於顯示。
    const chosen=list.selectedOptions[0], heading=txt(chosen);
    if(!heading || chosen.disabled || chosen.hidden || chosen.closest('optgroup[disabled]') ||
       /未指定|請選|退回|退件|未設定|空缺/.test(heading)) return null;
    const pair=heading.match(/^([^()（）]+)[(（]([^()（）]+)[)）]$/);
    const radio=form.querySelector('input[type=radio][name="ctl00$SubPlace$Speed"]:checked');
    const speed=txt(radio?.labels?.[0]) || '系統速別';
    return {phase:'ready',index:0,submit,radio,chosen,speed,recipient:pair?.[2].trim()||heading,level:pair?.[1].trim()||heading};
  }
  function safeOpener(win,no) {
    try {
      const p=win.opener;
      if (!p || p.closed || p.location.origin!==host || p.location.pathname!=='/SPEED30/SUPERDESK/SUPERDESK/Editor') return false;
      const title=p.document.querySelector('div.noselect.desktop-title');
      return txt(title).match(/公\s*文\s*文\s*號(?:\s*[：:]\s*|\s+)(\d{10})(?!\d)/)?.[1]===no;
    } catch {return false;}
  }
  async function run(win,api,helper) {
    const doc=win.document, here=identify(win.location.href);
    if (!here || win.top!==win) return;
    const send=m=>api.sendMessage(m);
    let stopped=false;
    const onHide=()=>{stopped=true;};
    win.addEventListener('pagehide',onHide,{once:true});
    try {
      const start=Date.now();
      let job;
      while(true) {
        const page=identify(win.location.href);
        if(stopped || !api.id || page?.docNo!==here.docNo || page.review!==here.review || Date.now()-start>=180000) return;
        const sameOpener=safeOpener(win,here.docNo);
        job=await send({type:'GWS_CLAIM',sameOpener,acceptsTrial:true});
        // Chrome 網址仍在切換時，背景入口只回 ok:false。同案來源可等待分頁就緒，不取得操作權。
        if(job?.ok!==false || (job.retryClaim!==true && !sameOpener)) break;
        await new Promise(r=>win.setTimeout(r,100));
      }
      if (job?.ok!==true || job.docNo!==here.docNo || (job.plan?.method==='陳核')!==here.review ||
          (job.trialOnly!==undefined && job.trialOnly!==true)) return;
      if(!here.review)helper.begin?.(doc,job.nonce);
      const trialOnly=job.trialOnly;
      const prior=job.prior.slice(), nonce=job.nonce;
      let sequence=job.sequence;
      const active=()=>{
        const page=identify(win.location.href), now=Date.now();
        if (stopped || !api.id || now-job.startedAt>=180000 ||
            page?.docNo!==job.docNo || page.review!==here.review) return false;
        return true;
      };
      const ready=async()=>{
        while(active() && [...doc.querySelectorAll('.k-overlay,input[type=password],dialog[open],[role=alertdialog]')].some(visible))
          await new Promise(resolve=>win.setTimeout(resolve,100));
        return active();
      };
      const abort=reason=>send({type:'GWS_ABORT',nonce,sequence,reason});
      const inspect=()=>here.review?inspectReview(doc):helper.inspect(doc,job.plan,prior);
      while (await ready()) {
        const step=inspect();
        if (!step || step.phase==='wait') {
          await new Promise(r=>win.setTimeout(r,100));
          continue;
        }
        if (step.phase==='blocked') return abort(step.index>0 && sequence===0 && !prior.length?'prefilled':'person');
        const {phase,index,choice}=step;
        const route=phase!=='ready'?null:here.review
          ? {docNo:job.docNo,action:'陳核',method:'陳核',speed:step.speed,targets:[{unit:step.recipient,parent:step.level}],
             defaultRecipient:true,nextLevel:step.level}
          : {docNo:job.docNo,action:'會辦',method:job.plan.method,speed:'沿用系統會辦設定',targets:job.plan.targets};
        const reply=await send({type:'GWS_STEP',nonce,sequence,phase,index,choice,route,
          ...(phase==='reuse'?{choices:step.choices}:{}),...(trialOnly?{trialOnly}:{})});
        if (reply?.ok!==true || reply.sequence!==sequence+1 || reply.trialOnly!==trialOnly) return;
        sequence++;
        if (!await ready()) return abort('changed');
        // 試跑到此為止。陳核的確定和會辦的 ready 都會正式送件。
        if (trialOnly && phase==='ready') return;
        if (here.review) {
          let now=inspectReview(doc);
          while(!now && await ready()){
            await new Promise(resolve=>win.setTimeout(resolve,100));
            now=inspectReview(doc);
          }
          if(!active())return;
          if (!now || now.recipient.replace(/\s/g,'')!==step.recipient.replace(/\s/g,'')) return abort('changed');
          now.submit.click();
          return;
        }
        let live=inspect();
        while(live?.phase==='wait' && await ready()){
          await new Promise(resolve=>win.setTimeout(resolve,100));
          live=inspect();
        }
        if (!active() || !helper.execute(doc,job.plan,step)) return abort('changed');
        if (phase==='ready') return;
        if (phase==='reuse') prior.push(...step.choices);
        if (phase==='move') prior.push(choice);
        await new Promise(r=>win.setTimeout(r,100));
      }
      if (!stopped) await abort('changed');
    } finally {
      win.removeEventListener('pagehide',onHide);
    }
  }
  root.GW_NTPC_ROUTE=Object.freeze({identify,inspectReview,run});
  if (root.GW_EDITION?.id==='ntpc-chshs' && root.GW_EDITION.stage===16 && root.chrome?.runtime?.id)
    run(root,root.chrome.runtime,root.GW_NTPC_CO).catch(()=>{ /* 來源頁逾時後提示核對，不補送 */ });
})(globalThis);
