// 只在這次歸檔確定以後的同一彈窗接手 ASP.NET 回傳的存檔通知。
// 不呼叫表單、不操作 confirm / prompt，也不把這個提示視為核判成功。
(()=>{
  'use strict';
  if(window!==window.top || location.origin!=='https://doc2-4.ntpc.gov.tw' ||
     location.pathname!=='/NTPC_SOD20/ODCM/ODCMSETFILLDATA_1.aspx')return;
  const slot=Symbol.for('gw.ntpc.archive.notice');
  let owner,ticket;
  try{
    owner=window.opener?.document;
    ticket=owner?.[slot];
    if(!ticket || ticket.child!==window || !ticket.postback)return;
    delete owner[slot];
  }catch{return;}
  const same=()=>{
    try{
      const now=Date.now(),op=window.opener;
      if(!op || op.closed || op.document!==owner || op.location.pathname!=='/SPEED30/SUPERDESK/SUPERDESK/Editor' ||
         now<ticket.at || now>=ticket.until || !ticket.heading.isConnected || ticket.heading.ownerDocument!==owner)return false;
      return ticket.heading.textContent.normalize('NFKC').replace(/\s/g,'').match(/公文文號:?(\d{10})(?!\d)/)?.[1]===ticket.no;
    }catch{return false;}
  };
  if(!same())return;
  const original=window.alert;
  function restore(){
    if(window.alert===once)window.alert=original;
    for(const event of events)window.removeEventListener(event,restore,true);
    clearTimeout(timer);
  }
  function once(message){
    restore();
    if(typeof message==='string' && /^\s*存檔作業完成[。!！]?\s*$/.test(message) && same())return;
    return original.apply(this,arguments);
  }
  const events=['pagehide','keydown','pointerdown','submit'];
  const timer=setTimeout(restore,Math.max(0,ticket.until-Date.now()));
  for(const event of events)window.addEventListener(event,restore,true);
  window.alert=once;
})();
