// 主管批次只收本頁明選的文號。每次送出仍由原清單與同案 SPEED 交接。
(function(root){
  'use strict';
  const titles={WaitAuditArea:'待審核',SubPreFlowArea:'會辦陳核'};
  const css=`
    :host {all:initial;grid-row:1;grid-column:2;margin:0 10px 0 4px;color:#263549;}
    :host,button,dialog {font:14px/1.5 "Microsoft JhengHei",sans-serif;}
    [hidden],:host([hidden]) {display:none!important;}
    button {cursor:pointer;border:1px solid #b7c3ce;border-radius:6px;padding:5px 10px;background:white;color:#273951;white-space:nowrap;}
    button:enabled:hover {filter:brightness(.92);}
    button:disabled {cursor:default;opacity:.55;}
    :focus-visible {outline:3px solid #4074b7;outline-offset:2px;}
    .actions,header,footer,.select {display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
    .actions {gap:4px;justify-content:flex-end;}
    .actions button {font-size:13px;padding:2px 8px;}
    .send,.decide {color:white;font-weight:bold;background:#8a4b08;border-color:#8a4b08;}
    .decide {background:#963a23;border-color:#963a23;}
    dialog {width:min(760px,94vw);max-width:94vw;max-height:90vh;box-sizing:border-box;border:0;border-radius:14px;
      padding:0;background:#fff;color:#1e3046;box-shadow:0 14px 55px #13213e44;text-align:left;white-space:normal;}
    dialog[open] {display:flex;flex-direction:column;}
    dialog::backdrop {background:#18263966;}
    header,footer,.select {padding:12px 18px;}
    header {background:#30264a;color:white;font-size:17px;font-weight:bold;}
    p {margin:12px 18px 0;}
    .select {background:#faf9fd;border-bottom:1px solid #e1ddeb;margin-top:12px;}
    .select span {margin-left:auto;color:#483269;font-weight:bold;}
    .rows {overflow:auto;overscroll-behavior:contain;}
    label {display:grid;grid-template-columns:auto 1fr;gap:3px 10px;padding:12px 18px;cursor:pointer;border-bottom:1px solid #ebe7f1;}
    input {width:18px;height:18px;accent-color:#604397;margin:2px 0;grid-row:1/4;}
    label:has(input:checked){background:#f2effb;}
    .meta {font-size:13px;color:#52627c;}
    strong,.notes {grid-column:2;overflow-wrap:anywhere;}
    .notes {white-space:pre-wrap;color:#135855;}
    footer {justify-content:flex-end;border-top:1px solid #dedde6;}
    @media (max-width:540px) {
      :host {margin:0 4px;} .actions {gap:2px;flex-direction:column;}
      .actions button {font-size:12px;padding:1px 5px;} .select,footer {padding:8px;}
      label {padding:10px;} .select button {padding:3px 6px;}
    }
  `;
  function mount(doc,bar,ctx){
    const api=root.chrome?.runtime;
    if(!api?.sendMessage || !root.GW_NTPC_REVIEW?.startFill)return;
    const host=doc.createElement('span');
    host.className='gw-ntpc-review-batch';
    const shadow=host.attachShadow({mode:'closed'});
    const add=(parent,tag,text='',cls='')=>{
      const el=doc.createElement(tag);
      if(cls)el.className=cls;
      if(text)el.textContent=text;
      parent.append(el);
      return el;
    };
    function button(parent,text,fn,cls){
      const b=add(parent,'button',text,cls);
      b.type='button';
      b.addEventListener('click',e=>{
        if(e.isTrusted && !dead && !b.disabled && b.isConnected && ctx.valid())fn();
      });
      return b;
    }
    let dead=false,panel=null,run=null,timer,starting=false,controller;
    add(shadow,'style',css);
    const actions=add(shadow,'div','','actions');
    const send=button(actions,'批次陳核',()=>open('陳核'),'send');
    const decide=button(actions,'批次決行',()=>open('決行'),'decide');
    for(const b of [send,decide])b.setAttribute('aria-haspopup','dialog');
    const halt=button(actions,'停止後續',()=>stop(run),'halt');
    function available(){
      const role=ctx.active();
      return titles[role]?ctx.entries().filter(e=>e.role===role && e.link.isConnected):[];
    }
    function refresh(){
      if(dead)return;
      const role=ctx.active();
      if(panel && role && role!==panel.role)close();
      const rows=ctx.entries();
      const show=titles[role] && rows.some(e=>e.role===role && !e.wrap.matches('[data-ntpc-hide~="sign"]'));
      if(!run && !starting && !panel && !show){host.remove();return;}
      if(bar.parentNode && host.parentNode!==bar.parentNode)bar.after(host);
      decide.hidden=!!run || starting;
      send.hidden=decide.hidden || role==='SubPreFlowArea';
      halt.hidden=!run;
      halt.disabled=!!run?.stopAfter;
      halt.textContent=run?.stopAfter?'本件完成後停止':'停止後續';
      if(panel)for(const record of panel.records){
        const note=ctx.archive?.reviewNote?.(record.entry) || '';
        if(record.note.textContent!==note)record.note.textContent=note;
      }
    }
    function close(){
      const p=panel;
      if(!p)return;
      panel=null;
      p.box.close?.();
      p.box.remove();
    }
    function open(action){
      if(run || starting || panel)return;
      ctx.refresh();
      const role=ctx.active(), rows=available();
      if(!rows.length)return;
      if(ctx.signing()){ctx.flash('正在等候單件簽核結果。');return;}
      const box=add(shadow,'dialog');
      const state=panel={box,action,role,records:[]};
      const name=titles[role]+' · 批次'+action;
      box.setAttribute('aria-label',name);
      add(box,'header',name);
      const route=action==='陳核'?'送上一級主管':role==='WaitAuditArea'?'回原承辦人續辦':'回本單位會辦人待簽收，再辦會畢';
      add(box,'p','勾選的公文會逐件以「'+root.GW_NTPC_REVIEW.defaultOpinion(role)+'」覆蓋原個人意見，正式'+action+'後'+route+'。其他意見請用單件快填。');
      const tools=add(box,'div','','select');
      const select=value=>{
        for(const r of state.records)r.input.checked=value;
        count();
      };
      button(tools,'全選',()=>select(true),'all');
      button(tools,'取消全選',()=>select(false),'none');
      const status=add(tools,'span');
      status.setAttribute('role','status');
      const list=add(box,'div','','rows');
      for(const entry of rows){
        const row=add(list,'label');
        const input=add(row,'input');
        input.type='checkbox';
        input.addEventListener('change',count);
        add(row,'span',entry.docNo+'　限辦 '+entry.date,'meta');
        add(row,'strong',entry.subject);
        const note=add(row,'span',ctx.archive?.reviewNote?.(entry) || '','notes');
        state.records.push({entry,input,note});
      }
      const footer=add(box,'footer');
      button(footer,'取消',close,'cancel');
      const go=button(footer,'',()=>begin(state),action==='陳核'?'send':'decide');
      function count(){
        const n=state.records.filter(x=>x.input.checked).length;
        status.textContent='已選 '+n+' / '+rows.length+' 件';
        go.disabled=!n;
        go.textContent='確認'+action+'（'+n+' 件）';
      }
      count();
      box.addEventListener('cancel',close);
      box.showModal();
    }
    const request=(op,b,fields)=>api.sendMessage({type:'GWL_BATCH',op,batchId:b.batchId,...fields});
    async function begin(p){
      if(starting || run || panel!==p)return;
      ctx.refresh();
      if(panel!==p || ctx.active()!==p.role)return;
      const numbers=p.records.filter(r=>r.input.checked).map(r=>r.entry.docNo);
      if(!numbers.length)return;
      starting=true;
      close();
      refresh();
      let result;
      try{
        result=await request('begin',{batchId:crypto.randomUUID()},{numbers,role:p.role,reviewAction:p.action});
      }catch{}
      starting=false;
      if(dead)return;
      if(!result?.batch){
        ctx.flash('未啟動這批公文，請查看目前的簽核進度。',true);
        return;
      }
      restore(result.batch);
    }
    function restore(b){
      if(dead || run || !titles[b.role])return;
      close();
      run={batchId:b.batchId};
      advance(run,b);
    }
    function conclude(job,text){
      if(dead || job!==run)return;
      clearTimeout(timer);
      run=null;
      ctx.flash(text,true);
    }
    function later(job){
      clearTimeout(timer);
      if(!dead && run===job)timer=root.setTimeout(()=>poll(job),450);
    }
    async function stop(job){
      if(!job || job!==run || job.stopAfter)return;
      job.stopAfter=true;
      refresh();
      try{await request('stop',job);}catch{}
      later(job);
    }
    async function poll(job){
      if(dead || job!==run)return;
      let r;
      try{r=await request('state',job);}catch{return later(job);}
      if(dead || job!==run)return;
      if(!r?.batch)return conclude(job,'批次簽核已失去連線。請核對目前這件的原站結果，勿重送。');
      advance(job,r.batch);
    }
    async function returnToList(job,role){
      const tab=()=>doc.getElementById('ctl00_MainPlace_bbtnHead'+role);
      if(!tab() || tab().disabled)return later(job);
      try{
        const ack=await request('return',job);
        if(ack?.ok && !dead && job===run && !job.stopAfter &&
           ctx.active()==='WaitAuditArea')tab()?.click();
      }catch{}
      later(job);
    }
    function advance(job,b){
      if(dead || job!==run)return;
      const {reviewAction:action,role,done,total,phase,docNo}=b;
      const prefix='批次'+action+'　成功 '+done+' / '+total+' 件';
      if(phase==='done')return conclude(job,'系統回報批次'+action+'成功，共 '+done+' 件。');
      if(phase==='stopped'){
        const why={expired:'等候辦理 '+docNo+' 已逾三分鐘，尚未送出這件及後續案件。',cancelled:'已停止後續案件。',
          unknown:docNo+' 結果待查，請核對原站，勿重送。',notSent:docNo+' 未送出，請查看原站提示。'};
        return conclude(job,prefix+'　'+(why[b.reason]||'已停止。'));
      }
      job.stopAfter ||= b.stopAfter;
      const tab=ctx.active();
      const item=phase==='ready' && tab===role && available().find(e=>e.docNo===docNo);
      const label=phase==='closing'?'等候 '+b.last+' 關窗':phase==='opening'?'開啟 '+docNo:
        phase==='sending'?'等候 '+docNo+' 回報':tab!==role?'等候回到「'+titles[role]+'」':
        item?'正在開啟 '+docNo:'等候清單顯示 '+docNo;
      const text=prefix+'　'+label;
      if(job.label!==text){job.label=text;ctx.flash(text,true);}
      if(phase!=='ready' || job.stopAfter || job.opening)return later(job);
      if(done && role==='SubPreFlowArea' && tab==='WaitAuditArea')return returnToList(job,role);
      if(!item)return later(job);
      launch(job,b);
    }
    async function launch(job,b){
      job.opening=true;
      const current=()=>!dead && run===job && ctx.valid() && ctx.active()===b.role;
      const findRow=()=>available().find(e=>e.docNo===b.docNo);
      const ctl=controller=new AbortController();
      let result;
      try{
        const reading=ctx.archive?.previewRequest?.();
        if(reading)await Promise.resolve(reading).catch(()=>{});
        if(!current() || job.stopAfter){result={waiting:true};return;}
        ctx.refresh();
        const item=findRow();
        if(!item){result={waiting:true};return;}
        result=await root.GW_NTPC_REVIEW.startFill(item,current,
          {resolveRow:()=>{ctx.refresh();return findRow();},docNo:b.docNo,role:b.role,reviewAction:b.reviewAction,text:root.GW_NTPC_REVIEW.defaultOpinion(b.role),clickedAt:b.startedAt,batchId:b.batchId},ctl.signal);
      }catch{}finally{
        controller=null;
        job.opening=false;
        if(!dead && job===run){
          if(!result?.handedOff && !result?.waiting && !job.stopAfter)await stop(job);
          else later(job);
        }
      }
    }
    function destroy(){
      dead=true;
      clearTimeout(timer);
      controller?.abort();
      close();
      host.remove();
    }
    return {refresh,restore,destroy,busy:()=>!!(run || panel || starting)};
  }
  root.GW_NTPC_REVIEW_BATCH=Object.freeze({mount});
})(globalThis);
