// 公文清單與 RPage 共用同一份公開文字轉換。兩端都重新檢查，不接收網頁提供的 HTML。
(function (root) {
  'use strict';
  const edition = root.GW_EDITION;
  const parser = root.GongwenParser;
  if (edition?.id !== 'ntpc-chshs' || !edition.announcement?.enabled || !parser) return;
  const categories = edition.announcement.categories;
  // RPage 同時驗證一般與行動版資訊名稱。只縮短送到校網的副本，
  // 原始主旨仍用於分類、檔名、郵件與日曆。
  function rpageTitle(value) {
    const fits=text=>new Blob([text]).size<=250;
    const start=value.search(/請\s*貴\s*校|本\s*局\s*同\s*意|請\s*參\s*照/);
    // 留住活動名稱的收引號、右括號。句首就命中時保留原主旨，避免空標題。
    const prefixText=start>0 ? value.slice(0,start).replace(/[\s，,、。．.；;：:！!？?…—–－\-（(「『]+$/u,'') : '';
    const subject=prefixText||value;
    if(fits(value))return subject;
    const title=parser.buildTitle({subject}) || subject;
    if(fits(title))return title;
    let prefix='';
    const chunks=typeof Intl.Segmenter==='function'
      ? new Intl.Segmenter('zh-Hant',{granularity:'grapheme'}).segment(title) : title;
    for(const item of chunks){
      const next=prefix+(item.segment || item);
      if(!fits(next+'…'))break;
      prefix=next;
    }
    return prefix.trimEnd()+'…';
  }
  const fresh = (stamp) => {
    const age = Date.now() - stamp;
    return Number.isSafeInteger(stamp) && age >= 0 && age < 180000;
  };
  const uuid = value => typeof value === 'string' && /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/.test(value);
  function background(sender) {
    const id = root.chrome?.runtime?.id;
    return !!id && sender?.id === id && !sender.tab &&
      (!sender.url || sender.url === 'chrome-extension://' + id + '/background.js');
  }

  function publicLink(href) {
    try {
      if (!/^https?:\/\//i.test(href) || /[\s\\<>]/.test(href)) return false;
      const url = new URL(href);
      const host = url.hostname.replace(/\.$/, '');
      if (!host.includes('.') || url.username || url.password ||
          /^\[|^[\d.]+$|(?:^|\.)(?:localhost|local|internal|lan|intranet|govcloud\.ntpc\.gov\.tw|doc[\d-]*\.ntpc\.gov\.tw)$/i.test(host)) return false;
      const path = decodeURIComponent(url.pathname + url.search + url.hash);
      return !/(?:\/|^)(?:ntpc_sod20|speed30|superdesk)(?:[\/.?#]|$)|(?:session|token|password|secret|pin|ticket|signature)=[^&\s]/i.test(path);
    } catch { return false; }
  }
  const fail = message => ({ ok: false, message });
  // 只在畫面提示，公告原文與試填、發布流程不變。
  function bodyReminder(body){
    const terms=['不得公開','內部使用','簽核歷程','機密','密件','限閱','限制閱覽'].filter(word=>body.includes(word));
    for(const term of ['個人意見','擬辦'])if(body.includes(term+'：') || body.includes(term+':'))terms.push(term);
    return terms.length?'內文含「'+terms.join('」、「')+'」。發布前請確認這些內容適合公開。':'';
  }
  function prepare(data, available=categories) {
    if (!data || !['title', 'body', 'mode', 'code'].every(k => typeof data[k] === 'string') ||
        Object.keys(data).length !== 4 || !Object.hasOwn(available, data.code) ||
        !['text', 'html'].includes(data.mode)) return fail('請指定一個公告分類和內容格式。');
    let { title, body, mode } = data;
    const cleanLinks=text=>text.replace(/https?:\/\/[^\s，。、；（）「」<>"']+/gi,token=>{
      const url=token.replace(/[.,;]+$/,'');
      return publicLink(url.normalize('NFKC'))?token:'【連結已略過，請核對】'+token.slice(url.length);
    });
    title=cleanLinks(title);
    body=cleanLinks(body);
    if (!title.trim() || !body.trim() ||
        /[\x00-\x1f<>]/.test(title) || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(body))
      return fail('請填寫公開標題和內文。');
    const raw = (title + '\n' + body).normalize('NFKC');
    if(/doc2-attach\.ntpc\.gov\.tw|驗證碼:/i.test(raw.replace(/\s/g,'')))return fail('公告不可包含附件下載區的驗證資料。');
    if (/(?:javascript|data|vbscript|blob|file|ftp|chrome-extension)\s*:|\\{2}|(?:doc[\d-]*|govcloud)\.ntpc\.gov\.tw|\/(?:ntpc_sod20|speed30)\//i.test(raw) ||
        (mode === 'text' && /<\/?[a-z][^>]*>/i.test(body)))
      return fail('請使用公開的網頁連結，純文字模式不可含標記。');
    const lines = body.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
      .map(text => ({ level: parser.markerLevel(text), text }));
    const g = { subject: title, sectionOrder: ['主旨', '說明'], paragraphs: { 說明: lines }, links: [] };
    const html = parser.buildHtml(g);
    const template = document.createElement('template');
    template.innerHTML = html;
    const links = [...template.content.querySelectorAll('a')].map(a => a.getAttribute('href'));
    return { ok: true, title, value: mode === 'html' ? html : body.replace(/\r\n?/g, '\n'), links, html };
  }
  // 只把已辨識的活動欄位交給原解析器，避免回頭從主旨或其他段落拾取行政期限。
  const adminDate = /報名|截止|截至|限辦|限期|期限|回[覆復報傳]|填[報復覆寫]|繳[交回費]|收件|提報|送達|發文|發函|來文|依據|函示|(?:日|時|分)(?:以前|前(?!往)|止)/;
  const datePattern = /(?<!\d)(?:\d{2,4}年)?\d{1,2}月\d{1,2}日/g;
  const timeField = /^(開會|會議|研習|活動|辦理|上課|講座|舉辦)?(?:日期(?:及時間)?|時間|日期時間|時段):/;
  const venueField = /^(開會|會議|研習|活動|辦理|上課|講座|舉辦)?(?:地點|場地):/;
  const clock = /\d{1,2}[時點:]/;
  function calendarFields(g) {
    const times = [], places = [];
    const rank = (field, section) => field && (/^(開會|會議)/.test(field[0]) || section==='會議資訊')
      ? 4 : field?.[1] ? 3 : field ? 2 : 0;
    const parse = (raw, section) => {
      if (typeof raw !== 'string') return;
      // 同句中的報名、活動時間與地點可以分屬不同子句。保留跨逗號的日期和時段。
      const parts = raw.normalize('NFKC').replace(/https?:\/\/[^\s,;。]+/gi,'')
        .replace(/(?<=[\d日時分點)])\s+(?=(?:開會|會議|研習|活動|辦理|上課|講座|舉辦)?(?:地點|場地|日期|時間)\s*:)/g,';')
        .split(/[\n;。]|,(?!\s*(?:(?:上午|下午|中午|晚上|凌晨|傍晚)\s*)?\d{1,2}\s*[時點:])/);
      for (const part of parts) {
        const line = part.trim().replace(/^(?:(?:[一二三四五六七八九十百甲乙丙丁戊己庚辛壬癸]+[、.]|\d{1,2}(?:、|\.(?!\d))|\([一二三四五六七八九十百\d]+\))\s*)+/, '');
        // 先分開純數字的日期和時間，避免「6/1 14:00」在移除空白後變成 6 月 11 日。
        const compact = line.replace(/(?<!\d)(\d{2,4})[./-](\d{1,2})[./-](\d{1,2})(?!\d)/g,
          '$1年$2月$3日').replace(/\s/g,'');
        const place = compact.match(venueField);
        if (place) {
          const value = line.slice(line.indexOf(':')+1).trim();
          if (value) places.push({rank:rank(place,section),value});
          continue;
        }
        if (adminDate.test(compact)) continue;
        const field = compact.match(timeField);
        const value = compact.slice(field?.[0].length || 0);
        const matches = value.match(datePattern) || [];
        if (!matches.length) {
          const last = times.at(-1);
          if (field && clock.test(value) && last?.section===section && last.dateOnly && last.value) {
            last.value += value;
            last.dateOnly = false;
          }
          continue;
        }
        const priority = rank(field,section) || (/會議|開會|活動|研習|講座|說明會|競賽|訂於|舉辦|辦理|舉行/.test(value) ? 1 : 0);
        const date = matches[0];
        const tail = value.slice(value.indexOf(date)+date.length);
        times.push({rank:priority, section, dateOnly:field && !clock.test(tail),
          value:matches.length===1 ? date+tail : null});
      }
    };
    for (const [section,rows] of Object.entries(g?.paragraphs || {})) {
      if (Array.isArray(rows)) for (const row of rows) parse(row?.text, section);
    }
    if (!times.length) parse(g?.subject,'主旨');
    const unique = rows => {
      const top = rows.reduce((max,row)=>Math.max(max,row.rank),-1);
      const values = new Set(rows.filter(row=>row.rank===top).map(row=>row.value));
      return values.size===1 ? [...values][0] : null;
    };
    return {when:unique(times), where:unique(places)};
  }

  // 沿用原解析器組裝連結，排除不存在的日期及結束時間早於開始的區間。
  function calendar(g) {
    const {when,where} = calendarFields(g);
    if (!when) return null;
    const info = [{text:'開會時間：'+when}];
    const fields = {date:g.date,paragraphs:{會議資訊:info}};
    // 先確認候選本身能成立，再傳入標題。原解析器遇無效日期會改從主旨取日期。
    const candidate = parser.buildCalendarUrl(fields);
    if (!candidate || (clock.test(when) && !candidate.hasTime)) return null;
    if (where) info.push({text:'開會地點：'+where});
    const event = parser.buildCalendarUrl({...fields,subject:typeof g.subject==='string' ? g.subject : ''});
    if (!event) return null;
    const dates = new URL(event.url).searchParams.get('dates')?.split('/');
    if (dates?.length !== 2 || dates[0].length !== dates[1].length || dates[0] >= dates[1]) return null;
    for (const stamp of dates) {
      const p = /^(\d{4})(\d{2})(\d{2})(?:T([01]\d|2[0-3])[0-5]\d00)?$/.exec(stamp);
      if (!p) return null;
      const day = new Date(Date.UTC(+p[1], +p[2]-1, +p[3]));
      if (day.getUTCFullYear() !== +p[1] || day.getUTCMonth()+1 !== +p[2] || day.getUTCDate() !== +p[3]) return null;
    }
    return event;
  }
  // 僅省略完整的「依據…字第…號函辦理」獨立行，絕不改動原函和有實質內容的段落。
  function publicBody(text) {
    const lines=text.split(/\r?\n/);
    const lead=lines[0].normalize('NFKC').replace(/[ \t]/g,'');
    if(!/^(?:一、)?依據?[\u3400-\u9fff]{0,32}(?:\d{2,4}年\d{1,2}月\d{1,2}日)?[\u3400-\u9fff]{1,20}字第\d{6,14}號函辦理。?$/.test(lead) ||
       /限閱|密件|機密|內部|不得公開|不公開|保密/.test(lead) || !lines.slice(1).join('').trim())return text;
    const marks='一二三四五六七八九十';
    const rest=lines.slice(1);
    const top=rest.filter(s=>/^[一二三四五六七八九十]+、/.test(s));
    if(!lead.startsWith('一、') || !top.length || !top.every((s,i)=>i<9&&s.startsWith(marks[i+1]+'、')))
      return rest.join('\n');
    return rest.map(s=>s.replace(/^([二三四五六七八九十])、/,(_,m)=>marks[marks.indexOf(m)-1]+'、')).join('\n');
  }
  // 附件網址只從校網這端手上的 PDF 取出。清單交接仍只收原本的四個欄位。
  const urlKey=url=>new URL(url).href.replace(/\/+$/,'');
  function attachmentLink(link){
    const url=link?.url;
    if(typeof url!=='string' || url.length>2048 || !publicLink(url) || /["'\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(url))return;
    let decoded;
    try{decoded=decodeURIComponent(url).normalize('NFKC');}catch{return;}
    if(/不得公開|個人意見|簽核歷程|[\x00-\x1f\u202a-\u202e\u2066-\u2069]|(?:^|[?&#])(?:access_token|id_token|sessionid|password|ticket|secret|pin|email|phone|mobile|uid|auth|key)=/i.test(decoded))return;
    const label=String(link.label||'').trim();
    return {url,label:label && label.length<=60 && !/https?:|www\.|[<>]|簽辦|[\r\n]/i.test(label) &&
      prepare({title:'附件連結',body:label,mode:'html',code:Object.keys(categories)[0]}).ok?label:''};
  }
  function includeLinks(data,extra,available){
    const base=prepare(data,available);
    if(!base.ok || !extra.length)return base;
    const seen=new Set(base.links.map(urlKey));
    const links=[];
    for(const item of extra){
      const safe=attachmentLink(item);
      if(!safe || safe.label!==item.label)return fail('請核對勾選的網址與連結文字。');
      const key=urlKey(safe.url);
      if(seen.has(key))continue;
      seen.add(key);
      links.push({...safe,from:item.from});
    }
    if(!links.length)return base;
    const lines=data.body.split(/\r?\n/).map(line=>line.trim()).filter(Boolean)
      .map(text=>({level:parser.markerLevel(text),text}));
    let html=parser.buildHtml({subject:data.title,sectionOrder:['主旨','說明'],paragraphs:{說明:lines}},{links});
    // 原版會把長網址的前綴視為重複。這時單獨產生連結區，以免漏掉兩個不同表單。
    if((html.match(/<a /g)||[]).length!==base.links.length+links.length)
      html=base.html+parser.buildHtml({subject:'',sectionOrder:[],paragraphs:{}},{links});
    const t=document.createElement('template');t.innerHTML=html;
    const anchors=[...t.content.querySelectorAll('a')];
    const output=anchors.map(a=>a.getAttribute('href'));
    if(output.length!==base.links.length+links.length || output.some(u=>!publicLink(u)) ||
       links.some((link,i)=>output[base.links.length+i]!==link.url))return fail('請核對公告連結。');
    const added=anchors.slice(base.links.length);
    const parts=added.map(a=>a.textContent+'：'+a.getAttribute('href'));
    const value=data.mode==='html'?html:data.body.replace(/\r\n?/g,'\n')+(parts.length?'\n\n'+parts.join('\n'):'');
    return {ok:true,value,html,links:output};
  }

  // 跨頁前讓清單、原函與郵件面板說明相同的下一步。這個提示不參與工作判斷。
  function showProgress(parent,kind,floating=false){
    const doc=parent.ownerDocument;
    const mail=kind==='gmail';
    const bar=doc.createElement('div');
    bar.className='gw-transfer-progress';
    bar.setAttribute('role','status');
    bar.setAttribute('aria-live','polite');
    bar.style.cssText='box-sizing:border-box;padding:11px 16px;border-radius:9px;background:#104b43;color:#fff;'+
      'text-align:left;line-height:1.55;font-family:"Microsoft JhengHei",sans-serif;font-size:15px;'+
      (floating?'position:fixed;left:50%;bottom:20px;transform:translateX(-50%);width:max-content;max-width:92vw;'+
        'pointer-events:none;z-index:2147483647;box-shadow:0 3px 15px #0003':'margin:8px 0');
    const title=doc.createElement('strong'),detail=doc.createElement('div');
    title.textContent=kind==='files'?'公文小幫手正在存檔，請稍候…':mail?'公文小幫手正在整理信件與附件，請稍候…':'公文小幫手正在準備公告與附件，請稍候…';
    detail.textContent=kind==='files'?'正在準備原函、附件與簽辦歷程。請保留視窗。':mail?'完成後會切到 Gmail 草稿。若未切換，請到 Gmail「草稿」查看，勿重複點寄信。':
      '稍後會切到校網公告頁。若未切換，請手動切到校網分頁，依提示登入或查看試填稿。';
    detail.style.cssText='font-size:14px;color:#e3f5ef';
    bar.append(title,detail);
    if(floating && kind==='notice'){
      const edit=doc.createElement('button');
      edit.type='button';edit.textContent='編輯草稿';
      edit.style.cssText='pointer-events:auto;margin-top:6px;padding:5px 12px;border-radius:6px;border:none;color:#104b43;background:white';
      edit.onclick=()=>{clear.edit=true;edit.disabled=true;detail.textContent='讀取完成後會在原函開啟草稿，按「試填公告」再跳轉。';};
      bar.append(edit);
    }
    parent.prepend(bar);
    const clear=()=>bar.remove();
    clear.update=message=>{detail.textContent=message;};
    return clear;
  }
  // 原函顯示公告草稿。手選分類或要求編輯時才等候試填。
  function noticeCard(parent,notice,categories,code,done){
    const doc=parent.ownerDocument, box=doc.createElement('section');
    box.style.cssText='position:fixed;z-index:2147483647;top:16px;left:16px;width:min(580px,90vw);box-sizing:border-box;max-height:calc(100vh - 40px);overflow:auto;background:white;color:#153934;border:2px solid #126353;border-radius:14px;padding:16px;box-shadow:0 6px 26px #0003;font:16px/1.55 system-ui;text-align:left';
    const add=(tag,text)=>{const el=doc.createElement(tag);el.textContent=text;box.append(el);return el;};
    box.className='gw-notice-card';
    const heading=add('strong','校網 · 公告草稿');heading.style.fontSize='21px';
    const close=add('button','收合');
    close.type='button';close.style.cssText='float:right;padding:3px 10px';
    close.onclick=()=>{box.remove();done({cancelled:true});};
    const manual=notice.edit || !categories[code];
    const field=(label,tag,value)=>{
      const caption=add('div',label);caption.style.cssText='font-weight:bold;margin-top:12px';
      const el=add(manual?tag:'div','');
      el.setAttribute('aria-label',label);
      if(manual)el.value=value;else el.textContent=value;
      el.style.cssText='display:block;width:100%;box-sizing:border-box;white-space:pre-wrap;overflow-wrap:anywhere;max-height:28vh;overflow:auto;font:16px/1.55 system-ui;border:1px solid #afc9c3;border-radius:7px;padding:7px';
      if(tag==='textarea')el.rows=7;
      return el;
    };
    const reminder=add('div','');
    reminder.setAttribute('aria-live','polite');
    reminder.style.cssText='background:#fff1d4;color:#753400;padding:10px;margin-top:10px;font-weight:bold';
    const title=field('公開標題','input',notice.title);
    const body=field('內容','textarea',notice.body);
    const refreshReminder=()=>{
      reminder.textContent=bodyReminder(manual?body.value:notice.body);
      reminder.hidden=!reminder.textContent;
    };
    refreshReminder();
    if(manual)body.addEventListener('input',refreshReminder);
    const tools=add('div','');tools.className='gw-notice-tools';
    const copied=add('div','');
    for(const [index,label] of ['複製內文','複製無障礙 HTML'].entries()){
      const btn=doc.createElement('button');btn.type='button';btn.textContent=label;tools.append(btn);
      btn.style.cssText='padding:6px;margin:6px 6px 0 0;color:#104b43';
      btn.onclick=async()=>{
        const content=manual?body.value:notice.body;
        const data=index?prepare({title:manual?title.value:notice.title,body:content,mode:'html',code:code||Object.keys(categories)[0]},categories):null;
        if(index&&!data.ok){copied.textContent=data.message;return;}
        const text=index?data.html:content;
        try{await navigator.clipboard.writeText(text);copied.textContent='已'+label;}
        catch{copied.textContent=text;}
      };
    }
    add('small','試填預選「有效」，不會自動發布。');
    const files=add('p',categories[code]?'正在取回附件…':'選好類別並按「試填公告」後，自動取回附件。');
    files.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;background:#eff7f5;padding:9px';
    const result=add('div','');
    result.setAttribute('role','status');
    result.dataset.stage='pending';
    const tabHint='請只保留一個校網後台分頁，並停在「公告模組」頁面。';
    const showStatus=(title,detail,color='#104b43',background='#e3f5ef')=>{
      result.replaceChildren();
      const label=doc.createElement('strong');
      label.textContent=title;
      label.style.display='block';
      result.append(label,doc.createTextNode(detail));
      result.style.cssText='position:sticky;top:0;z-index:1;margin:12px 0;padding:10px 12px;border-radius:8px;line-height:1.55;color:'+color+';background:'+background;
      box.scrollTop=0;
    };
    box.insertBefore(result,reminder);
    const starting=()=>showStatus('正在試填公告，請稍候',tabHint+'若未自動切換，請切到校網分頁登入或查看試填稿。未發布。');
    if(!manual){
      heading.textContent+=' · '+categories[code];
      starting();
      done({code});
    }else{
      const mode=add('select','');mode.setAttribute('aria-label','詳細說明格式');for(const [id,text] of [['html','無障礙 HTML'],['text','純文字']]){const o=doc.createElement('option');o.value=id;o.textContent=text;mode.append(o);}
      const alert=add('p',categories[code]?'編輯後按「試填公告」跳到校網公告頁。':'請選擇公告類別，再按「試填公告」跳到校網公告頁。');
      alert.setAttribute('role','alert');
      alert.style.cssText='background:#fff0d4;color:#8c3000;padding:10px;font-size:18px;font-weight:bold';
      const select=add('select','');
      select.setAttribute('aria-label','公告類別');
      select.style.cssText='font-size:16px;max-width:65%;padding:7px;border:2px solid #b64100';
      for(const [id,label] of [['','請選擇公告類別'],...Object.entries(categories)]){
        const option=doc.createElement('option');option.value=id;option.textContent=label;select.append(option);
      }
      const go=add('button','試填公告');
      go.type='button';select.value=code||'';go.disabled=!select.value;go.style.cssText='padding:9px;background:#10594c;color:white;margin-left:8px';
      select.onchange=()=>{go.disabled=!select.value;};
      go.onclick=()=>{
        const draft={code:select.value,title:title.value.trim(),body:body.value.trim(),mode:mode.value};
        const prepared=prepare(draft,categories);
        if(!prepared.ok){alert.textContent=prepared.message;return;}
        title.readOnly=body.readOnly=mode.disabled=true;
        code=select.value;select.remove();go.remove();alert.remove();heading.textContent+=' · '+categories[code];starting();done(draft);};
    }
    parent.prepend(box);
    const dispose=()=>{box.remove();done({cancelled:true});};
    dispose.files=packet=>{
      files.textContent=packet?.ok ? ['已取回 '+packet.files.length+' 件，尚未上傳。',...packet.files.map(f=>f.name),
        packet.skipped?'未帶入 '+packet.skipped+' 件，請在校網補選。':'',packet.outside?'另有外站附件，請核對。':''].filter(Boolean).join('\n'):'未取得附件，請在校網核對或補選。';
    };
    dispose.progress=stage=>{
      if(stage==='login')showStatus('校網尚未登入','請切到校網分頁登入，登入後會自動接續試填。'+tabHint,'#753400','#fff1d4');
      if(stage==='resume')showStatus('已登入，正在接續試填',tabHint+'請稍候，不必再按「校網」。');
      if(stage==='copy')showStatus('公告已試填，正在同步存檔','未發布。若未自動切換，請切到校網公告分頁核對分類、內容和附件。');
    };
    dispose.finish=(message,ok,fillStarted)=>{
      result.dataset.stage='finished';
      if(ok)showStatus('已完成試填，尚未發布','若未自動切換，請切到校網公告分頁核對分類、內容和附件。'+message);
      else if(fillStarted)showStatus('請先查看校網新稿','請手動切到校網公告分頁，查看是否已填入，先不要重按。「'+message+'」','#892d13','#ffebe3');
      else showStatus('校網試填未完成',tabHint+'若沒有新增公告草稿，請回公文清單再按一次「校網」。原因：'+message,'#892d13','#ffebe3');
    };
    return dispose;
  }
  const readWarnings=Object.freeze({
    subject:'未讀到說明，內文暫用主旨，請補上公告內容。',
    partial:'說明不完整，已帶入可讀段落，請核對原函。',
    long:'說明超過 16,000 字，已完整帶入，請核對排版。',
    truncated:'請核對校網內文長度。'
  });
  root.GW_NOTICE = Object.freeze({bodyReminder,noticeCard,showProgress, readWarnings, categories, fresh, uuid, background, prepare, calendar,publicBody,attachmentLink,includeLinks,urlKey,rpageTitle });
})(globalThis);
