// 僅在本次 Crystal 匯出期間接收同一表單，包括按鈕事件返回後才觸發的提交。
// 不改原型、不讀取表單內容，不對網頁開放擴充功能 API。
(function(){
  'use strict';
  if(window!==window.top || location.pathname!=='/NTPC_SOD20/OdPub/ReportViewer.aspx')return;
  document.addEventListener('gw-crystal-export',event=>{
    const form=document.querySelector('form#Form1');
    const btn=event.target;
    if(!form || document.forms.length!==1 || !btn?.matches?.('a.wizbutton[id$="_dialog_submitBtn"]') ||
       btn.textContent.trim()!=='匯出' || form.method!=='post' || Object.hasOwn(form,'submit'))return;
    const url=new URL(form.action,location.href);
    if(url.origin!==location.origin || url.pathname!==location.pathname || url.username || url.password)return;
    // 實站將匯出視窗移到 body，但仍以唯一的 Form1 回傳 Crystal 的匯出事件。
    const scope=form.contains(btn)?form:btn.closest('table.dialogzone');
    if(!scope || [form,scope].some(n=>n.querySelector('input[type=password],input[type=file],[name*="pin" i]')))return;
    const only=sel=>{
      const list=scope.querySelectorAll(sel);
      return list.length===1?list[0]:null;
    };
    const all=only('input[type=radio][id$="_dialog_allRadio"]');
    const range=only('input[type=radio][id$="_dialog_rangeRadio"]');
    const combo=only('div.icontext[id$="_dialog_combo"]');
    if(!all?.checked || range?.checked || combo?.textContent.trim()!=='PDF' ||
       only('a.wizbutton[id$="_dialog_submitBtn"]')!==btn)return;
    if(scope!==form){
      const outer=scope.closest('table[id$="_dialog"]'),key=outer?.id;
      if(!outer || outer.parentElement!==document.body || !/^bobjid_\d+_dialog$/.test(key) ||
          scope.closest('div')?.id!=='div_dialog_'+key || btn.id!=='theBttn'+key+'_submitBtn' ||
          all.id!=='check_'+key+'_allRadio' || range?.id!=='check_'+key+'_rangeRadio' ||
          combo.id!=='IconImg_Txt_iconMenu_icon_'+key+'_combo' ||
          !form.querySelector('#crvPHBM_toptoolbar_export') || !form.querySelector('.crystalstyle'))return;
    }
    let handled=false,timer,inside=true,closed=false;
    const inputs=['pointerdown','keydown','click'];
    const stop=()=>{
      if(closed)return;
      closed=true;
      clearTimeout(timer);
      for(const type of inputs)document.removeEventListener(type,cancel,true);
      window.removeEventListener('pagehide',stop,true);
      form.removeEventListener('submit',capture,true);
      if(Object.getOwnPropertyDescriptor(form,'submit')?.value===submit)delete form.submit;
    };
    const cancel=e=>{if(e.isTrusted)stop();};
    const submit=()=>capture();
    const capture=e=>{
      if(closed || (e && e.target!==form))return;
      e?.preventDefault();
      if(handled)return;
      if(!form.isConnected || document.forms.length!==1 || document.forms[0]!==form ||
         form.action!==url.href || form.method!=='post' || !all.checked || range?.checked ||
         combo.textContent.trim()!=='PDF' || form.querySelector('input[type=password],input[type=file],[name*="pin" i]')){
        stop();
        return;
      }
      handled=true;
      try{form.dispatchEvent(new Event('gw-crystal-post'));}
      finally{if(!inside)stop();}
    };
    try{
      Object.defineProperty(form,'submit',{value:submit,configurable:true});
      form.addEventListener('submit',capture,true);
      for(const type of inputs)document.addEventListener(type,cancel,true);
      window.addEventListener('pagehide',stop,true);
      timer=setTimeout(stop,1800);
      btn.click();
    }catch{stop();}
    finally{inside=false;if(handled)stop();}
  },true);
})();
