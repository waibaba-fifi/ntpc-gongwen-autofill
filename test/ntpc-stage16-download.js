'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'), fs=require('node:fs'),path=require('node:path');
function fixture(options={}){
  let determine,change,size;
  const log=[], hits=[];
  const extension='a'.repeat(32);
  const ctx=vm.createContext({URL,setTimeout,CH_FOLDER:options.folder,
    async saveCopies(meta,files,opts,job){
      const file=files[0];
      size=Buffer.from(file.b64,'base64').length;
      const id=11;
      start(id,'下載.pdf',{byExtensionId:extension,url:'data:'+file.type+';base64,'+file.b64});
      job.record(id,file.name);
      return {saved:1};
    },
    chrome:{runtime:{id:extension},downloads:{
    onDeterminingFilename:{addListener(fn){determine=fn;}},
    onChanged:{addListener(fn){change=fn;}},
    async search({id}){hits.push(id);return [{id,fileSize:id===11?(options.testSize??size):100,exists:true,state:'complete',filename:'/Downloads/'+log.at(-1).filename}];}
  }}});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../extension/ntpc-downloads.js'),'utf8'),ctx);
  const plan={no:'1159900001',subject:'研習 / 測試',names:['活動說明.pdf'],count:1,incognito:false};
  const job=ctx.GW_NTPC_DOWNLOADS.begin({...plan,...options},()=>true);
  function start(id,name,extra={}){
    determine({id,filename:name,url:'blob:https://doc2-4.ntpc.gov.tw/example',...extra},r=>log.push(r));
  }
  return {log,hits,start,job,busy:ctx.GW_NTPC_WORK_BUSY.downloads,complete:id=>change({id,state:{current:'complete'}})};
}
test('RTF 直接存檔保留內容及副檔名',async()=>{
  const raw=Buffer.from('{\\rtf1 sample}').toString('base64');
  let received;
  const folder={writable:async()=>folder,async writeFile(dir,path,data){
    received={path,data};
    return {actual:path.split('/').pop(),bytes:Buffer.from(data,'base64').length,finished:true};
  }};
  const f=fixture({folder,names:['表格.rtf'],includePdf:false});
  await f.job.prepare({});
  assert.ok(await f.job.save('表格.rtf',raw));
  assert.equal(received.data,raw);
  assert.ok(received.path.endsWith('.rtf'));
  f.job.end();
});
test('授權自動存檔後直接寫入同案原函、附件與歷程，不啟動一般下載',async()=>{
  const paths=[];
  const folder={
    writable:async()=>folder,
    async writeFile(dir,relative,b64){
      assert.equal(dir,folder);
      paths.push(relative);
      return {actual:relative.split('/').pop(),bytes:Buffer.from(b64,'base64').length,finished:true};
    }
  };
  const pdf=Buffer.from('%PDF-1.7\n%%EOF').toString('base64');
  const first=fixture({folder});
  assert.equal((await first.job.prepare({})).direct,true);
  assert.ok(await first.job.save('活動說明.pdf',pdf));
  assert.ok(await first.job.save(null,pdf));
  assert.equal((await first.job.done()).received,2);
  assert.equal(first.job.originals().source,'direct');
  first.job.end();
  const name='簽辦歷程表.pdf';
  const history=fixture({folder,includePdf:false,mailOnly:true,names:[name]});
  await history.job.prepare({});
  assert.ok(await history.job.save(name,pdf));
  assert.equal((await history.job.done()).received,1);
  history.job.end();
  assert.equal(new Set(paths.map(p=>path.dirname(p))).size,1);
  assert.equal(paths.length,3);
  assert.deepEqual([...first.log,...history.log],[]);
});
test('限定當次來源與檔名，原函和附件同目錄，讀回個別 ID 的完成狀態',async()=>{
  const f=fixture();
  f.start(1,'活動說明.pdf',{url:'https://example.org/files'});
  f.start(2,'其他檔案.pdf');f.start(3,'115E0000001.pdf',{incognito:true});
  f.complete(1);f.complete(2);assert.deepEqual(f.log,[]);
  f.start(4,'115E0000001.pdf');f.complete(4);
  f.start(5,'活動說明.pdf');f.complete(5);
  await new Promise(r=>setImmediate(r));
  assert.equal((await f.job.done()).ok,true);
  assert.deepEqual(f.hits,[4,5]);
  assert.match(f.log[0].filename,/^公文\/\d+年\d+月\/1159900001_研習_測試\/1159900001_原函.pdf$/);
  assert.ok(f.log[1].filename.endsWith('/活動說明.pdf'));
  assert.ok(f.log.every(r=>r.conflictAction==='uniquify'));
  assert.equal(f.busy(),true);
  f.job.end();f.start(6,'115E0000002.pdf');assert.equal(f.log.length,2);
  assert.equal(f.busy(),false);
});
test('取消下載不等於存檔完成，工作結束不再接收其他檔案',async()=>{
  const f=fixture();
  f.start(7,'活動說明.pdf');f.job.end();f.complete(7);
  assert.equal((await f.job.done()).ok,false);assert.deepEqual(f.hits,[]);
});

