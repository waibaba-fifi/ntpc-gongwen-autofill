// node test/ntpc-stage6-files.js。使用離線 DOM、虛構檔案及記憶體中的 FileList 替身。
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const fs = require('node:fs');
const path = require('node:path');
const read = (file) => fs.readFileSync(path.join(__dirname, '../extension', file), 'utf8');
const slot = (i) => `<input type="file" id="C11_RightList_ptaFile_${i}" name="ptaFile_${i}">`;
const zip = '<input type="file" id="C11_RightList_ptazip" name="ptazip">';
const otherNames = ['small_Pic', 'bigPic_2', 'ptizip'];
const others = otherNames.map((name) => `<input type="file" id="C11_RightList_${name}" name="${name}">`).join('');
const more = '<a href="#" onclick="addAttachment()">上傳更多附件</a>';
function fixture(t, fields = slot(0) + slot(1) + zip) {
  const dom = new JSDOM(`<form id="C11_RightList_FullForm">
    ${others}
    <a id="C11_RightList_sm_ptattach">附件</a>
    <div id="C11_RightList_sm_div_ptattach" style="display:none">${fields}</div>
    <button type="submit" id="AddReturn">新增並返回</button>
    <button type="submit" id="addContinue">新增</button></form>`, { runScripts: 'outside-only' });
  const w = dom.window;
  const form = w.document.querySelector('form');
  const section = form.querySelector('div');
  const calls = [];
  form.querySelector('#C11_RightList_sm_ptattach').addEventListener('click', () => calls.push('openTab'));
  for (const event of ['submit', 'input', 'change']) {
    form.addEventListener(event, (e) => { e.preventDefault(); calls.push(event); });
  }
  form.submit = form.requestSubmit = w.fetch = w.open = w.XMLHttpRequest.prototype.open = () => calls.push('external');
  t.after(() => { w.close(); assert.deepEqual(calls, []); });
  const lists = new WeakMap();
  Object.defineProperty(w.HTMLInputElement.prototype, 'files', {
    get() { return lists.get(this) || []; },
    set(files) { lists.set(this, files); },
  });
  w.DataTransfer = class {
    constructor() {
      this.files = [];
      this.items = { add: (file) => this.files.push(file) };
    }
  };
  w.eval(read('parser.js'));
  w.eval(read('notice-files.js'));
  const file = (name, type = '') => new w.File(['示範內容'], name, { type });
  const byIndex = (i) => form.querySelector('#C11_RightList_ptaFile_' + i);
  return { w, form, section, file, byIndex, ...w.GW_NOTICE_FILES };
}

test('可檢核公告用 PDF、ODF、Office、圖片，沿用圖片替代文字提示', (t) => {
  const { review, file } = fixture(t);
  const files = ['活動簡章.pdf', '參加意願書.odt', '議程表.docx', '期程表.xlsx', '簡報.pptx', '海報.JPG'];
  const res = review(files.map((name) => file(name)));
  assert.ok(res.ok);
  assert.ok(res.warnings.some((x) => x.includes('圖片')));
});

test('原格式附件可供校網選用',t=>{
  const {review,file}=fixture(t);
  for(const suffix of ['RTF','txt','csv','ics','ppsx','mp4','tiff','zip','rar','7z','odg','odf']){
    const original=file('範例.'+suffix);
    assert.ok(review([original]).ok,suffix);
  }
});

test('依校網要求逐份配對六種 Office 副檔名與 ODF，PDF 不能抵用',t=>{
  const {odfWarnings,file}=fixture(t);
  const check=(...names)=>odfWarnings(names.map(n=>file(n)));
  for(const [office,odf] of Object.entries({doc:'odt',docx:'odt',xls:'ods',xlsx:'ods',ppt:'odp',pptx:'odp'})){
    const name='研習.'+office;
    assert.ok(check(name,'研習.pdf','別案.'+odf)[0].includes('研習.'+odf));
    assert.equal(check(name,'研習.'+odf.toUpperCase()).length,0);
  }
  assert.equal(check('甲（Word）.docx','甲(ODT).odt','乙.pdf','丙.odp').length,0);
  assert.equal(check('甲.doc','甲.docx','甲.odt').length,1);
  assert.equal(check('甲.xlsx','甲.odt').length,1);
});

test('校網附件檔名只提醒，保留原檔供發布者決定',t=>{
  const {review,file,reviewReminder}=fixture(t);
  for(const name of ['示範_print.pdf','原函.pdf','簽核歷程.pdf','擬辦.docx','限閱.pdf','不公開.pdf','個人意見.pdf']){
    const files=[file(name)];
    assert.ok(review(files).ok,name);
    assert.match(reviewReminder(files),/第 1 件/,name);
  }
});

