// RPage 公告清單 → 空白新稿。只點左側指定分類及右側清單入口。
// 不建立網址、不讀取連結中的腳本或參數，既有表單交由 panel 的原流程核對。
(function (root) {
  'use strict';
  const home = root.GW_EDITION.normalizeCreateUrl(root.location.origin);
  const moduleNo = () => globalThis.GW_EDITION.announcementNumber(document);
  const headings = 'h1,h2,h3,h4,h5,h6,[role=heading]';
  const existing = '[id$="_RightList_FullForm"],#TB_pt_name,#AddReturn,#addContinue,[name=CancelAdd]';
  const unsafe = '[id$="_RightList_ListForm"],[id$="_RightList_FullForm"],.commbutton,[role=dialog],' +
    '[disabled],[aria-disabled=true],.disabled,[contenteditable=true],button,label,[type=submit],[form],[formaction]';
  const stopped = '試填已失效或校網畫面改變。請確認公告模組後重新試填。';
  const fail = message => ({ok:false,message});
  const all = (parent,selector) => [...parent.querySelectorAll(selector)];
  function one(parent,selector) {
    const matches = all(parent,selector);
    return matches.length===1 ? matches[0] : null;
  }
  const compact = s => (s || '').replace(/\s/g,'');
  const text = el => compact(el.innerText || el.textContent);
  function visible(el) {
    if (!el?.isConnected || !el.getClientRects().length ||
        el.closest('[hidden],[inert],[aria-hidden=true],[aria-busy=true]')) return false;
    const style = root.getComputedStyle(el);
    return style.visibility==='visible' && style.display!=='none' && style.opacity!=='0';
  }
  function usable(a) {
    return visible(a) && root.getComputedStyle(a).pointerEvents!=='none' && !a.closest(unsafe) &&
      !a.matches('[download],[ping],[target]:not([target="_self" i]),.small_button-close') &&
      !a.querySelector('input,textarea,select,button,a,[formaction]') &&
      !a.matches('[href]:not([href=""]):not([href^="#"]):not([href^="javascript:" i])');
  }
  // RPage 由點擊監聽器換頁，href 是空操作。取消預設導覽，避免 Chrome 執行網址。
  function openEntry(a) {
    const stay = event => event.preventDefault();
    a.addEventListener('click',stay,true);
    try { a.click(); } finally { a.removeEventListener('click',stay,true); }
  }
  function categoryLink(doc,code,name) {
    const left = one(doc,`#C${moduleNo()}_LeftList_ListDiv`);
    if (!visible(left)) return null;
    const cell = one(left,'[id="'+code+'-+-rcg_name-+-td"]');
    const a = cell && one(cell,'a');
    return usable(a) && text(a)===name ? a : null;
  }
  function selected(right,categories,name) {
    const labels = all(right,headings).filter(el=>visible(el) && !el.closest(`form,#C${moduleNo()}_RightList_ListForm`))
      .map(text).filter(label=>Object.values(categories).some(s=>label===compact(s) || label===compact(s+s)));
    // 試作版記錄右側標題可能同時含圖示的重複文字。
    return labels.length===1 && (labels[0]===name || labels[0]===name+name);
  }
  function addLink(right) {
    const list = one(right,`#C${moduleNo()}_RightList_ListDiv`);
    if (!visible(list)) return null;
    const candidates = all(list,'a').filter(a=>{
      if (!usable(a) || a.closest('form') || !/^(?:add)?新增$/i.test(text(a))) return false;
      return [a.title,a.getAttribute('aria-label')].every(s=>!compact(s) || /^(?:add)?新增$|^add$/i.test(compact(s)));
    });
    return candidates.length===1 ? candidates[0] : null;
  }

  // 只核對新開表單、原分類及空白狀態。日期、身分和可填欄位仍由 panel.inspect 核驗。
  function blank(doc,form,code,name) {
    const titles = all(doc,headings).filter(el=>visible(el) && text(el)==='新增資訊');
    if (!visible(form) || !form.matches('form') || titles.length!==1) return false;
    const q = sel => one(form,sel);
    const title = q('input#TB_pt_name');
    const body = q('textarea#pt_FCKeditor2_fckid_text[name=TB_pt_detail]');
    if (!visible(title) || title.type!=='text' || title.value || !visible(body) ||
        all(form,'textarea').some(el=>el.value) ||
        all(form,'input[type=file]').some(el=>el.files?.length) ||
        form.querySelector(`#C${moduleNo()}_RightList_sm_div_ptattach a[download]`) ||
        all(form,'input[type=text][name=TB_pt_mod_date],input[type=text]#TB_pt_part,input[type=text]#TB_pt_url')
          .some(el=>el.value)) return false;
    const tag = q(`[id^="C${moduleNo()}_RightList_parlist_rcg_"]`);
    if (!q(`#C${moduleNo()}_RightList_scg_sm_rcg`) || !tag || tag.id!==`C${moduleNo()}_RightList_parlist_rcg_`+code ||
        !q(`#C${moduleNo()}_RightList_parlist_rcg`)?.contains(tag)) return false;
    const label = tag.cloneNode(true);
    label.querySelectorAll('a.small_button.small_button-close').forEach(el=>el.remove());
    return compact(label.textContent)===name;
  }

  // 左選單亮起時，真正顯示的仍可能是 T0 首頁。有 公告頁籤 就只用該頁籤的文字連結。
  // null 表示頁面還在建立，false 表示已有內容、其他模組或不明確的入口。
  function homeEntry(doc){
    if(doc!==root.document || root!==root.top || root.location.origin+root.location.pathname!==home ||
       (root.location.hash && root.location.hash!==root.GW_EDITION.announcementHash) ||
       doc.querySelector(existing+',#gw-ntpc-notice-review,textarea[name=TB_pt_detail],dialog[open],[role=dialog]') ||
       all(doc,'#ckCode,#signin,input[type=password]').some(visible))return false;
    if(doc.querySelector(`#maintbul,#T0,#T${moduleNo()},#homePage_ListDiv`)){
      const bar=one(doc,'#maintbul'), homeTab=one(doc,'#T0'), area=one(doc,`#C${moduleNo()}`);
      if(!bar || !homeTab || !visible(one(doc,'#homePage_ListDiv')))return null;
      const active=all(bar,':scope > li.active');
      if(!active.length || (active.length===1 && active[0].id===`T${moduleNo()}`))return null;
      if(active.length!==1 || active[0]!==homeTab || !visible(homeTab))return false;
      // 登入後 RPage 有時會連清單一起還原，但前景仍是首頁。只切換頁籤，不重開模組。
      const restored=area && area.contains(one(doc,`#C${moduleNo()}_LeftList_ListDiv`)) &&
        area.contains(one(doc,`#C${moduleNo()}_RightList_ListDiv`)) && one(doc,`#T${moduleNo()}`);
      if(doc.querySelector(`#C${moduleNo()}`) && (!area || !area.matches('.hideThis:not(.showThis)') ||
          (!restored && (area.children.length || text(area)))))return false;
      if(doc.querySelector(`#T${moduleNo()}`)){
        const tab=one(doc,`#T${moduleNo()}`);
        if(!tab || tab.parentElement!==bar || !tab.matches('li'))return false;
        if(!tab.matches('.inactive:not(.active)') || !area || !visible(tab))return null;
        const anchors=all(tab,'a:not(.close)');
        if(!anchors.length)return null;
        const a=anchors[0];
        if(anchors.length!==1 || a.closest('.close,form') || a.querySelector('.close'))return false;
        if(!visible(a) || !text(a))return null;
        const href=(a.getAttribute('href')||'').trim();
        if(!usable(a) || !/^公告(?:模組|管理)?$/.test(text(a).replace(/\s/g,'')) || !/^(?:javascript:\s*void\s*\(\s*0\s*\)\s*;?|#)?$/i.test(href))return false;
        return {kind:'tab',node:a};
      }
    }
    if(doc.querySelector(`#C${moduleNo()}_RightList_ListDiv`))return null;
    const menus=all(doc,'#mainmenu_2_mobilercgptmt');
    if(menus.length>1)return false;
    return menus.length?{kind:'menu',node:menus[0]}:null;
  }
  function tabReady(doc){
    if(!doc.querySelector(`#maintbul,#T${moduleNo()},#T0`))return true;
    const bar=one(doc,'#maintbul'), area=one(doc,`#C${moduleNo()}`), tab=one(doc,`#T${moduleNo()}`);
    return !!bar && !!tab && tab===one(bar,':scope > li.active') && !tab.classList.contains('inactive') &&
      visible(area) && area.matches('.showThis:not(.hideThis)') &&
      area.contains(one(doc,`#C${moduleNo()}_LeftList_ListDiv`)) && area.contains(one(doc,`#C${moduleNo()}_RightList_ListDiv`));
  }
  function moduleLink(menu){
    const links=[menu,...all(menu,'a')].filter(a=>a.matches('a') && usable(a) &&
      !a.closest('form') && /^公告(?:模組|管理)?$/.test(text(a).replace(/\s/g,'')) && (!a.hash || a.hash===root.GW_EDITION.announcementHash || a.getAttribute('href')==='#'));
    return links.length===1?links[0]:null;
  }
  async function enterModule(doc,current,afterMenu=false){
    const action=homeEntry(doc);
    if(action===null || (afterMenu && action?.kind==='menu'))return 'wait';
    if(!action || !await current(action.kind))return false;
    const stillHere=()=>homeEntry(doc)?.node===action.node && !!root.chrome?.runtime?.id;
    if(action.kind==='tab'){
      if(!stillHere())return false;
      openEntry(action.node);
      return 'tab';
    }
    // 等背景核對或展開左欄期間也可能出現 公告頁籤，不重點左側。
    const menu=action.node;
    if(!stillHere())return 'menu';
    const sub=menu.closest('#mainmenu_1_sub_mo');
    if(sub){
      const parent=one(doc,'#mainmenu_1_mo');
      const toggle=one(doc,'#mainmenu_1_mo > a.drop.drop_mo');
      if(!parent || sub!==one(doc,'#mainmenu_1_sub_mo') || !toggle || !usable(toggle) ||
         toggle.closest('form') || !/^模組(?:管理)?$/.test(text(toggle).replace(/\s/g,'')))return false;
      if(!moduleLink(menu) && !parent.classList.contains('active') && toggle.getAttribute('aria-expanded')!=='true'){
        openEntry(toggle);
      }
      for(let i=0;i<60 && stillHere() && !moduleLink(menu);i++)
        await new Promise(resolve=>setTimeout(resolve,75));
      if(!stillHere())return 'menu';
      if(!parent.isConnected)return false;
    }
    const entry=moduleLink(menu);
    if(!entry)return false;
    if(entry.getAttribute('href')===root.GW_EDITION.announcementHash){
      if(entry.origin+entry.pathname!==home || entry.search!==root.location.search)return false;
      entry.click();
    }
    else openEntry(entry);
    return 'menu';
  }
  let busy = false;
  async function open(doc,code,current,labels) {
    const edition = root.GW_EDITION;
    const categories = labels || edition?.announcement?.categories;
    if (busy || doc!==root.document || doc?.defaultView!==root || root!==root.top ||
        edition?.id!=='ntpc-chshs' || !edition.announcement?.enabled || !categories ||
        typeof current!=='function' || typeof code!=='string' || !Object.hasOwn(categories,code))
      return fail(stopped);
    const name = compact(categories[code]);
    const manual = '無法核對新稿。請在公告模組的「'+name+'」清單開啟空白「新增資訊」後再試填。';
    const url = root.location.href;
    const controller = new AbortController();
    const {signal} = controller;
    const abort = () => controller.abort();
    const cancelled = new Promise(resolve=>signal.addEventListener('abort',()=>resolve(false),{once:true}));
    const timeout = setTimeout(abort,30000);
    busy = true;
    function here() {
      return !signal.aborted && !!root.chrome?.runtime?.id && doc===root.document &&
        root.location.href===url && root.location.origin+root.location.pathname===home &&
        (!root.location.hash || root.location.hash===edition.announcementHash) &&
        !all(doc,'#ckCode,#signin,input[type=password],[role=dialog],dialog[open]').some(visible);
    }
    const permitted = async () => here() && await Promise.race([current(),cancelled])===true && here();
    const onList = () => here() && tabReady(doc) && !doc.querySelector(existing) && visible(one(doc,`#C${moduleNo()}_RightList`));
    function entry() {
      if (!onList() || !categoryLink(doc,code,name)) return null;
      const right = one(doc,`#C${moduleNo()}_RightList`);
      return selected(right,categories,name) ? addLink(right) : null;
    }
    async function waitFor(read) {
      for (let count=0;count<100 && here();count++) {
        const node = read();
        if (node!==null) return node;
        await Promise.race([cancelled,new Promise(resolve=>setTimeout(resolve,100))]);
      }
      return false;
    }
    try {
      for (const event of ['pagehide','beforeunload','hashchange','popstate'])
        root.addEventListener(event,abort,{signal});
      for (const event of ['pointerdown','keydown','input','change','submit'])
        doc.addEventListener(event,e=>{ if (e.isTrusted) abort(); },{capture:true,signal});
      // 只輪詢頁面，不重播分類、新增或送出。重新查找重繪後的同一入口。
      const draft=()=>one(doc,'#C'+moduleNo()+'_RightList_FullForm');
      const findCategory=()=>onList() ? categoryLink(doc,code,name) : null;
      const waitList=read=>waitFor(()=>doc.querySelector(existing) ? false : read());
      const correct=()=>selected(one(doc,'#C'+moduleNo()+'_RightList'),categories,name);
      if (!await waitList(findCategory)) return fail('公告分類尚未載入。'+manual);
      if (!correct()) {
        if (!await permitted()) return fail(stopped);
        const category=await waitList(findCategory);
        if (!category) return fail('公告分類尚未載入。'+manual);
        if (!correct()) openEntry(category);
      }
      // 分類切換期間校網也可能已經打開空白新增表單。
      const ready=()=>draft() || entry();
      if (!await waitFor(ready)) return fail('找不到新增入口。'+manual);
      if (!draft()) {
        if (!await permitted()) return fail(stopped);
        const add=await waitFor(ready);
        if (!add) return fail('找不到新增入口。'+manual);
        if (!draft()) openEntry(add);
      }
      // 新增只按一次。表單、分類與詳細說明可以分批出現。
      const loaded=()=>{const form=draft();return form && blank(doc,form,code,name)?form:null;};
      if (!await waitFor(loaded)) return fail('新增資訊尚未就緒。'+manual);
      if (!await permitted()) return fail(stopped);
      if (!await waitFor(loaded)) return fail('新增資訊尚未就緒。'+manual);
      return {ok:true};
    } catch {
      return fail(stopped);
    } finally {
      abort();
      clearTimeout(timeout);
      busy = false;
    }
  }
  root.GW_RPAGE_CREATE = Object.freeze({open,enterModule,tabReady});
})(globalThis);
