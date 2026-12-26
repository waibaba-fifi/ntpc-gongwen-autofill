// 新北單案與批次歸檔核心。只接受隔離環境內由呼叫端提供、已核對的畫面證據。
// 沒有原生介面時 create() 一律停用操作。connect() 負責清單 DOM，不讀憑證或儲存空間。
// io.verifiedScreen === true；current(item, phase) 同步核對當前來源、同案及無阻擋。
// read(phase, item, context) 回傳該畫面證據，act(phase, item, context) 一次執行該步。
// 介面須在實際動作前再呼叫 context.valid()。輪詢只可等待畫面，不能重按。
// source 為原清單的識別值，editor 為同次原函識別值，均由介面核實，不能取自列號。
(function (root) {
  'use strict';
  const lifetime = 180000;
  // 唯讀批示可以在同一工作日重用。正式判存、接續和分類選擇仍使用各自的短時限。
  const previewLifetime = 8 * 60 * 60 * 1000;
  // 只保留固定類型與實際核對過的分類號，不寫入主旨、文號或批示。
  const memoryKey='ntpcArchiveClassesV1';
  function memoryFor(profile){
    const key=root.GW_EDITION?.archiveKey;
    return !key || key(profile)===key() ? memoryKey : memoryKey+':'+key(profile);
  }
  const ed=root.GW_EDITION;
  const defaults=new Map((ed?.baseRules?.()||[]).map(rule=>[rule.id,rule]));
  function baseMatch(subject,baseRules){
    const s=String(subject||'').normalize('NFKC').replace(/[\s\u200b\ufeff]/g,'');
    let funds;
    for(const rule of ed?.baseRules?.(baseRules)||[]){
      const original=defaults.get(rule.id);
      const edited=original.cls!==rule.cls || original.keywords!==rule.keywords;
      let keyword=ed.keywordClass(s,[rule])?.keyword;
      // 原有的「成果…分享」容許中間夾文字，限仍在清單中的詞。
      if(!keyword && rule.id==='sharing'){
        const terms=ed.splitKeywords(rule.keywords);
        keyword=terms.find(k=>/^成果(分享|發表|展覽|展示)$/.test(k) &&
          new RegExp('成果.{0,6}'+k.slice(2)).test(s));
      }
      if(!keyword)continue;
      const match={...rule,keyword,edited};
      // 只有已命中經費組時才分辨經費申辦和順帶提到補助的邀請函。
      if(rule.id==='funds'){
        if(/(?:經費|預算|補助款|補助金).{0,9}(?:申請|調整|變更|核定|核撥|結報|核銷|繳回|撥付|請領|概算|分配|編列)|(?:申請|調整|核定|核撥|撥付|請領|編列).{0,8}(?:經費|預算|補助款|補助金)|核銷|結報|請款|撥款|核撥/.test(s))return match;
        funds=match;
        continue;
      }
      if(funds && !/報名|參加|參與|出席|薦派|參訓/.test(s)){
        return rule.id!=='training' || /(?:研習|工作坊|增能)(?:活動)?經費/.test(s)?funds:null;
      }
      return match;
    }
    return funds;
  }
  const validClass=v=>typeof v==='string' && /^[a-z0-9_.-]{1,30}$/i.test(v);
  function sanitizeClasses(raw){
    const byTopic={};
    for(const key of defaults.keys()){
      const cls=raw?.byTopic?.[key];
      if(validClass(cls))byTopic[key]=cls;
    }
    return {last:validClass(raw?.last)?raw.last:'',byTopic};
  }
  function suggestion(subject,memory,profile=root.GW_PROFILE){
    const match=baseMatch(subject,profile?.baseRules);
    const type=match?.id||'',standard=match?.cls||'';
    const saved=type && memory?.byTopic?.[type];
    const rule=ed?.keywordClass?.(subject,profile?.classRules) || (match?.edited?match:null);
    return {type,standard,preferred:rule?.cls || (validClass(saved)?saved:''),keyword:rule?.keyword||''};
  }
  async function readClasses(storage,key=memoryKey){
    return sanitizeClasses((await storage.get(key))?.[key]);
  }
  async function rememberClass(storage,item,actual,key=memoryKey,classRules,baseRules){
    if(!storage || !validClass(actual))return;
    const memory=await readClasses(storage,key);
    const {type,keyword}=suggestion(item.subject,memory,{classRules,baseRules});
    memory.last=actual;
    // 指定關鍵字的個案不改寫整類偏好，例如特定研習不影響其他研習。
    if(type && !keyword){
      // 主動改回「沿用系統分類」則取消這一類的個人偏好。
      if(item.classification===actual)memory.byTopic[type]=actual;
      else delete memory.byTopic[type];
    }
    await storage.set({[key]:memory});
  }
  const reserved = new Set(), attempted = new Set(), commands = new WeakSet();
  const identity = ['docNo','subject','role','fileNo','classification','caseNo','retention'];
  const fields = ['fileNo','classification','caseNo','retention'];
  const missing = '尚未核實新北的歸檔畫面，現在只能核對清單。';
  const invalid = '原清單、案件或畫面狀態已變更，請重新核對。';
  const expired = '已滿三分鐘或時間異常，本案操作已失效。';
  const text = value => typeof value === 'string' && !!value && value === value.trim() &&
    !/^(?:待核對|待查|未指定|不明|未知|待填|無資料|[-—…]+)$|^未讀到批示|[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value);
  const docNumber = value => typeof value === 'string' && /^\d{10}$/.test(value);
  const validClock = time => Number.isSafeInteger(time) && time >= 0;
  class Halt extends Error {}
  const requireThat = (condition,message=invalid) => { if (!condition) throw new Halt(message); };
  function snapshot(item,liveForm) {
    const row = Object.fromEntries(identity.map(k => [k,item?.[k]]));
    requireThat(row.role === 'DeciWaitFill' && docNumber(row.docNo) && text(row.subject),
      '只接受已決待歸原列的完整文號與主旨。');
    // 新北的分類與案次通常只在歸檔註記出現。清單只帶使用者選定的分類，後續必須在表單核對。
    if(liveForm){
      requireThat(!row.classification || /^[a-z0-9._-]{1,30}$/i.test(row.classification),'請核對分類號。');
      requireThat(item.method==='' || item.method==='存查','不是存查案件。');
      return Object.freeze({...row,method:item.method});
    }
    requireThat(fields.every(k => text(row[k])), '缺少檔號、分類、案次或保存年限，無法核對。');
    return Object.freeze(row);
  }
  function checkNotice(e) {
    const notice = e.notice, mail = e.mail;
    requireThat(notice?.required === false || (notice?.required === true && notice.completed === true &&
      notice.verified === true && notice.docNo === e.docNo), '本案通知需求或完成結果尚未核實。');
    requireThat(mail?.required === false || (mail?.required === true && mail.docNo === e.docNo &&
      mail.sentVerified === true && mail.recipientsVerified === true && mail.originalsVerified === true &&
      mail.fullHistoryVerified === true && mail.attachmentsVerified === true),
    '須先核對寄件備份、收件人、原函、完整簽辦歷程及應附附件。');
  }

  function create(io) {
    const native=io?.liveForm===true;
    let status = 'idle', current = '', message = '', queue = [], done = [], unknown = [];
    let intent = '', active = null, lastTime = 0, single = false;
    const observers = new Set();
    const state = () => ({status,current,message,done:[...done],unknown:[...unknown],
      remaining:queue.map(q=>q.item.docNo).filter(no=>no!==current)});
    function publish(value) {
      message = value;
      for (const fn of [...observers]) {
        try { fn(state()); } catch { /* 顯示錯誤不能觸發再次操作 */ }
      }
    }
    function subscribe(fn) {
      observers.add(fn);
      fn(state());
      return () => observers.delete(fn);
    }
    const available = () => io?.verifiedScreen === true &&
      ['current','read','act'].every(k => typeof io[k] === 'function');
    function candidate(item) {
      requireThat(available(),missing);
      const row = snapshot(item,native);
      requireThat(!attempted.has(row.docNo),'這件已處理或結果待查，不能再次送出。');
      requireThat(!reserved.has(row.docNo),'這件已在處理中。');
      return row;
    }
    function check(item) {
      try { candidate(item); return {ok:true,message:''}; }
      catch (err) { return {ok:false,message:err instanceof Halt ? err.message : invalid}; }
    }
    function discard() {
      for (const q of queue) reserved.delete(q.item.docNo);
      queue = [];
    }
    function request(kind) {
      if (status === 'running') {
        if (intent !== 'cancelled') intent = kind;
        // 已按歸檔確定時僅等本案回條，不啟動下一案。
        if (!active?.confirmed) active?.interrupt?.();
      } else if (status === 'paused' && kind === 'cancelled') {
        discard();
        status = kind;
        publish('已停止批次，已完成及結果待查的案件不重送。');
      }
      return state();
    }

    async function execute(job, controls) {
      const {item,original} = job;
      const clock = () => {
        const now = Date.now();
        // 新北原函接手工作後由本次視窗處理。送出後只收回條，不用交接時間判定結果。
        if(native && controls.accepted)return now;
        requireThat(validClock(now) && validClock(job.startedAt) && now >= job.startedAt &&
          now >= lastTime && now - job.startedAt < lifetime, expired);
        lastTime = now;
        return now;
      };
      let phase, failure, source, editor,verifiedClass;
      const verify = () => {
        if (failure) throw failure;
        if (intent && !controls.confirmed) throw new Halt('本案操作已中止。');
        clock();
        requireThat(available() && controls === active && identity.every(k=>original[k]===item[k]) &&
          io.current(item,phase) === true);
        clock();
      };
      let timer, interrupt;
      const stopped = new Promise(resolve => { interrupt = reason => {
        failure = new Halt(reason);
        resolve();
      }; });
      controls.interrupt = (reason='本案操作已中止。') => interrupt(reason);
      async function step(name, act=false) {
        phase = name;
        verify();
        const valid = () => {
          if (phase !== name || controls !== active) return false;
          try { verify(); return true; }
          catch (err) { failure = err instanceof Halt ? err : new Halt(invalid); return false; }
        };
        const context = Object.freeze({startedAt:job.startedAt,valid});
        if (name === 'prepare') {
          // 從核判存查開始就可能已改變原案，任何未能確認的結果都不可重試。
          requireThat(!attempted.has(item.docNo));
          attempted.add(item.docNo);
          controls.attempted = true;
        }
        if (name === 'confirm') controls.confirmed = true;
        const result = await Promise.race([stopped,act ? io.act(name,item,context) : io.read(name,item,context)]);
        verify();
        if(native && result?.stop){
          if(result.unsubmitted===true && (name==='form' || name==='confirm')){
            attempted.delete(item.docNo);
            controls.attempted=false;
            // 已明確停在確定前，結束這批並保留原表單。未收到回覆則不能假設未送。
            intent='cancelled';
          }
          throw new Halt(result.stop);
        }
        requireThat(result?.verified === true && result.phase === name && result.docNo === item.docNo &&
          result.clear === true && text(result.source) && (source === undefined || result.source === source));
        if (name === 'list') source = result.source;
        else {
          requireThat(text(result.editor) && (editor === undefined || editor === result.editor));
          editor = result.editor;
        }
        if (act) requireThat(result.ok === true,'原生操作未能確認。');
        return result;
      }
      function editorEvidence(e) {
        requireThat(e.subject === item.subject && e.authorized === true &&
          e.method === '存查' && e.classificationVerified === true &&
          fields.every(k => e[k] === item[k]),'授權或歸檔資料與本案不符。');
        checkNotice(e);
      }
      try {
        const first = clock();
        timer = setTimeout(() => interrupt(expired),lifetime - (first - job.startedAt));
        const list = await step('list');
        requireThat(list.role === 'DeciWaitFill' && (native || list.subject === item.subject) &&
          list.unique === true && list.enabled === true && list.eligible === true &&
          (list.method === '存查' || (native && !item.method && !list.method)) && text(list.version),'未能確認唯一且可核判存查的已決待歸案件。');
        const editorRead = await step('editor');
        if(native){
          requireThat(editorRead.method==='存查','請核對原函及存查方式。');
          controls.accepted=true;
          clearTimeout(timer);
          await step('prepare',true);
          const form=await step('form');
          requireThat(form.enabled && form.defaultsVerified &&
            ['classification','caseNo','retention'].every(k=>text(form[k]) && (!item[k] || item[k]===form[k])),
            '請核對歸檔註記的分類、案次和保存年限。');
          verifiedClass=form.classification;
          await step('confirm',true);
          // 存檔訊息可能是原生 alert 或另頁回傳，僅以 SPEED 最終成功通知為準。
        }else{
        editorEvidence(editorRead);
        await step('prepare',true);
        const form = await step('form');
        editorEvidence(form);
        requireThat(form.defaultsVerified === true && form.enabled === true && form.action === '確定' &&
          form.notice.required === editorRead.notice.required && form.mail.required === editorRead.mail.required,
        '歸檔註記的分類、檔號、案次、保存年限或確定按鈕未通過核對。');
        await step('confirm',true);
        const alert = await step('alert');
        requireThat(alert.kind === 'alert' && alert.afterConfirm === true && alert.message === '存檔作業完成',
          '未能確認本次歸檔的存檔提示。');
        await step('dismiss',true);
        }
        const receipt = await step('result');
        requireThat(receipt.afterConfirm === true && receipt.message === '核判存查作業成功',
          '未在同一原函看到本次核判存查成功訊息。');
        return verifiedClass;
      } finally {
        clearTimeout(timer);
        phase = null;
      }
    }

    async function pump() {
      status = 'running';
      intent = '';
      let problem = '';
      while (queue.length && !intent) {
        const job = queue[0];
        current = job.item.docNo;
        // 各案首次啟動才開始計時。同一案中斷後續辦仍沿用原時間。
        if (job.startedAt === undefined) job.startedAt = Date.now();
        active = {attempted:false,confirmed:false};
        publish('正在逐案核對歸檔資料。');
        try {
          const verifiedClass=await execute(job,active);
          done.push(current);
          // 記憶失敗不會改變已完成的判存結果，也不能觸發重送。
          if(native && verifiedClass)try{await io.remember?.(job.item,verifiedClass);}catch{}
          if(native)root.GW_NTPC_STATS?.bump?.('archive');
          else root.GW_NTPC_STATS?.record('archive');
          reserved.delete(current);
          queue.shift();
          // 同案成功通知已是本案完成依據。重接清單只供顯示與下一案使用。
          if(native)try{await io.followList?.(queue[0]?.item);}catch{ /* 不改變已成功的結果。 */ }
        } catch (error) {
          problem = error instanceof Halt ? error.message : '作業中斷。';
          if (active.attempted) {
            unknown.push(current);
            reserved.delete(current);
            queue.shift();
            problem += '本案結果待查，請核對原頁與歷程，勿重送。';
          }
        } finally { active = null; current = ''; }
        if (problem) break;
      }
      if (intent === 'cancelled') {
        discard();
        status = 'cancelled';
        publish('已停止批次。' + problem);
      } else if (native && problem && !intent && (single || !queue.length)) {
        // 單案失敗沒有下一件要續辦。釋放選案，不清除已經進入核判存查的防重送紀錄。
        const before = queue.length>0;
        discard();
        status = 'stopped';
        publish(problem + (before && !problem.includes('未按') ? ' 本次未按「核判存查」。' : ''));
      } else if (problem || (intent && queue.length)) {
        status = 'paused';
        publish(problem || '已暫停，檢查後可續辦。');
      } else {
        status = 'done';
        publish(unknown.length ? '批次已結束，仍有結果待查的案件。' : '已逐案確認核判存查成功。');
      }
      return state();
    }
    function byUser(event) {
      if(native)return io.consume?.(event)===true;
      if (event?.isTrusted !== true || (event.type && event.type !== 'click') || commands.has(event)) return false;
      commands.add(event);
      return true;
    }
    async function start(items,event) {
      if (status === 'running' || status === 'paused' || !byUser(event)) return state();
      try {
        requireThat(Array.isArray(items) && items.length > 0,'請先選擇待歸案件。');
        const jobs = Array.from(items, original => ({original,item:candidate(original)}));
        const numbers = new Set(jobs.map(q=>q.item.docNo));
        requireThat(numbers.size === jobs.length,'批次中有重複文號。');
        for (const no of numbers) reserved.add(no);
        queue = jobs;
        single = jobs.length===1;
        done = [];
        unknown = [];
        lastTime = 0;
      } catch (error) {
        publish(error instanceof Halt ? error.message : invalid);
        return state();
      }
      return pump();
    }
    async function resume(event) {
      if (status !== 'paused' || !queue.length || !byUser(event)) return state();
      return pump();
    }
    return Object.freeze({check,start,resume,state,subscribe,
      editorClosed(detail=''){
        if(native && !intent && status==='running' && active && !active.attempted)
          active.interrupt?.(detail+'SPEED 原函已關閉，本次未按「核判存查」。');
      },
      pause:()=>request('paused'),cancel:()=>request('cancelled')});
  }
  // 每次重新進入待辦理區都以新文件回查。工作只保存在背景記憶體，網頁不能指定送件腳本。
  function connect(doc,bar,inbox){
    const api=root.chrome?.runtime;
    if(!api?.id || !api.onMessage?.addListener || !api.getManifest || !root.crypto?.randomUUID)return;
    const version=root.crypto.randomUUID(), ui=new Set(), used=new WeakSet();
    let rows,menu,job,transition=false,dead=false,last={status:'idle'},line,probe,poll;
    const busy=()=>['running','paused'].includes(last.status);
    const status=s=>{
      if(dead || !s)return;
      last=s;
      clearTimeout(poll);
      if(s.status==='running' && job)poll=setTimeout(()=>checkProgress(job,s),3000);
      for(const fn of ui)fn(s);
      if(!line?.isConnected){
        line=doc.createElement('div');
        line.className='gw-archive-progress';
        line.setAttribute('role','status');
        bar.parentNode.after(line);
      }
      line.textContent=[s.message,s.current&&'目前 '+s.current,s.done?.length&&'已判存 '+s.done.join('、'),
        s.unknown?.length&&'待查 '+s.unknown.join('、'),s.remaining?.length&&'未辦 '+s.remaining.join('、')].filter(Boolean).join('　');
      function add(label,fn){
        const b=doc.createElement('button');b.type='button';b.textContent=label;
        b.addEventListener('click',e=>{if(e.isTrusted && b.isConnected)fn(e);});
        line.append(b);
      }
      if(busy()){
        if(s.status==='running')add('暫停',()=>control('pause'));
        if(s.status==='paused' && s.remaining?.length)add('繼續',()=>control('resume'));
        add('停止',()=>control('cancel'));
      }else add('關閉',()=>{line.remove();line=null;});
    };
    const stopped={status:'stopped',message:'判存連線中斷，請先核對最新歷程，勿重送。'};
    // 僅讀取原工作的進度。即使背景工作中斷也不能由計時器重啟。
    async function checkProgress(key,prior){
      if(dead || transition || key!==job || prior!==last)return;
      let reply;
      try{reply=await api.sendMessage({type:'GWA_CONTROL',action:'status',version,job:key});}catch{}
      if(dead || transition || key!==job || prior!==last)return;
      status(reply?.ok && reply.state?reply.state:stopped);
    }
    async function control(action,items,profileKey){
      // 自動重回待辦會觸發舊頁的 pagehide，不能把移除舊對話框當成人工取消。
      if(transition || dead)return;
      try{
        const result=await api.sendMessage({type:'GWA_CONTROL',action,version,job,...(items?{items,profileKey}:{})});
        if(!result?.ok)status({...stopped,message:result?.message||stopped.message});
      }catch{status(stopped);}
      return last;
    }
    const supervisor=doc.location.pathname==='/NTPC_SOD20/OD40/OD4000080_2.ASPX';
    const active=(consult=false,role)=>doc.querySelectorAll('#tblHead input.glossyButtonHover').length===1 &&
      (supervisor?consult && ['WaitAuditArea','SubPreFlowArea'].includes(role):!role) &&
      doc.querySelector('#tblHead input.glossyButtonHover')?.id==='ctl00_MainPlace_bbtnHead'+(role || (consult?'HdlArea':'DeciWaitFill'));
    const safe=(opening=false)=>![...doc.querySelectorAll(opening?'dialog[open],#gw-ntpc-dialog':
      'textarea,[contenteditable=true],input[type=checkbox]:checked,dialog[open],[aria-busy=true],#gw-ntpc-dialog')]
      .some(el=>el.getClientRects().length && !el.closest('[hidden],[aria-hidden=true]')) &&
      ![...doc.querySelectorAll('.gw-ntpc-save')].some(b=>b.textContent==='取消存檔');
    async function restore(entries){
      const reviewRole=supervisor?entries[0]?.role:undefined, consult=supervisor || entries[0]?.role==='HdlArea';
      if(dead || !active(consult,reviewRole) || !inbox() || !entries.length)return;
      const items=entries.map(({docNo,subject})=>({docNo,subject}));
      const result=await api.sendMessage({type:'GWA_RESTORE',version,rows:items,consult,reviewRole});
      if(!dead && active(consult,reviewRole) && result?.ok && Array.isArray(result.rows)){
        if(!consult && !job && last.status==='idle' && ['observing','stopped'].includes(result.progress?.status))status(result.progress);
        return result;
      }
    }
    async function preview(entry,valid){
      const reviewRole=supervisor?entry.role:undefined, consult=supervisor || entry.role==='HdlArea';
      if(dead || transition || busy() || probe || !active(consult,reviewRole) || !safe() || !inbox() || !valid())
        return {ok:false,retry:true,message:'等候清單就緒'};
      const key=root.crypto.randomUUID();
      probe={key,entry,valid,consult,reviewRole};
      try{
        // 舊清單關窗回傳期間，新清單只等原工作結束，不能把「忙碌」當成沒有批示。
        let r;
        const end=Date.now()+22000;
        do{
          r=await api.sendMessage({type:'GWA_PEEK',version,key,docNo:entry.docNo,subject:entry.subject,consult,reviewRole});
          if(!r?.busy || dead || transition || busy() || !active(consult,reviewRole) || !safe() || !valid())break;
          await new Promise(resolve=>setTimeout(resolve,300));
        }while(Date.now()<end);
        if(!valid() || !r?.ok)return {ok:false,message:r?.message,retry:!!r?.busy,deferred:r?.deferred===true};
        return r.docNo===entry.docNo && r.subject===entry.subject && typeof r.note==='string' &&
          r.note.trim()?r:{ok:false};
      }catch{return {ok:false};}
      finally{probe=null;}
    }
    function receive(m,s,reply){
      if(dead || !m?.type?.startsWith('GWA_') || !api.id || s?.id!==api.id || s.tab ||
        (s.url && s.url!=='chrome-extension://'+api.id+'/background.js'))return;
      const answer=data=>{reply(data);return false;};
      const no=()=>answer({ok:false});
      if(supervisor && !m.type.startsWith('GWA_PEEK_'))return no();
      if(m.type==='GWA_OBSERVE'){
        if(m.version!==version || m.job!==job || busy() || !active() || !rows ||
           !['observing','stopped'].includes(m.state?.status) ||
           !rows().some(r=>r.item.docNo===m.docNo && r.item.subject===m.subject))return no();
        status({...m.state,followup:true});
        return answer({ok:true});
      }
      if(m.type==='GWA_PEEK_REBIND'){
        // 原站自動換掉列表時，只接回已開啟的唯讀查閱，不開新窗也不接手判存。
        const consult=m.consult===true;
        if(!rows || m.previous===version || dead || transition || busy() || !active(consult,m.reviewRole) || !safe() || !inbox())return no();
        const same=rows(consult).filter(r=>r.item.docNo===m.docNo && r.item.subject===m.subject && !r.entry.filesAbort);
        return answer({ok:same.length===1,reopen:consult?undefined:menu?.()});
      }
      if(m.type==='GWA_PEEK_CHECK' || m.type==='GWA_PEEK_OPEN'){
        const p=probe;
        const valid=()=>p && p===probe && p.key===m.key && m.version===version && !dead && !transition && !busy() &&
          p.consult===(m.consult===true) && p.reviewRole===m.reviewRole && active(p.consult,p.reviewRole) && safe() && inbox() && p.valid() && p.entry.docNo===m.docNo && !p.entry.filesAbort &&
          rows(p.consult).some(r=>r.entry===p.entry);
        if(!valid())return no();
        if(m.type==='GWA_PEEK_OPEN'){
          if(p.opened || doc.hidden)return no();
          p.opened=true;
          setTimeout(()=>{if(valid() && !doc.hidden)p.entry.link.click();},0);
        }
        return answer({ok:true,reopen:p.consult?undefined:menu?.()});
      }
      if(m.type==='GWA_BIND'){
        if(!rows || !m.job || (job && job!==m.job) || !bar.isConnected)return no();
        if(m.previous===version && (!m.reuse || job!==m.job))return no();
        job=m.job;
        const b=doc.querySelector('#ctl00_MainPlace_bbtnHeadDeciWaitFill');
        if(!b || !safe(active()) || !inbox())return no();
        if(!active()){
          if(!b.disabled && !transition){transition=true;b.click();}
          return answer({ok:false,waiting:true});
        }
        transition=false;
        return answer({ok:true,version});
      }
      if(!job || m.job!==job)return no();
      // 清單換頁期間只讓新清單顯示停辦訊息。
      if(m.version!==version){
        if(m.type==='GWA_PROGRESS' && m.state?.status==='paused'){
          transition=false;
          status({...m.state,status:'stopped'});
        }
        return no();
      }
      if(m.type==='GWA_PROGRESS'){status(m.state);return answer({ok:true});}
      if(!active() || !safe(m.type==='GWA_ROW' || m.type==='GWA_OPEN') || !inbox() || transition || !rows)return no();
      if(m.type==='GWA_REFRESH'){
        const link=inbox();
        transition=true;
        answer({ok:true});
        setTimeout(()=>{if(!dead && link===inbox() && safe())link.click();},30);
        return false;
      }
      if(!['GWA_ROW','GWA_OPEN'].includes(m.type))return no();
      const matches=rows(false,m.docNo).filter(x=>x.item.docNo===m.docNo);
      const row=matches[0];
      if(matches.length!==1 || !row || row.entry.filesAbort ||
          !row.liveEligible || row.method!==m.method)return no();
      if(m.type==='GWA_OPEN'){
        // 原站開窗可能阻塞呼叫端。先回覆背景，開啟前重核同列。
        setTimeout(()=>{
          if(!dead && job===m.job && last.status==='running' && active() && safe(true) && inbox() && !transition){
            const live=rows(false,m.docNo).filter(r=>r.liveEligible && r.item.docNo===m.docNo);
            if(live.length===1)live[0].link.click();
          }
        },0);
      }
      return answer({ok:true,version});
    }
    api.onMessage.addListener(receive);
    return {
      liveForm:true,preview,restore,bind:(get,readMenu)=>{rows=get;menu=readMenu;},state:()=>last,
      check:()=>inbox()?{ok:true}:{ok:false,message:'請從待辦理區開啟已決待歸。'},
      subscribe:fn=>{ui.add(fn);return ()=>ui.delete(fn);},
      start(items,e,profileKey){
        if(dead || !e?.isTrusted || e.type!=='click' || used.has(e) || busy() || !active() || !inbox())return stopped;
        if(!safe(true))return {status:'stopped',message:'原頁有對話框或存檔工作，未啟動判存。'};
        used.add(e);job=root.crypto.randomUUID();
        status({status:'running',message:'正在核對已選案件…'});
        return control('start',items,profileKey);
      },
      pause:()=>control('pause'),cancel:()=>control('cancel'),resume:e=>e?.isTrusted && control('resume'),
      destroy(){dead=true;clearTimeout(poll);line?.remove();api.onMessage.removeListener(receive);}
    };
  }
  root.GW_NTPC_ARCHIVE = Object.freeze({create,connect,memoryKey,memoryFor,suggestion,sanitizeClasses,readClasses,rememberClass,previewLifetime});
})(globalThis);
