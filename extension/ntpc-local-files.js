// 本機核對與另存。只處理使用者在這個案子選取的 File，無法證明其下載來源。
(function (root) {
  'use strict';
  const writing = new WeakSet();
  const chunk = 1024 * 1024;
  class Stop extends Error {}
  const stop = message => { throw new Stop(message); };
  const duplicate = '目標已有同名項目，未覆蓋。請換一個資料夾或先核對原檔。';
  const changed = '案件、附件清單或選取的檔案已改變，請重新核對。';
  const invalid = '系統附件檔名、大小或件數不明，請重新核對。';

  function month() {
    // 與原版年月資料夾同格式，以另存當下的臺灣年月為準。
    const date = new Date(Date.now() + 8 * 3600000);
    return (date.getUTCFullYear() - 1911) + '年' + String(date.getUTCMonth() + 1).padStart(2, '0') + '月';
  }
  function filename(value) {
    if (typeof value !== 'string' || !value || value.trim() !== value ||
        /[\\/:*?"<>|\u0000-\u001f\u007f]|[.]$|…|\.{3}/.test(value) ||
        /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:[. ]|$)/i.test(value)) stop(invalid);
    return value.normalize('NFC');
  }
  // 位元組數要求完全一致。KB、MB、GB 沿用原版的 1024 進位，按畫面的小數位四捨五入。
  function sizeCheck(size) {
    if (typeof size === 'number') {
      if (!Number.isSafeInteger(size) || size <= 0) stop(invalid);
      return bytes => bytes === size;
    }
    const m = typeof size === 'string' && /^(\d{1,16})(?:\.(\d{1,12}))?\s*(B|KB|MB|GB)?$/i.exec(size.trim());
    if (!m) stop(invalid);
    const label = BigInt(m[1] + (m[2] || ''));
    if (!label) stop(invalid);
    const scale = 10n ** BigInt(m[2]?.length || 0);
    const unit = {B:1n, KB:1024n, MB:1048576n, GB:1024n**3n}[(m[3] || 'B').toUpperCase()];
    if (unit === 1n && label % scale !== 0n) stop(invalid);
    return bytes => (BigInt(bytes) * scale + unit / 2n) / unit === label;
  }
  function expected(files) {
    if (!Array.isArray(files) || !files.length) stop(invalid);
    const seen = new Set();
    return Array.from(files, item => {
      const name = filename(item?.name), key = name.toUpperCase();
      if (seen.has(key)) stop('系統清單有同名附件，請先核對原頁。');
      seen.add(key);
      return {name, original:item.name, size:item.size, matches:sizeCheck(item.size)};
    });
  }
  function pair(list, selected) {
    const found = new Map();
    for (const file of selected) {
      const name = filename(file.name);
      if (found.has(name)) stop('選取的檔案有重名，請重新選擇。');
      if (!Number.isSafeInteger(file.size) || file.size <= 0) stop('附件為空或大小不明，請重新下載。');
      found.set(name, file);
    }
    if (found.size !== list.length) stop('件數不符，請選滿清單上的 ' + list.length + ' 件附件，不要多選。');
    return list.map(({name, matches}) => {
      const file = found.get(name);
      if (!file) stop('檔名與系統清單不符。請檢查是否缺件或下載時被改名。');
      if (!matches(file.size)) stop('檔案大小與系統標示不符，請檢查下載是否完成。');
      return {name, file};
    });
  }

  async function absent(dir, name) {
    try { await dir.getFileHandle(name, {create:false}); }
    catch (error) {
      if (error.name === 'NotFoundError') return;
      if (error.name !== 'TypeMismatchError') throw error;
    }
    stop(duplicate);
  }
  async function compare(original, copy, check) {
    const bad = '另存檔案讀回時與選取內容不符，請核對檔案。';
    if (copy.size !== original.size) stop(bad);
    for (let start = 0; start < original.size; start += chunk) {
      check();
      const end = Math.min(start + chunk, original.size);
      const data = await Promise.all([original,copy].map(f => f.slice(start, end).arrayBuffer()));
      const [a, b] = data.map(buffer => new Uint8Array(buffer));
      if (a.length !== end - start || b.length !== a.length) stop(bad);
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) stop(bad);
    }
    check();
  }
  async function copyFile(dir, {name,file}, check) {
    // 整批先查一次，輪到此檔時再查。只對新建空檔開獨佔寫入，提交前再次核對占用情形。
    await absent(dir, name);
    check();
    const handle = await dir.getFileHandle(name, {create:true});
    check();
    const empty = await handle.getFile();
    if (empty.size !== 0 || filename(empty.name) !== name) stop(duplicate);
    check();
    const out = await handle.createWritable({mode:'exclusive'});
    try {
      check();
      await out.write(file);
      check();
      const before = await handle.getFile();
      if (before.size !== 0 || before.lastModified !== empty.lastModified) stop(duplicate);
      check();
      await out.close();
    } catch (error) {
      try { await out.abort(); } catch { /* 已關閉或失去權限，不清除原檔 */ }
      throw error;
    }
    check();
    await compare(file, await handle.getFile(), check);
  }

  function mount(doc, container, {docNo,current,files}) {
    const win = doc.defaultView;
    const make = (tag, cls, text) => {
      const el = doc.createElement(tag);
      el.className = cls;
      if (text) el.textContent = text;
      return el;
    };
    const box = make('section', 'ntpc-local-files');
    const hint = make('p','local-hint','請選擇這次下載的全部來文附件。只比對檔名、標示大小與另存內容，無法驗證下載來源。');
    const input = make('input','local-select');
    input.type = 'file';
    input.multiple = true;
    input.setAttribute('aria-label','選擇本次下載的全部來文附件');
    const button = make('button','em-btn local-save','選資料夾並另存附件');
    button.type = 'button';
    const note = make('div','local-status');
    note.setAttribute('role','status');
    box.style.cssText = 'border-top:1px solid #d6e3df;padding-top:6px;margin-top:8px;font-size:13px;overflow-wrap:anywhere';
    hint.style.cssText = 'margin:0 0 6px';
    input.style.cssText = 'display:block;max-width:100%;margin-bottom:6px';
    note.style.cssText = 'color:#36594e;margin-top:5px';
    box.append(hint,input,button,note);
    container.replaceChildren(box);
    let closed = false, working = false, entries = null, selected = null;
    const bound = () => !closed && box.parentNode === container && box.isConnected;
    const say = message => { if (bound()) note.textContent = message; };
    const check = () => {
      if (!bound() || current() !== true || files.length !== entries.length ||
          entries.some((e,i) => e.original !== files[i]?.name || e.size !== files[i]?.size) ||
          !selected || input.files.length !== selected.length || selected.some((file,i) => file !== input.files[i])) stop(changed);
    };
    const cleanup = () => {
      closed = true;
      selected = null;
      input.value = '';
      box.remove();
      win.removeEventListener('pagehide',cleanup);
    };
    win.addEventListener('pagehide',cleanup);
    const supported = typeof win.showDirectoryPicker === 'function';
    button.disabled = true;
    try {
      if (typeof docNo !== 'string' || !/^\d{10}$/.test(docNo) || typeof current !== 'function') stop(changed);
      entries = expected(files);
      say('共 ' + entries.length + ' 件。KB、MB、GB 以 1024 進位，按標示精度核對。' +
        (supported ? '' : '目前瀏覽器無法選取資料夾，僅能核對。'));
    } catch (error) {
      input.disabled = true;
      say(error instanceof Stop ? error.message : invalid);
      return cleanup;
    }
    input.addEventListener('change', e => {
      e.stopPropagation?.();
      if (!e.isTrusted || working || closed || input.disabled) return;
      button.disabled = true;
      try {
        selected = Array.from(input.files);
        check();
        pair(entries, selected);
        button.disabled = !supported;
        say('已選 ' + selected.length + ' 件，檔名與標示大小相符。' +
          (supported ? '將另存至 ' + month() + '/' + docNo + '/，不覆蓋已有檔案。' : '目前僅能核對，無法選取資料夾。'));
      } catch (error) {
        selected = null;
        say(error instanceof Stop ? error.message : changed);
      }
    });
    button.addEventListener('click', async e => {
      e.stopPropagation?.();
      if (!e.isTrusted || button.disabled || working || closed || writing.has(doc) || !selected) return;
      working = input.disabled = button.disabled = true;
      writing.add(doc);
      let done = 0, started = false, pending = false;
      try {
        check();
        const queue = pair(entries, selected), folder = month();
        // 直接由本人點擊開啟原生資料夾選擇器，權限與 Handle 只用於本次操作。
        const rootDir = await win.showDirectoryPicker({mode:'readwrite'});
        check();
        const monthly = await rootDir.getDirectoryHandle(folder,{create:true});
        check();
        const dir = await monthly.getDirectoryHandle(docNo,{create:true});
        for (const {name} of queue) {
          check();
          await absent(dir, name);
        }
        for (const target of queue) {
          check();
          started = true;
          say('正在另存並讀回第 ' + (done + 1) + ' 件，共 ' + queue.length + ' 件。');
          await copyFile(dir, target, check);
          done++;
        }
        say('已另存至 ' + folder + '/' + docNo + '/。' + done + ' 件已逐一讀回，與選取的檔案逐位元組相符。');
        if (done>0 && done===queue.length) root.GW_NTPC_STATS?.record('save');
      } catch (error) {
        const reason = error instanceof Stop ? error.message :
          error.name === 'AbortError' ? '已取消另存。' :
          error.name === 'NotAllowedError' ? '沒有資料夾寫入權限。' : '讀寫中斷，請核對檔案與資料夾。';
        say(reason + (started ? '已核對 ' + done + ' 件，資料夾可能有未完成的檔案。' : '未寫入附件。'));
        pending = !started && !(error instanceof Stop && error.message === changed);
      } finally {
        writing.delete(doc);
        working = input.disabled = false;
        if (!pending || closed) { selected = null; input.value = ''; }
        button.disabled = !selected;
      }
    });
    return cleanup;
  }

  root.GW_NTPC_LOCAL_FILES = Object.freeze({mount});
})(globalThis);

