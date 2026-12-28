// SPEED 存檔後唯讀核對。只接受本次操作前後的同案資料，不以輸入框或成功提示代替歷程。
(function (root) {
  'use strict';
  const captures = new WeakMap();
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
    if (text.match(/\d{10}/g)?.length !== 1 || text.match(/公\s*文\s*文\s*號/g)?.length !== 1 ||
        text.match(/公\s*文\s*文\s*號(?:\s*[:：]\s*|\s+)(\d{10})(?!\d)/)?.[1] !== docNo) return null;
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
    if (typeof el.innerText === 'string') {
      let displayed=clean(el.innerText);
      const label=more && raw(more);
      if(label && displayed.endsWith(label))displayed=clean(displayed.slice(0,-label.length));
      if(displayed!==clean(content))return null;
    }
    return clean(content);
  }

  // 系統顯示臺灣時間，精確至分鐘。避免舊意見在列表重繪後被誤認成本次結果。
  function minute(value) {
    const parts = /^(\d{3,4})\/(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2})$/.exec(value);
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
  function history(doc, text,shown=visible) {
    const panel = only(all(doc, '.aside-mod.comment-list.active').filter(p=>shown(p) &&
      p.querySelector(':scope > .aside-mod-content > ul.comment-list-group')));
    if (!panel || panel.closest(blocked + ',.ContentEditor')) return null;
    const tags = all(panel, '.comment-filter .tag.comment-type-2');
    if (tags.some(el => compact(raw(el)) !== '承辦')) return null;
    const list = only(all(panel, ':scope > .aside-mod-content > ul.comment-list-group'));
    if (!list) return null;
    const rows = all(list, ':scope > li.comment-list-item.comment-type-2');
    const records = [];
    for (const row of rows) {
      if (!shown(row) || row.querySelector(blocked)) return null;
      const info = only(all(row, '.commtent-list-item-head .comment-info'));
      const body = only(all(row, ':scope > div.commtent-list-item-body'));
      if (!info || !shown(body)) return null;
      const dep = only(all(info, ':scope > span.dep'));
      const author = only(all(info, ':scope > span.dep + span.author'));
      const date = only(all(info, ':scope > span.date'));
      if (![dep,author,date].every(shown) || !raw(dep) || !raw(author)) return null;
      const at = minute(raw(date));
      const content = multiline(body);
      if (at === null || content === null) return null;
      records.push({content,key:JSON.stringify([raw(dep),raw(author),at]), owner:JSON.stringify([raw(dep),raw(author)]),
        at, matches:content === text});
    }
    return records;
  }

  function currentRecord(rows) {
    if (!rows?.length) return null;
    const latest = Math.max(...rows.map(r => r.at));
    const current = only(rows.filter(r => r.at === latest));
    return current?.matches ? current : null;
  }

  function retainedOpinion(doc, text) {
    const field = only(all(doc, '#flow-opinion-input'));
    return !!field?.matches('.comment-text-input > div.comment-text-input-area[contenteditable=true]') &&
      visible(field) && !field.closest('.aside-mod.comment-list,.ContentEditor') && multiline(field) === text;
  }

  // 會畢沿用的是原站既有擬辦。只取承辦類別供面板顯示，不重寫空欄，不讀簽核流程或時間。
  function returned(doc,docNo,returnedCase,snapshot,why){
    try{
      const blank=masked=>root.GW_SPEED_OPINION.unchangedBlank(doc,snapshot,masked);
      if(!returnedCase || !identity(doc,docNo) || !blank(false))return null;
      const rows=all(doc,'.aside-mod.comment-list.active .comment-list-group > li.comment-type-2 > .commtent-list-item-body');
      // 有多筆時取日期較新的承辦意見，缺日期時保留原站順序。
      const stamp=body=>minute(body.parentElement.querySelector('.comment-info .date')?.textContent?.trim()||'')||0;
      for(const body of [...rows].sort((a,b)=>stamp(b)-stamp(a))){
        if(!visible(body) || body.closest(blocked+',.ContentEditor') || body.querySelector(blocked))continue;
        const text=sentContent(body) || raw(body).replace(/(?:\.{3}|…)?顯示全部$/,'').trim();
        if(text)return Object.freeze({text,returned:true,matches:masked=>blank(!!masked)});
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
      if ((pseudo && pseudo !== '附件') || (aria && aria !== '附件')) return null;
      labels.push(value.replace(/^附\s*件\s*[：:]/, '').trim());
    }
    return only(labels);
  }

  // 收合的列也要比對。只取同案 SPEED 連結上的原檔名，不儲存網址、不下載。
  function linkedFile(anchor,docNo) {
    const href=anchor.getAttribute('href');
    if(href===null)return ''; // 舊版僅提供代碼，仍須逐件核對附件表格。
    try {
      const url=new URL(href,anchor.ownerDocument.baseURI);
      const names=url.searchParams.getAll('fileName'), numbers=url.searchParams.getAll('docNumber');
      if(url.origin!=='https://doc2-4.ntpc.gov.tw' || url.username || url.password || url.hash ||
         !/^\/SPEED30\/EditorFileIO\/Download\/[^/]+\/?$/i.test(url.pathname) ||
         numbers.length!==1 || numbers[0]!==docNo || names.length!==1)return null;
      const name=names[0].normalize('NFC');
      return name && name===name.trim() && !/[\/\\\x00-\x1f\x7f]/.test(name) ? name : null;
    }catch{return null;}
  }
  // 只有新北固定下載區提示可把「承」的參考附件視為補回的來文。
  // 來源章在 ::before，不在 innerText。會辦、核判及無從識別的附件留在 SPEED。
  const portalMarker=/請至附件下載區https:\/\/doc2-attach\.ntpc\.gov\.tw\/ntpc_sodatt\/下載檔案[,、;]?驗證碼:/i;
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
    const rows=[], seen=new Set(), links=new Set();
    // 說明項次不是附件件數，查過下載區才知道是否齊全。
    const expected=0;
    const invalid={rows:[],expected,ready:false,invalid:true};
    if(!current || docNo && current!==docNo || !source.isConnected ||
       only(all(doc,'.ContentEditor').filter(visible))!==source)return invalid;
    let owner;
    for(const label of all(doc,'.doc-item-info.u-scrollable > .doc-sub-list.dropdown-menu > li.doc-sub-list-item > span.doc-sub-list-content > span.doc-sub-list-label')){
      if(compact(raw(label)).replace(/:$/,'')!=='參考附件' || pseudo(label)!=='承')continue;
      const row=label.closest('li'),list=row.parentElement;
      const incoming=only(all(list.parentElement,':scope > .doc-title'));
      if(!incoming || !/^來文\d*$/.test(compact(raw(incoming))))continue;
      const anchor=only(all(label.parentElement,':scope > a[href]'));
      const button=only(all(row,'.doc-sub-list-btn-list > button.icon-download'));
      if(!anchor || !button || owner && owner!==list || row.closest('.ContentEditor,[aria-busy=true],'+blocked) ||
         row.querySelector(blocked) || /上傳中|未上傳|待上傳|上傳失敗|待存檔|刪除中/.test(raw(row)) ||
         [anchor,button].some(e=>e.closest('[disabled],[inert],[aria-disabled=true],.disabled,.k-disabled') ||
           e.matches(':disabled,[hidden],[aria-hidden=true]')) || row.matches('[hidden],[aria-hidden=true]'))return invalid;
      const name=linkedFile(anchor,current);
      if(!name || !/\.[a-z0-9]{1,8}$/i.test(name))return invalid;
      if(/內部專用|內部簽|簽辦歷程|簽核歷程|會辦意見|擬辦意見|不公開|不得公開/.test(name+raw(anchor)))continue;
      const href=anchor.getAttribute('href');
      const sequence=new URL(href,doc.baseURI).searchParams.get('Sequence') || href;
      if(seen.has(name.toLowerCase()) || links.has(sequence))return invalid;
      owner=list;
      seen.add(name.toLowerCase());links.add(sequence);
      rows.push({anchor,button,code:name,name,reference:true,href});
    }
    const checked=checkedPortal.get(source);
    const verified=justSaved(doc,current) || checked?.field===field && checked.no===current && checked.names.length &&
      checked.names.every(n=>seen.has(n.toLowerCase()));
    return {rows,expected:verified?(checked?.names.length??rows.length):expected,ready:!!verified};
  }
  function portalRequest(source,no){
    const field=declaration(source),state=portalInfo(source,no,field);
    if(!state || state.ready || state.invalid)return null;
    const token=compact(field).split(portalMarker)[1]?.match(/^(\d{3}[A-Z0-9]{6})(?![A-Z0-9])/i)?.[1];
    const entry=only(all(source,':scope > div').filter(el=>visible(el) &&
      /^發文字號:/.test(compact(pseudo(el)+raw(el))) && !el.querySelector(blocked)));
    const post=entry && compact(raw(entry)).match(/第(\d{10}[A-Z0-9]?)號/i)?.[1];
    return token && post ? {post,token} : null;
  }
  function verifyPortal(source,no,names){
    const field=declaration(source),info=portalInfo(source,no,field);
    if(!info || info.invalid || !names.length || !names.every(name=>info.rows.some(r=>r.name===name)))return false;
    checkedPortal.set(source,{field,no,names:[...names]});
    return true;
  }
  function fileNames(doc,docNo,source=only(all(doc,'.ContentEditor').filter(visible))) {
    const lists = all(doc, '.doc-item-info.u-scrollable > .doc-sub-list.dropdown-menu');
    const names = new Map();
    for (const list of lists) {
      if (list.closest('[aria-busy=true],.ContentEditor,' + blocked)) return null;
      for (const row of all(list, ':scope > li.doc-sub-list-item')) {
        const label = only(all(row, 'span.doc-sub-list-content > span.doc-sub-list-label'));
        if (!label || row.querySelector(blocked)) return null;
        if (compact(raw(label)).replace(/:$/,'') !== '來文附件') continue;
        const anchor = only(all(row, 'a[download]'));
        const button = only(all(row, '.doc-sub-list-btn-list > button.icon-download'));
        if (!anchor || !button || [anchor, button].some(el =>
            el.closest('[disabled],[aria-disabled=true],.disabled,.k-disabled')) ||
            /上傳中|未上傳|待上傳|上傳失敗|待存檔|刪除中/.test(raw(row))) return null;
        const linked=linkedFile(anchor,docNo);
        const download=anchor.getAttribute('download').trim().normalize('NFC');
        const labelText=raw(anchor).normalize('NFC');
        const code=linked && labelText ? labelText : download || labelText;
        if (linked===null || !code || names.has(code) || /[\/\\\r\n]|…|\.{3}/.test(code) ||
            linked && download && download!==linked && download!==code) return null;
        names.set(code,linked);
      }
    }
    const portal=source && portalInfo(source,docNo);
    if(portal){
      if(portal.invalid)return null;
      names.portal=portal;
      for(const item of portal.rows){
        if(names.has(item.code))return null;
        names.set(item.code,item.name);
      }
    }
    return names;
  }

  // 附件清單有時只顯示系統代碼。透過同案已開啟的檔案表格比對每個代碼、原名、大小與類別。
  // 保留所有欄位位置（含 No 隱藏欄），不以列序或猜測的檔名前綴配對。
  function gridFiles(grid, codes) {
    if (!visible(grid) || grid.closest('[aria-busy=true]') ||
        all(grid, '.k-loading-mask').some(visible)) return null;
    const heads = all(grid, 'thead > tr > th');
    const positions = ['Description','FileNameDisplay','Size','AttKind'].map(key =>
      heads.findIndex(cell => cell.getAttribute('data-field') === key));
    if (heads.length !== 8 || positions.some((n,i) => n !== i + 4)) return null;
    const table = only(all(grid, '.k-grid-content > table.k-selectable'));
    if (!table) return null;
    const found = new Map();
    const names = new Set();
    for (const row of all(table, 'tr.k-master-row')) {
      const cells = all(row, ':scope > td');
      if (cells.length !== heads.length || !visible(row)) return null;
      const [code,name,size,kind] = positions.map(i => raw(cells[i]).normalize('NFC'));
      if (kind !== '電子來文附件') continue;
      if (!code || !name || found.has(code) || names.has(name) || !codes.has(code) ||
          (codes.get(code) && codes.get(code)!==name) ||
          !/^\d+(?:\.\d+)?\s*(?:B|KB|MB|GB)$/i.test(size) || !(parseFloat(size) > 0)) return null;
      found.set(code,name);
      names.add(name);
    }
    return found.size === codes.size ? [...names].sort() : null;
  }

  // 新增的附件格式也須逐段排除另取檔案的要求。純手冊參閱提示可略過。
  function downloadRequired(el, t) {
    if (!/下載/.test(t)) return false;
    return !/下載(?:並|及|後)?(?:請)?(?:參閱|參考|查閱|詳閱)[^。;]{0,55}(?:操作手冊|操作指南|操作說明)/.test(t) ||
      /附件|附檔|檔案|簡章|表件|另附|檢附|表單|驗證碼|https?:|www\.|\.[a-z0-9]{2,5}\b/i.test(t) ||
      t.match(/下載/g).length !== 1 || !!el.querySelector('a[href]');
  }
  // 「如文」「如說明」本身不是附件清單。只收同一份原函內明列檔名的檢附段落。
  function bodyListing(source) {
    const lines = [];
    for (const el of all(source, ':scope > ul li')) {
      if (!visible(el) || el.querySelector(blocked)) return null;
      if (el.querySelector('ul')) {
        if ([...el.childNodes].some(n => n.nodeName !== 'UL' && n.textContent.trim())) return null;
        continue;
      }
      const line = raw(el).normalize('NFC');
      const t = compact(line);
      const explicit = /^(?:說明[：:]\s*)?(?:[一二三四五六七八九十０-９0-9]+、\s*)?(?:隨函檢附|隨函附|檢附|附件[：:])\s*[：:]?\s*(.+)$/.exec(line);
      if (!explicit) {
        if (/附檔|附件|檢附|隨函附|另附|\.(?:pdf|docx?|xlsx?|pptx?|od[tspgf]|zip|rar|7z|csv|rtf|txt|png|jpe?g|bmp|gif|webp)\b/i.test(t)) return null;
        continue;
      }
      if (el.querySelector('a[href]') || all(el,':not(br,wbr)').some(n=>!visible(n)) ||
          /[\\\/]|另行|另至|另請|另由|…|\.{3}/.test(line)) return null;
      const listing = explicit[1].replace(/。$/, '').trim();
      if (!/\.[a-z0-9]{2,5}[）)]?$/i.test(listing)) return null;
      lines.push(listing);
    }
    return lines.join('\n');
  }

  const noFiles = notice => /^(?:無|無附件|無附檔|0(?:件|份)?)?[。.]?$/.test(notice);
  function attachments(doc, source, docNo, field=declaration(source), codes=fileNames(doc,docNo)) {
    if(justSaved(doc,docNo))return {key:'saved-'+docNo,codes:new Map(),portal:true,saved:true};
    if (field === null || !codes) return null;
    const notice = compact(field);
    const body = all(source, ':scope > ul').filter(el => visible(el) && !el.querySelector(blocked))
      .map(el => compact(raw(el))).join('\n');
    if(codes.portal){
      if(!codes.portal.ready || ![...codes.values()].every(Boolean) ||
         /(?:附件|附檔|檔案)[^。]{0,30}下載|下載(?:附件|附檔)/.test(body))return null;
      return {key:JSON.stringify([[...codes],codes.portal.rows.map(r=>r.href),field]),codes,portal:true};
    }
    if (/(?:附件|附檔|檔案)(?:.{0,20}(?:另行|另至|另請|另由|下載區|自行下載|下載網址|下載連結|https?:)|[^。]{0,30}下載)|下載(?:附件|附檔)/.test(notice + '\n' + body)) return null;
    const entries = [...codes].sort(([a],[b])=>a<b?-1:a>b?1:0);
    const key = JSON.stringify([field, entries]);
    if (noFiles(notice)) {
      if (codes.size || /(?:檢附|隨函附|附件[一二三四五六七八九十0-9]|詳如附件|如附件)/.test(body)) return null;
      return { key, codes, listing:'' };
    }
    if (!codes.size) return null;
    const fromBody = /^(?:詳)?如(?:文|內文|說明)[。.]?$/.test(notice);
    if ((fromBody || /\.[a-z0-9]{2,5}\s*[（(]/i.test(field)) &&
        all(source, ':scope > ul li').some(el => el.querySelector(blocked) ||
          (!el.querySelector('li') && downloadRequired(el,compact(raw(el)))))) return null;
    // 「如說明三」「檢附相關資料」不是檔名。只認同案來文連結，其他單位加檔不列入。
    const labels=notice.replace(/(\.[a-z0-9]{2,5})\([^()、,;]+\1\)/ig,'$1')
      .match(/\.(?:pdf|docx?|xlsx?|pptx?|od[tsp]|zip|rar|7z|csv|rtf|txt|png|jpe?g)(?![a-z0-9])/ig)||[];
    if(!/另行|另至|另請|另由|另有附件|下載|驗證碼|https?:|[\\\/]/i.test(notice) &&
       [...codes.values()].every(Boolean) && !(fromBody && /\.(?:pdf|docx?|xlsx?|pptx?|od[tsp]|zip|rar|7z|csv|rtf|txt|png|jpe?g)\b/i.test(body)) &&
       labels.length<=codes.size &&
       !all(source,':scope > ul li').some(el=>downloadRequired(el,compact(raw(el)))) &&
       !(Number(notice.match(/(\d+)(?:件|份|個檔)/)?.[1])>codes.size)){
      return {key,codes,descriptive:true};
    }
    if (fromBody) {
      const listing = bodyListing(source);
      return listing ? {key:JSON.stringify([field, entries, listing]), codes, listing} : null;
    }
    // 只認標準說明文字及完整成對括號。保留檔名中的全形字、括號及標點。
    const marked = field.normalize('NFC').replace(/。$/, '').trim();
    const wrapped = /^(?:詳)?如(?:文|內文|說明|主旨|附件)(?:第?[一二三四五六七八九十０-９0-9]+(?:點|項)?)?\s*(?:（([\s\S]+)）|\(([\s\S]+)\))$/.exec(marked);
    const listing = (wrapped?.[1] || wrapped?.[2] || marked).trim();
    if (!listing || /[\\\/]|…|\.{3}/.test(listing)) return null;
    return { key, codes, listing };
  }

  // 用同案表格的完整檔名消耗原函清單，避免把檔名本身的逗號或頓號拆成兩件。
  function matchesListing(listing,names) {
    if(exactListing(listing,names))return true;
    // SPEED 可把多個中文說明放在同一組實際檔名前。只有一一對應、沒有額外
    // 檔名或外站指示的純說明才剝除，括號內仍逐件完整比對同案下載連結。
    const group=/^([^()（）\n]+?)\s*(?:\(([^()（）]+)\)|（([^()（）]+)）)$/.exec(listing);
    if(!group || names.length<2 || new Set(names).size!==names.length)return false;
    const labels=group[1].split(/[、,，;；]/).map(x=>x.trim());
    if(labels.length!==names.length || labels.some(s=>!/\p{Script=Han}/u.test(s) ||
       !/^[\p{Script=Han}A-Za-z0-9０-９_ \t　-]+$/u.test(s) ||
       /下載|另行|另至|另請|另由|另附|另有|網址|連結|https?|www/i.test(s)))return false;
    return exactListing((group[2]||group[3]).trim(),names);
  }
  function exactListing(listing,names) {
    if(!names.length)return !listing;
    const remaining=new Set(names);
    const labels=new Set();
    let rest=listing;
    while(remaining.size){
      // 「中文名稱.pdf（系統檔名.pdf）」只比對表格實際檔名。不得用顯示名、
      // 副檔名或筆數替代，括號兩端也不能夾帶另一筆清單。
      const alias=/^([^()（）\n、,，;；]+\.([a-z0-9]{2,5}))[ \t　]*(?:（([^()（）\n、,，;；]+)）|\(([^()（）\n、,，;；]+)\))(?=$|[ \t　]*[、;；，,\n])/i.exec(rest);
      if(alias){
        const label=alias[1], file=(alias[3] || alias[4]).trim();
        if(!/[\u3400-\u9fff]/.test(label) || /下載|另行|另至|另請|另由|另附|另有附件|網址|連結|https?:|www\./i.test(label) ||
          /\.[a-z0-9]{2,5}\b/i.test(label.slice(0,label.lastIndexOf('.'))) ||
          !file.toLowerCase().endsWith('.'+alias[2].toLowerCase()) || !remaining.has(file) ||
          labels.has(label) || names.includes(label) || names.includes(alias[0]))return false;
        labels.add(label);
        rest=file+rest.slice(alias[0].length);
      }
      const name=only([...remaining].filter(n=>rest.startsWith(n) &&
        (rest.length===n.length || /^[ \t　]*[、;；，,\n]/.test(rest.slice(n.length)))));
      if(!name)return false;
      remaining.delete(name);
      rest=rest.slice(name.length);
      if(!remaining.size)return !rest;
      const split=/^[ \t　]*(?:[、;；，,]\s*|\n\s*)/.exec(rest);
      if(!split)return false;
      rest=rest.slice(split[0].length);
    }
    return false;
  }

  // 原函、收合清單與下載連結分批出現。這裡只判斷是否還要等，不能代替附件表格核對。
  function waitingForAttachments(doc,docNo,why) {
    const wait=message=>{why?.(message);return true;};
    try {
      const page=identity(doc,docNo);
      if(!page)return wait('無法核對同案文號或原函');
      if(justSaved(doc,docNo))return false;
      const field=declaration(page.source);
      if(field===null)return wait('未讀到原函附件欄');
      const codes=fileNames(doc,docNo);
      if(!codes)return wait('無法核對同案附件連結');
      if(noFiles(compact(field)))return codes.size>0 && wait('原函未列附件，但系統有來文附件');
      if(codes.portal && !codes.portal.ready)return wait('下載區附件尚未夾回本案');
      if(!codes.size)return wait('原函有附件，系統未列來文附件');
      const files=attachments(doc,page.source,docNo,field,codes);
      if(!files)return false; // 另行下載或無法辨識的格式交由正式核對回報原因。
      if(files.portal || files.descriptive)return false;
      const names=[...codes.values()];
      if(names.every(Boolean))return !matchesListing(files.listing,names) &&
        wait('原函附件欄與系統的 '+names.length+' 個下載檔名未能逐一配對');
      // 舊版清單可能只有代碼。只用完整檔名的數量判斷是否尚在載入，避免雙名算兩件。
      const listed=files.listing.match(/\.[a-z0-9]{2,5}(?=[)）]?[ \t　]*(?:$|[、,，;；\n]))/ig);
      return (listed?.length || 0)>codes.size && wait('系統列出的附件數少於原函');
    } catch { return wait('附件欄位尚未載入完整'); }
  }

  function verify(doc, proof, files) {
    const failed = { attachmentsReady:false, needsGrid:false };
    if (!files || proof.files !== files.key) {
      proof.checked = false;
      return failed;
    }
    const grids = all(doc,'#tempPopWindow #attachment-grid').filter(visible);
    if(files.saved)return {attachmentsReady:true,needsGrid:false};
    if(files.portal || (files.descriptive && proof.inline && !grids.length)){
      const names=[...files.codes.values()];
      return !grids.length && names.length && new Set(names).size===names.length ?
        {attachmentsReady:true,needsGrid:false}:failed;
    }
    if (grids.length) {
      proof.checked = false;
      const names = grids.length === 1 && gridFiles(grids[0], files.codes);
      if (!names || (!files.descriptive && !matchesListing(files.listing,names))) return failed;
      proof.checked = true;
    } else if(proof.inline && files.codes.size) {
      // 內建「附件」可能引發 SPEED 重存。逐件核對同案連結、下載檔名及原函清單，
      // 不能以筆數、附件代碼或副檔名代替完整檔名。
      const names=[...files.codes.values()];
      if(names.every(Boolean)){
        if(new Set(names).size!==names.length || !matchesListing(files.listing,names))return failed;
        return {attachmentsReady:true,needsGrid:false};
      }
    }
    const needsGrid = !proof.checked && files.codes.size > 0;
    return {attachmentsReady:!needsGrid, needsGrid};
  }

  // 每次存檔建立獨立、只在目前頁面有效的比對基準。已存稿改由「繼續」路徑檢查，不再存檔。
  function capture(doc, {docNo,text,resume = false,inline = false}) {
    try {
      if (typeof text !== 'string' || !clean(text)) return null;
      const page = identity(doc, docNo);
      if (!page) return null;
      const token = Object.freeze({});
      const now = Date.now();
      const expected=attachments(doc,page.source,docNo);
      captures.set(token, { ...page, doc, docNo, resume, inline:inline===true, text, time:now, last:now,
        rows:history(doc,clean(text)), files:expected?.key, expected,
        retained:resume && retainedOpinion(doc,clean(text)), checked:false });
      return token;
    } catch { return null; }
  }
  // 僅供原有主管決行的附件表格核對。
  function maskedGrid(doc,{docNo,before,text,resume},grid){
    const proof=captures.get(before),now=Date.now();
    if(!proof || proof.doc!==doc || docNo!==proof.docNo || proof.text!==text || proof.resume!==resume ||
       !proof.expected?.codes.size || now<proof.last || now-proof.time>=180000 ||
       !proof.heading.isConnected || !proof.source.isConnected)return false;
    const wrapper=proof.heading.closest('div.wrapper.l-a4[aria-hidden=true]');
    const flow=root.GW_SPEED_FLOW, layers=flow?.overlays(doc);
    if(!wrapper || !wrapper.contains(proof.source) || wrapper.closest('[hidden],[inert]') ||
       !doc.body.matches('body.editor-normal:not(.editor-read-doc)') ||
       layers?.length!==1 || flow.hasPrompt(doc))return false;
    if(!grid)return true;
    proof.checked=false;
    const box=grid.closest('#tempPopWindow.k-window-content')?.closest('.k-window.k-window-formbox');
    const title=box && only(all(box,'.k-window-title'));
    if(!box || !visible(box) || !flow.singleOverlay(doc,box,layers) || !title || compact(raw(title))!=='附件' ||
       all(doc,'.k-dialog,[role=dialog],[role=alertdialog]').some(el=>visible(el) && !el.contains(grid)) ||
       only(all(doc,'.k-window').filter(visible))!==box ||
       only(all(doc,'#tempPopWindow #attachment-grid').filter(visible))!==grid)return false;
    const names=gridFiles(grid,proof.expected.codes);
    if(!names || (!proof.expected.descriptive && !matchesListing(proof.expected.listing,names)))return false;
    proof.last=now;
    proof.checked=true;
    return true;
  }
  const stale = () => ({ historyMatches:false, attachmentsReady:false, needsGrid:false,
    message:'無法確認同一案件及核對時效，未傳送。' });
  function read(doc, {docNo,text,before,resume = false,inline = false}) {
    try {
      const proof = captures.get(before);
      const now = Date.now();
      const page = identity(doc,docNo);
      if (!proof || proof.doc !== doc || proof.docNo !== docNo || proof.text !== text || proof.resume !== resume ||
          proof.inline!==(inline===true) ||
          !page || (!proof.expected?.portal && (proof.heading !== page.heading || proof.source !== page.source)) ||
          now < proof.last || now - proof.time >= 180000) {
        captures.delete(before);
        return stale();
      }
      proof.last = now;
      const rows=history(doc,clean(text));
      const row = currentRecord(rows);
      const old = currentRecord(proof.rows);
      const historyMatches = !!row && !!proof.rows && row.at <= now + 60000 && (resume
        ? !!old && row.key===old.key && proof.retained && retainedOpinion(doc,clean(text))
        : row.at >= proof.time - 120000 && !proof.rows.some(r => r.matches && r.key === row.key));
      const files = verify(doc,proof,attachments(doc,page.source,docNo));
      const reason=!rows ? '承辦歷程欄位尚未完整顯示' : !rows.length ? '承辦歷程仍為空白' :
        !row ? '最新承辦意見與擬辦不符或時間重複' : row.at>now+60000 ? '承辦時間晚於目前時間' :
        resume && row.key!==old?.key ? '承辦處室、人員或時間有變動' :
        resume ? '個人意見欄與原已存擬辦不符' : '尚未核對到本次存檔紀錄';
      return {historyMatches, ...files, message: !historyMatches ? reason+'，未傳送。'
          : files.needsGrid ? '正在核對附件描述、原檔名與大小。'
          : !files.attachmentsReady ? '原函附件與系統附件無法完整配對，未傳送。'
          : '已核對歷程與附件。' };
    } catch { return stale(); }
  }
  // 唯讀頁也可查看批示。只取核判分類下唯一可見的已存意見，絕不將它當歸檔授權。
  function decision(doc) {
    const panels=all(doc,'.aside-mod.comment-list.active').filter(p=>visible(p) &&
      p.querySelector(':scope > .aside-mod-content > ul.comment-list-group'));
    const panel=only(panels);
    if(!panel || panel.closest(blocked+',.ContentEditor,.flow-list'))return;
    const content=only(all(panel,':scope > .aside-mod-content'));
    if(!content)return;
    const filters=all(content,':scope > .comment-filter > .tag');
    const tag=only(filters.filter(t=>t.classList.contains('comment-type-4')));
    if(!tag || !visible(tag) || compact(raw(tag))!=='核判' ||
       filters.filter(t=>compact(raw(t))==='核判').length!==1)return;
    const list=only(all(content,':scope > ul.comment-list-group'));
    if(!list || !visible(list))return;
    const row=only(all(list,':scope > li.comment-list-item.comment-type-4'));
    if(!row || !visible(row) || row.querySelector(blocked) ||
       [...row.classList].filter(c=>c.startsWith('comment-type-')).length!==1)return;
    const info=only(all(row,':scope > .commtent-list-item-head .comment-info'));
    const body=only(all(row,':scope > div.commtent-list-item-body'));
    if(!info || !visible(info) || !body || !visible(body))return;
    const author=only(all(info,':scope > .author')), date=only(all(info,':scope > .date'));
    if(!visible(author) || !raw(author) || !visible(date) || minute(raw(date))===null)return;
    // 核判的短批示也可能帶原站的「...顯示全部」連結，不把按鈕算成批示。
    const note=sentContent(body);
    if(!note || note.length>2000 || /^[-—…]+$/.test(note))return;
    return note;
  }
  root.GW_SPEED_RECEIPT = Object.freeze({ capture, read, declaration, decision, waitingForAttachments, returned, maskedGrid,
    portalInfo,portalRequest,verifyPortal,portalLine,portalSaved,
    hasHistory:token=>Array.isArray(captures.get(token)?.rows) });
})(globalThis);
