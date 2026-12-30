// node test/ntpc-files.js　離線驗證電子檔明細，不載入資源或啟動清單事件。
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const src = fs.readFileSync(path.join(__dirname, '../extension/odis.js'), 'utf8');
const sandbox = { window: {} };
// 只在測試用記憶體副本取出閉包內的函式，不在擴充功能中公開測試入口。
vm.runInNewContext(src.replace("'use strict';", "'use strict'; window.read = readNtpcFiles; return;"), sandbox);
const no = '1159900001';
const other = String(Number(no) + 1);
const id = 'G_ctl00xMainPlacexugPARAMETER';
const row = (type, name) => `<tr><td>1</td><td>${type}</td><td><a>${name}</a></td><td></td><td></td></tr>`;
const ref = row('線上簽核資料瀏覽', no);
const main = row('電子來文本文', '示例.DI');
const pdf = row('電子來文附件', '簡章.PDF');
const grid = (...rows) => `<table id="${id}"><thead><tr><th>序號</th><th>文件類別</th><th>檔案名稱</th>
  <th>檔案內容</th><th>下載</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
const sample = grid(pdf, main, ref);

function inspect(t, html, active = true) {
  // jsdom 預設不載入任何 frame 資源，三份文件都由測試自行填入。
  const dom = new JSDOM(`<frameset><frame id="FUNC" src="/NTPC_SOD20/OD40/OD4000040_2.ASPX">
    <frame id="Foot" src="/ntpc_sod20/OdFoot.aspx"></frameset>`,
    { url: 'https://doc2-4.ntpc.gov.tw/ntpc_sod20/OdMainFrame.aspx' });
  t.after(() => dom.window.close());
  const write = (page, selector, body) => {
    const doc = page.querySelector(selector).contentDocument;
    doc.open();
    doc.write(body);
    doc.close();
    return doc;
  };
  const shell = dom.window.document;
  const list = write(shell, '#FUNC', `<table id="${id}"></table>`);
  const foot = write(shell, '#Foot', `<a id="ctl00_MainPlace_lbtnEDInf" class="${active ? 'tagact' : 'a2'}">電子檔案</a>
    <iframe id="iframeDetial" src="/ntpc_sod20/ODCM/ODEDInf.aspx"></iframe>`);
  const detail = write(foot, 'iframe', html);
  const before = detail.body.innerHTML;
  const result = structuredClone(sandbox.window.read(list, no));
  assert.equal(detail.body.innerHTML, before);
  return result;
}

for (const tag of ['td', 'th']) {
  test(`序號為 ${tag}，第一個 PDF 是附件，.di 才是本文`, (t) => {
    const html = sample.replaceAll('<td>1</td>', `<${tag}>1</${tag}>`);
    assert.deepEqual(inspect(t, html), {
      ok: true, main: { name: '示例.DI', format: 'di' }, attachments: [{ name: '簡章.PDF', format: 'pdf' }],
    });
  });
}

test('PDF 本文無附件', (t) => {
  assert.deepEqual(inspect(t, grid(ref, main.replace('.DI', '.pdf'))),
    { ok: true, main: { name: '示例.pdf', format: 'pdf' }, attachments: [] });
});

const blank = '<th style="display:none"> </th>';
const extended = (table) => table.replace('</tr></thead>', blank.repeat(16) + '</tr></thead>');
test('五欄或另有十六個隱藏空白表頭的空表只提示回原函核對', (t) => {
  for (const html of [grid(), extended(grid())]) {
    assert.deepEqual(inspect(t, html), { ok: false, message: '電子檔明細目前沒有資料列，請回原函核對。' });
  }
});

test('空表欄數或欄名不符、額外欄可見或非空白仍屬未知格式', (t) => {
  const empty = extended(grid());
  for (const html of [empty.replace(blank, ''), empty.replace('下載', '其他'),
    empty.replace(blank, '<th></th>'), empty.replace(blank, '<th style="display:none">其他</th>'),
    empty.replace('<tbody></tbody>', '')]) {
    assert.deepEqual(inspect(t, html), { ok: false, message: '電子檔明細不完整或格式不明，請人工核對。' });
  }
});

for (const [label, html, active] of [
  ['尚未開啟電子檔', sample, false],
  ['異案文號', sample.replace(no, other)],
  ['同案與異案並存', grid(main, ref, ref.replace(no, other))],
  ['沒有簽核文號', grid(main, pdf)],
  ['只有附件', grid(pdf, ref)],
  ['多份本文', grid(main, main.replace('示例', '另一份'), ref)],
  ['兩份同名表格', sample + sample],
  ['檔名欄含網址', sample.replace('示例.DI', 'https://example.invalid/示例.DI')],
]) {
  test(label + '時停止，結果不含個案內容', (t) => {
    const result = inspect(t, html, active);
    assert.deepEqual(Object.keys(result).sort(), ['message', 'ok']);
    assert.equal(result.ok, false);
    assert.ok(result.message);
    assert.doesNotMatch(result.message, /\d{10}|示例|簡章|https?:/);
  });
}

for(const [label,html] of [
  ['重複簽核列', grid(main, ref, ref)],
  ['同名附件', grid(pdf, pdf, main, ref)],
  ['隱藏列', sample.replace('<tbody><tr>', '<tbody><tr hidden>')],
  ['隱藏連結', sample.replace('<a>', '<a style="display:none">')],
  ['合併欄位', sample.replace('<td>', '<td colspan="2">')],
  ['非序號欄誤用 th', sample.replace('<td>電子來文附件</td>', '<th>電子來文附件</th>')],
  ['巢狀表格', sample.replace('<td>', '<td><table></table>')],
  ['未知文件類別', sample.replace('電子來文附件', '未知類別')],
  ['額外欄',extended(sample)]
])test(label+'不影響可讀本文預覽',t=>assert.equal(inspect(t,html).ok,true));