// Crystal 簽辦歷程表。只核對原頁與本次選取的本機 PDF，不回傳人員、文號或意見到清單。
(function(root){
  'use strict';
  const norm=s=>String(s??'').normalize('NFKC').replace(/[\s\u200b\ufeff]/g,'');
  // 報表與 SPEED 都採臺灣本地時間，精度到分。不可依賴裝置時區或字串拼接。
  const clock=s=>{
    const m=String(s).normalize('NFKC').trim().match(/^(\d{3,4})\/(\d\d?)\/(\d\d?)\s+(\d\d?):(\d\d)(?::[0-5]\d)?$/);
    if(!m)return NaN;
    const year=Number(m[1])+(m[1].length===3?1911:0);
    const dt=new Date(Date.UTC(year,+m[2]-1,+m[3],+m[4],+m[5]));
    if(dt.getUTCFullYear()!==year || dt.getUTCMonth()+1!==+m[2] || dt.getUTCDate()!==+m[3] ||
       dt.getUTCHours()!==+m[4] || dt.getUTCMinutes()!==+m[5])return NaN;
    return dt.getTime()/60000-480;
  };
  function lines(items){
    const result=[];
    for(const word of [...items].sort((a,b)=>b.y-a.y||a.x-b.x)){
      let row=result.at(-1);
      if(!row || row.y-word.y>3)result.push(row={y:word.y,words:[]});
      row.words.push(word);
    }
    return result.map(r=>r.words.sort((a,b)=>a.x-b.x).map(w=>norm(w.str)).join('')).join('');
  }
  // 報表先輸出資料再輸出欄名，不能用原始文字串搜尋「文號：數字」。
  function inspect(pdf,proof){
    const fail=message=>({ok:false,message});
    if(!pdf || !pdf.numPages || pdf.numPages!==pdf.pages?.length || pdf.numPages>30)
      return fail('歷程頁數不完整或超過 30 頁。');
    if(!/^\d{10}$/.test(proof.docNo) || !norm(proof.subject) || !Array.isArray(proof.comments) ||
        (!proof.comments.length && !proof.flow?.length))
      return fail('請先展開原頁完整簽核意見，再核對歷程表。');
    const rows=[];
    let printed;
    for(const [i,p] of pdf.pages.entries()){
      if(p.page!==i+1 || p.width<590 || p.width>600 || p.height<835 || p.height>850)
        return fail('報表頁序或版面不符。');
      const header=lines(p.items.filter(w=>w.y>716));
      const count=header.match(/第(\d+)頁\/共(\d+)頁/g);
      if(count?.length!==1 || count[0]!=='第'+(i+1)+'頁/共'+pdf.numPages+'頁' ||
          (!i && !header.includes('簽辦歷程表')))return fail('簽辦歷程表頁碼不連續，請匯出 PDF 所有頁面。');
      const label=name=>p.items.find(w=>norm(w.str)===name);
      const no=label('公文文號'),title=label('主旨'),column=label('意見');
      if(!i){
        const labels=p.items.filter(w=>w.y>716 && norm(w.str)==='列印日期:');
        if(labels.length===1){
          const line=p.items.filter(w=>Math.abs(w.y-labels[0].y)<3 && w.x>labels[0].x)
            .sort((a,b)=>a.x-b.x).map(w=>w.str).join(' ');
          printed=clock(line);
        }
      }
      if(!i && (!no || !title || !column))return fail('無法辨識文號、主旨或意見欄。');
      if(no && lines(p.items.filter(w=>Math.abs(w.y-no.y)<4 && w.x>=114 && w.x<305))!==proof.docNo)
        return fail('公文文號不符，請重新開啟本案報表。');
      if(title && (!column || lines(p.items.filter(w=>w.x>=114 && w.y<=title.y+4 && w.y>column.y+15))!==norm(proof.subject)))
        return fail('報表主旨與目前原函不符，請核對受文頁。');
      if(!column)return fail('找不到意見欄，請核對報表版面。');
      const body=p.items.filter(w=>w.y<column.y-13 && w.y>28);
      const authors=body.filter(w=>w.x>=201 && w.x<264).sort((a,b)=>b.y-a.y);
      if(!authors.length)return fail('歷程表有空頁或無法識別人員欄。');
      for(const [j,a] of authors.entries()){
        const range=body.filter(w=>w.y<=a.y+5 && w.y>(authors[j+1]?.y??0)+5);
        const stamps=range.filter(w=>w.x>=468).sort((a,b)=>Math.abs(a.y-b.y)<=3?a.x-b.x:b.y-a.y);
        // 日期及時分在部分 PDF 是同列兩段文字。
        const starts=stamps.filter((w,k)=>w.x<500 && !stamps.slice(0,k).some(v=>Math.abs(w.y-v.y)<=3));
        const times=starts.map(w=>clock(stamps.filter(v=>Math.abs(w.y-v.y)<=3).map(v=>v.str).join(' ')));
        if(!norm(a.str) || !times.length || times.length>2 || !times.every(Number.isFinite) ||
           times[0]>times.at(-1))return fail('歷程人員或時間不完整。');
        // SPEED 以「職稱-姓名」顯示。Crystal 把職稱拆在姓名左欄，還可能跨行。
        const role=lines(range.filter(w=>w.x>=155 && w.x<201));
        rows.push({page:i+1,line:j+1,author:norm(a.str),role,times,body:lines(range.filter(w=>w.x>=270 && w.x<468))});
      }
    }
    const isAuthor=(r,who)=>r.author===norm(who) || (!!r.role && r.role+'-'+r.author===norm(who));
    const byFlow=new Map();
    const start=Math.floor(proof.reportAt/60000),now=Math.floor(Date.now()/60000);
    const freshPrint=Number.isFinite(printed) && Number.isSafeInteger(proof.reportAt) &&
      printed>=start-1 && printed<=start+1 && printed<=now+1;
    if(proof.flow!==undefined){
      if(!Array.isArray(proof.flow) || proof.flow.length!==rows.length)
        return fail('簽核流程與報表筆數不同，請核對受文頁及歷程是否完整。');
      for(const f of proof.flow){
        const received=clock(f.received),sent=f.sent===''?null:clock(f.sent);
        if(!Number.isFinite(received) || (sent!==null && (!Number.isFinite(sent) || sent<received)))
          return fail('簽核流程的簽收或送出時間不完整。');
        const matches=rows.filter(r=>{
          if(byFlow.has(r) || !isAuthor(r,f.author))return false;
          if(sent!==null)return r.times.at(-1)===sent && r.times[0]>=received;
          // 未送出的目前關卡，Crystal 會將唯一一格時間填上列印日期。
          return r.times.length===1 && (r.times[0]===received ||
            (freshPrint && r.times[0]===printed && received<=printed));
        });
        if(matches.length!==1)return fail('簽核流程人員或送出時間未逐筆對上，請核對原函。');
        byFlow.set(matches[0],{received,sent});
      }
    }
    // 只有全部流程關卡已核對的報表，才能把「意見」差異交由 Gmail 草稿提醒。
    // 此處仍回報失敗，舊檔沿用、單獨存檔與本機核准通知維持逐筆核對。
    const difference=message=>byFlow.size===rows.length && rows.length>0 ?
      {...fail(message),opinionMismatch:true}:fail(message);
    const used=new Set();
    for(const c of proof.comments){
      const date=clock(c.date);
      const matching=rows.filter(r=>{
        if(used.has(r) || !Number.isFinite(date) || !isAuthor(r,c.author) || r.body!==norm(c.body))return false;
        const f=byFlow.get(r);
        if(r.times.includes(date))return true;
        if(f?.sent!==null || !freshPrint || r.times[0]!==printed || f.received>date)return false;
        if(date<=printed)return true;
        // 舊報表的待送列只有列印時間。原頁重繪可能更新該筆意見時間，
        // 僅在該人與待送關卡都唯一、簽收不晚於列印且文字相符時接受。
        return proof.reuse===true && !!r.body && f.received<=printed && date<=now+1 &&
          proof.flow.filter(x=>x.sent==='').length===1 &&
          proof.flow.filter(x=>isAuthor(r,x.author)).length===1 &&
          proof.comments.filter(x=>isAuthor(r,x.author)).length===1 &&
          rows.filter(x=>x.author===r.author).length===1;
      });
      if(matching.length!==1)return difference('原頁人員、時間或意見未逐筆對上，請確認受文頁及歷程是否完整。');
      used.add(matching[0]);
    }
    // 僅指出第一筆未核對的位置，不把姓名、意見或案號帶到提示。
    const extra=rows.find(r=>!used.has(r) && (r.body || !byFlow.has(r)));
    if(extra){
      const where='簽辦歷程表第 '+extra.page+' 頁第 '+extra.line+' 列';
      if(!extra.body)return fail(where+'沒有意見，缺少對應的簽核流程。請展開完整流程再核對。');
      const repeated=[...used].some(r=>r.author===extra.author && r.role===extra.role && r.body===extra.body);
      const reason=repeated?'與同一人的另一列文字相同，原頁未逐筆列出。':'有文字無法對上原頁簽核意見。';
      const counts='原頁 '+proof.comments.length+' 筆意見，報表 '+rows.filter(r=>r.body).length+' 列有文字。';
      const flow=byFlow.size===rows.length?'已對上 '+rows.length+' 關流程。':'';
      return difference(where+reason+'該列共 '+Array.from(extra.body).length+' 字。'+counts+flow+'請核對受文頁與完整歷程。');
    }
    return {ok:true,pages:pdf.numPages,rows:rows.length,matched:used.size,
      ...(byFlow.size?{flowMatched:byFlow.size}:{})};
  }
  // 顯示原始 PDF 全頁供逐頁檢視。儲存的是原檔，不從 Canvas 重建 PDF。
  async function render(bytes,container,current){
    const task=root.pdfjsLib.getDocument({data:bytes,disableFontFace:true,useSystemFonts:false,isEvalSupported:false});
    try{
      const pdf=await task.promise;
      if(!pdf.numPages || pdf.numPages>30)return false;
      for(let i=1;i<=pdf.numPages;i++){
        if(!current())return false;
        const page=await pdf.getPage(i);
        const viewport=page.getViewport({scale:1.3});
        if(viewport.width>850 || viewport.height>1150 || !current())return false;
        const canvas=container.ownerDocument.createElement('canvas');
        canvas.width=Math.ceil(viewport.width);
        canvas.height=Math.ceil(viewport.height);
        canvas.style.cssText='max-width:100%;height:auto;border:1px solid #ccc';
        canvas.setAttribute('aria-label','歷程表第 '+i+' 頁，共 '+pdf.numPages+' 頁');
        const context=canvas.getContext('2d',{alpha:false});
        await page.render({canvasContext:context,viewport}).promise;
        if(!current())return false;
        container.append(canvas);
      }
      return true;
    }finally{await task.destroy();}
  }
  root.GW_NTPC_HISTORY=Object.freeze({inspect,render,clock});
})(globalThis);

