// node --expose-internals scripts/audit-flow.cjs <upstream checkout> <local report.html>
'use strict';
const fs=require('node:fs'), path=require('node:path'),crypto=require('node:crypto');
let parser;
try{parser=require('acorn')}catch{parser=require('internal/deps/acorn/acorn/dist/acorn')}
const rows=[],files=[],sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const kinds={IfStatement:'條件',ConditionalExpression:'三元',LogicalExpression:'短路',SwitchStatement:'分支',SwitchCase:'分支',ReturnStatement:'返回',ThrowStatement:'拋錯',BreakStatement:'跳出',ContinueStatement:'跳過',CatchClause:'捕捉',ChainExpression:'選用鏈',AwaitExpression:'等待',ForStatement:'迴圈',WhileStatement:'迴圈',DoWhileStatement:'迴圈',ForOfStatement:'迴圈',ForInStatement:'迴圈',AssignmentPattern:'預設'};
for(const [side,dir] of [['新北',path.resolve(__dirname,'..')],['桃園',process.argv[2]]]){
 const src=path.join(dir,'extension'),ver=JSON.parse(fs.readFileSync(path.join(src,'manifest.json'))).version;
 for(const name of fs.readdirSync(src).filter(x=>x.endsWith('.js')).sort()){
  const s=fs.readFileSync(path.join(src,name),'utf8').replace(/\r\n/g,'\n'),i=files.length;
  const f={side,ver,name,sha:sha(s),s,count:0};files.push(f);
  function visit(n,fn,parent){
   if(!n||!n.type)return;
   if(/Function/.test(n.type))fn=n.id?.name||parent?.id?.name||parent?.key?.name||parent?.left?.property?.name||fn+'@'+n.loc.start.line;
   let k=kinds[n.type];
   if(n.type==='AssignmentExpression'&&['&&=','||=','??='].includes(n.operator))k='短路';
   if(n.type==='CallExpression'||n.type==='NewExpression'){
    const method=n.callee.name||n.callee.property?.name;
    if(/^(setTimeout|setInterval|now|timeout|wait|delay|sleep|alarm|race|MutationObserver)$/.test(method))k='計時與監聽';
    else if(/^(requireThat|fail|stop|deny|abort|refused|reject|confirm|alert|some|every|filter|find|findIndex|test|includes|has|match|matches|startsWith|endsWith)$/.test(method))k='判斷呼叫';
   }
   if(k){
    const expr=n.test||n.discriminant||n;
    rows.push([i,n.loc.start.line,n.loc.start.column+1,k,fn,expr.start,expr.end,n.start,n.end,sha(s.slice(expr.start,expr.end))]);f.count++;
   }
   for(const child of Object.values(n))if(Array.isArray(child)){for(const v of child)visit(v,fn,n)}else if(child?.type)visit(child,fn,n);
  }
  visit(parser.parse(s,{ecmaVersion:'latest',locations:true,sourceType:'script',allowHashBang:true}),'全域');
 }
 console.log(side,ver,files.filter(x=>x.side===side).length,files.filter(x=>x.side===side).reduce((n,f)=>n+f.count,0));
}
const sets=['新北','桃園'].map(side=>new Set(rows.filter(r=>files[r[0]].side===side).map(r=>r[9])));
for(const r of rows)r[9]=sets.every(set=>set.has(r[9]))?'兩版有相同片段':'本版文字不同';
const data=JSON.stringify({rows,files}).replace(/</g,'\\u003c');
fs.writeFileSync(process.argv[3],`<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><title>新北 × 桃園｜公文小幫手流程清冊</title>
<style>body{font:16px/1.6 system-ui;margin:2% 4%;color:#143537;background:#f7faf8}nav{position:sticky;top:0;background:#f7faf8;padding:12px 0}button,select,input{font:inherit;border:1px solid #9bbab4;padding:6px;border-radius:6px;background:white;margin:3px}button{cursor:pointer;background:#074e47;color:white}article{padding:10px 16px;background:white;border-bottom:1px solid #cfdfdc}pre,code{white-space:pre-wrap;overflow-wrap:anywhere}summary{cursor:pointer}b{color:#006960}</style>
<h1>新北 × 桃園　流程清冊</h1><p id="stats"></p>只計自有 JavaScript。每個語法節點各列一次，可能互相包含。文字不同不代表多設限制。點一列展開程式。僅本機查詢。</p>
<details><summary>逐檔統計及 SHA-256（統一換行）</summary><pre id="hashes"></pre></details>
<nav id="filters"><input id="q" placeholder="函式、訊息或程式碼"><button id="prev">上一頁</button><button id="next">下一頁</button> <b id="count"></b></nav><main id="list"></main>
<script>const {rows,files}=${data};
const el=id=>document.getElementById(id), add=(p,t,v)=>{let x=document.createElement(t);x.textContent=v;p.append(x);return x};
el('stats').textContent=['新北','桃園'].map(s=>{const a=files.filter(f=>f.side===s);return s+' '+a[0].ver+'　'+a.length+' 檔　'+a.reduce((n,f)=>n+f.count,0)+' 個節點'}).join('　｜　');
el('hashes').textContent=files.map(f=>[f.side,f.name,f.count,f.sha].join('  ')).join('\\n');
let page=0,hits=rows;
const filters=[['版本',r=>files[r[0]].side],['程式',r=>files[r[0]].name],['類型',r=>r[3]],['片段',r=>r[9]]].map(([title,key])=>{
 const s=document.createElement('select');el('filters').insertBefore(s,el('q'));add(s,'option',title).value='';
 for(const v of [...new Set(rows.map(key))].sort())add(s,'option',v);return r=>!s.value||key(r)===s.value;
});
function show(){
 el('list').replaceChildren();el('count').textContent=hits.length+' 筆　第 '+(hits.length?page+1:0)+' / '+Math.ceil(hits.length/100)+' 頁';
 el('prev').disabled=!page;el('next').disabled=(page+1)*100>=hits.length;
 for(const [i,l,c,k,fn,a,b,u,v,d] of hits.slice(page*100,page*100+100)){
 const f=files[i],x=add(add(el('list'),'article',''),'details',''),h=add(x,'summary','');
 add(h,'b',f.side+'　'+f.name+' '+l+':'+c+'　'+fn+'　'+k+'　'+d);
 add(h,'code','　'+f.s.slice(a,Math.min(b,a+155))+(b-a>155?'…':''));
 x.ontoggle=()=>{if(x.open&&!x.querySelector('pre'))add(x,'pre',f.s.slice(u,v))};
 }}
el('filters').oninput=()=>{page=0;const q=el('q').value.toLowerCase();hits=rows.filter(r=>filters.every(f=>f(r))&&(!q||r[4].toLowerCase().includes(q)||files[r[0]].s.slice(r[5],r[6]).toLowerCase().includes(q)));show()};
el('prev').onclick=()=>{page--;show()};el('next').onclick=()=>{page++;show()};show()</script></html>`);
