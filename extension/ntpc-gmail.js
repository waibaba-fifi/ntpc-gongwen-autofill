// 僅接手背景指定的全新獨立寫信分頁。無寄送、轉送、刪信或讀取收件匣的操作。
(function(root){
 'use strict';
 const api=root.chrome?.runtime,doc=root.document;
 if(!api?.id || root.top!==root.self || !doc)return;
 const compose=()=>{
   const url=new URL(location.href);
   return url.origin==='https://mail.google.com' && url.pathname==='/mail/u/0/' &&
     url.searchParams.get('fs')==='1' && ['cm','1'].includes(url.searchParams.get('tf')) &&
     (!url.searchParams.has('view') || url.searchParams.get('view')==='cm');
 };
 if(!compose())return;
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const all=selector=>[...doc.querySelectorAll(selector)];
 const pick=(scope,selector)=>{
   const nodes=[...scope.querySelectorAll(selector)];
   return nodes.find(n=>n.getClientRects().length) || nodes.find(n=>!n.hidden);
 };
 function accountMatches(account){
   // 獨立寫信頁標題顯示登入帳號。比對完整位址，避免相同尾碼的其他帳號。
   const emails=str=>(str||'').toLowerCase().match(/[a-z0-9.!#$%&'*+/=?^_~+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/g)||[];
   // Gmail 可能把信件主旨放到頁籤標題，優先使用帳戶按鈕。
   const labels=all('[aria-label^="Google 帳戶"],[aria-label^="Google 帳號"],[aria-label^="Google Account"]').flatMap(el=>emails(el.getAttribute('aria-label')));
   const address=labels[0] || emails(doc.title).pop();
   return address && (account ? address===account.toLowerCase() : true);
 }
 const attached=()=>all('.dL, .aZo, [download_url], [aria-label^="移除附件"], [aria-label^="Remove attachment"]');
 function empty(body){
   const test=body.cloneNode(true);
   for(const node of test.querySelectorAll('.gmail_signature,[data-smartmail="gmail_signature"],.gmail_signature_prefix'))node.remove();
   return !test.textContent.replace(/[\s\u200b-]/g,'') && !test.querySelector('img,table,video');
 }
 const fail=reason=>({ok:false,reason});
 // 提醒只出現在本次寫信頁的獨立區塊，不插入主旨、正文、簽名或附件。
 function showOpinionWarning(editor){
   const host=doc.createElement('aside');
   host.setAttribute('aria-label','公文小幫手提醒');
   host.style.cssText='position:fixed;right:16px;bottom:86px;max-width:calc(100vw - 32px);z-index:2147483646';
   const panel=host.attachShadow({mode:'closed'});
   const box=doc.createElement('div'),note=doc.createElement('span'),close=doc.createElement('button');
   box.style.cssText='display:flex;align-items:center;gap:12px;max-width:330px;padding:12px 14px;border-radius:10px;border:1px solid #dbac4e;background:#fff6df;color:#5c3703;font:15px/1.55 system-ui,sans-serif;box-shadow:0 2px 10px #0002';
   note.setAttribute('role','alert');
   note.textContent='簽核意見有差異。已附本次歷程 PDF，寄出前請核對。';
   close.type='button';
   close.setAttribute('aria-label','關閉提醒');
   close.textContent='×';
   close.style.cssText='background:transparent;color:inherit;border:0;font-size:22px;cursor:pointer;padding:4px 8px';
   const remove=()=>{watch.disconnect();host.remove();};
   const watch=new MutationObserver(()=>{if(!editor.isConnected || !host.isConnected)remove();});
   close.addEventListener('click',remove);
   box.append(note,close);
   panel.append(box);
   doc.body.append(host);
   watch.observe(doc.body,{childList:true,subtree:true});
 }
 let used=false;
 async function open(packet,sender){
   if(used || !compose() || sender.id!==api.id || sender.tab || !packet?.nonce)return fail('page');
   used=true;
   const school=()=>accountMatches(packet.account);
   let title,body,input;
   function locate(){
     title=pick(doc,'input[name=subjectbox]');
     const scope=title?.closest('[role=dialog],form') || doc;
     body=pick(scope,'div.Am[contenteditable=true][role=textbox]')||pick(scope,'div[contenteditable=true][role=textbox]')||pick(doc,'div.Am[contenteditable=true][role=textbox]');
     input=scope.querySelector('input[type=file][name=Filedata][multiple]')||doc.querySelector('input[type=file][name=Filedata][multiple]');
     return title && body && input;
   }
   for(let i=0;i<1440 && compose();i++){
     if(locate() && (school() || (i>=16 && school()===false)))break;
     await wait(125);
   }
   if(!school())return fail('account');
   const valid=()=>compose() && school() && !!locate();
   if(!valid())return fail('fields');
   const payload=await api.sendMessage({type:'CH_GMAIL_TAKE',nonce:packet.nonce});
   if(!payload?.ok || !valid())return fail('stale');
   const {message,files}=payload;
   const chips=()=>new Set(all('[email],[data-hovercard-id],[data-email]').map(n=>n.getAttribute('email')||n.dataset.hovercardId||n.dataset.email).filter(Boolean).map(s=>s.toLowerCase()));
   const expected=message.to.split(/,\s*/).filter(Boolean);
   if(expected.length){
     for(let i=0;i<1440 && compose() && !expected.every(addr=>chips().has(addr.toLowerCase()));i++)await wait(125);
     if(!expected.every(addr=>chips().has(addr.toLowerCase())))return fail('to');
   }
   if(!valid() || title.value || !empty(body) || input.files.length || attached().length)return fail('busy');
   const data=new DataTransfer();
   for(const f of files){
     const bytes=Uint8Array.from(atob(f.b64),ch=>ch.charCodeAt(0));
     data.items.add(new File([bytes],f.name,{type:f.type}));
   }
   title.focus();
   title.value=message.title;
   title.dispatchEvent(new Event('input',{bubbles:true}));
   title.dispatchEvent(new Event('change',{bubbles:true}));
   for(let i=0;i<1440 && compose() && (!locate() || !school());i++)await wait(125);
   if(!valid())return fail('fields');
   if(!title.value){title.value=message.title;title.dispatchEvent(new Event('input',{bubbles:true}));}
   body.focus();
   const text=doc.createElement('div');
   text.style.whiteSpace='pre-wrap';
   text.textContent=message.text;
   body.prepend(text,doc.createElement('br'));
   body.dispatchEvent(new Event('input',{bubbles:true}));
   for(let i=0;i<1440 && compose() && (!locate() || !school());i++)await wait(125);
   if(!compose() || !school())return fail('changed');
   if(!input.isConnected)input=doc.querySelector('input[type=file][name=Filedata][multiple]');
   if(!input)return fail('fields');
   input.files=data.files;
   input.dispatchEvent(new Event('change',{bubbles:true}));
   for(let i=0;i<720;i++){
     await wait(250);
     if(!compose() || school()===false)return fail('changed');
     // 獨立寫信頁只看附件列，Gmail 可縮短檔名、重畫正文或自動儲存。
     const entries=all('.dL, .aZo, [download_url], [aria-label^="移除附件"], [aria-label^="Remove attachment"]');
     const rows=entries.filter(e=>!entries.some(other=>other!==e && other.contains(e)));
     const issues=all('[role=alert], [role=alertdialog], .aZo, .dL');
     if(issues.some(el=>/附件上傳失敗|無法附加|Attachment failed|virus detected|遭到封鎖/i.test(el.innerText||el.textContent)))return fail('upload');
     if(rows.length>=files.length && !rows.some(el=>el.querySelector('[role=progressbar]') ||
         /正在上傳|Uploading/i.test(el.innerText||el.textContent))){
       if(payload.opinionWarning===true){
         try{showOpinionWarning(body);}catch{ /* 清單與面板仍會提醒，附件已核對完成。 */ }
       }
       return {ok:true,count:files.length};
     }
   }
   return fail('verify');
 }
 api.onMessage.addListener((m,s,reply)=>{
   if(m?.type!=='CH_GMAIL_OPEN' || s.id!==api.id || s.tab)return false;
   open(m,s).then(reply,()=>reply(fail('upload')));
   return true;
 });
})(globalThis);
