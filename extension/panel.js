/*
 * 校網「新增公告」頁右下角的「公文自動填入」面板
 * 流程：拖入公文 PDF（*_print.pdf）＋附件 → 自動整理 → 預覽修改 → 填入表單 → 由使用者按「儲存」
 */
(function () {
  'use strict';
  if (window.__gongwenPanel) return;
  const nativePublishGuards=new WeakMap();
  // 新北版只接收背景程式一次性交接，不掛載 XOOPS 的下載、暫存及表單流程。
  if (globalThis.GW_EDITION?.id === 'ntpc-chshs') {
    if (globalThis.GW_EDITION.stage === 16) installRPage();
    return;
  }
  if (location.hostname.endsWith('.ntpc.edu.tw')) return;

  // 新北各校 RPage。保留原面板的本機轉換和無障礙檢查，使用新稿自身的詳細說明欄。
  function installRPage() {
    const shared = globalThis.GW_NOTICE;
    const moduleNo = () => globalThis.GW_EDITION.announcementNumber(document);
    const runtime = globalThis.chrome?.runtime;
    const home=globalThis.GW_EDITION.normalizeCreateUrl(location.origin);
    let labels=shared?.categories;
    const here = () => window === window.top && location.origin + location.pathname === home &&
      (!location.hash || location.hash === globalThis.GW_EDITION.announcementHash) && !!runtime?.id;
    if (!shared || !runtime?.onMessage || !here()) return;
    const fail = message => ({ ok: false, message });
    const stop = message => { throw new Error(message); };
    const all = (root, selector) => [...root.querySelectorAll(selector)];
    const one = (root, selector) => {
      const nodes = all(root, selector);
      const live=nodes.filter(visible);
      return nodes.length===1 ? nodes[0] : live.length===1 ? live[0] : null;
    };
    const visible = el => !!el?.isConnected && !el.closest('[hidden],[inert],[aria-hidden=true],[aria-busy=true]') &&
      el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible';
    const loginVisible=()=>all(document,'#ckCode,#signin,input[type=password]').some(visible);
    const compact = s => s.replace(/\s/g, '');
    const outdated = '新稿或核對狀態已變更，請保留現有內容並檢查校網畫面。';
    function stamp(date, hour, minute) {
      const text = el => {
        if (!el?.matches('select:not([multiple])')) return '';
        const chosen=[...el.options].filter(option=>option.selected);
        return chosen.length===1 && el.selectedIndex===chosen[0].index && !chosen[0].disabled ?
          chosen[0].text.trim().padStart(2,'0') : '';
      };
      const raw = date?.value + 'T' + text(hour) + ':' + text(minute);
      if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(raw)) return '';
      const d = new Date(raw + ':00Z');
      return Number.isFinite(d.valueOf()) && d.toISOString().slice(0,16) === raw ? raw : '';
    }
    function inspect(code, allowFiles = false) {
      const form = one(document, `form#C${moduleNo()}_RightList_FullForm`);
      const headings = all(document, 'h1,h2,h3,h4,h5,h6,[role=heading]').filter(el =>
        visible(el) && compact(el.innerText || el.textContent) === '新增資訊');
      if (!here() || !Object.hasOwn(labels, code) || !visible(form) || !headings.length ||
          !one(document, `#C${moduleNo()}_RightList`) || loginVisible())
        stop('請先登入校網公告模組，從同分類開啟一份空白「新增資訊」。');
      const q = sel => all(form,sel).find(visible)||form.querySelector(sel);
      const byName = n => q('[name="' + n + '"]');
      // 圖片排序的 movelast、movedown 也用這兩個 ID。只辨識同一組新稿工具列。
      const submit = q('.commbutton input#AddReturn[name=QuickAdd][type=button]');
      if (!visible(submit)) stop('找不到新增並返回按鈕。');
      // sm_* 是頁籤連結。真正編輯區與分類清單是分開的節點，未選取的頁籤會被隱藏。
      const basic = q(`#C${moduleNo()}_RightList_sm_basic.active`);
      const detail = q(`#C${moduleNo()}_RightList_s_sm_detail.active`);
      const title = q('input#TB_pt_name');
      const body = q(`#C${moduleNo()}_RightList_s_sm_div_detail textarea#pt_FCKeditor2_fckid_text[name=TB_pt_detail]`);
      const active = q('#pt_acti1[type=radio]'), inactive = q('#pt_acti2[type=radio]');
      const plain = q('#pt_FCKeditor2_fcktext[type=radio]'), rich = q('#pt_FCKeditor2_fckHTML[type=radio]');
      const writable = el => visible(el) && !el.matches(':disabled') && !el.readOnly;
      const radios=[active,inactive,plain,rich];
      if (title?.name!=='TB_pt_name' || ![title,body,...radios,submit].every(el=>el?.form===form) ||
          active.name!=='TB_pt_acti' || plain.name!=='TB_pt_html_yn')
        stop('新稿欄位或所屬表單已改變，請核對校網畫面。');
      if (title?.type !== 'text' || ![basic, detail].every(visible) || ![title, body, active, inactive, plain, rich].every(writable) ||
          !active.name || active.name !== inactive.name || !plain.name || plain.name !== rich.name ||
          active.checked === inactive.checked || plain.checked === rich.checked || visible(q('#cke_TB_pt_detail_tmp')))
        stop('請回到「基本資料 → 詳細說明」，確認使用可編輯的文字區，並關閉 HTML 編輯預覽。');
      const selected = q(`#C${moduleNo()}_RightList_parlist_rcg_${code}`);
      const list = q(`#C${moduleNo()}_RightList_parlist_rcg`);
      if (!q(`#C${moduleNo()}_RightList_scg_sm_rcg`) || !selected || !list?.contains(selected) ||
          selected.id !== `C${moduleNo()}_RightList_parlist_rcg_` + code) stop('請核對右側「公告」，選擇指定的公告分類。');
      const label = selected.cloneNode(true);
      label.querySelectorAll('a.small_button.small_button-close').forEach(el => el.remove());
      const owner = ['TB_pt_userid','TB_pt_added','TB_pt_mod_group','TB_pt_mod_user'].map(byName);
      const desc = q('textarea[name=TB_pt_desc]');
      if (
          (!allowFiles && all(form,'input[type=file]').some(el => el.files?.length || el.value)) ||
          form.querySelector(`#C${moduleNo()}_RightList_sm_div_ptattach a[download]`))
        stop('新稿已有附件。請保留原稿，另開空白新稿。');
      const dates = ['TB_pt_rel_date','RelDateHour','RelDateMin','TB_pt_expire','ExpireHour','ExpireMin'].map(byName);
      const start = stamp(...dates), end = stamp(...dates.slice(3));
      if (!start || !end || end <= start) stop('請在校網檢查發佈及下架日期、時分和先後順序。');
      return { form, code, label:label.textContent.trim()||labels[code], title, body, active, inactive, plain, rich, submit, owner, dates, start, end,
        state: [title.value, body.value, active.checked, rich.checked] };
    }
    function same(initial, state, allowFiles = false) {
      try {
        const next = inspect(initial.code, allowFiles);
        // RPage 可重繪或正規化欄位，接續使用目前這份新稿。
        Object.assign(initial,next);
        return true;
      } catch { return false; }
    }
    // 只在正式發布按鈕的單次操作中調整下架日期。排程、身分或原稿異動即停止。
    function setEnd(s, state, value, staged=null) {
      if ((staged && !staged.verify()) || !same(s,state,!!staged) || !value || value<=s.start) return false;
      if (s.end===value) return true;
      const [day,hour,minute]=s.dates.slice(3);
      const option=(el,text)=>[...el.options].filter(o=>!o.disabled && o.text.trim().padStart(2,'0')===text);
      const h=option(hour,value.slice(11,13)), m=option(minute,value.slice(14,16));
      if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value) || !h.length || !m.length ||
          [day,hour,minute].some(n=>n.disabled || !visible(n)) || day.readOnly) return false;

      day.value=value.slice(0,10);
      hour.selectedIndex=h[0].index;
      minute.selectedIndex=m[0].index;
      for (const el of [day,hour,minute]) {
        if (!el.isConnected || !s.active.checked || s.inactive.checked) return false;
        for (const kind of ['input','change']) el.dispatchEvent(new Event(kind,{bubbles:true}));
      }
      const after=inspect(s.code,!!staged);
      if(after.end!==value)return false;
      Object.assign(s,after);
      return (!staged || staged.verify()) && same(s,state,!!staged);
    }
    let pending, opening=false;
    let pageActive = true;
    let filling = false;
    let dismiss;
    function probe(msg) {
      if (filling || !shared.uuid(msg.nonce) || typeof msg.code !== 'string') return fail(outdated);
      let snapshot;
      try { snapshot = inspect(msg.code); } catch (e) { return fail(e.message); }
      if (snapshot.title.value.trim() || snapshot.body.value.trim()) return fail('已經有標題或詳細說明，不會覆寫。請另開空白新稿。');
      const targetId = crypto.randomUUID();
      pending = { nonce: msg.nonce, targetId, snapshot, opened: Date.now() };
      return { ok: true, targetId };
    }
    // 只重讀欄位。已經開啟的新稿不再經過新增入口，待原站裝好編輯器才交接。
    async function readyProbe(msg) {
      let result=probe(msg);
      for(let i=0;i<120 && !result.ok && here() && pageActive;i++){
        if(!/^(請先登入校網公告模組|找不到新增並返回按鈕|新稿欄位|請回到「基本資料|請核對右側|請在校網檢查發佈)/.test(result.message)) break;
        await new Promise(resolve=>setTimeout(resolve,150));
        if(!pageActive || !here())return fail(outdated);
        result=probe(msg);
      }
      return result;
    }
    async function fill(msg) {
      const job = pending;
      if (filling || !job || job.nonce !== msg.nonce || job.targetId !== msg.targetId ||
          job.snapshot.code !== msg.notice?.code) return fail(outdated);
      pending = null;
      filling = true;
      const s = job.snapshot;
      const state = s.state.slice();
      const valid = () => pageActive && same(s, state);
      let attachments;
      const verify = async consume => {
        if (!valid()) return false;
        const reply=await runtime.sendMessage({
          type:'NTPC_VERIFY',nonce:job.nonce,targetId:job.targetId,consume,
        });
        if(reply?.ok!==true || !valid())return false;
        if(consume)attachments=reply.attachments;
        return true;
      };
      const progress = [];
      const partial = () => fail((progress.length ? '已處理' + progress.join('、') + '，請核對標題、內文及狀態。' : '') +
        '試填停止，尚未提交。請先檢查校網新稿。');
      try {
        const prepared = shared.prepare(msg.notice,labels);
        if (!prepared.ok) return prepared;
        const html = msg.notice.mode === 'html';
        const heading=shared.rpageTitle(prepared.title || msg.notice.title);
        const shortened=heading===msg.notice.title?'':'已縮短標題，請核對。';
        const writes = [[s.title, heading, '標題'], [s.body, prepared.value, '詳細說明']];
        if (writes.some(([el, v]) => el.maxLength >= 0 && v.length > el.maxLength)) return fail('超過後台欄位長度，請縮短公告後再試。');
        if (!await verify(false)) return fail(outdated);
        if(s.title.value.trim() || s.body.value.trim())return fail('已經有標題或詳細說明，保留原稿。');
        if (!s.active.checked) s.active.click();
        state[2] = true;
        if (!valid()) return partial();
        progress.push('有效狀態');
        if (s.rich.checked !== html) (html ? s.rich : s.plain).click();
        state[3] = html;
        if (!valid()) return partial();
        for (const [i, [, value, label]] of writes.entries()) {
          if (!valid()) return partial();
          const el=i?s.body:s.title;
          if(el.value)return partial();
          el.value = value;
          state[i] = value;
          progress.push(label);
          for (const name of ['input', 'change']) {
            (i?s.body:s.title).dispatchEvent(new Event(name, { bubbles: true }));
            if (!valid()) return partial();
          }
        }
        // 等校網自己的欄位事件處理完，再核對模式、狀態、分類、對象和排程。
        await new Promise(resolve => setTimeout(resolve, 100));
        if (!await verify(true)) return partial();
        dismiss?.();
        const files=globalThis.GW_NOTICE_FILES;
        const incoming=attachments ? files.unpack(attachments) : {files:[],issue:''};
        // 遺漏的附件另行提示。已通過核對的檔案先放進未公開稿，缺件以文字提醒。
        if(incoming.files.length && files.review(incoming.files).ok){
          // 切換附件頁籤時基本資料會隱藏，回到原頁後再做完整比對。
          const draft=()=>pageActive && here() &&
            s.form.isConnected;
          const result=await files.prepareSlots(s.form,incoming.files.length,draft,true);
          if(!valid())return partial();
          incoming.prepared=result.ok;
          if(!result.ok)incoming.problem=result.message;
        }
        incoming.readWarning=shared.readWarnings[msg.warning]||'';
        incoming.issued=msg.issued||'';
        const review = showNoticeReview(s, state, same, () => { dismiss = null; },setEnd,msg.notice,incoming,inspect,here);
        dismiss = review.dispose;
        return { ok: true, message: '「' + s.label + '」已試填並核對，預設「有效」。'+shortened+review.summary+'尚未儲存、上傳或發布，請切至校網檢查。' };
      } catch { return partial(); }
      finally { filling = false; }
    }
    function onMessage(msg, sender, reply) {
      if(msg?.type==='NTPC_RPAGE_STATUS' && pageActive && here() && shared.background(sender)){
        // 只回答是否需保留舊稿。不得點擊、改寫表單或交回任何欄位內容。
        const state={occupied:!!document.querySelector(`#C${moduleNo()}_RightList_FullForm,#TB_pt_name,#gw-ntpc-notice-review`)};
        if(loginVisible())state.loginRequired=true;
        const form=one(document,`form#C${moduleNo()}_RightList_FullForm`);
        if(form && !document.querySelector('#gw-ntpc-notice-review') &&
           one(form,'input[type=text]#TB_pt_name')?.value==='' && one(form,'textarea[name=TB_pt_detail]') &&
           !all(form,'textarea,input[type=text]#TB_pt_part,input[type=text]#TB_pt_url,input[type=text][name=TB_pt_mod_date]').some(el=>el.value) &&
           !all(form,'input[type=file]').some(el=>el.files?.length) && !form.querySelector(`#C${moduleNo()}_RightList_sm_div_ptattach a[download]`))
          state.blank=true;
        reply(state);
        return false;
      }
      if (!pageActive || !here() || !shared.background(sender) || !['NTPC_PROBE','NTPC_FILL'].includes(msg?.type)) {
        reply(fail('此訊息無法套用於校網新稿。'));
        return false;
      }
      if (opening) { reply(fail(outdated)); return false; }
      if (msg.type === 'NTPC_PROBE') {
        const custom=Object.hasOwn(msg,'label');
        const next=custom?{[msg.code]:msg.label}:shared.categories;
        if (!shared.uuid(msg.nonce) || typeof msg.code!=='string' || !/^\d+$/.test(msg.code) ||
            typeof next[msg.code]!=='string' || !next[msg.code].trim() ||
            (!custom && home!==globalThis.GW_EDITION.defaultCreateUrl) ||
            filling) { reply(fail(outdated)); return false; }
        labels=next;
        const create=globalThis.GW_RPAGE_CREATE;
        const hasDraft=()=>document.querySelector(`#C${moduleNo()}_RightList_FullForm,#TB_pt_name,#gw-ntpc-notice-review`);
        const homeOnly=document.querySelector('#maintbul > #T0.active') ||
          (!document.querySelector(`#C${moduleNo()}_RightList_ListDiv`) &&
           document.querySelector(`#mainmenu_2_mobilercgptmt,#mainmenu_1_mo,#maintbul,#T0,#T${moduleNo()},#homePage_ListDiv`));
        if (!hasDraft() && (msg.waitForModule===true || homeOnly) && create) {
          opening=true;
          pending=null;
          (async()=>{
            let entered='', nextCheck=5;
            const current=async kind=>pageActive && here() && (await runtime.sendMessage({
              type:'NTPC_NEW_DRAFT', nonce:msg.nonce, code:msg.code,
              ...(kind==='menu'?{enterModule:true}:kind==='tab'?{enterTab:true}:{})
            }))?.ok===true && pageActive && here();
            for(let n=0;n<120 && pageActive && here();n++) {
              if(hasDraft())return readyProbe(msg);
              if(loginVisible())return {...fail(outdated),loginRequired:true};
              if(document.querySelector(`#C${moduleNo()}_LeftList_ListDiv a`) && document.querySelector(`#C${moduleNo()}_RightList_ListDiv a`) && create.tabReady(document)) {
                const r=await create.open(document,msg.code,current,labels);
                return r?.ok && pageActive && here()?readyProbe(msg):fail(r?.message||outdated);
              }
              // 先讓網站自行載入。左欄只點一次，若它只建立頁籤而未切換，再核對一次 公告頁籤。
              const restoring=!entered && n<12 && document.querySelector('#maintbul') && !document.querySelector(`#T${moduleNo()}`);
              const onHome=document.querySelector('#maintbul > #T0.active');
              if(n>=nextCheck && !restoring && entered!=='tab' && (onHome || !document.querySelector(`#C${moduleNo()}_RightList_ListDiv`)) && create.enterModule){
                const step=await create.enterModule(document,current,entered==='menu');
                if(!step && (!document.querySelector(`#C${moduleNo()}_RightList_ListDiv`) || !create.tabReady(document)))
                  return fail('登入後未找到唯一公告模組入口，請先開啟公告模組。');
                if(step==='menu' || step==='tab'){entered=step;nextCheck=n+3;}
              }
              await new Promise(resolve=>setTimeout(resolve,150));
            }
            return fail('請登入校網並開啟公告模組，再試填一次。');
          })().then(r=>{opening=false;reply(r);},()=>{opening=false;reply(fail(outdated));});
          return true;
        }
        if (msg.waitForModule && hasDraft()) {
          opening=true;
          readyProbe(msg).then(reply,()=>reply(fail(outdated))).finally(()=>{opening=false;});
          return true;
        }
        if (!create || document.querySelector(`#C${moduleNo()}_RightList_FullForm`) ||
            !document.querySelector(`#C${moduleNo()}_LeftList_ListDiv`) || !document.querySelector(`#C${moduleNo()}_RightList_ListDiv`)) {
          reply(probe(msg)); return false;
        }
        pending=null;
        opening=true;
        const current=async()=>pageActive && here() && (await runtime.sendMessage({
          type:'NTPC_NEW_DRAFT', nonce:msg.nonce, code:msg.code
        }))?.ok===true && pageActive && here();
        create.open(document,msg.code,current,labels).then(async result=>{
          const answer=result?.ok && pageActive && here() ? await readyProbe(msg) : fail(result?.message || outdated);
          opening=false;reply(answer);
        },()=>{opening=false;reply(fail(outdated));});
        return true;
      }
      fill(msg).then(reply, () => reply(fail(outdated)));
      return true;
    }
    const leave=()=>{pageActive=false;pending=null;dismiss?.();};
    const enter=()=>{pageActive=true;};
    runtime.onMessage.addListener(onMessage);
    window.addEventListener('pagehide',leave);
    window.addEventListener('pageshow',enter);
    // 閒置後台的空白欄位不阻擋更新，保留正在試填和有內容的公告。
    const busy=()=>!!(!pageActive || opening || filling || pending || dismiss ||
      document.getElementById('gw-ntpc-notice-review') ||
      [...document.querySelectorAll('input[type=file]')].some(el=>el.files?.length) ||
      [...document.querySelectorAll('input#TB_pt_name:not([type=password]),textarea[name=TB_pt_detail],textarea#TB_pt_detail')].some(el=>el.value.length) ||
      [...document.querySelectorAll(`#C${moduleNo()}_RightList_FullForm [contenteditable=true]`)].some(el=>el.textContent.trim() || el.querySelector('img,video')));
    const updateReason=()=>{
      if(opening || filling || pending)return '校網正在開啟公告模組或帶入公文，請等試填完成。';
      if(dismiss || document.getElementById('gw-ntpc-notice-review'))return '校網有尚未結束的試填稿，請先保留內容並結束試填。';
      return '';
    };
    globalThis.GW_NTPC_UPDATE_REASON=updateReason;
    globalThis.GW_NTPC_UPDATE_BUSY=busy;
    globalThis.GW_NTPC_UPDATE_CLEANUP=(manual=false)=>{
      if(manual?updateReason():busy())return false;
      pageActive=false;
      window.removeEventListener('pagehide',leave);
      window.removeEventListener('pageshow',enter);
      try{runtime.onMessage.removeListener(onMessage);}catch{/* 舊版連線已失效 */}
      window.__gongwenPanel=false;
      return true;
    };
    window.__gongwenPanel = true;
  }

  // 選檔器在擴充功能的封閉 shadow root 中，且在校網 form 之外。
  // 試填預選有效，不提交。使用者可按校網新增或小幫手正式發布。
  function showNoticeReview(s, state, same, onClose, setEnd, notice, incoming, inspect, here) {
    const shared = globalThis.GW_NOTICE;
    const files = globalThis.GW_NOTICE_FILES;
    const config = globalThis.GW_EDITION.announcement;
    const host = document.createElement('div');
    host.id = 'gw-ntpc-notice-review';
    const root = host.attachShadow({ mode: 'closed' });
    const add = (parent, tag, text = '') => {
      const el = document.createElement(tag);
      if (tag === 'button') el.type = 'button';
      el.textContent = text;
      parent.append(el);
      return el;
    };
    add(root, 'style', `
      :host { all:initial; position:fixed; z-index:2147483646; right:14px; bottom:14px;
        width:min(380px,calc(100vw - 28px)); color:#143c34; font:15px/1.55 "Microsoft JhengHei",sans-serif; }
      aside { max-height:80vh; overflow:auto; overscroll-behavior:contain; border-radius:14px;
        border:1px solid #aec9c1; background:#fff; box-shadow:0 8px 40px #123f3938; overflow-wrap:anywhere; }
      header {display:flex; align-items:center; justify-content:space-between; gap:6px;
        padding:10px 14px; color:white; background:#114d43; }
      section {padding:12px 16px;} p {margin:4px 0 9px;} label {display:block; margin:7px 0;}
      ol {margin:6px 0; padding-left:25px;} button,input {font:inherit; max-width:100%;}
      .order-name {box-sizing:border-box;width:100%;padding:4px 6px;color:#163c35;border:1px solid #86a99f;border-radius:5px;}
      .order-row {margin-bottom:8px;padding:5px 0;border-bottom:1px solid #d5e3df;font-size:14px;}
      .order-row button {padding:3px 6px;margin:4px 3px 0 0;}
      .order-remove {background:white;color:#963f27;}
      button {padding:5px 12px; background:#e6f3ef; color:#104b41; border:1px solid #bdd7cf; border-radius:7px; cursor:pointer;}
      button:disabled {cursor:default; background:#e9edeb; color:#4b635c;}
      .tip {font-size:14px; color:#4a645e;} [role=status] {color:#784414; background:#fff6da; padding:10px; border-radius:7px;}
      :focus-visible {outline:3px solid #d68728; outline-offset:2px;}
    `);
    const panel = add(root, 'aside');
    panel.setAttribute('aria-label', '公告試填核對');
    const header = add(panel, 'header');
    add(header, 'strong', '已試填 · 有效，尚未發布');
    const hide = add(header, 'button', '收合');
    const close = add(header, 'button', '關閉');
    const detail = add(panel, 'section');
    const bodyHint=add(detail,'p');
    const remind=body=>{bodyHint.textContent=shared.bodyReminder(body);bodyHint.hidden=!bodyHint.textContent;};
    remind(notice.body);
    bodyHint.style.cssText='background:#fff1d4;color:#753400;padding:10px;font-weight:bold';
    add(detail,'p','可直接按校網「新增」或「新增並返回」，依校網欄位與排程發布。使用下方建議時間請按「正式發布」。');
    add(detail, 'strong', s.label + '　' + state[0]);
    if(incoming.readWarning)add(detail,'p',incoming.readWarning).style.color='#92400e';
    const owner = [s.owner[2]?.value, s.owner[0]?.value].filter(Boolean).join('／');
    add(detail, 'p', '發布身分　' + (owner || '校網尚未顯示發布者'));
    add(detail, 'p', '發佈　' + s.start.replace('T',' '));
    add(detail, 'p', '原訂下架　' + s.end.replace('T',' '));
    const expires=add(add(detail,'label','正式發布時下架時間　'),'input');
    expires.type='datetime-local';
    expires.min=s.start;
    expires.value=s.end;
    const guess=globalThis.GongwenParser?.guessDisableTime?.({
      subject:notice.title, date:incoming.issued,paragraphs:{說明:notice.body.split(/\r?\n/).map(text=>({text}))}
    });
    const suggested=guess?.value?.slice(0,16).replace(' ','T');
    if (suggested && suggested>s.start && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(suggested)) {
      expires.value=suggested;
      if(!guess.warning)add(detail,'p',guess.reason+'，可自行修改。').className='tip';
    }
    if(guess?.warning)add(detail,'p',guess.warning+' 下架時間可自行修改。').style.color='#92400e';
    const restore=add(detail,'button','沿用校網下架時間');
    const imported=incoming.files.length;
    const automatic=new WeakSet(incoming.files), sources=new WeakMap();
    const info=add(detail,'p',imported?'小幫手已備妥 '+imported+' 件，尚未放入校網附件欄。'+(incoming.problem||''):'');
    info.hidden=!imported;
    const reminder=add(detail,'p');
    reminder.className='notice-file-reminder';
    reminder.setAttribute('aria-live','polite');
    reminder.style.cssText='color:#784414;background:#fff6da;padding:8px;border-radius:6px';
    reminder.hidden=true;
    const issue=add(detail,'p',incoming.issue);
    issue.hidden=!incoming.issue;
    issue.style.color='#963f27';
    const fileLabel = add(detail, 'label', imported?'補選本機附件（加入下方清單）':'預計附檔（只在本機核對）');
    const input = add(fileLabel, 'input');
    input.type = 'file';
    input.multiple = true;
    const fileList = add(detail, 'ol');
    const hint = add(detail, 'p', '尚未選擇附件。只選本案可公開的檔案，逐件確認內容與連結。');
    hint.className = 'tip';
    const linkBox=add(detail,'fieldset');
    linkBox.hidden=true;
    linkBox.style.cssText='min-width:0;border:1px solid #bdd7cf;border-radius:7px';
    const linkStatus=add(detail,'p');
    linkStatus.setAttribute('aria-live','polite');
    const clear = add(detail, 'button', '清空待附檔');
    const publish = add(detail, 'button', config.publish.label);
    const note = add(detail, 'p');
    note.setAttribute('role', 'status');
    const available = config.publish.enabled===true && config.publish.requiresExplicitClick===true &&
      config.publish.attach===true && config.publish.submit===true;
    const locked = '尚未儲存或發布。此版本未開放正式發布，所選附件不會上傳。';
    note.textContent = available ? '按「正式發布」會附上所選檔案並提交一次，可能立即公開。請核對身分、內容、排程及附件。' : locked;
    publish.style.cssText='background:#9b361c;color:white;font-weight:bold;border-color:#76210b';
    let selected = [], originals = [], order;
    let spent = false;
    const current = () => host.isConnected && !!globalThis.chrome?.runtime?.id;
    // 網站原生欄與小幫手補選欄分開核對，網站手動換檔時絕不覆蓋。
    let staged=null, mismatch=false;
    const intact=()=>!mismatch && (!staged || staged.verify());
    const sameDraft=()=>intact() && same(s,state,!!staged);
    let localPick=[];
    const equalFiles=(a,b)=>a?.length===b.length && b.every((file,i)=>a[i]===file || (a[i]?.name===file.name && a[i]?.size===file.size));
    const samePick=()=>equalFiles(input.files,localPick) && equalFiles(order?order.files():originals,selected);
    const scheduleOK=()=>expires.value>s.start && expires.validity.valid &&
      Date.parse(expires.value+':00+08:00')>Date.now();
    // 每次從最初試填的文字重建。連結只跟著仍在待附檔清單的來源。
    const linkPrefs=new Map(), originalLinks=new Set(shared.prepare(notice,{[s.code]:s.label}).links.map(shared.urlKey));
    let linkRows=[], linksOk=true;
    const synced=()=>linksOk && !order?.reading() && linkRows.every(({use,name,pref})=>
      use.checked===pref.use && name.value.trim()===pref.label);
    function syncBody(){
      if(spent || !current())return;
      linksOk=false;
      publish.disabled=true;
      if(!sameDraft())return dispose();
      const chosen=linkRows.filter(r=>r.pref.use).map(({link,pref})=>({...link,label:pref.label}));
      const next=shared.includeLinks(notice,chosen,{[s.code]:s.label});
      if(!next.ok || (s.body.maxLength>=0 && next.value.length>s.body.maxLength)){
        linkStatus.textContent=next.message || '超過後台欄位長度，請減少連結。';
        return;
      }
      if(state[1]!==next.value){
        state[1]=s.body.value=next.value;
        for(const type of ['input','change']){
          s.body.dispatchEvent(new Event(type,{bubbles:true}));
          if(!current() || !sameDraft())return dispose();
        }
      }
      linkStatus.textContent=order?.reading()?'正在本機讀取 PDF 連結…':
        linkRows.length?'已在試填內文加入 '+chosen.length+' 個附件連結。':'';
      linksOk=true;
      update();
    }
    function showLinks(){
      if(linkBox.disabled){
        linkRows=[];linkBox.replaceChildren();linkBox.hidden=true;
        linkStatus.textContent='已保留你編輯的內文。';
        linksOk=true;update();return;
      }
      const hadLinks=linkRows.length;
      linkRows=[];
      linkBox.replaceChildren();
      const seen=new Set(originalLinks);
      for(const link of order?.links()||[]){
        const key=shared.urlKey(link.url);
        if(seen.has(key))continue;
        seen.add(key);
        if(!linkRows.length)add(linkBox,'legend','附件中的連結');
        const pref=linkPrefs.get(key)||{use:true,label:link.label};
        linkPrefs.set(key,pref);
        const row=add(linkBox,'label');
        const use=add(row,'input');
        use.type='checkbox';use.className='notice-link-use';use.checked=pref.use;
        row.append(' 加入內文 · '+link.from);
        const name=add(linkBox,'input');
        name.type='text';name.maxLength=60;name.className='order-name notice-link-label';
        name.setAttribute('aria-label','連結文字 '+link.url);
        name.placeholder='自動命名，可修改';name.value=pref.label;
        add(linkBox,'p',link.url).className='tip';
        linkRows.push({link,pref,use,name});
        const change=e=>{
          e.stopPropagation();
          if(!e.isTrusted || spent || !linkBox.contains(use))return;
          pref.use=use.checked;pref.label=name.value.trim();
          syncBody();
        };
        use.addEventListener('change',change);
        name.addEventListener('input',change);
        name.addEventListener('change',change);
      }
      linkBox.hidden=!linkRows.length;
      if(hadLinks || linkRows.length || !linksOk)syncBody();
      else linkStatus.textContent=order?.reading()?'正在本機讀取 PDF 連結…':'';
    }
    const ready = () => available && synced() && current() && !spent && intact() && samePick() && files.review(selected).ok && scheduleOK();
    const update = () => { publish.disabled = !ready(); };
    expires.addEventListener('input',update);
    restore.addEventListener('click',()=>{ if(!spent){ expires.value=s.end; update(); } });
    const changedOrder = picked => {
      if (spent) return;
      selected=picked;
      const result=files.review(selected);
      reminder.textContent=files.reviewReminder(selected,sources);
      reminder.hidden=!reminder.textContent;
      if(incoming.prepared && !mismatch){
        if(!current() || !sameDraft())mismatch=true;
        else {
          // 改名、重排與移除只同步小幫手原先寫入的欄。補選超過空欄時由正式發布準備新欄。
          const enough=s.form.querySelectorAll('input[type=file][name^="ptaFile_"]').length>=selected.length;
          const stageNow=result.ok && enough;
          const next=files.stage(s.form,stageNow?selected:[],current,staged);
          if(next.ok)staged=stageNow && selected.length?next:null;
          else mismatch=true;
        }
        if(mismatch){
          note.textContent='校網附件欄已變更，已停止同步與發布。請核對網站上的檔案。';
          publish.disabled=true;
          return;
        }
        info.hidden=!staged;
        info.textContent=staged?'校網附件欄已帶入 '+selected.length+' 件，尚未上傳。':'';
      }
      showLinks();
      const odf=result.ok?files.odfWarnings(selected):[];
      hint.style.color=odf.length?'#963f27':'';
      hint.textContent=[...odf,staged?'':('待附 '+selected.length+' 件。'),result.message,...result.warnings].filter(Boolean).join(' ');
      update();
    };
    const choose = picked => {
      order?.destroy();
      order=null;
      const used=new Set();
      picked=picked.map(file=>{
        let name=file.name, index=1;
        const dot=name.lastIndexOf('.'), stem=dot>0?name.slice(0,dot):name, ext=name.slice(stem.length);
        while(used.has(name.toLowerCase()))name=stem+' ('+(index++)+')'+ext;
        used.add(name.toLowerCase());
        if(name===file.name)return file;
        const copy=new File([file],name,{type:file.type,lastModified:file.lastModified});
        if(automatic.has(file))automatic.add(copy);
        sources.set(copy,sources.get(file)||file);
        return copy;
      });
      originals=picked;
      fileList.replaceChildren();
      if (picked.length && globalThis.GW_NTPC_ATTACHMENT_ORDER) {
        order=globalThis.GW_NTPC_ATTACHMENT_ORDER.mount(fileList,picked,changedOrder,{...notice,automatic,sources,namedBySpeed:true,canChange:()=>!spent && current(),
          onScan:()=>{if(!spent && current()){showLinks();update();}}});
      } else {
        for (const file of picked) add(fileList, 'li', file.name + '　' + file.size.toLocaleString() + ' 位元組');
      }
      changedOrder(order?order.files():picked.slice());
    };
    hide.addEventListener('click', () => {
      detail.hidden = !detail.hidden;
      hide.textContent = detail.hidden ? '展開' : '收合';
      hide.setAttribute('aria-expanded', String(!detail.hidden));
    });
    input.addEventListener('change', e => {
      e.stopPropagation();
      if (e.isTrusted && !spent) {
        localPick=[...input.files];
        if(localPick.length)issue.hidden=true;
        // 補選檔案時不再替使用者已核對、還原或改過的檔案重新命名。
        if(imported)for(const file of selected)automatic.delete(file);
        choose(imported?[...selected,...localPick]:localPick);
      }
    });
    clear.addEventListener('click', () => { if (!spent) {
      input.value='';localPick=[];issue.hidden=info.hidden=true;choose([]);
    } });
    panel.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter' && e.target.tagName!=='BUTTON') e.preventDefault(); });
    panel.addEventListener('click', e => e.stopPropagation());
    // 原站也可直接新增。只看這張表單實際附上的檔案，關閉浮窗後仍有效。
    let publishing=false;
    const confirmNative=event=>{
      if(publishing || !event.target.matches('.commbutton input#AddReturn[name=QuickAdd], .commbutton input#addContinue[name=addContinue]'))return;
      const form=event.currentTarget;
      if(!form.querySelector('#pt_acti1:checked'))return;
      const attached=[...form.querySelectorAll('input[type=file][name^=ptaFile_]')].flatMap(input=>Array.from(input.files));
      if(!files.confirmPublic(attached,sources)){
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    function bindGuard(){
    const previousGuard=nativePublishGuards.get(s.form);
    if(previousGuard)s.form.removeEventListener('click',previousGuard,true);
    nativePublishGuards.set(s.form,confirmNative);
    s.form.addEventListener('click',confirmNative,true);
    }
    bindGuard();
    publish.addEventListener('click', async event => {
      if (!event.isTrusted || spent || publish.hidden || detail.hidden) return;
      const canSubmit=()=>s.submit.form===s.form && !s.submit.matches(':disabled') &&
        !s.submit.closest('[inert],[aria-disabled=true],.disabled');
      if (!ready() || !sameDraft() || !canSubmit()) {
        update();
        note.textContent = available ? '已停止。請核對新稿、排程及附件，確認校網沒有另外選檔。' : locked;
        return;
      }
      if(!files.confirmPublic(selected,sources)){
        note.textContent='已取消發布，草稿及附件已保留。';
        return;
      }
      spent = true;
      const requestedEnd=expires.value;
      fileList.inert=true;
      linkBox.disabled=true;
      for (const control of [publish, input, clear, expires, restore]) control.disabled = true;
      const valid=()=>current() && expires.value===requestedEnd && scheduleOK();
      const ok = () => valid() && same(s, state, true);
      let attempted = false;
      try {
        note.textContent='正在核對本稿、下架時間與附件欄。尚未提交。';
        if(selected.length && !staged) {
          const prepared=await files.prepareSlots(s.form,selected.length,valid);
          if (!prepared.ok) {
            // 準備空欄未碰到任何檔案或排程。只在仍為同一份新稿時允許本人再按。
            if (valid() && same(s,state) && canSubmit() && s.active.checked) {
              spent=false;
              fileList.inert=false;
              linkBox.disabled=false;
              for (const control of [input,clear,expires,restore]) control.disabled=false;
              update();
            }
            note.textContent=prepared.message+' 已停止，未提交。'+(spent?'請至校網檢查原稿。':'核對空欄後可再按正式發布。');
            return;
          }
        }
        if (!valid() || !setEnd(s,state,requestedEnd,staged) || !valid()) throw new Error();
        const attached = staged || await files.attach(s.form, selected, ok);
        if (!attached.ok) { note.textContent = attached.message + '　已停止，請人工核對。'; return; }
        if (!ok() || !attached.verify() || !canSubmit()) throw new Error();
        order?.lock();
        attempted = true;
        publishing=true;
        try{s.submit.click();}finally{publishing=false;}
        note.textContent = '已按一次「新增並返回」。'+
          (Date.parse(s.start+':00+08:00')>Date.now()?'設定為未來發佈，請核對排程。':'請核對前臺是否公開。')+
          '提交結果待查，勿重送。';
      } catch {
        note.textContent = attempted ? '提交結果待確認，請查校網清單，不要重送。' :
          s.active.checked ? '狀態有效，尚未提交，請先檢查校網狀態與附件。' : '已停止，請核對狀態與附件，未按提交。';
      } finally {
        if(!attempted && current()){
          spent=false;
          fileList.inert=false;
          linkBox.disabled=false;
          for (const control of [input,clear,expires,restore]) control.disabled=false;
          update();
        }
      }
    });
    function dispose() {
      observer.disconnect();
      s.form.removeEventListener('input', changed);
      s.form.removeEventListener('change', changed);
      order?.destroy();
      selected = originals = localPick = [];
      input.value = '';
      host.remove();
      onClose();
    }
    // RPage 重繪欄位或使用者編輯標題及內文時，沿用目前新稿。
    function changed() {
      if(!current())return dispose();
      if(!s.form.isConnected){
        if(spent)return dispose();
        let next;
        try{next=inspect(s.code,true);}catch{
          if(!here() || !document.querySelector('form[id$="_RightList_FullForm"]'))return dispose();
          return;
        }
        if(!next.title.value.trim() && !next.body.value.trim())return dispose();
        Object.assign(s,next);
        s.form.addEventListener('input',changed);
        s.form.addEventListener('change',changed);
        bindGuard();
        if(staged && !staged.verify() && ![...s.form.querySelectorAll('input[type=file]')].some(el=>el.files.length)){
          staged=null;
          changedOrder(selected);
        }
        update();
      }
      if(spent)return;
      if(!s.title.isConnected || !s.body.isConnected || !s.active.isConnected){
        try{Object.assign(s,inspect(s.code,true));}catch{return;}
      }
      state[2]=s.active.checked;
      if(s.title.value!==state[0] || s.body.value!==state[1]){
        if(s.body.value!==state[1]){linkBox.disabled=true;showLinks();}
        state[0]=s.title.value;
        state[1]=s.body.value;
        remind(state[1]);
      }
      state[3]=s.rich.checked;
    }
    const observer = new MutationObserver(changed);
    close.addEventListener('click', dispose);
    document.body.append(host);
    s.form.addEventListener('input', changed);
    s.form.addEventListener('change', changed);
    observer.observe(document.body, { childList: true, subtree: true });
    if(imported)choose(incoming.files);
    incoming.files=[];
    update();
    const summary=(staged && intact()?'校網附件欄已帶入 '+imported+' 件。':
      imported?'小幫手有 '+imported+' 件，校網附件欄未確認。'+(incoming.problem||''):'')+incoming.issue;
    return {dispose,summary};
  }

  const pageType = (new URLSearchParams(location.search).get('type') || '').toLowerCase();
  // XOOPS 校網模組的「行事曆」等頁面也共用 op=school_content_create（只差在 type=calendar）；非公告頁不啟動也不覆蓋記憶網址
  if (pageType && pageType !== 'news') return;
  const form = document.getElementById('myForm');
  if (!form || !document.getElementById('content_title')) return;
  window.__gongwenPanel = true;

  const P = globalThis.GongwenParser;
  const pdfjsLib = globalThis.pdfjsLib;

  // ---------- 設定（記住上次選的發布者、是否附公文本文） ----------
  const hasChromeStorage = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
  const settings = {
    async get() {
      // uid 空白＝預設「我的設定」裡填的職稱（找不到才用校網頁面預設）；選過別人後記住
      const def = { uid: '', attachMain: false, includeSubject: false, saveCopy: true, gwConfig: null };
      try {
        if (hasChromeStorage) return Object.assign(def, await chrome.storage.local.get(Object.keys(def)));
        return Object.assign(def, JSON.parse(localStorage.getItem('gongwen-settings') || '{}'));
      } catch (e) { return def; }
    },
    async set(obj) {
      try {
        if (hasChromeStorage) return await chrome.storage.local.set(obj);
        const cur = JSON.parse(localStorage.getItem('gongwen-settings') || '{}');
        localStorage.setItem('gongwen-settings', JSON.stringify(Object.assign(cur, obj)));
      } catch (e) { /* ignore */ }
    },
  };

  // ---------- 讀取校網表單上的選項 ----------
  const labelOf = (el) => (el.closest('label') ? el.closest('label').innerText : (el.parentElement ? el.parentElement.innerText : '')).trim();
  // 非網站總管理員（一般教師／組長）登入 XOOPS 時，form.uid 可能是 <input type="hidden"> 而非 <select>，沒有 .options
  const uidSelect = form.uid && form.uid.options ? form.uid : null;
  const pageUids = [...(uidSelect ? uidSelect.options : [])].map((o) => ({ value: o.value, text: o.text }));
  const pageTags = [...form.querySelectorAll('input[name="tags[]"]')].map((el) => ({ value: el.value, text: labelOf(el), el }));

  // ---------- 介面 ----------
  const host = document.createElement('div');
  host.id = 'gongwen-autofill-host';
  document.body.appendChild(host);
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
  <style>
    :host { all: initial; }
    * { box-sizing: border-box; font-family: "Microsoft JhengHei", "PingFang TC", "Noto Sans TC", sans-serif; }
    .launcher { position: fixed; right: 20px; bottom: 20px; z-index: 2147483000; border: 0; cursor: pointer;
      background: #2f6f3e; color: #fff; font-size: 16px; font-weight: 700; padding: 12px 18px; border-radius: 999px;
      box-shadow: 0 6px 20px rgba(0,0,0,.25); letter-spacing: .05em; }
    .launcher:hover { background: #255a32; }
    .drawer { position: fixed; top: 0; right: 0; height: 100vh; width: min(520px, 100vw); z-index: 2147483001;
      background: #fbfaf6; color: #222; box-shadow: -8px 0 30px rgba(0,0,0,.25); display: none; flex-direction: column; }
    .drawer.open { display: flex; }
    header { background: #2f6f3e; color: #fff; padding: 14px 18px; display: flex; align-items: center; gap: 10px; }
    header h2 { margin: 0; font-size: 18px; flex: 1; }
    header .ver-pill { font-size: 11.5px; background: rgba(255,255,255,.18); border: 1px solid rgba(255,255,255,.42); border-radius: 999px; padding: 1px 8px; opacity: .95; }
    header button { background: transparent; border: 1px solid rgba(255,255,255,.6); color: #fff; border-radius: 6px; padding: 4px 10px; cursor: pointer; font-size: 14px; }
    .body { padding: 16px 18px 24px; overflow-y: auto; flex: 1; font-size: 15px; line-height: 1.6; }
    .drop { border: 2px dashed #8aa98f; border-radius: 12px; padding: 22px 14px; text-align: center; background: #fff; cursor: pointer; transition: .15s; }
    .drop.over { background: #eef6ef; border-color: #2f6f3e; }
    .drop b { color: #2f6f3e; font-size: 17px; }
    .drop small { display: block; color: #666; margin-top: 6px; }
    .pro-tip { margin: 10px 0 0; padding: 9px 12px; border-radius: 8px; background: #eef6ef; border-left: 4px solid #2f6f3e; color: #1f4d2c; font-size: 13px; line-height: 1.55; }
    .status { margin: 12px 0; padding: 10px 12px; border-radius: 8px; display: none; white-space: pre-wrap; }
    .status.show { display: block; }
    .status.info { background: #eef3fb; color: #1f4f8f; }
    .status.ok { background: #eaf6ec; color: #22622f; }
    .status.err { background: #fdecea; color: #a12a1f; }
    .result { display: none; }
    .result.show { display: block; }
    label.f { display: block; font-weight: 700; margin: 14px 0 4px; color: #333; }
    input[type=text], select { width: 100%; padding: 8px 10px; border: 1px solid #c9c9c0; border-radius: 6px; font-size: 15px; background: #fff; }
    .meta { font-size: 13px; color: #555; background: #f1efe6; border-radius: 8px; padding: 8px 10px; }
    .hint { font-size: 12.5px; color: #777; margin-top: 3px; }
    .row { display: flex; gap: 8px; align-items: center; margin: 6px 0; }
    .row input[type=text] { flex: 1; }
    .row .size { font-size: 12px; color: #777; white-space: nowrap; }
    .ord-btn { border: 1px solid #cbd5e1; background: #fff; color: #334155; border-radius: 5px; padding: 1px 6px; font-size: 12px; cursor: pointer; line-height: 1.4; }
    .ord-btn:hover:not(:disabled) { background: #e2e8f0; }
    .ord-btn:disabled { opacity: .35; cursor: default; }
    .url { font-size: 11.5px; color: #888; word-break: break-all; margin: -2px 0 6px 26px; }
    .opt { display: flex; gap: 8px; align-items: center; margin: 6px 0; font-size: 14px; }
    .preview { background: #fff; border: 1px solid #ddd; border-radius: 8px; padding: 10px 14px; font-size: 14px; max-height: 340px; overflow: auto; }
    .preview p { margin: .4em 0; }
    .preview-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 14px 0 4px; }
    .preview-head label.f { margin: 0; }
    .copy-btn { border: 1px solid #2f6f3e; background: #fff; color: #2f6f3e; border-radius: 999px; padding: 3px 11px; font-size: 12.5px; font-weight: 700; cursor: pointer; }
    .copy-btn:hover { background: #eaf6ec; }
    .preview ul, .preview ol { margin: .2em 0 .4em; padding-left: 1.4em; }
    .preview .list-unstyled { list-style: none; padding-left: 0; }
    .preview .ps-3 { padding-left: 1rem; }
    .preview .mb-3 { margin-bottom: 1rem; }
    .preview a { color: #1a5bb5; }
    .actions { position: sticky; bottom: -24px; background: #fbfaf6; padding: 14px 0 6px; margin-top: 16px; display: flex; gap: 10px; }
    .primary { flex: 1; background: #c0392b; color: #fff; border: 0; border-radius: 8px; padding: 12px; font-size: 17px; font-weight: 700; cursor: pointer; }
    .primary:hover { background: #a93226; }
    .ghost { background: #fff; border: 1px solid #bbb; border-radius: 8px; padding: 12px 14px; cursor: pointer; font-size: 15px; }
    .warn { color: #a15c00; font-size: 13px; }
    .att-tip { margin: 4px 0 6px 26px; padding: 6px 10px; border-radius: 6px; border-left: 3px solid #60a5fa; background: #f1f5f9; color: #334155; font-size: 12.5px; line-height: 1.5; }
    .chip-row { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; margin: 5px 0 2px; }
    .chip { border: 1px solid #93c5fd; background: #fff; color: #1e40af; border-radius: 999px; padding: 2px 9px; font-size: 12px; font-weight: 600; cursor: pointer; }
    .chip:hover { background: #dbeafe; border-color: #3b82f6; }
    .replace-row { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; margin: 2px 0 8px 26px; }
    .replace-btn { border: 1px solid #8a4b08; background: #fff8ee; color: #8a4b08; border-radius: 6px; padding: 3px 10px; font-size: 12.5px; font-weight: 700; cursor: pointer; }
    .replace-btn:hover { background: #fbe9d0; }
    .a11y { margin-top: 8px; padding: 8px 10px; border-radius: 8px; font-size: 13.5px; white-space: pre-wrap; }
    .a11y.good { background: #eaf6ec; color: #22622f; }
    .a11y.bad { background: #fff4e0; color: #8a4b00; }
    @media (max-width: 600px) { .launcher { right: 12px; bottom: 12px; font-size: 15px; } }
  </style>
  <button class="launcher" id="launcher" title="把公文 PDF 轉成校網公告">📄 公文自動填入</button>
  <section class="drawer" id="drawer" aria-label="公文自動填入">
    <header><h2>📄 公文 → 校網公告</h2><span class="ver-pill" id="verPill" hidden></span><button id="close">關閉</button></header>
    <div class="body">
      <div class="drop" id="drop" tabindex="0">
        <b>把公文 PDF 和附件拖到這裡</b>
        <small>或點這裡選檔（可一次多選）<br>公文本文：檔名結尾 _print.pdf｜附件：_ATTACH1、_ATTACH2…</small>
        <input type="file" id="file" multiple hidden>
      </div>
      <div class="pro-tip">💡 <b>更快的做法：</b>在桃園市公文系統點每列文號底下的「<b>📤 送校網</b>」，不用手動下載 PDF，本文與附件會整包自動帶到這裡！</div>
      <div class="status" id="status"></div>
      <div class="result" id="result">
        <div class="meta" id="meta"></div>
        <label class="f" for="title">公告標題</label>
        <input type="text" id="title">
        <div class="hint">已自動去掉「檢送…」「…請查照」等公文用語，可自行修改</div>
        <label class="f" for="uid">發布者</label>
        <select id="uid"></select>
        <label class="f" for="tag">標籤</label>
        <select id="tag"></select>
        <label class="f" for="disable">下架時間</label>
        <input type="text" id="disable" placeholder="YYYY-MM-DD HH:MM:SS">
        <div class="hint" id="disableReason"></div>
        <label class="f">相關附檔（勾選的才會上傳，檔名可改）</label>
        <div id="files"></div>
        <label class="f" id="linksLabel">附件裡找到的連結（會加在內文最後）</label>
        <div id="links"></div>
        <label class="f">內文選項</label>
        <label class="opt"><input type="checkbox" id="includeSubject"> 內文開頭加上公文「主旨」</label>
        <label class="opt"><input type="checkbox" id="saveCopy"> 從公文系統「📤 送校網」時，同時存一份到「下載／公文」資料夾</label>
        <div class="preview-head">
          <label class="f">內文預覽</label>
          <span style="display:inline-flex;gap:6px;">
            <button type="button" class="copy-btn" id="copyRawHtml" title="複製無障礙 HTML 原始碼，若貼上編輯器格式跑掉可切「原始碼」直接貼">〈/〉複製原始碼</button>
            <button type="button" class="copy-btn" id="copyHtml" title="複製整理好的無障礙內文，可貼到其他編輯器或舊公告">📋 複製內文</button>
          </span>
        </div>
        <div class="preview" id="preview"></div>
        <div class="a11y" id="a11y" role="status"></div>
        <div class="actions">
          <button class="ghost" id="reset">重新選檔</button>
          <button class="primary" id="fill">填入校網表單</button>
        </div>
        <div class="hint">按下後只會「填好表單」，不會自動送出。請檢查畫面後，自己按頁面下方的「儲存」。</div>
      </div>
    </div>
  </section>`;

  const $ = (id) => root.getElementById(id);
  try {
    const ver = chrome.runtime && chrome.runtime.getManifest && chrome.runtime.getManifest().version;
    if (ver) { const vp = $('verPill'); if (vp) { vp.textContent = 'v' + ver; vp.hidden = false; } }
  } catch (e) { /* ignore */ }
  const ui = {
    launcher: $('launcher'), drawer: $('drawer'), close: $('close'), drop: $('drop'), file: $('file'),
    status: $('status'), result: $('result'), meta: $('meta'), title: $('title'), uid: $('uid'), tag: $('tag'),
    disable: $('disable'), disableReason: $('disableReason'), files: $('files'), links: $('links'),
    linksLabel: $('linksLabel'), includeSubject: $('includeSubject'), saveCopy: $('saveCopy'), preview: $('preview'), a11y: $('a11y'), fill: $('fill'), reset: $('reset'),
  };
  settings.get().then((cfg) => { ui.saveCopy.checked = cfg.saveCopy !== false; });
  ui.saveCopy.addEventListener('change', () => settings.set({ saveCopy: ui.saveCopy.checked }));

  for (const o of pageUids) ui.uid.add(new Option(o.text, o.value));
  if (!pageUids.length) {
    const uidLabel = root.querySelector('label[for="uid"]');
    if (uidLabel) uidLabel.style.display = 'none';
    ui.uid.style.display = 'none';
  }
  for (const t of pageTags) ui.tag.add(new Option(t.text, t.text));
  ui.tag.add(new Option('（不設標籤）', ''));

  let state = null; // { g, attachments:[{file, name, include, isMain}], links:[{url,label,include}] }

  const isCtxInvalid = (err) => {
    try { if (hasChromeStorage && (!chrome || !chrome.runtime || !chrome.runtime.id)) return true; } catch (e) { return true; }
    return /context invalidated|message port closed/i.test(String((err && err.message) || err || ''));
  };
  const showReloadStatus = () => {
    ui.status.innerHTML = '🔄 <b>「公文自動填入」剛剛在背景自動更新到最新版囉！</b>按一下重新整理就能繼續使用～ <button type="button" id="gw-reload-now" style="margin-left:8px;border:0;border-radius:999px;padding:4px 12px;background:#d97706;color:#fff;font-weight:700;cursor:pointer;">🔄 立即重新整理</button>';
    ui.status.className = 'status show info';
    const b = $('gw-reload-now');
    if (b) b.addEventListener('click', () => location.reload());
  };
  const bumpManualPostStat = () => {
    if (!hasChromeStorage) return;
    try {
      const d = new Date();
      const mk = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      chrome.storage.local.get('gwStats', (r) => {
        const cur = (r && r.gwStats && r.gwStats.month === mk) ? { ...r.gwStats } : { month: mk, sign: 0, archive: 0, post: 0, save: 0, email: 0 };
        cur.post = (Number(cur.post) || 0) + 1;
        chrome.storage.local.set({ gwStats: cur });
      });
    } catch (e) { /* ignore */ }
  };
  const copyRawBtn = $('copyRawHtml');
  if (copyRawBtn) {
    copyRawBtn.addEventListener('click', async () => {
      if (!state) return;
      const html = currentHtml();
      try {
        await navigator.clipboard.writeText(html);
        setStatus('✓ 已複製無障礙 HTML 原始碼！到編輯器按左上角「原始碼」貼上即可～', 'ok');
      } catch (e) {
        setStatus('複製原始碼失敗，請改用「📋 複製內文」。', 'err');
      }
    });
  }
  const setStatus = (msg, kind = 'info') => {
    ui.status.textContent = msg;
    ui.status.className = 'status show ' + kind;
  };
  const clearStatus = () => { ui.status.className = 'status'; };
  const sizeText = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
  const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  ui.launcher.addEventListener('click', () => ui.drawer.classList.add('open'));
  ui.close.addEventListener('click', () => ui.drawer.classList.remove('open'));
  ui.drop.addEventListener('click', () => ui.file.click());
  ui.drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') ui.file.click(); });
  ui.drop.addEventListener('dragover', (e) => { e.preventDefault(); ui.drop.classList.add('over'); });
  ui.drop.addEventListener('dragleave', () => ui.drop.classList.remove('over'));
  ui.drop.addEventListener('drop', (e) => {
    e.preventDefault();
    ui.drop.classList.remove('over');
    handleFiles([...e.dataTransfer.files]);
  });
  ui.file.addEventListener('change', () => { handleFiles([...ui.file.files]); ui.file.value = ''; });
  ui.reset.addEventListener('click', () => {
    state = null;
    ui.result.classList.remove('show');
    clearStatus();
  });

  async function readPdfFile(file, maxPages) {
    const buf = await file.arrayBuffer();
    return P.readPdf(pdfjsLib, new Uint8Array(buf), { maxPages });
  }

  // ---------- Word／Excel 附件轉 PDF（校網無障礙規範：非開放格式要轉檔） ----------
  const OFFICE = /\.(docx?|xlsx?|pptx?|rtf)$/i;
  const CONVERT_HELP = {
    NO_HOST: '這台電腦還沒安裝自動轉 PDF 元件（可點下方「🔄 改選已轉好的 PDF／ODT」直接替換，或由資訊組執行一次 native\\install-converter.bat）',
    NO_LIBREOFFICE: '這台電腦找不到 LibreOffice 或 Microsoft Office，無法自動轉 PDF',
    TIMEOUT: '本機轉檔超過 120 秒未完成',
    BAD_INPUT: '不支援的檔案格式',
    FAILED: '本機自動轉 PDF 失敗',
  };
  const toB64 = (buf) => {
    const u = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const fromB64 = (b64) => {
    const s = atob(b64);
    const u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return u;
  };
  async function convertToPdf(file) {
    const ext = (file.name.match(/\.[A-Za-z0-9]+$/) || [''])[0].toLowerCase();
    let r;
    try {
      r = await chrome.runtime.sendMessage({ type: 'GW_CONVERT', ext, data: toB64(await file.arrayBuffer()) });
    } catch (e) {
      r = { ok: false, code: 'NO_HOST', error: String(e && e.message || e) };
    }
    if (!r || !r.ok) {
      const code = (r && r.code) || 'FAILED';
      const err = new Error(CONVERT_HELP[code] || CONVERT_HELP.FAILED);
      err.code = code;
      throw err;
    }
    return new File([fromB64(r.data)], file.name.replace(/\.[A-Za-z0-9]+$/, '.pdf'), { type: 'application/pdf' });
  }

  async function handleFiles(files, handoffMeta) {
    if (!files.length) return;
    if (!pdfjsLib || !P) return setStatus('PDF 解析元件沒有載入，請重新整理頁面再試一次。', 'err');
    setStatus('讀取中…（附件較大時要等幾秒）');
    ui.result.classList.remove('show');
    try {
      const pdfs = files.filter((f) => /\.pdf$/i.test(f.name));
      let main = pdfs.find((f) => P.isMainDocName(f.name));
      let mainPdf = null;
      if (main) {
        mainPdf = await readPdfFile(main, 30);
      } else {
        for (const f of pdfs) {
          const pdf = await readPdfFile(f, 5);
          if (P.looksLikeGongwen(pdf)) { main = f; mainPdf = await readPdfFile(f, 30); break; }
        }
        if (!main && pdfs.length) {
          main = pdfs[0];
          mainPdf = await readPdfFile(main, 5);
        }
      }
      if (!main) {
        return setStatus('找不到公文 PDF。請一起選入公文系統下載的「…_print.pdf」。', 'err');
      }
      const g = P.parseGongwen(mainPdf);
      let isScannedFallback = false;
      if (!g.subject) {
        isScannedFallback = true;
        const hm = handoffMeta || {};
        g.agency = g.agency || hm.agency || '';
        g.date = g.date || hm.date || '';
        g.docNo = g.docNo || hm.docNo || '';
        g.subject = (hm.subject || '').trim() || main.name.replace(/_print\.pdf$/i, '').replace(/\.pdf$/i, '') || '掃描公文';
      }

      const cfg = await settings.get();
      const nameOpts = {
        appendFileType: !!(cfg.gwConfig && cfg.gwConfig.appendFileType),
        includeDocNoInMain: !!(cfg.gwConfig && cfg.gwConfig.includeDocNoInMain),
      };
      const links = g.links.map((l) => ({ url: l.url, label: l.label || '', include: true }));
      const attachments = [];
      const others = files.filter((f) => f !== main);
      const usedNames = new Set();
      const defaultTopic = P.shortTopicName ? P.shortTopicName(g) : '公文';
      for (const [i, orig] of others.entries()) {
        let f = orig;
        const meta = {};
        const baseName = P.renameAttachment(orig.name, g, { total: others.length, order: i + 1, usedNames, meta });
        let name = P.applyFormatTag(baseName, nameOpts.appendFileType);
        const a = {
          file: f,
          name,
          include: true,
          isMain: false,
          inferred: !!meta.inferred,
          inferredLabel: meta.inferredLabel || '',
          topic: meta.topic || defaultTopic,
        };
        if (OFFICE.test(orig.name)) {
          setStatus(`轉成 PDF 中：${orig.name}…`);
          try {
            f = await convertToPdf(orig);
            a.file = f;
            a.name = P.applyFormatTag(baseName.replace(/\.[A-Za-z0-9]+$/, '') + '.pdf', nameOpts.appendFileType);
            a.convertedFrom = orig.name;
          } catch (e) {
            a.convertError = e.message;
          }
        }
        attachments.push(a);
        if (/\.pdf$/i.test(f.name)) {
          try {
            const pdf = await readPdfFile(f, 10);
            // 若「附件：」欄與「說明」都沒給名字，改讀附件第 1～2 頁文字抓真實文件標題（純本機規則式，免 AI）
            if (a.inferred && P.extractAttachmentTitle) {
              const extracted = P.extractAttachmentTitle(pdf, { maxPages: 2 });
              if (extracted) {
                const ext = (String(a.name).match(/\.[A-Za-z0-9]+$/) || ['.pdf'])[0];
                const rawName = P.sanitizeFileName(extracted) + ext;
                a.name = P.applyFormatTag(rawName, nameOpts.appendFileType);
                a.extractedTitle = extracted;
                a.inferred = false;
                a.inferredLabel = '';
              }
            }
            for (const l of P.labelLinks(pdf)) {
              if (!links.some((x) => x.url === l.url)) links.push({ url: l.url, label: l.label, include: true, from: a.name });
            }
          } catch (e) { /* 附件讀不到文字或連結不影響 */ }
        }
      }
      const title = P.buildTitle(g);
      attachments.unshift({
        file: main,
        name: P.mainDocFileName(g, nameOpts),
        include: isScannedFallback ? true : !!cfg.attachMain,
        isMain: true,
      });

      // 公文附件欄列了、但沒有一起選進來的檔案
      const missing = g.attachmentMap.filter((a) => !files.some((f) => f.name.toLowerCase() === a.file.toLowerCase()));

      state = { g, attachments, links, appendFileType: nameOpts.appendFileType, fromHandoff: !!handoffMeta, statCounted: false };
      ui.title.value = title;
      // 發布者：記住的人 → 「我的設定」填的職稱（例如教學組長）→ 校網頁面預設（登入者，常是「石門國小管理員」）
      // 沒存過設定時用 edition.js 的預設職稱（資訊組長版＝資訊組長；各處室版＝空白，沿用校網預設）
      const ed = (globalThis.GW_EDITION && globalThis.GW_EDITION.defaults) || {};
      const myTitle = String((cfg.gwConfig && cfg.gwConfig.title) || ed.title || '').trim();
      const mine = myTitle ? pageUids.find((o) => o.text.trim().startsWith(myTitle)) || pageUids.find((o) => o.text.includes(myTitle)) : null;
      ui.uid.value = !pageUids.length ? ''
        : pageUids.some((o) => o.value === String(cfg.uid)) ? String(cfg.uid)
          : mine ? mine.value
            : (uidSelect ? uidSelect.value : '');
      const tag = P.guessTag(g, title);
      ui.tag.value = pageTags.some((t) => t.text === tag) ? tag : '';
      const dis = P.guessDisableTime(g, new Date());
      ui.disable.value = dis.value;
      ui.disableReason.textContent = dis.reason;
      ui.includeSubject.checked = !!cfg.includeSubject;
      ui.meta.innerHTML =
        `<b>${escHtml(g.agency || '（未讀到發文機關）')}</b> ${escHtml(g.docType || '')}<br>` +
        `發文日期：${escHtml(g.date || '—')}　字號：${escHtml(g.docNo || '—')}<br>` +
        `主旨：${escHtml(g.subject)}`;
      renderFiles();
      renderLinks();
      renderPreview();
      ui.result.classList.add('show');
      const msg = isScannedFallback
        ? [`📷 這份 PDF 讀不到文字（可能是掃描圖檔），已改用「掃描檔模式」帶入公文與 ${attachments.filter((a) => !a.isMain).length} 個附件！請確認上方標題，並於校網補上簡短說明即可。`]
        : [`讀取完成：${attachments.filter((a) => !a.isMain).length} 個附件、${links.length} 個連結。`];
      if (missing.length) msg.push('⚠ 公文列了但沒選進來的附件：' + missing.map((m) => m.name || m.file).join('、'));
      const conv = attachments.filter((a) => a.convertedFrom);
      const convBad = attachments.filter((a) => a.convertError);
      if (conv.length) msg.push('📄 已轉成 PDF：' + conv.map((a) => a.convertedFrom).join('、'));
      if (convBad.length) msg.push('⚠ 沒轉成 PDF：' + convBad.map((a) => a.file.name).join('、') + '。' + convBad[0].convertError);
      setStatus(msg.join('\n'), isScannedFallback || missing.length || convBad.length ? 'info' : 'ok');
    } catch (err) {
      console.error('[公文自動填入]', err);
      setStatus('讀取失敗：' + (err && err.message ? err.message : err), 'err');
    }
  }

  function renderFiles() {
    ui.files.innerHTML = '';
    const fileA11y = P.checkAttachmentA11y(state.attachments);
    state.attachments.forEach((a, idx) => {
      const row = document.createElement('div');
      row.className = 'row';
      row.innerHTML = `<input type="checkbox" ${a.include ? 'checked' : ''} aria-label="上傳這個附檔">
        <input type="text" value="${escHtml(a.name)}" title="${escHtml(a.name)}" aria-label="附檔檔名">
        <button type="button" class="ord-btn ord-up" title="往上移（調整上傳順序）" aria-label="將「${escHtml(a.name)}」往上移" ${idx === 0 ? 'disabled' : ''}>↑</button>
        <button type="button" class="ord-btn ord-down" title="往下移（調整上傳順序）" aria-label="將「${escHtml(a.name)}」往下移" ${idx === state.attachments.length - 1 ? 'disabled' : ''}>↓</button>
        <span class="size">${a.isMain ? '公文本文・' : ''}${sizeText(a.file.size)}</span>`;
      const [cb, nameInput] = row.querySelectorAll('input');
      const upBtn = row.querySelector('.ord-up');
      const downBtn = row.querySelector('.ord-down');
      if (upBtn) upBtn.addEventListener('click', () => {
        if (idx <= 0) return;
        [state.attachments[idx - 1], state.attachments[idx]] = [state.attachments[idx], state.attachments[idx - 1]];
        renderFiles(); renderPreview();
      });
      if (downBtn) downBtn.addEventListener('click', () => {
        if (idx >= state.attachments.length - 1) return;
        [state.attachments[idx + 1], state.attachments[idx]] = [state.attachments[idx], state.attachments[idx + 1]];
        renderFiles(); renderPreview();
      });
      const warnBox = document.createElement('div');
      const QUICK_LABELS = ['實施計畫', '活動簡章', '活動海報', '報名表', '課程表', '統計名冊', '相關說明'];
      const buildQuickChips = (hostEl) => {
        const chips = document.createElement('div');
        chips.className = 'chip-row';
        for (const label of QUICK_LABELS) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'chip';
          btn.textContent = label;
          btn.addEventListener('click', () => {
            const ext = (String(a.name).match(/\.[A-Za-z0-9]+$/) || (a.file && String(a.file.name).match(/\.[A-Za-z0-9]+$/)) || ['.pdf'])[0];
            const topic = a.topic || (P.shortTopicName && state && state.g ? P.shortTopicName(state.g) : '公文');
            const raw = P.sanitizeFileName(`${topic}_${label}`) + ext;
            a.name = P.applyFormatTag(raw, !!(state && state.appendFileType));
            a.inferredConfirmed = true;
            nameInput.value = a.name;
            nameInput.title = a.name;
            updateRowWarns();
            renderPreview();
          });
          chips.appendChild(btn);
        }
        hostEl.appendChild(chips);
      };
      const updateRowWarns = () => {
        warnBox.innerHTML = '';
        const list = P.checkAttachmentA11y([a]).perFile[0] || [];
        let hasNamingBlock = false;
        for (const msg of list) {
          const isBlock = msg.includes('WCAG 2.4.4');
          if (isBlock) hasNamingBlock = true;
          const w = document.createElement('div');
          w.className = isBlock ? 'warn' : 'att-tip';
          w.textContent = isBlock ? '　⚠ ' + msg : '💡 小提醒：' + msg;
          warnBox.appendChild(w);
        }
        if (a.include && !a.isMain && (hasNamingBlock || a.extractedTitle || (a.inferred && !a.inferredConfirmed))) {
          const tip = document.createElement('div');
          tip.className = 'att-tip';
          tip.textContent = hasNamingBlock
            ? '💡 點一下直接改名（已自動避開「附件N」，通過校網 AA 無障礙）：'
            : a.extractedTitle
              ? `💡 已自動讀取附件第 1 頁辨識標題「${a.extractedTitle}」（符合 AA 無障礙），若想微調可點選：`
              : `💡 系統依檔案格式暫定為「${a.inferredLabel}」（已避開附件編號，符合 AA 無障礙），若想換名可直接點選：`;
          buildQuickChips(tip);
          warnBox.appendChild(tip);
        }
      };
      cb.addEventListener('change', () => {
        a.include = cb.checked;
        if (a.isMain) settings.set({ attachMain: cb.checked });
        updateRowWarns();
        renderPreview();
      });
      nameInput.addEventListener('input', () => {
        a.name = nameInput.value;
        a.inferredConfirmed = true;
        nameInput.title = a.name;
        updateRowWarns();
        renderPreview();
      });
      ui.files.appendChild(row);
      if (a.convertedFrom) {
        const w = document.createElement('div');
        w.className = 'url';
        w.textContent = a.replacedManually
          ? `↑ 已手動替換原檔「${a.convertedFrom}」（保留整理後的中文檔名）`
          : `↑ 已由「${a.convertedFrom}」自動轉成 PDF（校網無障礙規範：非開放格式改上傳 PDF）`;
        ui.files.appendChild(w);
      } else if (!a.isMain && /\.(docx?|xlsx?|pptx?|rtf)$/i.test(a.name)) {
        const w = document.createElement('div');
        w.className = 'warn';
        w.textContent = '　↑ 校網無障礙提醒：非開放格式（doc/docx/xls…）直接上傳會被校網跳窗提醒，建議轉成 PDF 或 ODT／ODS' + (a.convertError ? `。${a.convertError}` : '');
        const act = document.createElement('div');
        act.className = 'replace-row';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'replace-btn';
        btn.textContent = '🔄 改選已轉好的 PDF／ODT';
        const picker = document.createElement('input');
        picker.type = 'file';
        picker.accept = '.pdf,.odt,.ods,.odp';
        picker.hidden = true;
        btn.addEventListener('click', () => picker.click());
        picker.addEventListener('change', async () => {
          const picked = picker.files && picker.files[0];
          picker.value = '';
          if (!picked) return;
          const newExt = (picked.name.match(/\.[A-Za-z0-9]+$/) || ['.pdf'])[0].toLowerCase();
          const oldName = a.name;
          const cleanStem = oldName
            .replace(/\.[A-Za-z0-9]+$/, '')
            .replace(/[（(](?:Word|Excel|PPT|PDF|ODT|ODS|ODP)[)）]$/i, '')
            .trim();
          a.file = picked;
          a.name = P.applyFormatTag((cleanStem || picked.name.replace(/\.[A-Za-z0-9]+$/, '')) + newExt, !!(state && state.appendFileType));
          a.convertedFrom = oldName;
          a.replacedManually = true;
          a.convertError = '';
          if (/\.pdf$/i.test(picked.name)) {
            try {
              const pdf = await readPdfFile(picked, 10);
              for (const l of P.labelLinks(pdf)) {
                if (!state.links.some((x) => x.url === l.url)) state.links.push({ url: l.url, label: l.label, include: true, from: a.name });
              }
              renderLinks();
            } catch (e) { /* 附件讀不到連結不影響 */ }
          }
          renderFiles();
          renderPreview();
          setStatus(`✓ 已替換成開放格式：${a.name}`, 'ok');
        });
        act.append(btn, picker);
        ui.files.append(w, act);
      }
      if ((fileA11y.perFile[idx] || []).length) updateRowWarns();
      ui.files.appendChild(warnBox);
    });
  }

  function renderLinks() {
    ui.links.innerHTML = '';
    ui.linksLabel.style.display = state.links.length ? '' : 'none';
    state.links.forEach((l) => {
      const row = document.createElement('div');
      row.className = 'row';
      row.innerHTML = `<input type="checkbox" ${l.include ? 'checked' : ''} aria-label="把這個連結加進內文">
        <input type="text" value="${escHtml(l.label)}" placeholder="連結文字" aria-label="連結文字">`;
      const [cb, label] = row.querySelectorAll('input');
      cb.addEventListener('change', () => { l.include = cb.checked; renderPreview(); });
      label.addEventListener('input', () => { l.label = label.value; renderPreview(); });
      const u = document.createElement('div');
      u.className = 'url';
      u.textContent = l.url;
      ui.links.append(row, u);
    });
  }

  const currentHtml = () => P.buildHtml(state.g, {
    includeSubject: ui.includeSubject.checked,
    links: state.links.filter((l) => l.include),
  });
  function renderPreview() {
    const html = currentHtml();
    ui.preview.innerHTML = html;
    const probs = [...P.checkA11y(html), ...P.checkAttachmentA11y(state ? state.attachments : []).summary];
    ui.a11y.className = 'a11y ' + (probs.length ? 'bad' : 'good');
    ui.a11y.textContent = probs.length
      ? '♿ 無障礙檢查發現：\n・' + probs.join('\n・')
      : '♿ 無障礙檢查通過（WCAG 2.2 AAA 規則）：內文與附檔命名皆有明確描述、沒有裸露網址、title 只標「另開新視窗」、Email 不加連結、沒有 h1/h2、沒有空白段落。';
  }
  ui.includeSubject.addEventListener('change', () => {
    settings.set({ includeSubject: ui.includeSubject.checked });
    renderPreview();
  });
  const copyHtmlBtn = $('copyHtml');
  if (copyHtmlBtn) {
    copyHtmlBtn.addEventListener('click', async () => {
      if (!state) return;
      const html = currentHtml();
      const plain = (ui.preview.innerText || '').trim();
      try {
        if (navigator.clipboard && window.ClipboardItem) {
          await navigator.clipboard.write([
            new ClipboardItem({
              'text/html': new Blob([html], { type: 'text/html' }),
              'text/plain': new Blob([plain], { type: 'text/plain' }),
            }),
          ]);
        } else if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(plain || html);
        } else {
          throw new Error('no clipboard');
        }
        setStatus('✓ 已複製整理好的無障礙內文，直接到目標欄位貼上即可！', 'ok');
      } catch (e) {
        try {
          const ta = document.createElement('textarea');
          ta.value = plain || html;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
          setStatus('✓ 已複製純文字內文，直接貼上即可！', 'ok');
        } catch (e2) {
          setStatus('複製失敗，請手動反白預覽內容後按 Ctrl+C。', 'err');
        }
      }
    });
  }

  function askEditorLength() {
    return new Promise((resolve) => {
      const timer = setTimeout(() => { window.removeEventListener('message', on); resolve(0); }, 800);
      function on(e) {
        if (e.source !== window || !e.data || e.data.type !== 'GONGWEN_QUERY_RESULT') return;
        clearTimeout(timer);
        window.removeEventListener('message', on);
        resolve(e.data.contentLength || 0);
      }
      window.addEventListener('message', on);
      window.postMessage({ type: 'GONGWEN_QUERY' }, location.origin);
    });
  }

  function fillEditor(html, disableTime) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { window.removeEventListener('message', on); reject(new Error('內容編輯器沒有回應，請重新整理頁面')); }, 5000);
      function on(e) {
        if (e.source !== window || !e.data || e.data.type !== 'GONGWEN_FILL_DONE') return;
        clearTimeout(timer);
        window.removeEventListener('message', on);
        e.data.ok ? resolve() : reject(new Error(e.data.msg || '填入內文失敗'));
      }
      window.addEventListener('message', on);
      window.postMessage({ type: 'GONGWEN_FILL', html, disableTime }, location.origin);
    });
  }

  ui.fill.addEventListener('click', async () => {
    if (!state) return;
    const title = ui.title.value.trim();
    if (!title) return setStatus('請先填寫公告標題。', 'err');
    if (!/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/.test(ui.disable.value.trim()) && ui.disable.value.trim()) {
      return setStatus('下架時間格式要像 2026-11-17 23:59:59（也可以留空＝不下架）。', 'err');
    }
    const existing = await askEditorLength();
    const curTitle = ((document.getElementById('content_title') || form.title || {}).value || '').trim();
    if ((curTitle || existing > 0) &&
      !window.confirm('表單上已經有內容，要用公文內容覆蓋嗎？')) return;

    try {
      // 標題
      const t = document.getElementById('content_title');
      t.value = title;
      t.dispatchEvent(new Event('input', { bubbles: true }));
      // 發布者（只有管理員的下拉選單才改寫；一般教師的 hidden uid 保留系統預設）
      if (uidSelect && ui.uid.value) {
        uidSelect.value = ui.uid.value;
        uidSelect.dispatchEvent(new Event('change', { bubbles: true }));
        settings.set({ uid: ui.uid.value });
      }
      // 標籤
      for (const tg of pageTags) {
        tg.el.checked = tg.text === ui.tag.value;
        tg.el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      // 附檔（用新檔名重新包裝）
      const input = document.getElementById('content_files');
      const dt = new DataTransfer();
      const used = new Set();
      for (const a of state.attachments.filter((x) => x.include)) {
        let name = P.sanitizeFileName(a.name || a.file.name) || a.file.name;
        const ext = (a.file.name.match(/\.[A-Za-z0-9]+$/) || [''])[0];
        if (ext && !name.toLowerCase().endsWith(ext.toLowerCase())) name += ext;
        let n = 2;
        const base = name.replace(/(\.[A-Za-z0-9]+)$/, '');
        while (used.has(name.toLowerCase())) name = `${base}(${n++})${ext}`;
        used.add(name.toLowerCase());
        dt.items.add(new File([a.file], name, { type: a.file.type || 'application/octet-stream', lastModified: a.file.lastModified }));
      }
      if (input) {
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
      // 下架時間（文字欄位先填，日期選擇器交給 bridge）
      const dis = document.getElementById('floatingDisableTime');
      if (dis) dis.value = ui.disable.value.trim();
      // 內文
      await fillEditor(currentHtml(), ui.disable.value.trim());

      ui.drawer.classList.remove('open');
      // 真正按下「填入校網表單」成功後才計入「送校網」省時統計（避免只點開預覽關閉也誤算 +5 分）
      if (state && !state.statCounted) {
        state.statCounted = true;
        bumpManualPostStat();
      }
      window.scrollTo({ top: Math.max(0, form.getBoundingClientRect().top + window.scrollY - 80), behavior: 'smooth' });
      toast(`已填好：標題、內文、${ui.tag.value ? '標籤「' + ui.tag.value + '」、' : ''}${dt.files.length} 個附檔、下架時間。\n請檢查一下，沒問題就按下方「儲存」。`);
    } catch (err) {
      if (isCtxInvalid(err)) { showReloadStatus(); return; }
      console.error('[公文自動填入]', err);
      setStatus('填入失敗：' + (err && err.message ? err.message : err), 'err');
    }
  });

  // ---------- 從公文系統「📤 送校網」接手 ----------
  const hasRuntime = typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage;
  if (hasRuntime) {
    // 只有「新增公告」頁（type=news 或未指定）才記住網址，避免開過行事曆（type=calendar）誤蓋掉公告網址
    if (!pageType || pageType === 'news') {
      settings.set({ createUrl: location.href.split('#')[0] });
    }
    if (/gongwen-open/.test(location.hash)) {
      history.replaceState(null, '', location.href.split('#')[0]);
      ui.drawer.classList.add('open');
    } else if (/gongwen-handoff/.test(location.hash)) {
      history.replaceState(null, '', location.href.split('#')[0]);
      ui.drawer.classList.add('open');
      setStatus('正在接收公文系統送來的檔案…');
      chrome.runtime.sendMessage({ type: 'GW_TAKE' }, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          if (isCtxInvalid(chrome.runtime.lastError)) { showReloadStatus(); return; }
          return setStatus('接收失敗：' + ((res && res.error) || (chrome.runtime.lastError && chrome.runtime.lastError.message) || '擴充功能沒有回應'), 'err');
        }
        if (!res.files || !res.files.length) {
          return setStatus(res.expired ? '公文系統送來的檔案已超過 30 分鐘，請回公文系統再按一次「📤 送校網」。' : '沒有等待中的公文，請直接把 PDF 拖進來。', 'info');
        }
        const files = res.files.map((f) => {
          const bin = atob(f.b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          return new File([bytes], f.name, { type: f.type || 'application/octet-stream' });
        });
        handleFiles(files, res.meta || null);
      });
    }
  }

  function toast(msg) {
    const el = document.createElement('div');
    el.setAttribute('role', 'status');
    el.style.cssText = 'position:fixed;left:50%;top:20px;transform:translateX(-50%);z-index:2147483002;background:#22622f;color:#fff;' +
      'padding:14px 20px;border-radius:10px;font-size:16px;line-height:1.6;white-space:pre-wrap;box-shadow:0 8px 24px rgba(0,0,0,.25);max-width:min(92vw,560px);';
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(() => el.remove(), 9000);
    el.addEventListener('click', () => el.remove());
  }
})();