test('保留原版 saveCopies 的中文附件名，避免 Chrome 將 data 下載另存成下載.pdf',async()=>{
  const f=fixture(),pdf=Buffer.from('%PDF-1.7\n%%EOF').toString('base64');
  assert.equal(await f.job.save('活動說明.pdf',Buffer.from('<html>login</html>').toString('base64')),false);
  assert.equal(await f.job.save('其他附件.pdf',pdf),false);
  assert.equal(await f.job.save('活動說明.pdf',pdf),true);
  assert.equal(await f.job.save('活動說明.pdf',pdf),false);
  await new Promise(r=>setImmediate(r));
  f.start(12,'115E0000001 (3).pdf');f.complete(12);
  await new Promise(r=>setImmediate(r));
  assert.equal(f.log.length,2);
  assert.ok(f.log[0].filename.endsWith('/活動說明.pdf'));
  assert.equal(f.log[1].filename,f.log[0].filename.replace('活動說明.pdf','1159900001_原函.pdf'));
  assert.equal((await f.job.done()).ok,true);
  assert.deepEqual(f.hits,[11,12]);
  f.job.end();
});

test('隨信檔案單獨下載，期間不得接管同名一般附件或其他原函',async()=>{
  const f=fixture({mailOnly:true,includePdf:false});
  f.start(1,'活動說明.pdf');f.start(2,'115E0000001.pdf');
  assert.equal(f.job.arm(),false);assert.deepEqual(f.log,[]);
  const pdf=Buffer.from('%PDF-1.7\n%%EOF').toString('base64');
  assert.equal(await f.job.save('活動說明.pdf',pdf),true);
  assert.equal((await f.job.done()).ok,true);
  assert.equal(f.log.length,1);
  f.job.end();
});
test('隨信原函只能在勾選附件已交付後要求一次，忽略其他同時下載',async()=>{
  const f=fixture({mailOnly:true,includePdf:true});
  assert.equal(f.job.arm(),false);f.start(1,'115E0000001.pdf');
  assert.deepEqual(f.log,[]);
  assert.equal(await f.job.save('活動說明.pdf',Buffer.from('%PDF-1.7\n%%EOF').toString('base64')),true);
  assert.equal(f.job.arm(),true);assert.equal(f.job.arm(),false);
  f.start(12,'115E0000001.pdf');f.complete(12);
  assert.equal((await f.job.done()).ok,true);
  assert.equal(f.log.length,2);f.job.end();
});

test('已回報完成但實際檔案大小不符，不可認定取檔成功',async()=>{
  const f=fixture({includePdf:false,mailOnly:true,testSize:1});
  const pdf=Buffer.from('%PDF-1.7\n%%EOF').toString('base64');
  assert.ok(await f.job.save('活動說明.pdf',pdf));
  await new Promise(r=>setImmediate(r));
  const r=await f.job.done();
  assert.equal(r.ok,false);assert.match(r.reason,/檔案大小/);
  assert.equal(f.job.receipt(),undefined);
  f.job.end();
});

test('匯出原函的新名稱只用於本機路徑，郵件仍可按原鍵取得同份檔案',async()=>{
  const mainName='1151201函-示範研習（公文）(PDF).pdf';
  const f=fixture({mainName,names:[],count:0});
  f.start(6,'115E0000001.pdf',{url:'blob:https://doc2-4.ntpc.gov.tw/11111111-1111-4111-8111-111111111111'});
  f.complete(6);
  await new Promise(r=>setImmediate(r));
  assert.ok((await f.job.done()).ok);
  assert.equal(f.log[0].filename.split('/').pop(),mainName);
  assert.equal(f.job.originals().files[0].name,'1159900001_原函.pdf');
  assert.equal(f.job.originals().files[0].actual,mainName);
  f.job.end();
});
test('下載管理員拒絕跨案原函名稱、路徑及偽裝副檔名',()=>{
  for(const mainName of ['../原函.pdf','1159900002-研習（公文）.pdf','1159900001_原函(PDF).exe','1151201函-a/../a（公文）.pdf','abc.pdf',null]){
    assert.equal(fixture({mainName}).job,undefined);
  }
});
