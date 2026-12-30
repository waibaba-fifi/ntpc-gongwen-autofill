// 以 node test/ntpc-stage4.js 執行。全部使用記憶體中的瀏覽器介面和虛構資料。
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM, VirtualConsole } = require('jsdom');
const read = (file) => fs.readFileSync(path.join(__dirname, '../extension', file), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const school = 'https://www.chshs.ntpc.edu.tw';
const rpage = school + '/platform/home.php';
const docHost = 'https://doc2-4.ntpc.gov.tw';
const tick = () => new Promise((resolve) => setImmediate(resolve));
function settings() {
  const ctx = vm.createContext({});
  for (const file of ['edition.js', 'sign-templates.js']) vm.runInContext(read(file), ctx);
  return ctx;
}

test('只允許 storage、downloads、alarms、scripting 、公文主機及按校申請的選用主機，送件腳本限指定流程頁及最上層視窗', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.match(manifest.version, /^1\.9\.63\.\d+$/);
  assert.equal(manifest.version_name, manifest.version + ' 新北版');
  assert.match(manifest.name, /新北版/);
  assert.deepEqual(manifest.permissions, ['storage','downloads','alarms','scripting']);
  assert.deepEqual(manifest.host_permissions.sort(), [docHost + '/*'].sort());
  assert.equal(manifest.optional_permissions, undefined);
  assert.deepEqual(manifest.optional_host_permissions, ['https://*.ntpc.edu.tw/*']);
  const withQuery = (...urls) => urls.flatMap(url => [url, url + '?*']);
  const group = (matches, js, all_frames = false) => ({ matches, js, all_frames, run_at: 'document_idle' });
  // 逐組核對路徑、腳本順序及框架範圍，避免將流程視窗腳本掛入待辦清單或舊版頁面。
  assert.equal(manifest.content_scripts[3].all_frames, false);
  assert.deepEqual(manifest.content_scripts.map(entry => ({ all_frames: false, ...entry })), [
    group(withQuery(docHost + '/NTPC_SOD20/OD40/OD4000040_2.ASPX', docHost + '/NTPC_SOD20/OD40/OD4000080_2.ASPX'),
      ['edition.js', 'sign-templates.js', 'parser.js', 'notice.js', 'ntpc-stats.js', 'ntpc-notify.js', 'ntpc-menu.js', 'ntpc-review.js', 'ntpc-review-batch.js', 'ntpc-list-tools.js', 'ntpc-archive.js', 'ntpc-archive-ui.js', 'odis.js'], true),
    group(withQuery(docHost + '/ntpc_sod20/OdFoot.aspx', docHost + '/ntpc_sod20/ODCM/ODEDInf.aspx'),
      ['edition.js'], true),
    group(withQuery(docHost + '/SPEED30/SUPERDESK/SUPERDESK/Editor'),
      ['edition.js', 'sign-templates.js', 'parser.js', 'notice.js', 'ntpc-stats.js', 'ntpc-notify.js', 'speed-reader.js', 'speed-opinion.js', 'speed-flow.js',
        'speed-receipt.js', 'speed-dispatch.js', 'vendor/pdf.worker.min.js', 'vendor/pdf.min.js', 'ntpc-local-files.js', 'notice-files.js', 'ntpc-files.js', 'edms.js']),
    group([docHost + '/NTPC_SOD20/ODCM/ODCMPRESETFLOW.aspx?*', docHost + '/NTPC_SOD20/ODCM/ODCMSETDECISPEED.aspx?*'],
      ['edition.js', 'ntpc-co.js', 'ntpc-route.js']),
    {...group(withQuery(docHost + '/NTPC_SOD20/OdPub/ReportViewer.aspx'), ['ntpc-crystal-post.js']),world:'MAIN'},
    group(withQuery(docHost + '/NTPC_SOD20/OdPub/ReportViewer.aspx'), ['ntpc-crystal.js']),
    {...group(['https://mail.google.com/mail/u/0/*'], ['ntpc-gmail.js']),include_globs:['https://mail.google.com/mail/u/0/*fs=1*tf=1*','https://mail.google.com/mail/u/0/*fs=1*tf=cm*']},
    group(['https://doc2-attach.ntpc.gov.tw/ntpc_sodatt/*'],['ntpc-portal.js']),
  ]);
  for (const file of [manifest.background.service_worker, manifest.options_ui.page,
    ...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon)]) assert.ok(read(file).length);
  // 沒有 DOM 或 Chrome API 時仍能單獨載入，網頁不執行任何工作。
  const context = vm.createContext({});
  vm.runInContext(read('edition.js'), context);
  assert.deepEqual(Object.keys(context), ['GW_EDITION']);
});

test('校網只接受本校固定入口，拒絕不合規的參數、其他站台與登入資訊', () => {
  const ed = settings().GW_EDITION;
  assert.equal(ed.id, 'ntpc-chshs');
  assert.equal(ed.stage, 16);
  assert.equal(ed.documentUrl, docHost + '/ntpc_sod20/OdMainFrame.aspx');
  for (const url of [school, school + '/', school + '/platform', school + '/platform/', rpage]) {
    assert.equal(ed.normalizeCreateUrl(url), rpage);
  }
  for (const url of ['', null, {}, school.replace('https:', 'http:'), school + '.invalid/',
    'https://other.example.invalid/', school + '/platform/other.php', rpage + '?example=1',
    rpage + '#section', school.replace('https://', 'https://sample@')]) {
    assert.equal(ed.normalizeCreateUrl(url), '');
  }
  assert.equal(ed.announcement.defaultMode, 'preview');
  assert.equal(ed.announcement.enabled, true);
  assert.equal(ed.announcement.publish.verified, false); // 正式站尚未提交驗證
  assert.equal(ed.announcement.publish.enabled, true);
  assert.ok(Object.isFrozen(ed.announcement.publish));
  assert.equal(Object.keys(ed.announcement.categories).length, 9);
  assert.equal(ed.announcement.preview.label, '試填公告');
  assert.equal(ed.announcement.preview.attach || ed.announcement.preview.submit, false);
  assert.equal(ed.announcement.publish.label, '正式發布');
  assert.ok(ed.announcement.publish.attach && ed.announcement.publish.requiresExplicitClick);
});

test('教學組長十項主旨建議、無關主旨及有多重關鍵字的公假', () => {
  const ctx = settings();
  const cases = {
    教師研習: '轉知教師增能工作坊', 學生競賽: '學生科展徵件',
    公假申請: '請核予參加研習人員公假', 派員出席: '敬請派員參加說明會',
    敘獎: '請辦理敘獎', 經費核結: '補助款結報作業', 資料填報: '請填報人數',
    課程計畫: '課程計畫修正', 課務安排: '校慶補課調課通知', 一般存查: '函復備查',
  };
  const recommend = (s) => ctx.GW_RECOMMEND_TEMPLATE(ctx.GW_SIGN_TEMPLATES, s);
  for (const [name, subject] of Object.entries(cases)) assert.equal(recommend(subject)?.label, name);
  assert.equal(recommend('無關的示例文字'), null);
  assert.equal(recommend(''), null);
});

test('保留自訂內容及前導零，舊設定不能啟用送件或發布', () => {
  const ctx = settings();
  const raw = {
    title: '教學組長', classes: [{ cls: '007', caseNo: '03' }],
    templates: [{ label: '示例', text: '擬陳閱。', level: '第一層決行', autoSend: true }],
    uiButtons: { sign: true, archive: true, post: true }, allowDecisionSend: true, signAutoSend: true,
    createUrl: 'https://other.example.invalid', pendingSign: {}, announcement: { enabled: true },
  };
  const safe = ctx.GW_EDITION.sanitizeConfig(raw);
  assert.equal(safe.createUrl, '');
  assert.equal(safe.templates[0].level, '');
  for (const key of ['signAutoSend', 'pendingSign', 'announcement']) assert.ok(!(key in safe));
  assert.ok(!('autoSend' in safe.templates[0]));
  ctx.GW_APPLY_CONFIG(raw);
  assert.equal(ctx.GW_FILE_CLASSES[0].cls, '007');
  assert.equal(ctx.GW_FILE_CLASSES[0].caseNo, '03');
  assert.ok(!ctx.GW_ALLOW_DECISION_SEND && !ctx.GW_CONFIGURED && ctx.GW_DRAFT_READY);
  assert.deepEqual({...ctx.GW_UI_BUTTONS},{post:true,save:true,email:true,sign:true,archive:true});
  ctx.GW_APPLY_CONFIG({uiButtons:{post:false,archive:false}});
  assert.deepEqual({...ctx.GW_UI_BUTTONS},{post:false,save:true,email:true,sign:true,archive:false});
  assert.equal(ctx.GW_ALLOW_DECISION_SEND,false);
  ctx.GW_APPLY_CONFIG({ ...raw, classes: [] });
  ctx.GW_APPLY_CONFIG({ templates: [{ label: '', text: '' }] });
  assert.equal(ctx.GW_FILE_CLASSES.length, 0);
  assert.equal(ctx.GW_SIGN_TEMPLATES[0].text,ctx.GW_EDITION.defaults.templates[0].text);
});

