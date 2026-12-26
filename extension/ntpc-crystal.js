// 只接收同一個 SPEED 視窗本次開啟的 Crystal 報表。不得對既有或其他報表自行匯出。
(function(){
  'use strict';
  const path='/NTPC_SOD20/OdPub/ReportViewer.aspx';
  if(window!==window.top || location.pathname!==path || !globalThis.chrome?.runtime?.id)return;
  const norm=s=>String(s||'').normalize('NFKC').replace(/[\s\u200b\ufeff]/g,'');
  const visible=e=>e.getClientRects().length && getComputedStyle(e).visibility!=='hidden';
  const one=(sel,text)=>{const found=[...document.querySelectorAll(sel)].filter(e=>visible(e)&&(!text||norm(e.textContent)===text));return found.length===1?found[0]:null;};
  const pause=()=>new Promise(r=>setTimeout(r,80));
  function same(no){
    const sheet=one('.crystalstyle');
    if(!sheet || !norm(sheet.innerText||sheet.textContent).includes('簽辦歷程表'))return false;
    const cells=[...sheet.children].filter(visible);
    const key=cells.find(e=>/^公文文號:?$/.test(norm(e.textContent)));
    if(!key)return false;
    const value=cells.filter(e=>Math.abs(parseFloat(e.style.top)-parseFloat(key.style.top))<4 &&
      parseFloat(e.style.left)>parseFloat(key.style.left) && /^\d{10}$/.test(norm(e.textContent)))
      .sort((a,b)=>parseFloat(a.style.left)-parseFloat(b.style.left));
    return !!value.length && norm(value[0].textContent)===no;
  }
  let used=false, exported=null, interrupted=false;
  const keep=()=>{interrupted=true;exported=null;};
  window.addEventListener('pagehide',keep);
  for(const type of ['pointerdown','keydown'])window.addEventListener(type,e=>{if(e.isTrusted)keep();},true);
  const fail=(message,stage)=>({ok:false,message,...(stage?{stage}:{})});
  async function exportAll(m){
    const live=()=>Date.now()>=m.time && Date.now()-m.time<60000 && same(m.docNo);
    const wait=async find=>{
      for(let i=0;i<40 && live();i++){const e=find();if(e)return e;await pause();}
      throw Error('control');
    };
    const combo=()=>one('div.icontext[id$="_dialog_combo"]');
    const all=()=>one('input[type=radio][id$="_dialog_allRadio"]');
    const menu=one('#crvPHBM_toptoolbar_export[title="匯出這份報表"]');
    if(!live() || !menu || combo())return fail('報表未就緒或已有匯出視窗。','menu');
    menu.click();
    const select=await wait(combo);
    if(norm(select.textContent)!=='PDF'){
      select.click();
      const option=await wait(()=>one('td.menuTextPart span[id*="_dialog_combo_"]','PDF'));
      option.click();
    }
    await wait(()=>norm(combo()?.textContent)==='PDF' && all());
    if(!all().checked)all().click();
    const btn=await wait(()=>one('a.wizbutton[id$="_dialog_submitBtn"]','匯出'));
    const form=one('form#Form1');
    const scope=form?.contains(btn)?form:btn.closest('table.dialogzone');
    const picked=all(),range=one('input[type=radio][id$="_dialog_rangeRadio"]'),format=combo();
    const selected=()=>picked?.checked && !range?.checked && norm(format?.textContent)==='PDF';
    if(!form || document.forms.length!==1 || !form.contains(menu) || !scope || !live() || !selected() ||
       !scope.contains(picked) || !scope.contains(format) || (range && !scope.contains(range)) ||
       (scope!==form && (!range || !scope.closest('body > table[id$="_dialog"]') || btn.closest('form'))))
      return fail('無法確認 PDF 所有頁面。','settings');
    const controller=new AbortController();
    let response;
    const capture=()=>{
      const url=new URL(form.action,location.href);
      if(!live() || url.origin!==location.origin || url.pathname!==path || url.username || url.password ||
          form.method!=='post' || form.querySelector('input[type=password],input[type=file],[name*="pin" i]') ||
          // 原生按鈕可能在表單送出前收合視窗，重查同一組控制項的選取值。
          !selected() || form!==document.querySelector('form#Form1') || document.forms.length!==1)return;
      const fields=new FormData(form);
      const body=form.enctype==='multipart/form-data'?fields:new URLSearchParams(fields);
      response=fetch(url.href,{method:'POST',body,mode:'same-origin',credentials:'same-origin',
        redirect:'error',cache:'no-store',signal:controller.signal});
    };
    // Crystal 可能等按鈕事件返回後才提交。整次只啟動一次匯出，不重試。
    let ready,deadline;
    const received=new Promise(resolve=>{ready=resolve;});
    const onPost=()=>{try{capture();}finally{ready();}};
    form.addEventListener('gw-crystal-post',onPost,{once:true});
    try{
      deadline=setTimeout(ready,2000);
      btn.dispatchEvent(new Event('gw-crystal-export',{bubbles:true}));
      await received;
    }finally{
      clearTimeout(deadline);
      form.removeEventListener('gw-crystal-post',onPost);
    }
    if(!response)return fail('Crystal 未交付標準匯出表單，請先查下載紀錄，未重試。','post');
    const stop=setTimeout(()=>controller.abort(),25000);
    try{
      const r=await response;
      const max=24*1024*1024;
      if(!r.ok||r.redirected||Number(r.headers.get('Content-Length'))>max||!live())throw Error('response');
      const reader=r.body.getReader(),parts=[];
      let total=0;
      for(;;){
        const {value,done}=await reader.read();
        if(done)break;
        total+=value.length;
        if(total>max||!live()){await reader.cancel();throw Error('size');}
        parts.push(value);
      }
      const bytes=new Uint8Array(total);
      let offset=0;
      for(const part of parts){bytes.set(part,offset);offset+=part.length;}
      if(!live()||String.fromCharCode(...bytes.slice(0,5))!=='%PDF-'||
        !/%%EOF\s*$/.test(String.fromCharCode(...bytes.slice(-1024))))throw Error('PDF');
      const chunks=[];
      for(let i=0;i<bytes.length;i+=24576)chunks.push(btoa(String.fromCharCode(...bytes.subarray(i,i+24576))));
      return {ok:true,b64:chunks.join('')};
    }catch{return fail('報表未回傳完整 PDF，未重試。','response');}
    finally{clearTimeout(stop);}
  }
  chrome.runtime.onMessage.addListener((m,s,reply)=>{
    if(!chrome.runtime.id || s.id!==chrome.runtime.id || s.tab || !Number.isSafeInteger(m?.time) ||
       Date.now()<m.time)return;
    // 僅在同一份報表文件成功交付完整 PDF 後允許收尾。重新載入或換案即失效。
    if(m.type==='NTPC_CRYSTAL_RELEASE'){
      // Crystal 收合匯出選單後可能重新繪表。核對同一文件、同案、相同表文，避免依賴舊節點。
      const sheet=one('.crystalstyle');
      const ok=!!exported && !interrupted && Date.now()-m.time<180000 && exported.time===m.time &&
        exported.docNo===m.docNo && !!sheet && same(m.docNo) && exported.text===norm(sheet.textContent);
      exported=null;
      reply({ok});return false;
    }
    if(Date.now()-m.time>=30000)return;
    const born=performance.timeOrigin;
    const period=!Number.isFinite(born) || born<=0 || born>Date.now()+2 ? 'unknown' :
      born<m.time-2 ? 'old' : 'current';
    // 唯讀比對載入時間，不讀取舊報表內容，不消耗匯出次數。
    if(m.type==='NTPC_CRYSTAL_AGE' && Object.keys(m).length===2){
      reply({period});return false;
    }
    if(m.type!=='NTPC_CRYSTAL_EXPORT'||!/^\d{10}$/.test(m.docNo))return;
    if(period!=='current'){reply({waiting:true,reason:'old'});return false;}
    if(used){reply(fail('本報表已開始過匯出，請核對本案資料夾。'));return false;}
    if(!same(m.docNo)){reply({waiting:true,reason:'number'});return false;}
    used=true;
    const text=norm(one('.crystalstyle').textContent);
    exportAll(m).then(result=>{
      if(result.ok && !interrupted){
        exported={time:m.time,docNo:m.docNo,text};
        setTimeout(keep,Math.max(0,180000-(Date.now()-m.time)));
      }
      reply(result);
    },()=>reply(fail('歷程匯出未取得完整 PDF，未重試或另存。')));
    return true;
  });
})();
