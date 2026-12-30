// node test/ntpc-stage7-reader.js。僅使用記憶體中的虛構 SPEED 原函。
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const fs = require('node:fs');
const path = require('node:path');
const source = (file) => fs.readFileSync(path.join(__dirname, '../extension', file), 'utf8');
const item = (prefix, text) => '<li class="item-1" data-before="' + prefix + '">' + text + '</li>';
const group = (...rows) => '<li><ul>' + rows.join('') + '</ul></li>';
const head = '<li data-before="主　旨："><span>示範研習</span><br></li><li data-before="說明：">　<br></li>';
const nested = group(item('一、', '分組。'), item('二、', '議程如下。'),
  group(item('(一)', '甲組'), group(item('１、', '閱讀'), item('２、', '２、分組討論')),
    item('(二)', '乙組'), group(item('１、', '實作'))), item('三、', '結束。'));
const original = (rows = head + nested) => '<section class="ContentEditor">' +
  '<div data-before="受文者：">示範學校</div><div data-before="密等及解密條件或保密期限："><br></div>' +
  '<div data-before="附件：">假檔.pdf</div><ul>' + rows + '</ul>' +
  '<div class="RecipientLineheight" data-before="正本：">正本名單</div><div data-before="副本：">副本名單</div>' +
  '<div class="Signature">署名</div></section>';

function fixture(t) {
  const { window: w } = new JSDOM('<main></main>', { runScripts: 'outside-only' });
  t.after(() => w.close());
  const doc = w.document, main = doc.querySelector('main');
  // jsdom 未實作偽元素的內容，模擬 Chrome 回傳的 CSS 字串。
  const style = w.getComputedStyle.bind(w);
  w.getComputedStyle = (el, pseudo) => pseudo === '::before'
    ? { content: el.dataset.before ? JSON.stringify(el.dataset.before) : 'none' } : style(el);
  w.eval(source('parser.js'));
  w.eval(source('speed-reader.js'));
  assert.ok(Object.isFrozen(w.GW_SPEED_READER));
  return (html) => {
    main.innerHTML = html;
    let reads = 0;
    for (const el of doc.querySelectorAll('input,textarea,select')) {
      Object.defineProperty(el, 'value', { get() { reads++; throw new Error('不可讀取表單'); } });
    }
    const before = main.innerHTML;
    const result = w.GW_SPEED_READER.read(doc);
    assert.equal(reads, 0);
    assert.equal(main.innerHTML, before);
    if (result.ok) assert.ok(result.editor.matches('.ContentEditor'));
    else assert.equal(result.body, '');
    return result;
  };
}

test('只取唯一可見原函，還原三層 CSS 項次，排除旁欄、正副本和署名', (t) => {
  const read = fixture(t);
  const result = read('<aside>主旨：簽核意見<textarea>內部資料</textarea></aside>' +
    '<div style="display:none">' + original() + '</div>' + original() + '<input type="password">');
  assert.equal(result.ok, true);
  assert.equal(result.subject, '示範研習');
  assert.equal(result.body, '一、分組。\n二、議程如下。\n(一)甲組\n１、閱讀\n２、分組討論\n(二)乙組\n１、實作\n三、結束。');
  assert.deepEqual(Array.from(result.paragraphs, (p) => p.level), [1, 1, 2, 3, 3, 2, 3, 1]);
  assert.equal(result.paragraphs.map((p) => p.text).join('\n'), result.body);
});

test('可讀 aria-label、明示欄名、換行與已含項次的原文', (t) => {
  const read = fixture(t);
  const direct = read(original('<li>主旨：示範<br>講座</li><li>說明：請查照。<br>一、參加方式。</li>'));
  assert.equal(direct.subject, '示範講座');
  assert.equal(direct.body, '請查照。\n一、參加方式。');
  assert.deepEqual(Array.from(direct.paragraphs, (p) => p.level), [0, 1]);
  assert.equal(read(original(head.replaceAll('data-before', 'aria-label') +
    group('<li>一、原文項次。</li>'))).body, '一、原文項次。');
});

test('原函聯絡資訊完整保留，仍隔開右側簽核、正副本及限閱文件',t=>{
  const read=fixture(t);
  const sample=original().replace('實作','示範工作事項，聯絡電話：虛構資料。');
  const result=read(sample);
  assert.equal(result.ok,true);
  assert.equal(result.paragraphs.length,8);
  assert.match(result.body,/１、示範工作事項，聯絡電話：虛構資料。/);
  assert.equal(result.paragraphs[6].level,3);
  assert.equal(result.body,result.paragraphs.map(p=>p.text).join('\n'));
  for (const bad of ['簽核意見：','正本：','副本：','署名：','限閱。','主管意見：','簽核流程：']) {
    const denied=read(sample.replace('虛構資料',bad+'示範'));
    assert.ok(denied.ok && denied.body.includes('結束。'),bad);
    if(bad==='限閱。')assert.match(denied.body,/限閱/);
    else assert.ok(!denied.body.includes(bad),bad);
  }
});

