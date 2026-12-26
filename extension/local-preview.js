// 獨立頁面。只載入套件內的 PDF.js，無儲存、跨頁訊息或外部導航。
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const P = globalThis.GongwenParser;
  const say = (id, text, warning = false) => {
    $(id).textContent = text;
    $(id).classList.toggle('warn', warning);
  };
  let revision = 0, sample = null, started = 0, edited = false, fileRevision = 0;
  const clearOutput = () => {
    for (const id of ['render','result','code']) $(id).hidden = true;
    for (const id of ['render','result','raw','status']) $(id).textContent = '';
    $('code').open = false;
  };
  function clear() {
    revision++;
    fileRevision++;
    edited = false;
    sample = null;
    resetSimulation();
    document.body.classList.remove('editor-normal');
    $('letter').hidden = $('practice').hidden = true;
    $('practiceFill').disabled = false;
    const old = $('flow-opinion-input');
    old.replaceWith(old.cloneNode(false));
    $('file').value = $('title').value = $('body').value = '';
    for (const id of ['subject','original','practiceStatus']) $(id).textContent = '';
    clearOutput();
    say('source','尚未選擇檔案');
  }
  function showText(text) {
    $('result').textContent = text;
    $('result').hidden = false;
  }
  async function output(kind) {
    clearOutput();
    const token = ++revision;
    const title = $('title').value.trim(), body = $('body').value.trim();
    try {
      const data = GW_NOTICE.prepare({title, body, code:'155', mode:'html'});
      if (!data.ok) { say('status',data.message,true); return; }
      const lines = body.split(/\n+/).map(s=>s.trim()).filter(Boolean).map(text=>({text,level:P.markerLevel(text)}));
      const g = {subject:title, sectionOrder:['主旨','說明'], paragraphs:{說明:lines}, links:[]};
      if (kind === 'preview') {
        const template = document.createElement('template');
        template.innerHTML = data.html;
        // 只渲染解析器產生的文字排版，移除連結的導向能力。
        for (const node of template.content.querySelectorAll('*')) {
          if (!/^(P|STRONG|EM|BR|A|SPAN|OL|UL|LI|H[2-6]|DIV|B)$/.test(node.tagName)) throw Error();
          for (const attr of [...node.attributes]) {
            if (!['type','role','start','aria-label','lang'].includes(attr.name)) node.removeAttribute(attr.name);
          }
        }
        $('render').replaceChildren(template.content);
        $('raw').textContent = data.html;
        $('render').hidden = $('code').hidden = false;
        say('status','已通過內建格式檢查。請核對清單層級及連結文字。預覽中的連結不會開啟。');
      } else if (kind === 'text' || kind === 'html') {
        const value = kind === 'text' ? body : data.html;
        try {
          await navigator.clipboard.writeText(value);
          if (token === revision) say('status',kind === 'text' ? '已複製內文。' : '已複製無障礙 HTML。');
        } catch {
          if (token !== revision) return;
          showText(value);
          say('status','瀏覽器未允許寫入剪貼簿，請選取下方文字手動複製。',true);
        }
      } else if (kind === 'email') {
        const draft = P.buildEmailDraft(g);
        showText(draft.subject + '\n\n' + draft.plainBody);
        say('status','這是本機草稿，尚未建立郵件或寄出。');
      } else if (kind === 'calendar') {
        const cal = GW_NOTICE.calendar(g);
        if (!cal) { say('status','無法辨識活動日期，請核對年月日及起訖時間。',true); return; }
        showText(cal.dateLabel + '\n' + cal.url);
        say('status','尚未建立行程。僅有開始時間時會推估一小時，請核對起訖。自行開啟連結時會將活動資料提供給 Google。');
      }
    } catch { say('status','無法產生預覽，請核對格式及文字。',true); }
  }
  async function open(file) {
    if (edited && ($('title').value || $('body').value) &&
        !confirm('換檔將清除已輸入的公開文字，確定繼續嗎？')) { $('file').value=''; return; }
    clear();
    const token = fileRevision;
    if (file && (!/\.pdf$/i.test(file.name) || !file.size || file.size > 20*1024*1024)) {
      say('source','請選擇 20 MB 以內的 PDF 檔。',true); return;
    }
    say('source','正在本機讀取 PDF…');
    try {
      const bytes = file ? new Uint8Array(await file.arrayBuffer()) : GW_DEMO_PDF();
      if (token !== fileRevision) return;
      if (String.fromCharCode(...bytes.slice(0,5)) !== '%PDF-') throw Error();
      pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.js', location.href).href;
      const pdf = await P.readPdf(pdfjsLib,bytes,{maxPages:30});
      if (token !== fileRevision) return;
      if (pdf.numPages !== pdf.pages.length || pdf.pages.some(page=>!page.items.length)) {
        say('source','超過 30 頁或有頁面讀不到文字。請直接核對原函。',true); return;
      }
      if (/(?:^|\n)(?:本案|本文|本件)?(?:機密|限閱|限制閱覽|密件)(?:[。，\n]|$)|不得公開|密等(?:及解密條件或保密期限)?[：:]?(?:密|機密|一般公務機密|極機密|絕對機密)/.test(P.pdfPlainText(pdf).replace(/[^\S\n]+/g,''))) {
        say('source','偵測到限制公開的標記，已停止預覽。',true); return;
      }
      const g = P.parseGongwen(pdf);
      const body = (g.paragraphs['說明'] || []).map(p=>p.text).join('\n');
      if (!g.subject || !body) { say('source','未完整辨識主旨與說明，請回原函核對。',true); return; }
      $('subject').textContent = g.subject;
      $('original').textContent = body;
      $('letter').hidden = false;
      say('source',(file ? '本機原函' : '虛構示範') + ' · 已解析 ' + pdf.numPages + ' 頁，請與原件逐段核對。');
      if (!file && g.docNo === '1159900001') {
        sample = { docNo:g.docNo, subject:g.subject, body };
        started = Date.now();
        document.body.classList.add('editor-normal');
        $('practice').hidden = false;
        if (!edited) {
          $('title').value = g.subject;
          $('body').value = body;
          await output('preview');
        }
      }
    } catch {
      if (token === fileRevision) say('source','讀取失敗。請確認為可擷取文字、未加密的原函 PDF。',true);
    }
  }
  $('practiceFill').addEventListener('click',async e=>{
    if (!e.isTrusted || !sample || $('practiceFill').disabled) return;
    const token = fileRevision, button = $('practiceFill');
    button.disabled = true;
    const api = globalThis.GW_SPEED_OPINION;
    const check = api.inspect(document);
    if (!check.ok) { say('practiceStatus',check.message,true); return; }
    const result = await api.fill(document,check,'示範擬辦\n擬轉知相關教師參閱。',()=>{
      const age = Date.now()-started;
      return token === fileRevision && sample && age >= 0 && age < 180000 && !document.hidden;
    });
    if (token !== fileRevision) return;
    const ok = result.ok && $('unit-opinion-input').textContent === '示範原稿';
    say('practiceStatus',ok ? '已核對示範意見與換行，示範單位意見未變。' : '練習已停止，請重新載入示範檔。',!ok);
  });

  // 每次只讓流程引擎使用虛構公文與固定範本，不讀取可編輯欄位，也不接入 SPEED 的按鈕。
  const simulations = [
    { id:'simulateReview', text:'擬轉知各領域教師研習資訊，陳請核示。', coUnits:[] },
    { id:'simulateSerial', text:'擬轉知教師參加閱讀研習，會請人事室協助確認公假事宜。',
      coUnits:[{unit:'人事室'}] },
    { id:'simulateParallel', text:'擬請人事室協助確認公假，並請圖書館協助宣傳閱讀研習。',
      coUnits:[{unit:'人事室'}, {unit:'圖書館'}] },
  ];
  const steps = [...$('simulationSteps').children];
  let running = null;
  function progress(count, busy = false) {
    steps.forEach((step, i) => {
      step.classList.toggle('done', i < count);
      step.firstElementChild.textContent = i < count ? '✓' : String(i + 1);
      if (busy && i === count) step.setAttribute('aria-current','step');
      else step.removeAttribute('aria-current');
    });
  }
  function resetSimulation() {
    running = null;
    progress(0);
    for (const item of simulations) {
      $(item.id).disabled = false;
      $(item.id).classList.remove('chosen');
    }
    $('simulationResult').hidden = true;
    $('simulationRoute').textContent = $('simulationText').textContent = '';
    say('simulationStatus','');
  }
  async function simulate(event, item) {
    if (!event.isTrusted || !sample || running || $('practice').hidden || document.hidden) return;
    resetSimulation();
    const source = sample;
    const flow = globalThis.GW_SPEED_FLOW;
    const plan = flow?.plan(item);
    if (!plan) { say('simulationStatus','模擬流程尚未就緒，請重新載入本機預覽頁。',true); return; }
    const task = { docNo:source.docNo, plan, startedAt:started, text:item.text, byUser:true };
    running = task;
    for (const option of simulations) $(option.id).disabled = true;
    $(item.id).classList.add('chosen');
    const current = () => running === task && source === sample && !$('practice').hidden && !document.hidden &&
      $('subject').textContent === source.subject && $('original').textContent === source.body ? source.docNo : '';
    // 動態提示只在本頁顯示。換檔、關頁或清空後，先前的工作不得再更新畫面。
    async function step(index, perform) {
      if (!current()) return false;
      progress(index, true);
      if (window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches)
        await new Promise(resolve => setTimeout(resolve, 180));
      // 驗證後在同一個工作內更新，避免清空後仍有上一輪的畫面寫入。
      return current() ? perform() : false;
    }
    const recipient = plan.targets.length ? plan.targets : [{unit:'教務主任'}];
    const path = '承辦人 → ' + recipient.map(t => t.unit).join('、') + (recipient.length > 1 ? '（同時會辦）' : '');
    const matches = text => $('simulationText').textContent === text;
    say('simulationStatus','正在本機模擬' + plan.method + '…');
    let result;
    try {
      result = await flow.run(task, {
        current, matches,
        fill: () => step(0, () => {
          $('simulationText').textContent = item.text;
          $('simulationRoute').textContent = '示範擬辦';
          $('simulationResult').hidden = false;
          return {ok:true};
        }),
        canSave: () => matches(item.text),
        save: () => step(1, () => ({
          docNo:current(), saved:true, historyMatches:matches(item.text), attachmentsReady:true,
        })),
        route: next => step(2, () => {
          $('simulationRoute').textContent = path;
          return {docNo:current(), action:next.action, method:next.method, speed:'普通件',
            targets:recipient, nextLevel:!next.targets.length, defaultRecipient:!next.targets.length};
        }),
        sameRoute: route => route.targets === recipient && $('simulationRoute').textContent === path,
        send: route => step(3, () => ({docNo:current(), action:route.action, success:matches(item.text)})),
      });
    } finally {
      if (running === task) {
        const done = current() && result?.ok && result.state === 'sent';
        progress(done ? 4 : 0);
        if (!done) $('simulationResult').hidden = true;
        say('simulationStatus',done ? plan.method + '模擬完成。未實際存檔或送出。' :
          '模擬已停止，未存檔或送件。請重新載入示範 PDF，並在三分鐘內練習。',!done);
        running = null;
        for (const option of simulations) $(option.id).disabled = false;
      }
    }
  }
  for (const item of simulations) $(item.id).addEventListener('click', event => simulate(event,item));
  for (const id of ['title','body']) $(id).addEventListener('input',()=>{
    edited = true;
    revision++;
    clearOutput();
  });
  for (const id of ['preview','text','html','email','calendar']) $(id).addEventListener('click',()=>output(id));
  $('file').addEventListener('change',e=>{ const file=e.target.files[0]; if (file) open(file); });
  $('demo').addEventListener('click',()=>open(null));
  $('reset').addEventListener('click',clear);
  window.addEventListener('pagehide',clear);
  clear();
})();
