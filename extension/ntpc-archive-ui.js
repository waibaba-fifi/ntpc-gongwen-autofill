// 已決待歸的同案核對窗。這裡不操作核判存查或憑證，執行一律經由逐筆核對的歸檔介面。
(function (root) {
  'use strict';
  const mounted = new WeakMap();
  const role = 'DeciWaitFill';
  const labels = {
    note:['批示','主管批示','決行批示','決行意見','核判批示','核判意見'],
    classification:['分類號','分類'],caseNo:['案次','案次號'],retention:['保存年限','保管年限'],
    fileNo:['檔號'],method:['結案方式'],agency:['來文機關'],date:['決行日期']
  };
  // 沿用桃園版 1.9.63 的「只勾如擬」。預勾仍依使用者指定只勾純如擬。
  const preset = note=>/^(?:如擬[。！!．.]?\s*)+$/u.test((note||'').trim());
  const good=preset;
  // 每個類別只套用該類上次成功判存的選擇。其他類別保留本來的建議。
  const ed=root.GW_EDITION;
  const core=root.GW_NTPC_ARCHIVE;
  function recommend(subject,memory){
    const {preferred,standard}=core.suggestion(subject,memory);
    return preferred||standard;
  }
  function populate(category,subject,prefs,keep=false){
    const {memory,profile,menu,favorites,expanded}=prefs;
    const {preferred,standard,keyword}=core.suggestion(subject,memory,profile);
    const known=new Map(expanded?menu.all:menu.local);
    const selected=keep?category.value:preferred||standard;
    for(const id of [preferred,standard,memory.last,selected])if(id && !known.has(id) && (menu.all.has(id) || id!==standard))
      known.set(id,menu.all.get(id)||'自訂');
    category.replaceChildren();
    const option=(id,label)=>{
      const el=category.ownerDocument.createElement('option');
      el.value=id;el.textContent=label;category.append(el);
    };
    option('','沿用系統分類');
    const first=preferred||standard;
    const ids=[...new Set([first,memory.last,...favorites,...known.keys()])].filter(id=>id && known.has(id));
    for(const id of ids){
      const mark=id===preferred?(keyword?'關鍵字「'+keyword+'」':'上次同類'):id===standard?'建議':id===memory.last?'上次使用':favorites.has(id)?'常用':'';
      option(id,id+' '+known.get(id)+(mark?'（'+mark+'）':''));
    }
    category.value=known.has(selected)?selected:'';
  }
  const read = el=>(el?.innerText || el?.textContent || '').trim();
  const one = (node,selector)=>{
    const list = node.querySelectorAll(selector);
    return list.length === 1 ? list[0] : null;
  };
  function visible(el) {
    if (!el?.isConnected || el.closest('[hidden],[inert],[aria-hidden=true],[aria-busy=true]')) return false;
    const style = root.getComputedStyle(el);
    return el.getClientRects().length > 0 && style.display !== 'none' &&
      style.visibility === 'visible' && style.opacity !== '0';
  }
  // 只認同一張表的明確表頭。重複、合併或藏起的欄位都不拿來判定。
  function indices(table) {
    const head = one(table,':scope > thead > tr');
    if (!head || [...head.cells].some(c=>c.tagName!=='TH'||c.rowSpan!==1||c.colSpan!==1||c.querySelector('table'))) return null;
    const names = [...head.cells].map(c=>visible(c) ? read(c).replace(/\s+/g,'') : '');
    const columns = {width:names.length};
    for (const [key,allowed] of Object.entries(labels)) {
      const found = names.map((name,i)=>allowed.includes(name) ? i : -1).filter(i=>i>=0);
      if (found.length === 1) columns[key] = found[0];
    }
    return columns;
  }
  function fields(tr,columns) {
    const value = key=>{
      if (!Number.isInteger(columns[key])) return '';
      const cell = tr.cells[columns[key]];
      if (!visible(cell) || cell.querySelector('input,textarea,select,button,table')) return '';
      const text = read(cell);
      return /^[-—…]+$|^(?:待核對|未指定|待填)$/.test(text) ? '' : text;
    };
    const data = Object.fromEntries(Object.keys(labels).map(key=>[key,value(key)]));
    if (/^(?:已決待歸|已決待發|核判存查|存查|決行|發文|待辦|[\d年月日/:.\s-]+)$/.test(data.note)) data.note = '';
    return data;
  }
  // 沿用原版藍色標頭、批示標籤和核對清單，樣式限制在核對窗內。
  const style = `
    :host{all:initial} *{box-sizing:border-box} [hidden]{display:none!important}
    .gw-modal{position:fixed;inset:0;margin:auto;padding:0;border:0;width:min(720px,96vw);max-height:90vh;
      background:white;color:#1e293b;border-radius:12px;box-shadow:0 18px 46px #0005;font:14px/1.55 "Microsoft JhengHei",sans-serif}
    .gw-modal[open]{display:flex;flex-direction:column}.gw-modal::backdrop{background:rgba(15,23,42,.48)}
    .gw-modal-h,.gw-modal-f,.tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
    .gw-modal-h{justify-content:space-between;background:#1e3a8a;color:#fff;padding:12px 16px;font-weight:bold;font-size:16px}
    .gw-modal-b{overflow:auto;padding:12px 16px}.gw-modal-f{padding:10px 16px;border-top:1px solid #e2e8f0;background:#f8fafc;justify-content:flex-end}
    .tools{margin:8px 0}.tools input{min-width:140px;flex:1;font:inherit;border:1px solid #cbd5e1;border-radius:8px;padding:6px 10px}
    button{background:white;color:#1e293b;font:inherit;font-weight:700;cursor:pointer;padding:5px 10px;border:1px solid #cbd5e1;border-radius:8px}
    button:enabled:hover{background:#eef2ff;color:#1e3a8a}button:disabled{color:#64748b;background:#e2e8f0;cursor:not-allowed}
    .gw-modal-x{border:0;color:white;background:#ffffff26;padding:2px 9px}.pri:enabled{background:#1d4ed8;color:white}
    .gw-batch-row{display:flex;gap:9px;align-items:flex-start;padding:9px;border:1px solid #e2e8f0;border-radius:8px;margin:7px 0}
    .gw-batch-row:hover{background:#f8fafc}.gw-batch-row input{height:17px;width:17px;flex:none}
    .gw-batch-info{flex:1;overflow-wrap:anywhere}.gw-batch-subj{font-weight:bold;cursor:pointer}
    .gw-note-pill{display:inline-block;margin-left:6px;border-radius:12px;padding:1px 8px;background:#f1f5f9}
    .good{background:#dcfce7;color:#166534}.warn{background:#fef3c7;color:#92400e}.reason{color:#92400e}
    .gw-batch-meta,.reason,#gw-bm-count{font-size:13px}#gw-bm-count{margin-right:auto;color:#475569}
    .archive-class{display:inline-flex;align-items:center;gap:6px;margin:5px 14px 5px 0;max-width:100%;flex-wrap:wrap}
    .gw-batch-info{min-width:0}
    @media(max-width:480px){
      .gw-batch-row{flex-wrap:wrap}
      .gw-batch-info{flex:1 1 calc(100% - 36px)}
      .gw-batch-row .original{margin-left:auto}
      .archive-class{margin-right:0}
      .archive-category{min-width:0;flex:1 1 130px}
    }
    .archive-class button{padding:2px 7px;font-weight:normal;color:#1d4ed8}
    #gw-bm-live{width:100%;overflow-wrap:anywhere;max-height:18vh;overflow:auto}#gw-bm-live:empty{display:none}
    :focus-visible{outline:3px solid #c27803;outline-offset:2px}
  `;

  function mount(doc,bar,getEntries,adapter) {
    mounted.get(doc)?.destroy();
    const buttons = new Map();
    const win = doc.defaultView;
    const native=adapter?.liveForm===true;
    const supervisor=doc.location.pathname==='/NTPC_SOD20/OD40/OD4000080_2.ASPX';
    const storage=native && !supervisor && root.chrome?.storage;
    let memory=core.sanitizeClasses(),memoryReady=!storage?.local,catalog=[];
    let key=core.memoryFor(root.GW_PROFILE),epoch=0;
    async function loadPreferences(){
      const ticket=++epoch;
      memoryReady=false;
      key=core.memoryFor(root.GW_PROFILE);
      memory=core.sanitizeClasses();
      try{
        const [prefs,data]=await Promise.all([core.readClasses(storage.local,key),ed && storage.local.get(ed.catalogKey)]);
        if(ticket!==epoch)return;
        memory=prefs;
        if(ed)catalog=ed.archiveCatalog(data?.[ed.catalogKey]);
      }catch{ /* 保留原站選項或內建清單。 */ }
      finally{
        if(ticket===epoch){memoryReady=true;session?.memoryLoaded?.();}
      }
    }
    function preferencesChanged(changes,area){
      if(area!=='local')return;
      if(changes.gwConfig && key!==core.memoryFor(root.GW_PROFILE))return void loadPreferences();
      if(ed && changes[ed.catalogKey])catalog=ed.archiveCatalog(changes[ed.catalogKey].newValue);
      if(Object.hasOwn(changes,key)){
        ++epoch;
        memory=core.sanitizeClasses(changes[key].newValue);
        memoryReady=true;
        session?.memoryLoaded?.();
      }
    }
    if(storage?.local){
      storage.onChanged?.addListener(preferencesChanged);
      Promise.resolve(root.GW_CONFIG_READY).then(loadPreferences);
    }
    const notes=new Map();
    let reading,scanTimer,restoring=0,reopen;
    // 僅在本分頁的擴充功能隔離環境暫存，不寫入 DOM 屬性、網頁儲存區或磁碟。
    // 公務雲替換 FUNC 內頁、背景服務休眠後，仍能按原文號及主旨還原畫面。
    const frame=win.frameElement?.matches('frame#FUNC')?win.frameElement:doc;
    const slot=Symbol.for('gw.ntpc.archive.view');
    // 只記錄要重開核對窗的頁碼或筆數，不跨頁保存勾選或傳送指令。
    const paging=Symbol.for('gw.ntpc.archive.pager');
    function pageInfo(){
      if(!native || supervisor)return;
      const cell=doc.getElementById('ctl00$MainPlace$ugPARAMETER_pager');
      const tab=doc.getElementById('ctl00_MainPlace_bbtnHeadDeciWaitFill');
      if(!visible(cell) || !tab?.classList.contains('glossyButtonHover'))return;
      const pages=Number(read(cell).match(/共計\s*(\d+)\s*頁/)?.[1]);
      const field=cell.querySelector('input#ctl00_MainPlace_ugPARAMETER_PageSize');
      const size=Number(field?.value);
      const select=cell.querySelector('select');
      const page=Number(select?.options[select.selectedIndex]?.text.trim());
      const total=Number(tab.value.match(/[(（【\[]\s*(\d+)\s*件?\s*[)）】\]]/)?.[1]);
      if(!(pages>=1 && page>=1 && page<=pages))return;
      return {page,pages,field,size,select,total};
    }
    const viewState=()=>{try{return JSON.parse(frame[slot]||'{}');}catch{return {};}};
    const fresh=until=>Number.isSafeInteger(until) && until>Date.now() && until<=Date.now()+180000;
    const freshNote=until=>Number.isSafeInteger(until) && until>Date.now() && until<=Date.now()+core.previewLifetime;
    // 同一文號可先會畢、後待歸。兩種意見分開暫存，絕不當作彼此的批示或分類依據。
    const viewKey=entry=>supervisor?entry.role+'/'+entry.docNo:entry.role==='HdlArea'?'consult/'+entry.docNo:entry.docNo;
    function savedView(entry){
      const v=viewState()[viewKey(entry)];
      return v?.subject===entry.subject?v:{};
    }
    function saveView(entry,data){
      if(dead)return;
      const all=viewState();
      const id=viewKey(entry), prev=all[id];
      all[id]={...(prev?.subject===entry.subject?prev:{}),subject:entry.subject,...data};
      for(const [key,v] of Object.entries(all)){
        if(!fresh(v.classUntil)){delete v.cls;delete v.profile;delete v.suggested;delete v.classUntil;}
        if(!freshNote(v.expires)){delete v.note;delete v.decision;delete v.details;delete v.expires;}
        if(!v.expires && !v.classUntil)delete all[key];
      }
      frame[slot]=JSON.stringify(all);
    }
    let dead = false, session = null, unsubscribe, refreshAfterClose, turning;
    function add(parent,tag,cls,text,id) {
      const el = doc.createElement(tag);
      if (cls) el.className = cls;
      if (text) el.textContent = text;
      if (id) el.id = id;
      parent?.append(el);
      return el;
    }
    function button(parent,caption,fn,id,cls='gw-mbtn') {
      const el = add(parent,'button',cls,caption,id);
      el.type = 'button';
      el.addEventListener('click',e=>{
        e.stopPropagation();
        e.preventDefault();
        if (e.isTrusted && !dead && el.isConnected && !el.disabled && !el.hidden) return fn(e);
      });
      return el;
    }
    // collect() 永遠只交回待歸案件。只有唯讀預覽傳入 true，按表頭找「狀態」。
    function collect(consult=false,onlyNo) {
      try {
        // 主管只用清單已辨識的欄位做唯讀預覽，不建立待歸列。
        if(supervisor){
          if(!consult || dead || !bar.isConnected)return [];
          const tab=one(doc,'#tblHead input.glossyButtonHover');
          return getEntries().filter(e=>['WaitAuditArea','SubPreFlowArea'].includes(e.role) &&
            tab?.id==='ctl00_MainPlace_bbtnHead'+e.role && e.wrap.isConnected && e.link.isConnected &&
            read(e.link)===e.docNo && read(e.subjectCell)===e.subject)
            .map(entry=>({entry,item:{docNo:entry.docNo,subject:entry.subject,role:entry.role}}));
        }
        if (dead || !bar.isConnected || (!consult && root.GW_UI_BUTTONS?.archive === false) ||
            (root.chrome?.runtime && !root.chrome.runtime.id) ||
            doc.location.origin !== 'https://doc2-4.ntpc.gov.tw' ||
            doc.location.pathname !== '/NTPC_SOD20/OD40/OD4000040_2.ASPX') return [];
        const tab = one(doc,'#tblHead input.glossyButtonHover');
        const scope=consult?'HdlArea':role;
        if (!visible(tab) || tab.id !== 'ctl00_MainPlace_bbtnHead'+scope ||
            tab.value.replace(/\s+/g,'').replace(/[(（【\[]\d+件?[)）】\]]$/,'')!==(consult?'承辦':'已決待歸')) return [];
        const entries = getEntries();
        if (!Array.isArray(entries) || !entries.length) return [];
        const table = one(doc,'table#G_ctl00xMainPlacexugPARAMETER');
        const columns = visible(table) && indices(table);
        if (!columns) return [];
        let stateIndex;
        if(consult){
          const heads=[...one(table,':scope > thead > tr').cells].filter(c=>visible(c) && read(c).replace(/\s+/g,'')==='狀態');
          if(heads.length!==1)return [];
          stateIndex=heads[0].cellIndex;
        }
        // 已決待發也有「核判存查」，只接受已決待歸的固定 ID。
        const action = !consult && one(doc,'#ctl00_MainPlace_bbtnSixSendArch');
        const ready = visible(action) && action.matches('input,button') &&
          !action.matches(':disabled,[aria-disabled=true],.disabled') && root.getComputedStyle(action).pointerEvents !== 'none' &&
          (action.value || read(action)).trim() === '核判存查';
        const busy = ['running','paused'].includes(adapter?.state?.().status);
        const result = [], seen = new Set();
        for (const entry of entries) {
          const {tr,link,wrap,numberCell,subjectCell,docNo,subject} = entry;
          if(onlyNo && docNo!==onlyNo)continue;
          if(consult && (!visible(tr?.cells[stateIndex]) || read(tr.cells[stateIndex])!=='會畢'))continue;
          if (entry.role !== scope || tr?.parentNode?.parentNode !== table || tr.parentNode.tagName !== 'TBODY' ||
              !visible(tr) || tr.cells.length !== columns.width || tr.querySelector('table,[colspan]:not([colspan="1"]),[rowspan]:not([rowspan="1"])') ||
              numberCell?.parentNode !== tr || subjectCell?.parentNode !== tr || !visible(subjectCell) ||
              !visible(link) || link !== one(numberCell,':scope > div[id$="_CNO_CODE"] > a') ||
              link.closest('[aria-disabled=true],[disabled],.disabled,.k-disabled') ||
              root.getComputedStyle(link).pointerEvents === 'none' ||
              wrap?.parentNode !== numberCell || !/^\d{10}$/.test(docNo) || read(link) !== docNo ||
              !subject || read(subjectCell) !== subject || seen.has(docNo)) return [];
          seen.add(docNo);
          if(consult){
            result.push({entry,item:{docNo,subject,role:scope}});
            continue;
          }
          const {method,agency,date,...file} = fields(tr,columns);
          const item = Object.freeze({docNo,subject,role,...file});
          const missing = Object.keys(file).filter(k=>k!=='note' && !file[k]).map(k=>labels[k][0]);
          let reason = !ready ? '待確認已決待歸的核判存查按鈕。' :
            method !== '存查' ? '未核對到「結案方式＝存查」。' : '';
          // 清單上的核判按鈕可能因原生勾選為空而停用，實際操作在原函進行。
          const liveEligible=!!action && (action.value||read(action)).trim()==='核判存查' &&
            (!method || method==='存查') && !entry.filesAbort;
          if(native)reason=liveEligible?'':'待核對已決待歸的存查資格。';
          else if (missing.length) reason += '待核對'+missing.join('、')+'。';
          if (busy) reason += '上一批仍在核對，請等候結果。';
          if (!reason) {
            try {
              const checked = adapter?.check(item);
              if (checked?.ok !== true || typeof adapter.start !== 'function')
                reason = checked?.message || '尚未驗證歸檔資格與確認窗，僅供核對。';
            } catch { reason = '無法核對歸檔資格，請開啟原函。'; }
          }
          result.push({entry,tr,link,wrap,action,item,reason,date,agency,method,liveEligible});
        }
        return result;
      } catch { return []; }
    }
    function same(a,b) {
      return !!b && a.entry === b.entry && a.tr === b.tr && a.link === b.link && a.wrap === b.wrap &&
        a.action === b.action && a.reason === b.reason && a.date === b.date && a.method === b.method &&
        a.agency === b.agency && Object.keys(a.item).every(k=>k==='note' || a.item[k]===b.item[k]);
    }
    // 會辦意見、主管批示都只呈現在獨立的 shadow root，不進入主旨、公告或郵件。
    function syncNotes(rows,keep){
      if(!native)return;
      for(const [entry,n] of notes)if(!keep.has(entry) || n.host.parentNode!==entry.subjectCell){
        n.host.remove();notes.delete(entry);
      }
      const pending=[];
      for(const {entry,item} of rows){
        const old=notes.get(entry);
        if(old && old.list===item.note)continue;
        old?.host.remove();
        const consult=supervisor || entry.role==='HdlArea';
        const host=add(entry.subjectCell,'span',supervisor?'gw-ntpc-review-notes':consult?'gw-ntpc-consult':'gw-ntpc-decision');
        host.style.cssText='display:block;white-space:normal;line-height:1.5;margin-top:4px;overflow-wrap:anywhere;text-align:left';
        const shadow=host.attachShadow({mode:'closed'});
        const tag=add(shadow,'span');
        tag.style.cssText='display:inline-block;border-radius:5px;padding:2px 7px;font:600 14px/1.5 "Microsoft JhengHei",sans-serif;white-space:pre-wrap;overflow-wrap:anywhere';
        const n={entry,host,list:item.note,done:!!item.note};
        const extra=add(shadow,'div');
        extra.style.cssText='font:14px/1.5 "Microsoft JhengHei",sans-serif;white-space:pre-wrap;color:#173a48';
        n.paint=(note,info,decision=n.decision,details=n.details)=>{
          n.details=details;
          extra.replaceChildren();
          if(!consult && note && details){
            for(const [title,body] of [['承辦擬辦',details.handling],['會辦意見',details.co]]){
              if(!body)continue;
              const row=add(extra,'div');
              row.style.marginTop='3px';
              add(row,'strong','',title+'　').style.color='#075e59';
              add(row,'span','',body);
            }
          }
          n.note=note;
          n.decision=decision;
          tag.textContent=supervisor?(note||'承辦擬辦與會辦意見　'+info):
            (consult?'會辦意見'+(note?'\n':'　'):'主管批示　')+(note||info);
          if(!consult && note && decision?.label){
            tag.replaceChildren();
            for(const {title,content} of decision.prior){
              const line=add(tag,'span','',title+'　'+content+'\n');
              line.style.cssText='color:#174675;background:#e3effc;box-decoration-break:clone';
            }
            add(tag,'span','',decision.label+'　'+note);
          }
          if(supervisor && note){
            tag.replaceChildren();
            for(const line of note.split('\n')){
              const heading=/^(承辦擬辦|會辦意見)(　(?:未讀到|目前無意見))?$/.test(line);
              const part=add(tag,heading?'strong':'span','',line+'\n');
              if(heading)part.style.color='#075e59';
              else part.style.cssText='font-weight:400;color:#173a48';
            }
          }
          tag.style.background=!note?'#edf2f6':consult?'#e3f3f2':good(note)?'#dcfce7':'#fff1cc';
          tag.style.color=!note?'#475569':consult?'#115e59':good(note)?'#166534':'#854d0e';
          n.info=info;
          session?.paintNotes?.();
        };
        notes.set(entry,n);
        const saved=savedView(entry);
        if(!item.note && freshNote(saved.expires) && saved.note){
          n.paint(saved.note,'',saved.decision,saved.details);
        }else n.paint(item.note,'等候讀取');
        if(!n.done)pending.push(n);
      }
      if(pending.length && adapter?.restore)restoreNotes(pending);
      scheduleScan();
    }
    function returnMenu(){
      if(!reopen || dead || doc.hidden || session)return;
      const match=collect().find(row=>row.item.docNo===reopen.no && row.item.subject===reopen.subject);
      const opener=reopen.batch?batch:buttons.get(match?.entry);
      if(match && opener?.isConnected){
        const single=reopen.batch?undefined:match.entry;
        reopen=null;
        open(opener,single);
      }
    }
    function applyNote(n,r){
      n.done=true;
      n.deferred=r?.deferred===true;
      n.resumeDoc=r?.ok?r.resumeDoc:undefined;
      if(r?.ok && r.note && freshNote(r.expires))saveView(n.entry,{note:r.note,decision:r.decision,details:r.details,expires:r.expires});
      n.paint(r?.ok?r.note:n.note,r?.message||'請從原函核對',r?.ok?r.decision||null:n.decision,r?.ok?r.details:n.details);
      if(r?.reopen && !session)reopen=r.reopen;
    }
    async function restoreNotes(pending){
      restoring++;
      try{
        const restored=await adapter.restore(pending.map(n=>n.entry));
        if(dead || !restored || session?.started)return;
        for(const n of pending){
          const {entry}=n;
          if(n!==notes.get(entry) || !n.host.isConnected || n.done || reading===n)continue;
          const r=restored.rows.find(v=>v.docNo===entry.docNo && v.subject===entry.subject);
          if(r?.reopen && !session)reopen=r.reopen;
          if(restored.hasForm)continue; // 接續須重新核對現有表單的文件識別碼。
          if(r && freshNote(r.expires) && (!r.ok || typeof r.note==='string' && r.note.trim()))
            applyNote(n,r);
          else if(n.note && freshNote(savedView(entry).expires))n.done=true;
        }
      }catch{ /* 背景剛重啟或未支援時，仍可循序讀取。 */ }
      finally{
        restoring--;
        session?.paintNotes?.();
        returnMenu();
        scheduleScan();
      }
    }
    function scheduleScan(){
      if(dead || reading || restoring || scanTimer || doc.hidden || session?.started || session?.single && notes.get(session.single)?.done ||
         ![...notes.values()].some(n=>!n.done) || !adapter?.preview)return;
      scanTimer=win.setTimeout(readNext,450);
    }
    const visibleAgain=()=>{
      if(dead || doc.hidden || session?.started)return;
      // 其他公文占用 SPEED 時不搶用其視窗。回到待歸清單後，只補讀當時被擋住的列。
      if(!session && !reading)for(const n of notes.values())if(n.deferred && !n.note){
        n.deferred=false;
        n.done=false;
        n.paint('','等候讀取');
      }
      returnMenu();
      scheduleScan();
    };
    doc.addEventListener('visibilitychange',visibleAgain);
    win.addEventListener('focus',visibleAgain);
    async function readNext(){
      scanTimer=null;
      if(dead || reading || restoring || doc.hidden || session?.started || ['running','paused'].includes(adapter.state()?.status))return;
      const n=session?.single?notes.get(session.single):[...notes.values()].find(n=>!n.done);
      if(!n || n.done)return;
      const {entry}=n;
      const consult=supervisor || entry.role==='HdlArea';
      if(consult && root.GW_NTPC_UPDATE_BUSY?.()){scheduleScan();return;}
      const valid=()=>!dead && !session?.started && n===notes.get(entry) && n.host.isConnected &&
        !entry.filesAbort && (!consult || !root.GW_NTPC_UPDATE_BUSY?.()) && collect(consult).some(r=>r.entry===entry);
      if(!valid())return;
      reading=n;
      n.paint(n.note,'讀取中…');
      try{
        const r=await (n.request=adapter.preview(entry,valid,{position:[...notes.values()].indexOf(n)+1,total:notes.size}));
        if(!valid())return;
        if(r?.retry && (n.retries=(n.retries||0)+1)<=4){n.paint(n.note,r.message||'等候讀取');return;}
        applyNote(n,r);
        // SPEED 可能在讀完批示關窗時重整整個清單。只接回唯讀核對窗，
        // 不帶勾選或任何正式指令。
        returnMenu();
      }finally{
        reading=null;
        session?.paintNotes?.();
        scheduleScan();
      }
    }
    function close() {
      const s = session;
      if (!s) return;
      session = null;
      s.dispose?.();
      if (s.running && !dead) {
        try { adapter.cancel(); } catch { /* 已關閉，不自動續送 */ }
      }
      s.dialog.close?.();
      s.host.remove();
      if (s.opener.isConnected) s.opener.focus({preventScroll:true});
      const refreshOptions=refreshAfterClose;
      refreshAfterClose=null;
      if(!dead)refreshOptions?.();
      scheduleScan();
    }
    function showState(state) {
      const s = session;
      if (!state || !s?.running && !(s?.started && state.followup)) return;
      const {status,current,done=[],unknown=[],remaining=[],message} = state;
      s.running = status === 'running' || status === 'paused';
      s.pause.hidden = status !== 'running';
      s.resume.hidden = status !== 'paused' || !remaining.length;
      s.exit.textContent = status === 'running' || !s.resume.hidden ? '停止並關閉' : '關閉';
      s.live.textContent = [message, current && '處理中 '+current, done.length && '已確認 '+done.join('、'),
        unknown.length && '結果待查 '+unknown.join('、'), remaining.length && '未處理 '+remaining.join('、')]
        .filter(Boolean).join('　');
      if(s.multi && status==='done')s.live.textContent+='　清單更新後，請從「批次判存」核對剩餘案件。';
      if(status==='stopped')ed?.problemButton?.(s.live,'archive');
    }
    function execute(s,fn,event) {
      if (s !== session || s.busy) return;
      s.busy = true;
      s.resume.disabled = true;
      const stop = ()=>showState({status:'stopped',message:'無法核對執行結果，請回原系統查閱，勿重複送出。'});
      try {
        Promise.resolve(fn(event)).then(result=>{
          if (s === session && s.running) showState(result || adapter.state());
        }).catch(()=>{ if (s === session) stop(); }).finally(()=>{
          s.busy = false;
          s.resume.disabled = false;
        });
      } catch { stop(); }
    }
    function open(opener,single) {
      if (session) return;
      reopen=null;
      const records = collect().filter(row=>!single || row.entry === single);
      if (!records.length) return;
      const host = add(doc.body,'span','gw-ntpc-archive-dialog');
      const shadow = host.attachShadow({mode:'closed'});
      add(shadow,'style','',style);
      const dialog = add(shadow,'dialog','gw-modal','','gw-batch-modal');
      const s = session = {opener,host,dialog,records,single};
      const profileKey=core.memoryFor(root.GW_PROFILE);
      const title = native?(single?'快速判存':'批次判存'):single ? '單筆歸檔核對' : '批次歸檔核對';
      dialog.setAttribute('aria-label',title);
      const head = add(dialog,'header','gw-modal-h');
      add(head,'span','','決行存查・'+title+'（共 '+records.length+' 件）');
      button(head,'×',close,'','gw-modal-x').setAttribute('aria-label','關閉');
      const body = add(dialog,'div','gw-modal-b');
      const info=!single && pageInfo();
      if(info && info.pages>1){
        s.multi=true;
        const nav=add(body,'div','tools','','gw-bm-pages');
        add(nav,'span','','第 '+info.page+' / '+info.pages+' 頁，這次只辦本頁勾選的案件。');
        const change=(kind,target)=>{
          if(session!==s || s.started || s.stale)return;
          const current=pageInfo();
          if(!current || current.page!==info.page || current.pages!==info.pages)return;
          const el=kind==='size'?current.field:current.select;
          if(!visible(el) || el.disabled || el.readOnly)return;
          turning=records.map(r=>r.entry);
          frame[paging]={kind,target:kind==='size'?target:Number(el.options[target].text.trim()),until:Date.now()+180000};
          close();
          if(kind==='size')el.value=String(target);
          else el.selectedIndex=target;
          el.dispatchEvent(new win.Event('change',{bubbles:true}));
        };
        // 新北是文字欄。依待歸頁籤顯示的總件數提出展開，不自行假定系統上限。
        if(visible(info.field) && info.size>0 && info.total>info.size && !info.field.disabled && !info.field.readOnly)
          button(nav,'展開 '+info.total+' 件重新核對',()=>change('size',info.total),'gw-bm-expand');
        for(const delta of [-1,1]){
          const index=[...info.select.options].findIndex(o=>!o.disabled && Number(o.text.trim())===info.page+delta);
          if(index>=0 && !info.select.disabled && info.page+delta>=1 && info.page+delta<=info.pages)
            button(nav,delta===1?'下一頁':'上一頁',()=>change('page',index),delta===1?'gw-bm-next':'gw-bm-prev');
        }
        add(nav,'span','','換頁後重新核對，不沿用本頁勾選。');
      }
      const profile={...root.GW_PROFILE},savedClasses=[...(root.GW_FILE_CLASSES||[])];
      const prefs={profile,memory,expanded:false,favorites:new Set(savedClasses.map(x=>x.cls).filter(Boolean))};
      function chooseDefault(category,record){
        populate(category,record.item.subject,prefs);
        const selected=savedView(record.entry);
        // 設定頁改過這件的建議時，重開核對窗改用新建議。
        record.suggested=category.value;
        if(selected.profile===profileKey && selected.suggested===record.suggested && fresh(selected.classUntil) &&
           [...category.options].some(o=>o.value===selected.cls))category.value=selected.cls;
      }
      let viewButton,viewLabel;
      function showMenu(){
        prefs.menu=ed.archiveMenu(profile,catalog,savedClasses);
        if(core.memoryFor(root.GW_PROFILE)===profileKey)prefs.memory=memory;
        viewLabel.textContent=prefs.menu.office+' · '+(prefs.expanded || !prefs.menu.filtered?'全部分類':'本處室與常用分類');
        viewButton.hidden=!prefs.menu.filtered;
        viewButton.textContent=prefs.expanded?'回到本處室':'全部分類';
        viewButton.setAttribute('aria-pressed',String(prefs.expanded));
      }
      if(native){
        const group=add(body,'div','tools');
        viewLabel=add(group,'span','gw-batch-meta');
        viewButton=button(group,'全部分類',()=>{
          if(!verify())return;
          prefs.expanded=!prefs.expanded;
          showMenu();
          for(const v of rows)populate(v.category,v.record.item.subject,prefs,true);
        },'gw-class-view');
        showMenu();
      }
      add(body,'div','',native?(single?'請核對主管批示與分類。按「確認判存」後正式辦理。':'已預勾批示為「如擬」的案件，請核對勾選及分類。按「開始批次判存」後逐件辦理。'):'預設全部不勾選。請逐案核對批示與檔號，僅可勾選已核實的存查案件。');
      if (!records.some(r=>!r.reason)) add(body,'div','reason','目前僅供核對，可逐筆開啟原函。');
      const tools = add(body,'div','tools');
      const search = add(tools,'input','','','gw-bm-search');
      search.type = 'search';
      search.placeholder = '篩選文號、主旨、批示、機關或檔號';
      search.setAttribute('aria-label','篩選歸檔清單');
      const all = button(tools,'全選',()=>select('all'),'gw-bm-all');
      all.title = '勾選畫面中可歸檔的案件';
      const only = button(tools,'只勾「如擬」',()=>select('good'),'gw-bm-only-ok');
      only.title='僅勾選純「如擬」，與自動預勾相同';
      const none = button(tools,'取消全選',()=>select('none'),'gw-bm-none');
      tools.hidden = !!single;
      const list = add(body,'div','','','gw-bm-list');
      let selectionEdited=false;
      const rows = records.map(record=>{
        const {item,reason,agency,date,method} = record;
        const row = add(list,'div','gw-batch-row');
        const box = add(row,'input');
        box.type = 'checkbox';
        // 開窗或收到新批示時預選。操作過勾選或篩選後就以使用者的選擇為準。
        const note=notes.get(record.entry)?.note || item.note || '';
        box.checked = native && !single && !reason && preset(note);
        if(native && single){box.checked=!reason;box.hidden=true;}
        box.disabled = !!reason;
        box.addEventListener('change',()=>{selectionEdited=true;update();});
        const info = add(row,'div','gw-batch-info');
        const label = add(info,'label','gw-batch-subj',item.docNo+'　'+item.subject);
        label.htmlFor = box.id = 'gw-arch-'+item.docNo;
        const tag=add(label,'span','gw-note-pill '+(good(item.note) ? 'good' : item.note ? 'warn' : 'none'),
          item.note || '未讀到批示');
        add(info,'div','gw-batch-meta',[agency,date && '決行 '+date,method && '結案方式 '+method].filter(Boolean).join('｜'));
        let code,category;
        if(native){
          const group=add(info,'span','gw-batch-meta archive-class');
          add(group,'span','','分類');
          category=add(group,'select','archive-category');
          category.setAttribute('aria-label','歸檔分類');
          category.style.cssText='font:inherit;max-width:100%;min-height:30px;border:1px solid #94a3b8;border-radius:6px;background:white;color:inherit';
          chooseDefault(category,record);
          category.addEventListener('change',()=>{
            if(session!==s || s.started || s.stale || category.disabled || !category.isConnected)return;
            saveView(record.entry,{cls:category.value,profile:profileKey,suggested:record.suggested,classUntil:Date.now()+180000});
          });
          category.disabled=!!reason;
          code=add(group,'input','archive-code');
          code.type='text';code.hidden=true;code.placeholder='留白沿用系統分類';
          code.setAttribute('aria-label','另選分類號');
          const change=button(group,'變更',()=>{
            if(!verify())return;
            code.hidden=!code.hidden;
            category.hidden=!code.hidden;
            change.textContent=code.hidden?'手填':'選單';
            change.setAttribute('aria-expanded',String(!code.hidden));
            if(code.hidden)code.value='';else code.focus();
          },'','archive-change');
          change.disabled=!!reason;
          change.textContent='手填';
          change.setAttribute('aria-expanded','false');
          code.maxLength=30;code.disabled=!!reason;code.autocomplete='off';
          code.style.cssText='height:27px;width:132px;padding:3px;margin:4px 8px 4px 0';
          const choices=add(info,'datalist','','','gw-classes-'+item.docNo);
          code.setAttribute('list',choices.id);
          for(const x of root.GW_FILE_CLASSES||[])if(x.cls)add(choices,'option','',x.name).value=x.cls;
          if(item.fileNo)add(info,'div','gw-batch-meta','檔號 '+item.fileNo);
        }else add(info,'div','gw-batch-meta',['fileNo','classification','caseNo','retention']
          .map(k=>labels[k][0]+' '+(item[k] || '待核對')).join('｜'));
        const reasonText=reason && add(info,'div','reason',reason);
        const original = button(row,'原函',()=>{
          if(!verify() || row.hidden)return;
          s.stopReading();
          clearDecision(view);
          update();
          record.link.click();
          original.disabled=true;
          readDecision(view,'opened',generation).finally(()=>{
            if(session===s && !s.stale && !s.started)original.disabled=false;
          });
        },'','gw-mbtn original');
        original.setAttribute('aria-label','開啟 '+item.docNo+' 原函');
        const hay = [...Object.values(item),agency,date,method].join(' ').toLowerCase();
        const view={record,row,box,original,hay,base:hay,revision:0,tag,reasonText,code,category};
        return view;
      });
      // 批示是本次核對窗的唯讀資訊。即使是「如擬」，也不能代替核判存查的各項資格。
      const api=root.chrome?.runtime, shared=root.GW_NOTICE;
      const norm=value=>value.normalize('NFKC').replace(/[\s\u200b\ufeff]/g,'');
      const timers=new Set();
      let generation=0;
      const schedule=(fn,ms)=>{
        const id=win.setTimeout(()=>{timers.delete(id);fn();},ms);
        timers.add(id);
      };
      function clearDecision(view,caption='未讀到批示'){
        if(!view.revision)return;
        ++view.revision;
        view.hay=view.base;
        view.tag.textContent=caption;
        view.tag.className='gw-note-pill none';
        view.tag.removeAttribute('title');
        if(view.reasonText)view.reasonText.textContent=view.record.reason;
      }
      function revisit(){
        if(doc.hidden || session!==s || s.stale || s.started ||
           !rows.some(v=>!v.record.item.note) || rows.some(v=>v.disconnect && !v.tag.title))return;
        // 原函離開或換案後，回清單只能重讀已開視窗，不再次觸發開窗。
        for(const view of rows)clearDecision(view);
        update();
        scan(false);
      }
      s.stopReading=()=>{generation++;};
      s.dispose=()=>{
        doc.removeEventListener('visibilitychange',revisit);
        win.removeEventListener('focus',revisit);
        s.stopReading();
        for(const id of timers)win.clearTimeout(id);
        timers.clear();
        for(const row of rows)row.disconnect?.();
      };
      async function readDecision(view,mode,token){
        const {record,row,tag,reasonText,original}=view;
        if(record.item.note || !api?.id || !api.onMessage || !shared || !record.entry.date)return;
        const started=Date.now(),{docNo,subject}=record.item;
        let nonce, opened=mode==='opened';
        const current=()=>token===generation && session===s && !s.started && !s.stale && dialog.open &&
          (mode==='batch' || !row.hidden) && row.isConnected && !record.entry.filesAbort && shared.fresh(started) && verify();
        if(!current())return;
        const check=(msg,sender,reply)=>{
          if(msg?.type!=='NTPC_SOURCE_CURRENT' || msg.nonce!==nonce || !shared.background(sender))return false;
          reply({ok:current()});
          return false;
        };
        const disconnect=()=>{try{api.onMessage.removeListener(check);}catch{}};
        view.disconnect=disconnect;
        try{
          api.onMessage.addListener(check);
          for(let i=0;i<25 && current();i++){
            nonce=root.crypto.randomUUID();
            const result=await api.sendMessage({type:'NTPC_READ_DECISION',nonce,docNo,due:record.entry.date});
            if(!current())return;
            if(result?.ok){
              if(typeof result.note!=='string' || !result.note.trim() || result.note.length>2000 ||
                 typeof result.subject!=='string' || !norm(subject) || norm(result.subject)!==norm(subject))return;
              const note=result.note.trim();
              const version=++view.revision;
              tag.textContent=note;
              tag.className='gw-note-pill '+(good(note)?'good':'warn');
              tag.title='已核對同文號及主旨的 SPEED 核判意見';
              if(reasonText)reasonText.textContent=record.reason.replace('待核對批示、','待核對').replace('待核對批示。','');
              view.hay=view.base+' '+note.toLowerCase();
              update();
              schedule(()=>{
                if(session!==s || view.revision!==version || s.started)return;
                clearDecision(view,'批示已逾時');
                update();
              },Math.max(0,started+180000-Date.now()));
              return;
            }
            if(mode==='batch'){
              if(result?.loading && i<5){
                await new Promise(resolve=>win.setTimeout(resolve,350));
                continue;
              }
              return result?.needEditor?'empty':undefined;
            }
            if(!opened && result?.needEditor){
              opened=true;
              original.disabled=true;
              record.link.click();
            }else if(!result?.needEditor && !result?.loading && !(opened && i<10))return;
            await new Promise(resolve=>win.setTimeout(resolve,350));
          }
        }catch{ /* 找不到唯一同案核判意見就留空，不用其他意見替代。 */ }
        finally{
          disconnect();
          if(view.disconnect===disconnect)delete view.disconnect;
          if(session===s && !s.stale && !s.started)original.disabled=false;
        }
      }
      function scan(allowOpen=true){
        const token=++generation;
        schedule(async()=>{
          for(const view of rows){
            if(token!==generation || s.stale || s.started || session!==s)break;
            // 關鍵字可能就是尚未讀回的批示。篩選只影響顯示與勾選，不阻擋已開原函的比對。
            if(!view.record.item.note &&
                await readDecision(view,!native && single && allowOpen?'single':'batch',token)==='empty')break;
          }
        },150);
      }
      const foot = add(dialog,'footer','gw-modal-f');
      const count = add(foot,'span','','','gw-bm-count');
      s.exit = button(foot,'取消',close,'gw-bm-cancel');
      s.pause = button(foot,'暫停',()=>{
        try { adapter.pause(); showState(adapter.state()); } catch { s.live.textContent = '請核對目前進度。'; }
      },'gw-bm-pause');
      s.resume = button(foot,'繼續',e=>execute(s,ev=>adapter.resume(ev),e),'gw-bm-resume');
      s.pause.hidden = s.resume.hidden = true;
      const go = button(foot,native?(single?'確認判存':'開始批次判存'):single ? '開始歸檔' : '開始批次歸檔',e=>{
        if (s.started || !verify()) return;
        const queue = update();
        if (!queue.length) return;
        s.running = s.started = true;
        s.stopReading();
        lock();
        execute(s,ev=>adapter.start(queue,ev,profileKey),e);
      },'gw-bm-go','gw-mbtn pri');
      s.live = add(foot,'div','','','gw-bm-live');
      s.live.setAttribute('role','status');
      s.paintNotes=()=>{
        if(!native || s.started || s.stale || session!==s)return;
        for(const v of rows){
          const n=notes.get(v.record.entry);
          if(!n)continue;
          if(!selectionEdited && !single)v.box.checked=!v.record.reason && preset(n.note);
          v.tag.textContent=n.decision && n.note?
            [...n.decision.prior.map(r=>r.title+'　'+r.content),n.decision.label+'　'+n.note].join('\n'):n.note || n.info;
          if(n.decision)v.tag.style.whiteSpace='pre-line';
          v.tag.className='gw-note-pill '+(n.note?good(n.note)?'good':'warn':'none');
          v.hay=v.base+' '+(n.note||'').toLowerCase();
          v.original.disabled=!!reading;
        }
        update();
      };
      if(native && !memoryReady)s.memoryLoaded=()=>{
        if(session!==s || s.started || s.stale)return;
        showMenu();
        for(const v of rows)chooseDefault(v.category,v.record);
        s.memoryLoaded=null;
        update();
      };
      function lock() {
        for(const b of body.querySelectorAll('#gw-bm-pages button'))b.disabled=true;
        if(viewButton)viewButton.disabled=true;
        for (const el of [search,all,only,none,go]) el.disabled = true;
        for (const {box,original,code,category} of rows) {
          if(code)code.parentNode.querySelector('.archive-change').disabled=category.disabled=code.disabled=true;
          box.disabled = original.disabled = true;
        }
      }
      function verify(fresh=collect()) {
        if (session !== s || s.stale || s.started) return false;
        if(native){
          // 原站會重排或重建資料列。只以已選文號找回目前的列，不把新列自動加入選案。
          let available=true;
          for(const view of rows){
            const {record,box}=view;
            const matches=fresh.filter(r=>r.item.docNo===record.item.docNo);
            if(matches.length===1){
              Object.assign(record,matches[0]);
              if(single)s.single=record.entry;
            }else record.reason='原清單找不到唯一的同案文號。';
            if((single || box.checked) && record.reason)available=false;
          }
          if(available)return true;
        }
        const now = single ? fresh.filter(r=>r.entry === single) : fresh;
        if (!native && records.length === now.length && records.every((r,i)=>same(r,now[i]))) return true;
        s.stale = true;
        s.stopReading();
        for(const view of rows)clearDecision(view);
        for (const {box} of rows) box.checked = false;
        lock();
        count.textContent = '已選 0 件';
        s.live.textContent = '清單或歸檔資料已變更，請關閉後重新核對。';
        return false;
      }
      s.verify = verify;
      function select(kind) {
        if (!verify()) return;
        selectionEdited=true;
        for (const {record,row,box,tag} of rows) {
          box.checked = !record.reason && !row.hidden && (kind === 'all' || (kind === 'good' && good(notes.get(record.entry)?.note || tag.textContent)));
        }
        update();
      }
      function update() {
        if (s.started || s.stale || s !== session) return [];
        const waiting=native && !!adapter?.preview && !memoryReady;
        const q = search.value.trim().toLowerCase(), selected = [];
        let seen = 0, eligible = 0, yes = 0;
        for (const {record,row,box,hay,tag,code,category} of rows) {
          const resumeDoc=notes.get(record.entry)?.resumeDoc;
          if(native && adapter?.preview){
            const disabled=waiting || !!record.reason || !!resumeDoc && !single;
            category.disabled=code.disabled=code.parentNode.querySelector('.archive-change').disabled=disabled;
            box.disabled=disabled;
            if(single)box.checked=!record.reason;
            if(resumeDoc && !single)tag.textContent='已有歸檔註記，請從單件接續';
          }
          row.hidden = !hay.includes(q);
          if (!row.hidden) seen++;
          if(waiting)continue;
          if (row.hidden || record.reason || box.disabled) { box.checked = false; continue; }
          eligible++;
          if (good(notes.get(record.entry)?.note || tag.textContent)) yes++;
          if (box.checked) {
            const {note,...item}=record.item;
            selected.push(native?{...item,classification:code.hidden?category.value:code.value.trim(),method:record.method,
              ...(resumeDoc?{resumeDoc}:{})}:record.item);
          }
        }
        all.disabled = !eligible;
        only.disabled = !yes;
        none.disabled = !selected.length;
        go.disabled = !selected.length || waiting;
        count.textContent = '已選 '+selected.length+' / '+records.length+' 件'+(seen<records.length ? '（篩選顯示 '+seen+' 件）' : '');
        s.live.textContent = waiting?'正在載入分類設定。':single?'':selected.map(item=>item.docNo).join('、');
        if(native && single && !waiting && selected[0]?.resumeDoc){
          go.textContent='確認接續歸檔';
          s.live.textContent='已核對本案開啟中的歸檔註記。按下後僅接續該表單，不重按核判存查。';
        }
        return selected;
      }
      search.addEventListener('input',()=>{selectionEdited=true;update();});
      dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
      dialog.addEventListener('keydown',e=>{
        e.stopPropagation();
        if (e.key==='Escape') { e.preventDefault(); close(); }
      });
      for (const type of ['click','pointerdown','mousedown','mouseup','dblclick']) dialog.addEventListener(type,e=>e.stopPropagation());
      update();
      if (dialog.showModal) dialog.showModal();
      else dialog.setAttribute('open','');
      (single ? s.exit : search).focus();
      if(native && adapter.preview)s.paintNotes();
      else if(api?.id && shared){
        doc.addEventListener('visibilitychange',revisit);
        win.addEventListener('focus',revisit);
        scan();
      }
    }
    const batch = button(null,'批次歸檔',()=>open(batch),'','gw-btn batch-archive');
    function refresh() {
      if (dead) return;
      const rows = collect(), keep = new Set(rows.map(r=>r.entry));
      const previews=rows.length || !native ? rows : collect(true);
      syncNotes(previews,previews===rows?keep:new Set(previews.map(r=>r.entry)));
      if (session && !session.started) session.verify(rows);
      for (const [entry,btn] of buttons) if (!keep.has(entry) || btn.parentNode !== entry.wrap) {
        btn.remove();
        buttons.delete(entry);
      }
      if (!rows.length) { batch.remove(); return; }
      if (!batch.isConnected || batch.parentNode !== bar.parentNode || !(bar.compareDocumentPosition(batch)&4)) bar.after(batch);
      const info=pageInfo();
      const caption = (native?'批次判存':'批次歸檔')+' ('+rows.length+')'+
        (info?.pages>1?' · 第 '+info.page+'/'+info.pages+' 頁':'');
      if (batch.textContent !== caption) batch.textContent = caption;
      for (const {entry,wrap} of rows) if (!buttons.has(entry)) {
        const btn = button(wrap,native?'判存':'歸檔',()=>open(btn,entry),'','gw-btn archive');
        buttons.set(entry,btn);
      }
      const pending=frame[paging];
      if(pending && !fresh(pending.until))delete frame[paging];
      else if(pending && !session && info && (!turning || rows.length!==turning.length || rows.some((r,i)=>r.entry!==turning[i])) &&
        (pending.kind==='size'?info.size===pending.target:info.page===pending.target)){
        delete frame[paging];
        turning=null;
        open(batch);
      }
    }
    function pagehide(event) {
      if (event.persisted) close();
      else destroy();
    }
    function destroy() {
      if (dead) return;
      dead = true;
      storage?.onChanged?.removeListener?.(preferencesChanged);
      doc.removeEventListener('visibilitychange',visibleAgain);
      win.removeEventListener('focus',visibleAgain);
      win.clearTimeout(scanTimer);
      for(const n of notes.values())n.host.remove();
      notes.clear();
      close();
      unsubscribe?.();
      adapter?.destroy?.();
      win.removeEventListener('pagehide',pagehide);
      batch.remove();
      for (const btn of buttons.values()) btn.remove();
      buttons.clear();
      mounted.delete(doc);
    }
    adapter?.bind?.(collect,()=>{
      if(!session || session.started || session.stale || !session.dialog.open || !reading)return;
      const item=session.records[0]?.item;
      if(item)return {no:item.docNo,subject:item.subject,batch:!session.single};
    });
    if (typeof adapter?.subscribe === 'function') unsubscribe = adapter.subscribe(showState);
    const api = {refresh,destroy,previewRequest:()=>reading?.request,reviewNote:entry=>supervisor?notes.get(entry)?.note:'',deferConfig(fn){
      if(!session)return false;
      refreshAfterClose=fn;
      return true;
    }};
    mounted.set(doc,api);
    win.addEventListener('pagehide',pagehide);
    refresh();
    return api;
  }
  root.GW_NTPC_ARCHIVE_UI = Object.freeze({mount,recommend});
})(globalThis);
