// SPEED 個人意見。只在隔離環境處理編輯區，文號、原函和時效由呼叫者逐次核對。
(function () {
  'use strict';
  const snapshots = new WeakMap();
  const revisions = new WeakMap();
  const attemptedFields = new WeakSet();
  const writing = new WeakSet();
  const fail = message => ({ ok: false, message });
  const stale = '案件、欄位或核對時間已變更，未填入。請重新核對。';
  const uncertain = '填入結果待核對。請查看個人意見、單位意見及目前案件，不會重新填入或存檔。';
  const mask = [
    'dialog[open]', '[role=dialog]', '[role=alertdialog]', '[role=alert]', '[aria-modal=true]', '[aria-busy=true]',
    '.k-overlay', '.k-loading-mask', '.modal-backdrop', '.ui-widget-overlay', '.blockOverlay',
    '.loading-mask', '.overlay', '.mask', '.modal.show', 'input[type=password]',
  ].join(',');

  function visible(el, blocking = false) {
    if (!el?.isConnected || el.closest('[hidden]') || !el.getClientRects().length) return false;
    if (!blocking && el.closest('[inert],[aria-hidden=true]')) return false;
    for (let node = el; node; node = node.parentElement) {
      const css = node.ownerDocument.defaultView.getComputedStyle(node);
      if (css.display === 'none' || css.visibility !== 'visible' ||
          css.opacity === '0' || css.contentVisibility === 'hidden') return false;
    }
    return true;
  }

  // 僅看靜態文字中的決行提示，略過輸入區和腳本。不讀取任何表單欄位值。
  function decided(doc) {
    const filter = doc.defaultView.NodeFilter;
    const walker = doc.createTreeWalker(doc.body, filter.SHOW_TEXT);
    const marker = '公文已決行';
    let tail = '';
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const p = n.parentElement;
      if (p.closest('script,style,noscript,textarea,input,select,[contenteditable],[role=textbox]')) continue;
      const part = n.data.replace(/\s/g, '');
      if (!part || (!tail && !part.includes('公')) || !visible(p, true)) continue;
      const combined = tail + part;
      if (combined.includes(marker)) return true;
      const start = combined.lastIndexOf('公');
      tail = start >= 0 && marker.startsWith(combined.slice(start)) ? combined.slice(start) : '';
    }
    return false;
  }

  // 只接受空白字元和瀏覽器留在空行的無屬性換行節點，未知節點一律保留。
  const blankText = n => n.nodeType === 3 && /^[ \t\r\n\u00a0\u3000]*$/.test(n.data);
  const br = n => n.nodeName === 'BR' && !n.attributes.length;
  function blank(field) {
    return [...field.childNodes].every(n => blankText(n) || br(n) ||
      (['DIV', 'P'].includes(n.nodeName) && !n.attributes.length &&
       n.childNodes.length === 1 && br(n.firstChild)));
  }

  // 單位意見可能在隱藏頁籤。只記錄變動次數，不讀取或複製該區的內容。
  function revision(node) {
    let read = revisions.get(node);
    if (!read) {
      let count = 0;
      const observer = new MutationObserver(() => { count++; });
      observer.observe(node, { subtree: true, childList: true, characterData: true, attributes: true });
      read = () => {
        if (observer.takeRecords().length) count++;
        return count;
      };
      revisions.set(node, read);
    }
    return read();
  }

  function find(doc) {
    if (doc !== document || doc.defaultView !== doc.defaultView.top ||
        !doc.body?.matches('body.editor-normal:not(.editor-read-doc)'))
      return fail('公文已決行、唯讀或不在一般編輯畫面，無法填入個人意見。');
    if ([...doc.querySelectorAll(mask)].some(el => visible(el, true)))
      return fail('畫面有對話框或正在處理，請先確認系統狀態。');
    if (decided(doc)) return fail('公文已決行，無法填入個人意見。');
    const fields = doc.querySelectorAll('#flow-opinion-input');
    const units = doc.querySelectorAll('#unit-opinion-input');
    const field = fields[0], unit = units[0];
    if (fields.length !== 1 || units.length !== 1 ||
        !field.matches('.comment-text-input > div.comment-text-input-area[contenteditable=true]') ||
        !unit.matches('div.comment-text-input-area[contenteditable=true]') ||
        field.contains(unit) || unit.contains(field) || !doc.body.contains(field) || !doc.body.contains(unit))
      return fail('無法唯一辨識個人意見與單位意見，未填入。');
    if (!visible(field)) return fail('請先展開空白的個人意見欄。若仍無法填入，請按「重讀本案」核對。');
    if (field.isContentEditable === false || field.closest('.ContentEditor') ||
        field.closest('[readonly],[disabled],[aria-readonly=true],[aria-disabled=true],[contenteditable=false]') ||
        field.parentElement.closest('[contenteditable=true]') ||
        doc.defaultView.getComputedStyle(field).pointerEvents === 'none')
      return fail('個人意見欄目前無法編輯，未填入。');
    return { ok: true, field, unit };
  }

  function snapshotOf(doc,result,prior=null) {
    const { field, unit } = result;
    snapshots.set(result, {
      body: doc.body, parent: field.parentElement, prior,
      unitRevision: revision(unit), fieldRevision: revision(field),
    });
    return Object.freeze(result);
  }

  function inspect(doc) {
    try {
      const result = find(doc);
      if (!result.ok) return result;
      const { field } = result;
      if (writing.has(doc) || attemptedFields.has(field)) return fail('本欄已嘗試填入，請人工核對。');
      if (!blank(field)) return fail('個人意見已有內容或無法確認為空白，已保留原狀。');
      return snapshotOf(doc,result);
    } catch { return fail('無法確認意見欄狀態，未填入。'); }
  }

  function matchesText(field, text) {
    let actual = '';
    for (const n of field.childNodes) {
      if (n.nodeType === 3) actual += n.data;
      else if (br(n)) actual += '\n';
      else return false;
    }
    const rendered = field.innerText;
    return actual === text && (typeof rendered !== 'string' || rendered.replace(/\r\n?/g, '\n') === text);
  }

  async function fill(doc, snapshot, text, validate, signing = false) {
    const saved = snapshots.get(snapshot);
    snapshots.delete(snapshot);
    const stopped = { ok: false, attempted: false, message: stale };
    const pending = { ok: false, attempted: true, message: uncertain };
    if (!saved || writing.has(doc) || (!saved.prior && attemptedFields.has(snapshot.field)) || typeof validate !== 'function')
      return stopped;
    if (typeof text !== 'string' || !text.trim())
      return { ...stopped, message: '請先確認擬辦文字，未填入。' };
    const { field, unit } = snapshot;
    const plain = text.replace(/\r\n?/g, '\n');
    // 簽辦時 SPEED 可能重排換行或套用格式。確認意見已填入即可。
    const filled=()=>!signing ? matchesText(field,plain) : saved.prior ?
      opinionText(field).replace(/\s/g,'')===plain.replace(/\s/g,'') : !!field.textContent.trim();
    function same() {
      const now = find(doc);
      return now.ok && now.field === field && now.unit === unit &&
        doc.body === saved.body && field.parentElement === saved.parent &&
        revision(unit) === saved.unitRevision && validate() === true;
    }
    writing.add(doc);
    try {
      const content = doc.createDocumentFragment();
      plain.split('\n').forEach((line, i) => {
        if (i) content.append(doc.createElement('br'));
        content.append(doc.createTextNode(line));
      });
      if (!same() || revision(field) !== saved.fieldRevision ||
          !(saved.prior ? saved.prior.matches() : blank(field))) return stopped;
      attemptedFields.add(field);
      field.replaceChildren(content);
      field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
      if (!same() || !filled()) return pending;
      // 等待頁面處理 input 及可能的重繪。結果不符只提示，不復原也不再寫入。
      await new Promise(resolve => setTimeout(resolve, 120));
      if (!same() || !filled()) return pending;
      return { ok: true, attempted: true, message: '已填入並核對個人意見，尚未存檔或送出。' };
    } catch { return attemptedFields.has(field) ? pending : stopped; }
    finally { writing.delete(doc); }
  }

  // 存檔前再檢查一次，拒絕換欄位或有其他編輯。存檔提示可能遮住欄位，提示後只讀回文字。
  function retained(doc, snapshot, text, beforeSave = false) {
    if (!snapshot?.ok || !attemptedFields.has(snapshot.field) || !snapshot.field.isConnected ||
        doc.querySelectorAll('#flow-opinion-input').length !== 1 ||
        doc.querySelector('#flow-opinion-input') !== snapshot.field || !matchesText(snapshot.field, text)) return false;
    if (!beforeSave) return true;
    const now = find(doc);
    return now.ok && now.field === snapshot.field && now.unit === snapshot.unit;
  }
  // 已存意見可直接銜接傳送。這裡僅取得原稿，不修改網站。
  function opinionText(field) {
    // SPEED 使用 BR 分行，保留原有段落。
    const rendered=field.innerText ?? [...field.childNodes].map(n=>br(n)?'\n':n.textContent).join('');
    return rendered.replace(/\r\n?/g,'\n').trim();
  }
  function existing(doc) {
    const now=find(doc);
    if (!now.ok || blank(now.field)) return null;
    const text=opinionText(now.field);
    if (!text) return null;
    const unitVersion=revision(now.unit), fieldVersion=revision(now.field);
    const record={text, matches:(duringCheck=false)=> {
      const next=duringCheck && doc.querySelectorAll('#flow-opinion-input').length===1 &&
        doc.querySelectorAll('#unit-opinion-input').length===1 && now.field.isConnected && visible(now.field) &&
        now.field.matches('[contenteditable=true]') && !decided(doc)
        ? {ok:true,field:doc.querySelector('#flow-opinion-input'),unit:doc.querySelector('#unit-opinion-input')} : find(doc);
      return next.ok && next.field===now.field && next.unit===now.unit &&
        fieldVersion===revision(now.field) && unitVersion===revision(now.unit) &&
        opinionText(now.field)===text;
    },
    // 僅在承辦人改選範本時取用。直接換成新文字，不先清空，也不重用前一次填入的快照。
    forReplacement:()=>!writing.has(doc) && record.matches() ? snapshotOf(doc,{...now},record) : null};
    return Object.freeze(record);
  }
  // 會畢後的空欄不寫入。原生附件窗或成功提示遮住原頁時仍核對欄位身分及內容。
  function unchangedBlank(doc,snapshot,masked=false) {
    const saved=snapshots.get(snapshot);
    if(!saved || writing.has(doc) || attemptedFields.has(snapshot.field))return false;
    const {field,unit}=snapshot;
    return saved.body===doc.body && field.parentElement===saved.parent &&
      doc.querySelectorAll('#flow-opinion-input').length===1 && doc.querySelector('#flow-opinion-input')===field &&
      doc.querySelectorAll('#unit-opinion-input').length===1 && doc.querySelector('#unit-opinion-input')===unit &&
      revision(field)===saved.fieldRevision && revision(unit)===saved.unitRevision && blank(field) &&
      (masked || find(doc).ok);
  }
  // 僅用於成功後的關窗檢查。SPEED 可能已清空剛填過的欄位，不能再用 inspect 取得可寫快照。
  function cleanAfterReview(doc,text) {
    if(writing.has(doc))return false;
    const unit=doc.querySelectorAll('#unit-opinion-input'),field=doc.querySelectorAll('#flow-opinion-input');
    if(!unit.length && !field.length)return doc.body.matches('.editor-read-doc:not(.editor-normal)') &&
      !doc.querySelector('textarea,[contenteditable=true],input[type=file],input[type=password]');
    if(unit.length!==1 || !blank(unit[0]))return false;
    if(!field.length)return doc.body.matches('.editor-read-doc');
    // 原站送出後可能包入段落、換行或清空。保留另外輸入的草稿。
    return field.length===1 && (blank(field[0]) || opinionText(field[0]).replace(/\s/g,'')===text.replace(/\s/g,''));
  }
  globalThis.GW_SPEED_OPINION = Object.freeze({ inspect, fill, retained, existing, unchangedBlank, cleanAfterReview });
})();
