/* 新北版本機設定。校網只讀取分類，不建立公告。 */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const KEY = 'gwConfig';
  const hasChrome = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
  // 不在擴充功能裡（本機預覽）時用 localStorage，方便測試版面
  const store = {
    async get() {
      try {
        if (hasChrome) return (await chrome.storage.local.get(KEY))[KEY] || null;
        return JSON.parse(localStorage.getItem(KEY) || 'null');
      } catch (e) { return null; }
    },
    async set(v) {
      if (hasChrome) return chrome.storage.local.set({ [KEY]: v });
      localStorage.setItem(KEY, JSON.stringify(v));
    },
  };
  let cfg = null; // 畫面上的工作副本
  let dirty = false;
  const ED = globalThis.GW_EDITION || {};
  const DEF = ED.defaults || {};
  const SUGGESTED = ED.suggested;
  function normCoUnits(t) {
    if (t && Array.isArray(t.coUnits)) {
      return t.coUnits.map(x=>({unit:String(x?.unit||'').trim(),parent:String(x?.parent||'').trim(),
        ...(ED.validDuty(x?.duty)?{duty:x.duty.trim()}:{})}));
    }
    const u = String(t && t.coUnit || '').trim();
    const p = String(t && t.coUnitParent || '').trim();
    return u ? [{ unit: u, parent: p }] : [];
  }
  function normTpl(t) {
    const coUnits = normCoUnits(t);
    const first = coUnits.find((x) => x.unit) || { unit: '', parent: '' };
    return {
      label: String(t && t.label || ''),
      text: String(t && t.text || ''),
      level: '',
      coUnits,
      coUnit: first.unit,
      coUnitParent: first.parent,
    };
  }
  function coSummary(t) {
    const list = normCoUnits(t).filter((x) => x.unit);
    if (!list.length) return '';
    // 會辦對象是個人（有所屬單位）時只顯示單位，不顯示個人姓名
    const names = [...new Set(list.map((x) => x.parent || x.unit))];
    return '＋會辦' + names.join('、');
  }
  function normEmailGroups(arr) {
    if (globalThis.GW_NORM_EMAIL_GROUPS) return globalThis.GW_NORM_EMAIL_GROUPS(arr);
    if (!Array.isArray(arr)) return [];
    return arr
      .map((g) => ({ name: String((g && g.name) || '').trim(), to: String((g && g.to) || '').trim() }))
      .filter((g) => g.name || g.to)
      .slice(0, 10);
  }
  function rawEmailGroups(arr) {
    if (!Array.isArray(arr)) return [];
    return arr.map((g) => ({ name: String((g && g.name) || ''), to: String((g && g.to) || '') })).slice(0, 10);
  }
  // 所有本機與匯入的設定都經過相同的版別檢查，不使用舊版獨立記住的校網網址。
  const normalizeCreateUrl = ED.normalizeCreateUrl;
  const invalidUrlMessage = '請填寫 https:// 開頭的學校校網網址（*.ntpc.edu.tw），不要附加登入資訊或查詢參數。';
  const emptyClass = () => ({ cls: '', name: '', caseNo: '' });
  let catalog=[],showAllClasses=false;
  function profileDraft(){
    const {office,title,classes,classRules,baseRules,reviewTemplates}=cfg;
    return {office,title,classes,classRules,baseRules,reviewTemplates};
  }
  function switchProfile(office,title){
    const key=ED.archiveKey({office,title});
    if(key!==ED.archiveKey(cfg)){
      showAllClasses=false;
      // 切換為主任時，承辦範本仍屬於先前選定的組長。切回組長時才替換該組的內建值。
      if(!cfg.draftPreset && presets.some(p=>ED.archiveKey(p)===ED.archiveKey(cfg)))cfg.draftPreset=ED.archiveKey(cfg);
      cfg.profiles.set(ED.archiveKey(cfg),profileDraft());
      cfg.classes=cfg.profiles.get(key)?.classes || [emptyClass()];
      cfg.classRules=cfg.profiles.get(key)?.classRules || [];
      cfg.baseRules=cfg.profiles.get(key)?.baseRules ?? ED.baseRules();
      cfg.reviewTemplates=cfg.profiles.get(key)?.reviewTemplates;
      cfg.profiles.delete(key);
    }
    cfg.office=office;
    cfg.title=title;
  }
  function draftConfig(raw) {
    const safe = ED.sanitizeConfig(raw);
    const contacts=mergeContacts(safe.contacts);
    const templates=safe.templates.map(normTpl);
    // 在設定工作副本中共用有業務名稱的聯絡人，固定對象仍是獨立資料。
    for(const t of templates)t.coUnits=t.coUnits.map(p=>p.duty && p.unit!=='待填會辦人員'
      ? contacts.find(c=>c.duty===p.duty && c.unit===p.unit && c.parent===p.parent)||p : p);
    return {
      version: 1, office: safe.office, title: safe.title, createUrl: safe.createUrl, schoolBoard:safe.schoolBoard,
      saveCopy: safe.saveCopy !== false,
      uiButtons: safe.uiButtons,
      gmailAccount: safe.gmailAccount || '',
      emailGroups: rawEmailGroups(safe.emailGroups),
      contacts,
      classes: safe.classes.length ? safe.classes.map((c) => ({ ...c })) : [emptyClass()],
      classRules:safe.classRules,baseRules:safe.baseRules,
      reviewTemplates:safe.reviewTemplates,
      draftPreset:safe.draftPreset,
      profiles:new Map(safe.classProfiles.map(p=>[ED.archiveKey(p),p])),
      templates,
    };
  }
  function showBoard(){
    const home=normalizeCreateUrl(cfg.createUrl),b=cfg.schoolBoard;
    const host=$('#school-routes'),fallback=$('#school-general');
    host.replaceChildren();
    fallback.replaceChildren();
    const items=home && home===b.home?Object.entries(b.categories):[];
    $('#school-mapping').hidden=!items.length;
    $('#read-school-status').textContent=items.length?'已載入 '+items.length+' 個分類。':'';
    if(!items.length)return;
    function destination(topic,label){
      const select=el('select',{'data-topic':topic,'aria-label':label});
      select.append(el('option',{value:'',text:topic==='general'?'每次自行選擇':'沿用一般公告'}));
      for(const [id,name] of items)select.append(el('option',{value:id,text:name+'（'+id+'）'}));
      select.value=b.routes[topic]||'';
      select.addEventListener('change',()=>{
        if(select.value)b.routes[topic]=select.value;
        else delete b.routes[topic];
        touch();
      });
      return select;
    }
    fallback.append(field('一般公告',destination('general','一般公告'),'主旨未符合規則時使用'));
    b.rules.forEach((rule,i)=>{
      const label='第 '+(i+1)+' 條';
      const name=el('input',{type:'text',value:rule.label,placeholder:'自訂類型','aria-label':label+'公告類型',
        oninput:e=>{rule.label=e.target.value;touch();}});
      const words=el('textarea',{rows:2,placeholder:'例如 講座、培訓','aria-label':label+'公告關鍵字',
        'aria-describedby':'school-rule-help',oninput:e=>{rule.keywords=e.target.value;touch();}});
      words.value=rule.keywords;
      const change=to=>{
        b.rules.splice(i,1);
        if(to===null)delete b.routes[rule.id];
        else b.rules.splice(to,0,rule);
        showBoard();
        touch();
        (host.children[to??Math.min(i,b.rules.length-1)]?.querySelector('input')||$('#add-school-rule')).focus();
      };
      const action=(text,title,to,disabled=false)=>el('button',{type:'button',class:'btn sm'+(to===null?' danger':''),
        text,title,'aria-label':title+label+'公告規則',disabled,onclick:()=>change(to)});
      const actions=el('div',{class:'school-actions'},[
        action('↑','上移',i-1,i===0),action('↓','下移',i+1,i===b.rules.length-1),action('刪除','刪除',null)
      ]);
      const row=el('div',{class:'school-rule'},[
        field((i+1)+'. 類型',name),field('主旨關鍵字',words),
        field('校網分類',destination(rule.id,label+'校網分類')),actions
      ]);
      host.append(row);
    });
  }
  $('#add-school-rule').addEventListener('click',()=>{
    const rules=cfg.schoolBoard.rules;
    let n=1;
    while(rules.some(rule=>rule.id==='custom'+n))n++;
    rules.push({id:'custom'+n,label:'',keywords:''});
    showBoard();touch();
    $('#school-routes .school-rule:last-child input').focus();
  });
  async function readBoard(){
    const home=normalizeCreateUrl(cfg.createUrl),output=$('#read-school-status');
    const button=$('#read-school');
    if(!home){
      output.textContent=invalidUrlMessage;
      $('#create-url').focus();return;
    }
    const draft=cfg;
    const current=()=>draft===cfg && home===normalizeCreateUrl(cfg.createUrl);
    const status=s=>{if(current())output.textContent=s;};
    button.disabled=true;
    try{
      status('正在連接選定的校網…');
      // 必須由本次按鈕直接觸發，只向 Chrome 要求一個完整主機名稱。
      if(!await chrome.permissions.request({origins:[ED.schoolPattern(home)]})){
        status('尚未授權這個校網，原有分類已保留。');return;
      }
      if(!current())return;
      const pages=await chrome.tabs.query({url:home+'*'});
      for(const page of pages){
        if(!current())return;
        if(page.discarded || page.pendingUrl || new URL(page.url).origin+new URL(page.url).pathname!==home)continue;
        const rows=await chrome.scripting.executeScript({
          target:{tabId:page.id,frameIds:[0]},world:'ISOLATED',func:ED.readSchoolCategories,args:[home]
        }).catch(()=>[]);
        if(!current())return;
        const items=rows[0]?.result;
        if(!Array.isArray(items) || !items.length)continue;
        const before=ED.schoolConfig(cfg);
        const categories=Object.fromEntries(items);
        const routes={};
        // 既有分類依代碼保留，改號時只對應唯一同名分類。
        for(const [topic,code] of Object.entries(before.routes)){
          const name=before.categories[code];
          const same=items.filter(([,n])=>n===name);
          if(categories[code]===name)routes[topic]=code;
          else if(same.length===1)routes[topic]=same[0][0];
        }
        if(!Object.keys(before.categories).length){
          for(const [topic,label] of Object.entries(ED.schoolTopics)){
            const match=items.filter(([,n])=>n===label);
            if(match.length===1)routes[topic]=match[0][0];
          }
          if(items.length===1)routes.general=items[0][0];
        }
        cfg.schoolBoard=ED.schoolConfig({createUrl:home,schoolBoard:{home,categories,routes,rules:before.rules}});
        showBoard();touch();
        status('已讀取 '+Object.keys(cfg.schoolBoard.categories).length+' 個分類。選好對應後請按「儲存設定」。');
        return;
      }
      if(!current())return;
      if(!pages.length){
        await chrome.tabs.create({url:home+ED.announcementHash,active:true});
        status('已開啟校網。登入並進入「公告模組」後，請回來再按「讀取公告分類」。');
      }else status('未讀到分類。請在後台開啟「公告模組」，看到左側分類後再讀取。若版型不同，請洽維護者。');
    }catch{status('未能讀取，請確認已授權這個校網，並在後台開啟「公告模組」。');}
    finally{button.disabled=false;}
  }
  function refreshCreateUrlHint() {
    const cur = cfg.createUrl.trim();
    $('#create-url-hint').textContent = !cur
      ? '校網網址留空，仍可儲存擬辦範本。'
      : normalizeCreateUrl(cur)
        ? '將連結 '+new URL(normalizeCreateUrl(cur)).hostname+'，只向 Chrome 要求此校網的權限。'
        : invalidUrlMessage;
  }

  // ---------- 畫面 ----------
  function el(tag, attrs = {}, kids = []) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v === true) e.setAttribute(k, '');
      else if (v !== false && v != null) e.setAttribute(k, v);
    }
    for (const c of [].concat(kids)) if (c != null) e.append(c);
    return e;
  }
  function field(label, input, small) {
    return el('label', { class: 'f' }, [label, small ? el('small', { text: small }) : null, input]);
  }
  // 切換分類只切換可見內容，所有欄位共用原本的工作副本。
  const pages = [...document.querySelectorAll('.pages > .page')];
  const links = [...document.querySelectorAll('.settings-nav a')];
  const picker = $('#page-picker');
  function showPage(id, navigate = false) {
    const page = pages.find(p => p.id === id) || pages[0];
    for (const p of pages) p.hidden = p !== page;
    for (const a of links) {
      if (a.hash === '#' + page.id) a.setAttribute('aria-current','page');
      else a.removeAttribute('aria-current');
    }
    picker.value = page.id;
    $('.workspace').dataset.page = page.id;
    if (page.id === 'sec-review') $('#review-settings').open = true;
    if (navigate) {
      try { history.replaceState(null,'','#'+page.id); } catch { /* 本機預覽 */ }
      window.scrollTo({top:0,behavior:'instant'});
      page.querySelector('h2').focus({preventScroll:true});
    }
  }
  for (const a of links) a.addEventListener('click', e => {
    if(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)return;
    e.preventDefault();
    showPage(a.hash.slice(1),true);
  });
  picker.addEventListener('change',()=>showPage(picker.value,true));
  const fromHash = () => showPage(location.hash.slice(1));
  window.addEventListener('hashchange',fromHash);
  fromHash();
  function reveal(target) {
    const page=target?.closest('.page');
    if(page?.hidden)showPage(page.id,true);
    for(let e=target;e && e!==page;e=e.parentElement)if(e.tagName==='DETAILS')e.open=true;
  }
  function editFromPreview(target) {
    if(!target)return;
    reveal(target);
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'center'});
  }
  function touch() { dirty = true; $('#state-badge').textContent='尚未儲存'; setMsg('有修改還沒儲存。', ''); refreshSide(); }

  function renderRules(menu=ED.archiveMenu(cfg,catalog,cfg.classes)){
    renderRuleList($('#rule-list'),cfg.classRules,menu,false);
    renderRuleList($('#base-rule-list'),cfg.baseRules,menu,true);
  }
  function renderRuleList(box,rules,menu,builtIn){
    box.replaceChildren();
    const available=showAllClasses?menu.all:menu.local;
    rules.forEach((rule,i)=>{
      const position=i+1,group=builtIn?'預設':'個人';
      const redraw=index=>{
        renderRules();
        touch();
        (box.children[index]?.querySelector('input,textarea') || $('#add-rule')).focus();
      };
      const move=by=>{
        const to=i+by;
        [rules[i],rules[to]]=[rules[to],rule];
        redraw(to);
      };
      const terms=el(builtIn?'textarea':'input',{...(builtIn?{rows:2}:{type:'text'}),placeholder:'例如 研習、工作坊',
        'aria-describedby':'rule-help',oninput:e=>{rule.keywords=e.target.value;e.target.classList.remove('bad');touch();}});
      terms.value=rule.keywords;
      const pick=el('select',{'aria-label':group+'第 '+position+' 條規則的分類號',
        onchange:e=>{rule.cls=e.target.value;e.target.classList.remove('bad');touch();}});
      if(!builtIn)pick.add(new Option('選擇分類號與名稱',''));
      if(rule.cls && !available.has(rule.cls))pick.add(new Option(rule.cls+' '+(menu.all.get(rule.cls)||'自訂'),rule.cls));
      for(const [id,name] of available)pick.add(new Option(id+' '+name,id));
      pick.value=rule.cls;
      const action=(label,text,onclick,disabled=false)=>el('button',{type:'button',class:'btn sm'+(label==='刪除'?' danger':''),
        'aria-label':label+group+'第 '+position+' 條關鍵字規則',text,onclick,disabled});
      const remove=action('刪除','刪除',()=>{
        rules.splice(i,1);
        redraw(Math.min(i,rules.length-1));
      });
      if(builtIn){
        terms.setAttribute('aria-label','預設第 '+position+' 組主旨關鍵字');
        box.append(el('div',{class:'rule-row base-rule'},[terms,pick,remove]));
      }else{
        box.append(el('div',{class:'rule-row'},[
          field('主旨關鍵字 '+position,terms),field('預選分類號',pick),
          el('div',{class:'row-act'},[
            action('上移','↑ 上移',()=>move(-1),i===0),
            action('下移','↓ 下移',()=>move(1),i===rules.length-1),remove
          ])
        ]));
      }
    });
  }

  function renderClasses() {
    const box = $('#cls-list');
    box.textContent = '';
    const menu=ED.archiveMenu(cfg,catalog,cfg.classes);
    renderRules(menu);
    const available=showAllClasses?menu.all:menu.local;
    const profile=[cfg.office,cfg.title].filter(Boolean).join(' · ');
    $('#catalog-source').textContent=profile+'　顯示 '+available.size+' / '+menu.all.size+' 項分類';
    const toggle=$('#catalog-all');
    toggle.hidden=!menu.filtered;
    toggle.textContent=showAllClasses?'回到本處室':'全部分類';
    toggle.setAttribute('aria-pressed',String(showAllClasses));
    const n = cfg.classes.length;
    cfg.classes.forEach((c, i) => {
      const move = (d) => { const j = i + d; [cfg.classes[i], cfg.classes[j]] = [cfg.classes[j], cfg.classes[i]]; renderClasses(); touch(); box.children[j].querySelector('select').focus(); };
      const cls = el('input', { type: 'text', value: c.cls, placeholder: '選填', 'aria-label': `第 ${i + 1} 個檔號`, oninput: (e) => { c.cls = e.target.value.trim(); e.target.classList.remove('bad'); touch(); } });
      const name = el('input', { type: 'text', value: c.name, placeholder: '例如 綜合業務', 'aria-label': `第 ${i + 1} 個檔號名稱`, oninput: (e) => { c.name = e.target.value; touch(); } });
      const caseNo = el('input', { type: 'text', value: c.caseNo, placeholder: '選填', 'aria-label': `第 ${i + 1} 個案次號`, oninput: (e) => { c.caseNo = e.target.value.trim(); touch(); } });
      const up = el('button', { type: 'button', class: 'btn sm', text: '↑ 上移', disabled: i === 0, 'aria-label': `將第 ${i + 1} 個檔號往上移`, onclick: () => move(-1) });
      const down = el('button', { type: 'button', class: 'btn sm', text: '↓ 下移', disabled: i === n - 1, 'aria-label': `將第 ${i + 1} 個檔號往下移`, onclick: () => move(1) });
      const del = el('button', { type: 'button', class: 'btn sm danger', text: '刪除', 'aria-label': `刪除第 ${i + 1} 個檔號`, onclick: () => { cfg.classes.splice(i, 1); renderClasses(); touch(); } });
      const pick=el('select',{'aria-label':'第 '+(i+1)+' 個常用歸檔分類'});
      pick.add(new Option('選擇分類號與名稱',''));
      for(const [id,label] of available)pick.add(new Option(id+' '+label,id));
      pick.add(new Option('其他分類（自行輸入）','*'));
      const fields=el('div',{class:'cls-custom'},[field('分類號',cls),field('名稱',name),field('舊案次號（選填）',caseNo)]);
      pick.value=!c.manual && available.has(c.cls) && (!c.name || available.get(c.cls)===c.name) && !c.caseNo?c.cls:
        (c.cls || c.name || c.caseNo?'*':'');
      fields.hidden=pick.value!=='*';
      pick.addEventListener('change',()=>{
        c.manual=pick.value==='*';
        fields.hidden=pick.value!=='*';
        if(fields.hidden){
          cls.value=c.cls=pick.value;
          name.value=c.name=available.get(c.cls)||'';
          caseNo.value=c.caseNo='';
          cls.classList.remove('bad');
        }else cls.focus();
        renderRules();
        touch();
      });
      box.append(el('div', { class: 'cls-row' }, [
        field('常用分類 '+(i+1),pick),
        el('div', { class: 'row-act cls-act' }, [up, down, del]),
        fields,
      ]));
    });
  }

  // 固定人員從範本彙整。只有從下拉選取有業務名稱的對象，才連動往後的調整。
  const linkedTemplates=person=>cfg.templates.filter(t=>t.coUnits.includes(person));
  const mergeContacts = globalThis.GW_NTPC_MERGE_CONTACTS;
  const validSelection = globalThis.GW_NTPC_VALID_SELECTION;
  let choices = [];
  function refreshContacts() {
    choices = mergeContacts(cfg.contacts, cfg.templates);
    $('#contact-status').textContent = '目前有 ' + choices.length + ' 個選項。未填業務名稱時，範本保留固定人員。';
    cfg.contacts.forEach((person,i)=>{
      const row=$('#contact-list').children[i];
      if(!row)return;
      const linked=linkedTemplates(person);
      row.querySelector('.linked-info').textContent=linked.length?'連動 '+linked.length+' 個範本　'+linked.map(t=>t.label).join('、'):'';
      row.querySelector('.danger').disabled=!!linked.length;
    });
    for (const picker of document.querySelectorAll('#tpl-list .co-pick')) {
      picker.replaceChildren(el('option', { value:'', text:choices.length ? '選取常用對象加入會辦' : '尚無常用會辦對象' }));
      picker.disabled = !choices.length;
      for (const [index,person] of choices.entries()) {
        picker.append(el('option', { value:String(index), text:(person.duty?person.duty+'｜':'')+person.parent + '｜' + person.unit }));
      }
    }
  }
  function renderContacts() {
    const box = $('#contact-list');
    box.replaceChildren();
    cfg.contacts.forEach((person,i) => {
      const edit = (key, label, placeholder) => field(label, el('input', {
        type:'text', value:person[key]||'', placeholder, autocomplete:'off', maxlength:key==='duty'?32:null,
        'aria-label':'第 ' + (i+1) + ' 位常用會辦對象的' + label,
        oninput:e=>{
          person[key]=e.target.value;
          e.target.classList.remove('bad');
          const linked=linkedTemplates(person);
          if(linked.length){
            for(const t of linked){
              t.coUnit=t.coUnits[0].unit.trim();
              t.coUnitParent=t.coUnits[0].parent.trim();
            }
            renderTemplates();
          }else refreshContacts();
          touch();
        },
      }));
      const remove = el('button', {
        type:'button', class:'btn sm danger', text:'刪除', 'aria-label':'刪除第 ' + (i+1) + ' 位常用會辦對象',
        onclick:()=>{
          if(linkedTemplates(person).length)return;
          cfg.contacts.splice(i,1);
          renderContacts();
          refreshContacts();
          touch();
          (box.children[i]?.querySelector('input') || $('#add-contact')).focus();
        },
      });
      box.append(el('div',{class:'contact-row'},[
        edit('unit','會辦人員','姓名或清單完整顯示文字'),edit('parent','所屬單位','例如 人事室'),
        edit('duty','業務名稱（選填）','例如 出納'),remove,el('small',{class:'linked-info'}),
      ]));
    });
    refreshContacts();
  }

  function renderTemplates(expand) {
    const box = $('#tpl-list');
    const opened=new Set([...box.querySelectorAll('.tpl[open]')].map(row=>row.template));
    if(expand)opened.add(expand);
    if(!cfg.templates.some(t=>opened.has(t)))opened.add(cfg.templates[0]);
    box.textContent = '';
    cfg.templates.forEach((t, i) => {
      const n = cfg.templates.length;
      const move = (d) => { const j = i + d; [cfg.templates[i], cfg.templates[j]] = [cfg.templates[j], cfg.templates[i]]; renderTemplates(t); touch(); box.children[j].querySelector('input').focus(); };
      const caption=el('b',{text:t.label.trim()||'未命名範本'});
      const label = el('input', { type: 'text', value: t.label, placeholder: '例如 網路公告周知', oninput: (e) => { t.label = e.target.value; caption.textContent=t.label.trim()||'未命名範本'; e.target.classList.remove('bad'); touch(); } });
      const text = el('textarea', { placeholder: '例如 網路公告周知，請各班導師協助宣導', oninput: (e) => { t.text = e.target.value; e.target.classList.remove('bad'); touch(); } });
      text.value = t.text || '';
      if (!Array.isArray(t.coUnits)) t.coUnits = normCoUnits(t);
      const on = t.coUnits.length > 0;
      const syncFirstCo = () => {
        const first = t.coUnits.find((x) => String(x.unit || '').trim()) || { unit: '', parent: '' };
        t.coUnit = String(first.unit || '').trim();
        t.coUnitParent = String(first.parent || '').trim();
      };
      const co = el('div', { class: 'co' + (on ? '' : ' off') });
      const coRows = el('div', { class: 'co-rows' });
      const renderCoRows = () => {
        coRows.textContent = '';
        t.coUnits.forEach((item, ci) => {
          const uInput = el('input', {
            type: 'text', value: item.unit || '', placeholder: '姓名或清單完整顯示文字',
            'aria-label': `範本 ${i + 1} 第 ${ci + 1} 個會辦對象`,
            oninput: (e) => { item.unit = e.target.value; e.target.classList.remove('bad'); syncFirstCo(); refreshContacts(); touch(); },
          });
          const pInput = el('input', {
            type: 'text', value: item.parent || '', placeholder: '例如 人事室',
            'aria-label': `範本 ${i + 1} 第 ${ci + 1} 個會辦所屬單位`,
            oninput: (e) => { item.parent = e.target.value; syncFirstCo(); refreshContacts(); touch(); },
          });
          const delCo = el('button', {
            type: 'button', class: 'btn sm danger', text: '刪除',
            'aria-label': `刪除第 ${ci + 1} 個會辦對象`,
            onclick: () => {
              t.coUnits.splice(ci, 1);
              syncFirstCo();
              if (!t.coUnits.length) { chk.checked = false; co.classList.add('off'); }
              renderCoRows();
              refreshContacts();
              touch();
            },
          });
          const linked=cfg.contacts.includes(item);
          if(linked){uInput.readOnly=true;pInput.readOnly=true;}
          const detach=linked ? el('button',{type:'button',class:'btn sm',text:'改為固定人員',onclick:()=>{
            t.coUnits[ci]={unit:item.unit,parent:item.parent};
            syncFirstCo();renderCoRows();refreshContacts();touch();
          }}) : null;
          coRows.append(el('div', { class: 'co-row' }, [
            field(ci === 0 ? '會辦對象' : `會辦對象 ${ci + 1}`, uInput),
            field('所屬單位', pInput, '一鍵會辦必填'),
            delCo,
            linked ? el('div',{class:'linked-info'},[el('span',{text:'連動業務　'+(item.duty||'請補業務名稱')}),detach]) : null,
          ]));
        });
      };
      const chk = el('input', { type: 'checkbox', checked: on, onchange: (e) => {
        const v = e.target.checked;
        co.classList.toggle('off', !v);
        if (v) {
          if (!t.coUnits.length) t.coUnits.push({ unit: '', parent: '' });
          renderCoRows();
          const firstInput = coRows.querySelector('input');
          if (firstInput) firstInput.focus();
        } else {
          t.coUnits = [];
          syncFirstCo();
          renderCoRows();
          refreshContacts();
        }
        touch();
      } });
      const addCo = el('button', {
        type: 'button', class: 'btn sm', text: '＋ 新增會辦對象',
        onclick: () => {
          t.coUnits.push({ unit: '', parent: '' });
          renderCoRows();
          touch();
          const rows = coRows.querySelectorAll('.co-row');
          if (rows.length) rows[rows.length - 1].querySelector('input').focus();
        },
      });
      const picker = el('select', {
        class:'co-pick', 'aria-label':'範本 ' + (i+1) + ' 選取常用會辦對象',
        onchange:e=>{
          const person = choices[e.target.selectedIndex - 1];
          e.target.selectedIndex = 0;
          if (!person) return;
          const blank = t.coUnits.findIndex(row=>!row.unit.trim() && !row.parent.trim());
          const others = normCoUnits(t).filter(row=>validSelection([row]));
          if (!validSelection([...others,person])) {
            setMsg('此範本已有相同或同名的會辦人員。若為不同人，請填完整帳號與姓名。','err');
            return;
          }
          const owners=person.duty?cfg.contacts.filter(c=>c.duty?.trim()===person.duty):[];
          if(person.duty && owners.length!==1){setMsg('業務名稱須唯一，請先核對常用會辦名單。','err');return;}
          const target=person.duty?owners[0]:{...person};
          if (blank < 0) t.coUnits.push(target);
          else t.coUnits[blank] = target;
          chk.checked = true;
          co.classList.remove('off');
          syncFirstCo();
          renderCoRows();
          refreshContacts();
          touch();
        },
      });
      renderCoRows();
      co.append(
        el('div', { class: 'co-head' }, [
          el('label', { class: 'chk' }, [chk, '指定會辦人員', el('small', { text: '一人順會，兩人以上並會。' })]),
          picker,
        ]),
        coRows,
        el('div', { class: 'row-act co-act' }, [addCo]),
      );
      const insertVar = (token) => {
        const start = typeof text.selectionStart === 'number' ? text.selectionStart : text.value.length;
        const end = typeof text.selectionEnd === 'number' ? text.selectionEnd : text.value.length;
        text.value = text.value.slice(0, start) + token + text.value.slice(end);
        t.text = text.value;
        text.classList.remove('bad');
        text.focus();
        text.setSelectionRange(start + token.length, start + token.length);
        touch();
      };
      const dupTpl = () => {
        const copy = normTpl(t);
        copy.label = (copy.label || '範本') + '（複製）';
        cfg.templates.splice(i + 1, 0, copy);
        renderTemplates(copy);
        touch();
        const cards = box.querySelectorAll('.tpl');
        if (cards[i + 1]) {
          cards[i + 1].scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
          const inp = cards[i + 1].querySelector('input');
          if (inp) { inp.focus({ preventScroll: true }); inp.select(); }
        }
      };
      const card = el('details',{class:'tpl',open:opened.has(t)},[
        el('summary',{},[el('span',{class:'index',text:String(i+1).padStart(2,'0')}),caption]),
        el('div', {class:'tpl-fields'},[
          el('div', { class: 'tpl-h' }, [
            el('div', { class: 'row-act' }, [
              el('button', { type: 'button', class: 'btn sm', text: '複製', onclick: dupTpl }),
              el('button', { type: 'button', class: 'btn sm', text: '↑ 上移', disabled: i === 0, onclick: () => move(-1) }),
              el('button', { type: 'button', class: 'btn sm', text: '↓ 下移', disabled: i === n - 1, onclick: () => move(1) }),
              el('button', { type: 'button', class: 'btn sm danger', text: '刪除', onclick: () => { cfg.templates.splice(i, 1); renderTemplates(); touch(); } }),
            ]),
          ]),
          field('按鈕名稱', label),
          field('填入內容', text, '個人意見草稿，可分行'),
          el('div', { class: 'var-chips' }, [
            el('span', { text: '插入待填欄位' }),
            el('button', { type: 'button', class: 'var-chip', text: '＋{活動}', onclick: () => insertVar('{活動}') }),
            el('button', { type: 'button', class: 'var-chip', text: '＋{時間}', onclick: () => insertVar('{時間}') }),
          ]),
          co,
        ]),
      ]);
      card.template=t;
      box.append(card);
    });
    refreshContacts();
  }

  const PLACEHOLDER_CO_RE = /範例|請改姓名|待填/;
  function findCoIssue() {
    for (const t of (cfg && cfg.templates) || []) {
      for (const { unit, parent } of normCoUnits(t)) {
        const tpl = t.label || '未命名範本';
        if (!unit || PLACEHOLDER_CO_RE.test(unit)) {
          return { tpl, unit, field: 'unit', msg: '請填會辦人員姓名或清單完整顯示文字，或刪除這一列' };
        }
        if (!parent || PLACEHOLDER_CO_RE.test(parent)) {
          return { tpl, unit, field: 'parent', msg: '範本可儲存，一鍵會辦須填人員與所屬單位' };
        }
      }
    }
    return null;
  }

  function refreshSide() {
    const curUrl = String((cfg && cfg.createUrl) || '').trim();
    const hasValidUrl = !curUrl || !!normalizeCreateUrl(curUrl);
    const ok = {
      me: !!cfg.title.trim(),
      cls: cfg.classes.every((c) => c.cls.trim() || !(c.name.trim() || c.caseNo.trim())),
      tpl: cfg.templates.some((t) => t.label.trim() && String(t.text || '').trim()),
      url: hasValidUrl,
    };
    document.querySelectorAll('#check li').forEach((li) => li.classList.toggle('ok', ok[li.dataset.k]));
    // 舊版僅填處室的範本可繼續編輯與儲存，使用一鍵會辦前再補齊人員及所屬單位。
    const coWarnBox = $('#co-warn-box');
    const coWarnText = $('#co-warn-text');
    if (coWarnBox && coWarnText) {
      const ph = findCoIssue();
      if (ph) {
        coWarnText.textContent = `「${ph.tpl}」${ph.msg}。`;
        coWarnBox.hidden = false;
      } else {
        coWarnBox.hidden = true;
      }
    }
    const p = $('#preview');
    p.textContent = '';
    const director=ED.directorProfile(cfg);
    for(const button of document.querySelectorAll('[data-role-preset],#apply-chief')){
      const choice=button.id==='apply-chief'?ED.chiefPreset:ROLE_PRESETS[button.dataset.rolePreset];
      button.setAttribute('aria-pressed',String(!!choice && choice.office===cfg.office && choice.title===cfg.title.trim()));
    }
    $('#preview-title').textContent=director?'主管常用意見預覽':'擬辦範本預覽';
    p.append(el('div', { class: 'gw-sm-h', text: [cfg.office, cfg.title.trim()].filter(Boolean).join(' · ') || '擬辦範本' }));
    if(director){
      const bank=cfg.reviewTemplates || ED.reviewTemplates(null,cfg);
      for(const [key,name] of [['check','核稿意見'],['co','會辦意見']]){
        p.append(el('strong',{text:name}));
        bank[key].forEach((item,i)=>{
          if(!item.text.trim())return;
          p.append(el('button',{type:'button',class:'gw-sm-tpl',text:item.label.trim()||item.text.trim().slice(0,12),title:item.text,
            onclick:()=>editFromPreview($('#review-'+key).children[i]?.querySelector('textarea'))}));
        });
      }
      return;
    }
    cfg.templates.forEach((t,i) => {
      if(!t.label.trim())return;
      p.append(el('button', {type:'button',class: 'gw-sm-tpl', onclick:()=>editFromPreview($('#tpl-list').children[i]?.querySelector('textarea'))},
        [t.label, el('small', { text: coSummary(t) })]));
    });
  }

  function renderEmailGroups() {
    const box = $('#emgrp-list');
    if (!box) return;
    box.textContent = '';
    if (!Array.isArray(cfg.emailGroups)) cfg.emailGroups = [];
    cfg.emailGroups.forEach((g, i) => {
      const nameIn = el('input', { type: 'text', value: g.name || '', placeholder: '群組名稱（如：學年主任）', 'aria-label': `第 ${i + 1} 個轉寄群組名稱`, oninput: (e) => { g.name = e.target.value; touch(); } });
      const toIn = el('input', {
        type: 'text', value: g.to || '', placeholder: '請以逗號分隔信箱',
        'aria-label': `第 ${i + 1} 個轉寄群組信箱`,
        oninput: (e) => { g.to = e.target.value; e.target.classList.remove('bad'); touch(); },
        onblur: (e) => {
          const fixed = globalThis.GW_NORM_EMAIL_LIST ? globalThis.GW_NORM_EMAIL_LIST(e.target.value) : e.target.value.replace(/[，、；;]+/g, ', ').trim();
          if (fixed !== e.target.value) { e.target.value = fixed; g.to = fixed; touch(); }
        },
      });
      const del = el('button', { type: 'button', class: 'btn sm danger', text: '刪除', onclick: () => { cfg.emailGroups.splice(i, 1); renderEmailGroups(); touch(); } });
      box.append(el('div', { class: 'emgrp-row' }, [nameIn, toIn, del]));
    });
  }
  function renderReviews() {
    $('#review-profile').textContent=[cfg.office,cfg.title].filter(Boolean).join(' · ');
    $('#review-settings').open=!$('#sec-review').hidden || ED.directorProfile(cfg) || !!cfg.reviewTemplates;
    for(const b of document.querySelectorAll('[data-director-preset]')){
      const [office,title]=ED.directors[b.dataset.directorPreset];
      b.setAttribute('aria-pressed',String(office===cfg.office && title===cfg.title));
    }
    const groups=cfg.reviewTemplates || ED.reviewTemplates(null,cfg);
    const edited=()=>{cfg.reviewTemplates=groups;touch();};
    for(const [key,name] of [['check','核稿'],['co','會辦']]){
      const box=$('#review-'+key), items=groups[key];
      const render=()=>{
        box.replaceChildren();
        items.forEach((item,i)=>{
          const label=name+'意見 '+(i+1);
          const title=el('input',{type:'text','aria-label':label+' 按鈕名稱',placeholder:'按鈕名稱',value:item.label,
            oninput:e=>{item.label=e.target.value;edited();}});
          const body=el('textarea',{'aria-label':label+' 內容',rows:2,placeholder:'完整意見',
            oninput:e=>{item.text=e.target.value;edited();}});
          body.value=item.text;
          const del=el('button',{type:'button',class:'btn sm ghost',text:'刪除','aria-label':'刪除'+label,
            onclick:()=>{items.splice(i,1);edited();render();}});
          box.append(el('div',{class:'emgrp-row'},[title,body,del]));
        });
      };
      render();
      $('#add-review-'+key).onclick=()=>{
        items.push({label:'',text:''});edited();render();
        box.lastElementChild.querySelector('input').focus();
      };
    }
  }
  function renderAll() {
    $('#office').value = cfg.office || '';
    $('#title').value = cfg.title || '';
    $('#gmail-account').value = cfg.gmailAccount;
    if ($('#create-url')) $('#create-url').value = cfg.createUrl || '';
    $('#save-copy').checked = cfg.saveCopy;
    for (const el of document.querySelectorAll('[data-list-key]')) {
      el.checked = cfg.uiButtons?.[el.dataset.listKey] !== false;
    }
    refreshCreateUrlHint();
    showBoard();
    renderClasses();
    renderContacts();
    renderTemplates();
    renderReviews();
    renderEmailGroups();
    refreshSide();
  }

  function setMsg(t, kind) {
    const m = $('#msg');
    m.textContent = t;
    m.className = 'msg' + (kind ? ' ' + kind : '');
  }
  function setBadge(saved) {
    const b = $('#state-badge');
    b.textContent = saved ? '已儲存於本機' : '使用預設範本';
    $('#welcome').hidden = !!saved;
  }

  // ---------- 定位會辦範例提示 ----------
  let fixing = null; // { field, tpl, unit, msg }
  const tplHasUnit = (t, unit) => !!t && normCoUnits(t).some((c) => c.unit === unit);
  // 檢查待修改的會辦設定。
  function stillWrong(v) {
    if (fixing.field === 'cls') return false;
    const key = fixing.field === 'parent' ? 'parent' : 'unit';
    return v.templates.some((t) => t.label === fixing.tpl
      && t.coUnits.some((c) => (key === 'unit' || c.unit === fixing.unit) && c[key] === fixing.was));
  }
  function clearFixTip() {
    document.querySelectorAll('.fix-tip').forEach((e) => e.remove());
  }
  // 找出要改的輸入框：先找出錯的那個範本，按鈕名稱改過了就找任何填著同一個字的範本
  function fixTarget(fix) {
    if (fix.field === 'cls') {
      const input = $('#cls-list .cls-row input');
      return input ? { input, row: input.closest('.cls-row') } : null;
    }
    let ti = cfg.templates.findIndex((t) => t.label.trim() === fix.tpl && tplHasUnit(t, fix.unit));
    if (ti < 0) ti = cfg.templates.findIndex((t) => tplHasUnit(t, fix.unit));
    if (ti < 0) return null;
    const ci = cfg.templates[ti].coUnits.findIndex((c) => String(c.unit || '').trim() === fix.unit);
    const card = document.querySelectorAll('#tpl-list .tpl')[ti];
    const row = card && card.querySelectorAll('.co-row')[ci];
    const input = row && row.querySelectorAll('input')[fix.field === 'parent' ? 1 : 0];
    return input ? { input, row, tpl: cfg.templates[ti].label.trim() } : null;
  }
  function applyFix(fix) {
    if (tourIdx >= 0) closeTour(false);
    document.querySelectorAll('.bad').forEach((e) => e.classList.remove('bad'));
    clearFixTip();
    const hit = fixTarget(fix);
    if (!hit) {
      fixing = null;
      setMsg('已找不到這項設定，請確認目前的範本。', '');
      return;
    }
    fixing = { ...fix, tpl: hit.tpl || fix.tpl, was: String(hit.input.value || '').trim() };
    const text = fix.msg || '請修改紅框這一格';
    reveal(hit.input);
    hit.row.before(el('p', { class: 'fix-tip', role: 'alert', text: `${text}。改好後請儲存設定。` }));
    hit.input.classList.add('bad');
    hit.input.addEventListener('input', () => hit.input.classList.remove('bad'), { once: true });
    setMsg('⚠ ' + text, 'err');
    // 等版面排好再捲過去；已經填的字先選起來，直接打字就能取代
    setTimeout(() => {
      hit.input.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      hit.input.focus({ preventScroll: true });
      hit.input.select();
    }, 250);
  }

  let selfSaving = false;
  // 同步其他設定分頁的修改，不覆蓋本頁未儲存的草稿。
  if (hasChrome && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(async (ch, area) => {
      if (area !== 'local' || !cfg) return;
      if(ch[ED.catalogKey]){
        catalog=ED.archiveCatalog(ch[ED.catalogKey].newValue);
        if(!dirty)renderClasses();
      }
      if (ch.gwConfig && !selfSaving) {
        const next = ch.gwConfig.newValue;
        if (next && Array.isArray(next.templates)) {
          if (!dirty) {
            cfg = draftConfig(next);
            setBadge(true);
            renderAll();
            setMsg('已同步其他分頁儲存的設定。', 'ok');
          } else {
            setMsg('其他分頁已修改設定。本頁的修改尚未儲存，按「放棄修改」可載入最新設定。', 'err');
          }
        }
      }
    });
  }

  // ---------- 檢查與儲存 ----------
  function clean() {
    return {
      version: 1,
      office: cfg.office || '',
      title: cfg.title.trim(),
      createUrl: cfg.createUrl.trim(), schoolBoard:cfg.schoolBoard,
      saveCopy: cfg.saveCopy !== false,
      uiButtons: cfg.uiButtons,
      gmailAccount: cfg.gmailAccount.trim(),
      emailGroups: normEmailGroups(cfg.emailGroups),
      contacts: mergeContacts(cfg.contacts),
      reviewTemplates:cfg.reviewTemplates,
      draftPreset:cfg.draftPreset,
      classRules:cfg.classRules,baseRules:cfg.baseRules,
      classes: cfg.classes.map((c) => ({ cls: c.cls.trim(), name: c.name.trim(), caseNo: c.caseNo.trim() })).filter((c) => c.cls),
      templates: cfg.templates.map((t) => {
        // 留到 validate 逐列檢查。略去空白人員會讓並會縮成順會，甚至改走陳核。
        const coUnits = normCoUnits(t);
        const first = coUnits[0] || { unit: '', parent: '' };
        return {
          label: t.label.trim(), text: String(t.text || '').replace(/\s+$/, ''), level: '',
          coUnit: first.unit, coUnitParent: first.parent, coUnits,
        };
      }).filter((t) => t.label || t.text || t.coUnits.length),
      updatedAt: new Date().toISOString(),
    };
  }
  function validate(v) {
    document.querySelectorAll('.bad').forEach((e) => e.classList.remove('bad'));
    const bad = (sel, msg) => { const e = typeof sel === 'string' ? $(sel) : sel; if (e) { reveal(e); e.classList.add('bad'); e.focus(); e.scrollIntoView({ block: 'center' }); } return msg; };
    if (!v.title) return bad('#title', '請填職稱。');
    if (v.createUrl && !normalizeCreateUrl(v.createUrl)) return bad('#create-url', invalidUrlMessage);
    for (let i = 0; i < cfg.classes.length; i++) {
      const c = cfg.classes[i];
      if (!c.cls.trim() && (c.name.trim() || c.caseNo.trim())) {
        return bad(document.querySelectorAll('#cls-list .cls-row')[i].querySelector('input'), '請補上檔號，或將這一列留空。');
      }
    }
    for(const [box,rules] of [[$('#rule-list'),cfg.classRules],[$('#base-rule-list'),cfg.baseRules]]){
      for(const [i,rule] of rules.entries()){
        const hasTerms=ED.splitKeywords(rule.keywords).length>0;
        if(hasTerms===!!rule.cls)continue;
        const row=box.children[i];
        return hasTerms?bad(row.querySelector('select'),'請選擇這組關鍵字對應的分類。'):
          bad(row.querySelector('input,textarea'),'請填寫主旨關鍵字，或刪除這一列。');
      }
    }
    const duties=new Set();
    for (const [i,row] of cfg.contacts.entries()) {
      const duty=row.duty?.trim()||'';
      if (duty || linkedTemplates(row).length) {
        const field=$('#contact-list').children[i].querySelectorAll('input')[2];
        if(!ED.validDuty(duty))return bad(field,'請填有效的業務名稱，或先把連動範本改為固定人員。');
        if(duties.has(duty))return bad(field,'業務名稱重複，請為不同承辦業務使用不同名稱。');
        duties.add(duty);
      }
      if (!duty && !row.unit.trim() && !row.parent.trim()) continue;
      if (!mergeContacts([row]).length) {
        const fields = $('#contact-list').children[i].querySelectorAll('input');
        return bad(fields[row.unit.trim() && !row.parent.trim() ? 1 : 0], '常用會辦對象請填人員與所屬單位，每列一人。');
      }
    }
    if (!v.templates.length) return bad('#add-tpl', '請至少留一個擬辦範本');
    const cards = document.querySelectorAll('#tpl-list .tpl');
    for (let i = 0; i < v.templates.length; i++) {
      const t = v.templates[i];
      const k = cfg.templates.findIndex((x) => x.label.trim() === t.label && String(x.text || '').replace(/\s+$/, '') === t.text);
      const card = cards[k >= 0 ? k : i];
      if (!t.label) return bad(card && card.querySelector('input'), `範本 ${i + 1} 還沒有按鈕名稱`);
      if (!t.text.trim()) return bad(card && card.querySelector('textarea'), `「${t.label}」還沒有填入內容`);
      if(t.coUnits.some(p=>p.duty) && (!validSelection(t.coUnits) ||
        t.coUnits.some(p=>p.duty && !v.contacts.some(c=>c.duty===p.duty&&c.unit===p.unit&&c.parent===p.parent))))
        return bad(card?.querySelector('.co input'),'「'+t.label+'」的連動業務缺少人員或造成重複會辦，請核對名單。');
      const empty = t.coUnits.findIndex((row) => !row.unit);
      if (empty >= 0) {
        const person = card?.querySelectorAll('.co-row')[empty]?.querySelector('input');
        return bad(person, `「${t.label}」請填第 ${empty + 1} 位會辦人員，或刪除這一列。取消指定會辦人員會改用陳核。`);
      }
    }
    const dup = v.templates.map((t) => t.label).find((l, i, a) => a.indexOf(l) !== i);
    if (dup) return bad(cards[cfg.templates.findLastIndex(t=>t.label.trim()===dup)]?.querySelector('input'),`有兩個範本都叫「${dup}」，請改成不同名稱`);
    if (v.gmailAccount && !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(v.gmailAccount))
      return bad('#gmail-account','請填寫一個完整的 Gmail 登入信箱。');
    const emRows = document.querySelectorAll('#emgrp-list .emgrp-row');
    for (let i = 0; i < (v.emailGroups || []).length; i++) {
      const grp = v.emailGroups[i];
      const badAddr = grp.to.split(',').map((s) => s.trim()).filter(Boolean).find((s) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
      if (badAddr) return bad(emRows[i] && emRows[i].querySelectorAll('input')[1], `轉寄群組「${grp.name}」裡的信箱「${badAddr}」格式看起來不對`);
    }
    return '';
  }
  async function save() {
    const v = clean();
    const err = validate(v);
    if (err) { setMsg('⚠ ' + err, 'err'); return; }
    try {
      selfSaving = true;
      const safe = ED.sanitizeConfig({...v,classProfiles:[...cfg.profiles.values()]});
      await store.set(safe);
      cfg.gmailAccount = safe.gmailAccount || '';
      $('#gmail-account').value = cfg.gmailAccount;
      cfg.createUrl = safe.createUrl;
      cfg.schoolBoard=safe.schoolBoard;
      showBoard();
      if ($('#create-url')) $('#create-url').value = cfg.createUrl;
      refreshCreateUrlHint();
      dirty = false;
      setBadge(true);
      const issue = findCoIssue();
      const review=ED.reviewTemplates(safe.reviewTemplates,safe);
      const done = (ED.directorProfile(safe) ?
        `已儲存${safe.title}的 ${review.check.length} 則核稿意見和 ${review.co.length} 則會辦意見。` :
        `已儲存在本機，共 ${safe.templates.length} 個範本、${safe.classes.length} 個檔號、${safe.classRules.length+safe.baseRules.length} 條關鍵字規則、${review.co.length} 則會辦意見。`) +
        (issue ? `「${issue.tpl}」${issue.msg}。` : '');
      if (!fixing) setMsg(done, 'ok');
      else if (stillWrong(v)) {
        setMsg(`⚠ 已儲存，但紅框那一格還沒改到`, 'err');
      } else {
        fixing = null;
        clearFixTip();
        document.querySelectorAll('.bad').forEach((e) => e.classList.remove('bad'));
        setMsg(done, 'ok');
      }
    } catch (e) {
      setMsg('儲存失敗，請檢查瀏覽器的本機儲存空間。原有編輯內容仍留在本頁。', 'err');
    } finally {
      setTimeout(() => { selfSaving = false; }, 300);
    }
  }

  // ---------- 匯出／匯入 ----------
  function exportFile() {
    const raw = clean();
    const err = validate(raw);
    if (err) { setMsg(err, 'err'); return; }
    const v = ED.sanitizeConfig(raw);
    const withGroups = !!($('#export-with-groups') && $('#export-with-groups').checked);
    const hadGroups = Array.isArray(v.emailGroups) && v.emailGroups.length > 0;
    delete v.gmailAccount;
    if (!withGroups) delete v.emailGroups;
    if (!$('#export-with-contacts').checked) {
      delete v.contacts;
      for(const t of v.templates){
        t.coUnits=t.coUnits.map(row=>row.duty?{duty:row.duty}:row);
        if(t.coUnits[0]?.duty)t.coUnit=t.coUnitParent='';
      }
    }
    const blob = new Blob([JSON.stringify(v, null, 2)], { type: 'application/json' });
    const a = el('a', { href: URL.createObjectURL(blob), download: `公文自動填入設定_${v.title || '我的'}.json` });
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    setMsg(withGroups && hadGroups
      ? '✓ 已匯出設定檔（含常用轉寄群組信箱，請留意傳送對象）。'
      : '已匯出本機設定，分享前請檢查範本與會辦欄位有無私人資訊。', 'ok');
  }
  // 在版別清理前檢查，避免空白列被略過後改走另一種流程。舊版只存 coUnit 也可匯入。
  function incompleteCoList(t) {
    const present = (s) => typeof s === 'string' && !!s.trim();
    if (t?.coUnits == null) return present(t?.coUnitParent) && !present(t?.coUnit);
    if (!Array.isArray(t.coUnits)) return true;
    if (!t.coUnits.length) return present(t.coUnit) || present(t.coUnitParent);
    return t.coUnits.some(row => !present(row?.unit));
  }
  function checkDuties(people) {
    if(!Array.isArray(people))throw new Error('常用會辦名單格式不符。');
    const map=new Map();
    for (const p of people){
      if(!p || !Object.hasOwn(p,'duty'))continue;
      if(!ED.validDuty(p.duty) || map.has(p.duty.trim()) || !validSelection([p]))
        throw new Error('常用會辦業務名稱無效、重複或未指定人員。');
      map.set(p.duty.trim(),p);
    }
    return map;
  }
  function importFile(file) {
    const r = new FileReader();
    r.onload = () => {
      try {
        const v = JSON.parse(r.result);
        // 只匯入個人常用名單，不替換職務、既有範本、檔號或轉寄群組。
        if (v?.kind === 'ntpc-contacts') {
          if(Object.keys(v).length!==2 || !Array.isArray(v.contacts) || !v.contacts.length ||
             v.contacts.some(row=>!row || Object.keys(row).some(k=>!['unit','parent','duty'].includes(k)) || !validSelection([row])))
            throw new Error('常用會辦名單格式不符，請核對人員及所屬單位。');
          const known=checkDuties(cfg.contacts);
          checkDuties(v.contacts);
          const add=[],label=[];
          for(const p of mergeContacts(v.contacts)){
            const current=p.duty && known.get(p.duty);
            if(current && (current.unit!==p.unit || current.parent!==p.parent))
              throw new Error('業務已有不同的承辦人，請在常用會辦對象更新。');
            if(current)continue;
            const same=cfg.contacts.find(c=>c.parent===p.parent && c.unit===p.unit && !c.duty);
            if(same && p.duty && !label.some(x=>x.target===same))label.push({target:same,duty:p.duty});
            else if(!same || p.duty)add.push(p);
          }
          if(label.length){
            for(const x of label)x.target.duty=x.duty;
            cfg.contacts.push(...add);
            renderContacts();touch();
            setMsg('已補上 '+label.length+' 個業務名稱，新增 '+add.length+' 位。原有範本不變，請按儲存設定。','');
            return;
          }
          if(!add.length){setMsg('常用會辦名單已包含這些對象。','ok');return;}
          cfg.contacts.push(...add);
          renderContacts();
          refreshContacts();
          touch();
          setMsg('新增 '+add.length+' 位常用會辦對象。其餘設定不變，請按儲存設定。','');
          return;
        }
        if (!v || !Array.isArray(v.templates) || !Array.isArray(v.classes)) throw new Error('檔案格式不對');
        if (v.createUrl != null && (typeof v.createUrl !== 'string' || (v.createUrl.trim() && !normalizeCreateUrl(v.createUrl)))) {
          throw new Error(invalidUrlMessage);
        }
        const directory=checkDuties(Object.hasOwn(v,'contacts')?v.contacts:cfg.contacts);
        for(const t of v.templates){
          if(!Array.isArray(t?.coUnits))continue;
          t.coUnits=t.coUnits.map(row=>{
            if(!row || !Object.hasOwn(row,'duty'))return row;
            const p=ED.validDuty(row.duty) && directory.get(row.duty.trim());
            if(!p)throw new Error('請先在常用會辦對象設定業務「'+String(row.duty).slice(0,32)+'」。');
            if((row.unit && p.unit!==row.unit)||(row.parent && p.parent!==row.parent))
              throw new Error('連動業務與會辦人員不符，請核對名單。');
            return {...p};
          });
          if(t.coUnits.some(r=>r?.duty) && !validSelection(t.coUnits))throw new Error('連動業務造成會辦對象重複或不完整。');
        }
        if (v.templates.some(incompleteCoList)) throw new Error('會辦清單缺少人員或格式不符，請補齊後再匯入。');
        if (Object.hasOwn(v, 'contacts') && (!Array.isArray(v.contacts) ||
            v.contacts.some(row=>!mergeContacts([row]).length))) {
          throw new Error('常用會辦名單格式不符，請核對人員及所屬單位。');
        }
        const draft = draftConfig({...v,contacts:v.contacts || cfg.contacts,
          classProfiles:[...cfg.profiles.values(),profileDraft()]});
        const previous=ED.archiveKey(draft)===ED.archiveKey(cfg)?cfg:cfg.profiles.get(ED.archiveKey(draft));
        if(!v.reviewTemplates)draft.reviewTemplates=previous?.reviewTemplates;
        if(!Array.isArray(v.classRules))draft.classRules=previous?.classRules||[];
        if(!Array.isArray(v.baseRules))draft.baseRules=previous?.baseRules ?? ED.baseRules();
        if(typeof v.saveCopy!=='boolean')draft.saveCopy=cfg.saveCopy;
        if (!draft.templates.length) throw new Error('設定檔沒有可用的擬辦範本。');
        // 匯出預設移除信箱，匯回時保留本機群組。
        draft.gmailAccount = cfg.gmailAccount;
        if (!Array.isArray(v.emailGroups)) draft.emailGroups = cfg.emailGroups;
        if (dirty && !window.confirm('匯入將取代目前未儲存的設定，確定繼續？')) return;
        cfg = draft;
        renderAll();
        touch();
        setMsg('已載入設定檔。核對後請儲存，或按「放棄修改」還原。', '');
      } catch (e) { setMsg(e instanceof SyntaxError ? '無法匯入，請選擇有效的 JSON 設定檔。' : '匯入失敗，' + e.message, 'err'); }
    };
    r.readAsText(file, 'utf-8');
  }

  // ---------- 聚光燈跟隨式導覽教學（參考課程計畫審查） ----------
  const TOUR_DONE_KEY = 'gwTourDone';
  const TOUR_STEPS = [
    { sel: '#sec-me .grid2', title: '選擇處室與職稱', desc: '可用下方的職務範例快速填入。處室會影響常用分類，職務會切換常用意見，公務雲權限不變。' },
    { sel: '#list-buttons', title: '選擇清單按鈕', desc: '勾選要在文號下方顯示的功能。要練習簽辦，請先到承辦清單的「簽辦」取消「主辦自動傳送」。' },
    { sel: '#sec-tpl .tpl-actions', title: '編輯擬辦範本', desc: '從建議範本開始，或新增自己的擬辦。用 {活動}、{時間} 帶入原函資訊。開啟自動傳送時，選範本就可能送件。' },
    { sel: '#add-contact', title: '設定常用會辦對象', desc: '每人一列，填入公務雲的人員與所屬單位。範本可綁定「出納」等業務，人員異動時只需在這裡換人。' },
    { sel: '#review-settings > summary', title: '分開設定會辦與核稿意見', desc: '上半部設定收到會辦時的回覆，下半部設定主管核稿快填。左欄填按鈕名稱，右欄填完整意見。待審核快捷鍵使用「如擬。」，會辦陳核快捷鍵使用「敬悉。」' },
    { sel: '#add-cls', title: '選常用歸檔分類', desc: '常用分類會排在單件和批次判存的選單前面，也可以留空。找不到需要的分類時，切到「全部分類」。' },
    { sel: '#rule-help', title: '依主旨預選分類號', desc: '例如把「教師研習、工作坊」設為同一條規則。自訂規則優先，多條符合時採用最上面一條。下方也能修改預設規則。' },
    { sel: '#read-school', title: '連結校網公告', desc: '填入學校 RPage 網址，登入後台並打開公告模組，再回來按「讀取公告分類」。可設定一般公告與關鍵字規則，先符合的規則優先。' },
    { sel: '#sec-web .opt-chk', title: '決定校網試填是否同步存檔', desc: '勾選後，試填成功也會保存公文。試填預選「有效」，按校網「新增」或小幫手「正式發布」才會提交。' },
    { sel: '#gmail-account', title: '設定 Gmail 與收件人群組', desc: '填這個 Chrome 第一個登入的 Gmail 完整信箱。下方可新增群組，用逗號分隔信箱。「寄信」會建立附檔草稿，最後由你寄出。' },
    { sel: '#sec-mail a[href="mail-setup.html"]', title: '連結公文資料夾', desc: '儲存設定後，從這裡選取「公文」資料夾，讓小幫手沿用同案檔案。想免去逐次選位置，可按「允許自動存檔」授權寫入。' },
    { sel: '#sec-io .row-act', title: '備份與分享', desc: '匯出設定檔可以備份或分享範本。分享前請檢查固定會辦人員、群組信箱與個案資料。匯入後要再按「儲存設定」。' },
    { sel: '#local-update', title: '更新 GitHub 下載版', desc: '先下載新版並覆蓋原本的 extension 資料夾內容，再按「檢查更新」和「立即更新」。更新完成後在這裡確認版本。' },
    { sel: '.top-act a[href="local-preview.html"]', title: '先用本機預覽練習', desc: '用示範公文熟悉操作，不會送出正式公文。遇到問題，可以從旁邊的「幫助」查看說明或複製問題回報。' },
    { sel: '#savebar', title: '儲存設定', desc: '導覽不會代你儲存。修改完成後按「儲存設定」，或按「放棄修改」回到上次儲存的內容。' },
  ];
  let tourSteps = [];
  let tourIdx = -1;
  let tourTimer = null;

  function placeTourCard() {
    if (tourIdx < 0) return;
    const st = tourSteps[tourIdx];
    const target = $(st.sel);
    const spot = $('#tut-spotlight');
    const card = $('#tut-card');
    if (!target || !spot || !card) return;
    const r = target.getBoundingClientRect();
    const pad = st.sel === '#savebar' ? 4 : 10;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // 區塊太高時把聚光燈裁在視窗可視範圍內，確保畫面俐落
    const sLeft = Math.max(4, r.left - pad);
    const sTop = Math.max(4, r.top - pad);
    const sRight = Math.min(vw - 4, r.right + pad);
    const sBottom = Math.min(vh - 4, r.bottom + pad);
    const sW = Math.max(40, sRight - sLeft);
    const sH = Math.max(40, sBottom - sTop);
    spot.style.left = `${sLeft}px`;
    spot.style.top = `${sTop}px`;
    spot.style.width = `${sW}px`;
    spot.style.height = `${sH}px`;

    const cw = card.offsetWidth || Math.min(390, vw - 24);
    const ch = card.offsetHeight || 220;
    let cx;
    let cy;
    if (st.sel === '#savebar') {
      // 底部儲存列：導覽卡浮在儲存列正上方靠右
      cx = Math.max(12, Math.min(vw - cw - 16, r.right - cw - 16));
      cy = Math.max(12, sTop - ch - 16);
    } else if (sRight + 18 + cw <= vw - 12) {
      // 桌機寬版面：導覽卡浮在高亮區塊右側（不遮擋區塊內容）
      cx = sRight + 18;
      cy = Math.max(12, Math.min(vh - ch - 16, sTop));
    } else if (sLeft - 18 - cw >= 12) {
      cx = sLeft - 18 - cw;
      cy = Math.max(12, Math.min(vh - ch - 16, sTop));
    } else if (sBottom + 14 + ch <= vh - 12) {
      cx = Math.max(12, Math.min(vw - cw - 12, sLeft));
      cy = sBottom + 14;
    } else {
      cx = Math.max(12, Math.min(vw - cw - 12, sLeft));
      cy = Math.max(12, sTop - ch - 14);
    }
    card.style.left = `${Math.round(cx)}px`;
    card.style.top = `${Math.round(cy)}px`;
  }

  function closeTour(markDone, scrollTop) {
    tourIdx = -1;
    clearTimeout(tourTimer);
    const ov = $('#tut-overlay');
    if (ov) ov.classList.remove('show');
    if (markDone) {
      try { localStorage.setItem(TOUR_DONE_KEY, '1'); } catch (e) { /* ignore */ }
    }
    if (scrollTop) {
      showPage('sec-me',true);
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
      const firstInput = $('#office') || $('#title');
      if (firstInput) setTimeout(() => firstInput.focus({ preventScroll: true }), reduced ? 0 : 350);
    }
  }

  function showTour(idx) {
    const ov = $('#tut-overlay');
    if (!ov) return;
    if (tourIdx < 0) tourSteps = TOUR_STEPS.filter(({sel}) => {
      const target = $(sel);
      return target && !target.hidden;
    });
    if (idx < 0) { closeTour(true, false); return; }
    if (idx >= tourSteps.length) { closeTour(true, true); return; }
    tourIdx = idx;
    const st = tourSteps[idx];
    ov.classList.add('show');
    $('#tut-tag').textContent = `步驟 ${idx + 1} / ${tourSteps.length}`;
    $('#tut-title').textContent = st.title;
    $('#tut-desc').textContent = st.desc;
    $('#tut-prev').disabled = idx === 0;
    $('#tut-next').textContent = idx === tourSteps.length - 1 ? '完成 ✓' : '下一步 →';
    const dots = $('#tut-dots');
    dots.textContent = '';
    tourSteps.forEach((_, i) => dots.append(el('span', { class: 'tut-dot' + (i === idx ? ' active' : '') })));
    const target = $(st.sel);
    if (target && st.sel !== '#savebar') {
      reveal(target);
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      target.scrollIntoView({ block: st.block || 'center', behavior: reduced ? 'auto' : 'smooth' });
    }
    placeTourCard();
    $('#tut-next').focus({preventScroll:true});
    clearTimeout(tourTimer);
    tourTimer = setTimeout(placeTourCard, 420);
  }

  if ($('#tour-open')) $('#tour-open').addEventListener('click', () => showTour(0));
  if ($('#tut-prev')) $('#tut-prev').addEventListener('click', () => showTour(Math.max(0, tourIdx - 1)));
  if ($('#tut-next')) $('#tut-next').addEventListener('click', () => showTour(tourIdx + 1));
  if ($('#tut-skip')) $('#tut-skip').addEventListener('click', () => closeTour(true));
  if ($('#tut-overlay')) $('#tut-overlay').addEventListener('click', (e) => { if (e.target === $('#tut-overlay')) closeTour(true); });
  window.addEventListener('resize', placeTourCard);
  window.addEventListener('scroll', placeTourCard, { passive: true });

  // ---------- 一鍵套用各組長公版範例 ----------
  const ROLE_PRESETS = {
    teaching: {
      office: '教務處', title: '教學組長',
      templates: SUGGESTED,
    },
    student: {
      office: '學務處', title: '生教組長',
      templates: [
        { label: '利用朝會與網站加強宣導', text: '擬公告於學校網站並利用集會時間向學生加強宣導，後存查。' },
        { label: '轉知各班導師協助宣導', text: '擬轉知各班導師協助於班級宣導周知。' },
        { label: '陳 鈞長 參酌', text: '陳 鈞長 參酌' },
        { label: '依說明辦理', text: '依說明辦理' },
        { label: '擬存參', text: '擬存參' },
      ],
    },
    general: {
      office: '總務處', title: '事務組長',
      templates: [
        { label: '依說明辦理並存查', text: '擬依來文說明事項辦理，陳閱後存查。' },
        { label: '公告周知並轉知相關同仁', text: '擬網路公告周知並轉知相關業務同仁配合辦理。' },
        { label: '陳 鈞長 參酌', text: '陳 鈞長 參酌' },
        { label: '擬存參', text: '擬存參' },
      ],
    },
    counseling: {
      office: '輔導室', title: '輔導組長',
      templates: [
        { label: '公告周知並轉知親師生', text: '擬公告於學校網站並轉知全校親師生踴躍參與。' },
        { label: '轉知特教／輔導團隊參閱', text: '擬轉知輔導及特教團隊同仁參閱辦理。' },
        { label: '陳 鈞長 參酌', text: '陳 鈞長 參酌' },
        { label: '擬存參', text: '擬存參' },
      ],
    },
  };
  // 主任選擇只切換職務及意見庫，保留承辦擬辦和會辦對象。
  const presets = [...Object.values(ROLE_PRESETS), ED.chiefPreset].filter(Boolean);
  const draftSource=()=>presets.find(p=>ED.archiveKey(p)===(cfg.draftPreset || ED.archiveKey(cfg)));
  function applyPreset(p) {
    if (!p) return;
    const current = draftSource();
    const custom = cfg.templates.filter((t) =>
      t.coUnits.length || !current || !current.templates.some((base) => t.label === base.label && t.text === base.text));
    const labels = new Set(custom.map((t) => t.label.trim()));
    switchProfile(p.office,p.title);
    cfg.draftPreset=ED.archiveKey(p);
    cfg.templates = [...custom, ...p.templates.filter((t) => !labels.has(t.label)).map(normTpl)];
    renderAll();
    touch();
    setMsg(`已載入「${p.title}」範本和常用分類，保留自訂範本。請核對後儲存。`, '');
  }
  document.querySelectorAll('[data-director-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [office,title]=ED.directors[btn.dataset.directorPreset];
      switchProfile(office,title);
      renderAll();
      touch();
      setMsg('已切換到'+title+'的核稿與會辦意見。承辦擬辦維持原樣，請儲存。','');
    });
  });
  document.querySelectorAll('[data-role-preset]').forEach((btn) => {
    btn.addEventListener('click', () => applyPreset(ROLE_PRESETS[btn.dataset.rolePreset]));
  });
  if ($('#co-warn-jump')) {
    $('#co-warn-jump').addEventListener('click', () => {
      const ph = findCoIssue();
      if (ph) applyFix(ph);
    });
  }
  if ($('#apply-chief') && ED.chiefPreset) {
    $('#apply-chief').hidden = false;
    $('#apply-chief').addEventListener('click', () => applyPreset(ED.chiefPreset));
  }

  // ---------- 事件 ----------
  $('#add-rule').addEventListener('click',()=>{
    cfg.classRules.push({keywords:'',cls:''});
    renderRules();touch();
    $('#rule-list .rule-row:last-child input').focus();
  });
  $('#catalog-all').addEventListener('click',()=>{showAllClasses=!showAllClasses;renderClasses();});
  $('#office').addEventListener('change', (e) => { switchProfile(e.target.value,cfg.title); renderClasses(); renderReviews(); touch(); });
  $('#title').addEventListener('input', (e) => { switchProfile(cfg.office,e.target.value); renderClasses(); renderReviews(); e.target.classList.remove('bad'); touch(); });
  if ($('#create-url')) $('#create-url').addEventListener('input', (e) => { cfg.createUrl = e.target.value; e.target.classList.remove('bad'); refreshCreateUrlHint(); showBoard(); touch(); });
  $('#save-copy').addEventListener('change', e => { cfg.saveCopy = e.target.checked; touch(); });
  for (const el of document.querySelectorAll('[data-list-key]')) {
    el.addEventListener('change', () => {
      cfg.uiButtons = {...cfg.uiButtons, [el.dataset.listKey]:el.checked};
      touch();
    });
  }
  $('#gmail-account').addEventListener('input',e=>{
    cfg.gmailAccount=e.target.value;
    e.target.classList.remove('bad');
    touch();
  });
  $('#read-school').addEventListener('click',readBoard);
  $('#test-create-url').addEventListener('click', () => {
    const raw = cfg.createUrl.trim();
    const canonical = normalizeCreateUrl(raw);
    if (!canonical) {
      $('#create-url').classList.add('bad');
      $('#create-url').focus();
      setMsg(raw ? invalidUrlMessage : '如要檢查網址，請先填入學校的 RPage 網址。', 'err');
      return;
    }
    setMsg('新北各校 RPage 網址格式正確。僅在本機檢查，未連線。', 'ok');
  });
  if ($('#add-emgrp')) {
    $('#add-emgrp').addEventListener('click', () => {
      if (!Array.isArray(cfg.emailGroups)) cfg.emailGroups = [];
      if (cfg.emailGroups.length >= 10) { setMsg('最多可設定 10 組常用收件人群組', 'err'); return; }
      cfg.emailGroups.push({ name: '', to: '' });
      renderEmailGroups();
      touch();
      const rows = document.querySelectorAll('#emgrp-list .emgrp-row input');
      if (rows.length >= 2) rows[rows.length - 2].focus();
    });
  }
  if ($('#env-check-btn') && $('#env-check-result')) {
    $('#env-check-btn').addEventListener('click', () => {
      const box = $('#env-check-result');
      box.hidden = false;
      const hasTitle = !!cfg.title.trim();
      const curUrl = cfg.createUrl.trim();
      const urlState = !curUrl ? '留空' : normalizeCreateUrl(curUrl) ? '格式正確' : '請檢查';
      const validTemplates = cfg.templates.filter((t) => t.label.trim() && t.text.trim()).length;
      box.textContent = [
        `職稱${hasTitle ? '已填' : '待填'}，檔號選填。`,
        `共有 ${validTemplates} 個已填入名稱與內容的範本。`,
        `新北各校 RPage 網址${urlState}。`,
        '只檢查本機設定，未連線或啟動轉檔工具。',
      ].join('\n');
    });
  }
  // 幫助抽屜（自動帶入版本號與 Tab 鎖焦點）
  const helpModal = $('#help-modal');
  let helpLastFocus = null;
  try {
    if (hasChrome && $('#help-ver')) $('#help-ver').textContent = `（v${chrome.runtime.getManifest().version}）`;
  } catch (e) { /* ignore */ }
  function closeHelp() {
    if (!helpModal || helpModal.hidden) return;
    helpModal.hidden = true;
    if (helpLastFocus && helpLastFocus.focus) helpLastFocus.focus();
  }
  if($('#problem-copy'))ED.problemButton($('#problem-copy'),'help').classList.add('btn','sm');
  if ($('#help-open') && helpModal) {
    $('#help-open').addEventListener('click', () => {
      helpLastFocus = document.activeElement;
      helpModal.hidden = false;
      const closeBtn = $('#help-close');
      if (closeBtn) closeBtn.focus();
    });
    if ($('#help-close')) $('#help-close').addEventListener('click', closeHelp);
    helpModal.addEventListener('click', (e) => { if (e.target === helpModal) closeHelp(); });
    helpModal.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const list = [...helpModal.querySelectorAll('button:not([disabled]), summary, a[href], [tabindex]:not([tabindex="-1"])')]
        .filter((el) => el.getClientRects().length);
      if (!list.length) return;
      const head = list[0];
      const tail = list[list.length - 1];
      if (e.shiftKey && document.activeElement === head) { e.preventDefault(); tail.focus(); }
      else if (!e.shiftKey && document.activeElement === tail) { e.preventDefault(); head.focus(); }
    });
  }
  $('#add-cls').addEventListener('click', () => { cfg.classes.push(emptyClass()); renderClasses(); touch(); $('#cls-list .cls-row:last-child select').focus(); });
  $('#add-contact').addEventListener('click', () => {
    cfg.contacts.push({ unit:'', parent:'' });
    renderContacts();
    touch();
    $('#contact-list').lastElementChild.querySelector('input').focus();
  });
  $('#add-tpl').addEventListener('click', () => {
    cfg.templates.push({ label: '', text: '', level: '', coUnit: '', coUnitParent: '', coUnits: [] });
    renderTemplates(cfg.templates.at(-1)); touch();
    const cards = document.querySelectorAll('#tpl-list .tpl');
    const last = cards[cards.length - 1];
    last.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    last.querySelector('input').focus({ preventScroll: true });
  });
  $('#add-suggested').addEventListener('click', () => {
    const have = new Set(cfg.templates.map((t) => t.label.trim()));
    const current = draftSource();
    const add = (current ? current.templates : SUGGESTED).filter((t) => !have.has(t.label));
    if (!add.length) { setMsg('建議範本都已經在清單裡了。', ''); return; }
    cfg.templates.push(...add.map(normTpl));
    renderTemplates(); touch();
    setMsg(`已加入 ${add.length} 個建議範本，記得儲存。`, '');
  });
  $('#export').addEventListener('click', exportFile);
  $('#import').addEventListener('click', () => $('#import-file').click());
  $('#import-file').addEventListener('change', (e) => { if (e.target.files[0]) importFile(e.target.files[0]); e.target.value = ''; });
  $('#save').addEventListener('click', save);
  $('#reload').addEventListener('click', () => { load(); setMsg('已還原成上次儲存的設定。', ''); });
  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); }
    if (e.key === 'Escape' && helpModal && !helpModal.hidden) closeHelp();
    if (e.key === 'Escape' && tourIdx >= 0) closeTour(true);
  });

  async function load() {
    showAllClasses=false;
    const saved = await store.get();
    if(hasChrome){
      try{catalog=ED.archiveCatalog((await chrome.storage.local.get(ED.catalogKey))[ED.catalogKey]);}
      catch{catalog=[];}
    }
    cfg = draftConfig(saved || DEF);
    if (hasChrome && typeof saved?.saveCopy!=='boolean') {
      try { cfg.saveCopy = (await chrome.storage.local.get('saveCopy')).saveCopy!==false; }
      catch { cfg.saveCopy=false; }
    }
    dirty = false;
    setBadge(!!saved);
    renderAll();
    if (saved && saved.createUrl && !normalizeCreateUrl(saved.createUrl)) {
      setMsg('已排除不符本校設定的舊網址，請確認後再儲存。', 'err');
    }
    const tourDone = (() => { try { return localStorage.getItem(TOUR_DONE_KEY) === '1'; } catch (e) { return false; } })();
    if (!tourDone) setTimeout(() => showTour(0), 400);
  }
  if (ED.label) $('#ed-label').textContent = ED.label;
  try { if (hasChrome) $('#ver').textContent = (ED.label || '公文自動填入') + ' v' + chrome.runtime.getManifest().version; } catch (e) { /* ignore */ }
  // 預設一律淺色模式（default-light-theme-first），使用者手動切換才進深色
  const DEFAULT_THEME = 'light';
  function applyTheme(t) {
    const mode = t === 'dark' ? 'dark' : DEFAULT_THEME;
    document.documentElement.dataset.theme = mode;
    const btn = $('#theme-toggle');
    if (btn) btn.querySelector('span').textContent = mode === 'dark' ? '淺色' : '深色';
  }
  applyTheme((() => { try { return localStorage.getItem('gwTheme') || DEFAULT_THEME; } catch (e) { return DEFAULT_THEME; } })());
  if ($('#theme-toggle')) {
    $('#theme-toggle').addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem('gwTheme', next); } catch (e) { /* ignore */ }
      applyTheme(next);
    });
  }
  function initUpdate(){
    if(!hasChrome || !chrome.runtime?.id || !chrome.runtime.sendMessage)return;
    const bar=$('#local-update'), check=$('#check-update'), apply=$('#apply-update'), result=$('#update-result');
    // 只回報這一份設定是否尚未儲存，不傳設定值。
    if(chrome.tabs?.getCurrent && chrome.runtime.onMessage?.addListener){
      chrome.tabs.getCurrent().then(tab=>{
        if(!Number.isSafeInteger(tab?.id))return;
        chrome.runtime.onMessage.addListener((m,sender,reply)=>{
          if(m?.type!=='NTPC_UPDATE_SETTINGS_STATE' || m.tabId!==tab.id ||
              sender.id!==chrome.runtime.id || sender.tab)return;
          reply({dirty:dirty || selfSaving});
        });
      }).catch(()=>{});
    }
    const current=chrome.runtime.getManifest().version;
    $('#update-version').textContent='目前版本 '+current;
    bar.hidden=false;
    let pending=false, target='', reloading=false;
    function show(info){
      const version=info?.version;
      if(info?.updated===current){
        bar.classList.add('updated');
        $('#update-version').textContent='✓ 更新成功　目前版本 '+current;
      }
      const messages={
        current:bar.classList.contains('updated')?'已保留原有設定。':'本機目前沒有新版。',
        missing:'尚未偵測到本機更新套件。',
        available:'有新版 '+version+'，可立即更新或關閉設定頁，等候閒置時自動更新。',
        waiting:'暫緩更新至 '+version+'。'+(info.reason || '舊版沒有回報暫緩原因，請在工作完成後重新載入小幫手。'),
        busy:'正在檢查更新，請稍後再試。',
        failed:'新版未生效，已暫停重試。請檢查安裝資料夾。',
        invalid:'套件不完整或權限不同，未更新。',
        reloading:'正在重新載入 '+version+'，成功後會自動開啟設定頁。',
        reconnect:'請重新開啟公文清單，讓新版接手。'
      };
      target=['available','waiting'].includes(info?.status)?version:'';
      reloading=info?.status==='reloading';
      apply.hidden=!target;
      result.textContent=messages[info?.status]||'無法檢查更新，請重新開啟設定頁確認版本。';
    }
    async function run(action){
      if(pending || reloading)return;
      const installing=action==='apply';
      if(installing && !target)return;
      if(installing && (dirty || selfSaving)){
        result.textContent='請先儲存設定，儲存完成後再按「立即更新」。';
        return;
      }
      pending=check.disabled=apply.disabled=true;
      result.textContent=installing?'正在確認目前工作是否已完成…':'正在檢查本機安裝資料夾…';
      if(installing)document.body.inert=true;
      try{
        show(await chrome.runtime.sendMessage({type:'NTPC_OPTIONS_UPDATE',action,version:target}));
      }catch{show(null);}
      finally{
        pending=false;
        if(installing)document.body.inert=false;
        check.disabled=apply.disabled=reloading;
      }
    }
    check.addEventListener('click',()=>run('check'));
    apply.addEventListener('click',e=>{if(e.isTrusted)run('apply');});
    chrome.storage.onChanged?.addListener((changes,area)=>{
      const info=changes.ntpcAutoUpdateV1?.newValue;
      if(pending || area!=='local' || !info)return;
      if(info.status==='waiting' && target!==info.version)show({status:'available',version:info.version});
      if(info.status==='ok')show({status:'current'});
    });
    run('check');
  }
  load().then(initUpdate);
})();
