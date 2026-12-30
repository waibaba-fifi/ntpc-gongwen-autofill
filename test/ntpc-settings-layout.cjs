// 只使用虛構本機設定，無網路、無權限、無任何實際公文。
'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const manifest=require('../extension/manifest.json');
const url=pathToFileURL(path.resolve(__dirname,'../extension/options.html')).href;
async function open(t,available=false){
  const browser=await chromium.launch({channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage({offline:true,viewport:{width:1340,height:820},reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  t.after(()=>assert.deepEqual(errors,[]));
  page.setDefaultTimeout(3500);
  await page.addInitScript(({version,available})=>{
    localStorage.setItem('gwTourDone','1');
    window.chrome={runtime:{id:'demo',getManifest:()=>({version}),
      sendMessage:async m=>{
        if(m.type!=='NTPC_OPTIONS_UPDATE'||m.action!=='check')throw Error('不應執行其他操作');
        return available?{status:'available',version:'1.9.63.999'}:{status:'current'};
      }},
      storage:{local:{get:async k=>({[k]:JSON.parse(localStorage.getItem(k)||'null')}),
        set:async o=>{for(const [k,v] of Object.entries(o))localStorage.setItem(k,JSON.stringify(v));}},
        onChanged:{addListener(){}}}};
  },{version:manifest.version,available});
  await page.goto(url);
  await page.locator('#check-update').waitFor();
  return page;
}
const go=(p,id)=>p.viewportSize().width>840?p.locator('.settings-nav a[href="#sec-'+id+'"]').click():p.selectOption('#page-picker','sec-'+id);
test('更新提醒在首頁可見，未存時保留輸入欄',async t=>{
  const p=await open(t,true);
  await p.fill('#title','示範職稱');
  for(const width of [1366,390]){
    await p.setViewportSize({width,height:720});
    const rect=await p.locator('#apply-update').boundingBox();
    assert.ok(rect && rect.y>=0 && rect.y+rect.height<620 && rect.x+rect.width<=width);
    await p.click('#apply-update');
    assert.match(await p.textContent('#update-result'),/請先儲存/);
    assert.equal(await p.inputValue('#title'),'示範職稱');
  }
});
async function shot(p,file){
  if(process.env.OPTIONS_SHOTS)await p.screenshot({path:'.qa114-'+file+'.png'});
}
test('設定分類、跨頁修改、定位、展開及儲存', async t=>{
  const p=await open(t);
  assert.equal(await p.locator('.page:visible').count(),1);
  await p.click('#save');
  await p.locator('#msg.ok').waitFor();
  await p.reload();
  await p.locator('#check-update').waitFor();
  await shot(p,'main');
  await p.locator('#preview button').nth(6).click();
  assert.equal(await p.locator('#tpl-list .tpl').nth(6).locator('textarea:focus').count(),1);
  await go(p,'me');
  await go(p,'tpl');
  await shot(p,'tpl');
  await p.fill('.tpl:first-child textarea','示範的設定內容');
  await p.click('#add-tpl');
  const last=p.locator('#tpl-list .tpl:last-child');
  assert.ok(await last.locator('input').first().isVisible());
  await last.locator('input').first().fill('新範本');
  await last.locator('summary').click();
  await go(p,'contacts');
  await p.click('#save');
  assert.equal(await last.locator('textarea:focus').count(),1);
  await last.locator('textarea').fill('第二個示範');
  await go(p,'review');
  await p.fill('#review-co .emgrp-row:first-child textarea','已閱。');
  await go(p,'web');
  await p.fill('#create-url','https://invalid.example/');
  await go(p,'io');
  await p.click('#save');
  assert.equal(await p.locator('#create-url:focus').count(),1);
  await p.fill('#create-url','');
  await go(p,'cls');
  await p.click('#save');
  await p.locator('#msg.ok').waitFor();
  await p.reload();
  await p.locator('#sec-cls').waitFor();
  assert.equal(await p.locator('.tpl:first-child textarea').inputValue(),'示範的設定內容');
  assert.equal(await last.locator('textarea').inputValue(),'第二個示範');
  assert.equal(await p.locator('#review-co .emgrp-row:first-child textarea').inputValue(),'已閱。');
  await p.click('#tour-open');
  const visited=new Set();
  const count=Number((await p.textContent('#tut-tag')).split('/').pop());
  for(let step=1;step<=count;step++){
    assert.equal(await p.textContent('#tut-tag'),'步驟 '+step+' / '+count);
    visited.add(await p.locator('[id^="sec-"]:visible').first().getAttribute('id'));
    await p.click('#tut-next');
  }
  for(const id of ['me','tpl','contacts','review','cls','web','mail','io'])assert.ok(visited.has('sec-'+id));
  assert.equal(await p.isVisible('#tut-next'),false);
  assert.ok(await p.locator('#sec-me').isVisible());
  await p.click('#help-open');
  await p.click('#sec-feedback summary');
  assert.ok(await p.locator('#sec-feedback p').first().isVisible());
  await p.keyboard.press('Escape');
  await p.click('[data-director-preset="acad_dir"]');
  await p.click('#preview button:first-of-type');
  assert.equal(await p.locator('#review-check textarea:focus').count(),1);
  await p.locator('#review-check textarea').first().fill('');
  await go(p,'me');
  await p.click('#preview button:first-of-type');
  assert.ok(await p.locator('#review-check textarea').nth(1).evaluate(e=>e===document.activeElement));
  await p.click('#reload');
  await go(p,'me');
  assert.equal(await p.inputValue('#title'),'教學組長');
});
test('收合的規則可定位，範本複製、上移及插入時間後保留焦點',async t=>{
  const p=await open(t);
  await go(p,'cls');
  await p.click('.default-rules summary');
  const rule=p.locator('#base-rule-list textarea').first();
  await rule.fill('');
  await p.click('.default-rules summary');
  await go(p,'tpl');
  await p.keyboard.press('Control+s');
  assert.equal(await rule.evaluate(e=>e===document.activeElement),true);
  await rule.fill('測試規則');
  await go(p,'tpl');
  const card=p.locator('#tpl-list .tpl');
  await card.first().getByRole('button',{name:'複製'}).click();
  assert.ok(await card.nth(1).locator('textarea').isVisible());
  await card.nth(1).getByRole('button',{name:/上移/}).click();
  assert.match(await card.first().locator('summary').innerText(),/複製/);
  await card.first().getByRole('button',{name:/時間/}).click();
  assert.match(await card.first().locator('textarea').inputValue(),/\{時間\}/);
  await p.keyboard.press('Control+s');
  await p.locator('#msg.ok').waitFor();
});
test('大小螢幕和深色模式，八類設定均無橫向溢出，儲存鍵固定可見', async t=>{
  const p=await open(t);
  for(const width of [1440,1140,920,768,390,320]){
    await p.setViewportSize({width,height:width>840?900:820});
    for(const id of ['me','tpl','contacts','review','cls','web','mail','io']){
      await go(p,id);
      if(id==='cls'&&width===1440){
        await p.click('.default-rules summary');
        await p.click('#add-rule');
      }
      if(id==='contacts'&&width===1440)await p.click('#add-contact');
      if(id==='mail'&&width===1440)await p.click('#add-emgrp');
      if(id==='me'&&width===390)await shot(p,'mobile');
      if(id==='me'&&width===1440)await shot(p,'welcome');
      if(id==='review'&&width===1140)await shot(p,'reviews');
      const dims=await p.evaluate(()=>{
        const sec=document.querySelector('.page:not([hidden])');
        return [sec.id,document.documentElement.scrollWidth,innerWidth,document.querySelector('#save').getBoundingClientRect().bottom<=innerHeight,sec.scrollWidth<=sec.clientWidth+1];
      });
      assert.deepEqual(dims,['sec-'+id,width,width,true,true],JSON.stringify(dims));
    }
  }
  await p.setViewportSize({width:1300,height:850});
  await go(p,'me');
  await p.click('#theme-toggle');
  assert.equal(await p.locator('html').getAttribute('data-theme'),'dark');
  await shot(p,'dark');
});
