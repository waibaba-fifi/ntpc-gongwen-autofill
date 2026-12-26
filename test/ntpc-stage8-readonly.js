// node test/ntpc-stage8-readonly.js — 使用記憶體內合成的虛構公文和附件，無正式資料、無檔案輸出。
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM, VirtualConsole } = require('jsdom');
const { page } = require('./ntpc-clerk-page');
const parser = require('../extension/parser');
const pdfjs = require('../extension/vendor/pdf.min.js');
pdfjs.GlobalWorkerOptions.workerSrc = require.resolve('../extension/vendor/pdf.worker.min.js');
const read = file => readFileSync(path.join(__dirname, '../extension', file), 'utf8');

require('../extension/demo-pdf');
const main = () => globalThis.GW_DEMO_PDF();
const attachment = () => globalThis.GW_DEMO_PDF('attachment');
const title = '示範校園閱讀研習';
const details = [
  '一、研習內容',
  '（一）教學工作坊',
  '１、活動簡章：https://example.org/demo',
  '二、研習訂於116年6月12日下午2時至4時。',
];

test('內附 PDF.js 直接讀取虛構中文 PDF，解析主旨、三層說明、時間與附件標題', async () => {
  const pdf = await parser.readPdf(pdfjs, main());
  const data = parser.parseGongwen(pdf);
  assert.equal(pdf.numPages, 1);
  assert.equal(parser.looksLikeGongwen(pdf), true);
  assert.equal(data.subject, title);
  assert.equal(data.docNo, '1159900001');
  assert.deepEqual(data.paragraphs.說明.map(p => p.text), details);
  assert.deepEqual(data.paragraphs.說明.map(p => p.level), [1, 2, 3, 1]);
  assert.equal(parser.buildCalendarUrl(data).dateLabel, '2027/06/12 14:00–16:00');
  const html = parser.buildHtml(data);
  assert.deepEqual(parser.checkA11y(html), []);
  assert.doesNotMatch(html, /正本|副本|收文單位|1159900001/);
  const file = await parser.readPdf(pdfjs, attachment());
  assert.equal(parser.looksLikeGongwen(file), false);
  const name = parser.extractAttachmentTitle(file);
  assert.equal(name, title + '實施計畫');
  assert.deepEqual(parser.checkAttachmentA11y([{ name: name + '.pdf' }]).summary, []);
  assert.ok(parser.checkAttachmentA11y([{ name: '附件1.pdf' }]).summary.length);
});

test('原版 a11y-axe.js 驗證合成公文與附件，保留需人工判斷的項目', async t => {
  // 原版 CLI 只接受檔案路徑。在獨立環境執行原始碼，僅替換兩個虛擬檔案的讀取。
  const file = require.resolve('./a11y-axe.js');
  const load = createRequire(file);
  const inputs = new Map([['demo_print.pdf', main()], ['demo_ATTACH1.pdf', attachment()]]);
  const found = [];
  function localRequire(name) {
    if (name !== 'fs') return load(name);
    return { readFileSync(name, encoding) {
      if (inputs.has(name)) {
        found.push(name);
        return inputs.get(name);
      }
      assert.equal(name, load.resolve('axe-core/axe.min.js'));
      return readFileSync(name, encoding);
    } };
  }
  localRequire.resolve = load.resolve;
  const output = [];
  const session = { argv: ['node', file, ...inputs.keys()], exitCode: 0 };
  await vm.runInNewContext(readFileSync(file, 'utf8'), {
    require: localRequire, process: session, Uint8Array,
    console: { log: line => output.push(line), warn() {} },
  }, { filename: file });
  assert.deepEqual(found, [...inputs.keys()]);
  for (const line of output) t.diagnostic(line);
  assert.equal(session.exitCode, 0);
  assert.match(output.join('\n'), /違規 0 項/);
  assert.match(output.join('\n'), /面板自我檢查：通過/);
});

test('轉寄草稿保留核對過的附件名稱，報名期限不當成活動時間', () => {
  const data = {
    subject: title, sectionOrder: ['主旨', '說明'],
    paragraphs: { 說明: [{ text: '報名截止日為116年5月30日。', level: 0 }] },
  };
  const kept = title + '實施計畫.pdf';
  const skipped = '示範排除項目.pdf';
  const draft = parser.buildEmailDraft(data, {}, [kept], [skipped]);
  assert.equal(draft.subject, title);
  assert.ok(draft.plainBody.includes(kept) && draft.htmlBody.includes(kept));
  assert.ok(!draft.plainBody.includes(skipped) && !draft.htmlBody.includes(skipped));
  assert.deepEqual(draft.skipped, [skipped]);
  assert.equal(draft.calendar, null);
  assert.equal(parser.buildCalendarUrl(data), null);
});

