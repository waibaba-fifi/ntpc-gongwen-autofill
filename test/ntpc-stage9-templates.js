// node test/ntpc-stage9-templates.js — 純文字、虛構活動，無網站、儲存 API 或真實資料。
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const env = vm.createContext({});
for (const file of ['edition', 'sign-templates']) {
  vm.runInContext(readFileSync(require.resolve('../extension/' + file + '.js'), 'utf8'), env);
}
const expand = env.GW_EXPAND_TEMPLATE;
const subject = '檢送「示範閱讀研習」實施計畫，請查照。';
const draft = '擬轉知「{活動}」，活動時間為{時間}。';
const day = '116年6月12日';

test('活動名稱、活動日期和換行時段可以帶入，保留原擬辦的換行與未支援欄位', () => {
  const template = '「{活動}」\n{時間}\n｛活動｝　｛時間｝\n{地點}';
  const body = '一、活動名稱：示範閱讀工作坊。\n二、研習時間：１１６年６月１２日(星期六)下午1時30\n分至4時，地點：示範教室。';
  const time = day + '（星期六）下午1時30分至4時';
  const before = JSON.stringify(env.GW_SIGN_TEMPLATES);
  assert.equal(expand(template, subject, body), '「示範閱讀工作坊」\n' + time + '\n示範閱讀工作坊　' + time + '\n{地點}');
  assert.equal(JSON.stringify(env.GW_SIGN_TEMPLATES), before);
  assert.equal(expand(template, '', ''), template);
});

test('辨識只有主旨的活動名稱、未加引號的辦理敘述與已確認的活動日期', () => {
  assert.equal(expand(draft, subject, ''), '擬轉知「示範閱讀研習」，活動時間為{時間}。');
  assert.equal(expand('{活動}', '有關辦理示範教學工作坊一案，請查照。'), '示範教學工作坊');
  assert.equal(expand('{活動}', '示範校園閱讀研習'), '示範校園閱讀研習');
  assert.equal(expand('{時間}', '本校訂於' + day + '召開課程會議。', ''), day);
  assert.equal(expand('{時間}', '本校訂於' + day + '召開課程會議。', '開會時間：' + day + '上午9時。'), day + '上午9時');
  assert.equal(expand('{活動}', '', '一、會議名稱：「示範會議」。'), '示範會議');
  assert.equal(expand('{活動}', '', '活動名稱：待定。'), '{活動}');
  assert.equal(expand('{活動}', '轉知「示範講座」與「示範研習」。'), '{活動}');
  assert.equal(expand('{活動}', '檢送年度預算書，請查照。'), '{活動}');
  assert.equal(expand('{活動}', '', '活動名稱：示範場次甲。\n活動名稱：示範場次乙。'), '{活動}');
});

test('報名、申請和收件日期不會取代活動時間', () => {
  const body = [
    '一、依據116年5月1日函辦理。',
    '二、報名日期：即日起至116年6月1日止。',
    '三、本校訂於' + day + '(星期六)上午9時至12時假示範教室辦理工作坊。',
    '四、請於116年6月5日前完成申請。',
  ].join('\n');
  assert.equal(expand(draft, subject, body), '擬轉知「示範閱讀研習」，活動時間為' + day + '（星期六）上午9時至12時。');
  assert.equal(expand('{時間}', subject, '研習時間：' + day + '，報名截止日期：116年6月1日。'), day);
  for (const label of ['申請時間', '研習報名日期', '收件時間', '公告日期', '繳件時間', '投稿日期', '填報時間', '限辦日期']) {
    assert.equal(expand('{時間}', subject, label + '：' + day), '{時間}', label);
  }
});

test('僅取日期與時間，不附帶地點、聯絡段落、遮蔽字串或網址', () => {
  assert.equal(expand('{時間}', subject, '（一）研習日期：' + day + '，時間：下午2時至4時，聯絡方式另附。'), day + '下午2時至4時');
  for (const omitted of ['聯絡時間：', '聯絡人可洽時間：', '電話服務時間：', '諮詢日期：', '〔聯絡資訊略〕研習時間：']) {
    assert.equal(expand('{時間}', subject, omitted + day + '下午2時'), '{時間}');
  }
  for (const heading of ['聯絡方式', '申請說明', '報名資訊']) {
    assert.equal(expand('{時間}', subject, heading + '：\n（一）時間：' + day), '{時間}');
  }
  for (const unsafe of ['〔聯絡資訊略〕', 'demo@example.invalid', 'https://example.org/demo', '{時間}', '〔整項已遮蔽〕']) {
    assert.equal(expand('{活動}', '', '活動名稱：' + unsafe), '{活動}');
  }
});

test('民國、西元、斜線日期與跨中午時段保留原意，不推測缺少的時段', () => {
  const cases = [
    ['時間：116/6/12(六)14:10–16:00', '116/6/12（六）14:10–16:00'],
    ['時間：12/16 14:10-16:00', '12/16 14:10-16:00'],
    ['開會時間：2027年6月12日上午11時至下午1時。', '2027年6月12日上午11時至下午1時'],
    ['活動日期：6月12日。', '6月12日'],
    ['二、示範社群會議： (一)時間：116年6月12日（星期六）上午10時-下午16時。', day+'（星期六）上午10時至下午4時'],
    ['(一)時間：116年6月12日上午10時 - 下午16時30分。',day+'上午10時至下午4時30分'],
    ['研習時間：116年6月12日下午１３：１０至下午１６：２０。',day+'下午1:10至下午4:20'],
    ['研習時間：116年6月12日晚上19時至晚上21時。',day+'晚上7時至晚上9時'],
    ['研習訂於116年6月12日下午2時至4時。', day + '下午2時至4時'],
    ['會議日期：116年6月12日，下午2時至4時。', day + '下午2時至4時'],
    ['會議時間：116年6月12日下午2時。', day + '下午2時'],
    ['日期：117年2月29日。', '117年2月29日'],
  ];
  for (const [body, expected] of cases) assert.equal(expand('{時間}', subject, body), expected, body);
});

test('未辨明、日期不合法、場次互斥或時間倒置，保留變數供人工補齊', () => {
  for (const body of [
    '時間：待另行通知。', '活動時間：即日起至116年6月12日止。', '課程時間：116年6月12日前。',
    '辦理日期：116年2月29日。', '活動時間：116/13/1 14:00', '時間：116年6月12日25:00','研習時間：116年6月12日下午24時','時間：116年6月12日上午16時',
    '會議時間：116年6月12日14:60', '時間：116年6月12日下午4時至2時',
    '研習時間：116年6月12日、6月13日', '活動日期：116年6月12日或同月13日',
    '本局訂於116年6月12日之前辦理研習', '研習時間：116年6月12日上午9時，或下午2時至4時。',
    '研習時間：116年6月12日上午9時\n研習時間：116年6月13日上午9時。',
  ]) assert.equal(expand(draft, subject, body), '擬轉知「示範閱讀研習」，活動時間為{時間}。', body);
});

test('空值不移除待補句子，既有非活動範本維持原樣', () => {
  assert.equal(expand(draft), draft);
  assert.equal(expand(draft, null, {}), draft);
  assert.equal(expand('', subject, '活動時間：' + day), '');
  assert.equal(expand('擬陳閱後存查。', subject, '活動時間：' + day), '擬陳閱後存查。');
  assert.equal(expand('{活動}／{時間}', subject, '報名：' + day), '示範閱讀研習／{時間}');
});
