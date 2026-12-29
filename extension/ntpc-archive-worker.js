// 已決待歸的核判意見查閱與正式判存分開。只有使用者按下判存確認才啟動正式作業。
(function(root){
  'use strict';
  const cacheKey=id=>'ntpcArchivePreviewV1:'+id;
  // 背景剛被喚醒時可能尚未建立判存模組，關閉來源分頁仍要清除其唯讀資料。
  if(root.chrome?.storage?.session?.remove)root.chrome.tabs?.onRemoved?.addListener(id=>{
    root.chrome.storage.session.remove(cacheKey(id)).catch(()=>{});
  });
  // 這兩個函式會由 scripting 在已配對的原站文件執行，不可引用背景變數。
  async function speed(phase,a){
    const doc=document, win=globalThis;
    const clean=s=>String(s||'').normalize('NFKC').replace(/[\s\u200b\ufeff]/g,'');
    const text=n=>(n?.innerText??n?.textContent??'').trim();
    const show=n=>n?.getClientRects().length && !n.closest('[hidden],[inert],[aria-hidden=true]') &&
      getComputedStyle(n).visibility==='visible';
    const all=(el,sel)=>[...el.querySelectorAll(sel)].filter(show);
    const one=arr=>arr.length===1?arr[0]:null;
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    const valid=()=>location.origin==='https://doc2-4.ntpc.gov.tw' && location.pathname==='/SPEED30/SUPERDESK/SUPERDESK/Editor' &&
      (a.accepted || Date.now()-a.start<180000);
    const stop=message=>({stop:message});
    if(!valid())return stop('原函連線已變更。');
    if(phase==='preview' && a.fresh && !win.GW_NTPC_PEEK){
      const guard=win.GW_NTPC_PEEK={key:a.key,changed:false};
      const events=['pointerdown','keydown','input','change'];
      // 僅提示這次自動開啟的唯讀原函，無須點擊，不影響讀取與送件。
      if(!a.consult || a.reviewRole){
        const banner=doc.createElement('div');
        banner.id='gw-reading-banner';
        banner.setAttribute('role','status');
        banner.style.cssText='position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:2147483647;pointer-events:none;box-sizing:border-box;width:max-content;max-width:94vw;border:1px solid #68d5bd;border-radius:14px;padding:12px 23px;background:#073f3b;color:white;box-shadow:0 5px 22px #001e2940;font:600 18px/1.5 "Microsoft JhengHei",sans-serif;text-align:center;';
        const label=a.reviewRole?'正在讀取承辦與會辦意見':'正在讀取主管批示、承辦及會辦意見';
        const count=a.progress?'　'+a.progress.position+' / '+a.progress.total:'';
        banner.textContent='公文小幫手　'+label+count;
        const hint=doc.createElement('div');
        hint.style.cssText='color:#bcf5e4;font-size:15px;font-weight:500';
        hint.textContent='讀完會自動關閉這個視窗，不用操作。';
        banner.append(hint);
        (doc.body || doc.documentElement).append(banner);
        guard.removeBanner=()=>banner.remove();
      }
      const touch=e=>{if(e.isTrusted){guard.changed=true;guard.removeBanner?.();}};
      events.forEach(name=>doc.addEventListener(name,touch,true));
      guard.end=()=>{
        guard.removeBanner?.();
        events.forEach(name=>doc.removeEventListener(name,touch,true));
        if(win.GW_NTPC_PEEK===guard)delete win.GW_NTPC_PEEK;
      };
      setTimeout(guard.end,30000);
    }
    const findHeading=()=>one([...doc.querySelectorAll('div.noselect.desktop-title')]);
    const heading=findHeading();
    const source=one([...doc.querySelectorAll('.ContentEditor')]);
    const sameNumber=()=>{
      const current=findHeading();
      return valid() && current?.isConnected && clean(text(current)).match(/公文文號:?(\d{10})(?!\d)/)?.[1]===a.no;
    };
    const same=()=>sameNumber() && !!doc.querySelector('.ContentEditor');
    const cleanFields=()=>![...doc.querySelectorAll('#flow-opinion-input,#unit-opinion-input')].some(n=>
      n.matches('textarea,input[type=text]')?n.value.trim():text(n));
    const noFiles=()=>![...doc.querySelectorAll('input[type=file]')].some(n=>n.files.length);
    const cleanPage=()=>!all(doc,'input[type=password],dialog[open],.k-window,.k-dialog,.k-loading-mask,[aria-busy=true],[role=dialog]').length &&
      ![...doc.querySelectorAll('.k-overlay')].some(n=>n.getClientRects().length);
    const action=()=>one(all(doc,'ul.nav-list li.sg-btn > a,.aside-mod-content > .content-row-small > :is(a.k-button,button),.sg-btn > button')
      .filter(n=>clean(text(n))==='核判存查' && !n.closest('.ContentEditor,.comment-list,[disabled],.disabled,.k-disabled,[aria-disabled=true]') &&
        !n.matches('[download],[target],[formaction],button:not([type=button]),:disabled') &&
        /^(?:#|javascript:void\(0\);?)?$/i.test(n.getAttribute('href')||'')));
    // 原站 PIN 後的可見成功窗也會標 aria-hidden。讀取結果與關閉鍵分開。
    const success=/^(?:確認訊息)?核判存查(?:作業)?(?:成功|完成)(?:關閉)?$/;
    const rendered=n=>n.getClientRects().length && !n.closest('[hidden],[inert]') &&
      getComputedStyle(n).visibility==='visible';
    const boxes=()=>all(doc,'.k-window,.k-dialog,[role=dialog],[role=alertdialog]');
    const notices=()=>[...doc.querySelectorAll('.k-window,.k-dialog,.k-window-content,[role=dialog],[role=alertdialog],.k-notification,[role=alert],[role=status]')]
      .filter(n=>rendered(n) && success.test(clean(text(n)).replace(/[\uf071。!.,:、]+/g,'')));
    // SPEED 在「加簽處理中」上面疊出 PinCode。只辨識可見標籤及遮罩，不取得輸入值。
    const promptBox=box=>!!box && (all(box,'input[type=password]').length>0 ||
      all(box,'.modal-body,.k-window-title').some(n=>/PinCode|憑證密碼|PIN碼/i.test(clean(text(n)))));
    const receiptClose=()=>notices().flatMap(box=>[...box.querySelectorAll('button,a,[role=button],input[type=button]')])
      .find(b=>rendered(b) && clean(b.matches('input[type=button]')?b.value:text(b))==='關閉' &&
        !b.matches(':disabled,[download],[target],[ping],[form],[formaction],button[type=submit],button[type=reset],[aria-disabled=true]') &&
        !(b.tagName==='BUTTON' && b.form && b.type==='submit') &&
        /^(?:#|javascript:(?:void\(0\))?;?)?$/i.test((b.getAttribute('href')||'').trim()));
    // 讀取與收尾分開。無批示、原函沒載完或同案重畫都可收尾，不要求原 DOM 節點仍存在。
    if(phase==='release' || phase==='releaseCheck'){
      const guard=win.GW_NTPC_PEEK;
      if(guard?.key===a.key)guard.removeBanner?.();
      // 已由相同 opener 建立且綁定這次文件，但 SPEED 連抬頭與本文都沒載出。
      const blank=!doc.querySelector('div.noselect.desktop-title,.ContentEditor') && !guard?.identified;
      if(!a.fresh || !guard || guard.key!==a.key || guard.changed || win.GW_ARCHIVE_ACTIVE ||
         (!sameNumber() && !blank) || !cleanFields() || !noFiles() ||
         all(doc,'input[type=password],dialog[open],.k-window,.k-dialog,[role=dialog],[role=alertdialog]').length)
        return false;
      if(!cleanPage() && !a.settled)return 'wait';
      if(phase==='releaseCheck')return guard.closing===true;
      guard.closing=true;
      window.close();
      return true;
    }
    if(phase==='identify')return {same:!!same(),missing:!win.GongwenParser?.joinParagraphs ||
      !win.GW_SPEED_READER?.read};
    // 加簽後 SPEED 可先清掉抬頭和本文，留下成功窗。只在已送出的同一份文件收尾。
    let prior=win.GW_ARCHIVE_ACTIVE;
    // 僅在歸檔註記已確定後讀取結果。若分頁重新載入，只接回相同文號的成功窗。
    if(phase==='result' && !prior && sameNumber()){
      prior=win.GW_ARCHIVE_ACTIVE={key:a.key,sent:true};
      prior.end=()=>{if(win.GW_ARCHIVE_ACTIVE===prior)delete win.GW_ARCHIVE_ACTIVE;};
    }
    const receiptPhase=['result','close','watchReceipt'].includes(phase);
    const linked=()=>{
      if(prior?.key!==a.key || !valid())return false;
      if(!receiptPhase || !prior.sent)return sameNumber();
      const titles=[...doc.querySelectorAll('div.noselect.desktop-title')];
      return !titles.length || (titles.length===1 && (!/\d{10}/.test(clean(text(titles[0]))) ||
        clean(text(titles[0])).match(/公文文號:?(\d{10})(?!\d)/)?.[1]===a.no));
    };
    if(!sameNumber() && !(receiptPhase && linked()))return heading && /\d{10}/.test(text(heading))?stop('原函文號不符。'):null;
    if(phase==='preview' && a.fresh && win.GW_NTPC_PEEK?.key===a.key)win.GW_NTPC_PEEK.identified=true;
    if(phase==='preview' && a.yieldToArchive)return null;
    if(!source && !['result','close','feedback'].includes(phase))return null;
    // 進度直接顯示在原函，不必切回被擋住的清單。不接收點擊、不放入公文內容。
    const hint=(message,stopped=false)=>{
      let h=win.GW_ARCHIVE_HINT;
      if(h?.key!==a.key){
        if(phase!=='editor' && (phase!=='feedback' || h))return;
        h?.node.remove();
        const node=doc.createElement('div');
        node.setAttribute('role','status');
        node.style.cssText='position:fixed;bottom:16px;left:50%;transform:translateX(-50%);max-width:65vw;z-index:2147483646;pointer-events:none;color:white;padding:10px 16px;border-radius:8px;font:600 16px/1.5 "Microsoft JhengHei",sans-serif';
        doc.body.append(node);
        h=win.GW_ARCHIVE_HINT={node,key:a.key};
      }
      clearTimeout(h.timer);
      const remove=()=>{h.node.remove();if(win.GW_ARCHIVE_HINT===h)delete win.GW_ARCHIVE_HINT;};
      if(!message)return remove();
      h.node.style.background=stopped?'#92400e':'#115e59';
      const content='小幫手判存 · '+message;
      if(h.node.textContent!==content)h.node.textContent=content;
      h.timer=setTimeout(remove,stopped?60000:30000);
    };
    if(phase==='feedback'){hint(a.message,true);return;}
    const waiting=message=>{
      if(phase==='editor')hint(message);
      return {waiting:message};
    };
    if(phase==='watchReceipt'){
      if(!linked() || !prior.sent || prior.watcher || notices().length)return;
      // 原站或使用者可能在下一次輪詢前就關窗。只記錄成功，不操作憑證或按鍵。
      prior.watcher=new MutationObserver(()=>{
        if(!notices().length || !linked() || win.GW_ARCHIVE_ACTIVE!==prior)return;
        prior.received=true;
        prior.watcher.disconnect();
        win.chrome.runtime.sendMessage({type:'GWA_RECEIPT',key:a.key}).catch(()=>{});
      });
      prior.watcher.observe(doc.body,{childList:true,subtree:true,characterData:true,
        attributes:true,attributeFilter:['class','style','hidden','aria-hidden']});
      return;
    }
    if(phase==='result'){
      if(!linked() || !prior.sent)return stop('原頁已變更，請核對歷程。');
      if(!prior.awaiting){
        prior.awaiting=true;
        clearTimeout(prior.timer);
        prior.timer=setTimeout(prior.end,180000);
      }
      if(prior.received || notices().length){
        prior.received=true;
        return {message:'核判存查作業成功',afterConfirm:true};
      }
      const visible=boxes();
      if(visible.some(promptBox) || all(doc,'input[type=password]').length)return {pending:'credential'};
      if(visible.some(n=>/加簽處理中/.test(clean(text(n)))))return {pending:'signing'};
      return visible.length?{pending:'dialog'}:null;
    }
    if(phase==='close'){
      if(!linked() || !prior.received || prior.closing)return;
      prior.closing=true;
      for(let i=0;i<30 && linked() && notices().length;i++){
        const close=receiptClose();
        if(close){close.click();break;}
        await wait(100);
      }
      if(a.fresh)setTimeout(()=>{
        if(linked() && !notices().length && !prior.changed && !all(doc,'input[type=file]').some(n=>n.files.length) &&
          cleanFields())window.close();
      },750);
      return true;
    }
    const preview=phase==='preview', consult=preview && a.consult===true, manager=consult && !!a.reviewRole;
    if(preview && (doc.readyState==='loading' || all(doc,'.k-loading-mask,[aria-busy=true]').length))return {loading:true,waiting:'正在載入原函'};
    if(!cleanPage() || !show(heading) || !show(source))return waiting('請先查看 SPEED 是否仍在載入或有提示。');
    if(!preview && !a.resumeDoc && !action())return waiting('已開同案，未辨識到可用的「核判存查」按鈕。');
    if(preview && !manager && !cleanFields())return stop('原頁有意見，請先核對。');
    if(phase==='prepare' || phase==='attach'){
      if(!!a.resumeDoc!==(phase==='attach'))return stop('歸檔註記接續方式已變更。');
      if(!prior && sameNumber()){
        prior=win.GW_ARCHIVE_ACTIVE={key:a.key};
        prior.end=()=>{if(win.GW_ARCHIVE_ACTIVE===prior)delete win.GW_ARCHIVE_ACTIVE;};
        prior.timer=setTimeout(prior.end,180000);
      }
      if(!linked() || prior.sent || notices().length)return stop('核判前原案已變動。');
      hint('');
      prior.sent=true;
      if(phase==='prepare')action().click();
      return {ok:true};
    }
    if((!preview && phase!=='editor') || prior?.sent)return stop('已操作過這份原函。');
    if(preview && a.fresh){
      const guard=win.GW_NTPC_PEEK;
      if(!guard || guard.key!==a.key || guard.changed)return stop('原函已有人操作，保留原頁。');
    }
    const letter=win.GW_SPEED_READER?.read(doc);
    if(letter?.blocked)return stop('原函有限閱標記或多份內容，請回原頁核對。');
    // 收文號已在抬頭核對。原站的清單、原函和歸檔註記可各自縮寫主旨。
    const read={key:a.key,changed:false};
    const changed=e=>{
      if(!e.isTrusted)return;
      if(read.sent && promptBox(e.target?.closest?.('.k-window,.k-dialog,[role=dialog],[role=alertdialog]')))return;
      read.changed=true;
    };
    const watch=['input','change','pointerdown','keydown'];
    const clear=()=>watch.forEach(name=>doc.removeEventListener(name,changed,true));
    // 正式判存只使用同案原函與原站入口。預覽的分頁、筆數、文字均不參與判存。
    if(!preview){
      watch.forEach(name=>doc.addEventListener(name,changed,true));
      win.GW_ARCHIVE_ACTIVE=read;
      read.end=()=>{clear();read.watcher?.disconnect();if(win.GW_ARCHIVE_ACTIVE===read)delete win.GW_ARCHIVE_ACTIVE;};
      read.timer=setTimeout(read.end,180000);
      return {subject:a.subject,method:'存查'};
    }
    // 以下只有清單唯讀預覽會執行。
    const findPanel=()=>one(all(doc,'.aside-mod.comment-list.active').filter(p=>p.querySelector(':scope > .aside-mod-content > .comment-list-group')));
    const panel=findPanel();
    if(!panel)return waiting('尚未讀到原函右側的簽核意見。');
    const filterTags=p=>all(p,':scope > .aside-mod-content > .comment-filter > .tag');
    const filters=filterTags(panel);
    const label=consult?'會辦':'核判';
    const target=one(filters.filter(n=>clean(text(n))===label));
    const list=()=>one(all(panel,':scope > .aside-mod-content > .comment-list-group'));
    const kind=n=>[...n.classList].find(s=>/^comment-type-\d+$/.test(s));
    const safeTag=n=>n && kind(n) && n.matches('a,button[type=button],div,span') && !n.matches('[target],[download]') &&
      /^(?:#|javascript:void\(0\);?)?$/i.test(n.getAttribute('href')||'');
    if(!manager && (!list() || !safeTag(target)))return waiting('等候'+label+'篩選。');
    const tags=filters.filter(n=>safeTag(n) && (n===target || clean(text(n))==='承辦' || consult && clean(text(n))==='核判'));
    const owner=one(tags.filter(n=>clean(text(n))==='承辦'));
    if(manager && !owner && !target)return waiting('等候承辦及會辦意見。');
    const included=new Set(tags.map(kind));
    const rowList=()=>list()?all(list(),':scope > li.comment-list-item').filter(row=>included.has(kind(row))):[];
    const active=n=>n.matches('.selected,.active,.on,[aria-selected=true],[aria-pressed=true]');
    const highlighted=()=>one(tags.filter(active));
    const selected=()=>highlighted() ||
      one(tags.filter(n=>rowList().length && rowList().every(v=>kind(v)===kind(n))));
    const home=selected();
    // 既有原函若停在會辦，直接轉入必要分頁，讀完留在核判，不再切回會辦。
    const otherActive=filters.some(n=>clean(text(n))==='會辦' && n.matches('.selected,.active,.on,[aria-selected=true],[aria-pressed=true]'));
    if(!home && !a.fresh && !otherActive)return waiting('無法辨識目前顯示的簽核意見類別。');
    watch.forEach(name=>doc.addEventListener(name,changed,true));
    // 讀右欄意見時，左側同文號的原函仍可能補載或重新排版。
    const good=()=>sameNumber() && !read.changed && cleanPage();
    const stampOf=rows=>JSON.stringify(rows.map(row=>[kind(row),clean(row.textContent)]));
    async function choose(tag){
      if(!good())return false;
      const original=stampOf(rowList()),changing=selected()!==tag;
      if(changing)tag.click();
      let prev,stable=0;
      for(let i=0;i<30;i++){
        await wait(85);
        if(!sameNumber() || read.changed)return false;
        const rows=rowList(),stamp=stampOf(rows);
        // 原站先切換標籤才更新內容，只接受本次標籤對應的列。
        const current=highlighted(),aligned=current?current===tag:selected()===tag;
        const switched=changing && stamp!==original && !current && rows.length && !selected();
        const ready=list() && good() && (aligned || switched) &&
          (!changing || !rows.length || original!==stamp || rows.every(n=>kind(n)===kind(tag)));
        stable=ready?(stamp===prev?stable+1:1):0;
        if(stable>=(rows.length?3:5)){
          if(tag===target){
            const replies=rows.filter(n=>kind(n)===kind(tag));
            if(!replies.length || consult && stable<5)continue;
            // 部分關卡可能沒有留言，等候載入後仍要列出其他有文字的意見。
            if(i<24 && replies.some(n=>!text(n.querySelector(':scope > .commtent-list-item-body'))))continue;
          }
          return true;
        }
        prev=stamp;
      }
      return false;
    }
    // 職稱與姓名共用同一欄，清單和暫存僅取職稱。無法辨認時保留原本的主管批示。
    function titleOf(row){
      const info=row.querySelector(':scope > .commtent-list-item-head .comment-info');
      const role=clean(text(info?.querySelector(':scope > .author'))).split(/[-－–—]/)[0];
      if(/^(?:代理|代)?校長$/.test(role))return '校長';
      if(role.includes('主任')){
        const unit=clean(text(info?.querySelector(':scope > .dep')));
        return role==='主任' && /^[\u3400-\u9fff]+[處室]$/.test(unit)?unit.slice(0,-1)+role:role;
      }
      return '';
    }
    // 依原頁順序逐筆呈現，包含同處室的補充意見，不合併相同意見。
    function noteRows(tag,rows=rowList(),fromVisibleTab=false){
      const lines=[];
      for(const row of rows){
        if(!fromVisibleTab && kind(row)!==kind(tag))continue;
        const body=one(all(row,':scope > .commtent-list-item-body'));
        if(!body || body.querySelector('input,textarea,select,[contenteditable=true]'))continue;
        const title=consult?'':titleOf(row);
        const unit=!title && (consult || clean(text(tag))!=='核判')?text(row.querySelector(':scope > .commtent-list-item-head .comment-info > .dep')):'';
        const more=body.lastElementChild;
        let content=text(body);
        if(more?.matches('a,span[role=button]') && /^(?:\.{3}|…)?顯示全部$/.test(clean(text(more))) &&
           content.endsWith(text(more)))content=content.slice(0,-text(more).length).trim()+(manager?'…':'');
        if(content)lines.push({title,content:(unit?'【'+unit+'】':'')+content});
      }
      return lines;
    }
    const displayNotes=(tag,rows)=>noteRows(tag,rows).map(r=>r.content).join('\n');
    const openMore=n=>n?.matches('a,span[role=button]') && !n.matches('[target],[download]') &&
      /^(?:#|javascript:void\(0\);?|javascript:;?)?$/i.test(n.getAttribute('href')||'') &&
      /^(?:\.{3}|…)?顯示全部$/.test(clean(text(n)));
    // 主管清單和待歸清單共用右側的意見篩選，不操作工具列的會辦動作。
    const liveTag=(p,name)=>one(filterTags(p).filter(n=>safeTag(n) && clean(text(n))===name));
    async function readGroup(name){
      let clicked=0,prev='',stable=0,value='';
      const expanded=new WeakSet();
      for(let i=0;i<30;i++){
        if(i)await wait(85);
        if(read.changed || !sameNumber())break;
        const p=findPanel(),tag=p && liveTag(p,name);
        if(!manager && !tag)break;
        if(!tag || !cleanPage()){stable=0;continue;}
        const rows=all(p,':scope > .aside-mod-content > .comment-list-group > li.comment-list-item');
        const replies=rows.filter(row=>kind(row)===kind(tag));
        if(!active(tag) && !replies.length){
          if(!clicked || (!manager && clicked===1 && filterTags(p).some(n=>active(n) && clean(text(n))==='核判'))){
            clicked++;tag.click();
          }
          stable=0;continue;
        }
        // 換標籤後，舊列與暫時的空白都不能當作這一頁的結果。
        if(!replies.length && rows.length){stable=0;continue;}
        if(a.fresh)for(const row of replies){
          const link=row.querySelector(':scope > .commtent-list-item-body > :last-child');
          if(openMore(link) && show(link) && !expanded.has(link)){
            expanded.add(link);link.click();
          }
        }
        const next=displayNotes(tag,replies);
        if(next)value=next;
        const stamp=stampOf(replies);
        stable=stamp===prev?stable+1:1;
        prev=stamp;
        if(next && stable>=5 && replies.every(row=>text(row.querySelector(':scope > .commtent-list-item-body'))))break;
        if(!next && !value && !rows.length && active(tag) && stable>=(manager?17:6))return {empty:true};
      }
      return {value};
    }
    if(manager){
      const originalTab=clean(text(home));
      let handling,co;
      try{
        handling=await readGroup('承辦');
        co=await readGroup('會辦');
      }finally{
        if(!a.fresh && originalTab && !read.changed && sameNumber() && cleanPage()){
          const p=findPanel(),back=p && liveTag(p,originalTab);
          if(back && !active(back))back.click();
        }
        clear();
      }
      if(!sameNumber() || read.changed)return stop('原函已切換，請查看原頁。');
      if(!handling.value && !co.value && !(handling.empty && co.empty))return stop('未讀到承辦或會辦意見。');
      const section=(title,r)=>title+(r.value?'\n'+r.value:r.empty?'　目前無意見':'　未讀到');
      return {subject:a.subject,consultRead:!!co.value,note:section('承辦擬辦',handling)+'\n'+section('會辦意見',co)};
    }
    // 同一次讀承辦與主任意見，判存快選仍只用核判結果。
    const details={handling:'',co:''};
    async function readHandling(needDirector){
      const expanded=new WeakSet();
      let last=[],streak=0,clicks=0;
      // 只延長主任意見的補讀時間，已讀到時照常提早結束。
      const until=Date.now()+4000;
      for(let i=0;sameNumber() && !read.changed;i++){
        if(i){
          const remaining=until-Date.now();
          if(remaining<=0)break;
          await wait(Math.min(85,remaining));
        }
        const p=findPanel();
        const tab=p && one(filterTags(p).filter(n=>safeTag(n) && clean(text(n))==='承辦'));
        if(!tab || !cleanPage())continue;
        if(!active(tab)){
          // 右欄可能先於原函出現。SPEED 補載時若切回核判，在同一個四秒內補點一次。
          if(clicks===0 || (clicks===1 && filterTags(p).some(n=>active(n) && clean(text(n))==='核判'))){
            if(doc.readyState!=='complete' || !text(doc.querySelector('.ContentEditor')))continue;
            tab.click();
            clicks++;
          }
          continue;
        }
        // SPEED 可在「承辦」顯示其他類型的留言，直接從當下可見的列認主任職稱。
        const rows=all(p,':scope > .aside-mod-content > .comment-list-group > li.comment-list-item')
          .filter(row=>kind(row)===kind(tab) || titleOf(row).includes('主任'));
        if(a.fresh)for(const row of rows){
          const link=row.querySelector(':scope > .commtent-list-item-body > :last-child');
          if(openMore(link) && show(link) && !expanded.has(link)){
            expanded.add(link);
            link.click();
          }
        }
        const allNotes=noteRows(tab,rows,true);
        const notes=allNotes.filter(r=>r.title.includes('主任'));
        const handling=allNotes.filter(r=>!r.title).map(r=>r.content).join('\n');
        if((needDirector && notes.length) || (!needDirector && handling)){
          streak=handling===details.handling && JSON.stringify(notes)===JSON.stringify(last)?streak+1:1;
          last=notes;
          if(handling)details.handling=handling;
          if(streak>=3)return last;
        }else if(handling)details.handling=handling;
        if(!needDirector && !rows.length && i>=6)break;
      }
      return last;
    }
    let note='',decision;
    try{
      if(await choose(target)){
        const rows=noteRows(target);
        note=rows.map(r=>r.content).join('\n');
        if(!consult && rows.length){
          const principal=rows.filter(r=>r.title==='校長');
          if(principal.length){
            note=principal.map(r=>r.content).join('\n');
            const prior=rows.filter(r=>r.title!=='校長').map(r=>r.title?r:{...r,title:'主管'});
            decision={label:'校長決行',prior};
          }else if(rows[0].title && rows.every(r=>r.title===rows[0].title)){
            decision={label:rows[0].title+'決行',prior:[]};
          }
          const needDirector=principal.length && !decision.prior.some(row=>row.title.includes('主任'));
          try{
            const prior=await readHandling(needDirector);
            if(needDirector)decision.prior.push(...prior);
          }catch{ /* 保留已取得的核判 */ }
          try{details.co=(await readGroup('會辦')).value||'';}catch{ /* 補讀不影響判存 */ }
        }
      }
      if(!note)return stop('未讀到'+label+'意見，請查看原函。');
    }finally{
      // 已讀到的意見與切回原分頁的版面無關。只在沿用原有視窗時還原。
      if(!a.fresh && home && good() && selected()!==home && show(home))home.click();
      clear();
    }
    if(!sameNumber() || read.changed)return stop('原函已切換，請查看原頁。');
    return {subject:a.subject,note,...(decision?{decision}:{}),...(!consult?{details}:{})};
  }

  // 依歸檔註記頁的直屬表格列辨識。分類可由使用者選定，案次與保存年限只沿用表單。
  function form(phase,a,expected){
    const clean=s=>String(s||'').normalize('NFKC').replace(/[\s\u200b\ufeff]/g,'');
    const text=n=>clean(n?.innerText??n?.textContent);
    const one=nodes=>nodes.length===1?nodes[0]:null;
    const show=n=>n.getClientRects().length && getComputedStyle(n).visibility==='visible' &&
      !n.closest('[hidden],[inert],[aria-hidden=true]');
    const shown=(parent,sel)=>[...parent.querySelectorAll(sel)].filter(show);
    if(location.origin!=='https://doc2-4.ntpc.gov.tw' || !/^\/NTPC_SOD20\/[a-z0-9_/]+\.aspx$/i.test(location.pathname) ||
       (!a.accepted && (Date.now()-a.start>=180000)) || shown(document,'input[type=password],dialog[open],.k-loading-mask,[aria-busy=true]').length)return null;
    const data={};
    for(const tr of shown(document,'table tr')){
      const cells=[...tr.cells].filter(show);
      if(cells.length<2)continue;
      const key=text(cells[0]).replace(/[:*]/g,'');
      if(!['公文文號','主旨','分類號','案次號','保存年限','併同歸檔紙本類型'].includes(key))continue;
      if(data[key])return null;
      data[key]=cells[1];
    }
    const no=data['公文文號'];
    if(!no || !data['分類號'] || !data['案次號'] || !data['保存年限'])return null;
    if(text(no)!==a.no)return {stop:'歸檔註記文號不符。'};
    if(data['併同歸檔紙本類型']?.querySelector('input:checked'))return {stop:'本案含紙本，請核對歸檔註記。'};
    const select=key=>one(shown(data[key],'select'));
    const value=key=>{
      const inputs=shown(data[key],'input[type=text],input:not([type]),input[type=number]');
      if(inputs.length)return clean(one(inputs)?.value);
      const list=select(key);
      return list?code(one([...list.selectedOptions])):text(data[key]);
    };
    const cls=select('分類號'), seq=select('案次號');
    const code=o=>clean(o?.textContent).split(/[-－、：:]/)[0];
    const classification=value('分類號'),caseNo=value('案次號'),retention=value('保存年限');
    if(!cls || !seq)return null;
    const nativeForm=/^\/NTPC_SOD20\/ODCM\/ODCMSETFILLDATA_1\.aspx$/i.test(location.pathname);
    // 從已核對的歸檔註記讀分類選單。只取顯示的分類代碼與名稱，不保留 option.value、案次或表單內容。
    let catalog;
    if(nativeForm && (phase==='inspect' || phase==='choose')){
      catalog=[];
      for(const o of cls.options){
        if(o.disabled || o.closest('optgroup:disabled'))continue;
        const m=(o.textContent||'').normalize('NFKC').trim().match(/^([a-z0-9_.]{1,30})\s*[-－、：:]\s*(.{1,100})$/i);
        if(m)catalog.push({cls:m[1],name:m[2].trim()});
      }
    }
    if(phase==='inspect'){
      if(!nativeForm)return null;
      return {same:true,classification,caseNo,retention,catalog};
    }
    if(a.resumeDoc && !nativeForm)return {stop:'原歸檔註記已不在本頁，未送出。'};
    if(phase==='choose' && !a.cls && !classification && !code(cls.selectedOptions[0]))
      return {stop:'原站沒有預設分類。請保留歸檔註記，從單筆判存選擇分類後接續。尚未按確定。',unsubmitted:true,catalog};
    if(phase==='choose' && a.cls && (classification!==a.cls)){
      const target=one([...cls.options].filter(o=>code(o)===a.cls && !o.disabled));
      if(!target || cls.disabled)return {stop:'找不到指定分類，請在歸檔註記核對。',catalog};
      cls.selectedIndex=target.index;
      cls.dispatchEvent(new Event('change',{bubbles:true}));
      return {changed:true,catalog};
    }
    const ok=one(shown(document,'button,input[type=submit],input[type=button]').filter(b=>
      clean(b.tagName==='INPUT'?b.value:b.textContent)==='確定' && !b.matches(':disabled,[aria-disabled=true]')));
    if(!ok || !classification || (a.cls && a.cls!==classification) || !caseNo || !retention)return null;
    const record={classification,caseNo,retention,subject:a.subject,defaultsVerified:true,enabled:true};
    if(phase!=='confirm')return catalog?{...record,catalog}:record;
    if(!expected || Object.keys(record).some(k=>record[k]!==expected[k]))return {stop:'確定前歸檔內容已改變。'};
    // 同頁回應用 once。整頁回傳會換掉 window.alert，由原函持有一次性的子視窗參照。
    const at=Date.now(),until=at+60000;
    const slot=Symbol.for('gw.ntpc.archive.notice');
    let owner,ticket;
    const clear=()=>{if(ticket && owner[slot]===ticket)delete owner[slot];};
    if(nativeForm && a.notice && window===window.top)try{
      const op=window.opener;
      if(op && op.location.origin===location.origin && op.location.pathname==='/SPEED30/SUPERDESK/SUPERDESK/Editor'){
        owner=op.document;
        const heading=one([...owner.querySelectorAll('div.noselect.desktop-title')]);
        if(text(heading).match(/公文文號:?(\d{10})(?!\d)/)?.[1]===a.no){
          ticket={child:window,heading,no:a.no,at,until,postback:false};
          owner[slot]=ticket;
          op.setTimeout(clear,until-at);
        }
      }
    }catch{clear();}
    const original=window.alert;
    const once=function(message){
      restore();
      if(typeof message==='string' && /^\s*存檔作業完成[。!！]?\s*$/.test(message) &&
         no.isConnected && text(no)===a.no && Date.now()<until)return;
      return original.apply(this,arguments);
    };
    function leaving(){
      if(ticket && owner[slot]===ticket)ticket.postback=true;
      if(window.alert===once)window.alert=original;
    }
    function restore(){
      clear();
      window.removeEventListener('pagehide',leaving);
      for(const event of ['keydown','pointerdown'])window.removeEventListener(event,restore,true);
      if(window.alert===once)window.alert=original;
    }
    window.addEventListener('pagehide',leaving,{once:true});
    for(const event of ['keydown','pointerdown'])window.addEventListener(event,restore,true);
    window.alert=once;
    try{ok.click();}catch(e){restore();throw e;}
    setTimeout(restore,until-at);
    return {ok:true};
  }

  function create(chrome){
    const {tabs,scripting}=chrome;
    async function cacheCatalog(result){
      if(!result?.catalog)return;
      const raw=result.catalog;
      delete result.catalog;
      try{
        const ed=root.GW_EDITION, local=chrome.storage?.local;
        const list=ed.archiveCatalog(raw).map(([cls,name])=>({cls,name}));
        if(!local || !list.length)return;
        const old=(await local.get(ed.catalogKey))[ed.catalogKey];
        if(JSON.stringify(list)!==JSON.stringify(old))await local.set({[ed.catalogKey]:list});
      }catch{ /* 分類快取失敗不影響本次核對。 */ }
    }
    const editor='https://doc2-4.ntpc.gov.tw/SPEED30/SUPERDESK/SUPERDESK/Editor';
    const isEditor=u=>u===editor || u?.startsWith(editor+'?') || u===editor+'#';
    const isForm=u=>/^https:\/\/doc2-4\.ntpc\.gov\.tw\/NTPC_SOD20\/[a-z0-9_/]+\.aspx(?:\?|#|$)/i.test(u||'');
    const pause=ms=>new Promise(r=>setTimeout(r,ms));
    const refused=message=>({ok:false,message});
    const stop=message=>({stop:message});
    // 只在本次提交到等候回條期間，讓新文件能在第一段原站 script 前辨識存檔提示。
    // 若瀏覽器不支援，沿用同頁處理，保留原站提示，絕不重按確定。
    async function watchNotice(){
      if(!scripting?.registerContentScripts || !scripting.unregisterContentScripts)return;
      const path='https://doc2-4.ntpc.gov.tw/NTPC_SOD20/ODCM/ODCMSETFILLDATA_1.aspx';
      const id='gw-ntpc-archive-notice';
      try{
        const previous=await scripting.getRegisteredContentScripts({ids:[id]});
        if(previous.length)await scripting.unregisterContentScripts({ids:[id]});
        await scripting.registerContentScripts([{id,matches:[path,path+'?*'],js:['ntpc-archive-notice.js'],
          runAt:'document_start',world:'MAIN',allFrames:false,persistAcrossSessions:false}]);
        let timer;
        const release=()=>{
          if(!timer)return;
          clearTimeout(timer);timer=null;
          return scripting.unregisterContentScripts({ids:[id]}).catch(()=>{});
        };
        timer=setTimeout(release,65000);
        return release;
      }catch{return;}
    }
    let current,peeking;
    // SPEED 關窗會使待歸清單整份重載。先交接批示再關窗，新文件不可重開同案。
    // 只有成功的預覽可跨背景休眠、FUNC 內頁替換。文號和主旨必須相符，
    // 不保留勾選、表單識別碼或操作。正式判存另讀原函。
    const decisions=new Map();
    const previewLifetime=root.GW_NTPC_ARCHIVE.previewLifetime, sessionStore=chrome.storage?.session;
    const peekKey=(s,m)=>s.tab.id+'/'+(m.reviewRole?m.reviewRole+'/':m.consult===true?'consult/':'')+m.docNo;
    const scope=m=>m.consult===true?{consult:true,...(m.reviewRole?{reviewRole:m.reviewRole}:{})}:{};
    function remember(key,subject,result,time=Date.now()){
      const old=decisions.get(key);
      const failures=result.ok?0:1+(old?.subject===subject && time-old.time<180000?old.failures:0);
      const record={subject,result,time,failures,expires:time+(result.ok?previewLifetime:failures===1?5000:15000)};
      decisions.set(key,record);
      setTimeout(()=>{if(decisions.get(key)===record)decisions.delete(key);},Math.max(180000,record.expires-Date.now()));
      return record;
    }
    async function restoreSession(s){
      if(!sessionStore || s.tab.incognito)return;
      const name=cacheKey(s.tab.id);
      try{
        const rows=(await sessionStore.get(name))[name];
        if(!Array.isArray(rows))return;
        for(const r of rows.slice(-200)){
          if(!r?.consult && !r?.details)continue; // 舊版快取只有批示，更新後補讀一次
          if(!/^\d{10}$/.test(r?.docNo) || typeof r.subject!=='string' || !r.subject.trim() ||
             typeof r.note!=='string' || !r.note.trim() ||
             !Number.isSafeInteger(r.time) || Date.now()-r.time>=previewLifetime)continue;
          const key=peekKey(s,r);
          if(!decisions.has(key))remember(key,r.subject,{ok:true,docNo:r.docNo,subject:r.subject,note:r.note,decision:r.decision,details:r.details,...scope(r)},r.time);
        }
      }catch{ /* 仍可沿用背景記憶體和原清單。 */ }
    }
    async function saveSession(s){
      if(!sessionStore || s.tab.incognito)return;
      const rows=[];
      for(const [key,{time,result,expires}] of decisions){
        if(!key.startsWith(s.tab.id+'/') || !result.ok || expires<=Date.now())continue;
        const {docNo,subject,note,decision}=result;
        rows.push({docNo,subject,note,...(decision?{decision,directorsRead:true}:{}),...(result.details?{details:result.details}:{}),time,...scope(result)});
      }
      try{
        await sessionStore.set({[cacheKey(s.tab.id)]:rows.sort((a,b)=>a.time-b.time).slice(-200)});
      }catch{ /* 暫存失敗不影響這次預覽，也不改寫本機長期設定。 */ }
    }
    const listEditors=async s=>(await tabs.query({url:['https://doc2-4.ntpc.gov.tw/*']}))
      .filter(t=>!!t.incognito===!!s.tab.incognito && (isEditor(t.url)||isEditor(t.pendingUrl)));
    async function readers(target){
      await scripting.executeScript({target:{tabId:target.tabId,documentIds:[target.doc]},world:'ISOLATED',
        files:['parser.js','speed-reader.js','speed-receipt.js']});
    }
    // 查詢既有視窗時只比文號，不讀出其他公文內容；有不明分頁時不覆蓋。
    async function existing(s,a){
      const open=await listEditors(s), found=[];
      // 同案有多窗時，優先使用本清單開啟的最近一頁。
      open.sort((x,y)=>Number(y.openerTabId===s.tab.id)-Number(x.openerTabId===s.tab.id) ||
        (y.lastAccessed||0)-(x.lastAccessed||0));
      for(const t of open){
        if(t.frozen || t.discarded || t.status!=='complete' || t.pendingUrl)continue;
        const [r]=await scripting.executeScript({target:{tabId:t.id,frameIds:[0]},func:speed,
          world:'ISOLATED',args:['identify',{start:a.start,no:a.no}]}).catch(()=>[]);
        if(r?.documentId && r.result?.same)found.push({tabId:t.id,doc:r.documentId,fresh:false,missing:r.result.missing});
      }
      // 更新前已開啟的同案分頁可能失去原先的隔離環境。只補純讀取器，不重掛面板、寫入或重載原函。
      if(found[0]?.missing)await readers(found[0]);
      return {count:open.length,ids:new Set(open.map(t=>t.id)),target:found[0]||null};
    }
    // 僅查同站歸檔註記，綁定同案的文件識別碼。此處沒有送件操作。
    async function openedForm(s,a){
      const forms=(await tabs.query({url:['https://doc2-4.ntpc.gov.tw/NTPC_SOD20/ODCM/ODCMSETFILLDATA_1.aspx*']}))
        .filter(t=>!!t.incognito===!!s.tab.incognito && /^https:\/\/doc2-4\.ntpc\.gov\.tw\/NTPC_SOD20\/ODCM\/ODCMSETFILLDATA_1\.aspx(?:[?#]|$)/i.test(t.url||t.pendingUrl||''));
      if(!forms.length)return null;
      for(const t of forms){
        if(t.frozen || t.discarded || t.status!=='complete' || t.pendingUrl)return stop('歸檔註記尚未就緒。');
        const [r]=await scripting.executeScript({target:{tabId:t.id,frameIds:[0]},world:'ISOLATED',func:form,
          args:['inspect',a,null]}).catch(()=>[]);
        if(r?.result?.stop==='歸檔註記文號不符。')continue;
        if(!r?.documentId || r.frameId!==0 || !r.result?.same)return stop(r?.result?.stop||'未核對到同案歸檔註記，未重開。');
        await cacheCatalog(r.result);
        return {tabId:t.id,doc:r.documentId,classification:r.result.classification};
      }
      return null;
    }
    async function withForm(s,m,reply){
      if(!reply.ok)return reply;
      const f=await openedForm(s,{no:m.docNo,subject:m.subject,start:Date.now()});
      return f?.doc?{...reply,resumeDoc:f.doc}:reply;
    }
    function cached(m,s){
      const old=decisions.get(peekKey(s,m));
      if(!old || old.subject!==m.subject || Date.now()>=old.expires)return;
      const result={...old.result,expires:old.expires};
      if(old.reopen && old.frame===s.frameId && old.doc!==s.documentId && Date.now()-old.time<15000){
        result.reopen=old.reopen;
        delete old.reopen;
      }
      return result;
    }
    // 清單每次因原函關窗重畫時，一次交回已讀的批示。此路徑絕不開原函或開始判存。
    async function restore(m,s){
      if(!s.documentId || !Array.isArray(m.rows) || !m.rows.length ||
          !m.rows.every(r=>/^\d{10}$/.test(r?.docNo) && typeof r.subject==='string' && r.subject.trim()))
        return {ok:false};
      const rows=[];
      await restoreSession(s);
      const consult=m.consult===true;
      const forms=consult?[]:await tabs.query({url:['https://doc2-4.ntpc.gov.tw/NTPC_SOD20/ODCM/ODCMSETFILLDATA_1.aspx*']});
      const hasForm=forms.some(t=>/\/ODCMSETFILLDATA_1\.aspx(?:[?#]|$)/i.test(t.url||t.pendingUrl||''));
      for(const item of m.rows){
        if(peeking?.no===item.docNo)continue;
        const hit=cached({docNo:item.docNo,subject:item.subject,...scope(m)},s);
        if(hit)rows.push({docNo:item.docNo,subject:item.subject,...hit});
      }
      // 原站換掉清單文件時，交還同分頁、同案的進度，不交還操作權。
      const progress=!consult && current?.readProgress(s,m);
      return {ok:true,rows,hasForm,...(progress?{progress}:{})};
    }
    // 預覽沒有送件操作。限制的是本次唯讀腳本的等待時間，逾時仍須清理新開視窗。
    async function previewCall(target,phase,a,ms){
      let timer;
      try{
        const dest={tabId:target.tabId,...(target.doc?{documentIds:[target.doc]}:{frameIds:[0]})};
        const rows=await Promise.race([
          scripting.executeScript({target:dest,world:'ISOLATED',injectImmediately:true,func:speed,args:[phase,a]}),
          new Promise(resolve=>{timer=setTimeout(()=>resolve([]),ms);})
        ]);
        const r=rows?.[0];
        if(rows?.length!==1 || r?.frameId!==0 || !r.documentId || target.doc && target.doc!==r.documentId)return;
        target.doc=r.documentId;
        return r;
      }finally{clearTimeout(timer);}
    }
    async function closePreview(s,target,a){
      const owned=async()=>{
        const t=await tabs.get(target.tabId).catch(()=>null);
        return t && t.openerTabId===s.tab.id && !!t.incognito===!!s.tab.incognito && isEditor(t.url) &&
          !t.pendingUrl && !t.pinned && !t.discarded && !t.frozen && t.windowId===target.windowId;
      };
      // 先讓 SPEED 自行關窗及更新清單。視窗仍在時，重新檢查同份文件與使用者操作才由 Chrome 補關。
      for(let i=0;i<5;i++){
        if(!await owned())return;
        const r=await previewCall(target,'release',{...a,settled:i===4},1200).catch(()=>null);
        if(r?.result===false)return;
        if(r?.result===true)break;
        await pause(130);
      }
      if(!target.doc)return;
      for(let i=0;i<5;i++){
        if(!await owned())return;
        await pause(90);
      }
      for(let i=0;i<2;i++){
        if(!await owned())return;
        const r=await previewCall(target,'releaseCheck',{...a,settled:true},1200).catch(()=>null);
        if(r?.result!==true || !await owned())return;
        await tabs.remove(target.tabId).catch(()=>{});
        if(!await owned())return;
        await pause(240);
      }
    }
    async function peek(m,s){
      if(current?.busy() || !scripting?.executeScript || !tabs.onCreated ||
         !/^\d{10}$/.test(m.docNo) || typeof m.subject!=='string' || !m.subject.trim() ||
         ![m.version,m.key].every(v=>typeof v==='string' && /^[0-9a-f-]{36}$/.test(v)))return {ok:false,busy:true};
      const key=peekKey(s,m);
      if(!decisions.has(key)){
        await restoreSession(s);
        if(current?.busy())return {ok:false,busy:true};
      }
      if(peeking?.no===m.docNo)return {ok:false,busy:true};
      const old=cached(m,s);
      if(old)return old;
      if(peeking)return {ok:false,busy:true};
      const consult=m.consult===true;
      const a=peeking={no:m.docNo,subject:m.subject,start:Date.now(),key:m.key,progress:m.progress,consult,...scope(m)};
      // 遇到原站仍在載入，沿用本案的有效時間。沒有開窗或無回應時仍照常收尾。
      let budget=20000;
      const valid=()=>peeking===a && Date.now()-a.start<budget;
      let check,target,record,reason='原函未開啟，請檢查彈出視窗';
      const failed=message=>{reason=message;return refused(message);};
      const confirm=async(type='GWA_PEEK_CHECK')=>{
        if(!valid() || current?.busy())return false;
        check=await tabs.sendMessage(s.tab.id,{type,version:m.version,key:m.key,docNo:m.docNo,consult,...scope(m)},
          {documentId:s.documentId}).catch(()=>null);
        if(check?.ok || !target?.fresh || type!=='GWA_PEEK_CHECK')return check?.ok===true;
        for(let i=0;i<12 && valid();i++){
          check=await tabs.sendMessage(s.tab.id,{type:'GWA_PEEK_REBIND',previous:m.version,docNo:m.docNo,
            subject:m.subject,consult,...scope(m)},{frameId:s.frameId}).catch(()=>null);
          if(check?.ok)return true;
          await pause(180);
        }
        return false;
      };
      const children=new Set();
      const created=t=>{if((t.openerTabId==null || t.openerTabId===s.tab.id) && !!t.incognito===!!s.tab.incognito)children.add(t.id);};
      try{
        if(!await confirm())return refused('清單已變更');
        const prior=await existing(s,a);
        target=prior.target;
        if(!target){
          if(prior.count)return {...refused('其他原函使用中，回到清單後補讀'),deferred:true};
          tabs.onCreated.addListener(created);
          // 原站有時在開窗時就重畫清單。即使舊文件來不及回覆，也不能無限開窗。
          record=remember(key,m.subject,refused('本案已開啟，請從原函核對'));
          if(!await confirm('GWA_PEEK_OPEN'))return failed('未開啟原函');
        }
        while(valid()){
          if(!target){
            const open=await listEditors(s);
            if(!open.length && current?.busy() && Date.now()-a.start>500)return failed('已優先辦理判存');
            const own=open.filter(t=>children.has(t.id) && t.openerTabId===s.tab.id);
            if(own.length>1){
              target=(await existing(s,a)).target;
              if(!target){await pause(150);continue;}
              const child=own.find(t=>t.id===target.tabId);
              if(child && !child.pinned)Object.assign(target,{fresh:true,windowId:child.windowId});
            }
            const t=own.length===1?own[0]:null;
            // 已進 Editor 就開始監看。外部資源卡住時，不能等到 complete 才取得預覽視窗。
            if(t && isEditor(t.url) && !t.pendingUrl && !t.discarded && !t.frozen &&
               children.has(t.id) && t.openerTabId===s.tab.id && !t.pinned)target={tabId:t.id,windowId:t.windowId,fresh:true};
          }
          if(target){
            a.fresh=target.fresh;
            if(!await confirm()){
              // 使用者已按確認時，只接管剛開的唯讀視窗並收尾，不再切簽核分頁。
              if(a.fresh && !target.doc)await previewCall(target,'preview',{...a,yieldToArchive:true},1200);
              return failed(current?.busy()?'已優先辦理判存':'清單已變更');
            }
            const r=await previewCall(target,'preview',a,Math.max(1,Math.min(7500,budget-(Date.now()-a.start))));
            if(!r)return failed('原函讀取逾時或已換頁');
            const result=r.result;
            if(result?.loading)budget=180000;
            if(result?.stop)return failed(result.stop);
            reason=result?.waiting || (m.reviewRole?'未讀到承辦或會辦意見':consult?'未讀到會辦意見':'未讀到核判意見');
            if(result?.subject===a.subject && typeof result.note==='string' && result.note.trim()){
              if(!await confirm())return failed('清單已變更');
              const reply={ok:true,note:result.note,decision:result.decision,details:result.details,docNo:m.docNo,subject:a.subject,...scope(m)};
              record=remember(key,m.subject,reply);
              if(!m.reviewRole || result.consultRead)root.GW_NTPC_STATS?.bump(consult?'consultRead':'decisionRead',m.docNo);
              if(result.details?.co)root.GW_NTPC_STATS?.bump('consultRead',m.docNo);
              await saveSession(s);
              return {...reply,expires:record.expires};
            }
          }
          await pause(240);
        }
        return refused(reason);
      }catch{return failed('原函視窗或連線已變更');}
      finally{
        tabs.onCreated.removeListener(created);
        try{
          if(current?.busy() && record && !record.result.ok){
            decisions.delete(key);record=null;
          }
          if(record && !record.result.ok){
            // 逾時案件的冷卻時間從本次結束起算，避免關窗觸發清單重整後立刻又開同一件。
            record.result=refused(reason);
            record.time=Date.now();
            record.expires=record.time+(record.failures===1?5000:15000);
          }
          if(target?.fresh && children.has(target.tabId)){
            if(record && check?.reopen)Object.assign(record,{reopen:check.reopen,doc:s.documentId,frame:s.frameId});
            await closePreview(s,target,a);
            if(record && (await listEditors(s)).some(x=>x.id===target.tabId))delete record.reopen;
          }
        }catch{ /* 原頁已經改變或關閉，絕不另開同案。 */ }
        finally{peeking=null;}
      }
    }
    function session(m,s){
      const prefs=chrome.storage?.local;
      const memoryProfile=(async()=>{
        try{
          const profile=(await prefs.get('gwConfig'))?.gwConfig;
          const currentKey=root.GW_NTPC_ARCHIVE.memoryFor(profile);
          // 核對途中若改了職務，這次判存仍保留原選擇，但不把舊職務的偏好寫給新職務。
          return currentKey===m.profileKey?{key:currentKey,classRules:profile?.classRules,baseRules:profile?.baseRules}:null;
        }
        catch{return null;}
      })();
      const id=s.tab.id,frameId=s.frameId,job=m.job;
      const scope={version:m.version,alive:true,job,id,frameId};
      let pending,caseData,last,token,watched,engine,pauseTimer,stoppedAt,observer;
      const endpoint=async(type,values={})=>{
        const message={type,version:scope.version,job,...values};
        try{return await tabs.sendMessage(id,message,{frameId});}catch{return null;}
      };
      const report=state=>{
        if(observer && observer.version!==scope.version){
          const {documentId,version,job,docNo,subject}=observer;
          tabs.sendMessage(id,{type:'GWA_OBSERVE',version,job,docNo,subject,state:view(state,docNo)},
            {documentId}).catch(()=>{});
        }
        return endpoint('GWA_PROGRESS',{state});
      };
      const phaseInfo=message=>{
        if(scope.alive && last?.status==='running')return report(last={...engine.state(),message});
      };
      scope.state=()=>last;
      const single=m.items.length===1?m.items[0]:null;
      scope.same=(sender,row)=>single && sender.tab.id===id && row?.docNo===single.docNo && row.subject===single.subject;
      // 只顯示進度，不發給新頁框任何原工作識別碼、批示、分類或控制權。
      const view=(state,no)=>{
        const running=['running','paused'].includes(state.status);
        const label=state.status==='paused'?'判存暫停':running?'判存進度':'上次判存';
        const number=single?'末四碼 '+no.slice(-4):'已完成 '+state.done.length+'／'+m.items.length+' 件';
        return {status:running?'observing':'stopped',message:label+'（'+number+'）'+state.message};
      };
      scope.readProgress=(sender,request)=>{
        if(sender.tab.id!==id || request.version===scope.version || !request.version)return;
        const match=(request.rows||request.items)?.find?.(r=>m.items.some(x=>r?.docNo===x.docNo && r.subject===x.subject));
        if(!match)return;
        if(scope.busy()){
          observer={documentId:sender.documentId,version:request.version,job:request.job,docNo:match.docNo,subject:match.subject};
        }else if(!stoppedAt || last?.status!=='stopped' || Date.now()-stoppedAt>=180000)return;
        return view(last,match.docNo);
      };
      scope.receipt=(msg,sender)=>{
        const c=caseData;
        if(!scope.alive || !c?.confirming || sender.frameId!==0 || !isEditor(sender.url) ||
           sender.tab.id!==c.editor.tabId || msg.key!==c.a.key)return false;
        c.received=true;
        return true;
      };
      scope.removed=tabId=>{
        if(!caseData || !(caseData.editor ? caseData.editor.tabId===tabId : watched?.editors?.has(tabId)))return;
        caseData.editorGone=true;
        engine.editorClosed(caseData.waiting);
      };
      const source=async(item,type='GWA_ROW')=>(await endpoint(type,{
        docNo:item.docNo,subject:item.subject,method:item.method}))?.ok;
      const forget=()=>{
        if(!watched)return;
        tabs.onCreated.removeListener(watched.created);
        tabs.onUpdated.removeListener(watched.updated);
        watched=null;
      };
      function watch(opener,match,before){
        forget();
        const ids=new Set(),fresh=new Set(),editors=match===isEditor?new Set():null;
        const parent=t=>t.openerTabId===opener && !!t.incognito===!!s.tab.incognito;
        const created=t=>{
          if(!parent(t))return;
          ids.add(t.id);fresh.add(t.id);
          if(match(t.pendingUrl||t.url))editors?.add(t.id);
        };
        const updated=(tabId,change,t)=>{
          if(!parent(t) || !match(t.pendingUrl||change.url||t.url))return;
          if(change.status==='loading' || before && !before.has(tabId))ids.add(tabId);
          if(ids.has(tabId))editors?.add(tabId);
        };
        watched={created,updated,editors};
        tabs.onCreated.addListener(created);
        tabs.onUpdated.addListener(updated);
        return async()=>{
          // Chrome 有時在開窗事件之後才提供 opener。重查只接同一清單開出的新原函，
          // 仍須逐一核對來源、文號和主旨。未親見建立事件的視窗不代關。
          const found=(await tabs.query({url:['https://doc2-4.ntpc.gov.tw/*']})).filter(t=>
            (ids.has(t.id) || before && !before.has(t.id)) && parent(t) && match(t.url) && !t.frozen && !t.discarded);
          for(const t of found)editors?.add(t.id);
          if(found.length>1)found.sort((x,y)=>Number(fresh.has(y.id))-Number(fresh.has(x.id)) || (y.lastAccessed||0)-(x.lastAccessed||0));
          if(found.length && !found[0].pendingUrl && (editors || found[0].status==='complete'))
            return {tabId:found[0].id,fresh:fresh.has(found[0].id),loading:found[0].status!=='complete'};
        };
      }
      async function run(target,func,phase,ctx){
        if(!target || !ctx.valid())return;
        // 每次在目前分頁重新取得主文件，各步驟由原函或歸檔註記讀取文號。
        const t={tabId:target.tabId,frameIds:[0]};
        try{
          const result=await scripting.executeScript({target:t,func,
            world:phase==='confirm'?'MAIN':'ISOLATED',args:[phase,caseData.a,caseData.values||null]});
          const r=result?.[0];
          if(result?.length!==1 || r.frameId!==0 || !r.documentId)return;
          if(func===form && phase==='choose')await cacheCatalog(r.result);
          if(r.result && !r.result.changed)target.doc=r.documentId;
          return r.result;
        }catch{ return null; }
      }
      async function until(fn,ctx,ms=18000){
        const start=Date.now();
        while(ctx.valid() && Date.now()-start<ms){
          const result=await fn();
          if(result)return result;
          await pause(240);
        }
      }
      async function step(phase,item,ctx){
        if(!ctx.valid())return;
        const base={phase,verified:true,clear:true,docNo:item.docNo,source:job};
        if(phase==='list'){
          forget();
          const resumeDoc=m.items.find(x=>x.docNo===item.docNo)?.resumeDoc;
          caseData={a:{no:item.docNo,subject:item.subject,cls:item.classification||'',key:crypto.randomUUID(),start:ctx.startedAt,resumeDoc:resumeDoc||''}};
          // 已確認的工作優先。只等正在使用的預覽視窗釋放，不等其他件批示。
          const interrupted=!!peeking;
          if(interrupted){
            phaseInfo('正在結束本次預覽，接著判存。');
            while(peeking && ctx.valid())await pause(60);
            if(!ctx.valid())return;
          }
          if(!await source(item)){
            // 關窗可能換掉 FUNC。接回原工作，沒有第二次點擊或重送。
            if(!interrupted || !await until(async()=>{
              const r=await endpoint('GWA_BIND',{previous:scope.version,reuse:true});
              if(r?.ok && r.version){scope.version=r.version;return source(item);}
            },ctx,5000))return stop('待歸清單已變更，未找到本件文號。');
          }
          return {...base,role:item.role,subject:item.subject,method:item.method,version:scope.version,
            unique:true,enabled:true,eligible:true};
        }
        const c=caseData;
        if(phase==='editor'){
          phaseInfo('核對已有的 SPEED 原函視窗。');
          const prior=await existing(s,c.a);
          if(!ctx.valid())return;
          c.editor=prior.target;
          const opened=await openedForm(s,c.a);
          if(!ctx.valid())return;
          if(opened?.stop)return opened;
          if(c.a.resumeDoc){
            if(!prior.target || !opened)return stop('原函或歸檔註記已換頁，不重開、不送出。');
            if(!c.a.cls && !opened.classification)return stop('原站分類空白，請選擇分類再接續。');
            c.resume=opened;
          }else if(opened)return stop('已有歸檔註記。請重新進入待歸，從單件接續，未重按核判存查。');
          if(prior.target)pending=async()=>prior.target;
          else {
            pending=watch(id,isEditor,prior.ids);
            phaseInfo('正在開啟原函。若未開啟，請檢查彈出視窗。');
            if(!await source(item,'GWA_OPEN'))return stop('無法開啟同案原函。');
          }
          phaseInfo('等候同一清單開啟的 SPEED 原函，尚未按核判存查。');
          let reason='未連上新開的 SPEED 原函，請查看原站視窗。';
          const result=await until(async()=>{
            const target=await pending();
            if(!ctx.valid() || !target || target.stop)return target;
            if(c.editor && target.tabId!==c.editor.tabId)c.attached=null;
            c.editor=target;
            c.a.fresh=target.fresh;
            if(!prior.target && !c.attached){
              const identity=await run(target,speed,'identify',ctx);
              if(!ctx.valid())return;
              if(!identity?.same || target.loading){
                const detail=target.loading?'已找到 SPEED，等候原函載入完成。':'已連上 SPEED，等候核對原函文號。';
                c.waiting=detail;
                if(reason!==detail)phaseInfo(reason=detail);
                if(!target.loading && identity?.stop)return identity;
                return;
              }
              if(identity.missing){
                try{await readers(target);}catch{return stop('無法載入本案的原函讀取器。');}
                if(!ctx.valid())return;
              }
              c.attached=target.doc;
            }
            if(c.attached && !target.doc)target.doc=c.attached;
            if(!c.reading){
              c.reading=true;
              phaseInfo('已連上同案 SPEED，正在核對原函與核判存查入口。');
            }
            const r=await run(target,speed,'editor',ctx);
            if(!ctx.valid())return;
            if(r?.waiting || !r){
              const detail=r?.waiting || '同案 SPEED 仍在載入，尚未讀到主旨。';
              c.waiting=detail;
              if(reason!==detail)phaseInfo(reason=detail);
              return;
            }
            return r;
          },ctx,180000);
          if(!ctx.valid())return;
          forget();
          if(!result || result.stop)return result||stop(reason);
          c.waiting='';
          return {...base,editor:c.a.key,...result};
        }
        base.editor=c.a.key;
        if(phase==='prepare'){
          phaseInfo('已核對原函，正在連接歸檔註記。');
          c.a.accepted=true;
          const existingPage=await openedForm(s,c.a);
          if(existingPage?.stop)return existingPage;
          if(c.resume){
            if(!existingPage)return stop('未找到同案歸檔註記，未按確定。');
            c.resume=existingPage;
            pending=async()=>c.resume;
          }else{
            if(existingPage)return stop('已有歸檔註記，不重按核判存查。');
            pending=watch(c.editor.tabId,isForm,new Set((await tabs.query({url:['https://doc2-4.ntpc.gov.tw/*']})).map(t=>t.id)));
          }
          const r=await run(c.editor,speed,c.resume?'attach':'prepare',ctx);
          if(!r?.ok)return r||stop('無法核對核判存查入口。');
          return {...base,ok:true};
        }
        if(phase==='form'){
          phaseInfo('核對歸檔註記的分類、案次及保存年限。');
          let chosen=false,foundForm=false;
          const result=await until(async()=>{
            if(c.editorGone)return stop('原函已關閉，尚未自動按歸檔註記的確定。');
            const target=await pending();
            if(!target || target.stop)return target;
            foundForm=true;
            const r=await run(target,form,chosen?'read':'choose',ctx);
            if(r?.stop)return r;
            if(r?.changed){c.changed=chosen=true;return;}
            if(!r)return;
            // 分類連動完成就使用原站提供的值，確定時在同一張表單核對最終值。
            c.form=target;c.values=r;return r;
          },ctx);
          if(result)return {...base,...result};
          forget();
          const reason=chosen?'已選分類，仍在等待原站帶出案次、保存年限或確定鍵。':
            foundForm?'已開啟歸檔註記，未取得完整欄位或確定鍵。':'未連接到歸檔註記視窗，請查看原站是否已開啟。';
          return {stop:reason+'小幫手尚未按確定。',unsubmitted:true};
        }
        if(phase==='confirm'){
          c.releaseNotice=await watchNotice();
          c.a.notice=!!c.releaseNotice;
          // 以歸檔註記的文號、分類、案次、年限與時效為準，不回查原函或清單。
          const unsent=message=>({stop:message+' 小幫手尚未按歸檔註記的「確定」。',unsubmitted:true});
          await run(c.editor,speed,'watchReceipt',ctx);
          // 原站換窗時沿用這次開啟的最新歸檔註記，仍只按一次確定。
          const latest=c.resume ? await openedForm(s,c.a) : await pending();
          if(latest?.tabId)c.form=latest;
          forget();
          c.confirming=true;
          const result=await run(c.form,form,'confirm',ctx);
          if(result?.stop)return unsent(result.stop);
          // ASP.NET 點確定後可能立即關掉文件。此時只等回條，絕不重新按鍵。
          c.confirmed=true;
          return {...base,ok:true};
        }
        if(phase==='result'){
          if(!c.confirmed)return;
          const hints={
            waiting:'正在等候原站「核判存查作業成功」，請勿再按判存。',
            credential:'請在本案 SPEED 視窗親自完成憑證驗證。驗證後會繼續核對，不用再按判存。',
            signing:'SPEED 加簽處理中，請保留原視窗，勿重複判存。',
            dialog:'請查看本案 SPEED 提示。尚未核對到判存成功，請勿重送。'
          };
          let shown,focused=false;
          const say=stage=>{
            if(stage!==shown){shown=stage;phaseInfo(hints[stage]);}
          };
          say('waiting');
          try{
            // 送件只發生在 confirm。回條等待自確定後起算，不沿用排隊或開窗時間。
            const r=await until(async()=>{
              if(c.editorGone){
                // 分頁消失和已送出的回條可能以相反順序抵達。
                if(!c.received)await pause(350);
                if(!c.received && engine.state().remaining.length){
                  // 清單重整後將暫停與繼續按鈕接回原工作，不重送結果待查的本案。
                  await until(async()=>{
                    const bound=await endpoint('GWA_BIND',{previous:scope.version,reuse:true});
                    if(bound?.ok && bound.version){scope.version=bound.version;return true;}
                    return c.received;
                  },ctx,4000);
                }
                return c.received?{afterConfirm:true,message:'核判存查作業成功'}:
                  stop('原函在收到判存成功訊息前已關閉，請查核最新待歸清單及歷程。');
              }
              const reply=await run(c.editor,speed,'result',ctx);
              if(!ctx.valid() || reply?.stop || reply?.afterConfirm)return reply;
              const stage=reply?.pending||'waiting';
              say(stage);
              if(stage==='credential' && !focused && chrome.windows?.update && tabs.get){
                focused=true;
                try{
                  const t=await tabs.get(c.editor.tabId);
                  if(ctx.valid() && t?.id===c.editor.tabId && t.active && t.status==='complete' &&
                     !t.pendingUrl && isEditor(t.url) && Number.isInteger(t.windowId))
                    await chrome.windows.update(t.windowId,{focused:true});
                }catch{ /* 無法帶到前景時仍以清單提示本人處理。 */ }
              }
            },ctx,180000);
            if(!r?.afterConfirm)return r||stop('等待原站回應已滿三分鐘，尚未核對到核判存查作業成功。');
            if(!c.editorGone)await run(c.editor,speed,'close',ctx);
            return {...base,...r};
          }finally{await c.releaseNotice?.();}
        }
      }
      // 成功後只重接原清單，既不收集整份清單，也不要求前一件立即消失。
      // 若原站沒有換頁，仍可使用原清單。下一件開啟前照常核對那一列文號與主旨。
      async function followList(next){
        const previous=scope.version, start=Date.now();
        await endpoint('GWA_REFRESH');
        while(scope.alive && Date.now()-start<(next?8000:2500)){
          const reply=await endpoint('GWA_BIND',{previous,reuse:Date.now()-start>=750});
          if(reply?.ok && reply.version){
            scope.version=reply.version;
            if(!next || await source(next))return;
          }
          await pause(160);
        }
      }
      const io={liveForm:true,verifiedScreen:true,followList,consume:e=>{if(!token || token!==e)return false;token=null;return true;},
        remember:async(item,actual)=>{
          const profile=await memoryProfile;
          if(profile)await root.GW_NTPC_ARCHIVE.rememberClass(prefs,item,actual,profile.key,profile.classRules,profile.baseRules);
        },
        current:()=>current===scope && scope.alive,read:step,act:step};
      engine=root.GW_NTPC_ARCHIVE.create(io);
      engine.subscribe(state=>{
        last=state;
        if(state.status==='idle'){
          if(state.message)report({...state,status:'stopped'});
          return;
        }
        clearTimeout(pauseTimer);
        if(state.status!=='running'){
          if(state.status==='stopped')stoppedAt=Date.now();
          const c=caseData;
          if((state.status==='stopped' || state.status==='paused') && c?.editor?.doc && !c.editorGone && !c.confirmed){
            scripting.executeScript({target:{tabId:c.editor.tabId,documentIds:[c.editor.doc]},world:'ISOLATED',
              func:speed,args:['feedback',{...c.a,message:state.message}]}).catch(()=>{});
          }
          forget();
          caseData?.releaseNotice?.();
          pending=null;caseData=null;
        }
        const delivered=report(state);
        if(state.status==='paused'){
          // 來源已關閉、改頁或暫停過久時，釋放未辦的選案，不在背景自行續辦。
          const expire=()=>{if(last===state)engine.cancel();};
          pauseTimer=setTimeout(expire,180000);
          delivered.then(r=>{if(!r?.ok)expire();});
        }
      });
      scope.control=(action,items)=>{
        if(action==='cancel'||action==='pause'){engine[action]();return;}
        token={};
        const op=action==='start'?engine.start(items,token):engine.resume(token);
        op.catch(()=>{forget();scope.alive=false;report({...last,status:'stopped',message:'未完成核對，請查原頁，勿重送。'});});
      };
      scope.busy=()=>scope.alive && ['running','paused'].includes(last?.status);
      scope.stop=()=>{scope.alive=false;forget();engine.cancel();};
      return scope;
    }
    tabs?.onRemoved?.addListener(id=>{
      if(current?.id===id)current.stop();
      else current?.removed?.(id);
      for(const key of decisions.keys())if(key.startsWith(id+'/'))decisions.delete(key);
    });
    const handle=(m,s)=>{
      if(!scripting?.executeScript || !tabs?.onCreated || !tabs?.onUpdated || !s.documentId ||
         !/^[0-9a-f-]{36}$/.test(m.job) || !/^[0-9a-f-]{36}$/.test(m.version))return refused('無法連接判存模組。');
      if(m.action==='start'){
        if(current?.busy()){
          const same=m.items?.length===1 && current.same(s,m.items[0]);
          const prefix=same?'同案判存尚未結束。':'先前的判存尚未結束。';
          current.readProgress(s,m);
          return refused(prefix+current.state().message+' 這次未重複啟動。');
        }
        if(!Array.isArray(m.items) || !m.items.length ||
           m.items.some(r=>!r || r.role!=='DeciWaitFill' || typeof r.subject!=='string' || !r.subject.trim() ||
             !/^\d{10}$/.test(r.docNo) || !['','存查'].includes(r.method) ||
             (r.resumeDoc!==undefined && (m.items.length!==1 || typeof r.resumeDoc!=='string' || !/^[0-9a-f-]{32,36}$/i.test(r.resumeDoc)))))
          return refused('請重新核對選案。');
        current=session(m,s);
      }else if(!['pause','resume','cancel','status'].includes(m.action) || !current || current.id!==s.tab.id ||
        current.frameId!==s.frameId || current.version!==m.version || current.job!==m.job)return refused('工作已失效，請先核對歷程。');
      if(m.action==='status')return {ok:true,state:current.state()};
      current.control(m.action,m.items);
      return {ok:true};
    };
    handle.peek=async(m,s)=>m.consult===true?peek(m,s):withForm(s,m,await peek(m,s));
    handle.restore=restore;
    handle.receipt=(msg,sender)=>current?.receipt(msg,sender);
    handle.busy=()=>!!current?.busy() || !!peeking;
    return handle;
  }
  root.GW_ARCHIVE_WORKER=Object.freeze({create,speed,form});
})(globalThis);