test('清單只複製本人選擇的格式，Email、日曆留在文字預覽，不外傳或帶入內部資料', async t => {
  const script = JSON.parse(read('manifest.json')).content_scripts.find(s => s.js.includes('odis.js'));
  const effects = [], copies = [], callbacks = new Map();
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', err => effects.push(err.message));
  const { window: w } = new JSDOM(page(), {
    url: script.matches[0], runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole,
  });
  t.after(() => {
    w.close();
    assert.deepEqual(effects, [], '不可連線、開分頁、永久寫入、提交或跨頁傳遞');
  });
  const blocked = () => { effects.push('外部操作'); };
  w.open = w.fetch = w.navigator.sendBeacon = w.XMLHttpRequest.prototype.open = blocked;
  w.Storage.prototype.setItem = w.HTMLFormElement.prototype.submit =
    w.HTMLFormElement.prototype.requestSubmit = w.HTMLAnchorElement.prototype.click = blocked;
  w.chrome = {
    runtime: { id: 'a'.repeat(32), sendMessage: blocked, onMessage: { addListener() {} } },
    storage: { local: { get: async () => ({gwConfig:{createUrl:'https://www.chshs.ntpc.edu.tw'}}), set: blocked }, onChanged: { addListener() {} } },
  };
  Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async value => copies.push(value) } });
  w.HTMLElement.prototype.getClientRects = function () { return this.isConnected && !this.closest('[hidden]') ? [{}] : []; };
  const bind = w.HTMLElement.prototype.addEventListener;
  w.HTMLElement.prototype.addEventListener = function (type, fn, opts) {
    if (type === 'click' && this.matches('.gw-notice-tools button')) callbacks.set(this.textContent, fn);
    return bind.call(this, type, fn, opts);
  };
  for (const file of script.js) w.eval(read(file));
  await new Promise(resolve => setImmediate(resolve));
  w.document.querySelector('.gw-ntpc-preview').click();
  const box = w.document.querySelector('#gw-ntpc-dialog details');
  const output = box.querySelector('.gw-draft');
  const content = details.join('\n');
  box.querySelector('input').value = title;
  box.querySelector('textarea').value = content;
  box.querySelector('textarea').dispatchEvent(new w.Event('input'));
  const trial = box.querySelector('.gw-ntpc-trial');
  const category = box.querySelector('.gw-notice select');
  assert.equal(box.querySelector('input[type=checkbox]'), null);
  assert.equal(trial.disabled, true);
  category.value = '159';
  category.dispatchEvent(new w.Event('change'));
  assert.equal(trial.disabled, false);
  trial.click(); // 非本人點擊不能交接，亦不應影響本機工具。
  for (const button of box.querySelectorAll('.gw-notice-tools button')) button.click();
  assert.equal(output.textContent, '');
  assert.deepEqual(copies, []);
  // 只在 jsdom 內呼叫模擬頁面的回呼，不操作系統剪貼簿或真實瀏覽器。
  const run = label => callbacks.get(label)({ isTrusted: true });
  await run('複製內文');
  await run('複製無障礙 HTML');
  assert.equal(copies[0], content);
  const html = JSDOM.fragment(copies[1]);
  assert.deepEqual(parser.checkA11y(copies[1]), []);
  const link = html.querySelector('ol > li > ol > li > ul > li a');
  assert.equal(link.getAttribute('href'), 'https://example.org/demo');
  assert.match(link.title, /另開新視窗/);
  assert.ok(link.textContent && !link.textContent.includes('https://'));
  assert.equal(callbacks.has('Email 草稿'),false);
  assert.equal(callbacks.has('Google 日曆連結'),false);
  assert.equal(box.querySelector('a'), null);
  assert.equal(copies.length, 2);
  for (const value of copies) {
    assert.doesNotMatch(value, /1159900001|虛構內部主旨|示範機關|正本|副本|擬辦/);
  }
  box.querySelector('input').value = '個人意見：示範內部文字';
  for (const name of ['複製內文', '複製無障礙 HTML']) {
    await run(name);
    assert.equal(output.textContent, '');
    assert.match(box.querySelector('[role=status]').textContent, /內部簽核/);
    assert.equal(copies.length, 2);
  }
});