test('接受重名，擋下空檔和危險格式', (t) => {
  const { w, review, file } = fixture(t);
  for (const name of ['示範.di', '巨集.docm', '簡章.exe.pdf', '../說明.pdf', '圖示.svg']) {
    assert.equal(review([file(name)]).ok, false, name);
  }
  assert.ok(review([file('閱讀.epub')]).ok);
  assert.ok(review([file('海報.pdf'), file('海報.PDF')]).ok);
  assert.ok(!review([file('簡章.pdf', 'text/html')]).ok);
  assert.ok(!review([new w.File([], '空檔.pdf')]).ok);
  assert.ok(!review([{ name: '簡章.pdf', size: 1 }]).ok);
  assert.ok(!review(null).ok);
});

test('校網檔名不依連續數字長度判定個資，保留文號、純數字及流水號',t=>{
  const {review,file}=fixture(t);
  for(const name of ['示例秘字第1159900001號.pdf','1159900001.pdf','簡章_'+'09'+'0'.repeat(8)+'.pdf','S1159900001.pdf',
    '一般公務機密維護研習.pdf','個資保護研習.xlsx','參加清冊.pdf','名冊-身分證.pdf','學號-A1'+'0'.repeat(8)+'.pdf',
    '姓名與出生日期範例.pdf','電話及住址調查空白表.docx','聯絡資料@示例.pdf','公文研習.pdf','通訊錄.pdf','成績單.pdf'])
    assert.ok(review([file(name)]).ok,name);
});

test('名單、名冊與學號只提醒核對目前附件序號，不阻擋',t=>{
  const {review,file,reviewReminder}=fixture(t);
  const files=['講師名單.pdf','海報.pdf','參加名冊.pdf','示範學號表.xlsx'].map(name=>file(name));
  assert.equal(review(files).ok,true);
  assert.match(reviewReminder(files),/第 1、3、4 件/);
  assert.equal(reviewReminder(files.slice(1,2)),'');
});

test('本機選檔不硬設合計 50 MB，由校網決定', (t) => {
  const { review, file } = fixture(t);
  const sized = (size) => Object.defineProperty(file('議程.pdf'), 'size', { value: size });
  const extra = file('報名表.pdf');
  assert.ok(review([sized(49_999_999 - extra.size), extra]).ok);
  assert.ok(review([sized(50_000_000 - extra.size), extra]).ok);
});

test('未開附件頁籤可驗證無附件的新稿，選檔時應請本人先開頁籤，不能自動切換', async (t) => {
  const { attach, file, form, section } = fixture(t, '');
  const empty = await attach(form, [], () => true);
  assert.ok(empty.ok && empty.verify());
  const pending = await attach(form, [file('簡章.pdf')], () => true);
  assert.ok(!pending.ok && !pending.verify());
  assert.match(pending.message, /頁籤/);
  section.innerHTML = slot(0) + zip;
  assert.ok(empty.verify());
  section.remove();
  assert.ok((await attach(form, [], () => true)).ok);
});

test('圖片、匯入 ZIP 只允許原有的空欄，任一有檔案即停止', async (t) => {
  const { attach, file, form } = fixture(t);
  for (const name of otherNames) {
    const input = form.querySelector('[name=' + name + ']');
    const res = await attach(form, [], () => true);
    assert.ok(res.ok && res.verify());
    input.files = [file(name === 'ptizip' ? '匯入.zip' : '圖片.png')];
    assert.ok(!res.verify());
    assert.ok(!(await attach(form, [], () => true)).ok);
    assert.ok(!(await attach(form, [file('新簡章.pdf')], () => true)).ok);
    input.files = [];
  }
});

test('開過附件頁籤後無附件也要檢查表單，之後若選了 ZIP 就不能繼續', async (t) => {
  const { review, attach, file, form } = fixture(t);
  assert.ok(review([]).ok);
  const res = await attach(form, [], () => true);
  assert.ok(res.ok && res.verify());
  form.querySelector('[name=ptazip]').files = [file('範例.zip')];
  assert.ok(!res.verify());
  assert.ok(!(await attach(form, [], () => true)).ok);
});

test('正式操作每欄只配置一檔，依序核對，同名同大小重建可繼續', async (t) => {
  const { attach, form, byIndex, file } = fixture(t);
  const files = [file('議程.pdf'), file('簡章.pdf')];
  const res = await attach(form, files, () => true);
  assert.ok(res.ok && res.verify());
  for (const i of [0, 1]) {
    assert.equal(byIndex(i).files.length, 1);
    assert.equal(byIndex(i).files[0], files[i]);
  }
  assert.ok((await attach(form,files,()=>true)).ok);
  byIndex(0).replaceWith(byIndex(0).cloneNode(true));
  assert.ok(res.verify());assert.equal(byIndex(0).files[0],files[0]);
  byIndex(0).files = [file('議程.pdf')];
  assert.ok(res.verify());
  byIndex(0).files = [file('其他.pdf')];
  assert.ok(!res.verify());
});

