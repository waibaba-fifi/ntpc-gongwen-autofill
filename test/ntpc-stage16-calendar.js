// 虛構公告。只解析網址字串，不使用瀏覽器、網路或日曆帳戶。
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../extension/edition.js');
require('../extension/parser.js');
require('../extension/notice.js');

const title = '示範課程研習';
const rows = list => list.map(text=>({text}));
const event = (lines,subject=title) => GW_NOTICE.calendar({
  subject, date:'中華民國116年3月4日', paragraphs:{說明:rows(lines)}
});
function verify(item, expected, where='') {
  assert.ok(item, '應產生日曆連結');
  const url = new URL(item.url);
  assert.equal(url.origin,'https://calendar.google.com');
  assert.equal(url.pathname,'/calendar/render');
  assert.equal(url.searchParams.get('action'),'TEMPLATE');
  assert.equal(url.searchParams.get('dates'),expected);
  assert.equal(url.searchParams.get('location') || '',where);
  assert.equal(item.location,where);
}
const slot = '20270612T140000/20270612T160000';

test('會議資訊優先於說明中的活動，剝除多層編號並保留會場名稱',()=>{
  const g = {
    subject:title, docNo:'1159900001', agency:'示範單位',
    paragraphs:{
      說明:rows(['活動時間：116年6月1日', '活動地點：示範會場']),
      會議資訊:rows(['一、（一）開會時間：１１６年６月１２日（六）下午２時至４時。','二、開會地點：示範校區 A 棟。'])
    }
  };
  const input = JSON.stringify(g);
  const item = GW_NOTICE.calendar(g);
  verify(item,slot,'示範校區 A 棟');
  assert.equal(item.dateLabel,'2027/06/12 14:00–16:00');
  assert.equal(item.text,title);
  assert.doesNotMatch(decodeURIComponent(item.url),/1159900001|示範單位|示範會場/);
  assert.equal(JSON.stringify(g),input);
});

test('公開說明中的編號欄位，西元日期、全形時分與空白',()=>{
  verify(event(['（一）會議時間：2027年6月12日 14：00 至 16：00','（二）會議地點：示範會議室']),slot,'示範會議室');
  verify(event(['１．活動日期：116/6/12','（2）時間：14:00 - 16:00','乙、地點：示範會議室']),slot,'示範會議室');
  verify(event(['1、開 會 時 間：2027-06-12 14:00-16:00','2、開 會 地 點：示範教室']),slot,'示範教室');
});

test('日期和時間用空白分隔時，保留一位數日期並辨識同列地點',()=>{
  verify(event(['一、開會時間：116/6/1 14:00-16:00 開會地點：示範教室']),
    '20270601T140000/20270601T160000','示範教室');
});

test('一般活動略去報名、限辦、回覆及發文日期，使用活動日期和場地',()=>{
  verify(event(['研習報名截止日為116年6月1日。','系統限辦日：116年6月2日。','請於116年6月3日回覆是否參加。','發文日期：116年4月5日','研習訂於116年6月12日下午2時至4時辦理。','（一）研習地點：示範教室。']),slot,'示範教室');
  verify(event(['報名至116年5月4日，研習時間：116年6月12日，下午2時至4時；地點：示範教室。']),slot,'示範教室');
});

test('主旨與說明皆只有行政日期時不產生行程',()=>{
  for (const prefix of ['活動報名截止', '限辦日期','回覆期限','研習報名時間','發文日期','收件日期','填報期限','活動辦理期限','依據']) {
    const value = prefix+'：116年6月12日';
    assert.equal(event([value]),null,prefix);
    assert.equal(event([],value),null,prefix);
  }
  assert.equal(event(['地點：示範會議室']),null);
  assert.equal(event(['相關資料 https://example.org/news/2027/6/12']),null);
  assert.equal(GW_NOTICE.calendar(null),null);
});

test('保留原版年分補足、全天、單一開始時間及主旨日期',()=>{
  verify(event(['活動日期：6月12日']), '20270612/20270613');
  verify(event(['訂於116年6月12日上午9時辦理。']), '20270612T090000/20270612T100000');
  verify(event(['報名期限：116年6月5日'],'訂於116年6月12日下午2時至4時辦理研習'),slot);
});

test('無效日期、時段逆序或候選衝突不使用主旨日期替代',()=>{
  for (const value of ['116年2月29日','116年13月12日','116年6月12日16:00-14:00','116年6月12日25:00','116年6月12日至116年6月13日']) {
    assert.equal(event(['開會時間：'+value],'研習報名至116年6月1日'),null,value);
  }
  assert.equal(event(['開會時間：116年6月12日','開會時間：116年6月13日']),null);
  verify(event(['會議時間：116年6月12日','地點：示範會場','地點：示範教室']),'20270612/20270613');
});

test('十二月原函列一月活動時使用翌年，明列年度仍優先',()=>{
  const date='115年12月29日';
  for(const [when,yr] of [['1月4日','2027'],['115年1月4日','2026']]){
    const item=GW_NOTICE.calendar({date,subject:title,paragraphs:{說明:rows(['活動時間：'+when+'上午10時'])}});
    assert.ok(new URL(item.url).searchParams.get('dates').startsWith(yr+'0104'));
  }
});