function localPreview(t) {
  const effects = [], copies = [], actions = new Map();
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => effects.push(e.message));
  const { window: w } = new JSDOM(read('local-preview.html'), {
    url: 'https://example.invalid/local-preview.html',
    runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc,
  });
  t.after(() => {
    w.close();
    assert.deepEqual(effects, [], '本機頁不可導向外站、連線或保存資料');
  });
  const $ = id => w.document.getElementById(id);
  const blocked = () => effects.push('意外操作');
  w.open = w.fetch = w.navigator.sendBeacon = w.XMLHttpRequest.prototype.open =
    w.HTMLAnchorElement.prototype.click = w.Storage.prototype.setItem = w.confirm =
    w.HTMLFormElement.prototype.submit = w.HTMLFormElement.prototype.requestSubmit = blocked;
  Object.defineProperty(w.navigator, 'clipboard', { value: { writeText: async value => copies.push(value) } });
  w.HTMLElement.prototype.getClientRects = function () { return this.isConnected && !this.closest('[hidden]') ? [{}] : []; };
  const bind = w.HTMLElement.prototype.addEventListener;
  w.HTMLElement.prototype.addEventListener = function (type, fn, opts) {
    if (type === 'click' && this.id) actions.set(this.id, fn);
    return bind.call(this, type, fn, opts);
  };
  const run = id => actions.get(id)({ isTrusted: true });
  // jsdom 不啟動 Worker。預先載入同一份內附 worker，在記憶體內走 PDF.js 的單執行緒分支。
  Object.assign(w, { TextDecoder, TextEncoder, ReadableStream, structuredClone });
  w.eval(read('vendor/pdf.worker.min.js'));
  for (const script of w.document.querySelectorAll('script[src]')) w.eval(read(script.getAttribute('src')));
  const change = (id, text) => {
    $(id).value = text;
    $(id).dispatchEvent(new w.Event('input'));
  };
  async function choose(bytes, name = 'demo.pdf', size = bytes.byteLength) {
    const file = { name, size, arrayBuffer: async () => bytes.slice().buffer };
    Object.defineProperty($('file'), 'files', { configurable: true, value: [file] });
    $('file').dispatchEvent(new w.Event('change'));
    for (let n = 0; n < 200 && $('source').textContent.includes('正在本機讀取'); n++) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.doesNotMatch($('source').textContent, /正在本機讀取/);
  }
  return { w, $, copies, run, choose, change };
}

test('本機頁初始與示範狀態的 axe-core 檢查，列出需要人工確認的項目', async t => {
  const { w, run } = localPreview(t);
  w.eval(readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'));
  for (const mode of ['初始', '示範', '完成模擬']) {
    if (mode === '示範') await run('demo');
    if (mode === '完成模擬') await run('simulateParallel');
    const report = await w.axe.run(w.document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
      // jsdom 無畫面排版，色彩對比需要在瀏覽器另驗。
      rules: { 'color-contrast': { enabled: false }, 'color-contrast-enhanced': { enabled: false } },
    });
    t.diagnostic(mode + '通過 ' + report.passes.length + ' 項，待人工核對 ' + report.incomplete.map(r => r.id).join('、'));
    assert.equal(report.violations.length, 0, report.violations.map(r => r.id).join('、'));
    assert.equal(w.document.querySelectorAll('main').length, 1);
    assert.equal(w.document.querySelectorAll('h1').length, 1);
  }
});

test('本機示範頁從 PDF 至預覽、複製與擬辦練習，全程不開啟外部連結', async t => {
  const { w, $, copies, run } = localPreview(t);
  await run('demo');
  assert.equal($('subject').textContent, title, $('source').textContent);
  assert.equal($('original').textContent, details.join('\n'));
  assert.equal($('title').value, title);
  assert.equal($('body').value, details.join('\n'));
  assert.deepEqual(copies, []);
  assert.equal($('render').hidden, false, $('status').textContent);
  assert.ok($('render').querySelector('ol > li > ol > li > ul > li a'));
  assert.equal(w.document.querySelector('a[href]'), null);
  const html = $('raw').textContent;
  assert.match(html, /另開新視窗/);
  assert.deepEqual(parser.checkA11y(html), []);
  await run('text');
  await run('html');
  assert.deepEqual(copies, [details.join('\n'), html]);
  await run('email');
  const email = $('result').textContent;
  assert.ok(email.includes(title) && email.includes(details[1]));
  await run('calendar');
  const [when, url] = $('result').textContent.split('\n');
  assert.equal(when, '2027/06/12 14:00–16:00');
  assert.equal(new URL(url).searchParams.get('text'), title);
  assert.equal(w.document.querySelector('a[href]'), null);
  for (const output of [...copies, email, decodeURIComponent(url)]) {
    assert.doesNotMatch(output, /1159900001|示範機關|正本|副本|示範原稿|擬辦/);
  }
  const previous = $('flow-opinion-input');
  await run('practiceFill');
  assert.ok(previous.querySelector('br'), $('practiceStatus').textContent);
  assert.equal($('unit-opinion-input').textContent, '示範原稿');
  assert.equal($('practiceFill').disabled, true);
  await run('reset');
  assert.notEqual($('flow-opinion-input'), previous);
  assert.equal($('flow-opinion-input').textContent, '');
  assert.equal($('subject').textContent + $('title').value + $('body').value + $('result').textContent, '');
  await run('demo');
  await run('practiceFill');
  assert.ok($('flow-opinion-input').querySelector('br'));
  w.dispatchEvent(new w.Event('pagehide'));
  assert.equal($('flow-opinion-input').textContent + $('original').textContent + $('raw').textContent, '');
});

