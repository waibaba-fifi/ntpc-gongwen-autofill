// 選用的離線排版回歸測試。需 Playwright 與 Chrome，使用獨立的無頭測試環境。
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require('playwright');
const manifest = require('../extension/manifest.json');
const {page} = require('./ntpc-clerk-page');
const url = manifest.content_scripts[0].matches[0];
const shell = new URL('/ntpc_sod20/OdMainFrame.aspx',url).href;
const prefix = 'ctl00_MainPlace_bbtnHead';
const fixture = '<!doctype html><meta charset="utf-8"><style>body{margin:0}#tblHead input{height:30px}</style>' +
  page().replace('</div><table', '<input type="button" id="'+prefix+'InArea" class="glossyButton" value="內會(1)">'+
    '<input type="button" id="'+prefix+'DeciWaitFill" class="glossyButton" value="已決待歸(1)"></div><table')
    .replace('<input id=', '<input type="button" id=')+
  '<form id="aspnetForm"><input id="ctl00_MainPlace_bbtnSixSendArch" disabled value="核判存查">'+
  '<a class="mainlink" target="FUNC" href="OD4000040_2.ASPX?strFUN_ITEM_ID=demo&amp;strFun_Name=demo">&gt;待辦理區</a></form>';

async function check() {
  const browser = await chromium.launch({channel:'chrome',headless:true});
  try {
    const ctx = await browser.newContext({offline:true,serviceWorkers:'block'});
    const pages=new Map([[url,fixture],[shell,'<!doctype html><frameset rows="*"><frame name="FUNC" id="FUNC" src="'+url+'"></frameset>']]);
    await ctx.route('**/*',route=>{
      const body=pages.get(route.request().url());
      return body && route.request().isNavigationRequest()
        ? route.fulfill({body,contentType:'text/html; charset=utf-8'}) : route.abort();
    });
    const top = await ctx.newPage();
    const errors=[];
    top.on('pageerror',err=>errors.push(err.message));
    await top.goto(shell);
    const p=top.frame('FUNC');
    assert.equal(p.url(),url);
    await p.evaluate(()=>{
      // 只在離線虛構清單保留內會按鈕的參照，讓實際滑鼠座標也能驗證封閉的 shadow DOM。
      const attach=Element.prototype.attachShadow;
      Element.prototype.attachShadow=function(options){
        const root=attach.call(this,options);
        if(this.classList.contains('gw-ntpc-review'))window.inboxMenu=root;
        if(this.classList.contains('gw-ntpc-archive-dialog'))window.archiveMenu=root;
        return root;
      };
      // 此頁只用假的通訊介面，不連到原站或任何擴充功能。記錄按鈕真正送出的首個訊息。
      window.archiveRequests=[];
      window.chrome={...window.chrome,runtime:{id:'fixture',getManifest:()=>({}),onMessage:{addListener(){},removeListener(){}},
        sendMessage:async msg=>{
          if(msg.type==='GWA_PEEK')return {ok:true,docNo:msg.docNo,subject:msg.subject,note:'如擬'};
          if(msg.type==='GWA_CONTROL'){
            window.archiveRequests.push(JSON.parse(JSON.stringify(msg)));
            return {ok:false,message:'離線測試已收到判存要求'};
          }
          return {ok:false};
        }},storage:{
        local:{get:async (keys,callback)=>{callback?.({});return {};}},
        onChanged:{addListener(){},removeListener(){}}
      }};
      const head=document.querySelector('#tblHead');
      const row=document.querySelector('tbody tr').cloneNode(true);
      let current=head.querySelector('input'),seq=1;
      for(const tab of head.querySelectorAll('input')){
        tab.onmouseenter=()=>{tab.className='glossyButtonHover';};
        tab.onmouseleave=()=>{if(tab!==current)tab.className='glossyButton';};
        tab.onclick=()=>{
          current.className='glossyButton';
          current=tab;
          tab.className='glossyButtonHover';
          setTimeout(()=>{
            const next=row.cloneNode(true);
            next.querySelector('a').textContent=String(1159900000+(++seq));
            document.querySelector('tbody').replaceChildren(next);
          },80);
        };
      }
    });
    for(const file of manifest.content_scripts[0].js)
      await p.addScriptTag({path:path.join(__dirname,'..','extension',file)});
    await p.locator('.gw-ntpc-sign').waitFor({timeout:3000});
    await p.evaluate(()=>{
      const head=document.querySelector('#tblHead');
      const bar=document.querySelector('#gw-ntpc-bar');
      window.samples=[];
      const sample=()=>{
        window.samples.push([head.getBoundingClientRect().top,bar.isConnected]);
        requestAnimationFrame(sample);
      };
      sample();
    });
    const failures=[];
    for(const width of [1200,480,360,320]){
      await top.setViewportSize({width,height:640});
      await p.waitForTimeout(130);
      for(const [tab,control] of [['InArea','.gw-ntpc-review'],['DeciWaitFill','.gw-btn.batch-archive'],['HdlArea','.gw-ntpc-sign']]){
        const button=p.locator('#'+prefix+tab);
        const box=await button.boundingBox();
        const before=await p.locator('.gw-btns').elementHandle();
        await p.evaluate(()=>{window.samples.length=0;});
        await top.mouse.move(box.x+box.width/2,box.y+box.height/2);
        await p.waitForTimeout(420);
        const hit=await button.evaluate(el=>el.matches(':hover'));
        const kept=await before.evaluate(el=>el.isConnected);
        await top.mouse.down();
        await top.mouse.up();
        await p.waitForTimeout(260);
        const data=await p.evaluate(()=>window.samples);
        const ys=[box.y,...data.map(v=>v[0])];
        const shift=Math.max(...ys)-Math.min(...ys);
        const lost=data.filter(v=>!v[1]).length;
        const mounted=await p.locator(control).count()===1;
        console.log({width,tab,shift,lost,hit,kept,mounted});
        if(shift>0.5 || lost || !hit || !kept || !mounted)failures.push([width,tab]);
        if(tab==='DeciWaitFill' && mounted){
          const btns=await p.evaluate(()=>[...document.querySelectorAll('.gw-ntpc-decided .gw-btn:not([hidden])')].map(el=>{
            const {x,y,height,width}=el.getBoundingClientRect();
            return {x,y,width,height,name:el.innerText,overflow:el.scrollWidth-el.clientWidth};
          }));
          assert.deepEqual(btns.map(b=>b.name),['校網','存檔','寄信','判存']);
          assert.ok(btns[0].y===btns[1].y && btns[2].y===btns[3].y && btns[2].y>btns[0].y &&
            btns.every(b=>b.overflow<=1 && b.height>=24),JSON.stringify(btns));
          for(const batch of [true,false]){
            await p.locator(batch?'.batch-archive':'.gw-btn.archive').click({timeout:2000});
            await p.waitForFunction(()=>window.archiveMenu.querySelector('.gw-note-pill').textContent==='如擬',null,{timeout:3000});
            const info=await p.evaluate(()=>{
              const q=s=>window.archiveMenu.querySelector(s);
              return [q('dialog').open,q('.gw-batch-row > input').checked,q('#gw-bm-go').disabled,
                q('.gw-modal-b').scrollWidth-q('.gw-modal-b').clientWidth];
            });
            // 已讀到「如擬」時，原本就會預勾單案及批次。
            assert.deepEqual(info,[true,true,false,0]);
            if(!batch){
              const go=await p.evaluate(()=>{
                const rect=window.archiveMenu.querySelector('#gw-bm-go').getBoundingClientRect();
                window.archiveRequests.length=0;
                return {x:rect.x+rect.width/2,y:rect.y+rect.height/2};
              });
              await top.mouse.click(go.x,go.y);
              await p.waitForTimeout(150);
              const captured=await p.evaluate(()=>({requests:window.archiveRequests,live:window.archiveMenu.querySelector('#gw-bm-live').textContent}));
              assert.equal(captured.requests.length,1,JSON.stringify(captured));
              assert.equal(captured.requests[0].action,'start');
              assert.equal('note' in captured.requests[0].items[0],false);
              assert.equal(captured.requests[0].items[0].classification,'');
              assert.equal(captured.live,'離線測試已收到判存要求複製問題資訊');
            }
            await top.keyboard.press('Escape');
          }
        }
        if(tab==='InArea' && mounted){
          const buttons=await p.evaluate(()=>[...document.querySelectorAll('.gw-ntpc-inbox > button'),
            ...window.inboxMenu.querySelectorAll('.gw-btn')].map(b=>{
              const {x,y,width,height}=b.getBoundingClientRect();
              return {name:b.textContent,x,y,width,height,overflow:b.scrollWidth-b.clientWidth};
            }));
          assert.deepEqual(buttons.map(b=>b.name),['存檔','寄信','會畢','陳核']);
          for(const [i,b] of buttons.entries()){
            assert.ok(Math.abs(b.y-buttons[i<2?0:2].y)<1 && Math.abs(b.x-buttons[i%2].x)<1 &&
              b.height>=25 && b.overflow<=1,JSON.stringify(buttons));
          }
          assert.ok(buttons[2].y>=buttons[0].y+buttons[0].height);
          for(const b of buttons.slice(2)){
            await top.mouse.click(b.x+b.width/2,b.y+b.height/2);
            const panel=await p.evaluate(()=>{
              const box=window.inboxMenu.querySelector('.panel');
              return {mode:box?.querySelector('[aria-pressed=true]')?.textContent,
                opinions:[...box?.querySelectorAll('.quick-fill:enabled')||[]].map(n=>n.textContent),
                overflow:box?.scrollWidth-box?.clientWidth};
            });
            assert.equal(panel.mode,b.name);
            assert.deepEqual(panel.opinions,['敬悉','知悉','本處室無意見','配合辦理','同意會辦']);
            assert.ok(panel.overflow<=1,JSON.stringify(panel));
            await top.keyboard.press('Escape');
          }
        }
        await top.mouse.move(5,570);
        await p.waitForTimeout(90);
      }
    }
    // 主管列表在同一個離線 FUNC 框架。以真實滑鼠事件核對方向與「如擬」，不開啟遠端頁面。
    const manager=manifest.content_scripts[0].matches[2];
    for(const role of ['WaitAuditArea','SubPreFlowArea']){
      pages.set(manager,'<!doctype html><meta charset="utf-8"><style>body{margin:0}</style>'+page(role));
      await p.goto(manager);
      await p.evaluate(()=>{
        const attach=Element.prototype.attachShadow;
        Element.prototype.attachShadow=function(options){
          const root=attach.call(this,options);
          if(this.classList.contains('gw-ntpc-review'))window.panel=root;
          if(this.classList.contains('gw-ntpc-review-notes'))window.notes=root;
          return root;
        };
        window.jobs=[];
        const prefs={gwConfig:{office:'學務處',title:'學務主任',templates:[{label:'承辦用',text:'承辦範本'}],
          reviewTemplates:{co:[{label:'會辦自訂',text:'敬悉，配合宣導。'}],check:[{label:'自訂核稿',text:'請留意期程。'}]}}};
        window.chrome={...window.chrome,runtime:{id:'fixture',getManifest:()=>({}),onMessage:{addListener(){},removeListener(){}},
          sendMessage:async m=>{
            if(m.type==='GWA_PEEK')return m.reviewRole==='WaitAuditArea'?
              {ok:true,docNo:m.docNo,subject:m.subject,note:'承辦擬辦\n擬依計畫辦理。\n會辦意見\n【測試處】敬悉。'}:
              {ok:false,message:'未讀到意見'};
            if(m.type==='GWL_REVIEW')jobs.push([m.role,m.reviewAction,m.text]);return {ok:false};}},
          storage:{local:{get:async (keys,callback)=>{callback?.(prefs);return prefs;}},
          onChanged:{addListener(){},removeListener(){}}}};
      });
      for(const file of manifest.content_scripts[0].js)
        await p.addScriptTag({path:path.join(__dirname,'..','extension',file)});
      await p.locator('.gw-ntpc-manager').waitFor({timeout:3000});
      await p.waitForFunction(()=>/敬悉|未讀到意見/.test(window.notes?.textContent),null,{timeout:3500});
      assert.equal(await p.evaluate(()=>window.notes.host.parentNode.innerText.trim()),'虛構內部主旨');
      assert.deepEqual(await p.evaluate(()=>window.jobs),[]);
      for(const width of [1200,480,360,320]){
        await top.setViewportSize({width,height:640});
        await p.waitForTimeout(80);
        const controls=await p.evaluate(()=>[document.querySelector('.gw-ntpc-manager .save'),
          ...window.panel.querySelectorAll('.gw-btn')].map(n=>{
            const {x,y,width,height}=n.getBoundingClientRect();
            return {x,y,width,height,label:n.textContent,overflow:n.scrollWidth-n.clientWidth};
          }));
        assert.deepEqual(controls.map(x=>x.label),role==='WaitAuditArea'?['存檔','快填','如擬陳核','如擬決行']:['存檔','快填','敬悉決行']);
        assert.ok(controls[0].y===controls[1].y && (controls.length===3 || controls[2].y===controls[3].y) && controls[0].x===controls[2].x &&
          controls[2].y>controls[0].y && controls.every(x=>x.overflow<=1 && x.height>=24),JSON.stringify(controls));
        for(const button of controls.slice(2)){
          await p.evaluate(()=>window.jobs.length=0);
          await top.mouse.click(button.x+button.width/2,button.y+button.height/2);
          await p.waitForFunction(()=>window.jobs.length===1,null,{timeout:1800});
          assert.deepEqual(await p.evaluate(()=>window.jobs),[[role,button.label.slice(2),role==='WaitAuditArea'?'如擬。':'敬悉。']]);
          assert.ok(await p.evaluate(()=>!window.panel.querySelector('.panel')));
        }
        const edit=controls[1];
        await top.mouse.click(edit.x+edit.width/2,edit.y+edit.height/2);
        await p.waitForFunction(()=>window.panel.querySelector('.quick-fill:enabled'),null,{timeout:1800});
        const layout=await p.evaluate(()=>{
          const dialog=window.panel.querySelector('.panel');
          return {groups:[...dialog.querySelectorAll('.quick strong')].map(n=>n.textContent),
            labels:[...dialog.querySelectorAll('.quick-fill')].map(n=>n.textContent),overflow:dialog.scrollWidth-dialog.clientWidth};
        });
        assert.deepEqual(layout.groups,role==='WaitAuditArea'?['核稿意見','會辦意見']:['會辦意見','核稿意見']);
        assert.deepEqual(layout.labels,role==='WaitAuditArea'?['自訂核稿','會辦自訂']:['會辦自訂','自訂核稿']);
        assert.ok(layout.overflow<=1);
        if(width===1200){
          const press=async sel=>{
            const point=await p.evaluate(sel=>{
              const el=window.panel.querySelector(sel);
              el.scrollIntoView({block:'nearest'});
              const {x,y,width,height}=el.getBoundingClientRect();
              return [x+width/2,y+height/2];
            },sel);
            await top.mouse.click(...point);
          };
          await p.evaluate(()=>window.jobs.length=0);
          await press('.mode');
          await p.waitForFunction(()=>window.panel.querySelector('.mode[aria-pressed=true]'));
          await press('.quick-fill');
          await p.waitForFunction(()=>window.jobs.length===1,null,{timeout:2000});
          assert.deepEqual(await p.evaluate(()=>window.jobs),[[role,role==='WaitAuditArea'?'陳核':'決行',role==='WaitAuditArea'?'請留意期程。':'敬悉，配合宣導。']]);
        }
        await top.keyboard.press('Escape');
        console.log('主管雙路按鈕與意見測試通過',role,width);
      }
    }
    assert.deepEqual(errors,[]);
    assert.deepEqual(failures,[]);
  }finally{await browser.close();}
}
check().catch(err=>{console.error(err);process.exitCode=1;});