test('安裝只開本機設定，更新與背景啟動不續辦，所有未開放操作均拒絕', async () => {
  const handlers = {};
  const imports = [];
  const on = (key) => ({ addListener: (f) => { assert.ok(!handlers[key]); handlers[key] = f; } });
  const removed = new Set();
  let opened = 0;
  const ctx = vm.createContext({
    chrome: {
      storage: { local: { remove: async (keys) => keys.forEach((k) => removed.add(k)) } },
      runtime: { onInstalled: on('install'), onStartup: on('start'), onMessage: on('message'),
        openOptionsPage: async () => { opened++; } },
      action: { onClicked: on('toolbar') },
    },
    importScripts: (...files) => files.forEach((file) => {
      vm.runInContext(read(file), ctx);
      imports.push(file);
    }),
  });
  vm.runInContext(read('background.js'), ctx);
  assert.deepEqual(imports, ['edition.js', 'parser.js', 'ntpc-draft-store.js', 'ntpc-draft-worker.js', 'ntpc-downloads.js', 'ntpc-stats.js', 'ntpc-launch.js', 'ntpc-broker.js','ntpc-archive.js','ntpc-archive-worker.js','ntpc-portal.js']);
  await handlers.start();
  await handlers.install({ reason: 'update' });
  assert.equal(opened, 0);
  for (const k of ['pendingSign', 'pendingSendOnly', 'pendingArchive', 'archiveBatch', 'pendingHandoff', 'signAutoSend']) {
    assert.ok(removed.has(k));
  }
  assert.ok(!removed.has('gwConfig'));
  await handlers.install({ reason: 'install' });
  await handlers.toolbar();
  assert.equal(opened, 2);
  for (const type of ['GW_HANDOFF', 'GW_TAKE', 'GW_TRUSTED_CLICK', 'GW_CONVERT', 'GW_PROBE_CONVERT',
    'GW_CLOSE_EDITOR', 'GW_OPEN_SCHOOL_CREATE', 'GW_APPLY_UPDATE', 'GW_CHECK_UPDATE', 'GW_SAVE_EMAIL_FILES',
    'GW_OPEN_OPTIONS', 'GW_PREPARE_EMAIL', 'GW_EMAIL_FROM_TEXT', 'UNKNOWN']) {
    let reply;
    handlers.message({ type, action: 'post' }, {}, (r) => { reply = r; });
    assert.equal(reply?.ok, false);
    assert.equal(reply?.code, 'STAGE_DISABLED');
  }
  assert.equal(opened, 2);
});

async function options(t, old, legacy, extra={}) {
  const errors = [], writes = [], data = { gwConfig: old, saveCopy:legacy };
  const vc = new VirtualConsole();
  vc.on('jsdomError', (err) => errors.push(err.message));
  const dom = new JSDOM(read('options.html'), {
    url: 'https://local.example.invalid/options.html', runScripts: 'outside-only',
    pretendToBeVisual: true, virtualConsole: vc,
  });
  const w = dom.window;
  t.after(() => { w.close(); assert.deepEqual(errors, []); });
  w.Element.prototype.scrollIntoView = () => {};
  w.scrollTo = () => {};
  w.localStorage.setItem('gwTourDone', '1');
  const blocked = () => { errors.push('Unexpected network or page operation'); };
  w.fetch = w.open = w.XMLHttpRequest.prototype.open = blocked;
  w.chrome = {
    runtime: { getManifest: () => manifest, sendMessage: blocked, ...extra.runtime },
    storage: {
      local: { get: async (k) => ({ [k]: data[k] }), set: async (v) => {
        Object.assign(data, structuredClone(v));
        writes.push(...Object.keys(v));
      } },
      onChanged: { addListener(fn) {extra.listeners?.push(fn);} },
    },
  };
  if(extra.tabs)w.chrome.tabs=extra.tabs;
  if(extra.catalog)data.ntpcArchiveCatalogV1=extra.catalog;
  if(extra.apply){
    const btn=w.document.querySelector('#apply-update');
    btn.addEventListener=(type,fn)=>{if(type==='click')extra.apply.click=()=>fn({isTrusted:true});};
  }
  const $ = (sel) => w.document.querySelector(sel);
  const all = (sel) => [...w.document.querySelectorAll(sel)];
  const input = (sel, v) => { $(sel).value = v; $(sel).dispatchEvent(new w.Event('input', { bubbles: true })); };
  const scripts = all('script').map((s) => s.getAttribute('src'));
  assert.deepEqual(scripts, ['edition.js', 'sign-templates.js', 'options.js']);
  for (const src of scripts) w.eval(read(src));
  await tick();
  return { $, all, input, data, writes, w };
}

test('操作導覽走過全部設定分頁，可返回與跳過，沒有寫入設定',async t=>{
  for(const update of [false,true]){
    const runtime=update?{id:'demo',sendMessage:async()=>({status:'current'})}:{};
    const {w,$,all,writes}=await options(t,undefined,false,{runtime});
    w.matchMedia=()=>({matches:true});
    const steps=update?15:14;
    $('#tour-open').click();
    const pages=new Set(),titles=new Set();
    for(let i=1;i<=steps;i++){
      assert.equal($('#tut-tag').textContent,'步驟 '+i+' / '+steps);
      pages.add($('.page:not([hidden])').id);
      titles.add($('#tut-title').textContent);
      assert.equal(all('.tut-dot.active').length,1);
      if(i===5){
        assert.equal($('#review-settings').open,true);
        $('#tut-prev').click();
        assert.equal($('#sec-contacts').hidden,false);
        $('#tut-next').click();
      }
      $('#tut-next').click();
    }
    assert.equal(titles.size,steps);
    assert.equal(titles.has('更新 GitHub 下載版'),update);
    assert.deepEqual(pages,new Set(all('.page').map(el=>el.id)));
    assert.ok(!$('#tut-overlay').classList.contains('show'));
    $('#tour-open').click();
    $('#tut-skip').click();
    assert.ok(!$('#tut-overlay').classList.contains('show'));
    assert.deepEqual(writes,[]);
  }
});