test('需要加欄時只按隱藏附件區內唯一的上傳更多附件連結，先建立空欄再配置檔案', async (t) => {
  const { attach, form, section, file, byIndex } = fixture(t, slot(0) + zip + more);
  let clicks = 0;
  section.querySelector('a').addEventListener('click', (event) => {
    clicks++;
    assert.equal(event.defaultPrevented, true);
    assert.equal(byIndex(0).files.length, 0);
    section.insertAdjacentHTML('beforeend', slot(1));
  });
  const res = await attach(form, [file('議程.pdf'), file('報名表.odt')], () => true);
  assert.ok(res.ok && res.verify());
  assert.equal(clicks, 1);
  assert.equal(byIndex(1).files[0].name, '報名表.odt');
  section.prepend(byIndex(1));
  assert.ok(!res.verify());
});

test('加欄入口可能送出、導向外站、名稱不符、位於區外時不點擊', async (t) => {
  const { attach, section, form, file } = fixture(t);
  let clicks = 0;
  form.addEventListener('click', (e) => { clicks++; e.preventDefault(); });
  form.insertAdjacentHTML('beforeend', more);
  for (const controls of ['<button>上傳更多附件</button>',
    '<input type="button" value="上傳更多附件" onclick="void 0">', '',
    more.replace('#', 'https://example.invalid/'),
    more.replace('#', 'javascript:submit()'), more.replace('addAttachment', 'submit'),
    more.replace('上傳更多附件', '上傳附件')]) {
    section.innerHTML = slot(0) + controls;
    const res = await attach(form, [file('甲.pdf'), file('乙.pdf')], () => true);
    assert.ok(!res.ok && !res.verify());
    assert.ok(!section.querySelector('input').files.length);
  }
  assert.equal(clicks, 0);
});

test('重複加欄連結只使用一個',async t=>{
  const {attach, section,form,file}=fixture(t);
  section.innerHTML=slot(0)+more+more;
  let clicks=0;
  section.addEventListener('click',e=>{e.preventDefault();clicks++;section.insertAdjacentHTML('beforeend',slot(1));});
  const r=await attach(form,[file('甲.pdf'),file('乙.pdf')],()=>true);
  assert.equal(clicks,1);assert.ok(r.ok && r.verify());
});
test('一次可加多個空欄及跳號欄，沒有新增不寫檔', async (t) => {
  const { attach, section, form, file, byIndex } = fixture(t);
  for (const html of ['', slot(1) + slot(2), slot(2)]) {
    section.innerHTML = slot(0) + zip + more.replace('#', 'javascript:void(0);');
    let clicks = 0;
    section.querySelector('a').addEventListener('click', () => {
      clicks++;
      section.insertAdjacentHTML('beforeend', html);
    });
    const res = await attach(form, [file('甲.pdf'), file('乙.pdf')], () => true);
    const added=!!html;
    assert.equal(res.ok && res.verify(),added);
    assert.equal(clicks, 1);
    assert.equal(byIndex(0).files.length, Number(added));
  }
});

test('保護現有檔案及既有下載，容許跳號、多檔欄及其他空欄', async (t) => {
  const { attach, form, file, byIndex, section } = fixture(t);
  const old = file('原有簡章.pdf');
  byIndex(1).files = [old];
  const select = () => attach(form, [file('活動辦法.pdf')], () => true);
  assert.ok(!(await select()).ok);
  assert.equal(byIndex(1).files[0], old);
  for (const valid of [slot(1),slot(0).replace('input','input multiple'),slot(0)+'<input type=file>']){
    section.innerHTML=valid;
    assert.ok((await select()).verify());
  }
  for (const bad of [slot(0) + '<a download>先前附件</a>', slot(0).replace('input', 'input disabled')]) {
    section.innerHTML = bad;
    assert.ok(!(await select()).ok);
  }
  section.innerHTML = slot(0);
  const res = await select();
  assert.ok(res.ok && res.verify());
  form.remove();
  assert.ok(!res.verify());
});

test('手動中斷時不動下一欄，同一組檔案接續只補第二欄', async (t) => {
  const { attach, form, byIndex, file } = fixture(t);
  const files = [file('甲.pdf'), file('乙.pdf')];
  for (const invalid of [() => false, () => { throw new Error(); }, undefined]) {
    const res = await attach(form, files, invalid);
    assert.ok(!res.ok && !res.verify());
    assert.equal(byIndex(0).files.length, 0);
  }
  const res = await attach(form, files, () => byIndex(0).files.length === 0);
  assert.ok(!res.ok && !res.verify());
  assert.equal(byIndex(0).files[0], files[0]);
  assert.equal(byIndex(1).files.length, 0);
  assert.ok((await attach(form, files, () => true)).ok);
  assert.equal(byIndex(0).files[0],files[0]);
  assert.equal(byIndex(1).files[0],files[1]);
});
