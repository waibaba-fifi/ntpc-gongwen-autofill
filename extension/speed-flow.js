// 原版 coUnits 範本在新北 SPEED 的處理方式。只保留這次操作，不寫入 storage。
(function (root) {
  'use strict';
  const clean = s => typeof s === 'string' ? s.trim() : '';
  const unusable = /請改姓名|範例|待填|未指定|[{}｛｝\r\n]/;
  function plan(template) {
    const raw = template?.coUnits ?? (template?.coUnit ?
      [{ unit:template.coUnit, parent:template.coUnitParent }] : []);
    if (!Array.isArray(raw)) return null;
    const targets = [], names = new Set();
    for (const pair of raw) {
      const unit = clean(pair?.unit), parent = clean(pair?.parent);
      if (!unit || unusable.test(unit + parent) || names.has(unit)) return null;
      names.add(unit);
      targets.push(Object.freeze({ unit, parent }));
    }
    const method = targets.length > 1 ? '並會' : targets.length ? '順會' : '陳核';
    return Object.freeze({ action: targets.length ? '會辦' : '陳核', method, targets:Object.freeze(targets),
      summary: targets.length ? method + ' · ' + [...new Set(targets.map(t=>t.parent || t.unit))].join('、') : '陳核' });
  }

  function reviewPlan(action,role='InArea',targets){
    if(role==='WaitAuditArea'||role==='SubPreFlowArea'){
      if(action==='會辦')return targets?.length?plan({coUnits:targets}):null;
      if(action==='決行')return Object.freeze({action,method:action,targets:Object.freeze([]),summary:'主管決行'});
      return action==='陳核'?plan(null):null;
    }
    if(role!=='InArea')return null;
    if(action==='陳核')return plan(null);
    if(action==='會畢')return Object.freeze({action,method:action,targets:Object.freeze([]),summary:'會畢回原承辦'});
    return null;
  }
  // 主任另會沿用承辦的順會與並會，決行、會畢仍由原站各自的按鈕辦理。
  function matchesReview(task){
    const next=task.plan, expected=reviewPlan(task.reviewAction,task.reviewRole,next.targets);
    return !!expected && next.action===expected.action && next.method===expected.method &&
      next.targets.length===expected.targets.length;
  }
  // 存檔及傳送是不同事件。只有經驗證的介面才能執行對應步驟，不把逾時當成失敗而重送。
  const used = new WeakSet();
  async function run(task, io) {
    const stop = (state, message) => ({ ok:false, state, message });
    if (!task || used.has(task) || !task.plan || !/^\d{10}$/.test(task.docNo) ||
        !Number.isSafeInteger(task.startedAt) || !task.text?.trim() || task.byUser !== true)
      return stop('invalid','無法辨識本次簽辦或已執行過。');
    used.add(task);
    const trial=Object.hasOwn(task,'trialOnly');
    if(trial && (task.trialOnly!==true || task.resume!==true || !io.tested))
      return stop('invalid','測試流程只可核對已存擬辦。');
    const start = task.startedAt, id = task.docNo, next = task.plan, text = task.text;
    let last = start;
    const active = (afterSend=false) => {
      const now = Date.now();
      if (!Number.isSafeInteger(now) || now < last || (!afterSend && now - start >= 180000) ||
          task.byUser !== true || task.plan !== next || task.text !== text || task.docNo !== id || task.startedAt !== start) return false;
      last = now;
      const current=io.current();
      return current===id || (afterSend && current==null && io.sameOutcome?.(id)===true);
    };
    const finish=['會畢','決行'].includes(task.reviewAction);
    if((Object.hasOwn(task,'reviewAction') || Object.hasOwn(task,'reviewRole') || ['會畢','決行'].includes(next.action)) &&
       (!matchesReview(task) || !task.directDraft || task.resume || trial || task.returned))
      return stop('invalid','角色與簽核動作不相符，未送出。');
    let state = 'ready';
    try {
      if (!active()) return stop(state,'文號、原函或核對時間已改變。');
      state = 'filling';
      const result = await io.fill();
      if (!result.ok) return stop(state,result.message);
      state = 'filled';
      if (!active() || (!io.route && !io.matches(text))) return stop(state,'已嘗試填入，未能核對欄位。沒有存檔。');
      if (task.directDraft===true || task.resume===true) {
        const count=next.targets.length;
        if ((task.directDraft && (trial || task.resume)) ||
            (!finish && (next.action!==(count?'會辦':'陳核') || next.method!==(count>1?'並會':count?'順會':'陳核'))) ||
            !io.route) return stop(state,'無法確認簽辦流向，未送出。');
        // 會畢或主管決行沒有陳核的下一關。只認本次所選動作的成功訊息。
        if(finish){
          state='sending';
          const reply=await io.finishReview();
          if(reply?.docNo!==id || reply.action!==next.action || reply.success!==true || !active(true))
            return stop(state,next.action+'結果待查，請查閱歷程，勿重送。');
          return {ok:true,state:'sent',message:next.action+'完成。'};
        }
      } else {
        if (!io.save) return {ok:true, state, message:result.message};
        if (!io.canSave() || !active()) return stop(state,'已填入，找不到唯一可用的存檔按鈕。');
        state = 'saving';
        const receipt = await io.save();
        if (!active() || receipt?.docNo !== id || !receipt.saved || (!io.route && !io.matches(text)))
          return stop(state,'已要求存檔，結果待查。請查看系統提示與簽核歷程，勿重按。');
        state = 'saved';
        if (!io.route) return {ok:true,state,message:'系統顯示存檔完成。下一步為' + next.summary + '，尚未送出。'};
      }
      const route = await io.route(next);
      if (!route && io.reason) return stop(state,io.reason());
      if (!active() || route?.docNo !== id || route.action !== next.action ||
          route.method !== next.method || !Array.isArray(route.targets) || !route.targets.length ||
          route.targets.some(t => !clean(t?.unit)) ||
          (next.targets.length ? (route.targets.length !== next.targets.length ||
            next.targets.some((t,i)=>t.unit !== route.targets[i].unit || t.parent !== route.targets[i].parent))
            : route.targets.length !== 1 || /退回|退件|決行|未指定|請選/.test(route.targets[0].unit)) ||
          !io.sameRoute(route) || !active()) return stop(state,'無法核對傳送方式、下一關或對象，未傳送。');
      if(trial){
        if(!io.tested(route))return stop(state,'本次測試無法核對，未送出。');
        const destination=next.method==='陳核'?(route.speed||'系統速別')+' · '+(route.nextLevel||route.targets[0].unit):'右欄 '+route.targets.length+' 人';
        return {ok:true,state:'tested',message:'已核對'+next.method+' · '+destination+'，測試停在送出前，未送出。'};
      }
      state = 'sending';
      const answer = await io.send(route);
      if (answer?.docNo !== id || answer.action !== next.action || answer.success !== true || !active(true))
        return stop(state,'傳送結果待查，請查閱歷程，勿重送。');
      return {ok:true,state:'sent',message:next.method+'完成。'};
    } catch {
      return stop(state,'系統狀態已改變，請核對本案處理結果，勿重複操作。');
    }
  }

  // 只在 SPEED 意見區或原生工具列找明確動作。決行不包含核判發文、核判存查或取消決行。
  function button(doc, action, reviewAction) {
    if(action==='會畢' || (action==='陳核' && reviewAction==='陳核') || (action==='決行' && reviewAction==='決行') ||
        (action==='變更陳核流程' && reviewAction===action)){
      const candidates=[...doc.querySelectorAll(
        '.aside-mod-content > .content-row-small > :is(a.k-button[role=button],button),ul.nav-list > li.sg-btn > a'
      )].filter(el=>(el.innerText??el.textContent).replace(/\s+/g,'')===action &&
        !el.closest('.ContentEditor,.comment-list,[hidden],[inert],[aria-hidden=true],[aria-disabled=true],[disabled],.disabled,.k-disabled') &&
        !el.matches('[target],[download],[formaction],[form],button:not([type=button]),:disabled') &&
        (!el.getAttribute('href') || /^(?:#|javascript:void\(0\);?)$/i.test(el.getAttribute('href').trim())) &&
        el.getClientRects().length && doc.defaultView.getComputedStyle(el).visibility==='visible' &&
        doc.defaultView.getComputedStyle(el).pointerEvents!=='none' &&
        (!el.checkVisibility || el.checkVisibility({opacityProperty:true,visibilityProperty:true})));
      return candidates.length===1?candidates[0]:null;
    }
    if (!['存檔','附件','會辦','陳核'].includes(action)) return null;
    const selector = action === '陳核'
      ? '.aside-mod-content > .content-row-small.align-left > a.k-button.k-primary[role=button]'
      : 'ul.nav-list > li.sg-btn > a';
    const nodes = [...doc.querySelectorAll(selector)].filter(a =>
      (a.innerText ?? a.textContent).trim() === action &&
      (action === '陳核' || a.querySelector('span.sg-btn-txt')?.textContent.trim() === action) &&
      a.isConnected && !a.closest('[hidden],[inert],[aria-hidden=true],[aria-disabled=true],[disabled],.disabled,.k-disabled') &&
      a.getClientRects().length && doc.defaultView.getComputedStyle(a).visibility === 'visible' &&
      doc.defaultView.getComputedStyle(a).pointerEvents !== 'none' &&
      (!a.checkVisibility || a.checkVisibility({opacityProperty:true,visibilityProperty:true})));
    return nodes.length === 1 ? nodes[0] : null;
  }
  // SPEED 的確認視窗會把警示圖示輸出成文字。只略去訊息前的這個圖示。
  const noticeText = node => (node.innerText ?? node.textContent).replace(/\s+/g,'')
    .replace(/^(確認訊息)?\uf071(?=存檔作業完成|存檔成功|陳核|(?:送出)?會辦|會畢|決行|請問|是否|確定|確認)/,'$1');
  const savedNotice = /^(?:確認訊息)?(?:存檔作業完成|存檔成功)[。！!]?(?:關閉)?$/;
  // Kendo 把裝飾遮罩本身也標 aria-hidden。按實際佈局計數，避免漏算第二層。
  // 可操作的視窗、訊息和關閉鍵仍須通過各自的可見性檢查。
  const rendered = (doc,selector) => [...doc.querySelectorAll(selector)].filter(el=>
    el.isConnected && el.getClientRects().length && doc.defaultView.getComputedStyle(el).visibility==='visible');
  const overlays = doc => rendered(doc,'.k-overlay');
  const hasPrompt = doc => rendered(doc,'input[type=password],dialog[open]').length>0;
  function singleOverlay(doc,modal,layers=overlays(doc)) {
    if(layers.length!==1 || !modal)return false;
    const layer=layers[0];
    if(layer.closest('[hidden],[inert]'))return false;
    if(!layer.closest('[aria-hidden=true]'))return true;
    return layer.parentElement===doc.body && layer.matches('[aria-hidden=true]') &&
      !layer.childElementCount && !layer.textContent.trim() && layer.nextElementSibling===modal &&
      modal.matches('.k-window.k-window-formbox') && !modal.closest('[aria-hidden=true],[hidden],[inert]') &&
      doc.querySelectorAll('div.wrapper.l-a4[aria-hidden=true]').length===1;
  }
  function save(doc, anchor, current, sameOutcome) {
    const view = doc.defaultView;
    const id = current();
    if (!/^\d{10}$/.test(id)) return Promise.resolve(null);
    return new Promise(resolve => {
      let done = false;
      const observed = 'dialog[open],[role=dialog],[role=alertdialog],[role=status],[role=alert],.k-dialog,.k-notification,.k-window-content,.k-window';
      const text = noticeText;
      const onscreen = () => [...doc.querySelectorAll(observed)].filter(el => el.getClientRects().length &&
        !el.closest('[hidden],[inert],[aria-hidden=true]') && view.getComputedStyle(el).visibility === 'visible');
      const prior = new Map([...doc.querySelectorAll(observed)].filter(el=>!el.querySelector('input[type=password]')).map(el=>[el,text(el)]));
      const finish = value => {
        if (done) return;
        done = true;
        obs.disconnect();
        view.clearTimeout(timer);
        view.removeEventListener('pagehide', cancel);
        resolve(value);
      };
      const cancel = () => finish(null);
      const obs = new view.MutationObserver(() => {
        const actual=current();
        if (actual!==id && (actual!=null || sameOutcome?.(id,'transition')!==true)) return finish(null);
        const fresh = onscreen().filter(n=>!n.querySelector('input[type=password]') && prior.get(n)!==text(n));
        if (fresh.some(el=>/失敗|錯誤|異常|無法|取消|逾時|重試/.test(text(el)))) return finish(null);
        // 一個 Kendo 視窗的外框、role=dialog 和內層訊息可以同時命中。
        const notices = fresh.filter(el=>savedNotice.test(text(el)));
        const leaves=notices.filter(el=>!notices.some(other=>other!==el && el.contains(other)));
        if(leaves.length>1)return finish(null);
        if (leaves.length) {
          if(actual!==id && !sameOutcome?.(id))return;
          const notice=leaves[0];
          const box=notice.closest('.k-window,.k-dialog') || notice.closest('[role=dialog]') || notice.querySelector('[role=dialog]');
          // 原生訊息和「關閉」可分次插入。只等這個視窗，不能重點存檔。
          if(box && (!savedNotice.test(text(box)) || ![...box.querySelectorAll('a,button,[role=button]')]
              .some(el=>text(el)==='關閉' && el.getClientRects().length)))return;
          if([...doc.querySelectorAll('.k-loading-mask,[aria-busy=true]')].some(el=>el.getClientRects().length &&
              !el.closest('[hidden],[inert],[aria-hidden=true]') && view.getComputedStyle(el).visibility==='visible'))return;
          const receipt={saved:true, docNo:id};
          Object.defineProperty(receipt,'notice',{value:notice});
          finish(receipt);
        }
      });
      const timer = view.setTimeout(()=>finish(null),12000);
      view.addEventListener('pagehide',cancel);
      obs.observe(doc.body,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['style','hidden','class','aria-hidden','aria-busy']});
      try {
        if (current() !== id || !anchor || button(doc,'存檔') !== anchor) return finish(null);
        anchor.click();
      } catch { finish(null); }
    });
  }
  root.GW_SPEED_FLOW = Object.freeze({ plan, reviewPlan, matchesReview, run, button, save, noticeText, savedNotice, overlays, singleOverlay, hasPrompt });
})(globalThis);