test('公務雲查詢兩頁 162 筆逐字對照，保留分類號、標點、原字及前導零',()=>{
  const ed=settings().GW_EDITION, pairs=[...ed.archiveMenu({},[]).all];
  const hash=rows=>Array.from(rows.map(a=>a.join(' ')).join('\n')).reduce((a,c)=>(31*a+c.codePointAt(0))>>>0,0);
  assert.equal(pairs.length,162);
  assert.equal(hash(pairs.slice(0,100)),2846896653);
  assert.equal(hash(pairs.slice(100)),3550327225);
  assert.equal(pairs[0][0],'0101');
  assert.equal(pairs.at(-1)[0],'99');
});
test('設定頁依公務雲目錄顯示分類，自訂及不同職務的選擇分別保存',async t=>{
  const catalog=[{cls:'0021',name:'範例分類'},{cls:'1102',name:'全盤教育計畫'},{cls:'1109',name:'教師專業成長'}];
  const f=await options(t,undefined,false,{catalog});
  const select=(v)=>{
    const pick=f.$('#cls-list select');
    pick.value=v;
    pick.dispatchEvent(new f.w.Event('change',{bubbles:true}));
  };
  assert.match(f.$('#catalog-source').textContent,/163 項分類/);
  if(!f.$('#catalog-all').hidden)f.$('#catalog-all').click();
  assert.match(f.$('#cls-list select').textContent,/0021 範例分類/);
  select('1109');
  f.$('#apply-chief').click();
  assert.equal(f.$('#cls-list select').value,'');
  if(!f.$('#catalog-all').hidden)f.$('#catalog-all').click();
  select('0021');
  f.$('[data-role-preset="teaching"]').click();
  assert.equal(f.$('#cls-list select').value,'1109');
  f.$('#save').click();
  await tick();
  assert.deepEqual(f.data.gwConfig.classes,[{cls:'1109',name:'教師專業成長',caseNo:''}]);
  const g=await options(t,f.data.gwConfig,false,{catalog});
  g.$('#apply-chief').click();
  assert.equal(g.$('#cls-list select').value,'0021');
  assert.equal(g.$('#cls-list .cls-custom').hidden,true);
  select('*');
  assert.equal(f.$('#cls-list .cls-custom').hidden,false);
});
test('關鍵字分類可新增、排序、刪除、跨處室選號，儲存後依職務分開還原',async t=>{
  const f=await options(t);
  const add=(terms,cls)=>{
    f.$('#add-rule').click();
    const row=f.$('#rule-list').lastElementChild;
    const input=row.querySelector('input'),select=row.querySelector('select');
    input.value=terms;input.dispatchEvent(new f.w.Event('input'));
    select.value=cls;select.dispatchEvent(new f.w.Event('change'));
    assert.equal(select.value,cls);
  };
  add('工作坊，研習','1109');
  assert.doesNotMatch(f.$('#rule-list select').textContent,/2203 交通安全/);
  f.$('#catalog-all').click();
  add('交通安全','2203');
  f.$('#catalog-all').click();
  f.$('#rule-list .rule-row:last-child button').click();
  assert.equal(f.$('#rule-list select').value,'2203');
  add('刪除示範','1102');
  f.$('#rule-list .rule-row:last-child .danger').click();
  f.$('#apply-chief').click();
  assert.equal(f.$('#rule-list').childElementCount,0);
  f.$('#catalog-all').click();
  add('校長會議','91');
  f.$('#save').click();
  await tick();
  assert.deepEqual(f.data.gwConfig.classRules,[{keywords:'校長會議',cls:'91'}]);
  const g=await options(t,f.data.gwConfig);
  g.$('[data-role-preset="teaching"]').click();
  const rows=()=>[...g.$('#rule-list').children].map(r=>[r.querySelector('input').value,r.querySelector('select').value]);
  assert.deepEqual(rows(),[['交通安全','2203'],['工作坊、研習','1109']]);
  g.$('#rule-list .rule-row:first-child button:nth-child(2)').click();
  assert.deepEqual(rows(),[['工作坊、研習','1109'],['交通安全','2203']]);
  g.$('#rule-list .rule-row:last-child .danger').click();
  g.$('#rule-list .rule-row:last-child .danger').click();
  g.$('#save').click();
  await tick();
  assert.deepEqual(g.data.gwConfig.classRules,[]);
  assert.equal(g.data.gwConfig.classProfiles[0].classRules[0].cls,'91');
});
test('舊版個人規則排在預設前面，預設可編輯、刪除、跨職務儲存和重新開啟',async t=>{
  const custom=[{keywords:'講座',cls:'1102'}];
  const f=await options(t,{office:'教務處',title:'教學組長',classes:[],classRules:custom,templates:[{label:'示範',text:'示範'}]});
  const row=g=>g.all('#base-rule-list .base-rule').find(r=>r.querySelector('textarea').value.includes('研習'));
  assert.equal(f.$('#rule-list input').value,'講座');
  assert.match(row(f).querySelector('textarea').value,/工作坊/);
  assert.equal(row(f).querySelector('select').value,'1109');
  f.input('#base-rule-list .base-rule:nth-child(2) textarea','研習、研討');
  const select=row(f).querySelector('select');
  select.value='1103';select.dispatchEvent(new f.w.Event('change'));
  f.$('#base-rule-list .danger').click();
  const office=f.$('#office');
  office.value='學務處';office.dispatchEvent(new f.w.Event('change'));
  assert.equal(row(f).querySelector('select').value,'1109');
  assert.match(row(f).querySelector('textarea').value,/工作坊/);
  while(f.$('#base-rule-list .danger'))f.$('#base-rule-list .danger').click();
  f.input('#title','測試組長');
  assert.equal(f.all('#base-rule-list .base-rule').length,8);
  f.$('#save').click();await tick();
  const saved=f.data.gwConfig;
  const teaching=saved.classProfiles.find(p=>p.office==='教務處');
  assert.deepEqual(teaching.classRules,custom);
  assert.equal(teaching.baseRules.length,7);
  assert.equal(teaching.baseRules.some(r=>r.id==='funds'),false);
  assert.deepEqual(teaching.baseRules.find(r=>r.id==='training'),{id:'training',cls:'1103',keywords:'研習、研討'});
  const g=await options(t,saved);
  g.input('#title','教學組長');
  assert.equal(g.all('#base-rule-list .base-rule').length,0);
  g.$('#office').value='教務處';g.$('#office').dispatchEvent(new g.w.Event('change'));
  assert.equal(row(g).querySelector('select').value,'1103');
  assert.equal(row(g).querySelector('textarea').value,'研習、研討');
  assert.equal(g.$('#rule-list input').value,'講座');
  g.$('#save').click();await tick();
  g.w.GW_APPLY_CONFIG(g.data.gwConfig);
  g.w.eval(read('ntpc-archive.js'));
  const auto=s=>g.w.GW_NTPC_ARCHIVE.suggestion(s,{byTopic:{training:'1109'}});
  assert.equal(auto('研討').preferred,'1103');
  assert.equal(auto('工作坊').standard,'');
  assert.equal(auto('講座').preferred,'1102');
  assert.deepEqual(g.data.gwConfig.classProfiles.find(p=>p.title==='教學組長').baseRules,[]);
});
test('切換八個處室套用核對過的號段，分類沒有交錯或遺漏，沒有預選任一項',async t=>{
  const f=await options(t),office=f.$('#office'),seen=new Set();
  const groups={
    '教務處':[25,'11 12 13 14'],'圖書館':[4,'15'],'學務處':[24,'21 22 23 24 25'],
    '總務處':[23,'31 32 33 34'],'輔導室':[9,'41 42'],'人事室':[39,'51 52 53 54 55 56 57'],
    '會計室':[6,'61 62'],'校長室':[15,'01 02 91 92 99']
  };
  for(const [name,[n,expected]] of Object.entries(groups)){
    office.value=name;office.dispatchEvent(new f.w.Event('change'));
    const select=f.$('#cls-list select');
    assert.equal(select.value,'');
    assert.deepEqual(f.all('#base-rule-list select').map(el=>el.value),['1102','1109','1104','1106','1108','1105','1105','1103']);
    const ids=Array.from(select.options,o=>o.value).filter(v=>/^\d+$/.test(v));
    assert.equal(ids.length,n,name);
    assert.equal([...new Set(ids.map(v=>v.slice(0,2)))].join(' '),expected);
    for(const id of ids){assert.equal(seen.has(id),false);seen.add(id);}
    f.$('#catalog-all').click();
    assert.equal(f.$('#cls-list select').options.length,164);
  }
  const extras=Array.from(f.$('#cls-list select').options,o=>o.value).filter(v=>/^\d+$/.test(v)&&!seen.has(v));
  assert.equal(extras.length,17);
  assert.equal([...new Set(extras.map(v=>v.slice(0,2)))].join(' '),'71 81 82');
  assert.deepEqual(f.writes,[]);
});
test('首次載入保留原教務分類，切換處室採用各自的清單，跨處室選項也保留',async t=>{
  const f=await options(t);
  const picker=()=>f.$('#cls-list select');
  const choose=value=>{
    picker().value=value;
    picker().dispatchEvent(new f.w.Event('change'));
  };
  assert.match(picker().textContent,/1102 全盤教育計畫/);
  assert.doesNotMatch(picker().textContent,/2203 交通安全/);
  f.$('#catalog-all').click();
  assert.equal(picker().options.length,164);
  choose('91');
  f.$('#catalog-all').click();
  assert.equal(picker().value,'91');
  const office=f.$('#office');
  office.value='學務處';office.dispatchEvent(new f.w.Event('change'));
  assert.equal(picker().value,'');
  choose('2203');
  assert.equal(picker().value,'2203');
  office.value='教務處';office.dispatchEvent(new f.w.Event('change'));
  assert.equal(picker().value,'91');
  office.value='學務處';office.dispatchEvent(new f.w.Event('change'));
  assert.equal(picker().value,'2203');
  assert.doesNotMatch(picker().textContent,/1102 全盤教育計畫/);
  f.$('#save').click();
  await tick();
  assert.equal(f.data.gwConfig.classes[0].cls,'2203');
  assert.equal(f.data.gwConfig.classProfiles[0].classes[0].cls,'91');
});
test('設定頁只顯示已核實的更新成功與實際版本，保留清單重接提醒',async t=>{
  for(const status of ['current','reconnect']){
    const runtime={id:'demo',sendMessage:async()=>({status,updated:manifest.version})};
    const f=await options(t,undefined,false,{runtime});
    assert.ok(f.$('#update-version').textContent.includes('更新成功') && f.$('#update-version').textContent.includes('目前版本 '+manifest.version));
    assert.ok(f.$('#local-update').classList.contains('updated'));
    assert.match(f.$('#update-result').textContent,status==='current'?/保留原有設定/:/重新開啟公文清單/);
    assert.equal(f.$('#apply-update').hidden,true);
    assert.deepEqual(f.writes,[]);
  }
  const runtime={id:'demo',sendMessage:async()=>({status:'current',updated:'1.9.63.88'})};
  const f=await options(t,undefined,false,{runtime});
  assert.doesNotMatch(f.$('#update-version').textContent,/更新成功/);
});
test('有新版提醒，設定未存不能套用，檢查更新不重載，套用期間鎖住編輯',async t=>{
  const calls=[],apply={},listeners=[];
  const version='1.9.63.107';
  const runtime={id:'demo',sendMessage:async msg=>{
    calls.push({...msg});
    return {status:msg.action==='check'?'current':'waiting',version,reason:'校網公告已選擇附件，請先完成這份稿件。'};
  }};
  const f=await options(t,undefined,false,{runtime,apply,listeners});
  assert.ok(f.$('#update-version').textContent.includes(manifest.version));
  assert.equal(f.$('#apply-update').hidden,true);
  f.$('#check-update').click();
  await tick();
  for(const fn of listeners)fn({ntpcAutoUpdateV1:{newValue:{status:'waiting',version}}},'local');
  assert.ok(f.$('#update-result').textContent.includes('有新版 '+version));
  assert.equal(f.$('#apply-update').hidden,false);
  f.input('#title','測試職務');
  apply.click();
  assert.match(f.$('#update-result').textContent,/先儲存/);
  assert.deepEqual(calls.map(m=>m.action),['check','check']);
  f.$('#reload').click();
  await tick();
  apply.click();
  assert.equal(f.w.document.body.inert,true);
  await tick();
  assert.equal(f.w.document.body.inert,false);
  assert.deepEqual(calls.at(-1),{type:'NTPC_OPTIONS_UPDATE',action:'apply',version});
  assert.match(f.$('#update-result').textContent,/校網公告已選擇附件/);
  for(const fn of listeners)fn({ntpcAutoUpdateV1:{newValue:{status:'waiting',version}}},'local');
  assert.match(f.$('#update-result').textContent,/校網公告已選擇附件/);
  assert.deepEqual(f.writes,[]);
});

