/*
 * 便簽簽辦範本與檔號（兩版共用）
 * 預設值來自 edition.js。新北版可先編輯擬稿，不預填檔號及決行層級。
 * 使用者在「我的設定」存過的 gwConfig（chrome.storage.local）優先；讀到後「原地替換」陣列內容，
 * edms.js 等程式拿到的是同一個陣列，所以替換後不用重新取得。
 * 範本欄位：label 按鈕名稱、text 填入便簽的內容（可多行，{活動}{時間} 會從來文自動帶入）、
 *          level 決行層級、coUnit 會辦對象（選填）、coUnitParent 會辦對象所屬單位（會辦個人時填）
 */
(function (root) {
  'use strict';
  const E = root.GW_EDITION || {};
  const D = E.defaults || {};
  const localDrafts = E.id === 'ntpc-chshs';
  function normCoUnits(t) {
    if (t && Array.isArray(t.coUnits)) {
      return t.coUnits
        .map((x) => ({ unit: String(x && x.unit || '').trim(), parent: String(x && x.parent || '').trim() }))
        .filter((x) => x.unit);
    }
    const u = String(t && t.coUnit || '').trim();
    const p = String(t && t.coUnitParent || '').trim();
    return u ? [{ unit: u, parent: p }] : [];
  }
  function normTemplate(t) {
    const coUnits = normCoUnits(t);
    const first = coUnits[0] || { unit: '', parent: '' };
    return {
      label: String(t && t.label || '').trim(),
      text: String(t && t.text || ''),
      level: localDrafts ? '' : (t && t.level) || '第二層決行',
      coUnit: first.unit,
      coUnitParent: first.parent,
      coUnits,
    };
  }
  const copy = (a) => (a || []).map((x) => ({ ...x }));
  const templates = (D.templates || E.suggested || []).map((t) => normTemplate(t));
  const classes = copy(D.classes);
  root.GW_SUGGESTED_TEMPLATES = E.suggested || [];
  root.GW_SIGN_TEMPLATES = templates;
  root.GW_FILE_CLASSES = classes;
  root.GW_DRAFT_READY = templates.length > 0;
  root.GW_CONFIGURED = !localDrafts && !!D.configured && templates.length > 0 && classes.length > 0;
  root.GW_PROFILE = { office: D.office || '', title: D.title || '' };
  root.GW_CO_SUMMARY = (t) => {
    const list = normCoUnits(t);
    if (!list.length) return '';
    return '＋會辦' + [...new Set(list.map((x) => x.parent || x.unit))].join('、');
  };

  // 沿用 edms-main.js 的 parseIncoming、nameFromSubject 和 pickTime 判讀順序。
  // 新北只處理呼叫者已核對的文字。缺欄或場次不明時保留變數，讓填入前的檢查攔下。
  const EVENT = /活動|研習|會議|課程|說明會|講座|工作坊|研討會|論壇|營隊|典禮|比賽|競賽|座談|觀摩|培訓|訓練|發表|分享|交流|參訪|大會|年會|宣導|講習/;
  const DEADLINE = /申請|報名|收件|截止|繳交|繳件|徵件|受理|投稿|上傳|填報|送件|期限|填寫|回覆|回傳|公告|即日起|限辦|依據|字第|發文|收文|函送|報到|開放登記/;
  const PRIVATE = /聯絡|連絡|聯繫|洽詢|諮詢|請洽|電話|分機|傳真|手機|信箱|電子郵件|專線|承辦人|姓名|老師|先生|女士|小姐|簽核|擬辦|遮蔽|[{}｛｝@＠<>]|https?:|[0０][\d０-９()\s－-]{8,}|\d{9,}/i;
  const unique = values => new Set(values).size === 1 ? values[0] : '';
  function eventName(subject, body) {
    const clean = s => s.trim().replace(/^[「『](.*)[」』]$/, '$1').trim();
    const explicit = [...body.matchAll(/(?:活動|研習|工作坊|會議|課程|講座|營隊|研討會|論壇|競賽|說明會)名稱[ \t　]*[：:][ \t　]*([^，,。；;\n]+)/g)];
    const quotes = [...subject.matchAll(/[「『]([^「」『』\n]+)[」』]/g)];
    let name;
    if (explicit.length) name = unique(explicit.map(m => clean(m[1])));
    else if (quotes.length) {
      name = unique(quotes.map(m => clean(m[1])));
      if (!EVENT.test(name + subject) && !/辦理|舉辦|召開|參加|報名/.test(subject)) return '';
    } else {
      const s = subject.replace(/^(?:主旨[：:]|轉知|檢送|函轉|檢附|有關|關於|惠請|敬請|請|為)+/, '');
      const tail = s.match(/(?:辦理|舉辦|召開|主辦)(?:之|的)?(.+)/)?.[1] || s;
      name = clean(tail.split(/一案|乙案|事宜|，|,|。/)[0]);
      if (!EVENT.test(name) || DEADLINE.test(name) || /[「」『』]|訂於|將於|名單|名冊/.test(name)) return '';
    }
    return name.length >= 2 && name.length <= 80 && !PRIVATE.test(name) &&
      !/^(?:待定|未定|待確認|另行通知|詳見附件|如附件)$/.test(name) ? name : '';
  }

  const DATE = /(?<![\d/])(?:(?:\d{2,4}年)?\d{1,2}月\d{1,2}日|(?:\d{2,4}\/)?\d{1,2}\/\d{1,2}(?![\d/]))/g;
  const CLOCK = /(?:上午|下午|中午|晚上|凌晨)?\d{1,2}(?:[時點](?:\d{1,2}分?)?|:\d{2})/;
  const PERIOD = new RegExp('^(' + CLOCK.source + ')(?:起?(?:至|到|~|～|-|－|–|—)(' + CLOCK.source + ')(止)?)?');
  function validDay(date) {
    const [d, m, y] = date.match(/\d+/g).reverse().map(Number);
    // 月日未載明年份時只檢查可能性，不推算本年或下一年。
    const year = y == null ? 2000 : y < 1000 ? y + 1911 : y;
    const value = new Date(Date.UTC(year, m - 1, d));
    return y !== 0 && value.getUTCMonth() === m - 1 && value.getUTCDate() === d;
  }
  function minutes(clock, pm = false) {
    let [h, m = 0] = clock.match(/\d+/g).map(Number);
    if (h > 23 || m > 59 || (/^\D/.test(clock) && (h > 12 || !h))) return -1;
    if (/^(?:下午|晚上)/.test(clock) || (pm && /^\d/.test(clock))) {
      if (h < 12) h += 12;
    } else if (/^(?:上午|凌晨)/.test(clock) && h === 12) h = 0;
    return h * 60 + m;
  }
  function eventTime(subject, body) {
    const source = (subject + '\n' + body).replace(/[０-９：／]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
      .replace(/\r\n?/g, '\n').replace(/\n(?=\d+[年月日時分]|[分日至起止期]|時(?!間)|[一二三四五六日][）)]|上午|下午|中午|晚上)/g, '')
      .replace(/(\d日(?:[（(](?:星期|週|周)?[一二三四五六日天][）)])?)[，,]\s*(?:時間[:為]?|(?=上午|下午|中午|晚上|\d{1,2}[時:]))/g, '$1');
    const found = [];
    let blockedHeading = false;
    for (const clause of source.split(/[\n，,。；;]/)) {
      const line = clause.trim().replace(/[ \t　]+/g, ' ');
      const compact = line.replace(/ /g, '');
      if (!compact) continue;
      const blocked = DEADLINE.test(compact) || PRIVATE.test(compact);
      const underBlockedHeading = blockedHeading;
      blockedHeading = blocked && compact.endsWith(':');
      if (blocked || /延期|取消|改期|原訂|暫定|另行通知/.test(compact)) continue;
      if (found.length && /^(?:或|及|另)?(?:上午|下午|中午|晚上|\d{1,2}[時:])/.test(compact)) return '';
      const dates = [...line.matchAll(DATE)];
      if (!dates.length) continue;
      const [date] = dates[0];
      const before = line.slice(0, dates[0].index).replace(/\s/g, '');
      const after = line.slice(dates[0].index + date.length).replace(/\s/g, '');
      const label = before.replace(/^[（(]?[一二三四五六七八九十\d]+[）、.)]/, '');
      if (underBlockedHeading && !EVENT.test(label)) continue;
      const explicit = /^(?:時間|日期|時段|辦理時間|辦理日期|開會時間|開會日期):$/.test(label) ||
        (EVENT.test(label) && /(?:時間|日期|時段|場次|梯次)[:為]?$/.test(label));
      const planned = /於$/.test(before) && !/(?:請|務必|並)於$/.test(before) &&
        (EVENT.test(before) || /辦理|舉辦|召開|進行/.test(after) || (/(?:訂|定|將|預計)於$/.test(before) && EVENT.test(subject)));
      if (!explicit && !planned) continue;
      if (dates.length !== 1 || !validDay(date)) return '';
      const week = after.match(/^[（(](?:星期|週|周|禮拜)?[一二三四五六日天][）)]/)?.[0] || '';
      // 原函有時混用「下午」與 24 小時制，例如上午10時-下午16時。
      // 只正規化有時分單位且能明確換算的鐘點，日期和其他數字原樣保留。
      const rest = after.slice(week.length)
        .replace(/(下午|晚上)(1[3-9]|2[0-3])(?=[時點:])/g,(_,part,h)=>part+(Number(h)-12))
        .replace(/([時點分\d])[-－–—](?=下午|晚上)/g,'$1至');
      const period = rest.match(PERIOD);
      const clock = period?.[0] || '';
      const suffix = rest.slice(clock.length);
      if (/^(?:[以之]?前|止|起|至|到|或|及|、|同月|同年|[（(\d:分時~～－–—-]|上午|下午|中午|晚上)/.test(suffix) ||
          CLOCK.test(suffix)) return '';
      if (period) {
        const start = minutes(period[1]);
        if (start < 0 || (period[2] && minutes(period[2], start >= 720) <= start)) return '';
      }
      const separator = date.includes('/') && !week && clock ? ' ' : '';
      const value = date + week.replace('(', '（').replace(')', '）') + separator + clock;
      found.push({ date, clock, value });
    }
    // 主旨只寫日期，說明再補同日時間時採較完整的一筆。不同日期或時段不替使用者選擇。
    if (!unique(found.map(item => item.date))) return '';
    const timed = found.filter(item => item.clock);
    return unique((timed.length ? timed : found).map(item => item.value));
  }
  root.GW_EXPAND_TEMPLATE = (text, subject, body) => {
    if (typeof text !== 'string') return '';
    if (!/[{｛](?:活動|時間)[}｝]/.test(text)) return text;
    const title = typeof subject === 'string' ? subject.trim() : '';
    const source = typeof body === 'string' ? body : '';
    const name = eventName(title, source), time = eventTime(title, source);
    return text.replace(/\{活動\}|｛活動｝|\{時間\}|｛時間｝/g, key => (key.includes('活動') ? name : time) || key);
  };

  // 簽辦前先檢查：會辦對象還是內建的範例字就一定送不出去。回傳「要帶老師去設定頁改哪一格」，沒問題回傳 null
  const DEMO_UNIT = /請改姓名|範例|待填/;
  root.GW_CHECK_CO = (t) => {
    const bad = normCoUnits(t).find((x) => DEMO_UNIT.test(x.unit));
    if (!bad) return null;
    return { field: 'unit', tpl: String(t.label || ''), unit: bad.unit, msg: `「${bad.unit}」是範例字，請改成貴校實際會辦對象的全名` };
  };

  // 共用範本的 coUnits 格式。選單可顯示跨處室的同名選項，實際選取時仍要能逐一辨識。
  function validSelection(rows) {
    if (!Array.isArray(rows)) return false;
    const names = new Map(), codes = new Set();
    for (const row of rows) {
      const unit = row?.unit, parent = row?.parent;
      if (typeof unit !== 'string' || typeof parent !== 'string' || !unit || !parent ||
          unit.trim() !== unit || parent.trim() !== parent || unit === parent ||
          /請改姓名|範例|待填|未指定|[{}｛｝|｜\x00-\x1f\x7f\u2028\u2029]/.test(unit + parent)) return false;
      const id = /^([a-z]{2}\d{4})_([^_]+)$/i.exec(unit);
      const name = id ? id[2] : unit, code = id?.[1].toLowerCase();
      if ((!id && unit.includes('_')) || (code && codes.has(code)) ||
          (names.has(name) && !(code && names.get(name)))) return false;
      names.set(name, code);
      if (code) codes.add(code);
    }
    return true;
  }

  function mergeContacts(contacts, list = []) {
    const seen = new Set(), assigned = new Set(), result = [];
    function include(row) {
      if (typeof row?.unit !== 'string' || typeof row?.parent !== 'string') return;
      const person = { unit: row.unit.trim(), parent: row.parent.trim() };
      if(E.validDuty?.(row.duty)) person.duty=row.duty.trim();
      const who=JSON.stringify([person.parent,person.unit]);
      if(!person.duty && assigned.has(who))return;
      const key=JSON.stringify([who,person.duty]);
      if (seen.has(key) || !validSelection([person])) return;
      seen.add(key);
      assigned.add(who);
      result.push(person);
    }
    if (Array.isArray(contacts)) contacts.forEach(include);
    if (Array.isArray(list)) for (const t of list) normCoUnits(t).forEach(include);
    return result;
  }
  const contacts = mergeContacts(D.contacts, templates);
  if (localDrafts) {
    root.GW_NTPC_CONTACTS = contacts;
    root.GW_NTPC_VALID_SELECTION = validSelection;
    root.GW_NTPC_MERGE_CONTACTS = mergeContacts;
  }

  // 按鈕偏好只影響顯示。簽辦、校網提交、歸檔都由各自的工作流程核對。
  const DEFAULT_UI_BUTTONS = { post: true, save: true, email: true, sign: true, archive: true };
  function normUiButtons(u) {
    const out = { ...DEFAULT_UI_BUTTONS };
    if (u && typeof u === 'object') {
      for (const k of Object.keys(DEFAULT_UI_BUTTONS)) {
        if (typeof u[k] === 'boolean') out[k] = u[k];
      }
    }
    return out;
  }
  function normalizeEmailList(raw) {
    return String(raw || '')
      .replace(/[，、；;\r\n]+/g, ', ')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .join(', ');
  }
  function normEmailGroups(arr) {
    if (!Array.isArray(arr)) return [];
    return arr
      .map((g) => ({
        name: String((g && g.name) || '').trim().slice(0, 30),
        to: normalizeEmailList((g && g.to) || '').slice(0, 500),
      }))
      .filter((g) => g.name && g.to)
      .slice(0, 10);
  }
  root.GW_DEFAULT_UI_BUTTONS = DEFAULT_UI_BUTTONS;
  root.GW_UI_BUTTONS = normUiButtons(D.uiButtons);
  root.GW_EMAIL_GROUPS = normEmailGroups(D.emailGroups);
  root.GW_ALLOW_DECISION_SEND = !localDrafts && !!D.allowDecisionSend;
  root.GW_NORM_EMAIL_GROUPS = normEmailGroups;
  root.GW_NORM_EMAIL_LIST = normalizeEmailList;

  // 純本機關鍵字推薦簽辦範本（零 AI、零外部上傳，只看主旨跟範本關鍵字比對）
  const RECOMMEND_GROUPS = [
    { tpl: /研習|開會|會議|出席|派員|公假|出差|培訓|增能|說明會/, subj: /開會|會議|說明會|研習|工作坊|講座|座談|研討|增能|培訓|觀議課|觀摩|出席|公假|派員|場次|議程/, reason: '主旨含研習／會議' },
    { tpl: /公告|周知|週知|轉知|宣導|校網|發布/, subj: /轉知|宣導|公告|週知|周知|廣為|函轉|簡章|比賽|競賽|徵選|徵文|活動|展覽|夏令營|冬令營|海報|報名/, reason: '主旨含轉知／活動公告' },
    { tpl: /填報|調查|統計|名冊|核報|回報|彙整|繳交/, subj: /填報|調查|統計|名冊|回報|彙整|檢送資料|繳交|名單|清冊/, reason: '主旨含填報／調查' },
    { tpl: /經費|補助|核銷|請款|採購|預算|動支/, subj: /經費|補助|核銷|撥款|請款|預算|採購|發票|領據|動支/, reason: '主旨含經費／核銷' },
    { tpl: /存查|閱|知悉|備查|簽核|核定/, subj: /核定|同意|備查|知悉|函復|復如/, reason: '主旨含核定／備查' },
    { tpl: /如擬|陳\s*鈞長|核示|擬同意/, subj: /簽請|核示|擬辦|陳核|同意|核准/, reason: '適合主管核示／如擬' },
    { tpl: /無意見|敬悉|配合辦理|同意會辦|會辦/, subj: /會辦|受會|配合|協辦|共同辦理|會銜/, reason: '適合受會／會核意見' },
    { tpl: /公[（(]?差[）)]?假|差勤|同意公/, subj: /公假|公差|出差|請假|差勤|研習.*假/, reason: '適合差勤／公假會核' },
  ];
  // 先核對校內範本標題，避免混合主旨只匹配「轉知」。
  // 規則依明確的辦理動作優先，其次才看活動類型。沒有對應範本時沿用原版評分。
  const teachingHints = [
    ['公假申請', /公假|公[（(]?差[）)]?假|差勤登記/],
    ['敘獎', /敘獎|獎勵名冊|記功|嘉獎/],
    ['經費核結', /核結|核銷|結報|經費|請款/],
    ['課務安排', /調課|代課|補課|停課|課務|排課|課表/],
    ['派員出席', /派員|指派.{0,6}(?:出席|參加)|派代表|出席會議/],
    ['資料填報', /填報|填復|調查表|彙報|填寫.{0,6}表單/],
    ['課程計畫', /課程計畫|課程計劃|課程發展委員會|課發會/],
    ['教師研習', /教師研習|研習|增能|工作坊|研討會|講座/],
    ['學生競賽', /競賽|比賽|賽事|徵件|徵文|科展/],
    ['一般存查', /存查|備查|存參/],
  ];
  root.GW_RECOMMEND_TEMPLATE = (list, subject) => {
    const subj = String(subject || '').replace(/\s+/g, '');
    if (!subj || !Array.isArray(list) || !list.length) return null;
    if (localDrafts) {
      for (const [label, re] of teachingHints) {
        const hit = subj.match(re);
        if (!hit) continue;
        const index = list.findIndex((t) => t && t.label === label);
        if (index >= 0) return { index, label, reason: '主旨含「' + hit[0] + '」' };
      }
    }
    let best = null;
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (!t || !t.label) continue;
      const hay = `${t.label} ${t.text || ''}`;
      let score = 0;
      let reason = '';
      for (const g of RECOMMEND_GROUPS) {
        if (g.tpl.test(hay) && g.subj.test(subj)) {
          score += 5;
          if (!reason) reason = g.reason;
        }
      }
      // 直接比對按鈕名稱裡的連續兩字詞
      const lbl = String(t.label).replace(/[\s（）()／/、，,]/g, '');
      for (let k = 0; k + 2 <= lbl.length; k++) {
        const bi = lbl.slice(k, k + 2);
        if (bi.length === 2 && !/^(的|與|及|或|本|請|依|各|並|於)$/.test(bi) && subj.includes(bi)) {
          score += 2;
          if (!reason) reason = `符合「${bi}」`;
        }
      }
      if (score >= 4 && (!best || score > best.score)) {
        best = { index: i, label: t.label, score, reason };
      }
    }
    return best ? { index: best.index, label: best.label, reason: best.reason } : null;
  };

  // 沿用原地更新，保留現有物件參照。無效設定不得清空使用者先前的範本。
  function apply(cfg) {
    if (localDrafts) {
      root.GW_SCHOOL=E.schoolConfig(cfg);
      if (!cfg) { contacts.length = 0; root.GW_REVIEW_TEMPLATES=undefined; return; }
      const safe = E.sanitizeConfig(cfg);
      root.GW_REVIEW_TEMPLATES=safe.reviewTemplates || E.reviewTemplates?.(null,safe);
      contacts.splice(0, contacts.length, ...mergeContacts(safe.contacts, safe.templates));
      root.GW_UI_BUTTONS = normUiButtons(safe.uiButtons);
      if (Array.isArray(cfg.emailGroups)) root.GW_EMAIL_GROUPS = normEmailGroups(safe.emailGroups);
      const drafts = safe.templates.map(normTemplate).filter((t) => t.label && t.text.trim());
      if (!drafts.length) return;
      root.GW_PROFILE = { office: safe.office || D.office, title: safe.title || D.title, classRules:safe.classRules, baseRules:safe.baseRules };
      templates.splice(0, templates.length, ...drafts);
      classes.splice(0, classes.length, ...safe.classes);
      root.GW_DRAFT_READY = true;
      root.GW_CONFIGURED = false;
      root.GW_ALLOW_DECISION_SEND = false;
      return;
    }
    if (cfg && cfg.uiButtons) root.GW_UI_BUTTONS = normUiButtons(cfg.uiButtons);
    if (cfg && Array.isArray(cfg.emailGroups)) root.GW_EMAIL_GROUPS = normEmailGroups(cfg.emailGroups);
    if (cfg && typeof cfg.allowDecisionSend === 'boolean') root.GW_ALLOW_DECISION_SEND = cfg.allowDecisionSend;
    const ok = !!(cfg && Array.isArray(cfg.templates) && cfg.templates.length && Array.isArray(cfg.classes) && cfg.classes.length);
    if (!ok) return;
    root.GW_PROFILE = { office: cfg.office || '', title: cfg.title || '' };
    templates.splice(0, templates.length, ...cfg.templates.map((t) => normTemplate(t)).filter((t) => t.label && t.text));
    classes.splice(0, classes.length, ...cfg.classes.map((c) => ({
      cls: String(c.cls || '').trim(), name: String(c.name || '').trim(), caseNo: String(c.caseNo || '01').trim() || '01',
    })).filter((c) => c.cls));
    root.GW_CONFIGURED = templates.length > 0 && classes.length > 0;
  }
  root.GW_APPLY_CONFIG = apply;
  let ready = Promise.resolve();
  try {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      ready = chrome.storage.local.get('gwConfig').then((r) => apply(r && r.gwConfig)).catch(() => {});
      chrome.storage.onChanged.addListener((ch, area) => {
        if (area === 'local' && ch.gwConfig) {
          apply(ch.gwConfig.newValue);
          try { root.dispatchEvent && root.dispatchEvent(new Event('gw-config-changed')); } catch (e) { /* ignore */ }
        }
      });
    }
  } catch (e) { /* 擴充功能剛更新：用預設值 */ }
  root.GW_CONFIG_READY = ready;
})(typeof globalThis !== 'undefined' ? globalThis : this);
