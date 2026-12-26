// SPEED 的原生匯出與來文附件。只要求網站處理，不觀察下載資料夾或讀取連線網址。
(function (root) {
  'use strict';
  const attempts = new WeakMap();
  // 公文頁保留本次清單，下載區的連結與驗證碼不放入本機設定或草稿。
  const catalogues=new WeakMap();
  const markOf=r=>r.remote?r.href:r.anchor.getAttribute('href');
  const looseName=s=>s.normalize('NFKC').toLowerCase().replace(/[\s_－\-、，,（）()[\]]/g,'');
  function catalogue(source,info){
    const saved=catalogues.get(source);
    if(!saved || !info || info.ready || info.invalid || Date.now()<saved.start || Date.now()-saved.start>=180000 ||
       !heading(source.ownerDocument,saved.no) || saved.refs!==JSON.stringify(info.rows.map(markOf)))return null;
    return saved;
  }
  async function preparePortal(source,no,valid){
    const checks=root.GW_SPEED_RECEIPT;
    if(!checks?.portalInfo || !source)return true;
    let info=checks.portalInfo(source,no);
    if(!info || info.ready)return true;
    const doc=source.ownerDocument;
    const active=()=>valid() && !!heading(doc,no) && source.isConnected && !restricted(source) &&
      source===only(shown(doc,'.ContentEditor'));
    if(!active())return false;
    if(catalogue(source,info))return true;
    // 原函比左側下載列早繪出。不要在承辦附件仍在載入時另查外站。
    for(let i=0;i<8;i++){
      await new Promise(r=>doc.defaultView.setTimeout(r,160));
      if(!active())return false;
      info=checks.portalInfo(source,no);
      if(!info || info.ready)return true;
    }
    const request=checks.portalRequest(source,no);
    if(!request || !active())return false;
    const start=Date.now(),refs=JSON.stringify(info.rows.map(markOf));
    const send=msg=>root.chrome.runtime.sendMessage({...msg,no}).catch(()=>null);
    const reply=await send({type:'GW_PORTAL_OPEN',...request});
    if(!reply?.ok || !reply.names?.length)return false;
    let closed=false;
    const id=reply.id,close=()=>{if(!closed){closed=true;return send({type:'GW_PORTAL_CLOSE',id});}};
    const now=checks.portalInfo(source,no);
    if(!active() || !now || now.invalid || refs!==JSON.stringify(now.rows.map(markOf))){
      await close();return !!now?.ready && active();
    }
    const pending=reply.names.filter(n=>!info.rows.some(r=>looseName(n)===looseName(r.name)));
    if(info.explicit>info.rows.length+pending.length){await close();return false;}
    if(!pending.length){
      await close();
      return checks.verifyPortal(source,no,info.rows.map(r=>r.name));
    }
    const saved={no,id,start,refs,close,rows:[]};
    saved.rows=pending.map((name,index)=>{
      const row={name,code:name,href:id+'-'+index,button:Symbol(),remote:true,no};
      row.read=async()=>{
        if(!row.bytes){
          const response=await send({type:'GW_PORTAL_READ',id,name});
          if(!response?.ok || !response.b64)return false;
          const bytes=Uint8Array.from(root.atob(response.b64),c=>c.charCodeAt(0));
          if(!bytes.length || bytes.length>25165824 ||
             saved.rows.reduce((n,r)=>n+(r.bytes?.length||0),0)+bytes.length>50331648)return false;
          row.bytes=bytes;
          if(saved.rows.every(r=>r.bytes))await close();
        }
        return row.bytes;
      };
      return row;
    });
    catalogues.set(source,saved);
    doc.defaultView.setTimeout(()=>{if(catalogues.get(source)===saved)catalogues.delete(source);},180000);
    return true;
  }
  // 原版 odis.js 的電子檔讀取，網址只從同案「來文附件」取得。
  function attachmentLink(item,no){
    if(item.remote)return item.no===no?item:false;
    const href=item.anchor.getAttribute('href');
    if(!href || href==='#')return null;
    const u=new URL(href,item.anchor.ownerDocument.baseURI);
    const name=u.searchParams.get('fileName')?.trim().normalize('NFC');
    if(u.origin!=='https://doc2-4.ntpc.gov.tw' || u.username || u.password || u.hash ||
       !/^\/SPEED30\/EditorFileIO\/Download\/[^/]+\/?$/i.test(u.pathname) ||
       u.searchParams.getAll('docNumber').length!==1 || u.searchParams.get('docNumber')!==no ||
       u.searchParams.getAll('fileName').length!==1 || !name || !safeName(name))return false;
    return {name,href:u.href};
  }
  async function readAttachment(entry,valid,limit=24*1024*1024,signal){
    if(!valid())return false;
    if(entry.remote){
      const bytes=await entry.read();
      return bytes && bytes.length<=limit && !signal?.aborted && valid()?bytes:false;
    }
    const r=await root.fetch(entry.href,{credentials:'include',mode:'same-origin',redirect:'error',cache:'no-store',...(signal?{signal}:{})});
    // DOCX、XLSX、PPTX 的正常 MIME 包含 openxmlformats，不能當成 XML 錯誤頁。
    const mime=(r.headers.get('content-type')||'').split(';')[0].trim();
    const size=Number(r.headers.get('content-length'));
    if(!r.ok || r.status===206 || !valid() || /html|json|(?:^|[+/])xml$|javascript|svg/i.test(mime) ||
       size>limit)return false;
    const bytes=new Uint8Array(await r.arrayBuffer());
    if(!valid() || !bytes.length || bytes.length>limit ||
       (size>0 && !r.headers.get('content-encoding') && bytes.length!==size))return false;
    const head=String.fromCharCode(...bytes.subarray(0,256));
    if(/^\s*<(?:!doctype|html|head|form|script)/i.test(head) ||
        (/\.pdf$/i.test(entry.name) && !head.startsWith('%PDF-')))return false;
    return bytes;
  }
  // 只在使用者要求同案存檔或本機草稿期間讀取 SPEED 產生的暫時 PDF。
  // 若原生程式立即撤銷 Blob，在下載連結被點選時就取得回應，稍後仍須由 Chrome 下載紀錄核對。
  function originalCapture(doc){
    let seen,pending;
    const isLocal=url=>/^blob:https:\/\/doc2-4\.ntpc\.gov\.tw\/[\da-f-]{36}$/i.test(url)||
      /^data:application\/pdf;base64,JVBERi0/i.test(url);
    async function obtain(url){
      try{
        if(typeof url!=='string'||!isLocal(url)||url.length>33554500)return;
        const r=await root.fetch(url,{credentials:'omit',redirect:'error',cache:'no-store',signal:root.AbortSignal.timeout(10000)});
        if(!r.ok || r.redirected || Number(r.headers.get('content-length'))>root.GW_NTPC_EML.limit)return;
        const bytes=new Uint8Array(await r.arrayBuffer());
        if(bytes.length<=root.GW_NTPC_EML.limit)return bytes;
      }catch{ /* 不改用網路重抓，也不碰其他下載。 */ }
    }
    const clicked=e=>{
      const a=e.target?.closest?.('a[download]');
      if(!a || pending || !isLocal(a.href)||!/^\d{3}[a-z]\d{6,10}\.pdf$/i.test(a.download))return;
      seen=a.href;pending=obtain(seen);
    };
    doc.addEventListener('click',clicked,true);
    return {
      fetch:url=>url===seen?pending:obtain(url),
      close:()=>doc.removeEventListener('click',clicked,true)
    };
  }
  function encode(bytes){
    let s='';
    const CH=0x8000;
    for(let i=0;i<bytes.length;i+=CH)s+=String.fromCharCode.apply(null,bytes.subarray(i,i+CH));
    return root.btoa(s);
  }
  async function sendAttachment(entry,nonce,valid,remember){
    const bytes=await readAttachment(entry,valid);
    if(!bytes || !valid())return false;
    const result=await root.chrome.runtime.sendMessage({type:'GWL_FILE_BYTES',nonce,name:entry.name,b64:encode(bytes)});
    if(result?.ok===true)remember?.({name:entry.name,bytes});
    return result?.ok===true;
  }
  const all = (el,selector) => [...el.querySelectorAll(selector)];
  const only = nodes => nodes.length === 1 ? nodes[0] : null;
  const value = el => (el.innerText ?? el.textContent).trim().normalize('NFC');
  const compact = el => value(el).normalize('NFKC').replace(/\s+/g,'');
  const disabled = '[hidden],[inert],[aria-hidden=true],[aria-busy=true],[aria-disabled=true],:disabled,.disabled,.k-disabled';
  const foreign = '.ContentEditor,.comment-text-input,[contenteditable=true],.aside-mod.comment-list';
  function visible(el) {
    if (!el?.isConnected || el.closest(disabled) || !el.getClientRects().length) return false;
    if (el.checkVisibility) return el.checkVisibility({visibilityProperty:true,opacityProperty:true});
    for (let p=el; p; p=p.parentElement) {
      const css = el.ownerDocument.defaultView.getComputedStyle(p);
      if (css.display === 'none' || css.visibility !== 'visible' || css.opacity === '0') return false;
    }
    return true;
  }
  const busy = doc => all(doc,'dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true],.modal.show,.k-window,.k-overlay,.k-loading-mask,input[type=password]').some(visible);
  const shown = (doc,selector) => all(doc,selector).filter(visible);
  const safeName = text => text && !/[\\/\r\n\u0000-\u001f]|…|\.{3}/.test(text);
  function heading(doc,no) {
    const el = only(shown(doc,'div.noselect.desktop-title'));
    if (!el || !/^\d{10}$/.test(no) || el.closest(foreign)) return null;
    const title = value(el).replace(/[\u200b\ufeff]/g,'');
    return title.match(/\d{10}/g)?.length === 1 &&
      title.match(/公\s*文\s*文\s*號(?:\s*[:：]\s*|\s+)(\d{10})(?!\d)/)?.[1] === no ? el : null;
  }
  // 「列印」有同名 ID。只取「檔案處理」自己的下拉列及精確的匯出動作。
  function menu(doc,label='檔案處理') {
    return only(shown(doc,'ul.nav-list > li > a#navtop-dropdownmenulink')
      .filter(a => !a.closest(foreign) && compact(a) === label));
  }
  function pdfLink(top,label='匯出PDF') {
    const links = all(top.parentElement,'ul.dropdown-menu.nav-sub > li.nav-item > a')
      .filter(a => a.closest('ul.nav-list > li') === top.parentElement && compact(a) === label && visible(a));
    const link = only(links);
    if (!visible(link) || link.closest(foreign)) return null;
    const style = top.ownerDocument.defaultView.getComputedStyle(link.closest('ul'));
    return style.opacity !== '0' && style.pointerEvents !== 'none' ? link : null;
  }

  // SPEED 會收合整個下拉清單。只接受同一筆「來文附件」的識別文字和下載圖示。
  function readRows(doc) {
    const rows = [], seen = new Set();
    const source=only(shown(doc,'.ContentEditor'));
    const portal=source && root.GW_SPEED_RECEIPT?.portalInfo?.(source);
    if(portal?.invalid)return null;
    let owner;
    for (const list of all(doc,'.doc-item-info.u-scrollable > .doc-sub-list.dropdown-menu')) {
      if (list.closest(foreign) || list.closest('[aria-busy=true]')) continue;
      for (const row of all(list,':scope > li.doc-sub-list-item')) {
        const labels = all(row,'span.doc-sub-list-content > span.doc-sub-list-label');
        if (!labels.some(l => compact(l).replace(/:$/,'') === '來文附件')) continue;
        if (labels.length !== 1 || (owner && owner !== list) ||
            row.querySelector('input,textarea,select,[contenteditable=true]') ||
            /上傳中|未上傳|待上傳|上傳失敗|待存檔|刪除中/.test(value(row))) return null;
        owner = list;
        const anchor = only(all(row,'a[download]'));
        const button = only(all(row,'.doc-sub-list-btn-list > button.icon-download'));
        if (!button || !anchor || anchor.closest('.doc-sub-list-content') !== labels[0].parentElement ||
            (button.form && button.type !== 'button') || button.type === 'reset' ||
            [button,anchor].some(el => el.closest('[disabled],[inert],[aria-disabled=true],.disabled,.k-disabled') ||
              el.matches('[hidden],[aria-hidden=true],:disabled')) || row.matches('[hidden],[aria-hidden=true]')) return null;
        const code = (anchor.getAttribute('download') || value(anchor)).trim().normalize('NFC');
        if (!safeName(code) || seen.has(code)) return null;
        seen.add(code);
        rows.push({code,button,anchor});
      }
    }
    for(const ref of portal?.rows||[]){
      if(seen.has(ref.code))return null;
      seen.add(ref.code);
      rows.push(ref);
    }
    for(const row of catalogue(source,portal)?.rows||[]){
      if(seen.has(row.code))return null;
      seen.add(row.code);rows.push(row);
    }
    return rows;
  }
  const same = (a,b) => !!a && a.length === b?.length && a.every((r,i) =>
    r.code === b[i].code && r.button === b[i].button && r.anchor === b[i].anchor && r.href===b[i].href);
  // 採用簽辦核對的八欄結構，包含隱藏的 No 欄。保留代碼對應，不能按資料列順序猜配。
  function readGrid(grid,rows) {
    if (!visible(grid) || shown(grid,'.k-loading-mask').length) return null;
    const heads = all(grid,'thead > tr > th');
    const keys = ['Description','FileNameDisplay','Size','AttKind'];
    if (heads.length !== 8 || !keys.every((k,i) => heads[i+4].dataset.field === k)) return null;
    const table = only(all(grid,'.k-grid-content > table.k-selectable'));
    if (!table) return null;
    const info = new Map(), names = new Set();
    for (const row of all(table,'tr.k-master-row')) {
      const cells = all(row,':scope > td');
      if (!visible(row) || cells.length !== heads.length) return null;
      const [code,name,size,kind] = cells.slice(4).map(value);
      if (kind !== '電子來文附件'){
        if(!/^(電子)?參考附件$/.test(kind))continue;
        const ref=only(rows.filter(r=>r.reference && r.name===name));
        if(!ref)continue;
        if(info.has(ref.code) || names.has(name) || !(parseFloat(size)>0))return null;
        names.add(name);info.set(ref.code,{name,size});continue;
      }
      if (!rows.some(r => r.code === code) || !safeName(name) || info.has(code) || names.has(name) ||
          !/^\d+(?:\.\d+)?\s*(?:B|KB|MB|GB)$/i.test(size) || !(parseFloat(size) > 0)) return null;
      names.add(name);
      info.set(code,{name,size});
    }
    return info.size === rows.length ? info : null;
  }

  function mount(doc,container,{docNo,current,source,currentReport=current}) {
    const win = doc.defaultView, title = heading(doc,docNo);
    const pause = ms => new Promise(resolve => win.setTimeout(resolve,ms));
    const el = (tag,text,cls) => {
      const n = doc.createElement(tag);
      if (text) n.textContent = text;
      if (cls) n.className = cls;
      return n;
    };
    const box = el('details',null,'ntpc-files'), summary = el('summary','取得原函與附件');
    const tools = el('div',null,'file-actions'), list = el('ol'), notice = el('div',null,'file-status');
    tools.style.cssText = 'display:flex;gap:5px;flex-wrap:wrap;margin:7px 0';
    list.style.cssText = 'padding-inline-start:24px;overflow-wrap:anywhere;margin:5px 0';
    notice.setAttribute('role','status');
    notice.style.cssText = 'font-size:13px;margin:5px 0;color:#36594e';
    const local = el('div',null,'local-target');
    box.append(summary,tools,list,notice,local);
    container.replaceChildren(box);
    let ledger = attempts.get(doc);
    if (!ledger) attempts.set(doc,ledger = new Map());
    if (!ledger.has(docNo)) ledger.set(docNo,{pdf:false,files:new Set(),working:false});
    const state = ledger.get(docNo);
    const bound = () => box.isConnected && box.parentNode === container;
    let automatic = null, prefix = '';
    let verifyingExport=false;
    // Gmail 點擊時取得同案的實際檔案。SPEED 重繪或換下載網址不作為換案訊號。
    let gmailSession=false;
    const mailPage=()=>{
      const editor=only(shown(doc,'.ContentEditor'));
      return !!heading(doc,docNo) && !!editor && !restricted(editor);
    };
    const live = () => gmailSession ? bound() && mailPage() : bound() && (verifyingExport?currentReport:current)() === true && (!automatic || automatic()===true) &&
      title && heading(doc,docNo) === title &&
      source?.isConnected && only(shown(doc,'.ContentEditor')) === source;
    const say = message => { if (bound()) notice.textContent = prefix + message; };
    const stopped = '文號、原函、附件或頁面狀態已變動。請核對目前案件及下載紀錄。';
    const rows = readRows(doc);
    let info, verified, unmount;
    const unchanged = () => live() && (gmailSession || same(rows,readRows(doc)));
    async function perform(fn, guard = null) {
      if (state.working || !bound()) return;
      state.working = true;
      automatic = guard;
      for (const b of [...all(tools,'button'),...all(list,'button')]) b.disabled = true;
      try {
        if (!live()) return say(stopped);
        await fn();
      } catch {
        say('操作中斷，請先查看原頁及下載紀錄，勿重按。');
      } finally {
        automatic = null;
        prefix = '';
        state.working = false;
        if (bound()) paint();
      }
    }
    function action(text,fn,off=false) {
      const btn = el('button',text,'em-btn');
      btn.type = 'button';
      btn.disabled = off;
      btn.addEventListener('click',async e => {
        e.stopPropagation?.();
        if (!e.isTrusted || btn.disabled || !box.contains(btn) || state.working) return;
        return perform(fn);
      });
      return btn;
    }
    async function exportPDF() {
      let top = menu(doc);
      // 新編輯器的原函有時比原生工具列先到。只等載入，不重試按鈕。
      for (let i=0; automatic && !top && i<30; i++) {
        if (!live() || busy(doc)) return say(stopped);
        await pause(60);
        top = menu(doc);
      }
      if (!live()) return say(stopped);
      if (!top || busy(doc)) return say('未找到唯一可用的「檔案處理」選單，未要求匯出。');
      let link = pdfLink(top);
      if (!link) top.click();
      for (let i=0; !link && i<30; i++) {
        if (!live() || busy(doc) || menu(doc) !== top) return say(stopped);
        link = pdfLink(top);
        if (!link) await pause(60);
      }
      if (!link) return say('選單中未找到唯一可用的「匯出PDF」，未要求匯出。');
      if (!live() || busy(doc) || menu(doc) !== top || pdfLink(top) !== link || state.pdf) return say(stopped);
      state.pdf = true;
      link.click();
      say('已要求系統匯出 PDF。請查看原生選項或下載紀錄，核對匯出範圍及是否含內部意見。');
      return true;
    }
    async function verify() {
      if (!unchanged()) return say(stopped);
      const grids = () => shown(doc,'#tempPopWindow #attachment-grid');
      let opened = false;
      info = null;
      if (!grids().length) {
        const opener = root.GW_SPEED_FLOW?.button(doc,'附件');
        if (!opener || busy(doc)) return say('無法開啟系統附件清單。可自行開啟「附件」後再核對。');
        say('正在按代碼核對系統附件清單…');
        opened = true;
        opener.click();
      }
      for (let i=0; i<40; i++) {
        if (!unchanged()) return say(stopped);
        const grid = only(grids());
        const result = grid && readGrid(grid,rows);
        if (result) {
          info = result;
          say('已配對系統代碼、原檔名及標示大小。尚未核實本機檔案。');
          const close = only(shown(grid.closest('#tempPopWindow'),'a.btn:not(.btn-primary)').filter(a=>compact(a)==='關閉'));
          if (opened && close && unchanged()) close.click();
          return;
        }
        if (!opened || grids().length>1) break;
        await pause(100);
      }
      say('附件清單尚未完整載入，或代碼、檔名、大小與類別無法唯一配對。請核對原頁。');
    }
    async function download(queue) {
      let requested = 0;
      for (const item of queue) {
        if (requested) await pause(automatic ? 550 : 150);
        if (!unchanged() || busy(doc)) return say('本次已要求下載 ' + requested + ' 件。' + stopped);
        if (state.files.has(item.code)) continue;
        state.files.add(item.code);
        requested++;
        if(item.remote){
          const data=await readAttachment(item,unchanged);
          if(!data || !unchanged())return say('尚未取得下載區附件。');
          const url=win.URL.createObjectURL(new win.Blob([data]));
          const a=doc.createElement('a');a.href=url;a.download=item.name;a.click();
          win.setTimeout(()=>win.URL.revokeObjectURL(url),15000);
        }else item.button.click();
      }
      say('本次已要求下載 ' + requested + ' 件。請查看 Chrome 下載紀錄，確認是否有遭封鎖、取消或未完成的檔案。');
    }
    // 僅供隔離世界接手清單工作。一般面板按鈕和網頁事件均不能啟動整批動作。
    function requestAll(guard, filesFirst=false, transfer=null) {
      if (typeof guard !== 'function' || !bound() || state.automatic || state.working ||
          state.pdf || state.files.size) return;
      state.automatic = true;
      box.open = true;
      return perform(async () => {
        // SPEED 匯出後會重新整理原函區，清單存檔先完成附件按鈕操作。
        if(filesFirst){
          if(!rows || !unchanged() || busy(doc))return say(stopped);
          if(rows.length){
            if(transfer){
              for(const item of rows){
                if(!unchanged() || busy(doc))return say(stopped);
                const entry=transfer.entries.get(item.button);
                if(!entry){await download([item]);continue;}
                const valid=()=>unchanged() && attachmentLink(item,docNo)?.href===entry.href;
                try{
                  if(!valid() || !await sendAttachment(entry,transfer.nonce,valid,transfer.remember))
                    return say('附件未通過同案、檔案或儲存核對。請查看來文附件。');
                }catch{return say('無法取得本案電子附件，請核對登入狀態及附件連結。');}
                state.files.add(item.code);
              }
            }else await download(rows);
            if(state.files.size!==rows.length)return;
            await pause(550);
            for(let i=0;i<30 && busy(doc);i++)await pause(100);
            if(!unchanged() || busy(doc))return say(stopped);
          }
          await exportPDF();
          return;
        }
        say('正在核對原函及匯出選單，尚未要求下載附件。');
        if (!await exportPDF()) {
          if (bound()) say(notice.textContent+' 尚未要求下載附件，請核對後使用面板按鈕。');
          return;
        }
        prefix = '已要求系統匯出 PDF，請核對匯出範圍及是否含內部意見。';
        // 匯出可能先顯示選項或遮罩。保留原生視窗及手動下載按鈕，不代按確認。
        await pause(350);
        if (!live()) return say('尚未要求下載附件。'+stopped);
        if (busy(doc)) return say('系統有視窗或正在處理。尚未要求下載附件，請查看原頁後再使用下載按鈕。');
        if (!rows || !unchanged()) return say('附件清單有變動或無法辨識，未要求下載附件。請重讀本案。');
        if (!rows.length) return say('側欄未列出來文附件，請另核對原函是否要求自行下載。');
        await download(rows);
      },guard);
    }
    function paint() {
      if (verified !== info) {
        unmount?.();
        unmount = null;
        verified = info;
        if (info?.size && root.GW_NTPC_LOCAL_FILES) {
          const snapshot = info;
          unmount = root.GW_NTPC_LOCAL_FILES.mount(doc,local,{
            docNo, current: () => !!unchanged() && !state.working && info === snapshot && !busy(doc),
            files: [...snapshot.values()]
          });
        }
      }
      const size = rows?.length || 0;
      summary.textContent = '取得原函與附件' + (size ? '（來文附件 ' + size + ' 件）' : '');
      tools.replaceChildren(action(state.pdf ? '已要求匯出 PDF' : '匯出 PDF',exportPDF,state.pdf));
      list.replaceChildren();
      if(source?.isConnected && requirements(source).outside){
        tools.append(action('外站附件',()=>{
          if(!live() || busy(doc) || restricted(source))return say(stopped);
          const plan=requirements(source);
          if(!plan.outside)return say(stopped);
          showExternal(doc,plan,()=>live() && !busy(doc) &&
            !restricted(source),docNo,caseSubject(doc,source),new Set());
        }));
      }
      if (!size) return;
      const pending = rows.filter(item => !state.files.has(item.code));
      tools.append(action('核對檔名與大小',verify),
        action('下載全部來文附件',() => download(pending),!pending.length));
      for (const item of rows) {
        const meta = info?.get(item.code), asked = state.files.has(item.code);
        const label = meta ? meta.name + ' · ' + meta.size + '（' + item.code + '）' : item.code;
        const li = el('li',label + ' ');
        const btn = action(asked ? '已要求下載' : '下載',() => download([item]),asked);
        btn.setAttribute('aria-label',btn.textContent + ' ' + label);
        li.append(btn);
        list.append(li);
      }
    }
    if (rows?.length) {
      const grid = only(shown(doc,'#tempPopWindow #attachment-grid'));
      info = grid && readGrid(grid,rows);
      say(info ? '顯示系統原檔名與標示大小，尚未核實本機檔案。' : '側欄可能只顯示代碼，可按「核對檔名與大小」。');
    } else say(rows ? '側欄未列出來文附件。請另核對原函是否要求自行下載。' : '來文附件清單不明或重複，請核對原頁。');
    paint();
    const dispose = () => { unmount?.(); box.remove(); };
    dispose.requestAll = requestAll;
    dispose.mail = subject=>{
      if(!unchanged() || busy(doc) || state.working ||
         restricted(source))return null;
      const links=rows.map(r=>attachmentLink(r,docNo));
      const plan=requirements(source);
      const names=links.map(e=>e?.name?.toLowerCase());
      const allNames=[...links.map((l,i)=>l?.name||rows[i].code),...plan.mailLinks.map(url=>root.GW_EDITION.publicAttachment(url).name)];
      const namingPlan=naming(source,docNo,subject,allNames,rows);
      const choices=[{name:'原函.pdf',pdf:true,disabled:state.pdf},...rows.map((r,i)=>({
        name:links[i]?.name || r.code,disabled:state.files.has(r.code) || !links[i] ||
          names.indexOf(names[i])!==names.lastIndexOf(names[i])
      }))];
      let bundle=null,historyProof;
      const fresh=start=>Number.isSafeInteger(start) && Date.now()>=start && Date.now()-start<180000;
      const outside=plan.mailLinks;
      const eligible=()=>plan.outside ? outside.length>0 && plan.expected<=rows.length+outside.length &&
        (plan.expected<=rows.length || !/\.(?:pdf|docx?|xlsx?|pptx?|od[tsp]|zip|rar|7z|csv|rtf|png|jpe?g)\b/i.test(
          (root.GW_SPEED_RECEIPT?.declaration?.(source)||'').replace(/https:\/\/[^\s<>"'，；、。】）》]+/gi,''))) :
        plan.expected<=rows.length;
      const externalKey=()=>JSON.stringify(requirements(source).mailLinks);
      const signature=()=>JSON.stringify([docNo,subject,proofRows(),rows.map(row=>[row.code,markOf(row)]),
        plan.outside?externalKey():null]);
      function keepForDraft(start){
        if(!fresh(start) || !bundle || !unchanged() || !eligible() ||
           (plan.outside && externalKey()!==JSON.stringify(outside)) ||
           bundle.attachments.length!==rows.length+outside.length ||
           (historyProof && historyProof.rows!==JSON.stringify(proofRows())) ||
           [bundle.original,...bundle.attachments].reduce((n,f)=>n+f.bytes.length,0)>root.GW_NTPC_EML.limit)return;
        state.cached?.clear();
        const saved={start,source,bundle,historyProof,signature:signature()};
        bundle=historyProof=null;
        state.cached=saved;
        let timer;
        saved.clear=()=>{
          if(state.cached===saved)delete state.cached;
          saved.bundle=saved.historyProof=saved.signature=saved.source=null;
          win.clearTimeout(timer);
          win.removeEventListener('pagehide',saved.clear);
        };
        win.addEventListener('pagehide',saved.clear,{once:true});
        timer=win.setTimeout(saved.clear,Math.max(0,start+180000-Date.now()));
      }
      const cached=state.cached;
      const reusable=()=>!!cached && state.cached===cached && fresh(cached.start) && cached.source===source &&
        !restricted(source) && !busy(doc) && eligible() && unchanged() &&
        cached.bundle.attachments.length===rows.length+outside.length && cached.signature===signature();
      async function reuseDraft(message,selected,guard){
        const fail={ok:false,message:'同案取檔已過期或原函有變更，未製作草稿。'};
        if(!guard() || !reusable() || !cached.historyProof || !Array.isArray(selected) || new Set(selected).size!==selected.length ||
           selected.some(i=>!Number.isSafeInteger(i)||i<1||i>cached.bundle.attachments.length))return fail;
        bundle={original:cached.bundle.original,attachments:selected.map(i=>cached.bundle.attachments[i-1])};
        historyProof=cached.historyProof;
        const result=await saveDraft(message,()=>guard() && reusable());
        if(result?.ok)cached.clear();
        return result;
      }
      async function collect(records,capture,extras,valid,fromList=false){
        const engine=root.GW_NTPC_EML;
        if(!engine || !records || !valid() || records.files.length!==extras.length+1)return;
        const evidence=name=>records.files.find(r=>r.name===name);
        const first=evidence(docNo+'_原函.pdf');
        if(!first || records.files.reduce((n,r)=>n+r.size,0)>engine.limit)return;
        const original=await capture.fetch(records.source);
        if(!original || original.length!==first.size || !valid() || !await engine.verifyOriginal(original,subject) || !valid())return;
        const attachments=[];
        for(const {name,bytes} of extras){
          const record=evidence(name);
          if(record?.size!==bytes.length || !safeName(record.actual) ||
             !(noticeSignature(name,bytes) || (/\.zip$/i.test(name)&&String.fromCharCode(...bytes.slice(0,4))==='PK\x03\x04')))return;
          attachments.push({name:record.actual,bytes});
        }
        if(fromList && plan.outside){
          const files=records.publicFiles;
          if(!eligible() || files?.length!==outside.length || externalKey()!==JSON.stringify(outside))return;
          let size=original.length+attachments.reduce((n,f)=>n+f.bytes.length,0);
          const used=new Set([first.actual,...attachments.map(f=>f.name)].map(n=>n.toLowerCase()));
          for(const url of outside){
            const file=only(files.filter(f=>f.url===url));
            const expected=root.GW_EDITION.publicAttachment(url)?.name;
            if(!file || !expected || !safeName(file.name) || used.has(file.name.toLowerCase()) ||
               (file.name!==expected && file.name.replace(/ \(\d+\)(?=\.pdf$)/i,'')!==expected) ||
               !Number.isSafeInteger(file.size) || file.size<10 || (size+=file.size)>engine.limit ||
               typeof file.b64!=='string' || file.b64.length!==4*Math.ceil(file.size/3) || !valid())return;
            const bytes=Uint8Array.from(root.atob(file.b64),c=>c.charCodeAt(0));
            if(bytes.length!==file.size || !noticeSignature(file.name,bytes) ||
               !/%%EOF\s*$/.test(String.fromCharCode(...bytes.slice(-1024))))return;
            const pdf=await root.GongwenParser.readPdf(root.pdfjsLib,bytes.slice(),{maxPages:60});
            if(!valid() || !pdf.numPages || pdf.numPages!==pdf.pages.length ||
               externalKey()!==JSON.stringify(outside))return;
            used.add(file.name.toLowerCase());
            attachments.push({name:file.name,bytes});
          }
        }
        bundle={original:{name:first.actual,bytes:original},attachments};
      }
      async function saveDraft(message,guard){
        const fail=message=>({ok:false,message});
        if(!bundle || !historyProof)return fail('未能取得並核對本次原函、歷程或附件原檔，沒有建立缺件草稿。');
        const {original,attachments,forwarded:prior}=bundle,proof=historyProof;
        bundle=historyProof=null;
        const valid=()=>guard() && currentReport() && bound() && heading(doc,docNo)===title &&
          !busy(doc) && same(rows,readRows(doc)) && proof.rows===JSON.stringify(proofRows()) &&
          (!prior || (prior===forwarded && fresh(prior.start) && prior.signature===signature() && !restricted(source)));
        if(!valid())return fail('公文、意見或收件人已變動，未建立草稿。');
        const files=[original,proof.file,...attachments];
        return writeMail(message,files,valid,false);
      }
      async function writeMail(message,files,valid,forward){
        const fail=message=>({ok:false,message});
        const engine=root.GW_NTPC_EML;
        const prefs=await namingPlan;
        const labels=root.GW_EDITION?.archiveNames?.(docNo,subject,prefs.renames);
        if(labels)files=files.map(file=>({...file,name:labels.attachment(file.name)}));
        const b64=forward?engine.forward(message,files):engine.compose(message,files);
        if(!b64)return fail('請核對信件欄位、附件格式及總大小，草稿附件合計上限 16 MiB。');
        const name=docNo+(forward?'_一般轉寄.eml':'_核准通知.eml'),nonce=crypto.randomUUID();
        const send=(type,fields={})=>root.chrome.runtime.sendMessage({type,nonce,...fields});
        if(!valid() || !(await send('NTPC_MAIL_PLAN',{docNo,subject,pdf:false,names:[name]}))?.ok)
          return fail('無法準備本案草稿資料夾，未寄信。');
        let done=false;
        try{
          if(!valid() || !(await send('NTPC_MAIL_EML',{name,b64}))?.ok)return fail('無法確認草稿存檔，請查看下載紀錄。');
          const status=await send('NTPC_MAIL_DONE');
          done=true;
          if(!valid()||!status?.ok || status.received!==1)return fail('草稿下載結果待查，請查看下載紀錄。');
          return {ok:true,count:files.length,reveal:()=>send('NTPC_MAIL_REVEAL')};
        }finally{if(!done)await send('NTPC_MAIL_END').catch(()=>{});}
      }
      const save=async (indexes,guard,compose=false,prepared=null)=>{
        const extras=[];
        bundle=historyProof=null;
        if(!Array.isArray(indexes) || !indexes.length || new Set(indexes).size!==indexes.length ||
            indexes.some(i=>!Number.isSafeInteger(i) || !choices[i] || choices[i].disabled) ||
            state.working || !guard() || !unchanged() || busy(doc))return;
        const picked=indexes.filter(i=>i>0).map(i=>i-1),pdf=indexes.includes(0);
        if(pdf&&state.pdf || picked.some(i=>state.files.has(rows[i].code)))return;
        const nonce=crypto.randomUUID(),send=(type,fields={})=>root.chrome.runtime.sendMessage({type,nonce,...fields});
        const valid=()=>guard() && unchanged() && !busy(doc) &&
          (gmailSession || picked.every(i=>attachmentLink(rows[i],docNo)?.href===links[i].href));
        let result;
        await perform(async()=>{
          const prefs=await namingPlan;
          if(!valid() || !(await send('NTPC_MAIL_PLAN',{docNo,subject,pdf,...prefs,names:picked.map(i=>links[i].name)}))?.ok)return;
          let done=false,capture,kept=0;
          try{
            for(const i of picked){
              const entry=gmailSession ? (readRows(doc)||[]).map(row=>attachmentLink(row,docNo))
                .find(file=>file?.name===links[i].name) || links[i] : links[i];
              const data=prepared ? prepared.get(rows[i].button) : await readAttachment(entry,valid);
              if(!data || !valid())return;
              const sent=await send('NTPC_MAIL_BYTES',{name:links[i].name,b64:encode(data)});
              if(!sent?.ok)return;
              if(compose && (kept+=data.length)<=root.GW_NTPC_EML.limit)extras.push({name:links[i].name,bytes:data});
              state.files.add(rows[i].code);
            }
            if(pdf){
              if(compose)capture=originalCapture(doc);
              if(!valid() || !(await send('NTPC_MAIL_PDF',compose?{compose:true}:{}))?.ok || !valid() || !await exportPDF())return;
            }
            result=await send('NTPC_MAIL_DONE');
            done=true;
            if(result?.ok && valid()){
              result.reveal=()=>send('NTPC_MAIL_REVEAL');
              if(capture && extras.length===picked.length){
                try{await collect(result.originals,capture,extras,valid);}catch{bundle=null;}
                delete result.originals;
              }
            }
          }finally{
            capture?.close();
            if(!done)await send('NTPC_MAIL_END').catch(()=>{});
          }
        },guard);
        return result;
      };
      // 只開同案的原生歷程報表。不同受文頁可能有相同文號，不能將開窗視為已取得完整歷程。
      // 只認本次開報表後取得的檔案。原頁可見意見必須逐列對上，空意見亦保留。
      const commentPanel=()=>only(shown(doc,'.aside-mod.comment-list.active').filter(p=>
        p.querySelector(':scope > .aside-mod-content > ul.comment-list-group')));
      function proofRows(){
        const panel=commentPanel();
        const list=panel && only(shown(panel,':scope > .aside-mod-content > ul.comment-list-group'));
        if(!list)return null;
        const comments=[];
        for(const li of all(list,':scope > li.comment-list-item')){
          const author=only(shown(li,'.commtent-list-item-head .comment-info > .author'));
          const date=only(shown(li,'.commtent-list-item-head .comment-info > .date'));
          const body=only(shown(li,':scope > .commtent-list-item-body'));
          if(!author || !date || !body || !value(author) || !value(date) ||
              li.querySelector('input,textarea,select,[contenteditable=true]'))return null;
          comments.push({author:value(author),date:value(date),body:value(body)});
        }
        // SPEED 的意見區省略無留言關卡。簽核流程另列簽收與送出時間，整批納入前後比對。
        const panels=all(doc,'.aside-mod.flow-list').filter(p=>p.querySelector('ul.flow-list-group'));
        if(!panels.length)return comments.length?{comments}:null;
        const active=only(panels.filter(p=>p.classList.contains('active') && visible(p)));
        const group=active && only(shown(active,':scope > .aside-mod-content > ul.flow-list-group'));
        if(!group || !group.children.length)return null;
        const flow=[];
        for(const li of group.children){
          if(!li.matches('li.comment-list-item') || !visible(li))return null;
          const info=only(shown(li,':scope > .commtent-list-item-head .comment-info'));
          const author=info && only(shown(info,':scope > .author'));
          if(!author || !value(author))return null;
          const stamps=shown(info,':scope > .date').map(n=>value(n).normalize('NFKC'));
          const received=only(stamps.filter(s=>/^簽收時間\s*:/.test(s)))?.split(/簽收時間\s*:/)[1].trim();
          const sent=only(stamps.filter(s=>/^送出時間\s*:/.test(s)))?.split(/送出時間\s*:/)[1].trim();
          if(stamps.length!==2 || !received || sent===undefined)return null;
          flow.push({author:value(author),received,sent});
        }
        return {comments,flow};
      }
      // SPEED 右側一次只掛載一類意見。「顯示全部」只展開該筆文字。
      // 只巡覽簽核意見內的標籤，絕不搜尋或點擊工具列的「會辦」。
      let unread='未能核對右側簽核意見，已停止取歷程。';
      const categories=['承辦','會辦','核判'];
      function filters(){
        const panel=commentPanel();
        const area=panel && only(shown(panel,':scope > .aside-mod-content > .comment-filter'));
        if(!area)return null;
        if(panel.closest('.ContentEditor,.flow-list,[contenteditable=true]'))return false;
        const tags=shown(area,':scope > .tag');
        if(tags.length!==3)return null;
        const choices=categories.map(name=>only(tags.filter(el=>compact(el)===name)));
        if(choices.some(el=>!el || !el.matches('div,span,button[type=button],a') ||
           el.hasAttribute('target') || el.hasAttribute('download') ||
           !/^(?:#|javascript:void\(0\);?)?$/i.test(el.getAttribute('href')||'') ||
           el.querySelector('a,button,input,textarea,select,[contenteditable=true]')))return false;
        const type=el=>only([...el.classList].filter(c=>/^comment-type-\d+$/.test(c)));
        const types=choices.map(type);
        const items=shown(panel,':scope > .aside-mod-content > ul.comment-list-group > li.comment-list-item');
        const visibleTypes=new Set(items.map(type).filter(Boolean));
        const active=choices.filter(el=>el.matches('.active,.selected,[aria-selected=true],[aria-pressed=true]'));
        const index=active.length===1?choices.indexOf(active[0]):visibleTypes.size===1?types.indexOf([...visibleTypes][0]):-1;
        return {choices,index,mixed:visibleTypes.size>1,
          consistent:!visibleTypes.size || !types[index] || visibleTypes.has(types[index])};
      }
      async function allComments(guard){
        const initial=proofRows(),tabs=filters();
        if(!initial?.flow?.length || tabs===null || initial.comments.length===initial.flow.length || tabs?.mixed)return {};
        unread='無法辨識簽核意見目前選用的篩選標籤，未讀取其他類別。';
        if(!tabs || tabs.index<0 || !tabs.consistent || !guard() || !unchanged() || busy(doc))return null;
        const started=Date.now(),trail=JSON.stringify(initial.flow),home=tabs.index;
        const samePage=()=>!doc.hidden && fresh(started) && unchanged();
        let interrupted=false;
        const cancel=e=>{if(e.isTrusted)interrupted=true;};
        const valid=()=>!interrupted && samePage() && !busy(doc) && JSON.stringify(proofRows()?.flow)===trail;
        const more=[];
        let returning=false;
        async function select(index){
          unread='無法確認簽核意見切到「'+categories[index]+'」後的內容，請核對原頁。';
          const now=filters();
          if(!now || !valid())return null;
          if(index===home)returning=true;
          if(now.index!==index)now.choices[index].click();
          let prior,stable=0;
          for(let i=0;i<25;i++){
            await pause(80);
            if(interrupted || !samePage())return null;
            const view=filters(),next=proofRows();
            if(next && JSON.stringify(next.flow)!==trail)return null;
            if(!next || busy(doc) || !view || view.mixed || !view.consistent || view.index!==index){
              stable=0;prior=null;continue;
            }
            const stamp=JSON.stringify(next.comments);
            stable=stamp===prior?stable+1:1;
            prior=stamp;
            if(stable>=(next.comments.length?3:5))return next;
          }
          return null;
        }
        const events=['pointerdown','keydown'];
        for(const event of events)doc.addEventListener(event,cancel,true);
        try{
          for(const idx of [0,1,2]){
            if(idx===home)continue;
            const read=await select(idx);
            if(!read)return null;
            more.push(...read.comments);
          }
          const restored=await select(home);
          unread='讀取前後的篩選、意見或簽核流程不符，請核對原頁。';
          if(!restored || !guard() || !valid() || JSON.stringify(initial)!==JSON.stringify(restored))return null;
          return {more,trail,home,started};
        }catch{return null;}
        finally{
          try{
            const last=filters();
            if(!returning && last && last.index>=0 && last.index!==home && valid())last.choices[home].click();
          }finally{for(const event of events)doc.removeEventListener(event,cancel,true);}
        }
      }
      function completeRows(visible,scan){
        if(!visible || !scan?.more)return visible;
        if(!fresh(scan.started) || JSON.stringify(visible.flow)!==scan.trail || filters()?.index!==scan.home)return null;
        return {...visible,comments:[...visible.comments,...scan.more]};
      }
      // SPEED 匯出原函、開啟歷程時，未送出關卡的顯示時間可能跟著原站時鐘重繪。
      // 只接納同一筆尚未送出的意見校時，匯出的 PDF 仍逐筆比對最新原頁與列印時間。
      function sameHistory(previous,started){
        const next=proofRows();
        if(previous===JSON.stringify(next))return true;
        const minute=root.GW_NTPC_HISTORY?.clock,now=Date.now();
        if(!minute || !Number.isSafeInteger(started) || now<started || now-started>=180000 ||
           !next?.flow?.length || !previous)return false;
        const old=JSON.parse(previous);
        if(!old?.comments?.length || old.comments.length!==next.comments.length ||
           JSON.stringify(old.flow)!==JSON.stringify(next.flow))return false;
        const pending=only(next.flow.filter(f=>f.sent===''));
        if(!pending || !pending.author || next.flow.filter(f=>f.author===pending.author).length!==1 ||
            next.comments.filter(c=>c.author===pending.author).length!==1)return false;
        return next.comments.every((c,i)=>{
          const prev=old.comments[i];
          if(prev.author!==c.author || prev.body!==c.body)return false;
          if(prev.date===c.date)return true;
          if(c.author!==pending.author || !c.body)return false;
          const original=minute(prev.date),updated=minute(c.date),received=minute(pending.received);
          return received<=original && original<=updated &&
            updated>=Math.floor(started/60000)-1 && updated<=Math.floor(now/60000)+1;
        });
      }
      let reportAt,reportScan;
      async function checkHistory(file,guard,memoryOnly=false,final=finalized(),gmailDraft=false){
        const fail=message=>({ok:false,message});
        const time=reportAt;
        if(!time || state.working || !guard() || !unchanged() || busy(doc))return fail('請先從本案開啟簽辦歷程表。');
        if(!file || !/\.pdf$/i.test(file.name) || file.size<10 || file.size>24*1024*1024 ||
            !Number.isSafeInteger(file.lastModified) || file.lastModified<time || file.lastModified>Date.now()+1000)
          return fail('請選本次開啟報表後新匯出的 PDF，最大 24 MB。');
        const comments=proofRows();
        if(!comments)return fail('請展開簽核意見與簽核流程，確認沒有隱藏或篩選，再重新拖入。');
        const valid=()=>reportAt===time && guard() && unchanged() && !busy(doc) &&
          JSON.stringify(proofRows())===JSON.stringify(comments);
        let output;
        await perform(async()=>{
          const bytes=new Uint8Array(await file.arrayBuffer());
          if(bytes.length!==file.size || String.fromCharCode(...bytes.slice(0,5))!=='%PDF-' ||
             !/%%EOF\s*$/.test(String.fromCharCode(...bytes.slice(-1024))) || !valid()){
            output=fail('檔案不完整或案件已變更，未另存。');return;
          }
          const pdf=await root.GongwenParser.readPdf(root.pdfjsLib,bytes.slice(),{maxPages:30});
          const complete=completeRows(comments,reportScan);
          if(!complete){output=fail(unread);return;}
          const checked=root.GW_NTPC_HISTORY.inspect(pdf,{docNo,subject,...complete,reportAt:time});
          const warn=gmailDraft && verifyingExport && gmailBusy && checked.opinionMismatch===true;
          if(!checked.ok && !warn){output=checked;return;}
          // 只放行本次新取、所有頁面與關卡相符的原始 PDF。警示不進入信件資料。
          const info=warn?{ok:true,opinionWarning:true,detail:checked.message}:checked;
          if(!valid())return;
          if(memoryOnly && bundle){
            reportAt=null;
            historyProof={file:{name:docNo+'_簽辦歷程表.pdf',bytes},rows:JSON.stringify(comments)};
            output={...info,memoryOnly:true};
            return;
          }
          const sha=Array.from(new Uint8Array(await root.crypto.subtle.digest('SHA-256',bytes)),
            n=>n.toString(16).padStart(2,'0')).join('');
          const name=docNo+(final?'_簽辦歷程表_決行.pdf':'_簽辦歷程表.pdf');
          const nonce=crypto.randomUUID(),send=(type,data={})=>root.chrome.runtime.sendMessage({type,nonce,...data});
          if(!valid() || !(await send('NTPC_MAIL_PLAN',{docNo,subject,pdf:false,names:[name]}))?.ok)return;
          let done=false;
          try{
            if(!valid())return;
            reportAt=null;
            output=fail('已要求儲存，結果待查。請檢查下載紀錄，勿再匯出。');
            if(!(await send('NTPC_MAIL_BYTES',{name,b64:encode(bytes)}))?.ok)return;
            const status=await send('NTPC_MAIL_DONE');
            done=true;
            if(!status?.ok || status.received!==1 || !guard() || !unchanged() ||
                JSON.stringify(proofRows())!==JSON.stringify(comments))return;
            const proof={file:{name,bytes},rows:JSON.stringify(comments)};
            if(bundle)historyProof=proof;
            // 先存檔後補歷程時，只有相同受文頁、相同意見與本次存檔的原始檔案才能合併。
            if(!bundle && reuseAvailable && reusable() && !cached.historyProof)cached.historyProof=proof;
            if(!bundle && forwarded?.saved && fresh(forwarded.start) && forwarded.signature===signature())
              forwarded.proof=proof;
            output={...info,name,sha,bytes:bytes.length,reveal:()=>send('NTPC_MAIL_REVEAL'),
              render:(target,current)=>root.GW_NTPC_HISTORY.render(bytes,target,current)};
          }finally{if(!done)await send('NTPC_MAIL_END').catch(()=>{});}
        },guard);
        return output||fail('無法解析 PDF 或核對原頁，請檢查資料及時間。');
      }
      async function history(guard,reportGuard,authorizeSave,returnToMail=false,memoryOnly=false,final=finalized(),{scan,gmailDraft=false}={}) {
        if(state.working || !guard() || !unchanged() || busy(doc))return false;
        reportAt=null;
        reportScan=scan || await allComments(guard);
        if(!reportScan)return {ok:false,stage:'changed',message:unread};
        const snapshot=proofRows(),initial=JSON.stringify(snapshot);
        if(state.working || !guard() || !unchanged() || busy(doc))return false;
        let requested=false;
        await perform(async()=>{
          const print=()=>menu(doc,'列印'),top=print();
          if(!top)return;
          const find=()=>pdfLink(top,'簽辦歷程表');
          const valid=()=>guard() && unchanged() && !busy(doc) && print()===top;
          if(!valid())return;
          if(!find())top.click();
          for(let i=0;i<30 && valid();i++){
            const link=find();
            if(link && valid() && find()===link){
              // 等背景記下既有分頁再按列印，無法辨識新舊窗時仍可匯出，但不自動關窗。
              if(snapshot && reportGuard){
                try{await root.chrome.runtime.sendMessage({type:'NTPC_HISTORY_WATCH',docNo});}catch{}
                if(!valid() || find()!==link)return;
              }
              reportAt=Date.now();
              link.click();
              requested=true;
              return;
            }
            await pause(60);
          }
        },guard);
        if(!requested || !snapshot || !reportGuard)return requested;
        const time=reportAt;
        const valid=()=>reportGuard() && (gmailSession?mailPage():currentReport()) && sameHistory(initial,time);
        if(!valid())return {ok:false,stage:'changed',message:'簽核意見或原函已變動，停止取得歷程。'};
        const runtime=root.chrome.runtime;
        const stillOpen=(m,s,reply)=>{
          if(m?.type!=='NTPC_MAIL_ACTIVE' || m.time!==time || Object.keys(m).length!==2 ||
              !runtime.id || s?.id!==runtime.id || s.tab ||
              (s.url && s.url!=='chrome-extension://'+runtime.id+'/background.js'))return;
          reply({ok:time===reportAt && valid()});
          return false;
        };
        let result;
        try{
          if(returnToMail)runtime.onMessage.addListener(stillOpen);
          result=await runtime.sendMessage({type:'NTPC_HISTORY_EXPORT',time,docNo,...(returnToMail?{returnToMail:true}:{})});
        }finally{
          if(returnToMail)try{runtime.onMessage.removeListener(stillOpen);}catch{}
        }
        if(!result?.ok || typeof result.b64!=='string' || result.b64.length>33554432)
          return {ok:false,message:result?.message||'未收到歷程 PDF。',stage:result?.stage};
        if(authorizeSave && (!valid() || !await authorizeSave()))return {ok:false,stage:'changed',message:'簽核流程、清單或原案已變更，未存歷程。'};
        if(!valid() || time!==reportAt || state.working)return {ok:false,message:'本案已變更，未另存。'};
        const bytes=Uint8Array.from(root.atob(result.b64),c=>c.charCodeAt(0));
        const file={name:'crvPHBM.pdf',lastModified:Date.now(),size:bytes.length,arrayBuffer:async()=>bytes.buffer};
        verifyingExport=true;
        try{
          const checked=await checkHistory(file,valid,memoryOnly,final,gmailDraft);
          if(!checked?.ok || !result.canRelease)return checked;
          const releaseReport=async()=>{
            try{
              if(valid())await runtime.sendMessage({type:'NTPC_HISTORY_COMPLETE',time,docNo});
            }catch{ /* 關窗失敗不重抓，也不改變已核對的下載結果。 */ }
          };
          // 真正寫檔需等 NTPC_MAIL_DONE 回報成功。只在記憶體更新的歷程則等交付完成。
          if(checked.memoryOnly)return {...checked,releaseReport};
          await releaseReport();
          return checked;
        }
        finally{verifyingExport=false;if(!reportAt)reportScan=null;}
      }
      // 一般轉寄不需要簽核意見。讀取勾選的來文附件後直接建立本機草稿，不另外下載每份原檔。
      const reuseAvailable=reusable();
      if(reuseAvailable && plan.outside){
        for(const file of cached.bundle.attachments.slice(rows.length))
          choices.push({name:file.name,external:true,disabled:true});
      }
      let forwarding=false,forwarded,timer;
      function forgetForward(){
        win.clearTimeout(timer);
        win.removeEventListener('pagehide',forgetForward);
        forwarded=null;
      }
      function remember(start,key,original,extras,saved=false){
        forgetForward();
        forwarded={start,signature:key,original,extras,saved};
        timer=win.setTimeout(forgetForward,Math.max(0,start+180000-Date.now()));
        win.addEventListener('pagehide',forgetForward,{once:true});
      }
      // 取檔和建立草稿可以分兩次按。保留當次真實選取的索引，不能因取消勾選而把下一件對錯位置。
      async function saveSelection(indexes,guard){
        if(!indexes.includes(0) || plan.outside || !eligible() || !root.GW_NTPC_EML ||
           choices.some(c=>c.disabled) || restricted(source))return save(indexes,guard);
        const start=Date.now(),key=signature();
        const picked=indexes.filter(i=>i>0);
        const result=await save(indexes,guard,true);
        try{
          if(result?.ok && result.received===indexes.length && guard() && fresh(start) &&
              bundle && bundle.attachments.length===picked.length && unchanged() && !restricted(source) &&
              signature()===key){
            remember(start,key,bundle.original,new Map(picked.map((i,k)=>[i,bundle.attachments[k]])),true);
            result.reserved=true;
          }
          return result;
        }finally{bundle=historyProof=null;}
      }
      function completedSelection(){
        if(reuseAvailable && cached?.historyProof){
          return {indexes:choices.slice(1).map((_,i)=>i+1),write:reuseDraft};
        }
        const record=forwarded;
        if(!record?.saved || !record.proof || !fresh(record.start) ||
            record.signature!==signature() || restricted(source))return null;
        return {indexes:[...record.extras.keys()],write:async(message,indexes,guard)=>{
          if(!guard() || record!==forwarded || !prepareApproval(indexes))
            return {ok:false,message:'本次取檔已逾時或案件變動，未製作草稿。'};
          historyProof=record.proof;
          const result=await saveDraft(message,guard);
          if(result?.ok)forgetForward();
          return result;
        }};
      }
      function prepareApproval(indexes){
        if(!forwarded || !fresh(forwarded.start) || !unchanged() || busy(doc) || restricted(source) ||
            plan.outside || plan.expected>rows.length || signature()!==forwarded.signature ||
            !Array.isArray(indexes) || new Set(indexes).size!==indexes.length ||
            !indexes.every(i=>forwarded.extras.has(i)))return false;
        bundle={original:forwarded.original,attachments:indexes.map(i=>forwarded.extras.get(i)),forwarded};
        historyProof=null;
        return true;
      }
      async function forwardDraft(message,indexes,guard){
        const fail={ok:false,message:'無法核對所選原檔、信件內容或案件，未建立一般轉寄草稿。'};
        if(forwarded?.saved){
          const record=forwarded;
          const valid=()=>record===forwarded && !state.working && guard() && unchanged() &&
            !busy(doc) && !restricted(source) && fresh(record.start) && record.signature===signature();
          if(forwarding || !valid() || !Array.isArray(indexes) || indexes.length!==new Set(indexes).size ||
              !indexes.every(i=>i===0 || record.extras.has(i)))return fail;
          forwarding=true;
          try{
            return await writeMail(message,indexes.map(i=>i===0?record.original:record.extras.get(i)),valid,true);
          }finally{forwarding=false;}
        }
        if(forwarding || state.working || !guard() || !unchanged() || busy(doc) || restricted(source) ||
           !Array.isArray(indexes) || new Set(indexes).size!==indexes.length ||
           indexes.some(i=>!Number.isSafeInteger(i)||i<0||i>=choices.length ||
             (!reuseAvailable && choices[i].disabled)))return fail;
        const stamp=Date.now();
        const selected=indexes.filter(i=>i>0).map(i=>i-1);
        // save() 已在每一步核對 unchanged()，其內部 guard 不可再呼叫自身。
        const stable=()=>fresh(stamp) && guard() && !busy(doc) && !restricted(source) &&
          selected.every(i=>i>=rows.length?reuseAvailable && reusable():
            links[i] && attachmentLink(rows[i],docNo)?.href===links[i].href);
        const valid=()=>stable() && unchanged() && (!reuseAvailable || reusable());
        if(!valid())return fail;
        forwarding=true;
        let remaining=root.GW_NTPC_EML.limit;
        const files=[];
        try{
          for(const i of selected){
            const name=links[i]?.name || choices[i+1].name;
            const file=reuseAvailable?cached.bundle.attachments[i]:
              {name,bytes:await readAttachment(links[i],valid,remaining,root.AbortSignal.timeout(15000))};
            if(!valid() || !file?.bytes?.length || file.bytes.length>remaining ||
                !(noticeSignature(name,file.bytes) || (/\.zip$/i.test(name) &&
                  String.fromCharCode(...file.bytes.slice(0,4))==='PK\x03\x04')))return fail;
            remaining-=file.bytes.length;
            files.push(file);
          }
          if(indexes.includes(0)){
            if(!reuseAvailable){
              const result=await save([0],stable,true);
              if(state.pdf)choices[0].disabled=true;
              if(!result?.ok || result.received!==1 || !valid())return fail;
            }
            const original=reuseAvailable?cached.bundle.original:bundle?.original;
            if(!original || original.bytes.length>remaining)return fail;
            files.unshift(original);
          }
          if(!valid())return fail;
          const result=await writeMail(message,files,valid,true);
          if(result?.ok && valid() && indexes.includes(0) && !reuseAvailable){
            remember(stamp,signature(),files[0],new Map(selected.map((i,k)=>[i+1,files[k+1]])));
          }
          return result;
        }finally{
          forwarding=false;
          bundle=historyProof=null;
        }
      }
      function finalized(){
        return !!root.GW_SPEED_RECEIPT?.decision?.(doc) ||
          !!shown(doc,'.aside-mod.comment-list.active .comment-list-group > li.comment-type-4').length ||
          !!shown(doc,'.aside-mod.flow-list.active .flow-list-group > li.comment-type-4').length;
      }
      async function verifiedHistory(file,current,final,scan){
        if(!file || (file.decided===true)!==final || !Number.isSafeInteger(file.lastModified) || file.lastModified<=0 ||
            file.lastModified>Date.now()+1000 || !file.b64 || file.b64.length>32*1024*1024)return null;
        const proof=proofRows();
        if(!proof?.flow?.length || !current())return null;
        try{
          const bytes=Uint8Array.from(root.atob(file.b64),ch=>ch.charCodeAt(0));
          if(String.fromCharCode(...bytes.slice(0,5))!=='%PDF-' || !/%%EOF\s*$/.test(String.fromCharCode(...bytes.slice(-1024))))return null;
          const pdf=await root.GongwenParser.readPdf(root.pdfjsLib,bytes.slice(),{maxPages:30});
          const complete=completeRows(proof,scan);
          if(!complete)return null;
          const result=root.GW_NTPC_HISTORY.inspect(pdf,{docNo,subject,...complete,reportAt:file.lastModified,reuse:!final});
          const rows=JSON.stringify(proof);
          return result.ok && result.flowMatched===proof.flow.length && current() && rows===JSON.stringify(proofRows())?
            {file:{name:file.name,bytes},rows}:null;
        }catch{return null;}
      }
      let gmailBusy=false;
      async function prepareCase(message,guard,reportGuard,say,decided=false,archive=null){
        let stage='busy';
        const fail=(message,code=stage)=>({ok:false,message,code});
        if(gmailBusy || state.working || !guard() || !unchanged())return fail('請等本案取檔完成。');
        if(!eligible() || links.some(link=>!link) || new Set(names).size!==names.length)
          return fail('附件清單、外站連結或件數待核對。尚未上傳 Gmail。','attachments');
        if(!proofRows()?.flow?.length)return fail('尚未讀到完整簽核流程，未重複下載。','noHistory');
        const started=Date.now(),api=root.chrome.runtime;
        const stable=()=>fresh(started) && reportGuard() && bound() && (gmailSession ? mailPage() : source.isConnected && !restricted(source) &&
          heading(doc,docNo)===title && same(rows,readRows(doc)) &&
          links.every((l,i)=>attachmentLink(rows[i],docNo)?.href===l.href) && externalKey()===JSON.stringify(outside));
        const valid=()=>guard() && stable();
        const changed='目前案件或信件內容已變動，停止建立草稿。';
        const errors={folder:'請先在寄信設定連結「公文」資料夾，再按寄信。',size:'有檔案超過單檔讀取上限 24 MiB。',
          ambiguous:'本案有內容不同的同名檔，請先確認要保留的版本。',identity:'無法辨識本案檔名或格式。',
          login:'請確認第一個 Gmail 帳戶已登入學校信箱。',account:'第一個 Gmail 帳戶與設定不符，請核對「我的設定 → 寄信與群組」的完整信箱和登入順序。',
          busy:'寫信頁或取檔工作已在使用。',to:'Gmail 收件人與草稿不符。',files:'附件名稱、內容或總大小未通過檢查。',
          stale:changed,verify:'尚未核對全部 Gmail 附件，請查看草稿。',upload:'附件上傳未完成，請查看 Gmail。'};
        gmailBusy=true;
        try{
          stage='folder';
          say('正在核對同案資料夾…');
          const prefs=await namingPlan;
          const labels=root.GW_EDITION.archiveNames(docNo,subject,prefs.renames);
          const read=()=>api.sendMessage({type:'CH_CASE_FILES',no:docNo,subject,names:allNames,...prefs,...legacyOriginal(source,docNo,subject)});
          if(!valid())return fail(changed);
          let local=archive?.local || await read();
          if(!valid())return fail(changed);
          if(!local?.ok){
            if(local?.reason==='folder')await api.sendMessage({type:'CH_OPEN_SETUP'});
            return fail(errors[local?.reason]||'讀取同案資料夾失敗，未重複下載。',local?.reason||stage);
          }
          stage='original';
          if(local.files.length!==allNames.length+1)return fail('附件清單已變動，請重新核對。');
          const missing=local.files.flatMap((f,i)=>f?[]:[i]),reused=local.files.length-missing.length;
          const decode=file=>Uint8Array.from(root.atob(file.b64),c=>c.charCodeAt(0));
          const verifyMain=async file=>await root.GW_NTPC_EML.verifyOriginal(decode(file),subject);
          if(local.files[0] && !await verifyMain(local.files[0]))return fail('現有原函與本案不符，請檢查同案資料夾。');
          if(missing.length){
            stage='download';
            say('沿用 '+reused+' 件，正在補存 '+missing.length+' 件…');
            const inside=missing.filter(i=>i<=rows.length);
            if(!valid())return fail(changed);
            if(inside.length){
              for(const i of inside){
                choices[i].disabled=false;
                if(i===0)state.pdf=false;else state.files.delete(rows[i-1].code);
              }
              const saved=await save(inside,valid,false,archive?.prepared);
              if(!saved?.ok || saved.received!==inside.length)return fail('補存未完成，請檢查下載紀錄。');
              await waitForExport(doc,valid);
            }
            for(const i of missing.filter(i=>i>rows.length)){
              if(!valid())return fail(changed);
              const url=outside[i-rows.length-1],name=allNames[i-1];
              const file=await api.sendMessage({type:'CH_PUBLIC_PDF',url});
              if(!file?.ok || file.name!==name || !valid())return fail('外站附件無法核對，尚未建立草稿。');
              const nonce=crypto.randomUUID(),send=(type,data={})=>api.sendMessage({type,nonce,...data});
              if(!(await send('NTPC_MAIL_PLAN',{docNo,subject,pdf:false,names:[name],...(prefs.renames?{renames:prefs.renames}:{})}))?.ok)return fail('外站檔案尚未存入。');
              try{
                if(!valid() || !(await send('NTPC_MAIL_BYTES',{name,b64:file.b64}))?.ok ||
                   !(await send('NTPC_MAIL_DONE'))?.ok)return fail('外站附件下載未完成。');
              }finally{await send('NTPC_MAIL_END').catch(()=>{});}
            }
            if(!valid())return fail(changed);
            local=await read();
            if(!local?.ok || local.files.some(f=>!f))return fail(errors[local?.reason]||'未能在所選資料夾確認補存檔案。');
            if(!await verifyMain(local.files[0]))return fail('補存原函與主旨不符。');
          }
          stage='attachments';
          for(const [i,file] of local.files.slice(1).entries()){
            const data=decode(file),name=allNames[i];
            if(!(noticeSignature(name,data)||(/\.zip$/i.test(name)&&String.fromCharCode(...data.slice(0,4))==='PK\x03\x04')))
              return fail('附件格式未通過核對，未上傳 Gmail。');
          }
          if(!valid())return fail(changed);
          stage='history';
          say('正在比對同案歷程、簽核意見和所有關卡…');
          bundle={original:local.files[0],attachments:local.files.slice(1)};
          const wasFinal=finalized(),final=decided || wasFinal;
          const scan=await allComments(valid);
          if(!scan || !valid())return fail(unread);
          historyProof=await verifiedHistory(local.history,valid,final,scan);
          if(!valid() || wasFinal!==finalized())return fail(changed);
          const historyReused=!!historyProof;
          // 尚在流轉的案子若簽核內容確有改變，使用最新原生報表附信，不另存每一個中間版本。
          const interim=!final && !!local.history;
          if(!historyReused)say('正在匯出並核對最新完整歷程…');
          const result=historyReused?{ok:true}:await history(valid,stable,archive?.authorize,!archive,interim,final,{scan,gmailDraft:!archive});
          const proof=historyProof;
          const authorized=()=>stable() && wasFinal===finalized() && !!proof && proof.rows===JSON.stringify(proofRows());
          if(!result?.ok || !authorized())return fail(result?.message||'未能確認最新簽辦歷程。');
          const historyMode=historyReused?'reused':result.memoryOnly?'memory':'saved';
          if(archive){
            if(!await archive.authorize() || !authorized())return fail(changed);
            // 清單「存檔」只交回件數，沿用的原檔限本案三分鐘內製作本機核准通知。
            bundle={original:{name:labels.original,bytes:decode(local.files[0])},
              attachments:local.files.slice(1).map((file,i)=>({name:labels.attachment(allNames[i]),bytes:decode(file)}))};
            keepForDraft(archive.startedAt);
            await result.releaseReport?.();
            return {ok:true,pdf:true,count:allNames.length,total:allNames.length,history:historyMode,reused,added:missing.length};
          }
          stage='gmail';
          const files=[{name:labels.original,b64:local.files[0].b64,type:'application/pdf'},
            {name:final?'簽辦歷程表_決行.pdf':labels.history,b64:encode(proof.file.bytes),type:'application/pdf'},
            ...local.files.slice(1).map((file,i)=>({name:labels.attachment(allNames[i]),b64:file.b64,
              type:/\.pdf$/i.test(file.name)?'application/pdf':'application/octet-stream'}))];
          const request=crypto.randomUUID();
          function verify(m,s,reply){
            if(m?.type!=='CH_DRAFT_CURRENT' || m.request!==request || !api.id || s.id!==api.id || s.tab)return false;
            reply({ok:authorized()});return false;
          }
          const warning=result.opinionWarning===true?{opinionWarning:true}:{};
          say((result.opinionWarning?'簽核意見有差異，已附本次歷程。':'')+'正在開啟學校 Gmail，核對 '+files.length+' 份附件…');
          api.onMessage.addListener(verify);
          try{
            const r=await api.sendMessage({type:'CH_GMAIL_DRAFT',request,message,files,...warning});
            if(!r?.ok)return fail(errors[r?.reason]||'未能確認 Gmail 草稿，請查看寫信頁。');
            if(r.count===files.length && authorized())await result.releaseReport?.();
            // 只將已核對的 Gmail 檔名與本次歷程的開啟位置交給面板，檔案內容留在本次工作。
            return {ok:true,count:r.count,reused,added:missing.length,fileNames:files.map(f=>f.name),reveal:result.reveal,
              historyMode,...warning,detail:result.detail,
              message:'Gmail 草稿已附 '+r.count+' 份檔案，未寄出。'};
          }finally{api.onMessage.removeListener(verify);}
        }catch{return fail('本案處理中斷，請檢查下載或 Gmail 狀態。未寄出。');}
        finally{gmailBusy=false;bundle=historyProof=null;}
      }
      const gmail=async(message,guard,reportGuard,say,decided)=>{
        if(gmailBusy || gmailSession || !guard() || !bound() || !mailPage())
          return {ok:false,code:'busy',message:'請先確認目前案件，或等候本次取檔完成。'};
        const editor=only(shown(doc,'.ContentEditor'));
        const info=root.GW_SPEED_RECEIPT?.portalInfo?.(editor,docNo);
        const needPortal=info && !info.ready && !readRows(doc)?.some(row=>row.remote);
        if(needPortal){
          say('正在核對新北附件下載區…');
          if(!await preparePortal(editor,docNo,guard) || !guard())
            return {ok:false,message:'未取得下載區清單，請核對原函發文字號及附件下載區。未寄出。'};
        }
        if(needPortal || editor!==source || !same(rows,readRows(doc)) || title!==heading(doc,docNo)){
          const host=doc.createElement('div');host.hidden=true;container.append(host);
          const other=mount(doc,host,{docNo,source:editor,current:guard,currentReport:reportGuard});
          try{
            const fresh=other.mail(subject);
            if(!fresh || needPortal && !readRows(doc)?.some(row=>row.remote) && !root.GW_SPEED_RECEIPT.portalInfo(editor,docNo)?.ready)
              return {ok:false,message:'尚未取得同案附件，請核對本案。'};
            return await fresh.gmail(message,guard,reportGuard,say,decided);
          }finally{other();host.remove();}
        }
        gmailSession=true;
        try{return await prepareCase(message,guard,reportGuard,say,decided);}
        finally{gmailSession=false;}
      };
      const resumeArchive=(local,valid,authorize,startedAt,decided,prepared)=>prepareCase(null,valid,valid,()=>{},decided,{local,authorize,startedAt,prepared});
      const plannedNames=namingPlan.then(prefs=>{
        const labels=root.GW_EDITION?.archiveNames?.(docNo,subject,prefs.renames);
        return labels?[labels.original,finalized()?'簽辦歷程表_決行.pdf':labels.history,...allNames.map(labels.attachment)]:null;
      });
      return {choices,plannedNames,gmail,resumeArchive,save,saveSelection,completedSelection,history,checkHistory,saveDraft,forwardDraft,prepareApproval,historyReady:()=>!!proofRows(),historySignature:()=>JSON.stringify(proofRows()),sameHistory,collect,keepForDraft,
        externalNames:reuseAvailable?[]:outside.map(url=>root.GW_EDITION.publicAttachment(url).name),
        reuseDraft:reuseAvailable && cached.historyProof?reuseDraft:null,
        reuseForwardOnly:reuseAvailable && !cached.historyProof,discardDraft(){bundle=historyProof=reportScan=null;reportAt=null;forgetForward();},
        missing:!reuseAvailable && (plan.outside || plan.expected>rows.length)};
    };
    dispose.report = () => ({pdf:state.pdf,count:state.files.size,total:rows?.length??-1,
      note:notice.textContent.slice(0,220)});
    return dispose;
  }
  // 只取原函標頭的明確日期，不可把說明中的報名或活動日期當成發文日期。
  function header(source){
    const dates=[],types=[];
    for(const node of shown(source,':scope > div, :scope > p, :scope > ul > li')){
      if(node.querySelector('ul,ol,textarea,input,[contenteditable=true]') ||
         node.closest('.RecipientLineheight,.Signature,.comment-text-input'))continue;
      const text=compact(node);
      const css=node.ownerDocument.defaultView.getComputedStyle(node,'::before').content||'';
      const label=(node.getAttribute('aria-label') || css.replace(/^["']|["']$/g,'')).replace(/\s+/g,'').replace(/[：:]$/,'');
      if(label==='主旨'||label==='說明'||/^主旨:|^說明:/.test(text))break;
      if(label==='發文日期' || /^發文日期:/.test(text))dates.push(text.replace(/^發文日期:/,''));
      const type=text.match(/^(?:[\u4e00-\u9fff]{2,32}?)?(開會通知單|會勘通知單|書函|函)$/);
      if(type && (!label || /^(?:none|normal|文別|機關名稱)$/.test(label)))types.push(type[1]);
    }
    if(dates.length!==1 || types.length>1)return {};
    const m=/^(?:中華民國|民國)?(\d{2,3})(?:年|[./-])(\d\d?)(?:月|[./-])(\d\d?)日?$/.exec(dates[0]);
    if(!m)return {};
    const y=Number(m[1])+1911,mo=Number(m[2]),day=Number(m[3]);
    const date=new Date(Date.UTC(y,mo-1,day));
    if(date.getUTCFullYear()!==y||date.getUTCMonth()!==mo-1||date.getUTCDate()!==day)return {};
    return {date:dates[0],docType:types[0]||'函'};
  }
  // 一律先用 SPEED 原始檔名核對來源。背景下載、同案資料夾和 Gmail 僅需更名對照，
  // 不傳遞說明全文、下載區驗證碼或簽核資料。讀不到說明也可用附件欄和原檔名。
  async function naming(source,docNo,subject,names=[],rows=[]){
    const parser=root.GongwenParser;
    if(!parser)return {};
    let field='',body='';
    try{field=root.GW_SPEED_RECEIPT?.declaration?.(source)||'';}catch{}
    try{body=root.GW_SPEED_READER?.read(source.ownerDocument)?.body||'';}catch{}
    const prefs={};
    if(names.length && parser.attachmentNames){
      const targets=parser.attachmentNames(names,{field,body,references:rows.map(row=>!!row.reference)});
      const renames=names.flatMap((name,i)=>name===targets[i]?[]:[[name,targets[i]]]);
      if(renames.length)prefs.renames=renames;
    }
    return prefs;
  }
  // 舊版發文日期檔名僅供讀取同案舊檔。新下載和 Gmail 一律用原函.pdf。
  function legacyOriginal(source,docNo,subject){
    const parser=root.GongwenParser;
    try{
      const mainName=parser.mainDocFileName({...header(source),docNo,subject:parser.shortTopicName({subject})},
        {includeDocNoInMain:true});
      if(safeName(mainName))return {mainName};
    }catch{}
    return {};
  }
  function caseSubject(doc,source){
    const first=source.querySelector(':scope > ul > li');
    // 歷程逐字核對使用完整主旨，資料夾名稱交由下載端縮短。
    const subject=(root.GW_SPEED_READER?.read(doc)?.subject || first?.textContent || '').trim()
      .replace(/^(?:主旨|開會事由)[：:]\s*/,'');
    return subject.length<=500?subject:'';
  }
  function restricted(source){
    // SPEED 會用 ::before 畫出「密等」欄。檢查表頭，勿把一般活動說明當成密等。
    if(!source || !/[密閱]/.test(value(source)))return false;
    return all(source,':scope > div').some(el=>{
      const text=compact(el);
      if(!/[密閱]/.test(text))return false;
      const prefix=el.getAttribute('aria-label') || el.ownerDocument.defaultView.getComputedStyle(el,'::before').content || '';
      return /^(?:限制閱覽|限閱|密件|機密|一般公務機密|極機密|絕對機密)$/.test(text) ||
        /^密等(?:及解密條件或保密期限)?[：:]?[【（(「]?(?:密|保密|機密|一般公務機密|極機密|絕對機密|限閱)/.test(prefix.replace(/["'\s]/g,'')+text);
    });
  }
  function requirements(source) {
    const field=root.GW_SPEED_RECEIPT?.declaration?.(source) || '';
    const portal=root.GW_SPEED_RECEIPT?.portalInfo?.(source);
    const names=field.match(/\.(?:pdf|docx?|xlsx?|pptx?|od[tsp]|zip|rar|7z|csv|rtf|png|jpe?g)(?=[^a-z0-9]|$)/ig)||[];
    const count=field.match(/(?:共|計)?\s*(\d{1,2})\s*(?:件|份|個檔)/);
    // 常見「中文資料.pdf（系統檔名.pdf）」只是同一檔案的兩個名稱。
    const listed=field.normalize('NFKC').replace(/(\.[a-z0-9]{2,5})\s*\([^()、,;\n]+\1\)/ig,'$1')
      .match(/[^()、,;\n\s]+\.(?:pdf|docx?|xlsx?|pptx?|od[tsp]|zip|rar|7z|csv|rtf|png|jpe?g)(?![a-z0-9])/ig);
    const listedCount=listed?new Set(listed.map(n=>n.toLowerCase())).size:names.length;
    let expected=Math.max(listedCount,Number(count?.[1]||0));
    const saved=catalogue(source,portal);
    if(portal)expected=saved?saved.rows.length+portal.rows.length:portal.expected;
    const routes=new Map(),direct=new Map();
    let outside=false,allDirect=true;
    const publicNames=new Set();
    const lines=[...source.querySelectorAll(':scope > div,li')].filter(el=>!el.querySelector('li') &&
      !el.closest('.RecipientLineheight,.Signature,form input,textarea,.comment-text-input') && visible(el));
    for (const el of lines) {
      const s=value(el), t=s.replace(/\s/g,'');
      if(portal && root.GW_SPEED_RECEIPT.portalLine(t)){
        if(!portal.ready && !saved){outside=true;allDirect=false;}
        continue;
      }
      if(/檢附|隨函附|如附件|詳附件/.test(t))expected=Math.max(1,expected);
      if(!/(?:附件|附檔|檔案|簡章|表件|資料|另行|網站|自行|請至|逕至|請上|下載區).{0,60}下載|下載.{0,24}(?:附件|附檔|檔案|區|網站|網址|連結|專區|簡章|表件|專頁|驗證碼)|附件.{0,18}https?:/i.test(t)) continue;
      // 系統操作指引可能寫「請自行下載並參閱『操作手冊』」。沒有檔案或連結的參閱指引不是另附檔案。
      const reference=/下載(?:並|及|後)?(?:請)?(?:參閱|參考|查閱|詳閱)[^。；]{0,55}(?:操作手冊|操作指南|操作說明)/.test(t);
      if(reference && !/附件|附檔|檔案|簡章|表件|另附|檢附|表單|驗證碼|https?:|www\.|\.(?:pdf|docx?|xlsx?|od[tsp]|zip|rar|7z|png|jpe?g)\b/i.test(t)
         && t.match(/下載/g)?.length===1 && !el.querySelector('a[href]'))continue;
      outside=true;
      const textUrls=(s.match(/https:\/\/[^\s<>"'，；、。】）》]+/ig)||[]).map(u=>u.replace(/[).,;]+$/,''));
      const actionable=/(?:附件|附檔|檔案|簡章|表件|資料|檢附|表單).{0,60}下載|下載.{0,30}(?:附件|附檔|檔案|簡章|表件|資料|表單)/.test(t) &&
        !/驗證碼|密碼|登入|報名網址|線上報名|填寫表單|勿下載|不用下載|無須下載|不需下載/.test(t);
      const candidates=[...all(el,'a[href]').filter(visible).map(a=>a.getAttribute('href')),...textUrls];
      const declared=t.match(/(?:共|計)?(\d{1,2})(?:件|份|個檔)/);
      const listed=new Set();
      if(!actionable || !candidates.length || /http:\/\//i.test(s))allDirect=false;
      for (const raw of candidates) {
        const publicItem=root.GW_EDITION?.publicAttachment?.(raw);
        if(!publicItem || !/\.pdf$/i.test(publicItem.name))allDirect=false;
        else {
          listed.add(publicItem.url);
          publicNames.add(publicItem.name.toLowerCase());
        }
        try {
          if(!/^https:\/\//i.test(raw)||/[\s\\<>]/.test(raw))continue;
          const u=new URL(raw);
          if(u.username||u.password||u.port||!/\.(?:edu|gov)\.tw$/i.test(u.hostname)||
              /^(?:doc[\d-]*|govcloud)\.ntpc\.gov\.tw$/i.test(u.hostname) ||
              /login|sso|auth|token|ticket|session|password|\/(?:save|update|delete|submit|logout)|(?:key|pin|code|sid)=/i.test(decodeURIComponent(u.href)))continue;
          if(/報名|填寫表單/.test(t) && !/download|attach|\/file|\.pdf\b/i.test(u.href))continue;
          routes.set(u.href,u.hostname);
          if(actionable && root.GW_EDITION?.publicAttachment?.(u.href))direct.set(u.href,u.hostname);
        }catch{}
      }
      if(declared && +declared[1]>listed.size)allDirect=false;
    }
    // 僅當每一段外站下載指示都對應到公開直連 PDF，才可自動沿用這批原檔。
    const mailLinks=outside && allDirect && direct.size>0 && direct.size<=10 &&
      routes.size===direct.size && publicNames.size===direct.size?[...direct.keys()]:[];
    return {expected,outside,routes,direct,mailLinks};
  }
  // 網站需驗證或另選附件時，可把剛取得的原檔拖回公文頁。本機另存，不上傳到 SPEED。
  function mountLocalDrop(doc,card,valid,no,subject){
    const info=doc.createElement('label');
    info.style.cssText='display:block;border:1px dashed #548974;padding:8px;margin:10px 0;border-radius:6px';
    info.textContent='將另行下載的原檔拖到這裡，或選檔存入本案。每檔最多 24 MiB。';
    const input=doc.createElement('input');
    input.type='file';input.multiple=true;
    input.accept='.pdf,.docx,.xlsx,.pptx,.doc,.xls,.ppt,.odt,.ods,.odp,.png,.jpg,.jpeg,.zip';
    input.style.cssText='display:block;width:100%;margin-top:6px';
    const status=doc.createElement('div');
    status.setAttribute('role','status');
    let busy=false;
    const say=text=>{status.textContent=text;};
    const current=()=>info.isConnected && valid();
    async function save(files){
      if(busy || !files.length)return;
      if(!current())return say('本案已切換或逾時。請回原函核對。');
      const names=files.map(f=>'外站_'+f.name.normalize('NFC'));
      if(files.length>20 || new Set(names.map(n=>n.toLowerCase())).size!==files.length ||
         files.some((f,i)=>!f.size || f.size>24*1024*1024 || names[i].length>120 ||
           /[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(names[i]) ||
           !/\.(pdf|docx?|xlsx?|pptx?|od[tsp]|png|jpe?g|zip)$/i.test(names[i])))
        return say('請檢查檔案格式、大小或重名，一次至多 20 件。');
      const nonce=crypto.randomUUID();
      const send=(type,fields={})=>root.chrome.runtime.sendMessage({type,nonce,...fields});
      let start=false;
      busy=input.disabled=true;
      try{
        const source=only(shown(doc,'.ContentEditor'));
        const {renames}=await naming(source,no,subject,names);
        if(!current() || !(await send('NTPC_MAIL_PLAN',{docNo:no,subject,pdf:false,names,...(renames?{renames}:{})}))?.ok)
          return say('目前有下載工作或無法建立本案資料夾，請在下載結束後再選檔。');
        start=true;
        for(const [i,f] of files.entries()){
          if(!current())throw Error();
          say('正在核對外站檔案 '+(i+1)+' / '+files.length);
          const bytes=new Uint8Array(await f.arrayBuffer());
          const signature=/\.zip$/i.test(names[i]) ? String.fromCharCode(...bytes.subarray(0,4))==='PK\x03\x04':
            noticeSignature(names[i],bytes);
          if(!signature || bytes.length!==f.size || !current() ||
            !(await send('NTPC_MAIL_BYTES',{name:names[i],b64:encode(bytes)}))?.ok)throw Error();
        }
        const result=await send('NTPC_MAIL_DONE');
        start=false;
        if(!current() || !result?.ok || result.received!==files.length)throw Error();
        say('已另存 '+files.length+' 件外站檔案至本案資料夾。請核對內容，尚未上傳或補附。');
      }catch{say('部分檔案未能核對，請查看下載紀錄與原檔，已存檔案保留。');}
      finally{
        if(start)try{await send('NTPC_MAIL_END');}catch{}
        busy=input.disabled=false;
        input.value='';
      }
    }
    input.addEventListener('change',e=>{if(e.isTrusted)return save([...input.files]);});
    for(const type of ['dragover','drop'])info.addEventListener(type,e=>{
      e.stopPropagation();e.preventDefault();
      if(e.isTrusted && type==='drop' && e.dataTransfer?.files)return save([...e.dataTransfer.files]);
    });
    info.append(input,status);
    card.append(info);
  }
  function showExternal(doc,plan,current,no,subject,requested) {
    const host=doc.createElement('div');
    host.id='gw-file-outside';
    doc.getElementById(host.id)?.remove();
    const box=host.attachShadow({mode:'closed'});
    const card=doc.createElement('aside');
    card.style.cssText='position:fixed;left:14px;bottom:84px;max-width:330px;background:white;color:#103831;border:2px solid #197568;border-radius:12px;padding:14px;font:15px/1.55 Microsoft JhengHei,sans-serif;z-index:2147483646;box-shadow:0 3px 12px #0002';
    card.style.maxHeight='70vh';card.style.overflow='auto';
    card.textContent=(requested.size?'已要求下載 '+requested.size+' 件外站直連，請看清單完成件數。':'原函另有網站下載指示。')+
      '外站檔名加「外站_」。請核對原檔，再依需要補附。';
    const close=()=>host.remove();
    const started=Date.now();
    const active=()=>host.isConnected && Date.now()>=started && Date.now()-started<180000 && current();
    for(const [url,hostname] of plan.routes) {
      const link=doc.createElement('a');
      link.href=url;link.target='_blank';link.rel='noreferrer noopener';
      link.textContent=(requested.has(url)?'直連備用 · ':'開啟附件下載頁 · ')+hostname;
      link.style.cssText='display:block;margin:8px 0;color:#075e63;text-decoration:underline';
      link.addEventListener('click',e=>{if(!e.isTrusted||!active()){e.preventDefault();close();}});
      card.append(link);
    }
    if(!plan.routes.size)card.append('請依原函所列網址及下載方式取得原檔。');
    if(root.chrome?.runtime?.sendMessage && subject)mountLocalDrop(doc,card,active,no,subject);
    const b=doc.createElement('button');b.type='button';b.textContent='收合';b.onclick=close;
    card.append(b);box.append(card);doc.body.append(host);
    doc.defaultView.setTimeout(close,180000);
  }
  // SPEED 可能先下載原函，再重繪簽核意見。只等待載入，不重按匯出或關閉對話框。
  async function waitForExport(doc,stillHere){
    const dialog=()=>shown(doc,'dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true],.modal.show,.k-window,input[type=password]').length;
    for(let i=0;i<35 && stillHere() && !dialog() && shown(doc,'.k-loading-mask,.k-overlay').length;i++)
      await new Promise(resolve=>doc.defaultView.setTimeout(resolve,120));
  }
  async function waitForComments(doc,tools,valid){
    for(let i=0;i<25 && valid() && !tools.historyReady() &&
        shown(doc,'.aside-mod.comment-list.active').length===1;i++)
      await new Promise(resolve=>doc.defaultView.setTimeout(resolve,120));
  }
  // 下載與擬辦分開。原函即使有複雜的說明結構，也不必先轉成公告段落。
  async function fromList(doc,docNo,current,nonce,startedAt=Date.now(),decided=false) {
    const source=only(shown(doc,'.ContentEditor'));
    const title=heading(doc,docNo);
    if(!title || !source || !current() || busy(doc))return {ok:false,code:'loading'};
    if(restricted(source))return {ok:false,code:'restricted'};
    if(!source.querySelector('ul > li') || !value(source))return {ok:false,code:'loading'};
    // 下載區失效仍匯出原函與能取得的同案附件，清單保留缺件提示。
    const portalAvailable=await preparePortal(source,docNo,current);
    if(!current() || !source.isConnected || heading(doc,docNo)!==title || restricted(source))return {ok:false,code:'changed'};
    let rows,plan,stable=0;
    // SPEED 先顯示原函，來文附件稍後才掛上。等候同一組按鈕穩定，空列多等一輪。
    for(let i=0;i<35;i++){
      if(!current() || !source.isConnected || heading(doc,docNo)!==title)return {ok:false,code:'changed'};
      const now=readRows(doc);
      plan=requirements(source);
      stable=now && same(rows,now) ? stable+1 : 0;
      rows=now;
      if(stable>=3 && !busy(doc) && (!portalAvailable || rows.length>=plan.expected && rows.length || (!plan.expected && i>=22))) break;
      await new Promise(r=>doc.defaultView.setTimeout(r,180));
    }
    if(!rows || stable<3 || busy(doc))return {ok:false,code:'unsettled'};
    const marker=doc.createElement('div');
    marker.hidden=true;
    doc.body.append(marker);
    const holder=marker.attachShadow({mode:'closed'}).appendChild(doc.createElement('div'));
    let dispose,capture;
    const extras=[];
    try{
      const check=()=>current() && heading(doc,docNo)===title &&
        source.isConnected && source===only(shown(doc,'.ContentEditor'));
      dispose=mount(doc,holder,{docNo,source,current:check});
      const before=dispose.report();
      const requestedBefore=before.pdf || before.count;
      let transfer,subject,planned=false;
      const requested=new Set();
      const stillHere=()=>check() && !busy(doc) && !restricted(source);
      if(nonce && root.chrome?.runtime?.sendMessage){
        const field=root.GW_SPEED_RECEIPT?.declaration?.(source) || '';
        const names=field.normalize('NFC').split(/[（()）、;；，,\n]/).map(s=>s.trim().replace(/[。]$/,''))
          .filter(s=>/\.[a-z0-9]{2,5}$/i.test(s) && !/[\\/:*?"<>|]/.test(s));
        subject=caseSubject(doc,source);
        const entries=new Map();
        for(const item of rows){
          const link=attachmentLink(item,docNo);
          if(link===false)return {ok:false,note:'來文附件下載連結與本案不符。'};
          if(link)entries.set(item.button,link);
        }
        const targets=[...entries.values()].map(v=>v.name);
        const listed=entries.size===rows.length?targets:[...new Set([...targets,...names])];
        const outsideNames=[...plan.direct.keys()].map(url=>root.GW_EDITION.publicAttachment(url).name);
        const prefs=await naming(source,docNo,subject,[...listed,...outsideNames],rows);
        if(!stillHere())return {ok:false,code:'changed'};
        // 已連結目錄且能確定檔案清單時，先找同案。首次存檔及未連結目錄沿用原下載流程。
        if(subject && entries.size===rows.length && plan.expected<=rows.length+plan.mailLinks.length &&
            (!plan.outside || plan.mailLinks.length && plan.mailLinks.length===plan.direct.size)){
          const extra=plan.mailLinks.map(url=>root.GW_EDITION.publicAttachment(url).name);
          const local=await root.chrome.runtime.sendMessage({type:'CH_CASE_FILES',no:docNo,subject,names:[...targets,...extra],...prefs,...legacyOriginal(source,docNo,subject)}).catch(()=>null);
          const valid=()=>stillHere() && same(rows,readRows(doc)) && caseSubject(doc,source)===subject &&
            rows.every(item=>attachmentLink(item,docNo)?.href===entries.get(item.button)?.href) &&
            JSON.stringify(requirements(source).mailLinks)===JSON.stringify(plan.mailLinks);
          if(!valid())return {ok:false,code:'changed'};
          if(local?.reason==='ambiguous' || local?.reason==='size')
            return {ok:false,note:local.reason==='size'?'同案檔案超過核對上限，未重複下載。':'同案有不同內容的同名檔，未重複下載。'};
          if(local?.ok && (local.history || local.files?.some(Boolean))){
            const authorize=async()=>valid() && (await root.chrome.runtime.sendMessage({type:'GWL_FILE_CACHED',nonce}))?.ok===true && valid();
            const tools=dispose.mail(subject);
            if(!tools || !await authorize())return {ok:false,note:'清單或原函已變動，未重複下載。'};
            await waitForComments(doc,tools,valid);
            const result=await tools.resumeArchive(local,valid,authorize,startedAt,decided);
            return result.ok?result:{ok:false,note:result.message};
          }
        }
        if(requestedBefore)return {ok:false,code:'already'};
        const ready=await root.chrome.runtime.sendMessage({type:'GWL_FILE_PLAN',nonce,subject,...prefs,
          names:listed,count:rows.length});
        planned=ready?.ok===true;
        if(entries.size){
          if(!ready?.ok)return {ok:false,note:'Chrome 下載分案未啟用，請核對小幫手的下載權限。'};
          transfer={entries,nonce};
        }
        if(!check()||!same(rows,readRows(doc)))return {ok:false,code:'changed'};
        if(ready?.ok && plan.direct.size && !restricted(source)){
          for(const url of [...plan.direct.keys()].slice(0,10)){
            if(!stillHere() || !same(rows,readRows(doc)) || !requirements(source).direct.has(url))
              return {ok:false,code:'changed'};
            try{
              const receipt=await root.chrome.runtime.sendMessage({type:'GWL_FILE_PUBLIC',nonce,url});
              if(receipt?.ok)requested.add(url);
            }catch{ /* 外站取檔失敗，保留原函及站內附件存檔。 */ }
          }
        }
      }
      if(requestedBefore)return {ok:false,code:'already'};
      if(planned && root.GW_NTPC_EML && (!plan.outside || plan.mailLinks.length) &&
          plan.expected<=rows.length+plan.mailLinks.length &&
          (!rows.length || transfer?.entries.size===rows.length)){
        let size=0;
        if(transfer)transfer.remember=file=>{
          size+=file.bytes.length;
          if(size<=root.GW_NTPC_EML.limit)extras.push(file);
          else extras.length=0;
        };
        capture=originalCapture(doc);
      }
      await dispose.requestAll(check,true,transfer);
      const report=dispose.report();
      // 沿用轉寄面板的原生報表與 PDF 核對，只帶回狀態，歷程不進入公告或清單。
      if(planned && report.pdf && report.count===rows.length){
        report.history='unavailable';
        try{
          const valid=()=>stillHere() && same(rows,readRows(doc)) && caseSubject(doc,source)===subject &&
            rows.every(item=>attachmentLink(item,docNo)?.href===transfer?.entries.get(item.button)?.href);
          const approval=async type=>(await root.chrome.runtime.sendMessage({type,nonce}))?.ok===true;
          await waitForExport(doc,()=>check() && same(rows,readRows(doc)));
          const tools=subject && valid() && dispose.mail(subject);
          if(tools)await waitForComments(doc,tools,valid);
          if(tools && valid() && (tools.historyReady() || capture)){
            const before=tools.historySignature();
            report.history='receipt';
            const receipt=await root.chrome.runtime.sendMessage({type:'GWL_FILE_RECEIPT',nonce});
            if(receipt?.ok){
              report.history='changed';
              await waitForExport(doc,check);
              if(!valid() || !tools.sameHistory(before,startedAt))throw Error('changed');
              if(capture && receipt.originals && extras.length===rows.length){
                try{await tools.collect(receipt.originals,capture,extras,valid,true);}catch{ /* 原函不可讀時，歷程照常匯出。 */ }
              }
              capture?.close();
              if(!valid() || !tools.sameHistory(before,startedAt))throw Error('changed');
              report.history='unavailable';
              if(tools.historyReady()){
                report.history='report';
                const result=await tools.history(valid,valid,async()=>{
                  report.history='changed';
                  if(!await approval('GWL_FILE_CURRENT') || !valid())return false;
                  report.history='verify';
                  return true;
                },false,false,decided||undefined);
                if(!result?.ok && ['menu','settings','post','response','changed'].includes(result?.stage))
                  report.history=result.stage;
                if(result?.ok && report.history==='verify')report.history='saved';
              }
              // 一般轉寄不需要歷程。核准通知仍須另有同案且核對完成的歷程原檔。
              if(report.history!=='changed' && valid() && tools.sameHistory(before,startedAt))
                tools.keepForDraft(startedAt);
            }
          }
        }catch{ /* 保留本次原函、附件和已取得的核對狀態，勿重送匯出。 */ }
      }
      if(plan.outside && stillHere())showExternal(doc,plan,stillHere,docNo,subject,requested);
      const missing=plan.expected-report.count;
      return {ok:report.pdf && report.count===rows.length, ...report,
        outside:plan.outside,missing:Math.max(missing,0)};
    }finally{capture?.close();dispose?.();marker.remove();}
  }
  // SPEED 初開會先繪出主旨，再重建來文和附件。先等畫面穩定才讓校網取得原函資格。
  // 只讀 DOM。這一階段不抓檔、不切分頁、不操作對話框。
  async function readyForNotice(doc,no,initial,read,valid){
    let previous,stable=0;
    for(let i=0;i<32;i++){
      if(!valid())return null;
      const letter=read(doc);
      if(letter.blocked || (letter.ok && letter.subject!==initial.subject))return null;
      const rows=readRows(doc);
      if(!busy(doc) && letter.ok && letter.editor?.isConnected && rows){
        const plan=requirements(letter.editor);
        const links=rows.map(r=>attachmentLink(r,no)?.href);
        // 只等同案的附件連結就緒。交付當下最新的公告內文，不比較歷次說明。
        const stamp=JSON.stringify(links);
        stable=previous && previous.editor===letter.editor && previous.stamp===stamp &&
          same(previous.rows,rows)?stable+1:0;
        previous={editor:letter.editor,stamp,rows};
        // 若原函另列外站檔案或有缺件，仍讓後續核對區如實回報。
        if(stable>=5 && ((rows.length>=plan.expected && links.every(Boolean)) || i>=22))return letter;
      }else {previous=null;stable=0;}
      await new Promise(resolve=>doc.defaultView.setTimeout(resolve,180));
    }
    return null;
  }
  // 僅讀取同案來文附件，不發動原生匯出或下載，不帶回下載網址。
  async function forNotice(doc,no,source,current,offerCopy=null,startedAt=Date.now()) {
    const title=heading(doc,no), check=()=>title && current() && !busy(doc) &&
      title===heading(doc,no) && source===only(shown(doc,'.ContentEditor'));
    const failed={ok:false};
    const stillHere=()=>title && source.isConnected && title===heading(doc,no) && current();
    if(busy(doc))await waitForExport(doc,stillHere);
    if(!check() || restricted(source))return failed;
    if(!await preparePortal(source,no,check))return failed;
    const plan=requirements(source);
    let stable=0,rows;
    for(let i=0;i<20;i++){
      if(busy(doc))await waitForExport(doc,stillHere);
      if(!check())return failed;
      const next=readRows(doc);
      stable=next && same(rows,next)?stable+1:0;
      rows=next;
      if(stable>=2 && rows.length>=plan.expected && (rows.length||i>=9))break;
      await new Promise(resolve=>doc.defaultView.setTimeout(resolve,160));
    }
    if(!rows || stable<2 || !check() || rows.length>80)return failed;
    const entries=rows.map(item=>attachmentLink(item,no));
    const valid=()=>check() && same(rows,readRows(doc)) &&
      entries.every((entry,i)=>entry?.href===attachmentLink(rows[i],no)?.href);
    const files=[], seen=new Set(),prepared=new Map();
    const declared=root.GW_SPEED_RECEIPT?.declaration?.(source);
    const labels=declared?root.GongwenParser?.parseAttachmentMap?.(declared)||[]:[];
    const subject=caseSubject(doc,source);
    const names=entries.map((entry,i)=>entry?.name||rows[i].code);
    const prefs=await naming(source,no,subject,[...names,...plan.mailLinks.map(url=>root.GW_EDITION.publicAttachment(url).name)],rows);
    const copies=root.GW_EDITION.archiveNames(no,subject,prefs.renames);
    let skipped=Math.max(0,plan.expected-rows.length),remaining=24*1024*1024;
    const controller=new AbortController();
    const timeout=doc.defaultView.setTimeout(()=>controller.abort(),25000);
    try {
      for(const [filesIndex,entry] of entries.entries()){
        if(!valid())return failed;
        if(!entry || !remaining || controller.signal.aborted){skipped++;continue;}
        const item=only(labels.filter(row=>row.file===entry.name));
        const name=copies.attachment(entry.name);
        // 保留原有的公開範圍檢查，改名不能把原函或歷程當成公告附件。
        if(seen.has(name.toLowerCase()) || ![entry.name,name].every(n=>
            root.GW_NOTICE_FILES.review([new root.File(['x'],n)]).ok)){skipped++;continue;}
        try {
          const bytes=await readAttachment(entry,valid,remaining,controller.signal);
          if(!valid())return failed;
          if(!bytes || !noticeSignature(entry.name,bytes)){skipped++;continue;}
          remaining-=bytes.length;
          if(offerCopy)prepared.set(rows[filesIndex].button,bytes);
          // 只傳核對旗標，避免把原函附件欄的說明或機關碼帶到校網。
          const checkName=root.GW_NOTICE_FILES.needsReview(entry.name) || item?.name && root.GW_NOTICE_FILES.needsReview(item.name);
          files.push({name,b64:encode(bytes),...(checkName?{checkName:true}:{})});
          seen.add(name.toLowerCase());
        } catch {skipped++;}
      }
      if(!valid())return failed;
      if(offerCopy){
        offerCopy(()=>saveNoticeCopy(doc,no,source,subject,rows,prepared,skipped>0||plan.outside,valid,startedAt));
      }
      return {ok:true,files,skipped,outside:plan.outside};
    } finally {doc.defaultView.clearTimeout(timeout);}
  }
  // 直送成功後只重用 SPEED 這次取回的位元組。校網只接收候選附件，不接收原函、歷程或存檔路徑。
  async function saveNoticeCopy(doc,docNo,source,subject,rows,prepared,partial,valid,startedAt){
    const failed={ok:false};
    const current=()=>valid() && !restricted(source) && subject && caseSubject(doc,source)===subject;
    if(!current() || !menu(doc))return failed;
    const marker=doc.createElement('div');
    marker.hidden=true;
    doc.body.append(marker);
    const holder=marker.attachShadow({mode:'closed'}).appendChild(doc.createElement('div'));
    let dispose;
    try{
      dispose=mount(doc,holder,{docNo,source,current});
      const tools=dispose.mail(subject);
      if(!tools || !current())return failed;
      // 校網只接收這次從 SPEED 讀到的附件。讀取同案目錄僅為避免多存本機副本。
      const links=rows.map(row=>attachmentLink(row,docNo));
      if(links.every(Boolean)){
        const prefs=await naming(source,docNo,subject,links.map(l=>l.name),rows);
        if(!current())return failed;
        const local=await root.chrome.runtime.sendMessage({type:'CH_CASE_FILES',no:docNo,subject,
          names:links.map(link=>link.name),...prefs}).catch(()=>null);
        if(!current() || ['size','ambiguous','unavailable'].includes(local?.reason))return failed;
        if(local?.ok && (local.history || local.files?.some(Boolean))){
          if(partial || prepared.size!==rows.length || local.files.length!==rows.length+1)return failed;
          for(const [i,row] of rows.entries()){
            const existing=local.files[i+1];
            if(existing && existing.b64!==encode(prepared.get(row.button)))return {ok:false,conflict:true};
          }
          await waitForComments(doc,tools,current);
          const result=await tools.resumeArchive(local,current,current,startedAt,false,prepared);
          if(!result?.ok || !current())return failed;
          return {ok:true,count:result.count,history:result.history!=='memory',historyMode:result.history,
            reused:result.reused,added:result.added};
        }
      }
      const indexes=[0];
      rows.forEach((r,i)=>{if(prepared.has(r.button))indexes.push(i+1);});
      const before=tools.historySignature();
      const status=await tools.save(indexes,current,!partial,prepared);
      if(!status?.ok || status.received!==indexes.length)return failed;
      const result={ok:true,count:indexes.length-1,partial,history:false};
      try{
        await waitForExport(doc,()=>source.isConnected && !!heading(doc,docNo));
        await waitForComments(doc,tools,current);
        const after=tools.historySignature();
        if(current() && tools.historyReady() && (before==='null'||tools.sameHistory(before,startedAt))){
          const sameCase=()=>current() && tools.sameHistory(after,startedAt);
          const report=await tools.history(sameCase,sameCase);
          result.history=report?.ok===true;
        }
      }catch{ /* 原函及已核對的附件不重存。 */ }
      if(!partial && current() && tools.sameHistory(before,startedAt))tools.keepForDraft(startedAt);
      return result;
    }finally{prepared.clear();dispose?.();marker.remove();}
  }
  function noticeSignature(name,bytes) {
    const h=String.fromCharCode(...bytes.subarray(0,12));
    if(/\.pdf$/i.test(name))return h.startsWith('%PDF-');
    if(/\.(?:docx|xlsx|pptx|od[tfspg])$/i.test(name))return h.startsWith('PK\x03\x04');
    if(/\.(?:doc|xls|ppt)$/i.test(name))return h.startsWith('\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1');
    if(/\.png$/i.test(name))return h.startsWith('\x89PNG\r\n\x1a\n');
    if(/\.jpe?g$/i.test(name))return h.startsWith('\xff\xd8\xff');
    if(/\.gif$/i.test(name))return /^GIF8[79]a/.test(h);
    if(/\.bmp$/i.test(name))return h.startsWith('BM');
    return /\.webp$/i.test(name)&&h.startsWith('RIFF')&&h.endsWith('WEBP');
  }
  // 清單交接前只讀頁面。等待正文、附件和意見區渲染完成，不觸發下載。
  async function readyForMail(doc,no,read,valid){
    let previous,stable=0,reason='letter',empty=0;
    for(let i=0;i<50;i++){
      if(!valid())return {ok:false,code:'changed'};
      const letter=read(doc);
      if(letter.ok && letter.editor && !busy(doc) && !await preparePortal(letter.editor,no,valid))
        return {ok:false,code:'attachments'};
      const rows=readRows(doc);
      let state=null;
      if(doc.hidden || busy(doc))reason='busy';
      else if(!letter.ok || !letter.editor?.isConnected || !letter.body?.trim())reason='letter';
      else if(!rows || rows.some(r=>!attachmentLink(r,no)))reason='attachments';
      else {
        const plan=requirements(letter.editor);
        const flow=shown(doc,'.aside-mod.flow-list.active .flow-list-group > li').length;
        if(!flow)reason='noHistory';
        else if(plan.expected>rows.length+plan.mailLinks.length)reason='attachments';
        else{
          state={stamp:JSON.stringify([letter.subject,rows.map(r=>attachmentLink(r,no).name).sort(),flow])};
          stable=previous?.stamp===state.stamp?stable+1:0;
          if(rows.length || plan.mailLinks.length)empty=0;else empty++;
          if(stable>=3 && (rows.length || plan.mailLinks.length || empty>=20)){
            return {ok:true,current:()=>valid() && !doc.hidden && !busy(doc) && !!heading(doc,no)};
          }
          reason='loading';
        }
      }
      if(!state){stable=0;empty=0;}
      previous=state;
      await new Promise(resolve=>doc.defaultView.setTimeout(resolve,160));
    }
    return {ok:false,code:reason};
  }
  // 只有已領取的正式清單簽辦才可夾檔。先補附件並存妥，之後才由簽辦流程填意見。
  // 存檔、寄信及校網只取檔，絕不藉此變更公文。
  async function attachPortal(doc,no,source,active,progress){
    const checks=root.GW_SPEED_RECEIPT,flow=root.GW_SPEED_FLOW;
    const state=checks?.portalInfo?.(source,no);
    if(!state || state.ready)return true;
    const title=heading(doc,no);
    const intact=()=>active() && title && title.isConnected && source.isConnected &&
      only(all(doc,'.ContentEditor'))===source && only(all(doc,'.desktop-title'))===title &&
      value(title).match(/\d{10}/g)?.join()===no && !flow.hasPrompt(doc) && !restricted(source);
    const samePage=()=>intact() && heading(doc,no)===title && !busy(doc);
    if(!samePage() || !doc.body.matches('.editor-normal:not(.editor-read-doc)'))return 'portal';
    progress('正在核對新北附件下載區，已夾回的檔案會沿用。');
    if(!await preparePortal(source,no,samePage) || !samePage())return 'portal';
    const info=checks.portalInfo(source,no);
    if(info?.ready)return true;
    const saved=catalogue(source,info);
    if(!saved?.rows.length)return 'portal';
    const fresh=()=>samePage() && catalogue(source,checks.portalInfo(source,no))===saved;
    const files=[];
    // 同案目錄已有下載區原檔時，只有核對過原始位元組才用於補附。
    const subject=caseSubject(doc,source);
    const local=subject && await root.chrome.runtime.sendMessage({type:'CH_CASE_FILES',no,subject,
      names:saved.rows.map(r=>r.name),...await naming(source,no,subject,saved.rows.map(r=>r.name),saved.rows)}).catch(()=>null);
    if(!fresh())return 'portal';
    for(const item of saved.rows){
      const candidate=local?.ok && local.files?.[files.length+1];
      let bytes;
      if(candidate?.b64 && candidate.b64.length<=33554432){
        const proof=await root.chrome.runtime.sendMessage({type:'GW_PORTAL_REUSE',no,name:item.name,
          id:saved.id,b64:candidate.b64}).catch(()=>null);
        if(proof?.ok)bytes=Uint8Array.from(root.atob(candidate.b64),c=>c.charCodeAt(0));
      }
      if(!bytes)bytes=await readAttachment(item,fresh);
      if(!bytes || !fresh())return 'portal';
      files.push(new root.File([bytes],item.name));
    }
    await saved.close();
    // 不因附檔去保存未送出的意見。用原站「附件」自己的 file input 和同一個對話框。
    if(!fresh() || !root.GW_SPEED_OPINION?.inspect(doc)?.ok)return 'portalUpload';
    const wait=async test=>{
      for(let i=0;i<80 && intact();i++){
        const result=test();
        if(result)return result;
        await new Promise(r=>doc.defaultView.setTimeout(r,125));
      }
      return null;
    };
    const modal=()=>{
      const grid=only(shown(doc,'#tempPopWindow #attachment-grid'));
      const win=grid?.closest('.k-window');
      if(!win || !flow.singleOverlay(doc,win) || only(shown(doc,'.k-window'))!==win ||
        shown(doc,'[role=alertdialog],.k-dialog').length)return null;
      return grid.closest('#tempPopWindow');
    };
    const button=(box,label,sel)=>only(shown(box,sel).filter(b=>compact(b)===label &&
      !b.matches('[download],[target],[formaction],[type=submit]') && !b.closest('form') &&
      /^(?:#|javascript:void\(0\);?)?$/i.test(b.getAttribute('href')||'')));
    const sizeOK=(str,n)=>{
      const m=/^(\d+(?:\.\d+)?)\s*(bytes?|[KMGT]?B)$/i.exec(str.replace(/,/g,''));
      if(!m || +m[1]<=0)return false;
      const scale=1024**Math.max(0,' KMGT'.indexOf(m[2][0].toUpperCase()));
      return Math.abs(n/scale-Number(m[1]))<=(scale===1?0:Math.pow(10,-(m[1].split('.')[1]?.length||0)));
    };
    const verified=box=>{
      if(!box || modal()!==box || shown(box,'.k-loading-mask,.k-upload-status .k-i-loading').length ||
         /未上傳|上傳中|上傳失敗|上傳錯誤/.test(value(box)))return false;
      const rows=all(box,'#attachment-grid .k-grid-content tr.k-master-row');
      return files.every(f=>{
        const row=only(rows.filter(r=>value(r.cells[5]||r)===f.name));
        return row && row.cells.length===8 && /^(電子)?參考附件$/.test(value(row.cells[7])) &&
          sizeOK(value(row.cells[6]),f.size);
      });
    };
    const open=flow.button(doc,'附件');
    if(!open || !fresh())return 'portalUpload';
    progress('正在補附 '+files.length+' 份下載區原檔，既有附件保持原樣。');
    open.click();
    const box=await wait(modal);
    if(!box || !intact())return 'portalUpload';
    const input=only(all(box,'#selectfiles[type=file]'));
    const kind=only(shown(box,'.attchment-box [role=listbox],.attchment-box [role=combobox]'));
    if(!input || !kind || !/^(電子)?參考附件$/.test(compact(kind)) || input.disabled ||
       input.files.length || files.length>1 && !input.multiple ||
       all(box,'#attachment-grid .k-grid-content tr.k-master-row').some(r=>
         files.some(f=>looseName(value(r.cells[5]||r))===looseName(f.name))))return 'portalUpload';
    const transfer=new root.DataTransfer();
    for(const f of files)transfer.items.add(f);
    if(!intact() || modal()!==box)return 'portalUpload';
    input.files=transfer.files;
    input.dispatchEvent(new root.Event('change',{bubbles:true}));
    if(!await wait(()=>verified(box)))return 'portalUpload';
    const confirm=button(box,'確定','a.btn.btn-primary,button.btn.btn-primary');
    if(!confirm || !intact() || !verified(box))return 'portalUpload';
    confirm.click();
    if(!await wait(()=>samePage() && !modal()) || !root.GW_SPEED_OPINION.inspect(doc).ok)return 'portalSave';
    const save=flow.button(doc,'存檔');
    if(!save || !samePage())return 'portalSave';
    const receipt=await flow.save(doc,save,()=>intact()?no:null);
    if(!receipt?.saved || receipt.docNo!==no || !intact())return 'portalSave';
    const notice=receipt.notice?.closest('.k-window,.k-dialog,[role=dialog]');
    if(notice && flow.savedNotice.test(flow.noticeText(notice))){
      const close=button(notice,'關閉','a,button');
      if(close)close.click();
    }
    const names=files.map(f=>f.name);
    if(!await wait(()=>samePage() && checks.verifyPortal(source,no,names)))return 'portalSave';
    const reopen=flow.button(doc,'附件');
    if(!reopen || !samePage())return 'portalSave';
    reopen.click();
    const checked=await wait(()=>{const again=modal();return verified(again) && again;});
    const done=checked && button(checked,'關閉','a.btn:not(.btn-primary),button:not(.btn-primary)');
    if(!done || !intact() || !verified(checked))return 'portalSave';
    done.click();
    return await wait(()=>samePage() && checks.portalInfo(source,no)?.ready && root.GW_SPEED_OPINION.inspect(doc).ok) || 'portalSave';
  }
  function issueDate(source){
    try { return header(source).date || ''; } catch { return ''; }
  }
  root.GW_NTPC_FILES = Object.freeze({mount,fromList,requirements,forNotice,readyForNotice,readyForMail,attachPortal,issueDate});
})(globalThis);