test('只有內建 PDF 可一鍵模擬陳核、順會與並會，按流程逐步核對且保留原有文字', async t => {
  const { w, $, run, choose, copies, change } = localPreview(t);
  const flow = w.GW_SPEED_FLOW;
  const recorded = [];
  w.GW_SPEED_FLOW = {
    ...flow,
    button: () => assert.fail('模擬不得查找正式按鈕'),
    save: () => assert.fail('模擬不得使用正式存檔'),
    run(task, io) {
      const calls = [];
      recorded.push({ method: task.plan.method, calls });
      const stub = { ...io };
      for (const k of ['fill','save','route','send']) stub[k] = (...args) => {
        calls.push(k);
        return io[k](...args);
      };
      return flow.run(task, stub);
    },
  };
  await run('simulateReview');
  await choose(main()); // 位元組就算完全相同，透過選檔器載入時也不得開放模擬。
  await run('simulateSerial');
  assert.equal(recorded.length, 0);
  assert.equal($('practice').hidden, true);
  await run('demo');
  await run('practiceFill');
  const prior = $('flow-opinion-input').innerHTML;
  change('title', '自行編輯的公開標題');
  change('body', '自行編輯的公開內容');
  $('simulateParallel').click();
  assert.equal(recorded.length, 0);
  for (const [id, method, target] of [
    ['simulateReview', '陳核', '承辦人 → 教務主任'],
    ['simulateSerial', '順會', '承辦人 → 人事室'],
    ['simulateParallel', '並會', '承辦人 → 人事室、圖書館（同時會辦）'],
  ]) {
    const result = run(id);
    assert.ok($(id).disabled);
    await run(id);
    await result;
    assert.deepEqual(recorded.at(-1), {method, calls:['fill','save','route','send']});
    assert.equal($('simulationRoute').textContent, target);
    assert.equal($('simulationResult').hidden, false);
    assert.ok($('simulationStatus').textContent.includes(method + '模擬完成'));
    assert.match($('simulationStatus').textContent, /未實際存檔或送出/);
    assert.equal($('simulationSteps').querySelectorAll('li.done').length, 4);
    assert.equal($('simulationSteps').querySelector('[aria-current]'), null);
    assert.doesNotMatch($('simulationResult').textContent, /自行編輯|1159900001/);
    assert.equal($('flow-opinion-input').innerHTML, prior);
    assert.equal($('unit-opinion-input').textContent, '示範原稿');
    assert.equal($(id).disabled, false);
  }
  assert.equal(recorded.length, 3);
  assert.deepEqual(copies, []);
  assert.equal($('title').value, '自行編輯的公開標題');
  assert.equal($('body').value, '自行編輯的公開內容');
});

test('模擬期間清空或換檔不帶入舊結果，原函改變及滿三分鐘時停止', async t => {
  const { w, $, run, choose } = localPreview(t);
  await run('demo');
  w.matchMedia = () => ({ matches: true });
  const first = run('simulateParallel');
  assert.ok($('simulationSteps').querySelector('[aria-current=step]'));
  await run('reset');
  await first;
  w.matchMedia = () => ({ matches: false });
  assert.equal($('simulationStatus').textContent + $('simulationResult').textContent.trim(), '');
  assert.ok($('practice').hidden);
  await run('demo');
  const second = run('simulateReview');
  await choose(main());
  await second;
  assert.ok($('practice').hidden);
  assert.equal($('simulationRoute').textContent + $('simulationText').textContent, '');
  await run('demo');
  $('subject').textContent = '另一份示範公文';
  await run('simulateSerial');
  assert.ok($('simulationResult').hidden);
  assert.match($('simulationStatus').textContent, /模擬已停止/);
  await run('demo');
  const now = w.Date.now();
  w.Date.now = () => now + 180000;
  await run('simulateReview');
  assert.ok($('simulationResult').hidden);
  assert.match($('simulationStatus').textContent, /三分鐘/);
  assert.equal($('simulationSteps').querySelectorAll('li.done').length, 0);
});

