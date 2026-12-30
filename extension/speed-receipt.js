// SPEED 會畢沿用、決行批示及附件下載區。送出結果只由本次原站通知處理。
(function (root) {
  'use strict';
  const blocked = [
    '.comment-text-input', '#flow-opinion-input', '#unit-opinion-input', '[contenteditable]:not([contenteditable=false])',
    'input', 'textarea', 'select', '[role=textbox]', 'script', 'style', 'iframe', 'template',
  ].join(',');
  const clean = text => text.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').trim();
  const compact = text => text.normalize('NFKC').replace(/\s+/g, '');
  const raw = el => clean(el.innerText ?? el.textContent);
  const all = (el, selector) => [...el.querySelectorAll(selector)];
  const only = nodes => nodes.length === 1 ? nodes[0] : null;
  function visible(el) {
    return rendered(el,null);
  }
  function rendered(el,mask) {
    if (!el?.isConnected || !el.getClientRects().length ||
        el.closest('[hidden],[inert],[aria-busy=true]') || el.closest('[aria-hidden=true]')!==mask) return false;
    if (el.checkVisibility) return el.checkVisibility({ visibilityProperty:true, opacityProperty:true });
    for (let p = el; p; p = p.parentElement) {
      const style = el.ownerDocument.defaultView.getComputedStyle(p);
      if (style.display === 'none' || style.visibility !== 'visible' ||
          style.opacity === '0' || style.contentVisibility === 'hidden') return false;
    }
    return true;
  }
  function identity(doc, docNo) {
    if (!/^\d{10}$/.test(docNo) || !doc.body?.matches('body.editor-normal:not(.editor-read-doc)') ||
        doc.defaultView !== doc.defaultView.top) return null;
    const heading = only(all(doc, 'div.noselect.desktop-title').filter(visible));
    const source = only(all(doc, '.ContentEditor').filter(visible));
    if (!heading || !source || heading.querySelector(blocked) || heading.closest(blocked)) return null;
    const text = raw(heading).replace(/[\u200b\ufeff]/g, '');
    if (text.match(/公\s*文\s*文\s*號(?:\s*[:：]\s*|\s+)(\d{10})(?!\d)/)?.[1] !== docNo) return null;
    return {heading, source};
  }

  // 意見可能以文字、換行或分段呈現。保留換行及標點，避免只比前幾個字。
  function multiline(el,more=null) {
    let content = '';
    function walk(parent) {
      for (const child of parent.childNodes) {
        if(child===more)continue;
        if (child.nodeType === 3) content += child.data;
        else if (child.nodeType === 1) {
          if (child.matches('br')) { content += '\n'; continue; }
          if (!child.matches('div,p,span,b,i,strong,u,font,em')) return false;
          const block = child.matches('div,p');
          if (block && content && !content.endsWith('\n')) content += '\n';
          if (!walk(child)) return false;
          if (block && !content.endsWith('\n')) content += '\n';
        }
      }
      return true;
    }
    if (el.querySelector(blocked) || !walk(el)) return null;
    return clean(content);
  }

  // 系統顯示臺灣時間，精確至分鐘。避免舊意見在列表重繪後被誤認成本次結果。
  function minute(value) {
    const parts = /^(\d{3,4})\/(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(value);
    if (!parts) return null;
    const year = Number(parts[1]) + (parts[1].length === 3 ? 1911 : 0);
    const [, ,month,day,hour,min] = parts.map(Number);
    const local = new Date(Date.UTC(year, month - 1, day, hour, min));
    if (local.getUTCFullYear() !== year || local.getUTCMonth() !== month - 1 ||
        local.getUTCDate() !== day || local.getUTCHours() !== hour || local.getUTCMinutes() !== min) return null;
    return local.getTime() - 8 * 60 * 60 * 1000;
  }

  // 使用 SPEED 本身的承辦類別與已存意見節點，不搜尋全頁，也不使用簽核流程列表。
  // 展開控制項不屬於原擬辦文字。
  function sentContent(body) {
    const more=body.lastElementChild;
    if(!more?.matches('a,span[role=button]') || !/^(?:\.{3}|…)?顯示全部$/.test(compact(more.textContent)) ||
       more.querySelector(blocked))return multiline(body);
    for(let next=more.nextSibling;next;next=next.nextSibling)if(next.textContent.trim())return null;
    return multiline(body,more);
  }
  function returned(doc,docNo,returnedCase,snapshot,why){
    try{
      if(!returnedCase || !identity(doc,docNo))return null;
      const existing=root.GW_SPEED_OPINION.existing?.(doc);
      if(existing)return existing;
      const rows=all(doc,'.aside-mod.comment-list.active .comment-list-group > li.comment-type-2 > .commtent-list-item-body');
      // 有多筆時取日期較新的承辦意見，缺日期時保留原站順序。
      const stamp=body=>minute(body.parentElement.querySelector('.comment-info .date')?.textContent?.trim()||'')||0;
      for(const body of [...rows].sort((a,b)=>stamp(b)-stamp(a))){
        if(!visible(body) || body.closest(blocked+',.ContentEditor') || body.querySelector(blocked))continue;
        const text=sentContent(body) || raw(body).replace(/(?:\.{3}|…)?顯示全部$/,'').trim();
        if(text)return Object.freeze({text,returned:true,matches:()=>!!identity(doc,docNo)});
      }
      why?.('returnDraft');
    }catch{ /* 原站仍在建立意見欄 */ }
    return null;
  }

  // SPEED 原函欄名可能由 CSS 產生。沒有「附件」欄和有欄位但明載無附件分開處理。
  function declaration(source) {
    const labels = [];
    for (const el of all(source, ':scope > :not(ul),:scope > ul > li')) {
      if (!visible(el) || el.matches('.RecipientLineheight,.Signature') || el.closest(blocked) || el.querySelector(blocked)) continue;
      const css = el.ownerDocument.defaultView.getComputedStyle(el,'::before').content || '';
      const before = /^(none|normal)$/.test(css) ? '' : css.replace(/^["']|["']$/g,'');
      const label = x => compact(x).replace(/:$/,'');
      const aria = label(el.getAttribute('aria-label') || '');
      const pseudo = label(before);
      const value = raw(el);
      const inline = /^附\s*件\s*[：:]/.test(value);
      if (!inline && pseudo !== '附件' && aria !== '附件') continue;
      labels.push(value.replace(/^附\s*件\s*[：:]/, '').trim());
    }
    return labels.find(portalLine) || labels.find(Boolean) || labels[0] || null;
  }

  // 收合的列也要比對。只取同案 SPEED 連結上的原檔名，不儲存網址、不下載。
  function linkedFile(anchor,docNo) {
    const href=anchor.getAttribute('href');
    if(href===null)return ''; // 舊版僅提供代碼，仍須逐件核對附件表格。
    try {
      const url=new URL(href,anchor.ownerDocument.baseURI);
      const names=url.searchParams.getAll('fileName'), numbers=url.searchParams.getAll('docNumber');
      if(url.origin!=='https://doc2-4.ntpc.gov.tw' || url.username || url.password ||
         !/^\/SPEED30\/EditorFileIO\/Download\/[^/]+\/?$/i.test(url.pathname) ||
         numbers.length!==1 || numbers[0]!==docNo || names.length!==1)return null;
      const name=names[0].normalize('NFC');
      return name && name===name.trim() && !/[\/\\\x00-\x1f\x7f]/.test(name) ? name : null;
    }catch{return null;}
  }
  // 只有新北固定下載區提示可把「承」的參考附件視為補回的來文。
  // 來源章在 ::before，不在 innerText。會辦、核判及無從識別的附件留在 SPEED。
  const portalMarker=/請至附件下載區https:\/\/doc2-attach\.ntpc\.gov\.tw\/ntpc_sodatt\/?下載檔案[,、;]?驗證碼:/i;
  const portalLine=value=>portalMarker.test(compact(value));
  const pseudo=el=>(el.ownerDocument.defaultView.getComputedStyle(el,'::before').content||'').replace(/^["']|["']$/g,'').trim();
  const checkedPortal=new WeakMap();
  // 本次補附已由原站回報存檔成功，側欄可能仍在重畫。
  const savedPortals=new WeakMap();
  function portalSaved(doc,no){savedPortals.set(doc,{no,time:Date.now()});}
  function justSaved(doc,no){
    const saved=savedPortals.get(doc);
    return saved?.no===no && Date.now()-saved.time<180000;
  }
  function portalInfo(source,docNo,field=declaration(source)){
    if(!field || !portalLine(field))return null;
    const doc=source.ownerDocument;
    const title=only(all(doc,'div.noselect.desktop-title').filter(visible));
    const current=title && raw(title).match(/公\s*文\s*文\s*號\s*[:：]?\s*(\d{10})(?!\d)/)?.[1];
    const rows=[], links=new Set();
    // 說明項次不是附件件數，查過下載區才知道是否齊全。
    const expected=0;
    const invalid={rows:[],expected,ready:false,invalid:true};
    if(!current || docNo && current!==docNo || !source.isConnected ||
       only(all(doc,'.ContentEditor').filter(visible))!==source)return invalid;
    for(const label of all(doc,'.doc-item-info.u-scrollable > .doc-sub-list.dropdown-menu > li.doc-sub-list-item > span.doc-sub-list-content > span.doc-sub-list-label')){
      if(compact(raw(label)).replace(/:$/,'')!=='參考附件' || pseudo(label)!=='承')continue;
      const row=label.closest('li'),list=row.parentElement;
      const incoming=only(all(list.parentElement,':scope > .doc-title'));
      if(!incoming || !/^來文\d*$/.test(compact(raw(incoming))))continue;
      const anchor=only(all(label.parentElement,':scope > a[href]'));
      const button=only(all(row,'.doc-sub-list-btn-list > button.icon-download'));
      if(!anchor || !button || row.closest('.ContentEditor,[aria-busy=true],'+blocked) ||
         row.querySelector(blocked) || /上傳中|未上傳|待上傳|上傳失敗|待存檔|刪除中/.test(raw(row)) ||
         [anchor,button].some(e=>e.closest('[disabled],[inert],[aria-disabled=true],.disabled,.k-disabled') ||
           e.matches(':disabled,[hidden],[aria-hidden=true]')) || row.matches('[hidden],[aria-hidden=true]'))continue;
      const name=linkedFile(anchor,current);
      if(!name)continue;
      const href=anchor.getAttribute('href');
      const key=new URL(href,doc.baseURI);key.hash='';
      if(links.has(key.href))continue;
      links.add(key.href);
      rows.push({anchor,button,code:name,name,reference:true,href});
    }
    const checked=checkedPortal.get(source);
    const remaining=rows.map(r=>r.name.toLowerCase());
    const verified=justSaved(doc,current) || checked?.field===field && checked.no===current && checked.names.length &&
      checked.names.every(n=>{const i=remaining.indexOf(n.toLowerCase());if(i<0)return false;remaining.splice(i,1);return true;});
    return {rows,expected:verified?(checked?.names.length??rows.length):expected,ready:!!verified};
  }
  function portalRequest(source,no){
    const field=declaration(source),state=portalInfo(source,no,field);
    if(!state || state.ready || state.invalid)return null;
    const token=compact(field).split(portalMarker)[1]?.match(/^([A-Z0-9_-]+)/i)?.[1];
    const entry=only(all(source,':scope > div').filter(el=>visible(el) &&
      /^發文字號:/.test(compact(pseudo(el)+raw(el))) && !el.querySelector(blocked)));
    const post=entry && compact(raw(entry)).match(/第(\d+[A-Z0-9]*)號/i)?.[1];
    return token && post ? {post,token} : null;
  }
  function verifyPortal(source,no,names){
    const field=declaration(source),info=portalInfo(source,no,field);
    if(!info || info.invalid || !names.length)return false;
    const pending=info.rows.map(r=>r.name);
    for(const n of names){const i=pending.indexOf(n);if(i<0)return false;pending.splice(i,1);}
    checkedPortal.set(source,{field,no,names:[...names]});
    return true;
  }
  function decision(doc) {
    // 核判以原站角色欄為準，不依賴時間格式、頁籤樣式或承辦資料。
    const rows=all(doc,'.aside-mod.comment-list.active .comment-list-group > li.comment-type-4')
      .filter(r=>visible(r) && !r.closest(blocked+',.ContentEditor,.flow-list') && !r.querySelector(blocked));
    const body=rows.map(r=>r.querySelector('.commtent-list-item-body')).find(el=>el && visible(el));
    if(!body)return;
    const note=sentContent(body) || raw(body).replace(/(?:\.{3}|…)?顯示全部$/,'').trim();
    if(!note || /^[-—…]+$/.test(note))return;
    return note;
  }
  root.GW_SPEED_RECEIPT = Object.freeze({declaration,decision,returned,portalInfo,portalRequest,verifyPortal,portalLine,portalSaved});
})(globalThis);
