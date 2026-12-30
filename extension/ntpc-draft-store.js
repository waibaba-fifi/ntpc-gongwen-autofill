// 僅保存使用者選取的公文目錄控制代碼。檔案內容不寫入資料庫。
(function(root){
 'use strict';
 async function handle(value,write=false){
   const db=await new Promise((ok,bad)=>{
     const req=indexedDB.open('chshs-mail-folder',1);
     req.onupgradeneeded=()=>req.result.createObjectStore('folders');
     req.onerror=()=>bad(req.error);req.onsuccess=()=>ok(req.result);
   });
   try{return await new Promise((ok,bad)=>{
     const tx=db.transaction('folders',value===undefined?'readonly':'readwrite');
     const store=tx.objectStore('folders');
     if(value!==undefined)store.put(write?value:null,'autoSave');
     const op=value===undefined?store.get(write?'autoSave':'root'):value===null?store.delete('root'):store.put(value,'root');
     tx.oncomplete=()=>ok(op.result);
     tx.onabort=tx.onerror=()=>bad(tx.error);
   });}finally{db.close();}
 }
 const normal=s=>s.normalize('NFC').toLowerCase();
 const bare=s=>s.replace(/ \(\d+\)(?=\.[^.]+$)/,'');
 const good=s=>typeof s==='string' && !/[\x00-\x1f\\/:*?"<>|\u202a-\u202e\u2066-\u2069]|\.\./.test(s)
    && /\.(?:pdf|docx?|xlsx?|pptx?|od[tfspg]|epub|md|tex|pages|numbers|key|flac|ogg|avif|mkv|srt|vtt|gpx|kml|aac|rtf|txt|csv|tsv|ics|ppsx?|potx|dotx|xltx|tiff?|heic|mp3|mp4|m4a|wav|mov|avi|webm|zip|rar|7z|png|jpe?g|gif|webp|bmp|json|xml|tar|gz|bz2|m4v|opus|dxf|dwg|psd|ai|indd|pub|eml|msg)$/i.test(s);
 function encode(data){
   let out='';
   for(let i=0;i<data.length;i+=24576)out+=btoa(String.fromCharCode(...data.subarray(i,i+24576)));
   return out;
 }
 async function read(dir,{no,subject,names,mainName,renames}){
   if(!dir || await dir.queryPermission({mode:'read'})!=='granted')return {reason:'folder'};
   if(!/^\d{10}$/.test(no)||!subject || !Array.isArray(names) ||
      !names.every(good)||new Set(names.map(normal)).size!==names.length ||
      mainName && (!good(mainName)||!/\.pdf$/i.test(mainName)))return {reason:'identity'};
   const relative=root.GW_NTPC_DOWNLOADS.folderFor(no,subject);
   const labels=root.GW_EDITION.archiveNames(no,subject,renames);
   const target=relative.split('/')[2];
   const targets=new Set([target,...['short',true].map(v=>root.GW_NTPC_DOWNLOADS.folderFor(no,subject,v).split('/')[2])]);
   if(!target?.startsWith(no+'_'))return {reason:'identity'};
   const historyNames=[no+'_簽辦歷程表.pdf',labels.stem+'_簽辦歷程表.pdf',labels.history];
   const decidedNames=historyNames.map(n=>n.replace(/\.pdf$/i,'_決行.pdf'));
   const decidedKeys=new Set(decidedNames.map(normal));
   const aliases=[
     [no+'_原函.pdf',no+'_原函(PDF).pdf',labels.stem+'_原函.pdf','原函(PDF).pdf',mainName,labels.original].filter(Boolean),
     ...names.map(n=>[labels.attachment(n),labels.legacyAttachment(n)]),
     [...historyNames,...decidedNames]
   ];
   const historySlot=aliases.length-1,pool=aliases.slice(0,-1).map(()=>[]);
   const slots=new Map();
   for(const [slot,group] of aliases.entries())for(const name of group){
     const key=normal(name);
     if(slots.has(key))continue;
     slots.set(key,slot);
   }
   // 舊檔可能只用來源檔名。若來源名恰好是另一個新檔名，優先採用整案配對的結果。
   names.forEach((n,i)=>{if(!slots.has(normal(n)))slots.set(normal(n),i+1);});
   // 舊版格式尾碼僅用來找現有檔案，實際原檔名和新檔名優先。
   const parser=root.GongwenParser;
   if(parser?.applyFormatTag){
     const archived=[mainName,...names.map(labels.attachment)];
     archived.forEach((name,i)=>{
       if(!name)return;
       const key=normal(parser.applyFormatTag(name,true));
       if(!slots.has(key))slots.set(key,i);
     });
   }
   // 先依完整名稱配對，再處理下載副本的序號。
   const folders=[];
   for await(const [month,monthDir] of dir.entries()){
     if(monthDir.kind!=='directory'||!/^\d{2,3}年\d{2}月$/.test(month))continue;
     const candidates=new Set(targets);
     if(monthDir.entries)for await(const [name,node] of monthDir.entries())if(node.kind==='directory' && name.startsWith(no+'_'))candidates.add(name);
     for(const entry of candidates)try{folders.push({node:await monthDir.getDirectoryHandle(entry),path:'公文/'+month+'/'+entry});}
     catch(e){if(e.name==='NotAllowedError')throw e;}
   }
   let reusePath;
   const reports=new Map();
   const latest=(a,b)=>(b.file.lastModified||0)-(a.file.lastModified||0) || Number(b.decided)-Number(a.decided);
   folders.sort((a,b)=>Number(b.path===relative)-Number(a.path===relative)||b.path.localeCompare(a.path));
   for(const folder of folders)for await(const [name,node] of folder.node.entries()){
     if(node.kind!=='file'||!good(name))continue;
     const exact=normal(name),key=slots.has(exact)?exact:bare(exact),slot=slots.get(key);
     if(slot===undefined)continue;
     const file=await node.getFile().catch(()=>null);
     if(!file)continue;
     if(slot===historySlot){
       const prior=reports.get(folder.path),candidate={file,decided:decidedKeys.has(key)};
       if(file.size>0 && (!prior || latest(candidate,prior)<0))
         reports.set(folder.path,candidate);
       continue;
     }
     if(file.size>0){reusePath??=folder.path;pool[slot].push(file);}
   }
   reusePath??=[...reports].sort((a,b)=>latest(a[1],b[1]))[0]?.[0];
   const report=[...reports.values()].sort(latest)[0];
   const files=[];
   for(const [index,all] of pool.entries()){
     const preferred=normal(index===0?labels.original:aliases[index][0]);
     const exact=all.filter(f=>normal(f.name)===preferred);
     const group=exact.length?exact:all;
     if(!group.length){files.push(null);continue;}
     group.sort((a,b)=>b.lastModified-a.lastModified);
     const best=group[0];
     if(group.some(other=>other.size!==best.size)){files.push(null);continue;}
     // 路徑與檔名相同但內容有不同版本時，不能用修改日期猜測。
     const bytes=new Uint8Array(await best.arrayBuffer());
     let conflict=false;
     for(const other of group.slice(1)){
       if(!new Uint8Array(await other.arrayBuffer()).every((b,i)=>b===bytes[i])){conflict=true;break;}
     }
     files.push(conflict?null:{name:best.name,b64:encode(bytes)});
   }
   // 同案沿用對應決行狀態的歷程，不比對簽核時間。
   let history;
   if(report){
     const {file,decided}=report;
     history={name:file.name,lastModified:file.lastModified,b64:encode(new Uint8Array(await file.arrayBuffer())),
       ...(decided?{decided:true}:{})};
   }
   return {ok:true,files,reusePath,...(history?{history}:{})};
 }
 async function writable(){
   const dir=await handle(undefined,true);
   if(dir &&
      await dir.queryPermission({mode:'readwrite'})==='granted')return dir;
 }
 async function writeFile(dir,relative,b64){
   const [base,month,folder,name,...rest]=relative.split('/');
   if(base!=='公文'||rest.length||!/^\d{2,3}年\d{2}月$/.test(month)||
      !/^\d{10}(_|$)/.test(folder)||!name)throw Error('無法建立公文路徑');
   const parent=await dir.getDirectoryHandle(month,{create:true});
   const target=await parent.getDirectoryHandle(folder,{create:true});
   const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
   for(let i=0;;i++){
     const actual=i?name.replace(/(\.[^.]+)$/, ' ('+i+')$1'):name;
     try{await target.getFileHandle(actual);continue;}
     catch(e){if(e.name==='NotAllowedError')throw e;}
     const file=await target.getFileHandle(actual,{create:true});
     const stream=await file.createWritable({mode:'exclusive'});
     try{
       if((await file.getFile()).size){await stream.abort();continue;}
       await stream.write(bytes);
       await stream.close();
     }catch(e){await stream.abort().catch(()=>{});throw e;}
     if((await file.getFile()).size!==bytes.length)throw Error('寫入未完成');
     return {actual,bytes:bytes.length,finished:true};
   }
 }
 root.CH_FOLDER={handle,read,encode,good,writable,writeFile};
})(globalThis);
