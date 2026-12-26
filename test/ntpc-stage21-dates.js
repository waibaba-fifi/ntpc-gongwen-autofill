'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {guessDisableTime}=require('../extension/parser.js');
const now=new Date(2026,11,23,9,30);
const guess=(text,date='民國115年11月20日')=>guessDisableTime({
  date,subject:'公開活動',paragraphs:{說明:[{text}]}
},now);
for(const [text,day] of [
  ['116/1/15','2027-01-15'],['１１６／１／１５','2027-01-15'],['2027.01.15','2027-01-15'],
  ['116年1月15日','2027-01-15'],['116年1月15、16日','2027-01-16'],
  ['115年12月30日至1月4日','2027-01-04'],['1月4日前報名','2027-01-04'],
  ['116年1月8日（五）至10日','2027-01-10'],['116年1月8、9、10日','2027-01-10'],
  ['116年12月28日至1月2日','2028-01-02'],['116年1月8日至同月11日','2027-01-11'],
  ['一、依據116年3月1日函辦理，研習訂於116年1月15日','2027-01-15']
])test('公告下架日期 '+text,()=>{
  assert.equal(guess(text).value,day+' 23:59:59');
  assert.equal(guess(text).warning,undefined);
});
for(const text of ['116年2月30日','116/2/29','一、依據116年2月1日函辦理','115年 1月4日','請參閱附件']){
  test('不將無效、過去或引用日期當成未來活動 '+text,()=>{
    assert.equal(guess(text).value,'2027-01-13 09:30:00');
    assert.equal(guess(text).warning,undefined);
  });
}
test('發文後活動已過，保留預設建議並提醒，另有有效未來日期時不誤報',()=>{
  const g=guess('115年12月1日截止');
  assert.equal(g.value,'2027-01-13 09:30:00');
  assert.match(g.warning,/115年12月1日已過/);
  assert.equal(guess('115年12月1日截止，116/1/15研習').warning,undefined);
});
