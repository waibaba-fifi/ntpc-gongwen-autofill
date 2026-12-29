'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const P = require('../extension/parser.js');
const pdfjs = require('../extension/vendor/pdf.min.js');
pdfjs.GlobalWorkerOptions.workerSrc = require.resolve('../extension/vendor/pdf.worker.min.js');
require('../extension/demo-pdf.js');

test('Gmail 和校網共用本機辨識，保留中文原名、非 PDF 和歷程，撞名依序加尾碼', async () => {
  const title='示範校園閱讀研習實施計畫';
  const names=P.attachmentNames(['12345678_ATTACH1.pdf','12345678_ATTACH2.pdf',title+'.pdf','12345678_ATTACH4.xlsx']);
  const files=['原函.pdf','簽辦歷程表_決行.pdf',...names].map(name=>({name}));
  const saved=structuredClone(files), reads=[];
  const outgoing=await P.outgoingAttachmentNames(files,{lib:pdfjs,decode:f=>{
    reads.push(f.name);
    return globalThis.GW_DEMO_PDF('attachment');
  }});
  assert.deepEqual(reads,['附件1.pdf','附件2.pdf']);
  assert.deepEqual(outgoing,['原函.pdf','簽辦歷程表_決行.pdf',title+' (1).pdf',title+' (2).pdf',title+'.pdf','附件4.xlsx']);
  assert.deepEqual(files,saved);
});

function mockPages(pages,read=[]) {
  return {getDocument:()=>({promise:Promise.resolve({numPages:pages.length,async getPage(p) {
    read.push(p);
    return {getViewport:()=>({width:595,height:842}),getTextContent:async()=>({
      items:pages[p-1].map((str,i)=>({str,transform:[1,0,0,12,40,800-i*30]}))
    })};
  }})})};
}
test('第一頁僅頁首雜訊仍取第二頁，第三頁不讀，保留副檔名大小寫',async()=>{
  const calls=[],noise=Array(8).fill('第 1 頁');
  const run=pages=>P.outgoingAttachmentNames([{name:'附件2.PDF'}],{lib:mockPages(pages,calls),decode:()=>new Uint8Array()});
  assert.deepEqual(await run([noise,['示範教學活動計畫'],['另一份簡章']]),['示範教學活動計畫.PDF']);
  assert.deepEqual(await run([[],[],['第三頁才有的標題']]),['附件2.PDF']);
  assert.deepEqual(calls,[1,2,1,2]);
});
test('無文字、加密、格式錯誤和無法套用的標題均保留原序號，下一份仍可命名',async()=>{
  const names=['附件1.pdf','附件2.pdf','附件3.pdf','附件4.pdf','附件5.pdf'];
  const lib={getDocument({data}) {
    if (data===2) return {promise:Promise.reject(new Error('password'))};
    if (data===3) throw Error('PDF');
    return mockPages([data===1?[]:[data===4?'不公開測試計畫':'示範研習議程']]).getDocument();
  }};
  assert.deepEqual(await P.outgoingAttachmentNames(names.map(name=>({name})),{
    lib,decode:f=>names.indexOf(f.name)+1,acceptable:name=>!name.includes('不公開')
  }),[...names.slice(0,4),'示範研習議程.pdf']);
});
test('解析無回應時結束讀取，整批不逐件等候',async()=>{
  let started=0, stopped=0;
  const lib={getDocument(){started++;return {promise:new Promise(()=>{}),destroy:async()=>{stopped++;}};}};
  const names=['附件1.pdf','附件2.pdf'];
  assert.deepEqual(await P.outgoingAttachmentNames(names.map(name=>({name})),{lib,decode:()=>null,timeout:20}),names);
  assert.equal(started,1);
  assert.equal(stopped,1);
});
