// 只讀 SPEED 原函範圍，分段和編號交給原版解析器。
(function (root) {
  'use strict';
  const excluded = [
    '.RecipientLineheight', '.Signature', '.comment-text-input', '#flow-opinion-input', '#unit-opinion-input',
    'input', 'textarea', 'button', 'select', '[role=textbox]', 'iframe', 'script', 'style', 'template'
  ].join(',');
  // 「活動說明」「報名辦法」「詳見附件」都是常見小標。只辨識獨立的其他欄位。
  const otherField = /(?:^|[、。，,；;:：)）.])(?:主旨|開會事由|正本|副本|抄本|受文者|簽名|署名|發文日期)[：:]/;
  // 只認密等欄和明示的限制，不將「機密維護研習」「非密件」等主題當作案件密等。
  const restricted = /(?:^|[：:，。、；\n])(?:本案|本文|本件)?(?:機密|一般公務機密|極機密|絕對機密|限閱|限制閱覽|密件)(?=$|[，。、；\n])|^密$|^密等(?:及解密條件或保密期限)?[：:][【（(「]?(?:密|保密|機密|一般公務機密|極機密|絕對機密|限閱)/;
  const tidy = (s) => s.replace(/\r\n?/g, '\n').replace(/[\u200b\ufeff]/g, '')
    .replace(/[ \t\u3000\xa0]+/g, ' ').replace(/ *\n */g, '\n').trim();
  const fail = (message, blocked = false, subject = '') => ({ ok: false, blocked, message, subject, body: '' });
  const unknown = '無法確認完整原函，請回公文頁核對。';
  const secret = '原函有密件或限閱標記，已停止處理。';
  const multiple = '同時顯示多份原函或主旨，請只保留本案再試。';
  const label = /^(主\s*旨|開\s*會\s*事\s*由|說\s*明|速\s*別)\s*[：:]\s*/;
  const plain = (s) => s.normalize('NFKC').replace(/\s+/g, '');
  const bare = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && tidy(n.data));
  // 簽辦、校網和轉寄均從原函主旨與說明讀取，不依電話、姓名或文號猜測段落用途。
  const workflowField=/(?:^|[、。，,；;:：)）.])(?:簽核(?:意見|流程|歷程)?|核判|會辦|決行|擬辦|簽辦|處理歷程|電子簽章|加簽|簽收時間|收文日期|內會|(?:個人|單位|承辦|主管|內部)意見|擬)[:：]/;
  function read(doc, trial=false) {
    try {
      const view = doc.defaultView;
      const parser = root.GongwenParser;
      if (!view || !parser?.joinParagraphs) return fail(unknown);
      const shown = new Map();
      function visible(el) {
        if (!el) return true;
        if (shown.has(el)) return shown.get(el);
        const style = view.getComputedStyle(el);
        const result = !el.matches('[hidden],[inert],[aria-hidden=true],' + excluded) &&
          style.display !== 'none' && !/^(hidden|collapse)$/.test(style.visibility) &&
          style.opacity !== '0' && style.contentVisibility !== 'hidden' && visible(el.parentElement);
        shown.set(el, result);
        return result;
      }
      const editors = [...doc.querySelectorAll('.ContentEditor')].filter(visible);
      if (editors.length !== 1) return editors.length ? fail(multiple, true) : fail(unknown);
      const editor = editors[0];
      const outerForm = editor.closest('form');

      // 僅取標記所在列的文字與換行。子清單或非本文元素不可由父列一次讀走。
      function leaf(el) {
        let text = '';
        for (const child of el.childNodes) {
          if (child.nodeType === 3) text += child.data;
          else if (child.nodeType === 1) {
            if (!child.matches('span,b,i,u,strong,em,font,sub,sup,small,a,br,wbr') ||
                child.matches('[contenteditable=true]') || !visible(child)) return null;
            const part = child.tagName === 'BR' ? '\n' : leaf(child);
            if (part === null) return null;
            text += part;
          }
        }
        return text;
      }
      const entries = new Map();
      const titles = [], notes = [];
      const rows = editor.querySelectorAll(':scope > *, li');
      if (rows.length > 3500) return fail(unknown);
      for (const el of [editor, ...rows]) {
        if (!visible(el) || el.closest('form') !== outerForm) continue;
        const css = view.getComputedStyle(el, '::before').content || '';
        const before = /^(none|normal)$/.test(css) ? '' : css.replace(/^["']|["']$/g, '');
        const aria = el.getAttribute('aria-label') || '';
        const prefix = (aria || before).replace(/\s+/g, '').replace(/[：:]$/, '');
        const value = el === editor || el.tagName === 'UL' ? '' : leaf(el);
        const text = value === null ? null : tidy(value);
        if ((/^密等/.test(prefix) && text === null) ||
            [before, aria, text || '', prefix + '：' + (text || '')].some((s) => restricted.test(s.replace(/\s+/g, '')))) {
          return fail(secret, true);
        }
        if (aria && before && plain(aria).replace(/:$/, '') !== plain(before).replace(/:$/, '')) return fail(unknown, true);
        // 只有外層列能開始新欄位，子項內的「說明」只是小標。
        const inList = el.tagName === 'LI' && el.parentElement?.parentElement !== editor;
        const literal = inList ? null : label.exec(text || '');
        const inline = literal ? literal[1].replace(/\s+/g, '') : '';
        if (prefix && inline && prefix !== inline) return fail(unknown, true);
        const kind = prefix || inline;
        const row = { el, prefix, lead:tidy(aria || before), text, kind, value: text?.slice(literal?.[0].length || 0).replace(/^[：:]\s*/, '').trim() };
        entries.set(el, row);
        if (kind === '主旨' || kind === '開會事由') titles.push(row);
        if (!inList && kind === '說明') notes.push(row);
      }
      if (titles.length > 1) return fail(multiple, true);
      const title = titles[0];
      if (!title || title.el.tagName !== 'LI' || title.el.parentElement?.tagName !== 'UL' ||
          title.el.parentElement.parentElement !== editor || !title.value) return fail(unknown);
      const subject = title.value.replace(/\n/g, '');
      const validText=s=>{
        const value=plain(s);
        return !!value && !/驗證碼:|doc2-attach\.ntpc\.gov\.tw/i.test(value) &&
          !workflowField.test(value) && !otherField.test(value);
      };
      if (!validText(subject) || subject.length > 500) return fail(unknown);
      let reason='';
      const trialLetter=(text,warning)=>{
        // 校網既有內文欄位最多 30,000 字，預覽提醒與正文分開。
        if(text.length>30000){
          text=text.slice(0,30000).replace(/[\uD800-\uDBFF]$/,'').trimEnd();
          warning='truncated';
        }
        return {ok:true,editor,subject,body:text||subject,warning:text?warning:'subject'};
      };
      const partial = why => trial ? trialLetter('','subject') : fail('僅辨識主旨，說明不完整。'+(why || reason || '說明區有隱藏內容或無法讀取的格式。'), false, subject);
      const note = notes[0];
      const blank = el => {
        const row = entries.get(el);
        return row && el.tagName === 'LI' && !row.prefix && row.text === '';
      };
      function following(el) {
        let next = el.nextElementSibling;
        while (blank(next)) next = next.nextElementSibling;
        return next;
      }
      const missing=notes.length===0;
      let incomplete=missing;
      // 缺少「說明」標記時只接續主旨後的項次，不往其他公文欄位延伸。
      if (!(missing && trial) && (notes.length !== 1 || note.el !== following(title.el) || note.el.tagName !== 'LI' ||
          bare(title.el.parentElement) || note.text === null)) return partial('主旨後未找到唯一可讀的說明欄。');

      // SPEED 已有列界線，直接用原版 joinParagraphs 處理折行、網址與項次。
      // 編號只供排版。保留機關原有順序、跳號和重號，無須與 HTML 縮排相符。
      const lines = [];
      function add(text, prefix = '') {
        if (prefix && !plain(text).startsWith(plain(prefix))) text = prefix + text;
        let prev = '';
        for (const line of text.split('\n').filter(Boolean)) {
          if (!validText(line)) {
            reason='第 '+(lines.length+1)+' 行含其他公文欄位或附件下載驗證資料。';
            return false;
          }
          // 每個 li 自成一段，段內 br 沿用原版的換行判讀。HTML 無 PDF 頁邊距。
          lines.push({text:line, first:!prev || /[。！？；]$/.test(prev), right:0, h:0});
          prev=line;
        }
        return true;
      }
      function readRow(el) {
        const row = entries.get(el);
        if (!row || el.tagName !== 'LI') return false;
        if (row.text !== null) {
          if (row.prefix && (!validText(row.prefix+'：') || (row.text && !validText(row.text)))) {
            reason='說明含其他公文欄位或附件下載驗證資料。';
            return false;
          }
          return add(row.text, row.lead);
        }
        // 未編號的 li > ul 是 SPEED 的子清單。只讀說明區內的可見文字。
        const ul = el.firstElementChild;
        if (row.prefix || el.children.length !== 1 || bare(el) || ul.tagName !== 'UL' ||
            !visible(ul) || bare(ul)) return false;
        for(const child of ul.children){
          if(!readRow(child)){
            if(!trial)return false;
            incomplete=true;
          }
        }
        return true;
      }
      if (note?.value && !add(note.value)) {
        if(!trial)return partial();
        incomplete=true;
      }
      for (let next = following(note?.el || title.el); next; next = following(next)) {
        const row = entries.get(next);
        if (next.matches('.RecipientLineheight,.Signature') ||
            /^(正本|副本|抄本|附件|辦法|署名|簽名)(?:[：:]|$)/.test(row?.prefix || row?.text || '')) break;
        if(missing && row?.text!==null && !parser.markerLevel(row?.lead || row?.text || ''))break;
        if (!readRow(next)){
          if(!trial)return partial();
          incomplete=true;
          if(row?.prefix && !validText(row.prefix+'：'))break;
        }
      }
      const paragraphs = parser.joinParagraphs(lines, 0);
      if(trial){
        const readable=paragraphs.filter(p=>validText(p.text));
        const text=readable.map(p=>p.text).join('\n');
        if(incomplete || readable.length!==paragraphs.length || !text || text.length>16000)
          return trialLetter(text,incomplete || readable.length!==paragraphs.length?'partial':'long');
      }
      if (paragraphs.some(p => !validText(p.text))) return partial('說明含其他公文欄位或附件下載驗證資料。');
      const body = paragraphs.map((p) => p.text).join('\n');
      if (!body || body.length > 16000) return partial(body?'說明超過 16,000 字。':'說明欄是空的。');
      const speeds=[...entries.values()].filter(r=>r.kind==='速別'&&r.el.parentElement===editor);
      const speed=speeds.length===1 && /^(?:最速件|速件|普通件)$/.test(speeds[0].value) ? speeds[0].value : '';
      return { ok: true, editor, subject, body, paragraphs, speed,
        message: '已擷取來文，請核對主旨與說明。' };
    } catch {
      return fail(unknown, true);
    }
  }
  root.GW_SPEED_READER = Object.freeze({ read, readNotice:read, readPublic:doc=>read(doc,true) });
})(globalThis);