test('選取虛構原函時只顯示來源，遇到缺主旨或說明的附件及錯誤檔案時停止', async t => {
  const { $, copies, choose } = localPreview(t);
  await choose(main());
  assert.equal($('subject').textContent, title, $('source').textContent);
  assert.equal($('original').textContent, details.join('\n'));
  assert.ok($('practice').hidden);
  assert.equal($('title').value + $('body').value + $('raw').textContent, '');
  for (const [bytes, name, size] of [
    [attachment(), 'demo_ATTACH1.pdf'], [main(), 'demo.txt'], [main(), 'demo.pdf', 21 * 1024 * 1024],
    [new Uint8Array(), 'empty.pdf'], [new Uint8Array([0, 1, 2]), 'invalid.pdf'],
  ]) {
    await choose(bytes, name, size);
    assert.ok($('source').classList.contains('warn'), name);
    assert.ok($('letter').hidden && $('practice').hidden);
    assert.equal($('subject').textContent + $('original').textContent, '');
  }
  assert.deepEqual(copies, []);
});

test('模擬 PDF.js 回傳超過頁數、無可讀文字或限閱提示時，停止預覽', async t => {
  const { w, $, choose } = localPreview(t);
  for (const [sample, reason] of [
    [{ numPages: 31, pages: [] }, /30 頁/],
    [{ numPages: 1, pages: [{ items: [] }] }, /讀不到文字/],
    [{ numPages: 1, pages: [{ items: [{ str: '限閱' }] }] }, /限制公開/],
  ]) {
    w.GongwenParser.readPdf = async () => sample;
    await choose(main());
    assert.match($('source').textContent, reason);
    assert.ok($('letter').hidden && $('practice').hidden);
  }
});

test('讀檔期間保留人工編輯，取消換檔或清空後不帶入舊結果', async t => {
  const { w, $, run, change } = localPreview(t);
  const reading = run('demo');
  change('title', '已手動修改');
  await reading;
  assert.equal($('subject').textContent, title);
  assert.equal($('title').value, '已手動修改');
  assert.equal($('body').value, '');
  let prompts = 0;
  w.confirm = () => { prompts++; return false; };
  await run('demo');
  assert.equal(prompts, 1);
  assert.equal($('title').value, '已手動修改');
  await run('reset');
  const pending = run('demo');
  await run('reset');
  await pending;
  assert.ok($('letter').hidden && $('render').hidden);
  assert.equal($('subject').textContent + $('title').value + $('body').value + $('raw').textContent, '');
});

test('本機頁不輸出內部資訊、不合法日期或逆序時段，拒絕剪貼簿時可自行複製', async t => {
  const { w, $, copies, run, change } = localPreview(t);
  change('title', title);
  change('body', '個人意見：示範內部文字');
  for (const action of ['preview', 'text', 'html', 'email', 'calendar']) {
    await run(action);
    assert.ok($('render').hidden && $('result').hidden && $('status').classList.contains('warn'));
  }
  for (const date of ['116年2月30日', '116年6月12日下午4時至2時', '沒有日期']) {
    change('body', date);
    await run('calendar');
    assert.match($('status').textContent, /無法辨識/);
    assert.ok($('result').hidden && !$('result').textContent);
  }
  change('body', '研習於116年6月12日上午10時開始。');
  await run('calendar');
  assert.match($('result').textContent, /10:00–11:00/);
  assert.match($('status').textContent, /推估/);
  change('body', '示範 <測試> & 核對');
  await run('preview');
  assert.match($('raw').textContent, /&lt;測試&gt; &amp;/);
  assert.equal($('render').textContent.trim(), '示範 <測試> & 核對');
  w.navigator.clipboard.writeText = async () => { throw Error('模擬拒絕'); };
  await run('text');
  assert.equal($('result').textContent, $('body').value);
  assert.match($('status').textContent, /手動複製/);
  assert.deepEqual(copies, []);
});