test('離線設定頁無檔號可存，切換 11 個職務保留自訂內容與空白案次', async (t) => {
  const { $, all, input, data, writes } = await options(t);
  assert.equal($('#office').value, '教務處');
  assert.equal($('#title').value, '教學組長');
  assert.equal($('#create-url').value, '');
  assert.equal(all('#tpl-list .tpl').length, 10);
  assert.ok(all('#cls-list input').every((el) => !el.value));
  assert.equal(all('[type=submit]').length, 0);
  assert.ok(!$('#allow-decision-send'));
  assert.deepEqual(writes, []);
  const custom = '擬彙整研習資訊，轉知各領域。';
  input('#tpl-list .tpl textarea', custom);
  const roles = all('#apply-chief,[data-role-preset],[data-director-preset]');
  assert.equal(roles.length, 11);
  for (const role of roles) {
    role.click();
    assert.ok(all('#tpl-list textarea').some((el) => el.value === custom));
    assert.ok($('#title').value && $('#office').value);
    assert.equal($('#create-url').value, '');
  }
  $('[data-role-preset="teaching"]').click();
  assert.equal(all('#tpl-list .tpl').length, 10);
  $('#save').click();
  await tick();
  assert.deepEqual(writes, ['gwConfig']);
  assert.deepEqual(data.gwConfig.classes, []);
  assert.ok(data.gwConfig.templates.some((x) => x.text === custom));
  assert.ok(data.gwConfig.templates.every((x) => !x.level));
  assert.equal(data.gwConfig.allowDecisionSend, false);
  $('#env-check-btn').click();
  assert.match($('#env-check-result').textContent, /10/);
});

test('承辦會辦意見可編輯、新增、刪除，儲存後連動同職務清單且可清空',async t=>{
  const f=await options(t);
  assert.deepEqual(f.all('#review-co input').map(x=>x.value),['敬悉','知悉','本處室無意見','配合辦理','同意會辦']);
  f.$('#review-co button').click();
  f.input('#review-co textarea','知悉，依限辦理。');
  f.$('#add-review-co').click();
  f.input('#review-co > :last-child input','協助');
  f.input('#review-co > :last-child textarea','本組協助辦理。');
  f.$('#save').click();await tick();
  const g=await options(t,f.data.gwConfig);
  assert.equal(g.$('#review-co textarea').value,'知悉，依限辦理。');
  assert.equal(g.w.GW_REVIEW_TEMPLATES.co.at(-1).text,'本組協助辦理。');
  while(g.$('#review-co button'))g.$('#review-co button').click();
  g.$('#save').click();await tick();
  const h=await options(t,g.data.gwConfig);
  assert.equal(h.w.GW_REVIEW_TEMPLATES.co.length,0);
  assert.equal(h.$('#review-co textarea'),null);
});
test('問題回報只複製固定文字、版本及已知代碼，無法把錯誤原文或設定帶入',async t=>{
  const f=await options(t);
  assert.ok(f.$('#problem-copy .gw-copy-problem'));
  const ed=f.w.GW_EDITION;
  const unsafe='1159900001 內部意見 檔案.pdf https://example.org';
  const msg=ed.problemText(unsafe,unsafe);
  assert.ok(msg.includes(f.w.chrome.runtime.getManifest().version));
  assert.doesNotMatch(msg,/1159900001|內部意見|檔案|example/);
  for(const [why,step] of [['公告分類尚未載入','選取公告分類'],['找不到新增入口','開啟新增公告'],['新增資訊尚未就緒','載入新增資訊'],['新稿已有資訊','保留現有新稿']]){
    const report=ed.problemText('notice',ed.noticeReason({message:why+unsafe}));
    assert.ok(report.includes(step));
    assert.doesNotMatch(report,/1159900001|內部意見|檔案.pdf|example/);
  }
  assert.match(ed.problemText('list','route'),/清單簽辦[\s\S]*route/);
  assert.doesNotMatch(ed.problemText('speed','toString'),/toString/);
  assert.deepEqual(f.writes,[]);
});
test('主任兩組常用意見可各自增刪修改，六處室切換及重開仍保留原承辦範本', async t=>{
  const f=await options(t);
  const original=f.all('#tpl-list textarea').map(e=>e.value);
  assert.equal(f.$('#review-settings').open,false);
  const keys=['acad_dir','stud_dir','gen_dir','coun_dir','hr_dir','acct_dir'];
  for(const [i,key] of keys.entries()){
    f.$('[data-director-preset="'+key+'"]').click();
    assert.ok(f.$('#review-settings').open);
    assert.equal(f.$('#review-check textarea').value,'如擬。');
    assert.equal(f.$('#review-co textarea').value,'敬悉。');
    assert.deepEqual(f.all('#tpl-list textarea').map(e=>e.value),original);
    f.input('#review-check textarea','測試核稿'+i);
    f.$('#add-review-co').click();
    f.input('#review-co > :last-child input','群組'+i);
    f.input('#review-co > :last-child textarea','測試會辦'+i);
    f.$('#review-co button').click();
  }
  f.$('#save').click();await tick();
  assert.deepEqual(f.writes,['gwConfig']);
  const g=await options(t,f.data.gwConfig);
  for(const [i,key] of keys.entries()){
    g.$('[data-director-preset="'+key+'"]').click();
    assert.equal(g.$('#review-check textarea').value,'測試核稿'+i);
    assert.equal(g.$('#review-co > :last-child textarea').value,'測試會辦'+i);
    assert.equal(g.$('#review-co textarea').value,'知悉。');
    assert.ok(g.$('#preview').textContent.includes('群組'+i));
  }
  g.$('[data-role-preset="teaching"]').click();
  assert.deepEqual(g.all('#tpl-list textarea').map(e=>e.value),original);
  assert.equal(g.$('#review-settings').open,false);
});