// 草稿只在本機合併原始位元組。輸出可編輯的未寄送 MIME，沒有寄信或開啟信箱的能力。
(function(root){
  'use strict';
  const norm=s=>s.normalize('NFKC').replace(/[\s\u200b\ufeff]/g,'');
  const limit=16*1024*1024;
  function b64(bytes){
    const parts=[];
    for(let i=0;i<bytes.length;i+=24576)parts.push(root.btoa(String.fromCharCode(...bytes.subarray(i,i+24576))));
    return parts.join('');
  }
  const utf8=s=>new TextEncoder().encode(s);
  const block=bytes=>b64(bytes).match(/.{1,76}/g).join('\r\n');
  function header(text){
    const words=[];
    let current='';
    for(const c of text){
      if(utf8(current+c).length>42){words.push(current);current='';}
      current+=c;
    }
    words.push(current);
    return words.map(s=>'=?UTF-8?B?'+b64(utf8(s))+'?=').join('\r\n ');
  }
  const clean=s=>typeof s==='string' && s.trim() && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s);
  const pdfOk=bytes=>String.fromCharCode(...bytes.slice(0,5))==='%PDF-' &&
    /%%EOF\s*$/.test(String.fromCharCode(...bytes.slice(-1024)));
  async function verifyOriginal(data,subject){
    if(!data?.length || !pdfOk(data))return false;
    const pdf=await root.GongwenParser.readPdf(root.pdfjsLib,data.slice(),{maxPages:30});
    if(!pdf.numPages || pdf.numPages!==pdf.pages.length)return false;
    const raw=norm(root.GongwenParser.pdfPlainText(pdf));
    const key=norm(subject).replace(/[。.]$/,'');
    return !!key && !raw.includes('簽辦歷程表') &&
      ['主旨:','開會事由:'].some(label=>raw.includes(label+key));
  }
  function build({to,title,text},files){
    if(!clean(title)||title.length>500 || typeof text!=='string'||!text.trim()||text.length>60000 ||
        typeof to!=='string'||to.length>4096 || (to && !to.split(', ').every(a=>
        /^[a-z0-9_.+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(a)&&a.length<=254)))return;
    if(!Array.isArray(files) || files.reduce((n,f)=>n+f.bytes.length,0)>limit ||
        new Set(files.map(f=>f.name.normalize('NFC').toLowerCase())).size!==files.length ||
        files.some(({name,bytes})=>!clean(name)||name.length>180||/[\\/:*?"<>|]/.test(name)||!bytes.length||
          (/\.pdf$/i.test(name) && !pdfOk(bytes))))return;
    const mix='=_gw_'+root.crypto.randomUUID();
    const alt='=_alt_'+root.crypto.randomUUID();
    const escaped=text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\r?\n/g,'<br>\r\n');
    const parts=['X-Unsent: 1','MIME-Version: 1'];
    if(to)parts.push('To: '+to.split(', ').join(',\r\n '));
    parts.push('Subject: '+header(title),'Content-Type: multipart/mixed; boundary="'+mix+'"','',
      '--'+mix,'Content-Type: multipart/alternative; boundary="'+alt+'"','');
    for(const [type,body] of [['plain',text.replace(/\r?\n/g,'\r\n')],['html','<div lang="zh-Hant">'+escaped+'</div>']])
      parts.push('--'+alt,'Content-Type: text/'+type+'; charset=UTF-8','Content-Transfer-Encoding: base64','',block(utf8(body)));
    parts.push('--'+alt+'--','');
    for(const file of files){
      const type=/\.pdf$/i.test(file.name)?'application/pdf':'application/octet-stream';
      const encoded=encodeURIComponent(file.name).replace(/[!'()*]/g,s=>'%'+s.charCodeAt(0).toString(16).toUpperCase());
      const tokens=encoded.match(/%[A-F\d]{2}|./g), fragments=[];
      for(let i=0;i<tokens.length;i+=18)fragments.push(tokens.slice(i,i+18).join(''));
      const name=fragments.map((s,i)=>' filename*'+i+'*='+(i===0?"UTF-8''":'')+s).join(';\r\n');
      parts.push('--'+mix,'Content-Type: '+type,'Content-Disposition: attachment;',name,
        'Content-Transfer-Encoding: base64','',block(file.bytes));
    }
    parts.push('--'+mix+'--','');
    const message=utf8(parts.join('\r\n'));
    if(message.length>24*1024*1024)return;
    return b64(message);
  }
  // 核准通知固定需有原函及歷程。一般轉寄只附面板勾選的檔案。
  const compose=(message,files)=>files?.length>=2?build(message,files):undefined;
  const forward=(message,files)=>build(message,files);
  root.GW_NTPC_EML=Object.freeze({limit,compose,forward,verifyOriginal});
})(globalThis);
