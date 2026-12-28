'use strict';
const el=id=>document.getElementById(id);
let directory;
async function refresh(){
  directory=await CH_FOLDER.handle();
  const ok=directory && (await directory.queryPermission({mode:'read'}))==='granted';
  el('forget').hidden=!directory;
  el('renew').hidden=!directory||ok;
  const auto=await CH_FOLDER.writable();
  el('state').textContent=auto?'自動存檔已啟用，檔案會存入「公文」資料夾。':ok?'已連結「公文」資料夾，僅供讀取。':directory?'需要重新允許讀取。':'尚未連結。';
}
for(const id of ['pick','auto','renew','forget'])el(id).onclick=async e=>{
  if(!e.isTrusted)return;
  try{
    if(id==='pick'||id==='auto'){
      const dir=await showDirectoryPicker({mode:id==='auto'?'readwrite':'read',startIn:directory||'downloads',id:'chshs-documents'});
      if(dir.name!=='公文'){el('state').textContent='請選取「公文」資料夾，原設定未更動。';return;}
      await CH_FOLDER.handle(dir,id==='auto');
    }else if(id==='renew')await directory.requestPermission({mode:'read'});
    else await CH_FOLDER.handle(null);
    await refresh();
  }catch{el('state').textContent='未變更讀取權限。';}
};
refresh().catch(()=>el('state').textContent='請確認已啟用本機儲存。');
el('test').onclick=async e=>{
  if(!e.isTrusted)return;
  const button=el('test'),out=el('result');
  button.disabled=true;
  out.textContent='正在開啟學校 Gmail 並核對三份測試附件…';
  try{
    const files=['原函','簽辦歷程表','實施計畫'].map((label,i)=>({
      name:label+'.pdf',type:'application/pdf',
      b64:CH_FOLDER.encode(GW_DEMO_PDF(['original','history','attachment'][i]))}));
    const message={to:'',title:'【小幫手測試】校園閱讀研習｜請勿寄出',text:'這是虛構的附件測試，請勿寄出。'};
    const r=await chrome.runtime.sendMessage({type:'CH_GMAIL_DRAFT',files,message});
    if(r?.reason==='account'){
      out.textContent='第一個 Gmail 帳戶與寄信設定不符，請核對完整信箱或登入順序。未填入內容或附件。';
      return;
    }
    out.textContent=r?.ok?'Gmail 已顯示三份附件，未寄出。':'尚未確認 Gmail 附檔，請檢查學校帳戶及草稿。原因 '+(r?.reason||'未連線');
  }catch{out.textContent='無法連線，請檢查小幫手是否已更新。';}
  finally{button.disabled=false;}
};