test('拒絕舊校網、網域錯置與設定檔內的自動傳送，儲存時移除工作指令', async (t) => {
  const { $, input, data, writes } = await options(t, {
    title: '教學組長', office: '教務處', templates: [{ label: '自訂', text: '擬依說明辦理。', level: '第一層決行' }],
    classes: [{ cls: '007', name: '示例' }], createUrl: 'https://other.example.invalid/',
    allowDecisionSend: true, pendingSendOnly: true, signAutoSend: true,
  });
  assert.equal($('#create-url').value, '');
  input('#create-url', rpage + '?sample=1');
  $('#save').click();
  await tick();
  assert.deepEqual(writes, []);
  input('#create-url', school);
  $('#test-create-url').click();
  $('#save').click();
  await tick();
  assert.equal(data.gwConfig.createUrl, rpage);
  assert.ok(!data.gwConfig.allowDecisionSend && !data.gwConfig.pendingSendOnly && !data.gwConfig.signAutoSend);
  assert.equal(data.gwConfig.classes[0].caseNo, '');
  assert.equal(data.gwConfig.templates[0].label, '自訂');
  assert.equal(data.gwConfig.templates[0].level, '');
  assert.deepEqual(writes, ['gwConfig']);
});

test('會辦人員有空白列時不能存檔或匯出，避免漏人或改為陳核', async (t) => {
  const { $, input, data, writes, w } = await options(t);
  const co = '#tpl-list .tpl:first-child .co';
  const first = co + ' .co-row:first-child input';
  const second = co + ' .co-row:nth-child(2) input';
  w.confirm = () => assert.fail('儲存會辦設定不另加確認窗');
  w.URL.createObjectURL = () => assert.fail('不應匯出有缺漏的會辦設定');
  $(co + ' input[type=checkbox]').click();
  $('#save').click();
  assert.match($('#msg').textContent, /第 1 位會辦人員/);
  assert.equal(w.document.activeElement, $(first));
  input(first + ':last-child', '  ');
  input(co + ' .co-row label:nth-child(2) input', '人事室');
  $('#export').click();
  assert.match($('#msg').textContent, /第 1 位會辦人員/);
  assert.deepEqual(writes, []);
  input(first, '示範人員甲');
  $(co + ' .co-act button').click();
  input(second, '　');
  $('#save').click();
  assert.match($('#msg').textContent, /第 2 位會辦人員/);
  assert.equal(w.document.activeElement, $(second));
  assert.deepEqual(writes, []);
  input(second, '示範人員乙');
  input(co + ' .co-row:nth-child(2) label:nth-child(2) input', '圖書館');
  $('#save').click();
  await tick();
  assert.deepEqual(writes, ['gwConfig']);
  assert.deepEqual(data.gwConfig.templates[0].coUnits, [
    { unit: '示範人員甲', parent: '人事室' }, { unit: '示範人員乙', parent: '圖書館' },
  ]);
  $(co + ' input[type=checkbox]').click();
  $('#save').click();
  await tick();
  assert.deepEqual(data.gwConfig.templates[0].coUnits, []);
  assert.equal(data.gwConfig.templates[0].coUnit, '');
});

test('舊版只留會辦處室的範本仍能存，補上人員與所屬單位後解除提示', async (t) => {
  const { $, input, data, writes } = await options(t, {
    title: '教學組長', office: '教務處', templates: [{ label: '自訂', text: '擬依說明辦理。', coUnit: '人事室' }],
  });
  assert.equal($('#co-warn-box').hidden, false);
  assert.match($('#co-warn-text').textContent, /一鍵會辦.*所屬單位/);
  $('#save').click();
  await tick();
  assert.deepEqual(writes, ['gwConfig']);
  assert.deepEqual(data.gwConfig.templates[0].coUnits, [{ unit: '人事室', parent: '' }]);
  assert.match($('#msg').textContent, /一鍵會辦.*所屬單位/);
  input('.co-row input', '示範人員甲');
  input('.co-row label:nth-child(2) input', '人事室');
  assert.equal($('#co-warn-box').hidden, true);
  $('#save').click();
  await tick();
  assert.deepEqual(data.gwConfig.templates[0].coUnits, [{ unit: '示範人員甲', parent: '人事室' }]);
});

test('設定備份不帶舊工作或預設收件名單，匯入外站檔案被拒絕，合法範本先預覽再存', async (t) => {
  const { $, data, w, writes } = await options(t, {
    ...settings().GW_EDITION.defaults, pendingSign: {}, signAutoSend: true, gmailAccount:'local@demo.invalid',
    contacts:[{unit:'示範人員甲',parent:'示範處'}],
    emailGroups: [{ name: '示範群組', to: 'demo@example.invalid' }],
  });
  let file;
  w.URL.createObjectURL = (blob) => { file = blob; return 'blob:offline'; };
  w.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = () => {}; // 攔截本機匯出，不產生下載。
  $('#export').click();
  const raw = await new Promise((resolve, reject) => {
    const reader = new w.FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsText(file);
  });
  const exported = JSON.parse(raw);
  assert.equal(exported.templates.length, 10);
  assert.equal('gmailAccount' in exported,false);
  assert.ok(!('contacts' in exported));
  $('#export-with-contacts').click();
  $('#export').click();
  const personal = await new Promise(resolve => {
    const reader = new w.FileReader();
    reader.onload = () => resolve(JSON.parse(reader.result));
    reader.readAsText(file);
  });
  assert.deepEqual(personal.contacts,[{unit:'示範人員甲',parent:'示範處'}]);
  assert.ok(!('emailGroups' in personal));
  assert.equal('gmailAccount' in personal,false);
  assert.equal(exported.createUrl, '');
  assert.ok(!('emailGroups' in exported) && !('pendingSign' in exported) && !('signAutoSend' in exported));

  async function importConfig(config) {
    const input = $('#import-file');
    const f = new w.File([JSON.stringify(config)], 'settings.json', { type: 'application/json' });
    Object.defineProperty(input, 'files', { configurable: true, value: [f] });
    const done = new Promise((resolve) => {
      const observer = new w.MutationObserver(() => { observer.disconnect(); resolve(); });
      observer.observe($('#msg'), { childList: true });
    });
    input.dispatchEvent(new w.Event('change'));
    await done;
  }
  for (const invalid of [null,'示範',[{unit:'示範人員甲'}],[{parent:'示範處',unit:'示範人員甲｜示範人員乙'}]]) {
    await importConfig({...exported,contacts:invalid});
    assert.match($('#msg').textContent,/匯入失敗.*常用會辦/);
    assert.deepEqual(writes, []);
  }
  await importConfig({ ...exported, createUrl: 'https://wrong.example.invalid/' });
  assert.match($('#msg').textContent, /匯入失敗/);
  assert.equal($('#create-url').value, '');
  for (const invalid of [
    { coUnits: [{ unit: '', parent: '人事室' }] },
    { coUnits: [{ unit: '示範人員甲', parent: '人事室' }, { unit: '　', parent: '圖書館' }] },
    { coUnits: [], coUnit: '示範人員甲' },
    { coUnits: null, coUnitParent: '圖書館' },
  ]) {
    await importConfig({ ...exported, templates: [{ label: '測試', text: '示範', ...invalid }] });
    assert.match($('#msg').textContent, /匯入失敗.*會辦清單/);
    assert.deepEqual(writes, []);
  }
  await importConfig({ ...exported, title: '測試職務', signAutoSend: true, allowDecisionSend: true, gmailAccount:'other@demo.invalid' });
  assert.equal($('#gmail-account').value,'local@demo.invalid');
  assert.deepEqual(writes, []);
  assert.equal($('#title').value, '測試職務');
  $('#save').click();
  await tick();
  assert.deepEqual(writes, ['gwConfig']);
  assert.equal(data.gwConfig.emailGroups.length, 1);
  assert.equal(data.gwConfig.gmailAccount,'local@demo.invalid');
  assert.deepEqual(data.gwConfig.contacts, personal.contacts);
  await importConfig({...personal,contacts:[{unit:'示範人員丙',parent:'測試處',action:'傳送'}]});
  assert.equal($('#contact-list input').value,'示範人員丙');
  assert.deepEqual(data.gwConfig.contacts, personal.contacts);
  $('#save').click();
  await tick();
  assert.deepEqual(data.gwConfig.contacts,[{unit:'示範人員丙',parent:'測試處'}]);
  assert.ok(!data.gwConfig.signAutoSend && !data.gwConfig.allowDecisionSend);
  const before=structuredClone(data.gwConfig);
  const addition={parent:'測試乙處',unit:'ZZ0012_虛構乙'};
  await importConfig({kind:'ntpc-contacts',contacts:[addition,{unit:'缺處室'}]});
  assert.match($('#msg').textContent,/匯入失敗/);
  await importConfig({kind:'ntpc-contacts',contacts:[addition,addition,...before.contacts]});
  assert.match($('#msg').textContent,/新增 1 位/);
  assert.deepEqual(data.gwConfig,before);
  $('#save').click();
  await tick();
  assert.deepEqual(data.gwConfig.contacts,[...before.contacts,addition]);
  for(const k of Object.keys(before).filter(k=>!['updatedAt','contacts'].includes(k)))assert.deepEqual(data.gwConfig[k],before[k]);
});