const zeros=n=>'0'.repeat(n);
const sampleTel=['02',zeros(4),zeros(4)].join('-');
const sampleMobile=['09'+zeros(2),zeros(3),zeros(3)].join('-');
const sampleFullWidth=('(02)'+zeros(4)+'-'+zeros(4)).replace(/[()\d-]/g,c=>String.fromCharCode(c.charCodeAt(0)+0xfee0));
const examples=[
  '示範工作事項，聯絡電話：另行通知。',
  '請於5月3日前提出申請，聯絡人：示範窗口，電話：'+sampleTel+'。',
  '辦理教學研習，聯絡電話：'+sampleFullWidth+'分機１２３，Email：demo@example.invalid，請於5月3日前報名。',
  '示範人員請洽 '+sampleTel+'#987。',
  '請老師參加研習，電話：0000-0000（分機123、456），116年5月12日前報名。',
  '電子信箱：example+demo@example.invalid；研習訂於6月12日。',
  '報名日期為5月2日，demo@example.invalid，截止時間為下午4時。',
  '手機：'+sampleMobile+'。',
  'demo@example.invalid',
  'LINE：@demo，承辦人：示範窗口，活動地址：示範地點。',
  '發文字號：示範秘字第1159900003號。'
];
examples.forEach((line,i)=>test('單項說明保留聯絡資訊和文號 '+(i+1),t=>{
  const result=fixture(t)(original(head+group(item('一、',line))));
  assert.equal(result.ok,true,line);
  assert.equal(result.body,'一、'+line);
}));
test('多款聯絡資料完整保留原順序和期限',t=>{
  const rows=examples.slice(0,5).map((line,i)=>['一二三四五'[i]+'、',line]);
  const result=fixture(t)(original(head+group(...rows.map(row=>item(...row)))));
  assert.equal(result.body,rows.map(row=>row.join('')).join('\n'));
});


test('外層是表單仍可讀取唯一可見的原函，不讀同層表單欄位', (t) => {
  const read = fixture(t);
  const result = read('<form><input type="password">' + original() + '<textarea>其他欄位</textarea></form>');
  assert.equal(result.ok, true);
  assert.equal(result.subject, '示範研習');
  assert.equal(result.paragraphs.length, 8);
});

test('沒有明確來文或唯一主旨時不從其他頁面區域補字', (t) => {
  const read = fixture(t);
  for (const html of ['<li>主旨：示範</li><li>說明：測試</li>', original('<li>未標主旨</li>'),
    '<div aria-hidden="true">' + original() + '</div>', '<div class="ContentEditor"><p>主旨：示範</p></div>',
    original().replace('示範研習', '<textarea>不取</textarea>')]) {
    const result = read(html);
    assert.equal(result.ok, false);
    assert.equal(result.subject, html.includes('<p>主旨')?'示範':'');
  }
});

test('主旨和說明討論機密維護，不將課名當成本案密等',t=>{
  const result=fixture(t)(original().replace('示範研習','一般公務機密維護研習').replace('分組。','並非密件，課程介紹機密維護措施。'));
  assert.equal(result.ok,true);
  assert.match(result.body,/課程介紹機密維護/);
});
test('多份來文或重複主旨先等待，密等或限閱不回傳', (t) => {
  const read = fixture(t);
  for(const html of [original()+original(),original(head+nested+head)]){
    const r=read(html);
    assert.ok(r.loading && !r.ok && !r.subject);
  }
  for (const html of [
    original().replace('期限："><br>', '期限：">密（期滿解密）'), 
    original().replace('期限："><br>', '期限："><select><option>普通</option></select>'),
    original().replace('期限："><br>', '期限："><div>密件</div>')]) {
    const result = read(html);
    assert.deepEqual([result.ok, result.blocked, result.subject], [false, true, '']);
  }
});

test('無說明欄、跨區、隱藏內容或未知容器不當成完整來文', (t) => {
  const read = fixture(t);
  const bad = [head, head + '</ul><ul>' + nested, head + '<li>正本：示範</li>' + nested,
    head + nested.replace('data-before="(二)"', 'hidden data-before="(二)"'),
    head + nested.replace('<ul>', '額外文字<ul>'),
    head + nested.replace('實作', '<span hidden>其他</span>實作'),
    head + nested + '<li><table><tr><td>資料</td></tr></table></li>'];
  for(const rows of bad.splice(3)){
    const r=read(original(rows));assert.ok(r.ok && r.body && !r.body.includes('其他'));
  }
  for (const rows of bad) {
    const result = read(original(rows));
    assert.deepEqual([result.ok, result.subject, result.body], [false, '示範研習', '']);
  }
});

