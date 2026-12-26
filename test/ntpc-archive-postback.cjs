// 選用的 Chrome 離線測試。獨立暫時環境、斷網、只回傳記憶體內的假表單。
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const file=name=>path.join(__dirname,'..','extension',name);
const ed='https://doc2-4.ntpc.gov.tw/SPEED30/SUPERDESK/SUPERDESK/Editor';
const form='https://doc2-4.ntpc.gov.tw/NTPC_SOD20/ODCM/ODCMSETFILLDATA_1.aspx';
const body='<form method="post"><table>'+[
  ['公文文號','1159900001'],['主旨','測試經費'],
  ['分類號','<select id="ctl00_SubPlace_cboFILE_CODE_drpCodeName"><option>1102-全盤教育計畫</option></select>'],
  ['案次號','<select id="ctl00_SubPlace_cboFILE_CASE_drpCodeName"><option>1-測試</option></select>'],
  ['保存年限','<input type=text id=ctl00_SubPlace_txtSAVE_YEAR value=10>']
].map(([k,v])=>'<tr><td>'+k+'</td><td>'+v+'</td></tr>').join('')+
  '</table><input type="submit" value="確定" id="ctl00_SubPlace_bbtnSAVE"></form>';
async function main(){
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    for(const mode of ['same','changed','late','other','duplicate','manual']){
      const context=await browser.newContext({offline:true,serviceWorkers:'block'});
      const messages=[],errors=[];
      let posts=0;
      context.on('dialog',async d=>{messages.push(d.message());await d.dismiss();});
      context.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
      await context.route('**/*',async route=>{
        const req=route.request();
        if(!req.isNavigationRequest() || ![ed,form].includes(req.url()))return route.abort();
        let html=body;
        if(req.url()===ed)html='<div class="noselect desktop-title">公文文號：1159900001</div><button onclick="window.open(\''+form+'\')">測試</button>';
        else if(req.method()==='POST'){
          posts++;
          const extra=mode==='duplicate'?'alert("存檔作業完成");':'';
          html='<script>alert("'+(mode==='other'?'其他通知':'存檔作業完成')+'");'+extra+'</script>完成';
        }
        return route.fulfill({body:'<!doctype html><meta charset="utf-8">'+html,contentType:'text/html; charset=utf-8'});
      });
      await context.addInitScript({path:file('ntpc-archive-notice.js')});
      const top=await context.newPage();
      await top.goto(ed);
      const [child]=await Promise.all([top.waitForEvent('popup'),top.getByText('測試').click()]);
      await child.waitForLoadState();
      await child.addScriptTag({content:fs.readFileSync(file('ntpc-archive-worker.js'),'utf8')});
      const finished=child.getByText('完成',{exact:true}).waitFor({timeout:5000});
      if(mode==='manual')await child.getByRole('button',{name:'確定'}).click();
      else await child.evaluate(mode=>{
        const a={no:'1159900001',subject:'測試經費',start:Date.now(),notice:true,cls:'1102'};
        const f=window.GW_ARCHIVE_WORKER.form, data=f('read',a);
        if(!data?.defaultsVerified)throw Error('假資料未通過核對');
        document.querySelector('form').addEventListener('submit',()=>{
          if(mode==='changed')opener.document.querySelector('.desktop-title').textContent='公文文號：1159900002';
          if(mode==='late')opener.document[Symbol.for('gw.ntpc.archive.notice')].until=0;
        });
        f('confirm',a,data);
      },mode);
      await finished;
      assert.equal(posts,1);assert.deepEqual(errors,[]);
      assert.deepEqual(messages,mode==='same'?[]:[mode==='other'?'其他通知':'存檔作業完成'],mode);
      await context.close();
      console.log('PASS',mode);
    }
  }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
