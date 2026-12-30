// 僅在小幫手本次開啟的新北附件下載分頁接收工作。一般瀏覽不讀、不填。
(function(root){
  'use strict';
  const base='https://doc2-attach.ntpc.gov.tw/ntpc_sodatt/';
  const here=url=>{try{const u=new URL(url);return u.origin==='https://doc2-attach.ntpc.gov.tw' &&
    !u.username && !u.password && u.pathname.toLowerCase().startsWith('/ntpc_sodatt/');}catch{return false;}};
  const allowed=name=>typeof name==='string' && !/[/\\:*?"<>|\x00-\x1f]|\.\./.test(name) &&
    /^[^.].*\.(?:pdf|docx?|xlsx?|pptx?|od[tfspg]|epub|md|tex|pages|numbers|key|flac|ogg|avif|mkv|srt|vtt|gpx|kml|aac|rtf|txt|csv|tsv|ics|ppsx?|potx|dotx|xltx|tiff?|heic|mp3|mp4|m4a|wav|mov|avi|webm|zip|rar|7z|png|jpe?g|gif|webp|bmp|json|xml|tar|gz|bz2|m4v|opus|dxf|dwg|psd|ai|indd|pub|eml|msg)$/i.test(name);
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const fail={ok:false};
  const partSize=3*1024*1024;
  function broker(tabs,editor,session=root.chrome?.storage?.session){
    const jobs=new Map();
    // session 只放單向摘要，瀏覽器關閉即消失。不以檔名相同替代來源核對。
    const hash=async text=>{
      const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
      return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
    };
    async function verified(j,name,b64,remember){
      if(!session || typeof b64!=='string')return false;
      const key='gwPortal_'+await hash(JSON.stringify([j.no,j.post,name]));
      // 分段讀取也能在下次沿用。只記每段摘要，不把整份附件留在背景。
      const size=partSize/3*4;
      const parts=remember?j.parts.get(name):[];
      if(remember){
        parts.push(await hash(b64));
        await session.set({[key]:parts.length===1?parts[0]:parts});
        return true;
      }
      const prior=(await session.get(key))[key];
      if(!Array.isArray(prior))return prior===await hash(b64);
      for(let start=0;start<b64.length;start+=size)parts.push(await hash(b64.slice(start,start+size)));
      return parts.length===prior.length && parts.every((v,i)=>v===prior[i]);
    }
    function finish(j){
      if(!jobs.delete(j.tab))return;
      clearTimeout(j.timer);
      j.reply?.(fail);j.query=null;j.reply=null;
      tabs.get(j.tab).then(async t=>{
        if(!j.page || t.active || t.pendingUrl || t.url && !here(t.url))return;
        const ack=await tabs.sendMessage(j.tab,{type:'GW_PORTAL_FINISH',id:j.id},{documentId:j.page});
        if(ack?.id===j.id)await tabs.remove(j.tab);
      }).catch(()=>{});
    }
    function touch(j){
      clearTimeout(j.timer);
      j.timer=setTimeout(()=>finish(j),600000);
    }
    async function handle(m,sender){
      if(sender.frameId!==0 || !sender.tab?.id || !sender.documentId)return fail;
      if(m.type==='GW_PORTAL_OPEN'){
        if(!editor(sender) || !/^\d{10}$/.test(m.no) || !/^\d+[A-Z0-9]*$/i.test(m.post) ||
           !/^[A-Z0-9_-]+$/i.test(m.token))return fail;
        for(const old of jobs.values())if(old.owner===sender.documentId)finish(old);
        const tab=await tabs.create({url:base,active:false});
        return new Promise(reply=>{
          const j={tab:tab.id,owner:sender.documentId,editor:sender.tab.id,reply,no:m.no,post:m.post,
            id:crypto.randomUUID(),parts:new Map(),query:{post:m.post,token:m.token}};
          jobs.set(j.tab,j);
          touch(j);
        });
      }
      if(m.type==='GW_PORTAL_READ' || m.type==='GW_PORTAL_CLOSE' || m.type==='GW_PORTAL_REUSE'){
        const j=[...jobs.values()].find(job=>job.id===m.id);
        if(!j || !editor(sender) || sender.documentId!==j.owner || sender.tab.id!==j.editor ||
           j.no!==m.no)return fail;
        if(m.type==='GW_PORTAL_CLOSE'){finish(j);return {ok:true};}
        if(!j.names?.includes(m.name))return fail;
        touch(j);
        if(m.type==='GW_PORTAL_REUSE')return {ok:await verified(j,m.name,m.b64,false) && jobs.get(j.tab)===j};
        const res=await tabs.sendMessage(j.tab,{type:'GW_PORTAL_BYTES',name:m.name,id:j.id,offset:m.offset||0},{documentId:j.page});
        if(jobs.get(j.tab)!==j || !res?.ok || res.name!==m.name || typeof res.b64!=='string')return fail;
        if(!m.offset)j.parts.set(m.name,[]);
        if(session && j.parts.has(m.name)){
          if(res.more){
            try{
              j.parts.get(m.name).push(await hash(res.b64));
            }catch{j.parts.delete(m.name);}
          }else await verified(j,m.name,res.b64,true).catch(()=>{});
        }
        return {ok:true,b64:res.b64,...(res.more?{more:true}:{})};
      }
      const j=jobs.get(sender.tab.id);
      if(!j || !here(sender.url) || sender.tab.url && !here(sender.tab.url) || !j.reply)return fail;
      if(m.type==='GW_PORTAL_HELLO'){
        if(j.query && !/^\/ntpc_sodatt\/(?:default\.aspx)?$/i.test(new URL(sender.url).pathname))return fail;
        const query=j.query;
        j.query=null;j.page=sender.documentId;
        return {ok:true,id:j.id,query};
      }
      if(m.type!=='GW_PORTAL_LIST' || m.id!==j.id || sender.documentId!==j.page)return fail;
      const names=Array.isArray(m.names)?m.names:[];
      j.names=names.filter(allowed);
      const skipped=[...(m.skipped||[]),...names.filter(n=>typeof n==='string' && !allowed(n))];
      if(!j.names.length && !skipped.length){finish(j);return fail;}
      touch(j);
      j.reply({ok:true,names:j.names,id:j.id,skipped});j.reply=null;
      return {ok:true};
    }
    tabs.onRemoved?.addListener(id=>{
      for(const j of jobs.values())if(id===j.editor || id===j.tab)finish(j);
    });
    return handle;
  }
  // 不推算內部 API。只接受此次查詢結果列內的本站下載連結。
  function scan(doc){
    const map=new Map(),used=new Set(),urls=new Set();
    const validLink=a=>{
      try{
        // 結果列用 PostBack 當 href，實際檔案由 onclick 的 window.open 開啟。
        // 只取字串網址，沿用同站下載，不執行腳本或重送表單。
        const open=(a.getAttribute('onclick')||'').match(/\bwindow\.open\s*\(\s*(['"])(.*?)\1\s*[,)]/i);
        const href=open?.[2]||a.getAttribute('href');
        if(!href || href.startsWith('#'))return null;
        const u=new URL(href,doc.baseURI);
        u.hash='';
        if(!here(u) || /\/(?:logout|delete|update|save|login)(?:[./]|$)/i.test(u.pathname))return null;
        return u;
      }catch{return null;}
    };
    const links='a[href],a[onclick],button[onclick],input[onclick]';
    for(const a of doc.querySelectorAll(links)){
      if(!a.getClientRects().length || a.closest('[hidden],nav,footer,[aria-disabled=true]'))continue;
      const u=validLink(a);
      const row=a.closest('tr,li');
      const names=[a.getAttribute('download'),a.textContent,a.title,...Array.from(row?.querySelectorAll(':scope > td')||[],td=>td.textContent),
        u?.searchParams.get('fileName'),u?.searchParams.get('filename')]
        .filter(Boolean).map(s=>s.trim().normalize('NFC')).filter(allowed);
      const name=names[0];
      if(!name || !u || u.href===doc.URL || (!a.hasAttribute('download') && !allowed(a.textContent.trim()) &&
         !/下載|download/i.test([a.textContent,a.title,a.getAttribute('aria-label'),a.querySelector('img')?.alt,u.pathname].join(' '))))continue;
      if(urls.has(u.href))continue;
      urls.add(u.href);
      let key=name,index=1;
      while(used.has(key.toLowerCase()))key=name.replace(/\.[^.]+$/,ext=>' ('+(index++)+')'+ext);
      used.add(key.toLowerCase());
      map.set(key,{url:u.href,a});
    }
    // 其餘無法直接下載的列留在原站，已取得的連結仍逐件處理。
    map.skipped=[];
    for(const tr of doc.querySelectorAll('tr,li')){
      // PostBack 的 href 不是檔案網址，缺件清單必須和取檔使用相同的連結。
      if(!tr.getClientRects().length || [...tr.querySelectorAll(links)].some(a=>urls.has(validLink(a)?.href)))continue;
      const name=Array.from(tr.querySelectorAll(':scope > td,a,button'),td=>td.textContent.trim())
        .find(n=>allowed(n) || /^[^/\\:*?"<>|]+\.[a-z0-9]{1,12}$/i.test(n));
      if(name)map.skipped.push(name);
    }
    return map;
  }
  function part(file,name,offset){
    const data=file.data;
    if(!data || offset>=data.length)return fail;
    const end=Math.min(data.length,offset+partSize);
    let text='';
    for(let i=offset;i<end;i+=32768)text+=String.fromCharCode(...data.subarray(i,Math.min(end,i+32768)));
    if(end===data.length)delete file.data;
    return {ok:true,name,b64:root.btoa(text),more:end<data.length};
  }
  async function read(file,name,doc,offset=0){
    if(!file)return fail;
    if(offset)return part(file,name,offset);
    const r=await root.fetch(file.url,{mode:'same-origin',credentials:'same-origin',redirect:'follow',
      referrerPolicy:'no-referrer',cache:'no-store',signal:AbortSignal.timeout(600000)});
    if(!r.ok || /html|javascript|svg/i.test(r.headers.get('content-type')||''))return fail;
    const data=new Uint8Array(await r.arrayBuffer());
    if(!data.length || r.status===206 && r.headers.get('content-range')!=='bytes 0-'+(data.length-1)+'/'+data.length)return fail;
    const head=String.fromCharCode(...data.subarray(0,1024));
    if(/^\s*<(?:!doctype|html|form|script)/i.test(head))return fail;
    file.data=data;
    return part(file,name,0);
  }
  async function run(doc,api){
    const task=await api.sendMessage({type:'GW_PORTAL_HELLO'});
    if(!task?.ok)return;
    let touched=false;
    const manual=e=>{if(e.isTrusted)touched=true;};
    for(const kind of ['keydown','pointerdown','input'])doc.addEventListener(kind,manual,true);
    api.onMessage.addListener((m,s,reply)=>{
      if(s.id===api.id && !s.tab && m?.type==='GW_PORTAL_FINISH' && m.id===task.id && !touched)reply({id:task.id});
      return false;
    });
    const list=(names,skipped=[])=>api.sendMessage({type:'GW_PORTAL_LIST',id:task.id,names,skipped});
    const initial=scan(doc);
    for(let i=0;task.query && !initial.size;i++){
      if(i>=2727)return list([]);
      if(touched)return list([]);
      const form=doc.querySelector('form#frmMain');
      const post=form?.querySelector('input#txtQueryPostCode');
      const token=form?.querySelector('input#txtQueryToken');
      const button=form?.querySelector('#btnClick');
      if(!form || !post || !token || !button || button.disabled){
        if(scan(doc).size)break;
        if(doc.readyState==='complete' && !doc.querySelector('[aria-busy=true]') && /查無資料|驗證碼錯誤|附件已過期/.test(doc.body?.innerText||''))return list([]);
        await delay(220);continue;
      }
      if(!here(doc.URL) || form.method!=='post' || !here(form.action) ||
         button.hasAttribute('formaction') && !here(button.formAction))return list([]);
      post.value=task.query.post;token.value=task.query.token;task.query=null;
      button.click();
    }
    let last;
    for(let i=0;i<2727;i++){
      if(touched)return list([]);
      const result=scan(doc);
      if((result?.size || result?.skipped.length) && !doc.querySelector('[aria-busy=true]')){
        const key=JSON.stringify([[...result].map(([n,v])=>[n,v.url]),result.skipped]);
        if(key===last){
          api.onMessage.addListener((m,s,reply)=>{
            if(touched || s.id!==api.id || s.tab || m?.type!=='GW_PORTAL_BYTES' || m.id!==task.id)return false;
            read(result.get(m.name),m.name,doc,m.offset).then(reply,()=>reply(fail));return true;
          });
          return list([...result.keys()],result.skipped);
        }
        last=key;
      }else{
        last=null;
        if(!doc.querySelector('[aria-busy=true]') && /查無資料|查無符合|無符合條件的資料|驗證碼錯誤|附件已過期/.test(doc.body?.innerText||''))return list([]);
      }
      await delay(220);
    }
    return list([]);
  }
  root.GW_NTPC_PORTAL=Object.freeze({broker,scan,run});
  if(root.document && root.top===root && here(root.location.href))run(root.document,root.chrome.runtime).catch(()=>{});
})(globalThis);