test('文號下快捷按鈕可個別隱藏再開啟，不改簽辦自動送件偏好',async t=>{
  const { $, all, writes, data }=await options(t);
  assert.equal(all('[data-list-key]:checked').length,5);
  $('[data-list-key=save]').click();
  $('#save').click();
  await tick();
  assert.deepEqual(data.gwConfig.uiButtons,{save:false});
  assert.deepEqual(writes,['gwConfig']);
  $('[data-list-key=save]').click();
  $('#save').click();
  await tick();
  assert.deepEqual(data.gwConfig.uiButtons,{save:true});
  assert.deepEqual(writes,['gwConfig','gwConfig']);
});

test('常用會辦選單會就地更新，依處室和人員彙整，沿用舊範本且排除不完整對象',()=>{
  const ctx = settings();
  const list = ctx.GW_NTPC_CONTACTS;
  const a = {unit:'示範人員甲',parent:'示範處'};
  const b = {unit:'示範人員乙',parent:'測試處'};
  const raw = {
    contacts:[a,{...a,send:true},{unit:'   ',parent:'測試處'},null,{unit:'示範人員乙｜示範人員丙',parent:'測試處'}],
    templates:[
      {label:'示範甲',text:'擬依說明辦理。',coUnits:[a]},
      {label:'示範乙',text:'擬配合辦理。',coUnit:b.unit,coUnitParent:b.parent},
      {label:'示範丙',text:'擬供參考。',coUnit:'測試處'},
      {label:'示範丁',text:'擬依限辦理。',coUnit:a.unit,coUnitParent:b.parent},
    ]
  };
  ctx.GW_APPLY_CONFIG(raw);
  assert.deepEqual(structuredClone(list), [a,b,{unit:a.unit,parent:b.parent}]);
  assert.equal(ctx.GW_SIGN_TEMPLATES[2].coUnit,'測試處');
  assert.equal(ctx.GW_SIGN_TEMPLATES[2].coUnitParent,'');
  ctx.GW_APPLY_CONFIG({contacts:[b],templates:[]});
  assert.equal(ctx.GW_NTPC_CONTACTS,list);
  assert.deepEqual(structuredClone(list), [b]);
  ctx.GW_APPLY_CONFIG(null);
  assert.equal(list.length,0);
});

test('會辦選取核對處室、完整帳號及人員，避免重複或混淆同名對象',()=>{
  const valid = settings().GW_NTPC_VALID_SELECTION;
  const a={unit:'示範人員甲',parent:'示範處'};
  const qualified={...a,unit:'ZZ0001_示範人員甲'};
  assert.ok(valid([]) && valid([a]) && valid([qualified,{unit:'ZZ0002_示範人員甲',parent:'測試處'}]));
  for(const unit of ['','人員｜處室','人員|處室','人員\n人員','示範處',' 待填','待填','請改姓名','範例',' 未指定','未指定','人員 ']) {
    assert.equal(valid([{...a,unit}]),false);
    assert.equal(valid([{...a,parent:unit,unit:'示範處'}]),false);
  }
  assert.equal(valid([{...a,unit:'錯_人員'}]),true);
  for (const invalid of [null, [a,a], [a,qualified], [qualified,a], [a,{...a,parent:'測試處'}],
    [qualified,{...qualified,unit:'zz0001_示範人員乙'}]]) assert.equal(valid(invalid),false);
});

test('設定一次即可在多個範本下拉加入，一人順會與多人並會均保留，改名或刪除名單不覆寫範本',async t=>{
  const { $, all, input, data, w, writes } = await options(t);
  const first='#tpl-list .tpl:first-child ';
  const second='#tpl-list .tpl:nth-child(2) ';
  const pick=(tpl,index)=>{
    const menu=$(tpl+'.co-pick');
    menu.selectedIndex=index;
    menu.dispatchEvent(new w.Event('change'));
  };
  const a={unit:'示範人員甲',parent:'示範處'}, b={unit:'示範人員乙',parent:'測試處'};
  assert.ok($(first+'.co-pick').disabled);
  $('#add-contact').click();
  input('.contact-row input',a.unit);
  $('#save').click();
  assert.deepEqual(writes,[]);
  assert.match($('#msg').textContent,/常用會辦對象/);
  input('.contact-row label:nth-child(2) input',a.parent);
  assert.equal($(first+'.co-pick').options[1].text,a.parent+'｜'+a.unit);
  pick(first,1);
  assert.ok($(first+'.co input[type=checkbox]').checked);
  pick(first,1);
  assert.equal(all(first+'.co-row').length,1);
  $(second+'.co input[type=checkbox]').click();
  pick(second,1);
  assert.equal(all(second+'.co-row').length,1);
  input('.contact-row input',b.unit);
  input('.contact-row label:nth-child(2) input',b.parent);
  assert.equal($(first+'.co-row input').value,a.unit);
  assert.equal($(first+'.co-pick').options.length,3);
  pick(second,1);
  $('#save').click();
  await tick();
  assert.deepEqual(writes,['gwConfig']);
  assert.deepEqual(data.gwConfig.contacts,[b]);
  assert.deepEqual(data.gwConfig.templates[0].coUnits,[a]);
  assert.deepEqual(data.gwConfig.templates[1].coUnits,[a,b]);
  assert.equal(data.gwConfig.templates[1].coUnit,a.unit);
  assert.equal(data.gwConfig.templates[1].coUnitParent,a.parent);
  $('#reload').click();
  await tick();
  $('.contact-row button').click();
  assert.equal($(first+'.co-pick').options.length,3);
  $('#save').click();
  await tick();
  assert.deepEqual(data.gwConfig.contacts,[]);
  assert.deepEqual(data.gwConfig.templates[1].coUnits,[a,b]);
});

