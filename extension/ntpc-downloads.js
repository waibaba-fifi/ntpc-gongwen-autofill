// Chrome 原生下載。一次只處理一案。SPEED 與原函明列的公開檔案分開核對，僅查本次 ID。
(function(root){
  'use strict';
  const api=root.chrome?.downloads;
  let current=null;
  (root.GW_NTPC_WORK_BUSY ??= Object.create(null)).downloads=()=>current!==null;
  if(!api?.onDeterminingFilename || !api?.onChanged)return;
  const origin='https://doc2-4.ntpc.gov.tw';
  function local(s){
    try{return new URL(s).origin===origin;}catch{return false;}
  }
  const part=s=>s.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'_')
    .replace(/\s+/g,'').replace(/\.{2,}/g,'_').replace(/^[. ]+|[. ]+$/g,'');
  const good=f=>typeof f==='string' && f.length>0 && !/[\\/:*?"<>|\x00-\x1f]/.test(f) &&
    !/^\.+$|^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:[.]|$)/i.test(f);
  function folderFor(no,subject,legacy=false){
    const today=new Date();
    const month=(today.getFullYear()-1911)+'年'+String(today.getMonth()+1).padStart(2,'0')+'月';
    // 先讀完整主旨，避免活動名稱被前面的逗號或公文套語切掉。
    if(!legacy){
      const raw=String(subject||'').normalize('NFC');
      const quoted=raw.match(/「([^」]+)」|『([^』]+)』/);
      const first=raw.split(/[，,。；;！？!?]/,1)[0].trim();
      const title=part(quoted?.[1] || quoted?.[2] || first
        .replace(/^(?:(?:檢送|檢陳|檢附|轉知|轉發|轉送|函轉|函送|有關|關於|為|茲|謹|敬邀|惠請|請|本府|本局|本部|本署|本處|本校|本中心|本會|本院|本所|本館|本公司|本團|本協會|本基金會)\s*)+/,'') || first);
      if(title)return '公文/'+month+'/'+no+'_'+title;
    }
    const title=Array.from(part(legacy!==true && root.GW_EDITION?.archiveNames?.(no,subject).topic || subject)).slice(0,40).join('').replace(/[. ]+$/g,'');
    return root.caseFolder?.({docNo:no,subject:title},title) || '公文/'+month+'/'+no+(title?'_'+title:'');
  }
  // 有些 SPEED 版本會對未插入頁面的下載連結呼叫 click 或 dispatchEvent。
  // 只在匯出原函期間轉交該連結。隔離世界未接手時照常下載。
  function bridge(){
    const start=()=>{
      const proto=HTMLAnchorElement.prototype, undo=[];
      const stop=()=>{
        clearTimeout(timer);
        document.removeEventListener('gw-pdf-end',stop);
        for(const fn of undo)fn();
      };
      const timer=setTimeout(stop,18000);
      document.addEventListener('gw-pdf-end',stop,{once:true});
      for(const key of ['click','dispatchEvent']){
        const old=proto[key],descriptor=Object.getOwnPropertyDescriptor(proto,key);
        function relay(...args){
          if(!this.isConnected && (key==='click'||args[0]?.type==='click') &&
             /^\d{3}[a-z]\d{6,10}\.pdf$/i.test(this.download)){
            const event=new CustomEvent('gw-pdf-export',{cancelable:true,detail:JSON.stringify([this.href,this.download])});
            if(!document.dispatchEvent(event)){stop();return key==='click'?undefined:false;}
          }
          return old.apply(this,args);
        }
        proto[key]=relay;
        undo.push(()=>{if(proto[key]===relay){if(descriptor)Object.defineProperty(proto,key,descriptor);else delete proto[key];}});
      }
    };
    document.addEventListener('gw-pdf-start',start,{once:true});
    setTimeout(()=>document.removeEventListener('gw-pdf-start',start),180000);
  }
  function begin({no,subject,names,count,incognito,includePdf=true,mailOnly=false,mainName,renames,priorFolder},live){
    if(current || !/^\d{10}$/.test(no)||typeof subject!=='string'||
       !Number.isSafeInteger(count)||count<0||!Array.isArray(names)||
       names.some(x=>!good(x)))return;
    // 下載的邏輯名稱固定供同案比對。只為已核對的匯出 PDF 指定本機顯示名稱。
    const keyName=no+'_原函.pdf';
    if(mainName!==undefined){
      if(!includePdf || !good(mainName) || /[\u202a-\u202e\u2066-\u2069]|\.\./.test(mainName))return;
      const match=/^(\d{10}|\d{6,7}(?:函|書函|開會通知單|會勘通知單))-[^.\\/][^\\/]{0,65}（公文）(?:\(PDF\))?\.pdf$/.exec(mainName);
      if(mainName!=='原函(PDF).pdf' && mainName!==no+'_原函(PDF).pdf' && (!match || (/^\d{10}$/.test(match[1]) && match[1]!==no)))return;
      if(names.some(n=>n.toLowerCase()===mainName.toLowerCase()))mainName=undefined;
    }
    const currentPath=folderFor(no,subject);
    const known=[currentPath,folderFor(no,subject,'short'),folderFor(no,subject,true)].map(p=>p.split('/')[2]);
    const folder=mailOnly && /^公文\/\d{2,3}年\d{2}月\/[^/]+$/.test(priorFolder) &&
      known.includes(priorFolder.split('/')[2]) ? priorFolder : currentPath;
    const labels=root.GW_EDITION?.archiveNames?.(no,subject,renames);
    const rename=name=>labels?.attachment(name)||name;
    const sourceNames=new Map();
    for(const name of names){
      const target=rename(name);
      if(!good(target)||sourceNames.has(target)||target===labels?.original)return;
      sourceNames.set(target,name);
    }
    const total=count+Number(includePdf);
    const j=current={no,live,folder,rename,sourceNames,mainName:mainName||labels?.original||keyName,mailOnly,pdfReady:includePdf&&!mailOnly,names:new Set(names.map(n=>n.toLowerCase())),count,incognito,
      ids:new Map(),web:new Map(),used:new Set(),opened:Date.now(),pdf:false,stopped:false};
    async function prepare(sender){
      if(!incognito && root.CH_FOLDER?.writable){
        try{j.dir=await root.CH_FOLDER.writable();}catch{return {};}
        if(j.dir && includePdf){
          try{await root.chrome.scripting.executeScript({world:'MAIN',target:{tabId:sender.tab.id,documentIds:[sender.documentId]},func:bridge});}
          catch{ /* 一般的頁內連結仍由隔離世界接手。 */ }
          return {direct:true};
        }
      }
      return {};
    }
    function end(){
      if(current===j)current=null;
      j.stopped=true;
    }
    // 先用 HEAD 查公開 PDF 能否跨站讀取。未開放時沿用 Chrome 的一般下載，
    // 不讀下載歷史或本機檔。檔案內容只要求一次，不重抓已經開始的 GET。
    async function publicPdf(file,row){
      if(!root.fetch || !root.AbortSignal?.timeout || !root.btoa)return;
      const active=()=>current===j && live() && !row.bad && !j.stopped;
      const options={mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'follow'};
      const type=r=>(r.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
      const pdf=/\.pdf$/i.test(file.name);
      const staticPdf=r=>(r.url===file.url || root.GW_EDITION?.publicAttachment?.(r.url)) &&
        (r.status===200 || (r.status===206 && complete(r))) && !/html|javascript/.test(type(r));
      function complete(r){const a=/^bytes 0-(\d+)\/(\d+)$/.exec(r.headers.get('content-range'));return a && +a[1]+1===+a[2];}
      let header;
      try{header=await root.fetch(file.url,{...options,method:'HEAD',signal:root.AbortSignal.timeout(2500)});}
      catch{return;} // 網站不接受跨站讀取，交給原生下載。
      if(!active() || header.type==='opaqueredirect')throw Error();
      if(!staticPdf(header))return;
      const response=await root.fetch(file.url,{...options,method:'GET',signal:root.AbortSignal.timeout(180000)});
      const reader=response.body?.getReader();
      if(!reader || !active() || !staticPdf(response)){
        await reader?.cancel();throw Error();
      }
      // HEAD 的長度可能是壓縮前或舊版本，以 GET 實際回應為準。
      const parts=[];
      let size=0;
      while(true){
        const {done,value}=await reader.read();
        if(done)break;
        if(!active()){await reader.cancel();throw Error();}
        parts.push(value);size+=value.length;
      }
      const bytes=new Uint8Array(size);
      let offset=0;
      for(const part of parts){bytes.set(part,offset);offset+=part.length;}
      if(!active() || !size || /^\s*<(?:!doctype|html|form|script)/i.test(String.fromCharCode(...bytes.subarray(0,1024))) ||
         pdf && (!String.fromCharCode(...bytes.subarray(0,1024)).includes('%PDF-') ||
         !/%%EOF\s*$/.test(String.fromCharCode(...bytes.slice(-1024)))))throw Error();
      const chunks=[];
      for(let i=0;i<size;i+=24576)chunks.push(root.btoa(String.fromCharCode(...bytes.subarray(i,i+24576))));
      row.size=size;
      row.payload=(pdf?'data:application/pdf;base64,':'data:application/octet-stream;base64,')+chunks.join('');
    }
    // 公開直連不傳送文號、主旨、擬辦、來源頁或自訂標頭。
    async function publicFile(url){
      const file=root.GW_EDITION?.publicAttachment?.(url);
      if(current!==j || mailOnly || !live() || !file || !good(file.name) ||
          j.web.has(file.url) || j.names.has(file.name.toLowerCase()))return false;
      const row={url:file.url,relative:folder+'/'+rename(file.name)};
      j.web.set(file.url,row);
      try{
        await publicPdf(file,row);
        if(current!==j || !live())return false;
        if(j.dir && row.payload){
          Object.assign(row,await root.CH_FOLDER.writeFile(j.dir,row.relative,row.payload.split(',')[1]));
          return true;
        }
        const id=await api.download({url:row.payload||file.url,filename:row.relative,conflictAction:'uniquify',saveAs:false});
        if(!Number.isSafeInteger(id) || id<0 || (row.id!=null && row.id!==id))throw Error();
        row.id=id;
        if(current!==j || !live())return false;
        verifyPublic(j,row);
        return true;
      } catch {row.bad=true;return false;}
    }
    async function done(){
      for(let i=0;i<75 && current===j && live();i++){
        if(j.ids.size===total && [...j.ids.values()].some(v=>v.bad))break;
        if((j.pdf || !includePdf) && j.ids.size===total && [...j.ids.values()].every(v=>v.finished)){
          const web=[...j.web.values()];
          if(!web.length)return {ok:true,received:j.ids.size,folder:true};
          if(i===74 || web.every(row=>row.finished || row.bad)){
            return {ok:true,received:j.ids.size,folder:true,webRequested:web.length,
              webSaved:web.filter(row=>row.finished && !row.bad).length};
          }
        }
        await new Promise(r=>setTimeout(r,240));
      }
      return {ok:false,matched:j.ids.size,listed:j.names.size,reason:j.reason||'',received:[...j.ids.values()].filter(v=>v.finished).length};
    }
    async function save(name,b64,draft=false){
      if(name===null && !draft && j.dir && j.pdfReady && !j.pdf && current===j && live() &&
         typeof b64==='string' && b64.startsWith('JVBERi0')){
        j.pdf=true;
        return direct(j.mainName,b64,true);
      }
      if(draft && (!mailOnly || count!==1 || includePdf || ![no+'_核准通知.eml',no+'_一般轉寄.eml'].includes(name) ||
          typeof b64!=='string' || !b64.startsWith('WC1VbnNlbnQ6IDE')))return false;
      if(current!==j || !live() || !good(name) || typeof b64!=='string' || !b64.length ||
         !/^[a-z\d+/]+=*$/i.test(b64) || b64.length%4 ||
         (!draft && !/\.(?:pdf|docx?|xlsx?|pptx?|od[tfspg]|epub|md|tex|pages|numbers|key|flac|ogg|avif|mkv|srt|vtt|gpx|kml|aac|rtf|txt|csv|tsv|ics|ppsx?|potx|dotx|xltx|tiff?|heic|mp3|mp4|m4a|wav|mov|avi|webm|zip|rar|7z|png|jpe?g|gif|webp|bmp|json|xml|tar|gz|bz2|m4v|opus|dxf|dwg|psd|ai|indd|pub|eml|msg)$/i.test(name)))return false;
      // RPage 也接受這些附件。只檢查本次已取得的檔頭，不為同步存檔另抓一次。
      if(/\.(?:gif|webp|bmp|od[fg])$/i.test(name)){
        const head=atob(b64.slice(0,16));
        if(/\.gif$/i.test(name) && !/^GIF8[79]a/.test(head) ||
           /\.bmp$/i.test(name) && !head.startsWith('BM') ||
           /\.webp$/i.test(name) && !(head.startsWith('RIFF') && head.slice(8)==='WEBP') ||
           /\.od[fg]$/i.test(name) && !head.startsWith('PK\x03\x04'))return false;
      }
      const key=name.normalize('NFC').toLowerCase();
      if(j.used.size>=count || !j.names.has(key) || j.used.has(key))return false;
      const pdf=/\.pdf$/i.test(name);
      if(pdf && !b64.startsWith('JVBERi0'))return false;
      j.used.add(key);
      const type=draft?'message/rfc822':pdf?'application/pdf':'application/octet-stream';
      const size=b64.length/4*3-(b64.endsWith('==')?2:b64.endsWith('=')?1:0);
      name=rename(name);
      if(j.dir && !draft)return direct(name,b64,false);
      const own={url:'data:'+type+';base64,'+b64,relative:folder+'/'+name,size};
      (j.own??=new Set()).add(own);
      const result=await root.saveCopies({docNo:no,subject},[{name,b64,type}],{},{
        folder,record(id,file){
          if(current!==j || !live() || !Number.isSafeInteger(id))return;
          own.id=id;
          const row=j.ids.get(id)||{relative:folder+'/'+file,finished:false,size};
          j.ids.set(id,row);
          verify(j,row,id);
        }
      });
      return result.saved===1;
    }
    async function direct(name,b64,native){
      const relative=folder+'/'+name;
      const file=await root.CH_FOLDER.writeFile(j.dir,relative,b64);
      j.ids.set(Symbol(),{...file,relative,native,source:native?'direct':null});
      return true;
    }
    function arm(){
      if(!mailOnly || !includePdf || j.pdfReady || j.used.size!==count || current!==j || !live())return false;
      j.pdfReady=true;
      return true;
    }
    // 只交付已逐件驗證的本次下載 ID，不要求或列出歷史下載。
    function receipt(){
      if(!mailOnly || current!==j || !live() || !j.ids.size || j.ids.size!==total ||
          [...j.ids.values()].some(v=>v.bad || !v.finished))return;
      return j.ids.keys().next().value;
    }
    function originals(){
      if(!includePdf || current!==j || !live() || !j.pdf || j.ids.size!==total ||
          [...j.ids.values()].some(r=>!r.finished || r.bad))return;
      const list=[...j.ids.values()];
      if(!list.every(r=>r.actual && r.bytes>0))return;
      const original=list.find(r=>r.native);
      if(!original?.source)return;
      const packet={source:original.source,files:list.map(r=>({name:r.native?keyName:j.sourceNames.get(r.relative.split('/').pop())||r.relative.split('/').pop(),actual:r.actual,size:r.bytes}))};
      const web=[...j.web.values()];
      if(web.length && web.every(r=>r.finished && !r.bad && r.payload && r.actual))
        packet.publicFiles=web.map(r=>({url:r.url,name:root.GW_EDITION.publicAttachment(r.url)?.name||r.actual,size:r.size,b64:r.payload.slice(r.payload.indexOf(',')+1)}));
      return packet;
    }
    return {end,done,save,arm,receipt,originals,publicFile,prepare};
  }
  // 比對 Chrome 完成回報。只能證明下載及路徑，不把外站檔案當成已補附的來文附件。
  function webSource(row,f){
    const source=row.payload||row.url;
    if(f.byExtensionId!==root.chrome.runtime.id || f.url!==source ||
        (f.finalUrl && f.finalUrl!==source))return false;
    const type=(f.mime||'').split(';')[0].toLowerCase().trim();
    if(!type || type==='application/octet-stream')return true;
    const ext=row.relative.split('.').pop().toLowerCase();
    const mime={pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',
      docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      odt:'application/vnd.oasis.opendocument.text',ods:'application/vnd.oasis.opendocument.spreadsheet',
      odp:'application/vnd.oasis.opendocument.presentation'};
    return type===mime[ext];
  }
  function verifyPublic(j,row){
    api.search({id:row.id}).then(items=>{
      if(current!==j || !j.live() || row.bad || row.finished)return;
      const f=items[0];
      if(!f || f.state==='in_progress')return;
      const path=f.filename?.replace(/\\/g,'/').replace(/ \(\d+\)(?=\.[^./]+$)/,'');
      if(items.length===1 && f.id===row.id && webSource(row,f) && f.state==='complete' &&
          f.exists===true && (f.fileSize>0 || f.bytesReceived>0) && path?.endsWith('/'+row.relative) &&
          (!row.size || (f.fileSize>0?f.fileSize:f.bytesReceived)===row.size)){
        row.finished=true;
        row.actual=f.filename.split(/[\\/]/).pop();
      }
      else row.bad=true;
    }).catch(()=>{row.bad=true;});
  }
  function assign(item,suggest){
    const j=current;
    if(!j || !j.live() || !!item.incognito!==!!j.incognito)return;
    const web=j.web.get(item.url) || [...j.web.values()].find(r=>r.payload && r.payload===item.url &&
      (r.id===item.id || (r.id==null && !r.finished && !r.bad)));
    if(web && item.byExtensionId===root.chrome.runtime.id && !web.bad && !web.finished &&
        (web.id==null || web.id===item.id)){
      web.id=item.id;
      if(!webSource(web,item)){
        web.bad=true;
        try{api.cancel(item.id).catch(()=>{});}catch{}
        return;
      }
      suggest({filename:web.relative,conflictAction:'uniquify'});
      return;
    }
    // Chrome 有檔名監聽器時，自家 data: 下載也要明確回傳相對路徑。
    const own=[...(j.own||[])].find(v=>v.id===item.id || (v.id==null && v.url===item.url));
    if(own && (!item.byExtensionId || item.byExtensionId===root.chrome.runtime.id)){
      j.own.delete(own);
      if(!j.ids.has(item.id))j.ids.set(item.id,{relative:own.relative,finished:false,size:own.size});
      suggest({filename:own.relative,conflictAction:'uniquify'});
      return;
    }
    if(item.byExtensionId || j.ids.has(item.id))return;
    if(
       !(local(item.url) || local(item.finalUrl) || (local(item.referrer)&&/^data:application\/pdf[;,]/i.test(item.url))) ||
       (item.referrer && !local(item.referrer))){
      if(/^\d{3}[A-Z]\d{6,10}(?: \(\d+\))?\.pdf$/i.test(item.filename||''))
        j.reason='原函下載來源未能核對。';
      return;
    }
    const name=item.filename?.split(/[\\/]/).pop();
    if(!good(name))return;
    const raw=name.normalize('NFC').toLowerCase();
    const key=j.names.has(raw)?raw:raw.replace(/ \(\d+\)(?=\.[^./]+$)/,'');
    let dest,native=false;
    if(!j.mailOnly && j.names.has(key) && !j.used.has(key) && j.used.size<j.count){
      dest=j.names.has(raw)?name:name.replace(/ \(\d+\)(?=\.[^./]+$)/,'');j.used.add(key);
    }else if(j.pdfReady && !j.pdf && /^\d{3}[A-Z]\d{6,10}\.pdf$/i.test(key)){
      dest=j.mainName;j.pdf=native=true;
    }else return;
    const relative=j.folder+'/'+(native?dest:j.rename(dest));
    // 僅回傳本次同案編輯器的本機 Blob 或 PDF data URI。不可再向其他主機下載。
    const source=native && (/^blob:https:\/\/doc2-4\.ntpc\.gov\.tw\/[\da-f-]{36}$/i.test(item.url) ||
      /^data:application\/pdf;base64,JVBERi0/i.test(item.url)) && item.url.length<=33554500 ? item.url:null;
    j.ids.set(item.id,{relative,finished:false,native,source});
    suggest({filename:relative,conflictAction:'uniquify'});
  }
  api.onDeterminingFilename.addListener(assign);
  api.onChanged.addListener(delta=>{
    const j=current,row=j?.ids.get(delta.id);
    if(j && j.live() && j.web.size){
      const web=[...j.web.values()].find(r=>r.id===delta.id);
      if(web){
        if(delta.state?.current==='interrupted'||delta.error?.current)web.bad=true;
        else if(delta.state?.current==='complete')verifyPublic(j,web);
        return;
      }
    }
    if(!row || !j.live())return;
    if(delta.state?.current==='interrupted'||delta.error?.current)row.bad=true;
    if(delta.state?.current!=='complete')return;
    verify(j,row,delta.id);
  });
  function verify(j,row,id){
    api.search({id}).then(items=>{
      if(current!==j || !j.live())return;
      const f=items[0];
      if(!f || f.state==='in_progress')return;
      const actual=f?.filename?.replace(/\\/g,'/').replace(/ \(\d+\)(?=\.[^./]+$)/,'');
      if(row.size && f.state==='complete' && f.fileSize!==row.size){
        row.bad=true;j.reason='檔案大小與交付的原始資料不符。';return;
      }
      if(items.length===1 && f.id===id && f.exists===true && f.state==='complete' &&
          (f.fileSize>0 || f.bytesReceived>0) && actual?.endsWith('/'+row.relative)){
        row.finished=true;
        row.actual=f.filename.split(/[\\/]/).pop();
        row.bytes=f.fileSize>0?f.fileSize:f.bytesReceived;
      }
      else {row.bad=true;j.reason='實際儲存路徑未符合。';}
    }).catch(()=>{row.bad=true;});
  }
  root.GW_NTPC_DOWNLOADS=Object.freeze({begin,folderFor});
})(globalThis);
