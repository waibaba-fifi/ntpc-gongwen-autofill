// 離線 Chrome，僅模擬清單與背景交接。不載入公務雲或 Gmail。
'use strict';
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const code=require('node:fs').readFileSync(path.join(__dirname,'../extension/odis.js'),'utf8');
const start=code.indexOf('async function openMail(item,button,selected,status');
const end=code.indexOf('function openPreview(item,button)',start);
assert.ok(start>0 && end>start);
(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const page=await browser.newPage({offline:true});
    await page.setContent('<button>寄信</button><a>文號</a><span></span>');
    await page.addScriptTag({content:`'use strict';
      window.checkMail=async (role,mode)=>{
        const clerk=true,active=()=>role,refresh=()=>{},doc=document;
        let openingMail=false,opens=0,requests=0,drafts=0,fail='';
        const item={role,tr:{},docNo:'1159900001',date:'待核對',link:doc.querySelector('a')};
        item.link.onclick=()=>opens++;
        const entries=new Map([[item.tr,item]]);
        const status=doc.querySelector('span');
        if(!crypto.randomUUID)crypto.randomUUID=()=>String(requests);
        window.GW_NOTICE={fresh:()=>true};
        window.chrome.runtime={onMessage:{addListener(){},removeListener(){}},async sendMessage(m){
          requests++;
          if(m.decided!==(role==='DeciWaitFill'?true:undefined))return {code:'changed'};
          if(mode==='new' && requests===1)return {needEditor:true};
          if(mode!=='open' && requests<3)return {loading:true};
          drafts++;
          return {ok:true,count:3,reused:2,added:0};
        }};
        ${code.slice(start,end)}
        await openMail(item,doc.querySelector('button'),()=>true,status,false,true);
        return {opens,requests,drafts,note:status.textContent};
      };`});
    for(const role of ['DeciWaitFill','HdlArea','InArea'])for(const mode of ['open','new','loading']){
      const result=await page.evaluate(([role,mode])=>window.checkMail(role,mode),[role,mode]);
      console.log(role,mode,result);
      assert.equal(result.opens,mode==='new'?1:0);
      assert.equal(result.drafts,1);
      assert.match(result.note,/Gmail 草稿已附 3 件/);
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