const dutyPerson={unit:'ZZ0501_虛構甲',parent:'測試甲處',duty:'出納'};
const dutyOther={unit:'ZZ0502_虛構乙',parent:'測試乙處',duty:'會計'};
function dutyConfig(){
  return {title:'組長',contacts:[{...dutyPerson},{...dutyOther}],classes:[],templates:[
    {label:'甲',text:'擬請會辦。',coUnits:[{...dutyPerson}]},
    {label:'乙',text:'擬請並會。',coUnits:[{...dutyOther},{...dutyPerson}]},
    {label:'丙',text:'指定人員。',coUnits:[{unit:dutyPerson.unit,parent:dutyPerson.parent}]}]};
}
test('業務連動可跨範本換人及改處室，既有固定人員不變，重新讀取可解除連動',async t=>{
  const f=await options(t,dutyConfig());
  const { $, all, w, input, data }=f;
  const c='#contact-list .contact-row:first-child ';
  assert.equal($(c+'button').disabled,true);
  assert.match($(c+'.linked-info').textContent,/連動 2 個/);
  assert.ok($('.co-row input').readOnly);
  input(c+'input','ZZ0503_虛構丙');input(c+'label:nth-child(2) input','測試丙處');
  $('#save').click();await tick();
  let [a,b,d]=data.gwConfig.templates;
  assert.deepEqual(a.coUnits[0],{unit:'ZZ0503_虛構丙',parent:'測試丙處',duty:'出納'});
  assert.equal(a.coUnit,a.coUnits[0].unit);
  assert.deepEqual(b.coUnits,[dutyOther,a.coUnits[0]]);
  assert.equal(d.coUnits[0].unit,dutyPerson.unit);
  $('#reload').click();await tick();
  $('.co-row .linked-info button').click();
  assert.equal($('.co-row input').readOnly,false);
  input(c+'input','ZZ0504_虛構丁');
  $('#save').click();await tick();
  assert.equal(data.gwConfig.templates[0].coUnits[0].unit,'ZZ0503_虛構丙');
  assert.equal(data.gwConfig.templates[0].coUnits[0].duty,undefined);
  assert.equal(data.gwConfig.templates[1].coUnits[1].unit,'ZZ0504_虛構丁');
  const p=all('.co-pick')[2];p.selectedIndex=1;p.dispatchEvent(new w.Event('change'));
  assert.match(all('.tpl')[2].querySelector('.linked-info').textContent,/出納/);
  assert.match($(c+'.linked-info').textContent,/連動 2 個/);
});
test('業務重複、連動中清空或並會變成同一人均不能儲存',async t=>{
  const { $, input,writes }=await options(t,dutyConfig());
  const duty='.contact-row:first-child label:nth-child(3) input';
  for(const value of ['','會計']){
    input(duty,value);$('#save').click();await tick();assert.deepEqual(writes,[]);
  }
  input(duty,'出納');input('.contact-row input',dutyOther.unit);
  $('#save').click();await tick();
  assert.deepEqual(writes,[]);
  assert.match($('#msg').textContent,/重複/);
  const ctx=settings(),v=dutyConfig();
  v.contacts=[];
  ctx.GW_APPLY_CONFIG(v);
  assert.equal(ctx.GW_SIGN_TEMPLATES[0].coUnits.length,1);
  assert.equal(ctx.GW_NTPC_VALID_SELECTION(ctx.GW_SIGN_TEMPLATES[0].coUnits),false);
});
test('分享時只帶業務，另一本機名單按業務補入，缺少對應時拒絕',async t=>{
  const cfg=dutyConfig();cfg.templates.pop();
  const { $,w }=await options(t,cfg);
  let blob;w.URL.createObjectURL=b=>{blob=b;return 'blob:offline';};
  w.URL.revokeObjectURL=()=>{};w.HTMLAnchorElement.prototype.click=()=>{};
  $('#export').click();
  const raw=await new Promise(resolve=>{const r=new w.FileReader();r.onload=()=>resolve(r.result);r.readAsText(blob);});
  assert.doesNotMatch(raw,/虛構甲|虛構乙|ZZ050/);
  assert.deepEqual(JSON.parse(raw).templates[0].coUnits,[{duty:'出納'}]);
  for(const missing of [true,false]){
    const local=dutyConfig();local.contacts[0].unit='ZZ0600_虛構己';
    if(missing)local.contacts.pop();
    local.templates=[];
    const f=await options(t,local),input=f.$('#import-file');
    Object.defineProperty(input,'files',{value:[new f.w.File([raw],'demo.json')]});
    const done=new Promise(resolve=>{const o=new f.w.MutationObserver(()=>{o.disconnect();resolve();});o.observe(f.$('#msg'),{childList:true});});
    input.dispatchEvent(new f.w.Event('change'));await done;
    if(missing)assert.match(f.$('#msg').textContent,/請先.*會計/);
    else {
      f.$('#save').click();await tick();
      assert.equal(f.data.gwConfig.templates[0].coUnit,'ZZ0600_虛構己');
      assert.equal(f.data.gwConfig.templates[1].coUnits[1].unit,'ZZ0600_虛構己');
    }
  }
});

test('只補業務名稱，不重複新增名單，不自動變更既有固定對象或動作',async t=>{
  const prior=dutyConfig();
  prior.contacts=prior.contacts.map(({unit,parent})=>({unit,parent}));
  prior.templates=[prior.templates[2]];
  const f=await options(t,prior);
  async function load(rows){
    const file=new f.w.File([JSON.stringify({kind:'ntpc-contacts',contacts:rows})],'list.json');
    const input=f.$('#import-file');
    Object.defineProperty(input,'files',{configurable:true,value:[file]});
    const done=new Promise(resolve=>{const o=new f.w.MutationObserver(()=>{o.disconnect();resolve();});o.observe(f.$('#msg'),{childList:true});});
    input.dispatchEvent(new f.w.Event('change'));await done;
  }
  await load([dutyPerson,dutyOther]);
  assert.equal(f.all('.contact-row').length,2);
  assert.match(f.$('#msg').textContent,/補上 2 個業務名稱/);
  assert.equal(f.writes.length,0);
  f.$('#save').click();await tick();
  const saved=structuredClone(f.data.gwConfig);
  assert.deepEqual(saved.contacts,[dutyPerson,dutyOther]);
  assert.deepEqual(saved.templates[0].coUnits,prior.templates[0].coUnits);
  assert.equal(f.$('.co-row input').readOnly,false);
  await load([{...dutyPerson,unit:'ZZ8888_虛構戊'}]);
  assert.match(f.$('#msg').textContent,/已有不同的承辦人/);
  assert.deepEqual(f.data.gwConfig,saved);
  assert.equal(f.$('.contact-row input').value,dutyPerson.unit);
});

test('送校網同步存檔沿用舊偏好，關閉後儲存及重讀一致',async t=>{
  const f=await options(t);
  const copy=f.$('#save-copy');
  assert.equal(copy.checked,true);
  copy.click();
  f.$('#save').click();
  await tick();
  assert.equal(f.data.gwConfig.saveCopy,false);
  assert.equal((await options(t,f.data.gwConfig,true)).$('#save-copy').checked,false);
  assert.equal((await options(t,undefined,false)).$('#save-copy').checked,false);
  assert.equal((await options(t,{...f.data.gwConfig,saveCopy:true},false)).$('#save-copy').checked,true);
});

test('移除兩個舊檔名開關，按鈕設定預設收合，保留使用者選擇與校網同步存檔',async t=>{
  const initial=await options(t);
  initial.$('#save-copy').click();
  initial.$('#save').click();
  await tick();
  const f=await options(t,{...initial.data.gwConfig,appendFileType:true,includeDocNoInMain:true,uiButtons:{email:false}});
  assert.equal(f.$('#append-file-type, #include-docno-main'),null);
  assert.equal(f.$('details#list-buttons').open,false);
  assert.equal(f.all('#list-buttons [data-list-key]').length,5);
  assert.equal(f.$('[data-list-key="email"]').checked,false);
  assert.equal(f.$('[data-list-key="email"]').parentElement.textContent.trim(),'寄信');
  f.$('#list-buttons summary').click();
  assert.equal(f.$('#list-buttons').open,true);
  f.$('[data-list-key="save"]').click();
  f.$('#save').click();await tick();
  const cfg=f.data.gwConfig;
  assert.equal('appendFileType' in cfg || 'includeDocNoInMain' in cfg,false);
  assert.equal(cfg.uiButtons.email,false);
  assert.equal(cfg.uiButtons.save,false);
  assert.equal(cfg.saveCopy,false);
});


test('寄件 Gmail 可獨立儲存和清空，無須設定校網，也不會影響收件群組',async t=>{
  const f=await options(t,{...settings().GW_EDITION.defaults,emailGroups:[{name:'群組',to:'group@example.invalid'}]});
  assert.equal(f.$('#gmail-account').value,'');
  f.input('#gmail-account','school.example.invalid');
  f.$('#save').click();await tick();
  assert.equal(f.writes.length,0);
  assert.match(f.$('#msg').textContent,/完整的 Gmail/);
  f.input('#gmail-account','Teacher+one@SCHOOL.example.invalid');
  f.$('#save').click();await tick();
  assert.equal(f.data.gwConfig.gmailAccount,'teacher+one@school.example.invalid');
  assert.equal(f.data.gwConfig.emailGroups[0].to,'group@example.invalid');
  const g=await options(t,f.data.gwConfig);
  assert.equal(g.$('#gmail-account').value,'teacher+one@school.example.invalid');
  g.input('#gmail-account','');
  g.$('#save').click();await tick();
  assert.equal(g.data.gwConfig.gmailAccount,undefined);
});

