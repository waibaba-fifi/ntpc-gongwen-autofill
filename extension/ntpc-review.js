// 正式動作只能從該角色的清單按鈕指定。套用個人範本只取文字。
(function (root) {
  'use strict';
  const quick = [
    ['敬悉', '敬悉。'],
    ['本處室無意見', '本處室無意見，敬悉。'],
    ['配合辦理', '敬悉，配合辦理。'],
    ['同意會辦', '同意會辦。']
  ];
  const styles = `
    :host { all:initial; display:inline-flex; }
    .panel,button,textarea,select { box-sizing:border-box; font:14px/1.5 "Microsoft JhengHei",sans-serif; }
    button,select,textarea { border:1px solid #c9c1da; border-radius:7px; color:#382c50; background:#fff; }
    button { cursor:pointer; padding:6px 9px; }
    button:enabled:hover { border-color:#604397; background:#f2edff; }
    button:disabled { cursor:not-allowed; color:#766f82; background:#efedf2; }
    :focus-visible { outline:3px solid #7755b3; outline-offset:2px; }
    .gw-btn,.primary,button[aria-pressed=true] { color:white; background:#624391; border-color:#624391; }
    .gw-btn { padding:1px 7px; border-radius:5px; white-space:nowrap; }
    :host(.inbox) {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px;width:100%;}
    :host(.inbox) .gw-btn {font:600 13px/1.4 "Microsoft JhengHei",sans-serif;padding:1px;min-height:25px;}
    .gw-btn.review-send {background:#8a4b08;border-color:#8a4b08;}
    :host(.supervisor){display:contents;}
    :host(.supervisor) .gw-btn {font:600 13px/1.4 "Microsoft JhengHei",sans-serif;padding:1px;min-height:25px;min-width:0;width:100%;}
    :host(.supervisor) .gw-btn.review-decision:nth-of-type(2){grid-column:1/-1;}
    .gw-btn.review-decision {background:#963a23;border-color:#963a23;}
    :host(.supervisor) .direct {font-size:12px;letter-spacing:0;white-space:normal;line-height:1.25;}
    .direct-status {grid-column:1/-1;order:2;white-space:normal;color:#563787;font:12px/1.5 "Microsoft JhengHei",sans-serif;}
    .quick strong {grid-column:1/-1;}
    .quick-fill {min-width:0;overflow-wrap:anywhere;white-space:normal;}
    .modes {display:flex;gap:5px;margin:6px 0;}
    .modes button {flex:1;padding:4px 2px;}
    .recipients {display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px;}
    .recipients button,.native-tools button {font-size:13px;padding:3px 6px;}
    .native-tools {display:flex;flex-wrap:wrap;gap:6px;margin:7px 0;}
    .gw-btn:enabled:hover,.primary:enabled:hover,button[aria-pressed=true]:enabled:hover { background:#4b3273; }
    .panel { margin:0; inset:auto; position:fixed; z-index:2147483647;
      width:min(406px,96vw); max-height:92vh; overflow:auto; overscroll-behavior:contain;
      white-space:normal; text-align:left; color:#302840; background:#faf8ff;
      overflow-wrap:anywhere; border:1px solid #9781b9; border-radius:12px;
      padding:0 14px 12px; box-shadow:0 8px 32px #22153838; }
    header,.actions,.row { display:flex; align-items:center; justify-content:space-between; gap:7px; }
    header { position:sticky; top:0; padding:10px 0 4px; background:#faf8ff; font-weight:bold; }
    .close { font-size:22px; padding:0 8px; border-color:transparent; background:transparent; }
    .hint,.status { color:#58496f; font-size:13px; }
    .subject { margin:6px 0; max-height:6em; overflow:auto; }
    .quick { display:grid; grid-template-columns:1fr 1fr; gap:6px; margin:10px 0; }
    .pair { display:flex; gap:2px; }
    .quick-fill { flex:1; color:#fff; background:#624391; font-weight:bold; }
    .quick-fill:enabled:hover { color:#fff; background:#4b3273; }
    .pair .quick-choice { padding:4px 6px; font-size:13px; }
    @media (max-width:370px) { .quick { grid-template-columns:1fr; } }
    label { display:block; font-weight:bold; }
    select,textarea { width:100%; margin:4px 0 10px; padding:7px 9px; }
    textarea { min-height:90px; resize:vertical; display:block; }
    .reset { font-size:13px; padding:1px 6px; color:#563787; }
    .actions { flex-wrap:wrap; }
    .actions button { flex:1 1 auto; }
    .status { min-height:1.5em; margin-top:6px; }
  `;
  const manager=role=>role==='WaitAuditArea' || role==='SubPreFlowArea';
  const defaultOpinion=role=>role==='SubPreFlowArea'?'敬悉。':'如擬。';
  const reviewActions=role=>role==='SubPreFlowArea'?['決行']:role==='InArea'?['會畢','陳核']:manager(role)?['陳核','決行','會辦']:[];
  let visiblePanel;
  const TTL = 180000;
  const incomplete = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]|[｛{][^｝}\n]+[｝}]|[（(]待填[^）)]*[）)]|^\s*(?:待填|請改姓名|請填寫)[。！\s]*$|<\/?[a-z][^>]*>|<!--|<!doctype/i;

  function sameRow(item, expected, isCurrent) {
    try {
      const {docNo,role} = expected;
      if (!root.chrome?.runtime?.id || !isCurrent()) return false;
      const {tr,numberCell}=item;
      if(!numberCell.contains(item.link)){
        const live=[...numberCell.querySelectorAll('a')].find(a=>a.textContent.trim()===docNo);
        if(live)item.link=live;
      }
      const {link}=item;
      return tr.isConnected && tr.contains(numberCell) && numberCell.contains(link) &&
        item.docNo === docNo &&
        (item.role == null || item.role === role) &&
        /^\d{10}$/.test(docNo) && link.textContent.trim() === docNo &&
        !link.closest('[hidden],[inert],[disabled],[aria-hidden=true],[aria-disabled=true],.disabled,.k-disabled');
    } catch {return false;}
  }

  // 背景受理只代表可以開原函。SPEED 領取前仍須回到清單核對同一列。
  function startFill(item, isCurrent, request, signal, follow) {
    return launch(item,isCurrent,request,signal,false,follow);
  }
  function startFiles(item,isCurrent,signal) {
    return launch(item,isCurrent,{role:item.role,docNo:item.docNo},signal,true);
  }
  function launch(item, isCurrent, request, signal, filesOnly, follow) {
    const {docNo,role,text,reviewAction} = request;
    const formal=Object.hasOwn(request,'reviewAction');
    if(formal && (filesOnly || item.role!==role || !reviewActions(role).includes(reviewAction)))
      return Promise.resolve({cancelled:true});
    const {tr,numberCell,link,subject,date} = item;
    const expected = {tr,numberCell,link,subject,date,docNo,role};
    const clicked = request.clickedAt ?? Date.now();
    // 批次確認後的手打意見要保留，但排隊時間不算入本件的交接時限。
    const launched = request.batchId ? Date.now() : clicked;
    return new Promise(resolve => {
      let done = false, sent = false, timer, job, api, id, startedAt;
      function leaving(){
        if(startedAt!==undefined)finish({handedOff:true});
      }
      function current() {
        if (done || signal.aborted || api.id !== id) return false;
        if (request.batchId && request.resolveRow) item=request.resolveRow();
        if (startedAt===undefined){
          if(!item || !sameRow(item,expected,isCurrent))return false;
        }else if(item && (item.docNo!==docNo || item.role && item.role!==role ||
          item.link?.isConnected && /^\d{10}$/.test(item.link.textContent.trim()) && item.link.textContent.trim()!==docNo))return false;
        const now = Date.now();
        if (now - launched >= TTL) return false;
        return true;
      }
      function finish(result) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        root.removeEventListener('pagehide',leaving,true);
        signal?.removeEventListener('abort',cancel);
        try { api?.onMessage.removeListener(receive); } catch { /* 已重載 */ }
        if (sent && !result.handedOff) {
          try { api.sendMessage({type:'GWL_CANCEL',nonce:job.nonce}).catch(()=>{}); } catch { /* 已重載 */ }
        }
        resolve(result);
      }
      function cancel() { finish({cancelled:true}); }
      function receive(msg,sender,reply) {
        if (done || !msg || msg.nonce !== job.nonce ||
            sender?.id !== id || sender.tab ||
            (sender.origin && sender.origin !== 'chrome-extension://'+id) ||
            (sender.url && sender.url !== 'chrome-extension://'+id+'/background.js')) return;
        try {
          if(filesOnly && msg.type==='GWL_FILE_DONE' &&
              typeof msg.ok==='boolean' && typeof msg.message==='string'){
            const ok=startedAt!==undefined && current();
            reply({ok});
            if(ok)finish({handedOff:msg.ok,message:msg.message});
            else cancel();
            return false;
          }
          if(formal && msg.type==='GWL_CURRENT'){
            if(msg.reviewAction!==reviewAction ||
                (manager(role) && msg.reviewRole!==role)){reply({ok:false});cancel();return false;}
          }
          if(filesOnly && msg.type==='GWL_FILE_CHECK'){
            reply({ok:startedAt!==undefined && current()});
            return false;
          }
          if(!filesOnly && msg.type==='GWL_STOP'){
            sent=false;
            cancel();
            reply({ok:true});
            return false;
          }
          if(msg.type!=='GWL_CURRENT')return;
          const ok = startedAt !== undefined && current();
          if(ok && !filesOnly)follow?.(job.nonce,startedAt);
          reply(ok && formal?{ok,reviewAction,...(manager(role)?{reviewRole:role}:{})}:{ok});
          if (ok) finish({handedOff:true});
          else cancel();
        } catch { cancel(); }
        return false;
      }
      try {
        api = root.chrome.runtime;
        id = api.id;
        if (!id || !current()) return cancel();
        if (filesOnly) {
          if ((!['HdlArea','InArea','DeciWaitFill'].includes(role) && !manager(role)) || item.role!==role) return cancel();
          job = {type:'GWL_FILES',nonce:crypto.randomUUID(),docNo,due:date};
          if (role!=='HdlArea') job.role=role;
        } else {
          if (!reviewActions(role).length || (!request.openTool &&
              (typeof text !== 'string' || !text.trim() || incomplete.test(text)))) return cancel();
          job = {type:'GWL_REVIEW',nonce:crypto.randomUUID(),docNo,due:date,role,
            ...(request.openTool?{openTool:request.openTool}:{text})};
          if(formal)job.reviewAction=reviewAction;
          if(formal && manager(role))job.clickedAt=clicked;
          if(request.batchId)job.batchId=request.batchId;
          if(reviewAction==='會辦')job.override=request.override;
        }
        signal.addEventListener('abort',cancel,{once:true});
        root.addEventListener('pagehide',leaving,true);
        api.onMessage.addListener(receive);
        timer = setTimeout(()=>finish({cancelled:true,expired:true}),TTL);
        sent = true;
        Promise.resolve(api.sendMessage(job)).then(response=>{
          if (done) return;
          if (response?.ok !== true || !Number.isSafeInteger(response.startedAt) ||
              !current()) return cancel();
          startedAt = response.startedAt;
          if(response.reuse!==true){
            item.link.click();
            // 後續領案由背景追蹤。清單重整時不再取消已開啟的批次原函。
            if(request.batchId)finish({handedOff:true});
            return;
          }
          if(filesOnly)return;
          return api.sendMessage({type:'GWL_REUSE',nonce:job.nonce}).then(r=>{
            if(!r?.ok && !done)cancel();
            else if(r?.ok && request.batchId)finish({handedOff:true});
          });
        }).catch(cancel);
      } catch { cancel(); }
    });
  }

  function mount(doc, wrap, item, isCurrent, role, onFill, onSend) {
    if (!reviewActions(role).length) return {close(){}, destroy(){}};
    const {tr,numberCell,link,docNo,subject,date} = item;
    const expected = {tr,numberCell,link,docNo,subject,date,role};
    const clerk = role === 'InArea';
    const action = clerk ? '會辦' : role==='WaitAuditArea' || onSend?'快填':'會核';
    const heading = clerk ? '會辦意見' : role==='WaitAuditArea'?'主管待審核意見':'主管會辦陳核意見';
    const host = doc.createElement('span');
    host.className = 'gw-ntpc-review';
    const panel = host.attachShadow({mode:'closed'});
    function add(parent, tag, cls, value) {
      const el = doc.createElement(tag);
      if (tag === 'button') el.type = 'button';
      if (cls) el.className = cls;
      if (value) el.textContent = value;
      parent.append(el);
      return el;
    }
    add(panel, 'style', '', styles);
    const formal=typeof onSend==='function' && typeof onFill==='function';
    const supervisor=formal && !clerk;
    if(formal)host.classList.add(clerk?'inbox':'supervisor');
    const describe=mode=>mode==='會畢'?'會畢，回原承辦':mode==='決行'?
      (role==='SubPreFlowArea'?'決行，回本單位會辦人待簽收，再由會辦人辦會畢':'決行，回原承辦人續辦'):
      mode==='會辦'?'會辦，送給本案選取的人員':clerk?'陳核，送本處主管':'陳核，送上一級主管';
    const triggers=new Map();
    for(const mode of formal?(clerk?reviewActions(role):role==='SubPreFlowArea'?['','決行']:['','陳核','決行']):['']){
      const b=add(panel,'button','gw-btn'+(mode==='會畢'?' review-finish':mode==='決行'?' review-decision':mode?' review-send':''),mode||action);
      if(supervisor && mode){
        b.classList.add('direct');
        b.textContent=defaultOpinion(role).slice(0,-1)+mode;
        b.title='直接填入「'+defaultOpinion(role)+'」並'+describe(mode);
        b.addEventListener('click',e=>direct(e,mode));
        continue;
      }
      b.title=mode ? '選好意見後直接'+describe(mode) : heading+(role==='SubPreFlowArea'?'，可只填入或決行':supervisor?'，可只填入或選擇陳核、決行、會辦':'，只填入不送出');
      b.setAttribute('aria-haspopup','dialog');
      b.setAttribute('aria-expanded','false');
      triggers.set(mode,b);
      b.addEventListener('click',e=>{
        if(!e.isTrusted || session?.locked)return;
        if(session?.trigger===b)close();
        else return open(b,mode);
      });
    }
    panel.addEventListener('click', e=>e.stopPropagation());
    panel.addEventListener('keydown', e=>e.stopPropagation());
    wrap.append(host);
    let session = null, dead = false, attempted = false;
    let sending;
    // 固定快捷鍵使用該頁籤的預設意見。其他意見可在快填／會核選單內切換動作。
    async function direct(e,mode){
      if(!e.isTrusted || attempted || session?.locked || !current())return;
      visiblePanel?.close();
      attempted=true;
      const controller=sending=new AbortController();
      const buttons=panel.querySelectorAll('.gw-btn');
      for(const b of buttons)b.disabled=true;
      const status=panel.querySelector('.direct-status') || add(panel,'span','direct-status');
      status.setAttribute('role','status');
      status.textContent='正在辦理'+mode+'…';
      let finished=false;
      try{
        const result=await onSend({text:defaultOpinion(role),docNo,role,reviewAction:mode},controller.signal,(message,sent)=>{
          finished=true;
          attempted=false;
          for(const b of buttons)b.disabled=false;
          if(!dead)status.textContent=sent?mode+'成功':message;
        });
        if(!result?.handedOff || finished)attempted=false;
        if(!finished && !dead)status.textContent=result?.handedOff?'等待 SPEED 回報…':
          result?.cancelled?'交接已停止，未送出。':'請查看原公文的辦理結果。';
      }catch{
        attempted=false;
        if(!dead)status.textContent='未收到結果，請查看原公文。';
      }finally{
        sending=null;
        if(!attempted)for(const b of buttons)b.disabled=false;
      }
    }
    // 同案切換範本或收合可保留修改，換列後由 destroy 清除。不存入瀏覽器設定。
    const changes = new Map(), personal = new Map();
    let selected = '';
    function close() {
      if (!session) return;
      session.events.abort();
      session.box.remove();
      if (visiblePanel === session) visiblePanel = null;
      session.trigger.setAttribute('aria-expanded','false');
      session=null;
    }
    function destroy() {
      dead = true;
      sending?.abort();
      close();
      changes.clear();
      personal.clear();
      selected = '';
      host.remove();
    }
    function current() {
      return !dead && sameRow(item,expected,isCurrent) && !dead && host.isConnected &&
        item.numberCell.contains(host) && item.link.ownerDocument === doc;
    }
    function valid(s) {
      if (s !== session || !s.box.isConnected) return false;
      if (current() && session === s) return true;
      destroy();
      return false;
    }

    async function open(trigger,mode) {
      if (!current()) return;
      visiblePanel?.close();
      const box = add(panel,'section','panel');
      const s = session = visiblePanel = {box, close, trigger,events:new AbortController()};
      box.setAttribute('role','dialog');
      box.setAttribute('aria-label',heading+'　'+docNo);
      const title = add(box,'header','',heading+'　'+docNo);
      const exit = add(title,'button','close','×');
      exit.setAttribute('aria-label','關閉意見草稿');
      add(box,'div','hint','限辦日期　'+date);
      add(box,'div','subject',subject);
      if(formal){
        const modes=add(box,'div','modes');
        for(const value of [...reviewActions(role),'']){
          const b=add(modes,'button',value?'mode':'only-fill',value||'只快填');
          b.setAttribute('aria-pressed',String(mode===value));
          b.addEventListener('click',e=>{
            if(e.isTrusted && !s.locked && mode!==value && valid(s))return open(triggers.get(value)||trigger,value);
          });
        }
      }else add(box,'div','hint',clerk ? '自動會畢尚未開放，請在原公文辦理。' : '自動核稿尚未開放，請在原公文辦理。');
      const consult=supervisor && mode==='會辦';
      const recipients=[];
      const picker=consult && add(box,'select','consult-picker');
      const people=consult && add(box,'div','recipients');
      const hint=onFill && add(box,'div','hint',mode ? '點選意見即填入並'+describe(mode)+'。要改字請按「編輯」。':
        '點意見直接填入原函，不存檔或傳送。要改字請按「編輯」。');
      if(consult){picker.setAttribute('aria-label','本案會辦對象');picker.disabled=true;}
      const choices = add(box,'div','quick');
      const group = add(box,'div');
      group.hidden = true;
      const templatesLabel = add(group,'label','','草稿來源（只套用文字）');
      const templates = add(group,'select','templates');
      templatesLabel.htmlFor = templates.id = 'templates';
      add(templates,'option','','自行撰寫').value = '';
      const quickOption = add(templates,'option','','快速意見');
      quickOption.value = 'quick';
      quickOption.disabled = true;
      const row = add(box,'div','row');
      const label = add(row,'label','','意見草稿');
      const reset = add(row,'button','reset','還原');
      const draft = add(box,'textarea','draft');
      draft.spellcheck = false;
      label.htmlFor = draft.id = 'draft';
      draft.placeholder = '選擇上方快速意見或自行撰寫。';
      const actions = add(box,'div','actions');
      const original = add(actions,'button','open','開啟原函');
      const copy = add(actions,'button','copy primary','複製草稿');
      const fill = typeof onFill === 'function' ? add(actions,'button','fill',mode?'填入並'+mode:'快填意見') : null;
      if(supervisor){
        const tools=add(box,'div','native-tools');
        if(consult)choices.before(tools);
        if(consult)nativeButton('會辦','開原站會辦設定（含外會）');
        if(role==='WaitAuditArea' && !consult)nativeButton('變更陳核流程','變更陳核流程');
        function nativeButton(tool,title){
          const b=add(tools,'button','native-tool',title);
          b.title='只開啟 SPEED 的「'+tool+'」，不填意見或送出。';
          b.addEventListener('click',async e=>{
            if(!e.isTrusted || attempted || s.locked || !valid(s))return;
            s.locked={value:draft.value,source:templates.value};
            status.textContent='正在開啟原站「'+tool+'」…';
            try{
              const r=await onFill({docNo,role,openTool:tool},s.events.signal,message=>{
                if(valid(s))status.textContent=message;
              });
              if(valid(s) && !r?.handedOff)status.textContent='未能開啟，請由原函操作。';
            }finally{s.locked=null;}
          });
        }
        add(box,'div','hint',role==='SubPreFlowArea'?'決行後回本單位會辦人待簽收，再由會辦人辦會畢。退承辦人請在原函操作。':
          '決行後回原承辦人。請在原函操作退承辦人或退件給先前陳核的主管。');
      }
      const status = add(box,'div','status');
      status.setAttribute('role','status');

      const values = new Map([['','']]);
      const keys = [], direct = [];
      // 快填只使用按鈕上的固定意見。編輯中的草稿仍保留在本列。
      const needsPerson=()=>consult && !recipients.length;
      const lockQuick = () => { for (const b of direct) b.disabled=attempted || !!s.locked || needsPerson(); };
      const method=()=>consult?(recipients.length>1?'並會':'順會'):mode;
      function showPeople(){
        const pool=root.GW_NTPC_CONTACTS || [];
        const name=p=>(p.duty?p.duty+'｜':'')+p.parent+'　'+p.unit;
        people.replaceChildren();
        picker.replaceChildren();
        add(picker,'option','',!pool.length?'尚未設定常用會辦對象':recipients.length?'再選一位並會':'選擇常用會辦對象').value='';
        picker.disabled=!pool.length;
        pool.forEach((p,i)=>{
          const opt=add(picker,'option','',name(p));
          opt.value=String(i);
          opt.disabled=!root.GW_NTPC_VALID_SELECTION?.([...recipients,p]);
        });
        recipients.forEach((p,i)=>{
          const b=add(people,'button','remove-person',name(p)+' ×');
          b.setAttribute('aria-label','移除 '+name(p));
          b.addEventListener('click',e=>{
            if(!e.isTrusted || s.locked || attempted || !valid(s))return;
            recipients.splice(i,1);showPeople();
          });
        });
        hint.textContent=needsPerson()?'選一人順會、多人並會。外會或其他對象請開原站會辦設定。':
          '點意見即填入並正式'+method()+'，共 '+recipients.length+' 人。';
        fill.textContent=needsPerson()?'填入並會辦':'填入並送出（'+method()+'）';
        lockQuick();update();place();
      }
      if(consult)picker.addEventListener('change',e=>{
        if(!e.isTrusted || picker.value==='' || picker.disabled || s.locked || attempted || !valid(s))return;
        const person=root.GW_NTPC_CONTACTS?.[picker.value];
        if(!person || picker.selectedOptions[0]?.disabled)return;
        recipients.push(person);showPeople();
      });
      s.hasChoice=()=>recipients.length>0;
      function update(message = '') {
        const text = draft.value;
        const missing = incomplete.test(text);
        if (text === values.get(selected)) changes.delete(selected);
        else changes.set(selected,text);
        reset.disabled = !changes.has(selected);
        reset.textContent = selected ? '還原範本' : '清空';
        copy.disabled = !text.trim();
        if (fill) fill.disabled = attempted || copy.disabled || missing || needsPerson();
        status.textContent = message || (missing ? '草稿仍有待填項目，請補齊。' :
          needsPerson()?'請選擇本案會辦對象。':mode?'自訂意見編輯後請按「'+fill.textContent+'」。':'草稿只留在本案，不會自動傳送。');
      }
      function choose(key) {
        if (!values.has(key)) return;
        selected = key;
        templates.value = key.startsWith('quick') ? 'quick' : key;
        keys.forEach(b=>b.setAttribute('aria-pressed',String(key===b.dataset.choice)));
        draft.value = changes.get(key) ?? values.get(key);
        update();
      }
      function addOpinion(name,value,key){
        const cell = fill ? add(choices,'div','pair') : choices;
        if (fill) {
          const go = add(cell,'button','quick-fill',name);
          go.title='直接填入「'+value+'」'+(mode?'並'+mode:'，不存檔或送出');
          go.setAttribute('aria-label',go.title);
          go.disabled=true;
          direct.push(go);
          go.addEventListener('click',e=>{
            if (!e.isTrusted || go.disabled || attempted || !valid(s)) return;
            return handoff(e,value);
          });
        }
        const b = add(cell,'button','quick-choice',fill?'編輯':name);
        b.title = value;
        if (fill) b.setAttribute('aria-label','編輯「'+name+'」');
        keys.push(b);
        // 「只快填」與正式模式的排序不同。依文字保留使用者修改，避免切換後套錯意見。
        b.dataset.choice=key;
        values.set(key,value);
        b.addEventListener('click',e=>{if (e.isTrusted && !b.disabled && valid(s)) choose(key);});
      }
      templates.addEventListener('change',e=>{
        if (s.locked) { templates.value = s.locked.source; return; }
        if (e.isTrusted && !templates.disabled && valid(s)) choose(templates.value);
      });
      draft.addEventListener('input',()=>{
        if (s.locked) draft.value = s.locked.value;
        else if (s===session && !draft.disabled) update();
      });
      reset.addEventListener('click',e=>{
        if (!e.isTrusted || reset.disabled || !valid(s)) return;
        changes.delete(selected);
        choose(selected);
        draft.focus();
      });
      original.addEventListener('click',e=>{
        if (!e.isTrusted || original.disabled || !valid(s)) return;
        original.disabled = true;
        status.textContent = '已要求開啟本案原函，請切至公文視窗。';
        try{item.link.click();}
        finally{queueMicrotask(()=>{if(valid(s) && !s.locked)original.disabled=false;});}
      });
      copy.addEventListener('click',async e=>{
        if (!e.isTrusted || copy.disabled || !valid(s)) return;
        const value = draft.value;
        if (!value.trim()) return;
        try {
          await root.navigator.clipboard.writeText(value);
          if (valid(s) && !draft.disabled && draft.value === value) status.textContent = '已複製意見草稿。';
        } catch {
          if (!valid(s) || draft.disabled || draft.value !== value) return;
          draft.select();
          status.textContent = '請按 Ctrl+C 複製已選取的草稿。';
        }
      });
      fill?.addEventListener('click',e=>{
        if (fill.disabled) return;
        return handoff(e,draft.value.trim());
      });
      async function handoff(e,text){
        if (!e.isTrusted || !fill || attempted || s.locked || !valid(s)) return;
        if (!text || incomplete.test(text) || needsPerson()) return;
        attempted = fill.disabled = true;
        lockQuick();
        s.locked = {value:draft.value,source:templates.value};
        const controls = [draft,templates,reset,original,copy,...keys,...box.querySelectorAll('.consult-picker,.remove-person,.native-tool')].filter(el=>!el.disabled);
        for (const el of controls) el.disabled = true;
        status.textContent = '等候 SPEED 核對文號，關閉可取消尚未交接的工作。';
        try {
          let finished=false;
          const result = await (mode?onSend:onFill)({text,docNo,role,...(mode?{reviewAction:mode}:{}),
            ...(consult?{override:recipients.map(({parent,unit})=>({parent,unit}))}:{})},s.events.signal,(message,sent)=>{
            finished=true;
            // 只快填並未送件。回報後，同一列可以改選陳核、決行或會辦。
            attempted=false;
            session?.unlock?.();
            if(!valid(s))return;
            if(mode && sent===true)close();
            else status.textContent=message;
          });
          if (!result?.handedOff) attempted = false;
          if (!valid(s)) return;
          if (finished) return;
          if (result?.handedOff) status.textContent = mode?'已交給 SPEED 辦理'+mode+'，等候系統回報，勿重送。':'已交給 SPEED 核對，請查看原頁，未存檔或傳送。';
          else if (result?.cancelled) {
            fill.disabled = !draft.value.trim() || incomplete.test(draft.value);
            status.textContent = result.expired ? '已逾三分鐘，請重新快填。' : '交接已停止，請重新核對清單。';
          } else status.textContent = result?.ok === true ? '已填入意見，尚未送出。' : '請查看原公文的填入結果，勿重複操作。';
        } catch {
          attempted=false;
          if (valid(s)) status.textContent = '無法核對填入結果，請查看原公文。';
        } finally {
          s.locked = null;
          if (s === session) {
            for (const el of controls) el.disabled = false;
            lockQuick();
            fill.disabled=attempted || !draft.value.trim() || incomplete.test(draft.value) || needsPerson();
          } else if (session && !attempted) session.unlock?.();
        }
      }
      s.unlock=()=>{
        if(!valid(s) || draft.disabled || !fill)return;
        lockQuick();
        update();
      };

      const options = {signal:s.events.signal};
      const dismiss = () => { close(); trigger.focus({preventScroll:true}); };
      exit.addEventListener('click',dismiss);
      root.addEventListener('pagehide',close,options);
      root.addEventListener('gw-config-changed',close,options);
      doc.addEventListener('pointerdown',e=>{
        if (!e.composedPath().includes(host)) close();
      },{...options,capture:true});
      doc.addEventListener('keydown',e=>{
        if (e.key === 'Escape') { e.stopPropagation(); dismiss(); }
      },{...options,capture:true});
      function place() {
        const a = trigger.getBoundingClientRect();
        box.style.left = Math.max(6,Math.min(a.left,root.innerWidth-box.offsetWidth-8))+'px';
        box.style.top = Math.max(6,Math.min(a.bottom+5,root.innerHeight-box.offsetHeight-8))+'px';
      }
      root.addEventListener('resize',place,options);
      if (box.showPopover) { box.popover = 'manual'; box.showPopover(); }
      trigger.setAttribute('aria-expanded','true');
      place();
      exit.focus({preventScroll:true});

      // 清單沒有內文時保留無法推斷的時間、活動，讓使用者自行補齊。
      status.textContent = supervisor?'正在讀取主管意見…':'正在讀取個人範本…';
      draft.disabled = templates.disabled = reset.disabled = copy.disabled = true;
      if (fill) fill.disabled = true;
      for (const b of keys) b.disabled = true;
      let loaded = true;
      try { await root.GW_CONFIG_READY; } catch { loaded = false; }
      if (!valid(s)) return;
      const common=formal?[quick[0],['知悉','知悉。'],...quick.slice(1)]:quick;
      const bank=root.GW_REVIEW_TEMPLATES || root.GW_EDITION?.reviewTemplates?.(null,root.GW_PROFILE) ||
        {check:[{label:'如擬',text:'如擬。'},{label:'同意',text:'同意。'}],co:common.map(([label,text])=>({label,text}))};
      for(const groupKey of !supervisor?['co']:!consult && role==='WaitAuditArea'?['check','co']:['co','check']){
        if(!bank[groupKey].length)continue;
        if(supervisor)add(choices,'strong','',groupKey==='check'?'核稿意見':'會辦意見');
        bank[groupKey].forEach(({label,text},i)=>{
          const key='quick:'+groupKey+':'+i;
          const signature=JSON.stringify([label,text]);
          if(personal.get(key)!==signature){
            changes.delete(key);
            if(selected===key)selected='';
          }
          personal.set(key,signature);
          addOpinion(label,text,key);
        });
      }
      const list = !supervisor && loaded && Array.isArray(root.GW_SIGN_TEMPLATES) ? root.GW_SIGN_TEMPLATES : [];
      list.forEach((t,i)=>{
        if (typeof t?.text !== 'string' || !t.text.trim() || typeof t.label !== 'string') return;
        const value = root.GW_EXPAND_TEMPLATE?.(t.text,subject,'') || t.text;
        const key = 'personal'+i;
        // 範本排序或內容改變時，不把舊稿套到同一個位置的新範本。
        const signature = JSON.stringify([t.label,t.text,value]);
        if (personal.get(key) !== signature) {
          changes.delete(key);
          if (selected === key) selected = '';
        }
        personal.set(key,signature);
        values.set(key,value);
        add(templates,'option','',t.label || '未命名範本').value = key;
      });
      group.hidden = supervisor;
      draft.disabled = templates.disabled = false;
      for (const b of keys) b.disabled = false;
      lockQuick();
      if(supervisor && role==='SubPreFlowArea' && !selected)values.set('',defaultOpinion(role));
      choose(values.has(selected) ? selected : '');
      if(consult)showPeople();
      if (!loaded) status.textContent = '無法讀取個人範本，仍可使用快速意見或自行撰寫。';
      place();
    }
    return {close,destroy,busy:(manual=false)=>!!sending || !!session?.locked || changes.size>0 || !!session && (!manual || session.hasChoice?.())};
  }
  root.GW_NTPC_REVIEW = Object.freeze({mount,startFill,startFiles,defaultOpinion});
})(globalThis);