test('說明混入簽核、正副本、署名、表單時只保留主旨', (t) => {
  const read = fixture(t);
  for (const text of ['簽核意見：內部', '主管意見：內部',
    '正本：示範', '副本：示範', '署名：示範', '<span class="Signature">署名</span>',
    '<input type="password">', '<span id="unit-opinion-input">內部內容</span>']) {
    const result = read(original().replace('實作', text));
    assert.equal(result.subject,'示範研習');
    assert.ok(result.body && !/內部|正本|副本|署名|password/.test(result.body));
    assert.equal(result.warning,'partial');
  }
});

test('一般說明小標、附件提示與句尾的模擬不被當成換欄',t=>{
  const read=fixture(t);
  for(const text of ['活動說明：照常舉辦。','報名辦法：網路報名。','詳見附件：議程.pdf',
    '附件：請參閱計畫。','承辦單位負責通知。','聯絡人：示範窗口，LINE：@demo','課堂情境模擬']){
    const letter=read(original().replace('實作',text));
    assert.ok(letter.ok && letter.body.includes(text),text);
  }
});
test('原版五層項次只供排版，跳號、重號、階層不符都沿用原文',t=>{
  const read=fixture(t);
  const sub=group(item('（１）','活動項目。'),group(item('甲、','讀書。'),item('丙、','討論。')));
  const rows=nested.replace(item('１、','實作'),item('１、','實作')+sub);
  const letter=read(original(head+rows));
  assert.ok(letter.ok,letter.message);
  assert.deepEqual(Array.from(letter.paragraphs.slice(-4),p=>p.level),[4,5,5,1]);
  assert.ok(letter.body.includes('甲、讀書。\n丙、討論。'));
  const varied=read(original(head+group(item('二、','起頭。'),item('四、','跳號。'),item('四、','重號。'),item('１、','細項。'))));
  assert.equal(varied.body,'二、起頭。\n四、跳號。\n四、重號。\n１、細項。');
  for(const text of ['一、第一點<br>三、第三點','一、第一點<br>１、細項']){
    assert.equal(read(original(head.replace('　<br>',text))).body,text.replace('<br>','\n'));
  }
});
test('說明跳過空白列，保留未編號小標、跨組後續段落與同項折行',t=>{
  const read=fixture(t);
  const spaced=head.replace('</li><li data-before="說明：">','</li><li><br></li><li data-before="說明：">');
  const groups=group(item('一、','承辦單位將於<br>會後通知。'),'<li><br></li>',item('','地點：示範教室。'))+
    '<li>請自備文具。</li>'+group(item('三、','報名網址：https://example.invalid/<br>event'));
  assert.equal(read(original(spaced+groups)).body,'一、承辦單位將於會後通知。\n地點：示範教室。\n請自備文具。\n三、報名網址：https://example.invalid/event');
  assert.equal(read(original(head+nested.replace('data-before="二、"',''))).paragraphs.length,8);
  assert.equal(read(original(head+group(item('二、','(一)原文子項')))).body,'二、(一)原文子項');
  const more=group(item('※','說明：依序入場。'),item('承辦單位：','示範處室。'),item('','說明：當日開放。'));
  assert.equal(read(original(head+more)).body,'※說明：依序入場。\n承辦單位：示範處室。\n說明：當日開放。');
  assert.equal(read(original(head+group(item('簽核意見：','不可帶出。')))).ok,false);
  assert.equal(read(original(head+group(...Array(205).fill(item('','正常段落。'))))).paragraphs.length,205);
});
test('說明排除下載驗證行，保留前後活動內容',t=>{
  const read=fixture(t);
  const result=read(original(head+group(item('一、','說明文字<br>附件驗證碼：SAMPLE<br>附件驗證碼：<br>SAMPLE<br>活動地點。'))));
  assert.equal(result.ok,true);
  assert.match(result.body,/說明文字/);assert.match(result.body,/活動地點/);assert.doesNotMatch(result.body,/SAMPLE/);
});
test('不因接續行而把簽核、驗證資料或側欄帶入說明',t=>{
  const read=fixture(t);
  for(const content of ['簽核意見：內部','個人意見：內部','<input type="password">']){
    for(const rows of [head+group(item('一、','說明文字<br>'+content)),head+nested+'<li>'+content+'</li>']){
      const result=read(original(rows));
      assert.doesNotMatch(result.body+result.message,/SAMPLE|內部|password/);
      if(result.ok)assert.equal(result.warning,'partial');
      else assert.equal(content,'<input type="password">');
    }
  }
});
test('只辨識唯一原函速別，忽略旁欄、重複和非標準值', t=>{
  const read=fixture(t);
  const letter=row=>original().replace('<div data-before="受文者：">',row+'<div data-before="受文者：">');
  const speed='<div data-before="速　別：">最速件</div>';
  assert.equal(read('<aside>速別：速件</aside>'+letter(speed)).speed,'最速件');
  assert.equal(read(letter('<div>速別：普通件</div>')).speed,'普通件');
  assert.equal(read(letter(speed+speed)).speed,'');
  assert.equal(read(letter('<div data-before="速別：">速件（備註）</div>')).speed,'');
  assert.equal(read('<aside>速別：速件</aside>'+original()).speed,'');
});