test('各校 RPage 只讀正確網域的公告分類，重讀保留選擇，換校不混用',async t=>{
  const f=await options(t),{w,$,input}=f;
  const home='https://demo-a.ntpc.edu.tw/platform/home.php';
  const page=new JSDOM('<div id="C11_LeftList_ListDiv"><li id="820-+-rcg_name-+-td"><a>教育 新訊</a></li>'+
    '<li id="71-+-rcg_name-+-td"><a>教職員研習</a></li><p>站內其他內容</p></div>'+
    '<div id="83-+-rcg_name-+-td"><a>非分類</a></div>',{url:home+'#mobilercgptmt',runScripts:'outside-only'});
  t.after(()=>page.window.close());
  const grants=[];
  w.chrome.permissions={request:async opts=>{grants.push(...opts.origins);return true;}};
  w.chrome.tabs={query:async ({url})=>{assert.equal(url,home+'*');return [{id:14,url:home}];}};
  w.chrome.scripting={executeScript:async ({func,target,args})=>{
    assert.equal(target.tabId,14);
    return [{result:page.window.eval('('+func.toString()+')')(...args)}];
  }};
  input('#create-url',home+'#mobilercgptmt');
  $('#read-school').click();
  await tick();
  assert.deepEqual(grants,['https://demo-a.ntpc.edu.tw/*']);
  const menu=$('[data-topic=training]');
  assert.deepEqual([...menu.options].map(o=>o.value),['','71','820']);
  menu.value='71';menu.dispatchEvent(new w.Event('change'));
  const general=$('[data-topic=general]');
  general.value='820';general.dispatchEvent(new w.Event('change'));
  $('#read-school').click();
  await tick();
  assert.equal($('[data-topic=training]').value,'71');
  $('#save').click();await tick();
  const saved=f.data.gwConfig;
  assert.equal(saved.createUrl,home);
  assert.deepEqual(saved.schoolBoard.categories,{71:'教職員研習',820:'教育 新訊'});
  assert.equal(saved.schoolBoard.home,home);
  assert.deepEqual(saved.schoolBoard.routes,{general:'820',training:'71'});
  assert.deepEqual(saved.schoolBoard.rules.map(r=>r.id),['exam','international','contest','training','outreach']);
  const again=await options(t,saved);
  assert.equal(again.$('[data-topic=training]').value,'71');
  again.input('#create-url','https://demo-b.ntpc.edu.tw');
  assert.equal(again.$('#school-mapping').hidden,true);
  again.$('#save').click();await tick();
  assert.deepEqual(again.data.gwConfig.schoolBoard.categories,{});
  assert.deepEqual(again.data.gwConfig.schoolBoard.routes,{});
});
test('舊版分類僅留給原校，未授權或找不到公告模組仍保留對應',async t=>{
  const ed=settings().GW_EDITION;
  assert.equal(ed.defaults.createUrl,'');
  assert.equal(ed.schoolConfig({createUrl:school}).routes.training,'159');
  assert.equal(ed.schoolTopic('示範研習'),'training');
  assert.equal(ed.schoolTopic('示範比賽'),'contest');
  for(const url of ['https://ntpc.edu.tw','https://*.ntpc.edu.tw','https://fake.ntpc.edu.tw.example.org',
    'http://demo.ntpc.edu.tw','https://demo.ntpc.edu.tw/platform/home.php?token=test']){
    assert.equal(ed.normalizeCreateUrl(url),'');
  }
  const f=await options(t,{...ed.defaults,createUrl:rpage});
  f.w.chrome.permissions={request:async()=>false};
  f.$('#read-school').click();await tick();
  assert.match(f.$('#read-school-status').textContent,/未授權/);
  f.w.chrome.permissions.request=async()=>true;
  f.w.chrome.tabs={query:async()=>[{id:7,url:rpage}]};
  f.w.chrome.scripting={executeScript:async()=>[{result:[]}]};
  f.$('#read-school').click();await tick();
  assert.match(f.$('#read-school-status').textContent,/未讀到/);
  assert.equal(f.$('[data-topic=training]').value,'159');
});

test('校網分類移除兩個預設，舊版其餘對應與實際後台分類完整保留',async t=>{
  const ed=settings().GW_EDITION;
  const {categories}=ed.schoolConfig({createUrl:rpage});
  const old={home:rpage,categories,routes:{general:'155',exam:'157',contest:'158',training:'159',
    outreach:'160',newcomer:'161',international:'163',ntpcContest:'162'}};
  const f=await options(t,{...ed.defaults,createUrl:rpage,schoolBoard:old});
  assert.equal(f.all('[data-topic]').length,6);
  assert.equal(f.$('[data-topic=ntpcContest]'),null);
  assert.equal(f.$('[data-topic=newcomer]'),null);
  assert.equal(f.$('[data-topic=general]').options.length,10);
  f.$('#save').click();await tick();
  const b=f.data.gwConfig.schoolBoard;
  assert.deepEqual(b.routes,{general:'155',exam:'157',contest:'158',training:'159',outreach:'160',international:'163'});
  for(const [subj,id] of [['新北市學科競賽','158'],['新生報到','155'],['新生入學','155'],['新生入學考試','157'],
      ['新北海外交流','163'],['科學探索營','158'],['營養午餐宣導','160'],['教師研習','159'],['競賽指導教師研習','158']]){
    assert.equal(b.routes[ed.schoolTopic(subj,b.rules)],id,subj);
  }
});

test('校網自訂類型與關鍵字可移動、刪除，重讀分類、重開設定都沿用，全部刪掉不回補',async t=>{
  const ed=settings().GW_EDITION;
  const f=await options(t,{...ed.defaults,createUrl:rpage});
  const {$,input,w}=f;
  $('#add-school-rule').click();
  const row='#school-routes .school-rule:last-child ';
  input(row+'input','閱讀推廣');
  input(row+'textarea','書展、 閱讀，Book Club\n讀書會');
  const dest=$(row+'select');
  dest.value='142';dest.dispatchEvent(new w.Event('change'));
  for(let i=0;i<5;i++) $('[data-topic=custom1]').closest('.school-rule').querySelector('button').click();
  assert.equal($('#school-routes .school-rule:first-child input').value,'閱讀推廣');
  input('[aria-label="第 5 條公告關鍵字"]','教師培訓、研習');
  $('[data-topic=outreach]').closest('.school-rule').querySelector('.danger').click();
  w.chrome.permissions={request:async()=>true};
  w.chrome.tabs={query:async()=>[{id:5,url:rpage}]};
  w.chrome.scripting={executeScript:async()=>[{result:Object.entries(ed.schoolConfig({createUrl:rpage}).categories)
    .map(([id,label])=>[id==='142'?'731':id,label])}]};
  $('#read-school').click();await tick();
  assert.equal($('[data-topic=custom1]').value,'731');
  $('#save').click();await tick();
  const saved=f.data.gwConfig,b=saved.schoolBoard;
  assert.equal(b.rules[0].label,'閱讀推廣');
  assert.equal(b.rules[0].keywords,'書展、閱讀、Book Club、讀書會');
  assert.equal(b.routes[ed.schoolTopic('閱讀研習',b.rules)],'731');
  assert.equal(ed.schoolTopic('BOOK　CLUB講座',b.rules),'custom1');
  assert.equal(ed.schoolTopic('活動講座',b.rules),'general');
  assert.equal(ed.schoolTopic('安全宣導',b.rules),'general');
  assert.equal(ed.schoolTopic('教師研習',b.rules),'training');
  const g=await options(t,saved);
  assert.equal(g.$('[data-topic=custom1]').value,'731');
  assert.equal(g.$('#school-routes input').value,'閱讀推廣');
  for(let i=0;i<b.rules.length;i++)g.$('#school-routes button.danger').click();
  g.$('#save').click();await tick();
  const again=await options(t,g.data.gwConfig);
  assert.equal(again.all('.school-rule').length,0);
  assert.equal(again.$('[data-topic=general]').value,'155');
  assert.equal(ed.schoolTopic('教師研習',g.data.gwConfig.schoolBoard.rules),'general');
});

test('同版本設定頁僅回報自己是否已儲存，不傳設定值或接受頁面要求',async t=>{
  let ping;
  const runtime={id:'demo',onMessage:{addListener(fn){ping=fn;}},sendMessage:async()=>({status:'current'})};
  const f=await options(t,undefined,false,{runtime,tabs:{getCurrent:async()=>({id:47})}});
  const status=(id=47,sender={id:'demo'})=>{
    let r;
    ping({type:'NTPC_UPDATE_SETTINGS_STATE',tabId:id},sender,data=>{r={...data};});
    return r;
  };
  assert.deepEqual(status(),{dirty:false});
  f.input('#title','測試職務');
  assert.deepEqual(status(),{dirty:true});
  assert.equal(status(48),undefined);
  assert.equal(status(47,{id:'demo',tab:{id:13}}),undefined);
  assert.equal(status(47,{id:'other'}),undefined);
  assert.deepEqual(f.writes,[]);
});
