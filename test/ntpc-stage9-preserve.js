// 固定第 8 步可見功能的最低集合。另有端到端模擬驗證按鈕行為。
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const read = name => readFileSync(path.join(__dirname,'../extension',name),'utf8');
const manifest = JSON.parse(read('manifest.json'));
function controls(t, page, ids) {
  const w = new JSDOM(read(page)).window;
  t.after(()=>w.close());
  for (const key of ids.split(' ')) {
    const found = w.document.querySelectorAll('#'+key);
    assert.equal(found.length,1,page+' 控制項 '+key);
    assert.ok(found[0].matches('a,button,input,textarea,select'));
  }
  for (const script of w.document.querySelectorAll('script[src]')) {
    const src = script.getAttribute('src');
    assert.doesNotMatch(src,/^(?:[a-z]+:|\/)|\.\./i);
    assert.ok(read(src).length);
  }
}
test('本機 PDF、手動編輯、示範、清除、無障礙、複製、通知和行程與新模擬並存',t=>{
  controls(t,'local-preview.html','file demo reset practiceFill title body preview html text email calendar simulateReview simulateSerial simulateParallel');
});
test('保留職務、個人範本、檔號、按鈕設定、群組、匯入匯出、教學和設定按鈕', t=>{
  controls(t,manifest.options_ui.page,'office title create-url test-create-url save-copy add-rule add-cls add-tpl add-suggested apply-chief export import export-with-groups import-file add-emgrp reload save help-open theme-toggle tour-open');
});
test('正式頁面保留試填、檔案、原函及單純填入入口，模擬檔案不掛入正式頁面',()=>{
  for (const entry of manifest.content_scripts) {
    for (const script of entry.js) {
      assert.ok(read(script).length);
      assert.ok(!['demo-pdf.js','local-preview.js'].includes(script));
    }
  }
  const clerk = read('odis.js');
  for (const name of ['擬辦預覽','核對電子檔','對照已開啟的原函','試填公告','複製擬辦']) assert.ok(clerk.includes(name),name);
  const rpage = read('panel.js').split('function installRPage()')[1];
  for (const name of ['正式發布','清空待附檔']) assert.ok(rpage.includes(name),name);
  const speed = read('edms.js').split('function mountSpeed()')[1];
  for (const name of ['常用擬辦','個人意見草稿','清除本案','重讀本案','填入個人意見','複製擬辦','填入並存檔','範本快填']) assert.ok(speed.includes(name),name);
  assert.ok(!speed.includes('window.confirm('));
});

test('保留清單簽辦、只填入偏好、受會快填、清單工具與附件操作',()=>{
  const [list,,editor]=manifest.content_scripts;
  const labels={
    'ntpc-menu.js':['主辦自動傳送','僅填入','簽辦'],
    'ntpc-review.js':['敬悉','本處室無意見','配合辦理','同意會辦','快填意見','複製草稿'],
    'ntpc-list-tools.js':['複製清單','精簡','隱藏','文號＋主旨'],
    'ntpc-files.js':['匯出 PDF','下載全部來文附件','核對檔名與大小'],
    'ntpc-local-files.js':['選資料夾並另存附件']
  };
  for(const [module,actions] of Object.entries(labels)){
    const bundle=module.includes('files')?editor:list;
    assert.ok(bundle.js.includes(module),module);
    const source=read(module);
    for(const action of actions)assert.ok(source.includes(action),action);
  }
  assert.ok(read('background.js').includes("importScripts('ntpc-launch.js')"));
});
