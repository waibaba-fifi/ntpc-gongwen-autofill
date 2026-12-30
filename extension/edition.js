/*
 * 新北版，沿用原版 GW_EDITION 介面。
 * 此檔只定義設定。RPage 試填與本人點選的正式提交分開處理。
 */
(function (root) {
  'use strict';
  const SCHOOL = 'https://www.chshs.ntpc.edu.tw';
  const RPAGE = SCHOOL + '/platform/home.php';

  // 僅接受學校主機和已知的 RPage 入口。公告模組的固定錨點可貼入，儲存時去掉。
  function normalizeCreateUrl(value) {
    if(typeof value!=='string')return '';
    const match=/^https:\/\/((?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+ntpc\.edu\.tw)(?:\/|\/platform(?:\/(?:home\.php(?:#mobilercgptmt)?|index\.php)?)?)?$/i.exec(value.trim());
    return match?'https://'+match[1].toLowerCase()+'/platform/home.php':'';
  }
  const schoolPattern=home=>normalizeCreateUrl(home)?.replace(/\/platform\/home\.php$/,'/*');
  const schoolScripts=Object.freeze(["edition.js","parser.js","notice.js","notice-files.js","vendor/pdf.worker.min.js","vendor/pdf.min.js","ntpc-attachment-order.js","rpage-create.js","panel.js"]);
  // 舊版分類只用於已有本校網址的舊設定。新安裝時校網留空。
  const legacyCategories=Object.freeze({
        '155': '校園公告', '157': '考試升學', '158': '營隊競賽', '159': '研習進修',
        '160': '校外宣導', '161': '新生專區', '142': '榮譽榜', '163': '國際教育', '162': '新北學科競賽',
      });
  // 規則的識別碼與名稱分開，重新命名或調整順序時仍帶著原來的 RPage 分類。
  const schoolDefaults=[
    {id:'exam',label:'考試升學',keywords:'升學、招生、入學考試、簡章分則'},
    {id:'international',label:'國際教育',keywords:'國際教育、海外交流'},
    {id:'contest',label:'營隊競賽',keywords:'比賽、競賽、徵選、徵文、徵稿、甄選、選拔、大賽、營隊、夏令營、冬令營、營'},
    {id:'training',label:'教師研習',keywords:'研習、工作坊、講座、增能、社群、培訓、座談、研討、課程'},
    {id:'outreach',label:'校外宣導',keywords:'宣導'}
  ];
  const schoolTopics=Object.freeze({general:'一般公告',...Object.fromEntries(schoolDefaults.map(r=>[r.id,r.label]))});
  function schoolRules(values){
    // 缺少規則的舊設定沿用預設，已刪除的規則不因重新讀取分類而出現。
    if(!Array.isArray(values))return schoolDefaults.map(rule=>({...rule}));
    const seen=new Set(['general']);
    return rows(values).flatMap(rule=>{
      const id=text(rule.id);
      if(seen.has(id) || !(Object.hasOwn(schoolTopics,id) || /^custom\d+$/.test(id)))return [];
      seen.add(id);
      return [{id,label:text(rule.label)||schoolTopics[id]||'自訂類型',keywords:splitKeywords(rule.keywords).join('、')}];
    });
  }
  function schoolTopic(subject,rules=schoolDefaults) {
    const title=normalizeKeyword(text(subject));
    for(const {id,keywords} of rules){
      for(const word of splitKeywords(keywords)){
        const term=normalizeKeyword(word);
        // 沿用舊版營隊關鍵字的結尾比對，刪掉這個單字即停用。
        if(term && (term==='營' ? title.endsWith(term) : title.includes(term)))return id;
      }
    }
    return 'general';
  }
  function schoolConfig(raw) {
    const home=normalizeCreateUrl(raw?.createUrl);
    const stored=raw?.schoolBoard;
    const old=home===RPAGE && stored==null;
    const board=old?{categories:legacyCategories,routes:{general:'155',exam:'157',contest:'158',training:'159',
      outreach:'160',international:'163'}}:
      home && stored?.home===home ? stored : {};
    const categories={},routes={};
    for(const [id,value] of Object.entries(board.categories||{})){
      const name=typeof value==='string'?value.trim().replace(/\s+/g,' '):'';
      if(/^\d+$/.test(id) && name)categories[id]=name;
    }
    const rules=schoolRules(board.rules);
    for(const key of ['general',...rules.map(r=>r.id)]){
      const code=String(board.routes?.[key]??'');
      if(typeof code==='string' && Object.hasOwn(categories,code))routes[key]=code;
    }
    return {home,categories,routes,rules};
  }
  // RPage 依開啟順序分配頁籤號碼。首頁與公告清單切換時重新取得，不快取。
  function announcementNumber(doc) {
    const tabs=[...doc.querySelectorAll('#maintbul > li[id^="T"]')].filter(tab=>
      /^T\d+$/.test(tab.id) && [...tab.querySelectorAll('a:not(.close)')].some(a=>
        /^公告(?:管理|模組)?$/.test(a.textContent.replace(/\s/g,''))));
    const tab=tabs.find(t=>t.classList.contains('active')) || tabs[0];
    if(tab)return tab.id.slice(1);
    const node=doc.querySelector('[id$="_LeftList_ListDiv"] [id$="-+-rcg_name-+-td"],form[id$="_RightList_FullForm"] #TB_pt_name');
    return node?.closest('[id$="_LeftList_ListDiv"],form[id$="_RightList_FullForm"]')?.id.match(/^C(\d+)_/)?.[1] || '11';
  }
  // 在指定學校的公告模組執行，只回傳分類代碼和標籤，不取公文、公告、權杖或表單值。
  function readSchoolCategories(home) {
    if(window!==window.top || location.origin+location.pathname!==home)return [];
    const pairs=[];
    for(const node of document.querySelectorAll('[id$="_LeftList_ListDiv"] [id$="-+-rcg_name-+-td"]')){
      const id=/^(\d+)-\+-rcg_name-\+-td$/.exec(node.id)?.[1];
      const name=node.querySelector('a')?.textContent.trim().replace(/\s+/g,' ');
      if(id && name)pairs.push([id,name]);
    }
    return pairs;
  }

  // 職稱只用於擬稿。未核對本校檔號表、決行層級及會辦對象前不預填。
  const TEMPLATES = [
    { label: '教師研習', text: '擬轉知相關領域教師參閱，鼓勵有意願者依限報名。' },
    { label: '學生競賽', text: '擬轉知相關科別及導師，請協助鼓勵符合資格之學生參加。' },
    { label: '公假申請', text: '擬請核予參加人員活動期間公假，課務依規定辦理。' },
    { label: '派員出席', text: '擬請核派相關業務人員出席，並依規定辦理出席事宜。' },
    { label: '敘獎', text: '擬依來函所列條件核對符合敘獎資格之人員，簽請核示。' },
    { label: '經費核結', text: '擬依來函規定彙整經費支用明細及相關憑證，依限辦理核結。' },
    { label: '資料填報', text: '擬彙整（待填資料項目），於（待填期限）前依函辦理。' },
    { label: '課程計畫', text: '擬轉請相關領域檢視課程計畫，彙整修正意見後依程序辦理。' },
    { label: '課務安排', text: '擬核對受影響班級及節次，協調授課教師辦理課務調整。' },
    { label: '一般存查', text: '擬陳閱後存查。' },
  ];
  const INFO_TEMPLATES = [
    { label: '資訊研習', text: '擬轉知相關教師研習資訊，鼓勵有興趣者依限報名。' },
    { label: '資安宣導', text: '擬轉知教職員相關資安注意事項，並請依規定辦理。' },
    { label: '設備盤點', text: '擬清查相關資訊設備，彙整資料後依限回復。' },
    { label: '一般存查', text: '擬陳閱後存查。' },
  ];
  const defaults = {
    configured: false,
    office: '教務處',
    title: '教學組長',
    createUrl: '',
    classes: [],
    templates: TEMPLATES,
  };

  // 白名單只接收本機偏好。匯入舊設定時不繼承操作授權、背景工作或個案。
  const text = (v) => typeof v === 'string' ? v.trim() : '';
  const rows = (v) => Array.isArray(v) ? v.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) : [];
  const archiveKey = profile => JSON.stringify([text(profile?.office)||defaults.office,text(profile?.title)||defaults.title]);
  // 主任意見只有按鈕名稱和文字。陳核或決行一律由清單上的動作決定。
  const directors = {
    acad_dir:['教務處','教務主任',['依計畫辦理','依計畫辦理，請相關組別留意辦理期程。'],['請協助轉知','敬悉，請相關領域協助轉知。']],
    stud_dir:['學務處','學務主任',['如擬並宣導','擬如擬，配合宣導辦理。'],['配合宣導','敬悉，配合宣導辦理。']],
    gen_dir:['總務處','總務主任',['同意動支','同意於相關經費項下動支，請依會計規定辦理核銷事宜。'],['協助辦理','本處無意見，配合辦理。']],
    coun_dir:['輔導室','輔導主任',['如擬並協辦','擬如擬，配合輔導室團隊辦理。'],['配合輔導','敬悉，配合輔導團隊辦理。']],
    hr_dir:['人事室','人事主任',['同意公差假','擬同意以公（差）假登記，課務請依規定辦理。'],['請辦假單','敬悉，請依規定辦理請假手續。']],
    acct_dir:['會計室','會計主任',['同意動支','同意依規定動支，並請於期限內檢據辦理核銷。'],['依預算科目','敬悉，請依相關預算科目及經費支用規定辦理。']],
  };
  const directorProfile=p=>/主任|校長|主管/.test(text(p?.title));
  function reviewDefaults(profile){
    const office=text(profile?.office).replace('輔導處','輔導室');
    const preset=Object.values(directors).find(([name])=>name===office);
    const unit=office.endsWith('室')?'本室':'本處';
    const director=directorProfile(profile);
    const co=[['敬悉','敬悉。'],['知悉','知悉。'],director?['無意見',unit+'無意見，敬悉。']:['本處室無意見','本處室無意見，敬悉。'],['配合辦理','敬悉，配合辦理。'],['同意會辦','同意會辦。']];
    const check=[['如擬','如擬。'],['同意','同意。'],['陳請核示','擬如擬，陳 鈞長 核示。'],['閱畢存查','閱畢，擬存查。']];
    if(preset){
      if(director)co.push(preset[3]);
      check.push(preset[2]);
    }
    const list=items=>items.map(([label,text])=>({label,text}));
    return {co:list(co),check:list(check)};
  }
  function reviewTemplates(raw,profile){
    const base=reviewDefaults(profile);
    for(const key of ['co','check']){
      if(Array.isArray(raw?.[key]))base[key]=rows(raw[key]).map(r=>({
        label:text(r.label)||text(r.text).slice(0,12),text:text(r.text)
      })).filter(r=>r.text);
    }
    return base;
  }
  const reviewPart=p=>p?.reviewTemplates?{reviewTemplates:reviewTemplates(p.reviewTemplates,p)}:{};
  // 本校公務雲「查詢作業 → 分類號查詢」兩頁共 162 筆。保留前導零、原字與 91、92、99 的長度。
  const schoolClasses=`
0101 綜合業務
0102 校務發展
0103 校務會議
0104 行政會議(報)
0105 視導與評鑑
0106 本機關自訂規則
0107 他機關自訂法規
0199 其他
0201 歷史文物
0202 校長移交業務
0203 組織沿革
0299 其他
1101 教務會議
1102 全盤教育計畫
1103 課程與教學研究
1104 課務處理
1105 教學活動
1106 學藝活動及競賽
1107 教材選用
1108 學習成就評量
1109 教師專業成長
1110 教育實習
1199 其他
1201 招生宣導
1202 招生入學
1203 學籍管理
1204 學生異動
1205 升學
1206 獎(助)學金
1207 證明文件核發
1299 其他
1301 教育設備經費
1302 使用管理及維護
1399 其他
1401 網路管理
1402 資訊教育活動
1499 其他
1501 館務行政
1502 技術服務
1503 讀者服務
1599 其他
2101 訓育行政
2102 學生校內外活動
2103 學生事務方案推展
2104 導師制度
2105 助學貸款
2199 其他
2201 生活教育輔導
2202 校園安全
2203 交通安全
2204 學生獎懲、申訴及救濟
2299 其他
2301 環境衛生
2302 學生健康資料
2303 學生團體保險
2304 餐飲衛生管理
2305 營養補助
2399 其他
2401 體育活動
2402 體育設施管理
2499 其他
2501 軍護行政
2502 軍護教育
2503 軍械管理
2599 其他
3101 一般文書檔案管理
3102 公文管理流程
3103 檔案移轉、銷毀
3104 印信製換發、啟用
3199 其他
3201 物品採購與管理
3202 未達公告金額採購
3203 公告金額以上採購
3204 採購爭議處理
3205 校設新建工程
3206 校舍管理
3207 不動產管理
3208 動產管理
3209 校園安全防護
3210 工友一般管理
3299 其他
3301 出納行政
3302 印證、票據
3303 收據報表
3399 其他
3401 為民服務
3402 國家賠償
3499 其他
4101 輔導計畫
4102 輔導活動
4103 資料管理
4104 學生輔導及諮商
4199 其他
4201 鍵定、安置與輔導
4202 特教教學及活動
4203 特教資源
4299 其他
5101 綜合業務
5102 公職人員財產申報
5103 公務機密與安全維護
5104 政風查處
5105 人員推介
5106 兵役及緩召業務
5199 其他
5201 組織法規
5202 員額編制
5203 職務歸系
5204 人力計畫
5299 其他
5301 員工甄選遴用
5302 員工任審
5303 教師登記及檢定
5304 教師兼代課
5305 身障、原住民進用
5399 其他
5401 年度考核(績)及重大獎懲
5402 平時考核及一般獎懲
5403 服務獎章、資深優良
5404 推薦表揚
5499 其他
5501 員工差假管理
5502 員工出國管理
5503 員工進修、訓練
5504 員工研習活動
5599 其他
5601 兩性平權
5602 教職員工福利及補助
5603 公、勞、健保
5604 保障暨培訓
5605 輔購住宅
5699 其他
5701 退休、撫卹
5702 退撫基金繳款
5703 補繳退輔基金年資
5704 資遣、離職
5799 其他
6101 概算、預算及追加減
6102 收支憑證
6199 其他
6201 會計報告、簿冊
6202 會計行政
6299 其他
7101 實習輔導
7102 工場管理
7103 就業輔導
7104 技藝競賽
7105 技能檢定
7106 建教技訓
7199 其他
8101 成人及推廣教育
8102 社區關係
8103 親職教育
8199 其他
8201 教師團體
8202 家長團體
8203 消費合作社
8204 校友團體
8205 其他團體
8299 其他
91 校長會議
92 縣府交辦事項
99 其他
`.trim().split('\n').map(line=>line.trim().split(' '));
  function archiveCatalog(value){
    const unique=new Map();
    for(const {cls,name} of rows(value)){
      if(/^[a-z0-9_.]{1,30}$/i.test(text(cls)) && text(name) && name.length<=100)
        unique.set(cls.trim(),name.trim());
    }
    return [...unique];
  }
  // 原站查詢只提供分類號與類目。處室分組僅用於縮短選單，不限制跨處室選用。
  // 依中和高中確認的處室分組。71、81、82 保留在全部分類，可自行加入常用。
  const officeGroups={
    '教務處':['11','12','13','14'], '圖書館':['15'],
    '學務處':['21','22','23','24','25'], '總務處':['31','32','33','34'],
    '輔導室':['41','42'], '輔導處':['41','42'],
    '人事室':['51','52','53','54','55','56','57'], '會計室':['61','62'],
    '校長室':['01','02','91','92','99']
  };
  function archiveMenu(profile,catalog=[],favorites=[]){
    const office=text(profile?.office)||defaults.office;
    const groups=Object.hasOwn(officeGroups,office)?officeGroups[office]:[];
    const all=new Map(schoolClasses);
    for(const [id,label] of catalog)all.set(id,label);
    const local=new Map();
    for(const {cls,name} of favorites)if(cls){
      if(!all.has(cls))all.set(cls,name||'自訂');
      local.set(cls,all.get(cls));
    }
    for(const [id,label] of all)if(groups.includes(id.slice(0,2)))local.set(id,label);
    return {office,all,local:local.size?local:all,filtered:!!local.size && local.size<all.size};
  }
  const fileRows = v => rows(v).map(c=>({cls:text(c.cls),name:text(c.name),caseNo:text(c.caseNo)})).filter(c=>c.cls);
  const splitKeywords=value=>text(value).split(/[、,，;；\r\n]+/u).map(s=>s.trim()).filter(Boolean);
  const ruleRows=value=>rows(value).map(r=>({keywords:splitKeywords(r.keywords).join('、'),cls:text(r.cls)}))
    .filter(r=>r.keywords && /^[a-z0-9_.-]{1,30}$/i.test(r.cls));
  // 同一來源供設定頁和判存使用。id 沿用已儲存的同類偏好，與可編輯的分類號分開。
  const archiveDefaults = [
    {id:'funds',cls:'1102',keywords:'經費、補助款、核銷、撥款、核撥、請款、結報、預算、補助金'},
    {id:'training',cls:'1109',keywords:'研習、研修、工作坊、增能、教師專業成長、教師專業發展、師資培訓、教師培訓'},
    {id:'schedule',cls:'1104',keywords:'調代課、調課、代課、排課、補課、停課、課務、課表、授課節數、授課時數'},
    {id:'contest',cls:'1106',keywords:'競賽、比賽、競技、科展、科學展覽會、奧林匹亞、徵文、徵件、學藝競賽'},
    {id:'exam',cls:'1108',keywords:'考試、段考、期中考、期末考、學測、分科測驗、統測、會考、評量、測驗、命題、閱卷、成績評定'},
    {id:'sharing',cls:'1105',keywords:'成果分享、成果發表、成果展覽、成果展示、教學分享、教學實踐分享'},
    {id:'activity',cls:'1105',keywords:'教學活動、教學觀摩、公開授課、公開觀課、教學演示、體驗活動、學習活動、教學參訪'},
    {id:'course',cls:'1103',keywords:'課程、課綱、教學計畫、教學計劃、教學研究、教學方案、課發會'}
  ];
  function baseRules(value){
    // 舊設定沒有此欄才補整套。空陣列表示此職務已刪除全部。
    if(!Array.isArray(value))return archiveDefaults.map(r=>({...r}));
    const byId=new Map(rows(value).map(r=>[r.id,r]));
    return archiveDefaults.flatMap(({id})=>ruleRows([byId.get(id)]).map(rule=>({id,cls:rule.cls,keywords:rule.keywords})));
  }
  const defaultRules=value=>JSON.stringify(value)===JSON.stringify(archiveDefaults);
  // 主旨包含任一關鍵字就套用第一個符合的分類。只比文字，不執行使用者輸入的運算式。
  const normalizeKeyword=s=>s.normalize('NFKC').toLowerCase().replace(/[\s\u200b\ufeff]/g,'');
  function keywordClass(subject,rules){
    const title=normalizeKeyword(text(subject));
    for(const rule of ruleRows(rules)){
      for(const keyword of splitKeywords(rule.keywords)){
        const term=normalizeKeyword(keyword);
        if(term && title.includes(term))return {cls:rule.cls,keyword};
      }
    }
    return null;
  }
  function validDuty(value) {
    return typeof value==='string' && !!value.trim() && value.trim().length<=32 &&
      !/[|｜{}｛｝\x00-\x1f\x7f\u2028\u2029]/.test(value);
  }
  const dutyOf=x=>validDuty(x?.duty)?{duty:x.duty.trim()}:{};
  function sanitizeConfig(raw) {
    const cfg = raw && typeof raw === 'object' ? raw : {};
    const contacts=rows(cfg.contacts).map(x=>({unit:text(x.unit), parent:text(x.parent),...dutyOf(x)}))
      .filter(x=>x.unit && x.parent && !/[\x00-\x1f\x7f|｜]/.test(x.unit+x.parent));
    const templates = rows(cfg.templates).map((t) => {
      const units = Array.isArray(t.coUnits) ? t.coUnits : [{ unit: t.coUnit, parent: t.coUnitParent }];
      const coUnits = rows(units).map(x=>{
        if (!Object.hasOwn(x,'duty')) return {unit:text(x.unit),parent:text(x.parent)};
        const duty=text(x.duty), found=contacts.filter(c=>c.duty===duty);
        // 名單遺失或業務重複時保留未完成的會辦列，不得改走陳核或用舊人員。
        return validDuty(duty) && found.length===1 ? {...found[0]} :
          {unit:'待填會辦人員',parent:'',duty};
      }).filter(x=>x.unit);
      return {
        label: text(t.label), text: typeof t.text === 'string' ? t.text : '', level: '',
        coUnits, coUnit: coUnits[0]?.unit || '', coUnitParent: coUnits[0]?.parent || '',
      };
    });
    const uiButtons = {};
    for (const key of ['post', 'save', 'email', 'sign', 'archive']) {
      if (typeof cfg.uiButtons?.[key] === 'boolean') uiButtons[key] = cfg.uiButtons[key];
    }
    return {
      version: 1, office: text(cfg.office), title: text(cfg.title),
      ...(text(cfg.draftPreset)?{draftPreset:text(cfg.draftPreset)}:{}),
      createUrl: normalizeCreateUrl(cfg.createUrl), schoolBoard: schoolConfig(cfg),
      classes:fileRows(cfg.classes),classRules:ruleRows(cfg.classRules),baseRules:baseRules(cfg.baseRules),
      ...reviewPart(cfg),
      classProfiles:rows(cfg.classProfiles).map(p=>({office:text(p.office),title:text(p.title),...reviewPart(p),
        classes:fileRows(p.classes),classRules:ruleRows(p.classRules),baseRules:baseRules(p.baseRules)}))
        .filter(p=>p.title && (p.reviewTemplates || p.classes.length || p.classRules.length || !defaultRules(p.baseRules)) && archiveKey(p)!==archiveKey(cfg)),
      templates, uiButtons,
      contacts,
      saveCopy: cfg.saveCopy !== false,
      ...(text(cfg.gmailAccount)?{gmailAccount:text(cfg.gmailAccount).toLowerCase()}:{}),
      emailGroups: rows(cfg.emailGroups).map((g) => ({ name: text(g.name), to: text(g.to) })),
      allowDecisionSend: false,
    };
  }

  // 同一命名器供下載攔截、檔案比對和 Gmail 使用。保留原檔識別碼，避免同名附件互相冒用。
  function archiveNames(no,subject,renames=[]){
    const clean=s=>Array.from(String(s||'').normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,'_')
      .replace(/\s+/g,'').replace(/\.{2,}/g,'_').replace(/^[._]+|[._。]+$/g,'')).slice(0,26).join('');
    let topic;
    try{topic=clean(root.GongwenParser?.shortTopicName({subject}));}catch{}
    topic=topic||clean(subject)||'公文';
    const stem=no+'_'+topic;
    // .100 及更早版本的檔名只用於沿用既有檔案。
    function legacyAttachment(name){
      if(/\.eml$/i.test(name))return name;
      if(name===no+'_簽辦歷程表.pdf' || name===no+'_簽辦歷程表_決行.pdf')return stem+name.slice(no.length);
      const split=name.lastIndexOf('.');
      if(split<1)return name;
      const ext=name.slice(split),base=name.slice(0,split),m=base.match(/^(\d{5,})[_-](.*[\u3400-\u9fff].*)$/);
      const label=m?m[2]+'_'+m[1]:base;
      const named=stem+'_附件_'+label+ext;
      return named.length<=118 && !/\s|\.\.|[\u202a-\u202e\u2066-\u2069]/.test(label) ? named : name;
    }
    const names=new Map();
    if(Array.isArray(renames) && renames.length<=110){
      for(const pair of renames){
        if(!Array.isArray(pair) || pair.length!==2)continue;
        const [source,target]=pair;
        if(typeof source!=='string' || typeof target!=='string' ||
           /[\\/:*?"<>|\x00-\x1f\u007f\u202a-\u202e\u2066-\u2069]|\.\.|^\./.test(target) ||
           !/\.[a-z0-9]{2,5}$/i.test(target) || target.slice(target.lastIndexOf('.'))!==source.slice(source.lastIndexOf('.')))continue;
        names.set(source.normalize('NFC').toLowerCase(),target);
      }
    }
    function attachment(name){
      if(name===no+'_簽辦歷程表.pdf' || name===no+'_簽辦歷程表_決行.pdf')return name.slice(no.length+1);
      return names.get(name.normalize('NFC').toLowerCase()) || name;
    }
    return {stem,topic,original:'原函.pdf',history:'簽辦歷程表.pdf',attachment,legacyAttachment};
  }
  // 清單僅接收固定階段代號，避免把 SPEED 的意見、姓名、附件及例外內容帶回清單。
  const signStops=Object.freeze({
    hidden:'SPEED 頁面已切到背景',
    changed:'文號、原函或編輯頁已變更',
    interrupted:'交接期間偵測到操作或編輯狀態改變',
    covered:'SPEED 原頁仍被遮住',
    invalid:'清單工作已失效或設定已變更',
    field:'個人意見欄尚未就緒',
    entry:'找不到唯一可用的簽辦入口',
    returned:'未讀到會畢案的原擬辦',
    returnDraft:'未讀到會畢案的原擬辦',
    portal:'未取得新北下載區清單或原檔，請核對附件下載區',
    portalUpload:'未能確認參考附件已上傳，請檢查本案附件視窗與未存意見',
    portalSave:'已要求補附，未能確認存檔後的附件，請核對原頁，勿重複上傳',
    letter:'原函或文號未能核對',
    draft:'原擬辦或簽辦對象未能核對',
    route:'未能開啟流程或找到傳送對象',
    coWindow:'已按會辦，未能接續本次會辦視窗',
    coList:'會辦窗既有人員與本次名單不符或無法核對，已保留原名單',
    coPerson:'會辦窗未能核對處室或人員',
    coClosed:'本次會辦視窗已關閉',
    coChanged:'開啟會辦後原頁或會辦欄位有變動',
    existing:'已有其他陳核或會辦視窗',
    error:'SPEED 交接時發生錯誤'
  });
  // 回報只組合固定文案、版本和已知階段，不讀頁面文字、網址、姓名或公文欄位。
  const reportPages={help:'使用回饋',speed:'SPEED 原函',list:'清單簽辦',archive:'判存',notice:'校網試填',mail:'寄信',files:'存檔'};
  const reportStages={notice:'試填',files:'下載',archive:'歸檔註記',mail:'建立草稿',speed:'原函處理',list:'簽辦交接'};
  const reportCodes=new Set(['noReceiver','duplicate','heading','loading','busy','existing','letter','attachments','noHistory',
    'history','folder','original','download','ambiguous','size','identity','unavailable','gmail','partial','restricted','unstable','unreadable']);
  // 問題回報只複製固定詞彙，絕不帶出校網回覆、檔名或自訂分類。
  const noticeIssues=[
    ['panel','檢查校網新稿','未辨識到可填入的新稿',/請先登入校網公告模組|請核對右側|新稿或核對狀態/],
    ['category','選取公告分類','未取得指定分類',/公告分類尚未|讀取分類|分類代碼|指定的公告分類/],
    ['entry','開啟新增公告','未取得新增按鈕',/找不到新增入口/],
    ['draft','載入新增資訊','空白表單或編輯器尚未就緒',/新增資訊尚未|新稿未就緒|無法核對新稿|新稿操作區|新稿欄位|詳細說明」/],
    ['occupied','保留現有新稿','已有內容或附件，未覆寫',/新稿已有|已經有標題|不會覆寫/],
    ['session','登入與分頁','校網登入或分頁尚未接續',/登入|一個校網後台|一個公告模組/],
    ['module','進入公告模組','未能連接公告模組',/公告模組|校網後台未連線/],
    ['attachment','帶入附件','附件連線或選檔未完成',/附件/],
    ['fields','試填公告欄位','校網欄位未完成試填',/欄位長度|已處理|日期、時分/],
    ['pending','試填交接','已有試填進行中',/已有試填/],
    ['reply','接收試填結果','未收到完整結果，請先查看新稿',/未回應|試填結果|連線中斷/],
    ['unknown','校網試填交接','未取得具體原因，請補充畫面提示',/^$/],
    ['changed','試填交接','頁面或工作已變更',/變更|改變|失效|取消/]
  ];
  function noticeReason(result){
    if(reportCodes.has(result?.code))return result.code;
    if(!result)return 'reply';
    return noticeIssues.find(item=>item[3].test(result.message||''))?.[0] || 'unknown';
  }
  function problemText(area,reason){
    const name=Object.hasOwn(reportPages,area)?reportPages[area]:'使用回饋';
    let version='';
    try{version=root.chrome?.runtime?.getManifest?.().version;}catch{}
    const sign=(area==='speed' || area==='list') && typeof reason==='string' && Object.hasOwn(signStops,reason);
    const issue=area==='notice' && noticeIssues.find(item=>item[0]===reason);
    const code=issue||sign||reportCodes.has(reason)||(area==='mail' && ['connection','changed','prepare'].includes(reason))?reason:'';
    const step=issue?issue[1]:sign?signStops[reason]:Object.hasOwn(reportStages,area)?reportStages[area]:'';
    return ['【新北版公文小幫手】'+(/^\d+(?:\.\d+){1,3}$/.test(version)?' v'+version:''),
      '功能　'+name,...(step?['停止位置　'+step+(code?'（'+code+'）':'')]:[]),
      '操作步驟　','遇到的情況　'+(issue?issue[2]:''),'請勿附上公文內容、文號、姓名或登入資訊。'].join('\n');
  }
  function problemButton(parent,area,reason){
    const doc=parent.ownerDocument;
    const b=doc.createElement('button');
    b.type='button';b.className='gw-copy-problem';b.textContent='複製問題資訊';
    b.title='只複製版本和功能資訊，貼給校內維護者即可，不會自動傳送';
    b.addEventListener('click',async e=>{
      e.stopPropagation();e.preventDefault();
      if(!e.isTrusted || !b.isConnected)return;
      const message=problemText(area,reason);
      try{
        await root.navigator.clipboard.writeText(message);
        b.textContent='已複製，可貼給維護者';
      }catch{
        const field=doc.createElement('textarea');
        field.readOnly=true;field.value=message;field.rows=5;
        field.setAttribute('aria-label','請手動複製問題資訊');
        b.replaceWith(field);field.select();
      }
    });
    parent.append(b);
    return b;
  }
  root.GW_EDITION = {
    problemText,problemButton,noticeReason,
    archiveKey, archiveCatalog, archiveMenu, baseRules, keywordClass, splitKeywords, catalogKey:'ntpcArchiveCatalogV1',
    signStop:code=>typeof code==='string' && Object.hasOwn(signStops,code) ? signStops[code] : '',
    archiveNames,
    id: 'ntpc-chshs',
    stage: 16,
    label: '新北版',
    documentUrl: 'https://doc2-4.ntpc.gov.tw/ntpc_sod20/OdMainFrame.aspx',
    defaultCreateUrl: RPAGE,
    // RPage 選擇「公告模組」後會在同一頁加上這個片段。設定仍只儲存固定入口。
    announcementHash: '#mobilercgptmt',
    normalizeCreateUrl,schoolPattern,schoolScripts,schoolTopics,schoolTopic,schoolConfig,announcementNumber,readSchoolCategories,
    // 外站直連僅接受無參數、無登入資訊的公立機關或學校靜態檔案。
    publicAttachment(input) {
      if(typeof input!=='string'||!/^[a-z]+:\/\/[a-z0-9.-]+\//i.test(input)||
        /[\\\x00-\x20]|%(?:25|2f|5c|3f|23|2e)|\/\.{1,2}\//i.test(input))return null;
      try {
        const url=new URL(input);
        if(url.protocol!=='https:' || url.username || url.password || url.port ||
          !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:edu\.tw|gov\.tw|org\.tw|org)$/i.test(url.hostname) ||
          /^(?:doc[\d-]*|govcloud|cloud\d*)\.ntpc\.gov\.tw$/i.test(url.hostname) ||
          /(^|\.)(?:auth|login|sso|mail|admin|vpn|account|webmail)\./i.test(url.hostname))return null;
        const path=decodeURIComponent(url.pathname).normalize('NFC');
        url.hash='';
        if(/(?:^|\/)(?:login|sso|auth|logout|delete|submit|update|save|admin|private|account)(?:[./]|$)/i.test(path) ||
           /[?&](?:token|ticket|session|password|key|pin|code|sid)(?:=|&|$)/i.test(url.search) || /驗證碼|密碼/.test(path))return null;
        const queryName=['filename','fileName','file','name'].map(k=>url.searchParams.get(k)).find(n=>n && /\.[a-z0-9]+$/i.test(n));
        const name=queryName||path.split('/').pop();
        if(!/^[^ .][^/\\:*?"<>|\x00-\x1f]*\.(?:pdf|docx?|xlsx?|pptx?|od[tfspg]|epub|md|tex|pages|numbers|key|flac|ogg|avif|mkv|srt|vtt|gpx|kml|aac|rtf|txt|csv|tsv|ics|ppsx?|potx|dotx|xltx|tiff?|heic|mp3|mp4|m4a|wav|mov|avi|webm|zip|rar|7z|png|jpe?g|gif|webp|bmp|json|xml|tar|gz|bz2|m4v|opus|dxf|dwg|psd|ai|indd|pub|eml|msg)$/i.test(name) ||
            /\.(?:exe|html?|js|vbs|cmd|bat|scr|lnk|msi|docm|xlsm|pptm)\./i.test(name))return null;
        return {url:url.href,name:'外站_'+name};
      } catch { return null; }
    },
    sanitizeConfig, validDuty, directors, directorProfile, reviewTemplates,
    openOptionsOnInstall: true,
    suggested: TEMPLATES,
    chiefPreset: { office: '教務處', title: '資訊組長', classes: [], templates: INFO_TEMPLATES },
    defaults,
    // 保留舊分類供原設定移轉及本機文字預覽。發布開關與校網設定分開。
    announcement: {
      categories: legacyCategories,
      defaultMode: 'preview',
      preview: { label: '試填公告', attach: false, submit: false },
      publish: Object.freeze({ label: '正式發布', attach: true, submit: true, requiresExplicitClick: true, enabled: true, verified: false }),
      enabled: true,
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
