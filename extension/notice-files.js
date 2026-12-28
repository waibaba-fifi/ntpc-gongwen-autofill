// 新北各校 RPage。只核對本人挑選的 File 及配置單檔欄位，不上傳或提交表單。
(function (root) {
  'use strict';
  // 僅限跨分頁的 Base64 訊息量。本機選檔由各校後台依自己的上限處理。
  const LIMIT = 50_000_000;
  const allowed = /\.(?:pdf|docx?|xlsx?|pptx?|od[tfspg]|rtf|txt|csv|zip|rar|7z|png|jpe?g|gif|webp|bmp)$/i;
  const disguised = /\.(?:di|exe|com|msi|bat|cmd|ps1|scr|js|vbs|hta|html?|svg|lnk|url|docm|xlsm|pptm)(?:\.|$)/i;
  // 原函、簽核檔不作公告附件。一般檔名保留原樣，不從用字或數字推論檔案內容。
  const internal = /(?:^|[_-])(?:原函|原文|來函|來文|擬辦|簽核|簽辦|機密|密件|限閱)(?:[.(_-]|$)|簽核歷程|簽辦歷程|個人意見|內部意見|內部簽辦|不公開/;
  const needsReview = name => /名單|名冊|學號/.test(name.normalize('NFKC').replace(/[\s_()-]/g,''));
  // 核對提示跟著來源 File，公告副本改名或換序後仍用目前序號，不保留原函的附件說明。
  const flagged = new WeakSet();
  function reviewReminder(files,sources) {
    const positions=[];
    files.forEach((file,index)=>{
      const source=sources?.get(file)||file;
      if(needsReview(file.name) || needsReview(source.name))flagged.add(source);
      if(flagged.has(source))positions.push(index+1);
    });
    return positions.length?'附件第 '+positions.join('、')+' 件的名稱含「名單、名冊或學號」，發布前請核對內容能否公開。':'';
  }

  function review(files) {
    const fail = (message) => ({ ok: false, message, warnings: [] });
    if (!Array.isArray(files)) return fail('請重新選擇可公開的附件。');
    if (!files.length) return { ok: true, message: '無附件。', warnings: [] };
    const parser = root.GongwenParser;
    if (!root.File || !parser?.checkAttachmentA11y || !parser.isMainDocName) return fail('附件檢查未就緒，請先停止。');
    const seen = new Set();
    for (const file of files) {
      if (!(file instanceof root.File) || !Number.isSafeInteger(file.size) || file.size <= 0) {
        return fail('附件為空檔或不是有效的檔案，請重新選取。');
      }
      const name = file.name.normalize('NFKC').toLowerCase();
      const compact = name.replace(/\s+/g, '');
      if (name !== name.trim() || name.startsWith('.') || /[\\/:*?"<>|\x00-\x1f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/.test(name) ||
          !allowed.test(file.name) || disguised.test(compact) || /html|script|svg|executable|macroenabled|msdownload/i.test(file.type)) {
        return fail('檔名或格式不適合公告，請選擇文件、圖片或壓縮檔。');
      }
      if (parser.isMainDocName(compact) || internal.test(compact)) {
        return fail('請移除原函、簽核或限閱附件後再試。');
      }
      if (seen.has(name)) return fail('附件檔名重複，請確認內容及檔名。');
      seen.add(name);
    }
    // 檔名只是一層篩檢，仍須由本人逐件核對公開範圍。
    const { summary } = parser.checkAttachmentA11y(files);
    return { ok: true, message: '請逐件核對附件內容是否可公開。', warnings: summary };
  }

  // 依校網附件說明逐檔配對，保留原 Office 檔。僅核對檔名，不能藉改副檔名轉格式。
  function odfWarnings(files) {
    const parts=files.map(({name})=>{
      const stem=name.slice(0,name.lastIndexOf('.')).normalize('NFKC').trim()
        .replace(/\s*\((?:word|excel|ppt|powerpoint|odt|ods|odp)\)$/i,'').trim();
      return {name,stem,ext:name.split('.').pop().toLowerCase()};
    });
    const pairs={doc:'odt',docx:'odt',xls:'ods',xlsx:'ods',ppt:'odp',pptx:'odp'};
    const companions=parts.filter(f=>/^od[tsp]$/.test(f.ext));
    const warnings=[];
    for(const {name,stem,ext} of parts){
      if(!Object.hasOwn(pairs,ext))continue;
      const target=pairs[ext];
      const i=companions.findIndex(f=>f.ext===target && f.stem.toLowerCase()===stem.toLowerCase());
      if(i>=0)companions.splice(i,1);
      else warnings.push('校網要求「'+name+'」一併附上 ODF，未找到同名的「'+stem+'.'+target+'」。');
    }
    return warnings;
  }

  const fullForm = '[id$="_RightList_FullForm"]';
  // sm_ptattach 是頁籤連結，sm_div_ptattach 才是按需載入、切回基本資料仍保留的區塊。
  const prefix = form => form.id.replace(/FullForm$/, '');
  const otherNames = new Set(['small_Pic', 'bigPic_2', 'ptizip', 'ptazip']);
  const invalid = '公告或附件欄已改變，請核對目前新稿及附件，不要重複操作。';
  const addManually = '附件欄不足，請先在附件頁手動增加空欄，再重新核對。';
  const stop = (message) => ({ ok: false, message, verify: () => false });
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

  // 檢查整份新稿的檔案欄，避免漏掉另一區已有的選檔或 ZIP。
  function slots(form) {
    const doc = form.ownerDocument;
    if (!form.isConnected || !form.matches(fullForm) || doc.querySelectorAll(fullForm).length !== 1) return null;
    const blocks = doc.querySelectorAll('#'+prefix(form)+'sm_div_ptattach');
    const block = blocks[0];
    if (blocks.length > 1 || (block && !form.contains(block)) || block?.querySelector('a[download]') ||
        [...form.querySelectorAll('input[type=hidden][name^="pta"]')].some((el) => el.value)) return null;
    const inputs = [...form.querySelectorAll('input[type=file]')];
    if (form.elements && [...form.elements].some((x) => x.type === 'file' && !form.contains(x))) return null;
    const fields = [];
    const others = [];
    for (const input of inputs) {
      if (!input.files || (form.elements && input.form !== form) ||
          input.id !== prefix(form) + input.name || doc.querySelectorAll('#' + input.id).length !== 1) return null;
      if (otherNames.has(input.name)) {
        if (input.files.length || input.value) return null;
        others.push(input);
        continue;
      }
      if (!block?.contains(input) || input.name !== 'ptaFile_' + fields.length ||
          input.multiple || input.matches(':disabled,[webkitdirectory]')) return null;
      fields.push(input);
    }
    return { block, fields, others };
  }

  // 僅限已載入的附件區「上傳更多附件」。不執行 href，不解析或重播站台函式的參數。
  function moreLink(block) {
    if (!block) return null;
    const links = [...block.querySelectorAll('a')].filter((a) => a.textContent.trim() === '上傳更多附件');
    if (links.length !== 1) return null;
    const a = links[0];
    const href = (a.getAttribute('href') || '').trim();
    const handler = (a.getAttribute('onclick') || '').trim();
    if (!/^(?:#|javascript:\s*void\((?:0|null)\);?)?$/i.test(href) || !handler ||
        /submit|addreturn|addcontinue|postback|location|window\.open|fetch|xmlhttprequest|sendbeacon/i.test(handler) ||
        a.matches('[target],[ping],[download],[formaction],#AddReturn,#addContinue') ||
        a.closest('button,label,[inert],[aria-disabled=true]') || a.querySelector('input,button,a')) return null;
    return a;
  }

  // 試填和正式發布共用準備空欄的步驟。這裡不接收檔案，也不提交。
  const preparing = new WeakSet();
  const displayed = el => !!el?.isConnected && el.getClientRects().length > 0 &&
    !el.closest('[hidden],[inert],[aria-hidden=true]') && root.getComputedStyle(el).visibility === 'visible';
  function safeLink(a) {
    return displayed(a) && root.getComputedStyle(a).pointerEvents !== 'none' &&
      !a.matches('[target],[ping],[download],[formaction],[form],[type=submit]') &&
      !a.closest('.commbutton,button,label,[disabled],[aria-disabled=true],.disabled,[role=dialog]') &&
      !a.querySelector('a,input,button,select,textarea') &&
      !/submit|addreturn|addcontinue|postback|location|window\.open|fetch|xmlhttprequest|sendbeacon/i.test(a.getAttribute('onclick') || '') &&
      !a.matches('[href]:not([href=""]):not([href^="#"]):not([href^="javascript:" i])');
  }
  function clickLink(a) {
    const cancelNavigation = event => event.preventDefault();
    a.addEventListener('click', cancelNavigation, true);
    try { a.click(); } finally { a.removeEventListener('click', cancelNavigation, true); }
  }
  async function prepareSlots(form, count, current, preview = false) {
    const fail = (message = invalid) => ({ok:false,message});
    if (!Number.isSafeInteger(count) || count < 0 || typeof current !== 'function' ||
        form?.ownerDocument !== root.document || !form.matches('form'+fullForm) || preparing.has(form)) return fail();
    const doc = form.ownerDocument, url = doc.location.href;
    const controller = new AbortController();
    preparing.add(form);
    try {
      const cancel = () => controller.abort();
      const {signal} = controller;
      for (const type of ['pagehide','beforeunload','hashchange','popstate'])
        root.addEventListener(type,cancel,{signal});
      for (const type of ['pointerdown','keydown','input','change','submit'])
        doc.addEventListener(type,e=>{ if (e.isTrusted) cancel(); },{capture:true,signal});
      const tab = (id,label) => {
        const nodes = doc.querySelectorAll('#'+prefix(form)+'sm_'+id);
        const a = nodes[0];
        return nodes.length===1 && a.matches('a') && form.contains(a) &&
          (a.innerText || a.textContent).replace(/\s/g,'')===label ? a : null;
      };
      const basic = tab('basic','基本資料');
      let files = tab('ptattach','附件');
      // 切換分類時，RPage 可能先顯示內文，稍後才插入附件頁籤。
      if (preview && !files) {
        for (let i=0;i<40 && !files;i++) {
          if (signal.aborted || !current() || doc.location.href!==url) return fail();
          await new Promise(done=>setTimeout(done,75));
          files = tab('ptattach','附件');
        }
        if (!files) return fail('校網附件頁籤尚未載入，檔案已留在待附清單。');
      }
      const onBasic = () => basic.classList.contains('active') && !files.classList.contains('active');
      const onFiles = () => files.classList.contains('active') && !basic.classList.contains('active');
      function read() {
        if (signal.aborted || doc.location.href!==url || current()!==true ||
            !displayed(form) || !basic || !files || basic!==tab('basic','基本資料') ||
            files!==tab('ptattach','附件') ||
            [...doc.querySelectorAll('#signin,#ckCode,input[type=password],[role=dialog]')].some(displayed)) throw Error();
        const s = slots(form);
        if (!s || s.fields.some(el=>el.files.length || el.value)) throw Error();
        return s;
      }
      // 等待 RPage 自行切頁及載入。原本選檔、欄位重排、上一稿或重複加欄都不能沿用。
      const waitFor = async check => {
        for (let i=0;i<40;i++) {
          const s = read();
          if (check(s)) return s;
          await new Promise(done=>setTimeout(done,75));
        }
        return null;
      };
      const unchanged = (before,after) => before.block===after.block &&
        same(before.fields,after.fields) && same(before.others,after.others);
      let state = read();
      if (!onBasic()) return fail();
      if (state.fields.length>=count) return {ok:true};
      if (!safeLink(basic) || !safeLink(files)) return fail(addManually);
      clickLink(files);
      const initial = state;
      state = await waitFor(next=>{
        // 首次開啟可能一併產生 ptazip，既有圖片欄和單檔欄都必須還在。
        const added = next.others.filter(el=>!initial.others.includes(el));
        if (added.some(el=>el.name!=='ptazip') ||
            !same(initial.others,next.others.filter(el=>!added.includes(el))) ||
            (initial.fields.length && (next.block!==initial.block || !same(initial.fields,next.fields)))) throw Error();
        return onFiles() && displayed(next.block) && next.fields.length>0;
      });
      // RPage 若只開了頁籤卻未產生首欄，仍須核對同稿後回到基本資料。
      const loaded = !!state;
      if (!loaded) state = read();
      while (loaded && state.fields.length<count) {
        if (!unchanged(state,read()) || !onFiles() || !displayed(state.block)) return fail();
        if (preview && !moreLink(state.block)) {
          const ready = await waitFor(next=>{
            if (!unchanged(state,next) || !onFiles()) throw Error();
            return moreLink(next.block);
          });
          if (!ready) break;
        }
        const more = moreLink(state.block);
        if (!safeLink(more)) break;
        clickLink(more);
        const next = await waitFor(s=>{
          if (!onFiles() || state.block!==s.block || !same(state.others,s.others) ||
              !same(state.fields,s.fields.slice(0,state.fields.length)) ||
              s.fields.length>state.fields.length+1) throw Error();
          return s.fields.length===state.fields.length+1;
        });
        if (!next) break;
        state = next;
      }
      if (!unchanged(state,read()) || !onFiles() || !safeLink(basic)) return fail();
      clickLink(basic);
      const back = await waitFor(s=>{
        if (!unchanged(state,s)) throw Error();
        return onBasic() && displayed(basic);
      });
      if (!back || !unchanged(state,read()) || !onBasic()) return fail();
      return loaded && state.fields.length>=count ? {ok:true} : fail(addManually);
    } catch {
      return fail();
    } finally {
      controller.abort();
      preparing.delete(form);
    }
  }

  // 只供本人點選正式發布後使用。validate 每次都須重新核對同一份稿件與時效。
  async function attach(form, files, validate) {
    try {
      const result = review(files);
      if (!result.ok) return stop(result.message);
      const selected = files.slice();
      const valid = () => validate() === true && same(selected, files);
      if (!valid()) return stop(invalid);
      let state = slots(form);
      if (!state || state.fields.some((x) => x.files.length || x.value)) return stop(invalid);
      if (selected.length && !state.fields.length) return stop('請先開啟「附件」頁籤，再回到基本資料重新核對。');
      if (selected.length && typeof root.DataTransfer !== 'function') return stop('瀏覽器不支援自動附檔。');

      // 先備齊空欄，再依序放入檔案。加欄失敗時不試按其他按鈕。
      while (state.fields.length < selected.length) {
        const link = moreLink(state.block);
        if (!link) return stop(addManually);
        if (!valid()) return stop(invalid);
        const cancelNavigation = (event) => event.preventDefault();
        link.addEventListener('click', cancelNavigation, true);
        try { link.click(); } finally { link.removeEventListener('click', cancelNavigation, true); }
        await Promise.resolve();
        if (!valid()) return stop(invalid);
        const next = slots(form);
        if (!next || next.block !== state.block || !same(next.others, state.others) ||
            next.fields.length !== state.fields.length + 1 || !same(state.fields, next.fields.slice(0, -1)) ||
            next.fields.some((x) => x.files.length || x.value)) return stop(addManually);
        state = next;
      }

      return stage(form,files,valid);
    } catch {
      return stop(invalid);
    }
  }

  // 校網原生欄位才是附件的準據。只更新本稿上一輪確實放入的 File，
  // 使用者直接在網站換檔時停止，不清掉使用者的附件，也不另觸發上傳事件。
  function stage(form, files, validate, previous=null) {
    try {
      const result=review(files);
      if(!result.ok)return stop(result.message);
      const selected=files.slice();
      const valid=()=>validate()===true && same(selected,files);
      if(!valid() || (previous && !previous.verify()))return stop(invalid);
      const state=slots(form);
      if(!state || (!previous && state.fields.some(x=>x.files.length || x.value)))return stop(invalid);
      if(selected.length>state.fields.length)return stop(addManually);
      const expected=state.fields.map(x=>x.files[0]);
      const check = () => {
        if (!valid()) return false;
        const now = slots(form);
        if (!now || now.block !== state.block || !same(now.others, state.others) || !same(state.fields, now.fields)) return false;
        return now.fields.every((input, i) => {
          if (!expected[i]) return !input.files.length && !input.value;
          const actual = input.files[0];
          return input.files.length === 1 && actual === expected[i] &&
            actual.name === expected[i].name && actual.size === expected[i].size;
        });
      };
      for (const [i, field] of state.fields.entries()) {
        const file=selected[i];
        if(expected[i]===file)continue;
        if (!check()) return stop(invalid);
        if(file){
          const transfer = new root.DataTransfer();
          transfer.items.add(file);
          field.files = transfer.files;
        }else field.value='';
        expected[i]=file;
        if (!check()) return stop(invalid);
      }
      const verify = () => {
        try { return check(); } catch { return false; }
      };
      if (!verify()) return stop(invalid);
      return { ok: true, message: '已核對 ' + selected.length + ' 件附件，尚未提交。', verify };
    } catch {
      return stop(invalid);
    }
  }

  // Chrome 訊息使用 JSON。解碼與放入校網欄位分開，先完整檢查再交付。
  function unpack(packet) {
    const error={files:[],issue:'同案附件未能讀回，請從本機補選，或確認不需附檔後清空待附檔。'};
    try{
      if(!packet?.ok || !Array.isArray(packet.files) ||
          !Number.isSafeInteger(packet.skipped) || packet.skipped<0 || typeof packet.outside!=='boolean')return error;
      let left=LIMIT-1;
      const files=[];
      for(const item of packet.files){
        if(typeof item?.name!=='string' || typeof item.b64!=='string' || item.b64.length>4*Math.ceil(left/3) ||
            !item.b64.length || item.b64.length%4 || Object.keys(item).length!==(item.checkName===true?3:2))return error;
        const raw=root.atob(item.b64);
        if(!raw.length || raw.length>left)return error;
        left-=raw.length;
        const bytes=new Uint8Array(raw.length);
        for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
        const type=/\.pdf$/i.test(item.name)?'application/pdf':'';
        const file=new root.File([bytes],item.name,{type});
        if(item.checkName===true)flagged.add(file);
        files.push(file);
      }
      if(!review(files).ok)return error;
      const issue=[packet.outside?'另有網站下載指示。':'',packet.skipped?'有 '+packet.skipped+' 件未自動帶入。':''].join('');
      return {files,issue:issue?issue+'請補選要公開的附件，或清空後自行決定附檔。':''};
    }catch{return error;}
  }
  root.GW_NOTICE_FILES = { LIMIT, review, attach, prepareSlots, stage, unpack, odfWarnings, needsReview, reviewReminder };
})(globalThis);
