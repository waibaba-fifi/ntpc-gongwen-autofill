// 承辦清單的簽辦選單。背景只保留一筆工作，開啟 SPEED 後仍須回原列核對。
(function (root) {
  'use strict';
  const TTL = 180000;
  let active = null;
  const style = `
    :host { all:initial; display:inline-flex; }
    button,.gw-signmenu { box-sizing:border-box; font:14px/1.5 "Microsoft JhengHei",sans-serif; }
    button { cursor:pointer; border:0; border-radius:5px; color:inherit; }
    button:disabled {cursor:not-allowed;}
    button:focus-visible,input:focus-visible,select:focus-visible {outline:3px solid #007a78; outline-offset:2px;}
    .gw-btn {width:100%; min-width:0; font:inherit; padding:1px 2px; background:#8a4b08; color:white;
      white-space:normal; overflow-wrap:anywhere;}
    .gw-btn:hover,.gw-btn[aria-expanded=true] {background:#643405;}
    .gw-signmenu {position:fixed; z-index:2147483647; inset:auto; margin:0; width:min(388px,96vw);
      max-height:min(580px,92vh); overflow:auto; overscroll-behavior:contain; white-space:normal;
      text-align:left; overflow-wrap:anywhere; color:#352518; background:#fdf6ec; padding:0 12px 12px;
      border:1px solid #8a4b08; border-radius:12px; box-shadow:0 6px 26px #321b0a38;}
    header {position:sticky; top:0; background:#fdf6ec; padding:10px 0 6px; z-index:1;}
    .gw-sm-h {display:flex; align-items:center; justify-content:space-between; font-weight:bold;}
    .gw-sm-x {background:transparent; font-size:20px; padding:0 8px;}
    .gw-sm-x:hover {background:#f5e5cd;}
    .gw-sm-auto {display:flex; align-items:center; gap:6px; font-weight:bold; color:#793b07; cursor:pointer;}
    .gw-sm-contacts {display:block; margin-top:6px;}
    .gw-sm-contact {box-sizing:border-box; font:inherit; width:100%; border:1px solid #b49a78; border-radius:6px;
      padding:5px; background:white; color:inherit;}
    .gw-sm-people {display:flex; flex-wrap:wrap; gap:5px; overflow:auto; max-height:14vh;}
    .gw-sm-people button {padding:3px 6px; margin-top:4px; background:#f4e1c8; overflow-wrap:anywhere;}
    .gw-sm-people .gw-sm-default {background:transparent; text-decoration:underline;}
    @media (max-height:480px) {header {position:static;}}
    input {width:17px; height:17px; margin:0; accent-color:#8a4b08;}
    .gw-sm-note {margin-top:4px; color:#684327;}
    .gw-sm-tpl {display:block; background:white; border:1px solid #d9c8b1; width:100%; text-align:left;
      white-space:pre-wrap; overflow-wrap:anywhere; padding:8px 10px; margin-top:6px;}
    .gw-sm-resume {width:100%; padding:7px 8px; margin:6px 0 2px; font-weight:bold;
      border:1px solid #8a4b08; background:#fff; color:#793b07;}
    .gw-sm-resume:hover:enabled {background:#f5e5cd;}
    .gw-sm-check {margin-top:10px; color:#126452;}
    .gw-sm-check summary {cursor:pointer; font-weight:bold;}
    .gw-sm-trial {width:100%; background:#126452; color:white; padding:7px; margin-top:4px;}
    .gw-sm-tpl.rec {background:#fefce8; border-color:#eab308;}
    .gw-sm-tpl:hover:enabled {border-color:#8a4b08; background:#fff4de;}
    .gw-sm-tpl:disabled {background:#f0eeea; color:#615950;}
    .gw-sm-tpl strong,.gw-sm-tpl span {display:block;}
    .gw-sm-route {font-weight:bold; color:#903707;}
    .gw-sm-route.draft {color:#126452;}
  `;

  // 同時檢查未過濾的設定。缺人員的會辦列不可因正規化後消失而改送陳核。
  function snapshot(t) {
    if (!t || typeof t.label !== 'string' || !t.label.trim() ||
        typeof t.text !== 'string' || !t.text.trim() || /待填|請改姓名|[{}｛｝]/.test(
          t.text.replace(/\{活動\}|｛活動｝|\{時間\}|｛時間｝/g, ''))) return null;
    const rows = t.coUnits === undefined
      ? (t.coUnit || t.coUnitParent ? [{unit:t.coUnit, parent:t.coUnitParent}] : []) : t.coUnits;
    if (!Array.isArray(rows)) return null;
    const clean = value => typeof value === 'string' ? value.trim() : '';
    const coUnits = rows.map(row => ({unit:clean(row?.unit), parent:clean(row?.parent)}));
    if (coUnits.length && !root.GW_NTPC_VALID_SELECTION?.(coUnits)) return null;
    if ((t.coUnit && t.coUnit !== coUnits[0]?.unit) ||
        (t.coUnitParent && t.coUnitParent !== coUnits[0]?.parent)) return null;
    return { label:t.label.trim(), text:t.text, coUnits };
  }
  const contacts = () => (root.GW_NTPC_CONTACTS || []).map(({unit,parent,duty}) => ({unit,parent,...(duty?{duty}:{})}));

  function mount(doc, wrap, item, isCurrent, follow, returnedClerk) {
    const { docNo, date:due, link, tr, numberCell, subject } = item;
    const host = doc.createElement('span');
    host.className = 'gw-ntpc-sign';
    const shadow = host.attachShadow({mode:'closed'});
    function add(parent, tag, cls, text) {
      const el = doc.createElement(tag);
      if (tag === 'button') el.type = 'button';
      if (cls) el.className = cls;
      if (text) el.textContent = text;
      parent.append(el);
      return el;
    }
    add(shadow, 'style', '', style);
    const trigger = add(shadow, 'button', 'gw-btn', '簽辦');
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.title = '選擇擬辦範本與傳送方式';
    for (const type of ['click','pointerdown','mousedown','mouseup','dblclick','input','change','keydown'])
      shadow.addEventListener(type, e => e.stopPropagation());
    wrap.append(host);
    let destroyed = false, session = null;

    function current() {
      try {
        if (destroyed || !chrome.runtime.id || !isCurrent()) return false;
        return !destroyed && host.isConnected && host.parentNode === wrap && numberCell.contains(wrap) &&
          tr.contains(numberCell) && numberCell.contains(link) && link.ownerDocument === doc &&
          item.link === link && item.docNo === docNo && item.subject === subject && item.date === due &&
          /^\d{10}$/.test(docNo) && link.textContent.trim() === docNo &&
          !link.closest('[hidden],[inert],[disabled],[aria-hidden=true],[aria-disabled=true],.disabled,.k-disabled') &&
          link.getClientRects().length > 0 && root.getComputedStyle(link).pointerEvents !== 'none';
      } catch { return false; }
    }
    function close() {
      if (!session) return;
      const s = session;
      session = null;
      if (active === s) active = null;
      clearTimeout(s.timer);
      s.events.abort();
      s.menu.remove();
      trigger.setAttribute('aria-expanded', 'false');
      trigger.disabled = false;
      if (!s.receive) return;
      try { chrome.runtime.onMessage.removeListener(s.receive); } catch { /* 擴充功能已重載 */ }
      if (!s.job) return;
      try { chrome.runtime.sendMessage({type:'GWL_CANCEL', nonce:s.job.nonce}).catch(() => {}); }
      catch { /* 擴充功能已重載 */ }
    }
    function destroy() { destroyed = true; close(); host.remove(); }
    function fail(s, reason) {
      if (s !== session) return;
      close();
      trigger.title = reason;
      trigger.textContent = '簽辦（已停止）';
      const note=wrap.querySelector('.gw-ntpc-save-note');
      if(note)note.textContent=reason;
    }
    function same(s, job) {
      return session === s && s.job === job && current() && session === s &&
        s.box.checked === job.autoSend && s.picker.value === '' &&
        (job.override ? root.GW_NTPC_VALID_SELECTION?.(job.override) &&
          JSON.stringify(job.override) === JSON.stringify(s.selected.map(({unit,parent})=>({unit,parent}))) &&
          JSON.stringify(s.pool) === JSON.stringify(contacts()) : !s.selected.length) &&
        (job.type==='GWL_RESUME' || job.type==='GWL_TRIAL' ? job.autoSend===true &&
          (!!job.override || JSON.stringify(returnedClerk?.())===JSON.stringify(job.returned)) :
          JSON.stringify(snapshot(root.GW_SIGN_TEMPLATES?.[job.index])) === JSON.stringify(job.template));
    }
    async function start(s, index, template, button, trial=false) {
      if (session !== s || s.job || s.busy || button.disabled || !button.isConnected ||
          s.box.checked !== s.autoSend) return;
      if (trial) {
        if (index!==-1 || !s.autoSend || button!==s.trial || !button.parentElement.open) return;
      } else if (index===-1 ? !s.autoSend || button!==s.resume : !template) return;
      const reason = '未能核對本案、範本或時效，請重新開啟簽辦。';
      try {
        const job = index===-1
          ? {type:trial?'GWL_TRIAL':'GWL_RESUME',nonce:crypto.randomUUID(),docNo,due,autoSend:true}
          : {type:'GWL_START', nonce:crypto.randomUUID(), docNo, due, index, template, autoSend:s.autoSend};
        // 原範本保持原樣，只有這次明確點選的人員才另帶，SPEED 會再核對本機名單。
        if (s.selected.length) job.override = s.selected.map(({unit,parent}) => ({unit,parent}));
        else if(index===-1) {
          if(s.returned)job.returned=s.returned;
        }
        const clicked = Date.now();
        if(index>=0)job.clickedAt=clicked;
        let startedAt = 0, last = clicked;
        function fresh() {
          const now = Date.now();
          if (startedAt < clicked || now < startedAt || now < last || now - clicked >= TTL) return false;
          last = now;
          return true;
        }
        s.job = job;
        if (!same(s, job)) return fail(s, reason);
        trigger.disabled = true;
        s.box.disabled = s.picker.disabled = true;
        for (const b of s.people.children) b.disabled = true;
        for (const b of s.list.querySelectorAll('button')) b.disabled = true;
        s.note.textContent = '正在開啟 SPEED，請勿重複點選。關閉選單可取消尚未交接的工作。';
        s.receive = (msg, sender, reply) => {
          if (!['GWL_CURRENT','GWL_STOP'].includes(msg?.type) || msg.nonce !== job.nonce ||
              !chrome.runtime.id || sender?.id !== chrome.runtime.id || sender.tab ||
              (sender.origin && sender.origin !== 'chrome-extension://' + chrome.runtime.id) ||
              (sender.url && sender.url !== 'chrome-extension://' + chrome.runtime.id + '/background.js')) return;
          if(msg.type==='GWL_STOP'){
            const reasons={
              window:'沒有接上本次新開的 SPEED 視窗。',
              duplicate:'找到多個 SPEED 視窗，無法確認唯一原函。',
              loading:'SPEED 原函載入逾時，尚未核對文號。',
              identity:'SPEED 文號或原函識別碼未通過核對。',
              changed:'交接中清單或 SPEED 已變更。',
              probe:s.reuse?'已保留原視窗，請查看未存的擬辦、郵件或系統提示。':'SPEED 未能接手，請查看是否有未存變更或系統提示。',
              claim:'SPEED 未在時限內完成原函核對。',
              version:'此 SPEED 視窗尚未支援試跑。'
            };
            const coded=Object.hasOwn(msg,'code');
            if(Object.keys(msg).length!==(coded?3:2) || (coded && !Object.hasOwn(reasons,msg.code)))return;
            s.job=null;
            fail(s,coded?reasons[msg.code]+'未送件。':s.reuse?'已保留原視窗，請查看未存的擬辦、郵件或系統提示。未送件。':
              'SPEED 未能核對本次原函，請確認文號及視窗後重試。');
            reply({ok:true});
            return false;
          }
          const matches = trial ? Object.keys(msg).length===3 && msg.trialOnly===true :
            Object.keys(msg).length===2 && !Object.hasOwn(msg,'trialOnly');
          const ok = matches && !!startedAt && fresh() && same(s, job);
          if (ok) {
            s.job = null; // SPEED 已領取，關閉選單不再撤回。
            close();
            trigger.title = '已交給 SPEED 處理，請回 SPEED 核對結果。';
            if(follow){
              const count=(job.override || job.template?.coUnits || []).length;
              follow(job.nonce,startedAt,docNo,!job.autoSend?'擬辦':count===0?'陳核':count===1?'順會':'並會',current);
            }
          } else fail(s, reason);
          reply(ok && trial ? {ok:true,trialOnly:true} : {ok});
          return false;
        };
        chrome.runtime.onMessage.addListener(s.receive);
        s.timer = setTimeout(() => fail(s, '清單等候 SPEED 回覆逾時，已取消本次交接。'), 55000);
        const response = await chrome.runtime.sendMessage(job);
        if (session !== s) return;
        if(response?.code==='duplicate')return fail(s,'同文號有多個 SPEED 視窗，請保留要簽辦的那一個。未送件。');
        if(response?.code==='source')return fail(s,'這份原函由其他清單開啟，已保留原視窗。未送件。');
        if (response?.ok !== true || !Number.isSafeInteger(response.startedAt)) return fail(s, reason);
        startedAt = response.startedAt;
        if (!fresh() || !same(s, job)) return fail(s, reason);
        s.note.textContent = '等候 SPEED 核對文號。關閉選單可取消尚未交接的工作。';
        if(response.reuse===true){
          s.reuse=true;
          const reply=await chrome.runtime.sendMessage({type:'GWL_REUSE',nonce:job.nonce});
          if(!reply?.ok && session===s)fail(s,'既有原函已變更，保留原頁。未送件。');
          return;
        }
        link.click();
      } catch { fail(s, '未能開啟簽辦，請重新整理清單後再試。'); }
    }
    function renderPeople(s) {
      s.people.replaceChildren();
      const picked = s.selected.length;
      s.picker.replaceChildren(new Option(!s.pool.length ? '尚無人員，沿用範本設定' :
        picked ? '再選一位並會' : '沿用範本設定，選人可改成本案會辦', ''));
      s.picker.disabled = !s.pool.length || s.busy === true;
      for (const [index,person] of s.pool.entries()) {
        const option = new Option((person.duty ? person.duty+'｜' : '')+person.parent + '　' + person.unit, String(index));
        option.disabled = !root.GW_NTPC_VALID_SELECTION?.([...s.selected, person]);
        s.picker.add(option);
      }
      if (!picked) return;
      function remove(index,caption,cls) {
        const b = add(s.people,'button',cls,caption);
        b.addEventListener('click', e => {
          if (!e.isTrusted || !b.isConnected || session !== s || s.job || s.busy || !current()) return;
          if (index === -1) s.selected = [];
          else s.selected.splice(index,1);
          render(s);
          s.picker.focus();
        });
        return b;
      }
      for (const [index,{unit,parent,duty}] of s.selected.entries()) {
        const label = (duty ? duty+'｜' : '')+parent + ' ' + unit;
        remove(index,label+' ×','gw-sm-remove').setAttribute('aria-label','移除 '+label);
      }
      remove(-1,'沿用範本','gw-sm-default');
    }
    function render(s) {
      renderPeople(s);
      const expanded = s.list.querySelector('.gw-sm-check')?.open === true;
      const method = s.selected.length>1 ? '並會' : s.selected.length ? '順會' : '陳核';
      s.list.replaceChildren();
      s.note.textContent = !s.templates.length ? '請先在設定頁新增範本。' :
        s.autoSend ? '選範本會取代原擬辦並正式傳送，不會再詢問。' : '選範本會取代原擬辦，不存檔、不送出。';
      if (s.autoSend) {
        const returned=!s.selected.length && s.returned;
        const resume = s.resume = add(s.list,'button','gw-sm-resume',returned?'沿用原擬辦，直接陳核':'沿用已存擬辦，直接'+method);
        resume.title = returned?'沿用會畢案的原擬辦直接陳核，不重填、不另存。':
          '沿用原有個人意見直接'+method+'，不改寫或重存。';
        resume.addEventListener('click',e=>{if(e.isTrusted) start(s,-1,null,resume);});
      }
      s.templates.forEach((t, i) => {
        const recommended = t && i === s.recommended;
        const btn = add(s.list, 'button', 'gw-sm-tpl' + (recommended ? ' rec' : ''));
        add(btn, 'strong', '', (recommended ? '★ 推薦　' : '') + (t?.label || s.labels[i] || '未命名範本'));
        if (!t) {
          btn.disabled = true;
          add(btn, 'span', '', '請先補齊擬辦、會辦所屬單位及人員，並排除重複對象。');
          return;
        }
        const units = s.selected.length ? s.selected : t.coUnits;
        const route = !units.length ? '陳核 · 系統預設下一關' :
          (units.length === 1 ? '順會' : '並會') + ' · ' + units.map(x => x.parent + ' ' + x.unit).join('、');
        add(btn, 'span', 'gw-sm-route' + (s.autoSend ? '' : ' draft'), s.autoSend ? '正式' + route : '僅填入 · 不存檔、不送出');
        add(btn, 'span', '', t.text);
        btn.addEventListener('click', e => { if (e.isTrusted) start(s, i, t, btn); });
      });
      if(s.autoSend){
        const check = add(s.list,'details','gw-sm-check');
        check.open = expanded;
        check.addEventListener('toggle', () => {
          if(session===s && check.isConnected && check.open) s.place();
        });
        add(check,'summary','','測試流程');
        add(check,'div','','沿用已存擬辦，停在送出前。SPEED 可能更新承辦時間。');
        const trial = s.trial = add(check,'button','gw-sm-trial','測試'+method+'，不送出');
        trial.addEventListener('click', e => { if(e.isTrusted) start(s,-1,null,trial,true); });
      }
    }
    async function open() {
      if (destroyed || active?.job || active?.busy || !current()) return;
      active?.close();
      trigger.textContent = '簽辦';
      const menu = add(shadow, 'section', 'gw-signmenu');
      menu.setAttribute('role', 'dialog');
      menu.setAttribute('aria-label', '文號 ' + docNo + ' 選擇簽辦範本');
      const header = add(menu, 'header');
      const heading = add(header, 'div', 'gw-sm-h', '簽辦　' + docNo);
      const exit = add(heading, 'button', 'gw-sm-x', '×');
      exit.setAttribute('aria-label', '關閉簽辦');
      const label = add(header, 'label', 'gw-sm-auto');
      const box = add(label, 'input');
      box.type = 'checkbox';
      box.id = 'gw-auto';
      box.disabled = true;
      label.append('主辦自動傳送');
      const recipients = add(header, 'label', 'gw-sm-contacts', '本案會辦對象');
      const picker = add(recipients, 'select', 'gw-sm-contact');
      picker.disabled = true;
      const people = add(header, 'div', 'gw-sm-people');
      people.setAttribute('aria-live','polite');
      const note = add(header, 'div', 'gw-sm-note', '正在讀取範本…');
      note.setAttribute('role', 'status');
      const list = add(menu, 'div');
      const s = session = active = {menu, box, note, list, picker, people, selected:[], close, place, events:new AbortController(),
        returned:returnedClerk?.()};
      const options = {signal:s.events.signal};
      const dismiss = () => { close(); trigger.focus({preventScroll:true}); };
      exit.addEventListener('click', dismiss);
      root.addEventListener('pagehide', close, options);
      root.addEventListener('gw-config-changed', close, options);
      doc.addEventListener('keydown', e => {
        if (e.key === 'Escape') { e.stopPropagation(); dismiss(); }
      }, {...options, capture:true});
      doc.addEventListener('pointerdown', e => {
        if (!s.job && !e.composedPath().includes(host)) close();
      }, {...options, capture:true});
      function place() {
        const anchor = trigger.getBoundingClientRect();
        menu.style.left = Math.max(6, Math.min(anchor.left, innerWidth - menu.offsetWidth - 8)) + 'px';
        menu.style.top = Math.max(6, Math.min(anchor.bottom + 5, innerHeight - menu.offsetHeight - 8)) + 'px';
      }
      root.addEventListener('resize', place, options);
      try {
        if (menu.showPopover) { menu.popover = 'manual'; menu.showPopover(); }
        trigger.setAttribute('aria-expanded', 'true');
        place();
        exit.focus({preventScroll:true});
        await root.GW_CONFIG_READY;
        const stored = await chrome.storage.local.get(['ntpcAutoSend', 'gwConfig']);
        if (session !== s) return;
        if (!current() || !stored ||
            (stored.ntpcAutoSend !== undefined && typeof stored.ntpcAutoSend !== 'boolean')) {
          return fail(s, '無法核對清單或設定，請重新整理。');
        }
        const templates = root.GW_SIGN_TEMPLATES;
        s.pool = contacts();
        picker.addEventListener('change', e => {
          const person = s.pool[picker.value];
          const option = picker.options[picker.selectedIndex];
          picker.value = '';
          if (!e.isTrusted || s.job || s.busy || session !== s || picker.disabled || !person ||
              option?.disabled || !current()) return;
          if (JSON.stringify(s.pool) !== JSON.stringify(contacts()) ||
              !root.GW_NTPC_VALID_SELECTION?.([...s.selected,person])) return fail(s,'名單已變更，請重新開啟簽辦。');
          s.selected.push(person);
          render(s);
          place();
        });
        const raw = stored.gwConfig?.templates;
        s.templates = templates.map((t, i) => {
          const value = snapshot(t);
          if (raw?.length && JSON.stringify(value) !== JSON.stringify(snapshot(raw[i]))) return null;
          return value;
        });
        s.labels = templates.map(t => typeof t?.label === 'string' ? t.label : '');
        s.recommended = root.GW_RECOMMEND_TEMPLATE?.(templates, subject)?.index;
        s.autoSend = box.checked = stored.ntpcAutoSend !== false;
        box.disabled = false;
        box.addEventListener('click', async e => {
          if (!e.isTrusted || s.job || s.busy || session !== s) { e.preventDefault(); return; }
          const selected = box.checked;
          s.busy = box.disabled = picker.disabled = true;
          s.list.replaceChildren();
          s.note.textContent = '正在記住傳送方式…';
          try {
            await chrome.storage.local.set({ntpcAutoSend:selected});
            if (session !== s) return;
            s.autoSend = box.checked = selected;
            s.busy = box.disabled = false;
            render(s);
            place();
          } catch { fail(s, '無法儲存傳送方式，請重新開啟簽辦。'); }
        });
        render(s);
        place();
      } catch { fail(s, '無法讀取簽辦設定，請重新整理。'); }
    }
    trigger.addEventListener('click', e => {
      if (!e.isTrusted || trigger.disabled) return;
      if (session) close();
      else open();
    });
    return {close, destroy, busy:(manual=false)=>manual ? !!(session?.busy || session?.job || session?.selected.length) : !!session};
  }

  root.GW_NTPC_MENU = Object.freeze({ mount });
})(globalThis);
