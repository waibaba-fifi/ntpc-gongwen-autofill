// 本機核對與另存。只處理使用者在這個案子選取的 File，無法證明其下載來源。
(function (root) {
  'use strict';
  const writing = new WeakSet();
  const chunk = 1024 * 1024;
  class Stop extends Error {}
  const stop = message => { throw new Stop(message); };
  const duplicate = '目標已有同名項目，未覆蓋。請換一個資料夾或先核對原檔。';
  const changed = '案件、附件清單或選取的檔案已改變，請重新核對。';
  const invalid = '系統附件檔名或件數不明，請重新核對。';

  function month() {
    // 與原版年月資料夾同格式，以另存當下的臺灣年月為準。
    const date = new Date(Date.now() + 8 * 3600000);
    return (date.getUTCFullYear() - 1911) + '年' + String(date.getUTCMonth() + 1).padStart(2, '0') + '月';
  }
  function filename(value) {
    if (typeof value !== 'string' || !value || value.trim() !== value ||
        /[\\/:*?"<>|\u0000-\u001f\u007f]|[.]$/.test(value) ||
        /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:[. ]|$)/i.test(value)) stop(invalid);
    return value.normalize('NFC');
  }
  // 原站標示可能四捨五入，差異超過 20% 才提醒。實際寫入後仍逐位元組讀回。
  function sizeWarning(entries,queue) {
    const issues=[];
    for(const [i,{name,file}] of queue.entries()){
      const label=String(entries[queue[i].index??i]?.size??'').normalize('NFKC').trim();
      const match=/^(\d+(?:\.\d+)?)\s*(K|M|G)?(?:i?B|位元組|Bytes?)?$/i.exec(label.replace(/,/g,''));
      if(!match)continue;
      const unit=1024 ** ['','K','M','G'].indexOf((match[2]||'').toUpperCase());
      const bytes=Number(match[1])*unit;
      const rounding=unit/2*10**-(match[1].split('.')[1]?.length||0);
      if(bytes>0 && Math.abs(bytes-file.size)>Math.max(bytes*0.2,rounding))
        issues.push(name+'（原站 '+label+'，選取 '+file.size.toLocaleString('zh-TW')+' 位元組）');
    }
    return issues.length?' ⚠ 大小差異超過 20%，請核對下載是否完整。'+issues.join('、'):'';
  }
  function expected(files) {
    if (!Array.isArray(files) || !files.length) stop(invalid);
    return Array.from(files, item => {
      const name = filename(item?.name);
      return {name, original:item.name, size:item.size};
    });
  }
  function pair(list, selected) {
    if(!selected.length)stop('請選擇要另存的附件。');
    const pool=selected.slice(),used=new Set(),queue=[];
    function append(file,index){
      if(!Number.isSafeInteger(file.size)||file.size<=0)stop('附件為空或大小不明，請重新下載。');
      const base=filename(file.name),dot=base.lastIndexOf('.');
      let name=base,n=1;
      while(used.has(name.toUpperCase()))name=(dot>0?base.slice(0,dot):base)+' ('+(++n)+')'+(dot>0?base.slice(dot):'');
      used.add(name.toUpperCase());
      queue.push({name,file,index});
    }
    list.forEach(({name},i)=>{
      const p=pool.findIndex(f=>filename(f.name)===name);
      if(p>=0)append(pool.splice(p,1)[0],i);
    });
    for(const file of pool)append(file,-1);
    return queue;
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
      if (before.size !== 0) stop(duplicate);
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
    const hint = make('p','local-hint','可只選要另存的附件。同名自動編號，無法驗證下載來源。');
    const input = make('input','local-select');
    input.type = 'file';
    input.multiple = true;
    input.setAttribute('aria-label','選擇要另存的附件');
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
      if (closed || current() !== true || !selected) stop(changed);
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
      say('共 ' + entries.length + ' 件。原站標示大小僅供參考。' +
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
        const queue=pair(entries,selected);
        const warning=sizeWarning(entries,queue);
        const matched=queue.length===entries.length && queue.every(x=>x.index>=0);
        button.disabled = !supported;
        say('已選 ' + selected.length + (matched?' 件，檔名相符。':' 件，檔名或件數不同，將按所選檔案另存。') +
          (supported ? '將另存至 ' + month() + '/' + docNo + '/，不覆蓋已有檔案。' : '目前僅能核對，無法選取資料夾。')+warning);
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
        const ready=[];
        let skipped=0;
        for (const target of queue) {
          check();
          try {await absent(dir,target.name);ready.push(target);}
          catch(e){if(!(e instanceof Stop) || e.message!==duplicate)throw e; skipped++;}
        }
        if(!ready.length)stop(duplicate);
        for(const target of ready){
          check();
          started = true;
          say('正在另存並讀回第 ' + (done + 1) + ' 件，共 ' + queue.length + ' 件。');
          await copyFile(dir, target, check);
          done++;
        }
        say('已另存至 ' + folder + '/' + docNo + '/。' + done + ' 件已逐一讀回，與選取的檔案逐位元組相符。'+sizeWarning(files,queue)+(skipped?'已略過 '+skipped+' 件同名項目，未覆蓋。':''));
        if(done)try{root.GW_NTPC_STATS?.record('save')?.catch?.(()=>{});}catch{ /* 統計不影響已存的檔案 */ }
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
  function lines(items){
    const result=[];
    for(const word of [...items].sort((a,b)=>b.y-a.y||a.x-b.x)){
      let row=result.at(-1);
      if(!row || row.y-word.y>3)result.push(row={y:word.y,words:[]});
      row.words.push(word);
    }
    return result.map(r=>r.words.sort((a,b)=>a.x-b.x).map(w=>norm(w.str)).join('')).join('');
  }
  // 原站匯出「所有頁面」。讀取文號，不依賴表格座標、主旨、關卡或時間。
  function inspect(pdf,proof){
    if(!pdf?.numPages || pdf.numPages!==pdf.pages?.length)
      return {ok:false,message:'未能讀完整份歷程 PDF。'};
    const text=pdf.pages.map(p=>lines(p.items)).join('\n');
    const no=norm(proof.docNo);
    const labels=[...text.matchAll(/公文文號:?(\d{10})(?!\d)/g)];
    if(!no || labels.some(m=>m[1]!==no) || !text.includes(no) || !text.includes('簽辦歷程表'))
      return {ok:false,message:'無法確認為同案簽辦歷程表。'};
    // 只提醒畫面上已有、可讀的意見。不切換標籤，也不影響下載、沿用或附檔。
    const differs=proof.comments?.some(c=>c.body && !text.includes(norm(c.body)));
    return {ok:true,pages:pdf.numPages,...(differs?{opinionWarning:true}:{})};
  }
  // 顯示原始 PDF 全頁供逐頁檢視。儲存的是原檔，不從 Canvas 重建 PDF。
  async function render(bytes,container,current){
    const task=root.pdfjsLib.getDocument({data:bytes,disableFontFace:true,useSystemFonts:false,isEvalSupported:false});
    try{
      const pdf=await task.promise;
      if(!pdf.numPages)return false;
      for(let i=1;i<=pdf.numPages;i++){
        if(!current())return false;
        const page=await pdf.getPage(i);
        const size=page.getViewport({scale:1});
        const viewport=page.getViewport({scale:Math.min(1.3,850/size.width,1150/size.height)});
        if(!current())return false;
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
  root.GW_NTPC_HISTORY=Object.freeze({inspect,render});
})(globalThis);

// 草稿只在本機合併原始位元組。輸出可編輯的未寄送 MIME，沒有寄信或開啟信箱的能力。
(function(root){
  'use strict';
  const norm=s=>s.normalize('NFKC').replace(/[\s\u200b\ufeff]/g,'');
  const limit=32*1024*1024;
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
  const pdfOk=bytes=>String.fromCharCode(...bytes.slice(0,1024)).includes('%PDF-') &&
    /%%EOF\s*$/.test(String.fromCharCode(...bytes.slice(-1024)));
  // 原函由本案目錄或這次 SPEED 匯出取得，掃描件也能沿用。
  async function verifyOriginal(data){return !!data?.length && pdfOk(data);}
  function build({to,title,text},files){
    if(!clean(title) || typeof text!=='string'||!text.trim() ||
        typeof to!=='string' || (to && !to.split(', ').every(a=>
        /^[a-z0-9.!#$%&'*+\/=?^_{}|~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(a)&&a.length<=254)))return;
    if(!Array.isArray(files) || files.reduce((n,f)=>n+f.bytes.length,0)>limit ||
        new Set(files.map(f=>f.name.normalize('NFC').toLowerCase())).size!==files.length ||
        files.some(({name,bytes})=>!clean(name)||/[\\/:*?"<>|]/.test(name)||!bytes.length||
          (/\.pdf$/i.test(name) && !String.fromCharCode(...bytes.slice(0,1024)).includes('%PDF-'))))return;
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
    if(message.length>48*1024*1024)return;
    return b64(message);
  }
  // 核准通知固定需有原函及歷程。一般轉寄只附面板勾選的檔案。
  const compose=(message,files)=>files?.length>=2?build(message,files):undefined;
  const forward=(message,files)=>build(message,files);
  root.GW_NTPC_EML=Object.freeze({limit,compose,forward,verifyOriginal});
})(globalThis);
