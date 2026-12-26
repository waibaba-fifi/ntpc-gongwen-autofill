// 本機整理轉寄與行程。只在使用者點擊特定按鈕後開啟寫信頁或行程預填頁。
(function(root){
  'use strict';
  function recipients(value) {
    const addresses=(value||'').split(/[,，、;；\n]/).map(s=>s.trim()).filter(Boolean);
    if(addresses.some(s=>s.length>254 || !/^[a-z0-9_.+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(s)))return null;
    return [...new Map(addresses.map(s=>[s.toLowerCase(),s])).values()].join(', ');
  }
  function letter(subject,body,speed) {
    return {subject,speed,sectionOrder:['主旨','說明'],links:[],paragraphs:{
      說明:body.split(/\r?\n/).filter(s=>s.trim()).map(text=>({text,level:root.GongwenParser.markerLevel(text)}))
    }};
  }
  function open(doc,parent,trigger,source) {
    if(!root.GW_NOTICE || !root.GongwenParser || !source?.subject || !source.body || !source.current() ||
        !trigger?.isConnected || !parent?.isConnected) return;
    const P=root.GongwenParser;
    const original=letter(source.subject,root.GW_NOTICE.publicBody?.(source.body)??source.body,source.speed);
    const draft=P.buildEmailDraft(original);
    const container=doc.createElement('div');
    parent.append(container);
    const shadow=container.attachShadow({mode:'closed'});
    function add(el,tag,cls,text) {
      const n=doc.createElement(tag);
      if(cls)n.className=cls;
      if(text)n.textContent=text;
      if(tag==='button')n.type='button';
      el.append(n);return n;
    }
    add(shadow,'style','',[
      '.mail-more .section-title{display:block;font-size:14px;color:#124f46;margin:12px 0 6px}.mail-more p.tip{margin:5px 0 8px}',
      ':host{all:initial}dialog{box-sizing:border-box;width:min(600px,94vw);max-height:90vh;overflow:auto;border:1px solid #97bcae;border-radius:14px;background:white;color:#153f38;padding:0 18px 16px;font:15px/1.55 "Microsoft JhengHei",sans-serif;}',
      'dialog::backdrop{background:#0c312c66}header,.tools,.groups{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}header{justify-content:space-between;position:sticky;top:0;background:white;padding:12px 0 8px;font-size:18px;}',
      'button,input,textarea{box-sizing:border-box;font:inherit;color:inherit;background:white;border:1px solid #88ab9f;padding:6px 9px;border-radius:7px;}input,textarea{display:block;width:100%;font-weight:400;}textarea{min-height:120px;resize:vertical;}',
      'label{display:block;font-weight:bold;margin:8px 0;}button{cursor:pointer;}button:enabled:hover{background:#e2f4ec}button:disabled{cursor:default;color:#62756e;background:#edf3f0}button.primary{background:#105c4b;color:white}button.primary:hover{background:#094136}',
      '.tip,.feedback{font-size:14px;margin:9px 0;overflow-wrap:anywhere}.tip{color:#435f56}.feedback,.mail-warning{color:#813f12}.feedback:empty{display:none}.groups button{font-size:13px;padding:4px 8px;}*:focus-visible{outline:3px solid #b06709;outline-offset:2px;}',
      '.mail-summary{margin:12px 0;padding:10px 12px;border-radius:9px;background:#f1f7f4}.mail-summary ul{margin:4px 0 0;padding:0;list-style:none;font-size:14px;overflow-wrap:anywhere}',
      '.mail-summary li{display:flex;gap:7px}.mail-summary li::before{content:"•";color:#52786b}.mail-summary.confirmed li::before{content:"✓";color:#10674e;font-weight:bold}.feedback.success{color:#10674e}',
      '.mail-more{border-top:1px solid #cfdfd9;margin-top:12px}.mail-more summary{padding:10px 0;cursor:pointer;font-weight:bold}.mail-picks{min-width:0;border:1px solid #cfdfd9;border-radius:8px;margin:0 0 10px;overflow-wrap:anywhere}.mail-picks label{font-size:14px;font-weight:400}'
    ].join(''));
    const dialog=add(shadow,'dialog','mail');
    dialog.setAttribute('aria-label','轉寄草稿與日曆');
    const header=add(dialog,'header');
    add(header,'strong','', '轉寄草稿與日曆');
    const exit=add(header,'button','close','關閉');
    let disposed=false,counted=false;
    const visible=()=>!disposed && container.isConnected && dialog.open;
    function destroy() {
      if(disposed)return;
      disposed=true;
      source.mail?.discardDraft?.();
      source.release?.();
      root.removeEventListener('pagehide',destroy);
      if (dialog.open) dialog.close?.();
      dialog.remove();container.remove();
      if(trigger.isConnected) trigger.focus({preventScroll:true});
    }
    const status=doc.createElement('p');
    status.setAttribute('role','status');
    status.className='feedback';
    let warning,verifiedFiles=false;
    const say=(s,success=false)=>{
      if(warning)warning.hidden=verifiedFiles || /另有網站|外站附件|附件清單|缺件/.test(s);
      status.textContent=s;
      status.classList.toggle('success',success);
    };
    function button(where,cls,label,fn) {
      const action=add(where,'button',cls,label);
      action.addEventListener('click',e=>{
        if(!e.isTrusted || action.disabled || !visible() || !action.isConnected || doc.hidden)return;
        if (!source.current()) {say('原函、文號或草稿已變更。請關閉後重讀，未開啟外部頁面。');return;}
        return fn();
      });
      return action;
    }
    function field(caption,cls,value,long=false) {
      const el=add(add(dialog,'label','',caption),long?'textarea':'input',cls);
      if(long)el.rows=7;
      el.autocomplete='off';el.spellcheck=false;el.value=value;return el;
    }
    add(dialog,'div','tip','開啟 Gmail 或日曆會將對應內容交給 Google。請在該頁自行寄出或儲存。');
    const to=field('收件人（可留空）','recipient','');
    const groups=add(dialog,'div','groups');
    for (const group of root.GW_EMAIL_GROUPS || []) {
      button(groups,'group','＋ '+group.name,()=>{
        const value=recipients(to.value+','+group.to);
        if(value===null)return say('群組或收件人地址格式不正確，請先修正。');
        to.value=value;
        say('已合併收件人並移除重複地址。');
      });
    }
    const subject=field('信件主旨','subject',draft.subject);
    const body=field('信件內容','body',draft.plainBody,true);
    const eventTip=add(dialog,'p','tip');
    function event() {
      const g=letter(subject.value.trim(),body.value.trim());
      const cal=root.GW_NOTICE.calendar(g);
      eventTip.textContent=cal?'行程　'+cal.dateLabel+(cal.location?'　'+cal.location:'')+'。請核對起訖時間。':'沒有可確定的活動日期，請核對活動時間與地點。';
      return cal;
    }
    let runGmail,submitted=false;
    const originalDraft=JSON.stringify([to.value,subject.value,body.value]);
    const main=doc.createElement('div');
    main.className='tools mail-main';
    const more=doc.createElement('details');
    more.className='mail-more';
    add(more,'summary','','更多功能');
    const actions=add(more,'div','tools');
    if(source.mail?.choices.length){
      const mail=source.mail;
      const local=!mail.gmail;
      const reuse=local && (typeof mail.reuseDraft==='function' || !!mail.reuseForwardOnly);
      if(mail.missing)warning=add(dialog,'p','mail-warning','原函另列附件或網站下載，仍需核對。');
      if(mail.gmail){
        const summary=add(dialog,'section','mail-summary');
        const caption=add(summary,'strong');
        const attachments=add(summary,'ul');
        const planned=[...mail.choices.map(item=>item.name),...(mail.externalNames||[])];
        planned.splice(1,0,'簽辦歷程表.pdf');
        const showFiles=(verified=null)=>{
          summary.classList.toggle('confirmed',!!verified);
          caption.textContent=verified?'Gmail 草稿附件':'隨信附件（自動存檔並建立 Gmail 草稿）';
          attachments.replaceChildren();
          for(const name of verified||planned)add(attachments,'li','',name);
          verifiedFiles=!!verified;
          if(warning)warning.hidden=verifiedFiles;
        };
        showFiles();
        mail.plannedNames?.then(names=>{
          if(names && !verifiedFiles && summary.isConnected){
            planned.splice(0,planned.length,...names);
            showFiles();
          }
        });
        const send=button(main,'primary mail-gmail','寄信',()=>runGmail());
        send.title='核對同案檔案和最新歷程，只補缺件，開啟學校 Gmail 草稿';
        const gmailCurrent=()=>source.gmailCurrent ? !doc.hidden && source.gmailCurrent() : source.current();
        runGmail=async(decided=false)=>{
          if(saving || receiving || !visible() || !gmailCurrent())return {ok:false,code:'busy'};
          const stamp=()=>JSON.stringify([to.value,subject.value,body.value]);
          const start=stamp(),message={to:recipients(to.value),title:subject.value.trim(),text:body.value.trim()};
          const report=()=>visible() && stamp()===start && (source.gmailCurrent||source.reportCurrent||source.current)();
          const current=()=>report() && gmailCurrent();
          if(message.to===null || !message.title || !message.text)return say('請確認信件主旨、內容和收件人格式。');
          showFiles();
          send.disabled=saving=true;
          refreshFiles();
          const clearProgress=root.GW_NOTICE.showProgress?.(main,'gmail');
          main.querySelector('.gw-transfer-progress')?.scrollIntoView?.({block:'nearest'});
          try{
            const result=await mail.gmail(message,current,report,say,decided);
            if(result.ok){
              submitted=true;
              if(Array.isArray(result.fileNames) && result.fileNames.length===result.count)showFiles(result.fileNames);
              if(result.reveal){showFolder=result.reveal;folder.hidden=false;}
              const note=result.historyMode==='reused'?'已沿用核對相符的歷程。':result.historyMode==='memory'?'最新歷程僅附信，未另存。':'';
              const warn=result.opinionWarning===true;
              say('已建立 Gmail 草稿，附上 '+result.count+' 份檔案，尚未寄出。若未切換，請到 Gmail「草稿」查看。'+note+
                (warn?'簽核意見有差異，寄出前請核對歷程 PDF。'+(result.detail||''):''),!warn);
              return {ok:true,count:result.count,reused:result.reused,added:result.added,
                ...(warn?{opinionWarning:true}:{}),
                ...(result.historyMode?{historyMode:result.historyMode}:{})};
            }
            say(result.message);
            return {ok:false,code:result.code||'changed'};
          }
          catch{say('無法完成檔案核對，請檢查資料夾及 Gmail 草稿，未寄出。');return {ok:false,code:'connection'};}
          finally{clearProgress?.();send.disabled=saving=false;refreshFiles();}
        };
      }
      // 中和高中 Gmail 版只建立一份附件清單。沒有 Gmail 介面的本機版才提供選檔。
      const group=local && add(more,'fieldset','mail-picks');
      if(group)add(group,'legend','','本機存檔');
      const boxes=!local?[]:mail.choices.map(item=>{
        const label=add(group,'label');
        const box=add(label,'input','mail-choice');
        box.type='checkbox';
        box.style.cssText='display:inline;width:auto;margin-right:7px';
        box.disabled=!reuse && item.disabled;
        box.checked=!item.pdf && (reuse || !item.disabled);
        label.append(item.name+(item.pdf?'（原函，核准通知必附）':'')+(reuse?'（本次已存）':item.disabled?'（已要求下載或需從原頁核對）':''));
        if(item.external)label.title='已核對本次下載的外站 PDF，未補附到公文。';
        return box;
      });
      const ready=()=>boxes.flatMap((b,i)=>b.checked && !mail.choices[i].disabled?[i]:[]);
      let saving=false,showFolder,historySaved=false;
      const row=local && add(group,'div','tools');
      const action=local && button(row,'mail-save','存所選附件',()=>saveSelection(false));
      const approval=local && mail.history && button(row,'mail-approval','存原函與勾選附件，開簽辦歷程表',()=>saveSelection(true));
      const historyOnly=mail.history && button(actions,'mail-history-only','只存簽辦歷程',()=>saveSelection(true,false,true));
      const drafts=local && add(group,'div','tools');
      const forwardFile=local && mail.forwardDraft && button(drafts,'mail-forward','存一般轉寄草稿',()=>saveSelection(false,true));
      const draftFile=local && mail.saveDraft && button(drafts,'mail-eml','存核准通知草稿',()=>saveSelection(true,true));
      if(forwardFile || draftFile)add(group,'p','tip',[
        forwardFile?'一般轉寄只附勾選的檔案。':'',
        draftFile?'核准通知另附原函與完整歷程。':'',
        '附件合計上限 16 MiB，僅存本機。'
      ].join(''));
      if(reuse){
        action.hidden=true;
        if(approval)approval.hidden=!mail.reuseForwardOnly;
        add(group,'p','tip',mail.reuseForwardOnly?'已存的原函與附件可在三分鐘內直接轉寄為本機草稿。完整歷程尚未核對，無法製作核准通知。':
          '沿用剛才存檔的原函和完整歷程，附件可取消勾選。三分鐘內可存本機 .eml 草稿，不會重抓檔案或寄出。');
      }
      const folder=button(main,'mail-folder','開啟資料夾',async()=>{
        try{
          if((await showFolder?.())?.ok)return;
        }catch{}
        say('無法定位這次下載，請查看 Chrome 下載紀錄。');
      });
      folder.hidden=true;
      // 優先直接接收 Crystal 本次回傳的 PDF。選檔保留給舊版或匯出失敗的備援。
      const report=add(more,'div','history-pdf');
      report.style.cssText='margin-top:10px;padding:10px;border:1px dashed #609485;border-radius:8px';
      report.hidden=true;
      const instruction=add(report,'div','tip','匯出 PDF「所有頁面」後，把本次檔案拖到這裡，核對後自動存入本案。');
      const pick=add(report,'input','history-file');
      pick.type='file';pick.accept='.pdf,application/pdf';
      pick.setAttribute('aria-label','選擇本次簽辦歷程 PDF，核對後另存');
      const details=add(report,'div','tip');
      details.setAttribute('role','status');
      const pages=add(report,'div','history-pages');
      let receiving=false,locked=false,prepared=null,reserved=null;
      // 歷程一旦核對即鎖住報表匯出，仍可用同批完整檔案撰寫通知。
      const stored=()=>boxes.flatMap((b,i)=>i && b.checked && reserved?.has(i)?[i]:[]);
      function restoreSelection(){
        boxes.forEach((b,i)=>{
          b.disabled=saving || receiving || (reserved ? (i===0 ? locked : !reserved.has(i)) : locked || (!reuse && mail.choices[i].disabled));
        });
      }
      function allowDraft(){
        prepared=mail.completedSelection?.();
        if(!prepared)return;
        if(!reserved)reserved=new Set(prepared.indexes);
        boxes[0].checked=true;
        restoreSelection();
        action.hidden=true;
        if(approval)approval.hidden=true;
        if(draftFile)draftFile.textContent='沿用已存檔案，存核准通知草稿';
        add(group,'p','tip','原函和完整歷程已核對。可取消勾選來文附件，三分鐘內可直接存核准通知草稿。');
      }
      const resetReport=()=>{
        report.hidden=true;
        instruction.textContent='匯出 PDF「所有頁面」後，把本次檔案拖到這裡，核對後自動存入本案。';
        pick.value='';
        pick.hidden=false;
        locked=pick.disabled=false;
        pages.replaceChildren();
        details.textContent='';
      };
      async function receive(files){
        if(locked || receiving || saving || report.hidden || !visible() || !source.current())return;
        if(files.length!==1){details.textContent='請只選一份本案的歷程 PDF。';return;}
        receiving=pick.disabled=true;
        refreshFiles();
        const current=()=>visible() && source.current() && !report.hidden;
        try{
          details.textContent='正在本機核對文號、主旨、頁碼及意見…';
          const result=await mail.checkHistory(files[0],current);
          if(!current()){details.textContent='案件或核對時效已變更，請檢查下載紀錄。';return;}
          if(!result?.ok){details.textContent=result?.message||'未能核對本案。';return;}
          await displayReport(result,current);
          if(local)allowDraft();
          else historySaved=true;
        }catch{details.textContent='歷程核對中斷，請先查看下載紀錄。';}
        finally{
          receiving=false;
          pick.disabled=locked;
          restoreSelection();
          pick.value='';
          refreshFiles();
        }
      }
      async function displayReport(result,current){
          locked=pick.disabled=true;
          showFolder=result.reveal;
          folder.hidden=false;
          details.textContent='已存入本案資料夾。'+result.pages+' 頁、'+result.rows+' 筆歷程，原頁可見意見已比對 '+result.matched+
            ' 筆。'+(result.flowMatched?'簽核流程已核對 '+result.flowMatched+' 筆，包含無意見關卡。':'')+
            result.bytes+' 位元組。SHA-256 '+result.sha;
          say('尚未附入信箱或寄出。請核對完整歷程、原函和必要的來文附件。');
          instruction.textContent='正在顯示所有頁面…';
          let ok=false;
          try{ok=await result.render(pages,current);}catch{}
          instruction.textContent=ok?'已顯示全部頁面，可查看文字是否截斷或被遮住。':
            '無法完整顯示預覽，請從資料夾開啟已存的 PDF，逐頁核對。';
      }
      pick.addEventListener('change',e=>{if(e.isTrusted)return receive([...pick.files]);});
      for(const type of ['dragover','drop'])report.addEventListener(type,e=>{
        e.preventDefault();e.stopPropagation();
        if(e.isTrusted && type==='drop')return receive([...e.dataTransfer.files]);
      });
      function refreshFiles(){
        if(action)action.disabled=saving||receiving||!ready().length;
        if(draftFile)draftFile.disabled=saving||receiving||(locked&&!prepared);
        if(forwardFile){
          forwardFile.disabled=saving||receiving||locked;
          const count=boxes.filter(b=>b.checked).length;
          forwardFile.textContent=count?'存一般轉寄草稿（附 '+count+' 件）':'存一般轉寄草稿（無附檔）';
        }
        if(historyOnly){
          historyOnly.hidden=historySaved || !!reuse || !!reserved || (local && !!mail.choices[0].disabled);
          historyOnly.disabled=saving||receiving||locked;
        }
        if(approval){
          approval.disabled=(reuse&&!mail.reuseForwardOnly)||saving||receiving||locked;
          const extra=ready().some(i=>!mail.choices[i].pdf);
          approval.textContent=mail.choices[0].disabled?
            (extra?'存勾選附件與完整歷程':'自動儲存簽辦歷程表'):
            (extra?'存原函、勾選附件與完整歷程':'存原函與完整歷程');
        }
      }
      async function saveSelection(withHistory,compose=false,onlyHistory=false){
        if(saving || receiving)return;
        if(onlyHistory && (historySaved || locked || reserved || reuse || !withHistory || compose || (local && mail.choices[0].disabled)))return;
        const snapshot=()=>JSON.stringify([to.value,subject.value,body.value]);
        const start=snapshot(),message={to:recipients(to.value),title:subject.value.trim(),text:body.value.trim()};
        let fromForward=false;
        if(compose){
          if(message.to===null || !message.title || !message.text || /[\r\n]/.test(message.title))
            return say('請檢查收件人、主旨和內文，尚未開始取檔。');
          if(withHistory && prepared){
            const indexes=stored(),receipt=prepared;
            const valid=()=>visible() && source.current() && snapshot()===start && prepared===receipt &&
              stored().join(',')===indexes.join(',');
            saving=true;
            refreshFiles();
            restoreSelection();
            try{
              const result=await receipt.write(message,indexes,valid);
              if(!result?.ok || !valid())return say(result?.message || '草稿結果待查，請核對本案資料夾。未寄出。');
              showFolder=result.reveal;
              folder.hidden=!showFolder;
              prepared=reserved=null;
              draftFile.textContent='核准通知草稿已儲存';
              return say('已沿用原函與完整歷程，已附 '+result.count+' 件。未上傳或寄出。');
            }catch{return say('請核對本案資料夾，尚未寄出。');}
            finally{saving=false;restoreSelection();refreshFiles();}
          }
          if(withHistory && reserved && !report.hidden)
            return say('尚未核對完整歷程。請補入正確報表或按「自動儲存簽辦歷程表」重新取檔，未建立草稿。');
          if(withHistory && mail.reuseForwardOnly)return say('尚未取得完整簽辦歷程，未製作核准通知。可存一般轉寄草稿。');
          if(reuse || !withHistory){
            if(locked)return;
            const selected=()=>boxes.flatMap((b,i)=>(i || !withHistory) && b.checked?[i]:[]);
            const indexes=selected();
            const valid=()=>visible() && source.current() && snapshot()===start && selected().join(',')===indexes.join(',');
            saving=true;
            refreshFiles();
            boxes.forEach(b=>b.disabled=true);
            try{
              if(!withHistory)say('正在本機整理一般轉寄草稿…');
              const made=withHistory?await mail.reuseDraft(message,indexes,valid):await mail.forwardDraft(message,indexes,valid);
              if(!made?.ok || !valid())return say(made?.message||'草稿結果待查，請核對本案資料夾。未寄出。');
              locked=withHistory;
              showFolder=made.reveal;
              folder.hidden=!showFolder;
              if(!withHistory)return say('一般轉寄草稿已存入本案資料夾，附 '+made.count+' 件，不含簽辦歷程。未上傳或寄出。');
              return say('已沿用本次原函與完整歷程，核准通知草稿共附 '+made.count+' 件。未上傳或寄出。');
            }catch{return say('草稿儲存結果待查，請檢查本案資料夾。未寄出。');}
            finally{
              saving=false;
              restoreSelection();
              if(!reuse && !reserved)boxes.forEach(b=>{if(b.disabled)b.checked=false;});
              refreshFiles();
            }
          }
          if(!mail.missing && mail.choices[0].disabled)fromForward=!!mail.prepareApproval?.(reserved?stored():ready());
          if(mail.missing || (!fromForward && mail.choices.some(c=>c.disabled)))
            return say('有外站附件、缺件或先前已取檔，無法從本次下載備齊草稿，請核對原函與本案資料夾。');
        }
        if(withHistory)resetReport();
        if(withHistory && !onlyHistory && !mail.choices[0].disabled)boxes[0].checked=true;
        const indexes=onlyHistory?[]:reserved?stored():ready();
        if(!indexes.length && !withHistory)return;
        saving=true;
        refreshFiles();
        for(const b of boxes)b.disabled=true;
        const current=()=>visible() && source.current();
        try{
          let saved=reserved?'沿用已存的原函及勾選附件。':fromForward?'沿用剛才一般轉寄的原函及勾選附件。':'';
          if(!fromForward && !reserved && indexes.length){
            say('正在儲存 '+indexes.length+' 件，請保持原函開啟。');
            folder.hidden=true;
            const valid=()=>current() && ready().join(',')===indexes.join(',');
            const retain=!compose && mail.saveSelection && (withHistory || indexes.length===boxes.length);
            const result=retain?await mail.saveSelection(indexes,valid):await mail.save(indexes,valid,compose);
            if(!valid())return say('案件或檔案選擇已變更，請核對下載紀錄。');
            if(!result?.ok || result.received!==indexes.length)
              return say('下載結果不完整，請查看 Chrome 下載紀錄及本案資料夾。未寄出。');
            showFolder=result.reveal;
            folder.hidden=!showFolder;
            saved='已存 '+result.received+' 件至本案資料夾。';
            if(result.reserved){
              reserved=new Set(indexes.filter(i=>i>0));
              action.hidden=true;
            }
            for(const i of indexes){boxes[i].checked=!!reserved;mail.choices[i].disabled=true;}
          }
          if(!withHistory)return say(saved+'請拖進寫信視窗。未附入信箱或寄出。');
          say(saved+'正在匯出歷程 PDF 所有頁面，並核對原頁意見。');
          const reportCurrent=()=>visible() && (source.reportCurrent||source.current)();
          const requested=await mail.history(current,reportCurrent,null,true);
          if(!visible())return;
          if(requested?.ok){
            report.hidden=false;
            pick.hidden=true;
            if(compose){
              const currentDraft=()=>reportCurrent() && snapshot()===start &&
                (!fromForward || (reserved?stored():ready()).join(',')===indexes.join(','));
              const made=await mail.saveDraft(message,currentDraft);
              await displayReport(requested,reportCurrent);
              if(!made?.ok)return say(saved+'已存歷程 PDF。'+(made?.message||'草稿未完成。'));
              showFolder=made.reveal;
              say('本機核准通知草稿已存入本案資料夾，已附 '+made.count+' 件，包含原函及完整歷程。未上傳或寄出。');
              return;
            }
            await displayReport(requested,reportCurrent);
            if(onlyHistory){
              locked=pick.disabled=false;
              historySaved=true;
            }else allowDraft();
            say(saved+'歷程 PDF 已自動核對並存入同案資料夾。未寄出。');
            return;
          }
          if(requested?.ok===false){
            report.hidden=false;
            details.textContent=requested.message;
            say(saved+requested.message+' 尚未取得歷程 PDF 或寄出。');
            return;
          }
          // Crystal 可能立即取得焦點。此時原頁雖在背景，仍須留下取檔入口，回來選檔時重新核對本案。
          if(requested && mail.checkHistory && visible())report.hidden=false;
          if(visible())say(saved+(requested?'已要求開啟報表，請核對受文頁、文號和全部意見，匯出 PDF 所有頁面。':
            '未能自動開啟報表，請在公文頁選「列印 → 簽辦歷程表」。')+'尚未取得歷程 PDF 或寄出。');
        }catch{say('下載中斷，請先核對下載紀錄。未寄出。');}
        finally{
          if(compose){mail.discardDraft?.();reserved=null;}
          saving=false;
          restoreSelection();
          refreshFiles();
        }
      }
      refreshFiles();
      for(const b of boxes)b.addEventListener('change',refreshFiles);
    }
    let externalSerial=0;
    async function copy(text,rich='') {
      if (!text.trim()) return say('請填寫要複製的內容。');
      const board=root.navigator.clipboard;
      try {
        if(rich && root.ClipboardItem && board?.write) {
          try {
            const item=new root.ClipboardItem({'text/plain':new root.Blob([text],{type:'text/plain'}),
              'text/html':new root.Blob([rich],{type:'text/html'})});
            await board.write([item]);
            return true;
          } catch { /* 純文字備援 */ }
        }
        if(!visible()||!source.current())return false;
        await board.writeText(text);
        return true;
      } catch { say('未能複製，請選取文字自行複製。');return false; }
    }
    button(actions,'copy','複製內文',async()=>{
      if(await copy(body.value,body.value===draft.plainBody?draft.htmlBody:'')){
        say('信件內容已複製。');
        if (!counted) {counted=true;root.GW_NTPC_STATS?.record('email');}
      }
    });
    button(actions,'copy-html','複製無障礙 HTML',async()=>{
      const lines=letter(subject.value,body.value);
      const html=body.value===draft.plainBody && subject.value===draft.subject?draft.a11yHtml:
        P.buildHtml(lines,[],{includeSubject:true});
      if (P.checkA11y(html).length)return say('請先檢查內文的連結和段落。');
      if(await copy(html)) say('已複製無障礙 HTML。');
    });
    if(source.docNo)button(actions,'copy-number','複製文號與主旨',async()=>{
      if(await copy(source.docNo+'｜'+source.subject))say('已複製文號與原主旨，請留在校內使用。');
    });
    if(source.files)button(actions,'files','查看原函與附件',()=>{destroy();source.files();});
    function external(kind) {
      const title=subject.value.trim(),text=body.value.trim();
      const safe=root.GW_NOTICE.prepare({title,body:text,code:'155',mode:'html'});
      if(!safe.ok)return say(safe.message);
      let url,long=false;
      const serial=++externalSerial;
      if(kind==='calendar') {
        const cal=event();
        if(!cal)return say('請確認活動日期。');
        const dest=new URL(cal.url);
        if(dest.origin!=='https://calendar.google.com'||dest.pathname!=='/calendar/render')return;
        dest.searchParams.delete('details');
        url=dest.href;
      } else {
        const addresses=recipients(to.value);
        if(addresses===null)return say('收件人地址不正確，請用逗號分隔。');
        const enc=encodeURIComponent, dest=kind==='gmail'?
          'https://mail.google.com/mail/?view=cm&fs=1&to='+enc(addresses)+'&su=':
          'mailto:'+addresses.split(', ').map(enc).join(',')+'?subject=';
        url=dest+enc(title)+'&body='+enc(text);
        const limit=kind==='gmail'?7000:1900;
        if(url.length>limit) {
          url=dest+enc(title);
          if(url.length>limit)return say('收件人或主旨過長，請縮短後再開啟寫信頁。');
          long=true;
          say('內文較長，已要求複製完整內文。未自動寄出。');
        } else say('已要求開啟寫信頁，請核對附件及內容。未自動寄出。');
      }
      if(!visible() || !source.current())return;
      try {
        // 沿用原版寫信時複製完整內文。複製與開窗都在同一次使用者操作內啟動。
        const copied=kind!=='calendar' && root.navigator.clipboard &&
          copy(text,body.value===draft.plainBody && subject.value===draft.subject?draft.htmlBody:'');
        root.open(url,'_blank','noopener,noreferrer');
        if(kind==='calendar')say('已要求開啟日曆預填頁，尚未儲存。');
        else if(copied)return copied.then(ok=>{
          if(serial!==externalSerial||!visible()||!source.current()||text!==body.value.trim())return;
          if(ok){
            if(!counted){counted=true;root.GW_NTPC_STATS?.record('email');}
            say(long?'完整內文已複製，請貼到寫信頁。尚未附檔或寄出。':'已要求預填寫信頁，完整內文已複製。尚未附檔或寄出。');
          }else if(long)say('內文較長，請自行複製完整內文到寫信頁。尚未附檔或寄出。');
        });
        else if(long)say('信件內文較長，請自行複製到寫信頁。尚未附檔或寄出。');
      } catch {say('瀏覽器未能開啟頁面，請檢查彈出視窗設定。');}
    }
    const cal=button(main,'calendar','加入日曆',()=>external('calendar'));
    cal.title='開啟 Google 日曆預填頁';
    const refresh=()=>{cal.disabled=!event();say('');};
    for(const el of [subject,body])el.addEventListener('input',refresh);
    refresh();
    if(!source.mail?.gmail && source.textOnly!==false){
      add(more,'strong','section-title','只帶入文字（不附檔）');
      const plain=add(more,'div','tools');
      button(plain,'mailto','預設信箱',()=>external('mailto')).title='開啟寫信頁並複製完整內文，不會附檔或寄出';
      button(plain,'gmail','Gmail 純文字',()=>external('gmail')).title='開啟 Gmail 並複製完整內文，不會附檔或寄出';
    }
    dialog.append(main,status,more);
    exit.addEventListener('click',destroy);
    dialog.addEventListener('cancel',e=>{e.preventDefault();destroy();});
    dialog.addEventListener('keydown',e=>{
      e.stopPropagation();
      if(e.key==='Escape'){e.preventDefault();destroy();}
    });
    for(const type of ['click','pointerdown','input','change'])dialog.addEventListener(type,e=>e.stopPropagation());
    root.addEventListener('pagehide',destroy,{once:true});
    if(dialog.showModal)dialog.showModal();else dialog.open=true;
    exit.focus();
    // 未編輯的同案面板可直接接續。既有收件人或使用者修改不會被自動上傳。
    const unedited=()=>originalDraft===JSON.stringify([to.value,subject.value,body.value]);
    const pristine=()=>!submitted && unedited();
    return {visible,destroy,pristine,completed:()=>submitted && unedited(),startGmail:async(decided=false)=>{
      if(!runGmail || !pristine() || !(source.gmailCurrent||source.current)())return {ok:false,code:'existing'};
      return await runGmail(decided)||{ok:false,code:'changed'};
    }};
  }
  root.GW_NTPC_NOTIFY=Object.freeze({open});
})(globalThis);
