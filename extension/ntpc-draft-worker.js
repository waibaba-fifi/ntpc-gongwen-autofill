// 只接受本機練習頁或 SPEED 編輯器。資料只交給本次新開的寫信頁一次。
(function(root){
 'use strict';
 const api=chrome.runtime, base='https://mail.google.com/mail/u/0/';
 const setup=()=>api.getURL('mail-setup.html');
 async function openTab(url){
   const normal=await chrome.windows.getLastFocused({windowTypes:['normal']});
   return chrome.tabs.create({windowId:normal.id,url,active:true});
 }
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 let active;
 (root.GW_NTPC_WORK_BUSY ??= Object.create(null)).draft=()=>!!active;
 const paths=new Map();
 root.CH_CASE_PATH=(sender,no,subject)=>{
   const match=paths.get(sender.documentId);
   return match && match.no===no && match.subject===subject && Date.now()>=match.at &&
     Date.now()-match.at<180000 ? match.path : undefined;
 };
 const fail=reason=>({ok:false,reason});
 const validSender=s=>s?.id===api.id && !s.tab?.incognito && s.frameId===0 && Number.isInteger(s.tab?.id);
 const fresh=j=>j===active && Date.now()>=j.time && Date.now()-j.time<90000;
 function gmail(s){
   const url=new URL(s.url);
   return url.origin+url.pathname===base && url.searchParams.get('fs')==='1' && ['cm','1'].includes(url.searchParams.get('tf'));
 }
 async function open(m,s,demo){
   if(active && fresh(active))return fail('busy');
   const {message,files}=m;
   if(!message?.title?.trim() || /[\r\n]/.test(message.title) || message.title.length>500 ||
      !message.text?.trim() || message.text.length>60000 || typeof message.to!=='string' || message.to.length>4096 ||
      message.to && !message.to.split(', ').every(x=>/^[a-z0-9_.+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(x)) ||
      !Array.isArray(files) || files.length<2 || files.length>102 ||
      new Set(files.map(f=>f.name.toLowerCase())).size!==files.length ||
      files.some(f=>!root.CH_FOLDER.good(f.name)|| typeof f.b64!=='string' || !/^[a-z0-9+/]+={0,2}$/i.test(f.b64) || f.b64.length%4) ||
      !files[0].b64.startsWith('JVBERi0') ||
      !files[1].b64.startsWith('JVBERi0') ||
      !/^(?:原函(?:\(PDF\))?|(?:\d{10}|\d{6,7}(?:函|書函|開會通知單|會勘通知單))-.{1,66}（公文）(?:\(PDF\))?)\.pdf$/.test(files[0].name) ||
      !/^簽辦歷程表(?:_決行)?\.pdf$/.test(files[1].name))return fail('files');
   if(demo && (message.to || !message.title.startsWith('【小幫手測試】')))return fail('demo');
   const nonce=crypto.randomUUID();
   const j=active={time:Date.now(),nonce,source:s.tab.id,doc:s.documentId,request:m.request,demo,
     packet:{ok:true,message,files,...(m.opinionWarning===true?{opinionWarning:true}:{})}};
   try{
     // 使用本機設定。寫信頁先看登入帳號，相符才會索取正文與附件。
     const {gwConfig}=await chrome.storage.local.get('gwConfig');
     const account=gwConfig?.gmailAccount?.trim().toLowerCase() || '';
     const url=new URL(base);
     url.searchParams.set('view','cm');url.searchParams.set('fs','1');url.searchParams.set('tf','1');
     if(message.to)url.searchParams.set('to',message.to);
     const tab=await openTab(url.href);
     j.tab=tab.id;
     for(let k=0;k<75 && fresh(j);k++){
       await wait(300);
       try{
         const result=await chrome.tabs.sendMessage(j.tab,{type:'CH_GMAIL_OPEN',nonce,account},{frameId:0});
         if(!result?.ok)return fail(result?.reason||'upload');
         return j.taken && result.count===files.length?{ok:true,count:result.count}:fail('verify');
       }catch(err){
         if(j.taken || !/Receiving end does not exist/i.test(err?.message||''))return fail('page');
       }
     }
     return fail('login');
   }finally{j.packet=null;if(active===j)active=null;}
 }
 async function receive(m,s){
   if(!validSender(s))return fail('sender');
   if(m.type==='CH_GMAIL_TAKE'){
     const j=active;
     if(!j || !fresh(j) || j.tab!==s.tab.id || j.nonce!==m.nonce || !gmail(s) || j.taken)return fail('stale');
     j.taken=true;
     if(!j.demo){
       const grant=await chrome.tabs.sendMessage(j.source,{type:'CH_DRAFT_CURRENT',request:j.request},{documentId:j.doc});
       if(!grant?.ok || !fresh(j))return fail('stale');
     }
     const packet=j.packet;j.packet=null;return packet;
   }
   const demo=s.url===setup();
   if(!demo && (!s.documentId || !atPage(s.url,EDITOR_PAGE,s.origin) || !atPage(s.tab.url,EDITOR_PAGE)))return fail('sender');
   if(m.type==='CH_OPEN_SETUP'){await openTab(setup());return {ok:true};}
   if(m.type==='CH_GMAIL_DRAFT')return open(m,s,demo);
   if(m.type==='CH_CASE_FILES' && !demo){
     for(const [key,p] of paths)if(Date.now()-p.at>=180000||key===s.documentId)paths.delete(key);
     const result=await root.CH_FOLDER.read(await root.CH_FOLDER.handle(),m);
     if(result.ok && result.reusePath)paths.set(s.documentId,{no:m.no,subject:m.subject,path:result.reusePath,at:Date.now()});
     delete result.reusePath;
     return result;
   }
   if(m.type==='CH_PUBLIC_PDF' && !demo){
     const file=root.GW_EDITION?.publicAttachment(m.url);
     if(!file || file.url!==m.url || !/\.pdf$/i.test(file.name))return fail('outside');
     const r=await fetch(file.url,{method:'GET',mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)});
     if(!r.ok || r.status!==200 || r.url!==file.url || r.redirected || !r.body)return fail('outside');
     const pieces=[],reader=r.body.getReader();let n=0;
     for(;;){
       const part=await reader.read();if(part.done)break;
       n+=part.value.length;if(n>24*1024*1024){await reader.cancel();return fail('size');}pieces.push(part.value);
     }
     const bytes=new Uint8Array(n);let p=0;
     for(const part of pieces){bytes.set(part,p);p+=part.length;}
     if(!root.CH_FOLDER.encode(bytes.subarray(0,6)).startsWith('JVBERi0') ||
        !/%%EOF\s*$/.test(String.fromCharCode(...bytes.slice(-1024))))return fail('outside');
     return {ok:true,name:file.name,b64:root.CH_FOLDER.encode(bytes)};
   }
   return fail('sender');
 }
 root.CH_DRAFT_RECEIVE=(m,s,reply)=>{
   if(!['CH_OPEN_SETUP','CH_CASE_FILES','CH_PUBLIC_PDF','CH_GMAIL_DRAFT','CH_GMAIL_TAKE'].includes(m?.type))return false;
   receive(m,s).then(reply,()=>reply(fail('unavailable')));
   return true;
 };
})(globalThis);
