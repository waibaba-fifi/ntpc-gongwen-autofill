// 清單只使用呼叫端已核對的列。複製時重新核對畫面，不將文號或主旨送往背景或寫進偏好。
(function (root) {
  'use strict';
  const mounted = new WeakMap();
  const buttons = ['post','save','email','sign','archive'];
  const prefs = ['odisHidden','odisCompact','gwConfig'];
  const css = `
    .gw-ntpc-tools,.gw-ntpc-copy,.gw-ntpc-copy-group { display:inline-flex;align-items:center;flex-wrap:wrap;gap:4px; }
    .gw-ntpc-tools { display:flex;padding:4px 12px;background:#edf6f3;color:#214c42;gap:6px; }
    .gw-ntpc-tools,.gw-ntpc-copy { font:13px/1.5 "Microsoft JhengHei",sans-serif;vertical-align:middle; }
    .gw-ntpc-tools button,.gw-ntpc-copy button { appearance:none;cursor:pointer;white-space:nowrap;
      font:inherit;border:1px solid #6c9787;border-radius:5px;padding:2px 7px;color:#164938;background:#fff; }
    .gw-ntpc-copy { color:#31574c;font-size:12px;gap:3px; }
    .gw-ntpc-copy button { padding:1px 5px; }
    .gw-ntpc-inbox > .gw-ntpc-copy {
      display:grid;grid-template-columns:minmax(0,1fr);min-width:0;width:100%;gap:3px;
    }
    .gw-ntpc-inbox > .gw-ntpc-copy, .gw-ntpc-inbox > .gw-ntpc-copy :is(span,button) {
      box-sizing:border-box;font:12px/1.4 "Microsoft JhengHei",sans-serif!important;text-align:center;
    }
    .gw-ntpc-inbox .gw-ntpc-copy-group {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px;}
    .gw-ntpc-inbox .gw-ntpc-copy button {min-width:0;min-height:24px;width:100%;padding:1px 0;white-space:normal;}
    .gw-ntpc-inbox .gw-ntpc-copy-group button:last-child {grid-column:1/-1;}
    .gw-ntpc-tools button:enabled:hover,.gw-ntpc-copy button:enabled:hover { background:#dcf2e9; }
    .gw-ntpc-tools button[aria-pressed=true],.gw-ntpc-copy button[aria-expanded=true] { color:#fff;background:#185d4b; }
    .gw-ntpc-tools button[aria-pressed=true]:hover,.gw-ntpc-copy button[aria-expanded=true]:hover { background:#0c4637; }
    .gw-ntpc-tools button:focus-visible,.gw-ntpc-copy button:focus-visible { outline:2px solid #ad5300;outline-offset:2px; }
    .gw-ntpc-tools button:disabled { color:#526861;background:#e6eeeb;cursor:default; }
    .gw-ntpc-more { min-width:0;max-width:100%; }
    .gw-ntpc-more > summary { cursor:pointer;display:list-item;width:max-content;
      padding:2px 7px;border:1px solid #6c9787;border-radius:5px;background:white;color:#164938; }
    .gw-ntpc-more > summary:hover { background:#dcf2e9; }
    .gw-ntpc-more[open] { order:2;flex-basis:100%; }
    .gw-ntpc-more[open] > summary { background:#185d4b;color:white; }
    .gw-ntpc-more .gw-case-actions { display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:6px 0 2px; }
    .gw-ntpc-more .gw-ntpc-case { box-sizing:border-box;min-width:0;width:min(32em,100%);font:inherit;
      background:white;color:#164938;border:1px solid #6c9787;border-radius:5px;padding:3px 5px; }
    .gw-ntpc-more :is(summary,select):focus-visible { outline:2px solid #ad5300;outline-offset:2px; }
    .gw-ntpc-copy [hidden],.gw-btns[data-ntpc-hide~="row"],
    .gw-btns[data-ntpc-hide~="sign"] :is(.gw-ntpc-sign,.gw-ntpc-review,.gw-btn.sign),
    .gw-btns[data-ntpc-hide~="post"] .gw-btn.post,.gw-btns[data-ntpc-hide~="save"] .gw-btn.save,
    .gw-btns[data-ntpc-hide~="email"] :is(.gw-btn.email,.gw-mail-group),.gw-btns[data-ntpc-hide~="archive"] .gw-btn.archive { display:none!important; }
  `;
  const clean = text => typeof text === 'string' ? text.trim().replace(/\s+/g,' ') : '';
  const read = el => clean(el.innerText || el.textContent);
  const text = (el,value) => { if (el.textContent !== value) el.textContent = value; };
  const attr = (el,key,value) => { if (el.getAttribute(key) !== value) el.setAttribute(key,value); };
  const hide = (el,value) => { if (el.hidden !== value) el.hidden = value; };
  const tab = doc => {
    const active = doc.querySelectorAll('#tblHead input.glossyButtonHover');
    if (active.length !== 1) return '';
    const name = active[0].value.replace(/\s+/g,'').replace(/[(（【\[]\d+件?[)）】\]]$/,'');
    return /^(承辦|內會|已決待發|已決待歸|待審核|待分文|改分|會辦陳核|可取消決行)$/.test(name) ? name : '';
  };
  function pageSummary(label,entries) {
    const lines = ['【' + (label || '公文清單') + '｜共 ' + entries.length + ' 件】'];
    entries.forEach(({docNo,subject,date},i) => {
      // 同清單解析器，保留有明確限辦時間的日期。
      const due = /^\d{2,4}([/-])\d{1,2}\1\d{1,2}(?: (?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)?$/.test(date)
        ? '（限辦 ' + date + '）' : '';
      lines.push((i+1) + '. ' + docNo + due + ' ' + subject);
    });
    return lines.join('\n');
  }
  function mount(doc,bar,getEntries,openPreview,openMail) {
    mounted.get(doc)?.destroy();
    const win = doc.defaultView, storage = root.chrome?.storage;
    const rows = new Map(), changed = new Set();
    const settings = {odisCompact:false,odisHidden:false,gwConfig:root.GW_UI_BUTTONS || {}};
    let ended = false, active = null, lastTab = '', copying = false, more = null;
    const add = (host,tag,cls,label) => {
      const el = doc.createElement(tag);
      if (cls) el.className = cls;
      if (label) el.textContent = label;
      host.append(el);
      return el;
    };
    const shield = host => {
      for (const type of ['pointerdown','mousedown','mouseup','dblclick','click','keydown'])
        host.addEventListener(type,e=>e.stopPropagation());
    };
    function button(host,caption,title,fn) {
      const b = add(host,'button','',caption);
      b.type = 'button';
      b.title = title;
      b.addEventListener('click',e=>{
        e.preventDefault();
        e.stopPropagation();
        if (e.isTrusted && !ended && !b.disabled && b.isConnected && bar.isConnected) fn();
      });
      return b;
    }
    // 狀態列由 odis.js 維護。工具列是相鄰的獨立節點，重讀時不改寫狀態列或文號連結。
    const style = add(doc.head || doc.documentElement,'style','',css);
    const tools = doc.createElement('div');
    tools.className = 'gw-ntpc-tools';
    tools.setAttribute('role','group');
    tools.setAttribute('aria-label','公文清單工具');
    shield(tools);
    const copyPage = button(tools,'複製清單','複製本頁文號、限辦日期及主旨',()=>copy(null,'page'));
    const compact = button(tools,'精簡','收合每列的複製按鈕',()=>toggle('odisCompact'));
    const toggleRows = button(tools,'隱藏','顯示或隱藏每列的小幫手按鈕',()=>toggle('odisHidden'));
    const status = add(tools,'span');
    status.setAttribute('role','status');
    const stats=root.GW_NTPC_STATS?.mount(doc,tools);
    function closeGroup() {
      if (!active) return;
      const old = active;
      active = null;
      paint(old);
    }
    function paint(row) {
      const small = settings.odisCompact;
      const hidden = buttons.filter(k=>settings.gwConfig[k] === false);
      if (settings.odisHidden) hidden.push('row');
      const flags = hidden.join(' ');
      if (flags) attr(row.wrap,'data-ntpc-hide',flags);
      else if (row.wrap.hasAttribute('data-ntpc-hide')) row.wrap.removeAttribute('data-ntpc-hide');
      if (!row.host) {
        if (row.wrap.hasAttribute('data-ntpc-compact')!==small)
          row.wrap.toggleAttribute('data-ntpc-compact',small);
        return;
      }
      hide(row.label,small);
      hide(row.trigger,!small);
      hide(row.group,small && active !== row);
      attr(row.trigger,'aria-expanded',String(active===row));
    }
    function reflect() {
      closeGroup();
      text(compact,settings.odisCompact ? '展開' : '精簡');
      compact.title = lastTab==='承辦' ? (settings.odisCompact ? '還原承辦列按鈕間距' : '縮小承辦列按鈕間距') :
        settings.odisCompact ? '展開每列的複製按鈕' : '收合每列的複製按鈕';
      attr(compact,'aria-pressed',String(settings.odisCompact));
      text(toggleRows,settings.odisHidden ? '顯示' : '隱藏');
      attr(toggleRows,'aria-pressed',String(!settings.odisHidden));
      for (const row of rows.values()) paint(row);
    }
    function toggle(key) {
      changed.add(key);
      settings[key] = !settings[key];
      reflect();
      const failed = () => { if (!ended) text(status,'本頁已切換，未能儲存顯示偏好。'); };
      try {
        if (storage?.local) Promise.resolve(storage.local.set({[key]:settings[key]})).catch(failed);
        else failed();
      } catch { failed(); }
    }
    function preference(key,value) {
      settings[key] = key==='gwConfig'
        ? Object.fromEntries(buttons.map(k=>[k,value?.uiButtons?.[k] !== false]))
        : value === true;
    }
    function sync(delta,area) {
      if (ended || area !== 'local') return;
      let update = false;
      for (const key of prefs) if (Object.hasOwn(delta,key)) {
        changed.add(key);
        preference(key,delta[key].newValue);
        update = true;
      }
      if (update) reflect();
    }
    function copyButtons(group,choose) {
      for (const [kind,caption] of [['number','文號'],['subject','主旨'],['both','文號＋主旨']]) {
        const b = button(group,caption,'複製'+caption,()=>choose(kind));
        b.setAttribute('aria-label','複製'+caption);
      }
    }
    function addRow(item,clerk) {
      if (clerk) {
        const row={wrap:item.wrap};
        rows.set(item.wrap,row);
        return row;
      }
      const host = add(item.wrap,'span','gw-ntpc-copy');
      shield(host);
      const row = {wrap:item.wrap,host};
      row.trigger = button(host,'複製','展開複製選項',()=>{
        const opened = row===active;
        closeGroup();
        if (!opened && settings.odisCompact && !settings.odisHidden) {
          active = row;
          paint(row);
        }
      });
      row.label = add(host,'span','','複製');
      row.group = add(host,'span','gw-ntpc-copy-group');
      copyButtons(row.group,kind=>copy(row,kind));
      host.addEventListener('keydown',e=>{
        if (e.key==='Escape' && active===row) { closeGroup(); row.trigger.focus(); }
      });
      rows.set(item.wrap,row);
      return row;
    }
    function remove(row) {
      if (active===row) active=null;
      row.host?.remove();
      row.wrap.removeAttribute('data-ntpc-hide');
      row.wrap.removeAttribute('data-ntpc-compact');
      rows.delete(row.wrap);
    }
    function current() {
      if (ended || !bar.isConnected) return [];
      try {
        const list = getEntries(), ids = new Set(), items = [];
        if (!Array.isArray(list)) return [];
        for (const entry of list) {
          const {tr,link,numberCell,wrap,docNo,subjectCell,dueCell} = entry;
          const subject = clean(entry.subject), date = clean(entry.date);
          if (tr?.ownerDocument !== doc || !tr.isConnected || tr.closest('[hidden],[aria-hidden=true],[inert],[aria-busy=true]') ||
              !tr.contains(numberCell) || wrap.parentNode!==numberCell || !numberCell.contains(link) ||
              typeof docNo!=='string' || !/^\d{10}$/.test(docNo) || read(link)!==docNo || ids.has(docNo) ||
              !subject || (subjectCell && (!tr.contains(subjectCell) || read(subjectCell)!==subject))) return [];
          if (dueCell && date && date !== '待核對') {
            if (!tr.contains(dueCell)) return [];
            const present = [...dueCell.childNodes].filter(n=>!n.classList?.contains('gw-due-pill'))
              .map(n=>n.nodeName==='BR' ? ' ' : n.innerText ?? n.textContent).join('');
            if (clean(present)!==date) return [];
          }
          ids.add(docNo);
          items.push({tr,link,wrap,docNo,subject,date,entry});
        }
        return items.sort((a,b)=>a.tr.compareDocumentPosition(b.tr) & 4 ? -1 : 1);
      } catch { return []; }
    }
    const same = (first,item) => first && ['tr','link','wrap','docNo','subject','date'].every(k=>first[k]===item[k]);
    const still = item => {
      const row = rows.get(item.wrap);
      return row && (row.host ? row.host.parentNode===item.wrap : ['承辦','已決待歸','待審核','會辦陳核'].includes(lastTab)) && same(row.item,item);
    };
    // 承辦列保持三個主要操作。上方選單按畫面順序列案，換頁、換列即撤銷原入口。
    function moreTools(items,page) {
      if (more && more.host.parentNode===tools && items.length===more.items.length &&
          items.every((item,i)=>same(more.items[i],item))) return;
      const old=more;
      old?.host.remove();
      more=null;
      if (!items.length) return;
      const host=add(tools,'details','gw-ntpc-more');
      const summary=add(host,'summary','','更多工具');
      const actions=add(host,'div','gw-case-actions');
      const picker=add(actions,'select','gw-ntpc-case');
      picker.setAttribute('aria-label','選擇要轉寄、預覽或複製的公文');
      const label=item=>item.docNo+'｜'+item.subject+'（限辦 '+item.date+'）';
      for (const item of items) add(picker,'option','',label(item)).value=item.docNo;
      const previous=old?.items[old.picker.selectedIndex];
      if (previous && items.some(item=>same(previous,item))) {
        picker.value=previous.docNo;
        host.open=old.host.open;
      }
      more={host,picker,items};
      const selected=()=>{
        const option=picker.options[picker.selectedIndex], item=items[picker.selectedIndex];
        if (ended || host!==more?.host || !host.isConnected || !bar.isConnected ||
            !item || option.value!==item.docNo || option.textContent!==label(item) ||
            tab(doc)!==page || !still(item)) return null;
        return rows.get(item.wrap);
      };
      if(openMail){
        const mail=add(actions,'button','gw-ntpc-mail','轉寄與日曆');
        mail.type='button';
        mail.title='直接開啟同案原函的轉寄草稿與附件選單，不寄信';
        mail.setAttribute('aria-haspopup','dialog');
        // uiButtons.email 是原版每列按鈕的偏好。新北版只在工具選單提供此入口。
        mail.addEventListener('click',e=>{
          e.preventDefault();e.stopPropagation();
          const row=selected(),entry=row?.item.entry;
          const valid=()=>host.open && host.contains(mail) && !mail.hidden &&
            selected()?.item.entry===entry;
          if(e.isTrusted && row && !mail.disabled && valid())return openMail(entry,mail,valid,status);
        });
      }
      if (openPreview && page==='承辦') {
        const preview=add(actions,'button','gw-ntpc-preview','擬辦預覽');
        preview.type='button';
        preview.setAttribute('aria-haspopup','dialog');
        preview.addEventListener('click',e=>{
          e.preventDefault();
          e.stopPropagation();
          const row=selected();
          if (row && host.contains(preview)) openPreview(row.item.entry,preview);
        });
      }
      const group=add(actions,'span','gw-ntpc-copy');
      add(group,'span','','複製');
      copyButtons(group,kind=>{
        const row=selected();
        if (row) copy(row,kind);
      });
      host.addEventListener('keydown',e=>{
        if (e.key==='Escape') {host.open=false;summary.focus();}
      });
    }
    async function copy(row,kind) {
      if (copying || !tools.isConnected || (row?.host && (row.group.hidden || settings.odisHidden))) return;
      const items = current(), page = tab(doc);
      if (lastTab!==page || !items.length || items.length!==rows.size || !items.every(still) ||
          (row && rows.get(row.wrap)!==row)) {
        text(status,'清單已變更，請重新核對後再複製。');
        return;
      }
      const item = row?.item;
      const payload = !item ? pageSummary(page,items) : kind==='number' ? item.docNo :
        kind==='subject' ? item.subject : item.docNo + '｜' + item.subject;
      copying = true;
      try {
        await win.navigator.clipboard.writeText(payload);
        if (!ended) text(status,item ? '已複製'+({number:'文號',subject:'主旨',both:'文號＋主旨'})[kind] :
          '已複製 '+items.length+' 件');
      } catch {
        if (!ended) text(status,'未能寫入剪貼簿，請檢查瀏覽器權限。');
      } finally {
        copying = false;
        if (row && row===active && !ended) { closeGroup(); row.trigger.focus(); }
      }
    }
    function outside(e) { if (active && !active.host.contains(e.target)) closeGroup(); }
    function refresh() {
      if (ended) return;
      if (bar.isConnected) {
        if (bar.parentNode !== tools.parentNode || !(bar.compareDocumentPosition(tools) & 4)) bar.after(tools);
      } else tools.remove();
      const page = tab(doc), items = current();
      const clerk=page==='承辦' || page==='已決待歸' || items.some(x=>x.wrap.classList.contains('gw-ntpc-manager'));
      const keep = new Set(items.map(item=>item.wrap));
      for (const row of rows.values()) if (!keep.has(row.wrap) || page!==lastTab ||
          (row.host && row.host.parentNode!==row.wrap)) remove(row);
      for (const item of items) {
        const row = rows.get(item.wrap) || addRow(item,clerk);
        row.item = item;
        paint(row);
      }
      moreTools(clerk ? items : [],page);
      if (page!==lastTab) { lastTab=page; reflect(); text(status,''); }
      if (copyPage.disabled !== !items.length) copyPage.disabled = !items.length;
    }
    function destroy() {
      if (ended) return;
      ended = true;
      for (const row of rows.values()) remove(row);
      doc.removeEventListener('pointerdown',outside,true);
      try { storage?.onChanged?.removeListener(sync); } catch { /* 擴充功能重載 */ }
      stats?.destroy();
      more=null;
      style.remove();
      tools.remove();
      mounted.delete(doc);
    }
    const api = Object.freeze({refresh,destroy,busy:()=>copying});
    mounted.set(doc,api);
    doc.addEventListener('pointerdown',outside,true);
    reflect();
    refresh();
    try {
      storage?.onChanged?.addListener(sync);
      Promise.resolve(storage?.local?.get(prefs)).then(values=>{
        if (ended || !values) return;
        for (const k of prefs) if (!changed.has(k) && Object.hasOwn(values,k)) preference(k,values[k]);
        reflect();
      }).catch(()=>{});
    } catch { /* 使用目前頁面偏好 */ }
    return api;
  }
  root.GW_NTPC_LIST_TOOLS = Object.freeze({mount});
})(globalThis);
