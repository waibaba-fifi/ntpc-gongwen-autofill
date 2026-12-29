/*
 * 新北版提供同源待辦清單預覽與主辦簽辦，在任何桃園事件註冊前返回。
 * 原版桃園公文整合資訊系統（odis.tycg.gov.tw）：在公文清單與「電子檔」視窗加上
 *   📤 送校網：取得本文＋附件 → 自動開校網「新增公告」並帶入面板（同時可存一份到下載資料夾）
 *   📥 存檔：只把本文＋附件存到「下載／公文／年月／文號_主旨／」
 * 只做「讀取」：用的是公文系統本來的檢視頁與下載網址，不按簽收、歸檔、送出等任何會改變公文狀態的按鈕。
 */
(function () {
  'use strict';
  if (window.__gongwenOdis) return;
  window.__gongwenOdis = true;

  // 避免待送、確認窗、操作按鈕或重載監聽器在新北啟動。只共用下方的函式宣告。
  if (globalThis.GW_EDITION?.id === 'ntpc-chshs') {
    if (globalThis.GW_EDITION.stage === 16 && location.origin === 'https://doc2-4.ntpc.gov.tw') {
      // 先讀完本機設定，避免開啟預覽時顯示預設選單卻套入另一個職務的文字。
      Promise.resolve(globalThis.GW_CONFIG_READY).then(() => {
        if (document.body) startNtpcList(document);
        else document.addEventListener('DOMContentLoaded', () => startNtpcList(document), { once: true });
      });
    }
    return;
  }
  if (location.origin !== 'https://odis.tycg.gov.tw') return;

  const EATT_PAGE = '/USER/USER_SHOW_EATTFILE.aspx';
  const DOWNLOAD = '/USER/USER_LIST_EATT_DownLoad.ashx';

  // ---------- 小工具 ----------
  function toBase64(buf) {
    const bytes = new Uint8Array(buf);
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return btoa(s);
  }
  const mimeOf = (name) => (/\.pdf$/i.test(name) ? 'application/pdf'
    : /\.odt$/i.test(name) ? 'application/vnd.oasis.opendocument.text'
      : /\.ods$/i.test(name) ? 'application/vnd.oasis.opendocument.spreadsheet'
        : /\.docx$/i.test(name) ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : /\.xlsx$/i.test(name) ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            : 'application/octet-stream');

  // 新北的清單和電子檔共用表格 ID。僅核對已展開的同案明細，不開檔、不操作原頁。
  function readNtpcFiles(doc, expectedNo) {
    const stop = (message) => ({ ok: false, message });
    const notOpen = () => stop('請先點選同一列主旨，再展開下方「電子檔案」後重新核對。');
    const uncertain = () => stop('電子檔明細不完整或格式不明，請人工核對。');
    const one = (root, selector) => {
      const nodes = root.querySelectorAll(selector);
      return nodes.length === 1 ? nodes[0] : null;
    };
    const at = (page, ...paths) => page?.location?.origin === 'https://doc2-4.ntpc.gov.tw' &&
      paths.includes(page.location.pathname);
    const visible = (el) => {
      if (!el?.isConnected || el.closest('[hidden],[inert],[aria-hidden="true"],[aria-busy="true"]')) return false;
      for (let node = el; node; node = node.parentElement) {
        const css = node.ownerDocument.defaultView.getComputedStyle(node);
        if (css.display === 'none' || /^(hidden|collapse)$/.test(css.visibility) || css.opacity === '0') return false;
      }
      return true;
    };
    const label = (el) => (el.innerText ?? el.textContent).trim();
    const compact = (el) => label(el).replace(/\s+/g, '');
    const plainCell = (cell) => cell.colSpan === 1 && cell.rowSpan === 1 && visible(cell);
    try {
      if (typeof expectedNo !== 'string' || !/^\d{10}$/.test(expectedNo) ||
          !at(doc, '/NTPC_SOD20/OD40/OD4000040_2.ASPX', '/NTPC_SOD20/OD40/OD4000080_2.ASPX')) return uncertain();
      const shell = doc.defaultView.frameElement?.ownerDocument;
      if (!at(shell, '/ntpc_sod20/OdMainFrame.aspx')) return notOpen();
      const list = one(shell, 'frame#FUNC');
      const foot = one(shell, 'frame#Foot');
      if (!visible(list) || list.contentDocument !== doc || !visible(foot)) return notOpen();
      const bottom = foot.contentDocument;
      if (!at(bottom, '/ntpc_sod20/OdFoot.aspx')) return notOpen();
      const tab = one(bottom, '#ctl00_MainPlace_lbtnEDInf');
      const frame = one(bottom, 'iframe#iframeDetial');
      if (!visible(tab) || !tab.classList.contains('tagact') || compact(tab) !== '電子檔案' || !visible(frame)) return notOpen();
      const details = frame.contentDocument;
      if (!at(details, '/ntpc_sod20/ODCM/ODEDInf.aspx')) return notOpen();

      const grid = one(details, 'table#G_ctl00xMainPlacexugPARAMETER');
      if (!visible(grid) || grid.querySelector('table')) return uncertain();
      const head = one(grid, ':scope > thead > tr');
      const fields = ['序號', '文件類別', '檔案名稱', '檔案內容', '下載'];
      const rows = grid.querySelectorAll(':scope > tbody > tr');
      // 空表有時多出 16 個隱藏空白標題。只辨識這個停止狀態，不據此判定附件數量。
      if (!rows.length) {
        if (!head || !one(grid, ':scope > tbody') || ![fields.length, 21].includes(head.cells.length)) return uncertain();
        const known = [...head.cells].every((cell, i) => cell.tagName === 'TH' && (i < fields.length
          ? plainCell(cell) && compact(cell) === fields[i]
          : cell.colSpan === 1 && cell.rowSpan === 1 && !cell.textContent.trim() &&
            details.defaultView.getComputedStyle(cell).display === 'none'));
        return known ? stop('電子檔明細目前沒有資料列，請回原函核對。') : uncertain();
      }
      if (!head || head.cells.length !== fields.length ||
          ![...head.cells].every((cell) => cell.tagName === 'TH' && plainCell(cell))) return uncertain();
      const columns = [...head.cells].map(compact);
      if (!fields.every((name) => columns.includes(name))) return uncertain();
      const kindColumn = columns.indexOf('文件類別');
      const fileColumn = columns.indexOf('檔案名稱');
      const records = [];
      for (const row of rows) {
        if (row.cells.length !== fields.length ||
            ![...row.cells].every((cell, i) => plainCell(cell) &&
              (cell.tagName === 'TD' || (i === 0 && columns[i] === '序號' && cell.tagName === 'TH')))) return uncertain();
        const kind = compact(row.cells[kindColumn]);
        const link = one(row.cells[fileColumn], 'a');
        if (!visible(link) || !['電子來文本文', '電子來文附件', '線上簽核資料瀏覽'].includes(kind)) return uncertain();
        records.push({ kind, link });
      }
      // 本文與附件使用相同開檔函式。只依欄名及文件類別配對，先核對唯一的簽核文號。
      const refs = records.filter((item) => item.kind === '線上簽核資料瀏覽');
      if (refs.length !== 1 || label(refs[0].link) !== expectedNo) {
        return stop('電子檔文號不符或無法唯一確認，請重新選擇同一筆公文。');
      }
      const bodies = records.filter((item) => item.kind === '電子來文本文');
      if (!bodies.length) return stop('找不到電子來文本文，請人工核對。附件不能代替原函。');
      if (bodies.length !== 1) return stop('有多份電子來文本文，請人工核對原函。');

      let main;
      const attachments = [];
      const seen = new Set();
      for (const item of records) {
        if (item === refs[0]) continue;
        const name = label(item.link);
        const ext = name.match(/^.+\.([a-z0-9]{1,12})$/i);
        if (!ext || /[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(name)) return uncertain();
        const key = name.normalize('NFC').toLowerCase();
        if (seen.has(key)) return stop('電子檔有同名項目，請人工核對。');
        seen.add(key);
        const file = { name, format: ext[1].toLowerCase() };
        if (item === bodies[0]) main = file;
        else attachments.push(file);
      }
      if (!['di', 'pdf'].includes(main.format)) return stop('本文格式尚未確認，請人工核對原函。');
      return { ok: true, main, attachments };
    } catch {
      // 改頁、登出或框架拒絕存取時，不回傳任何已讀內容。
      return notOpen();
    }
  }

  // 從「電子檔」頁面的 HTML 取出檔案清單與機關代碼
  function parseEattDoc(doc) {
    const options = [...doc.querySelectorAll('#DL_EattList option')].filter((o) => o.value);
    const btn = [...doc.querySelectorAll('input,button')].find((b) => /fEatt_Download\(/.test(b.getAttribute('onclick') || ''));
    const gov = btn ? ((btn.getAttribute('onclick') || '').match(/fEatt_Download\('([^']+)'\)/) || [])[1] : '';
    return { gov, items: options.map((o) => ({ pk: o.value, name: o.text.trim() })) };
  }

  async function fetchEattDoc(gdocPk, govFk) {
    const url = EATT_PAGE + '?GDOC_PK=' + gdocPk + '&GOV_FK=' + govFk + '&LINK_DB=';
    const r = await fetch(url, { credentials: 'include' });
    if (!r.ok) throw new Error('公文系統回應 ' + r.status + '（可能已登出）');
    return new DOMParser().parseFromString(await r.text(), 'text/html');
  }

  async function downloadFiles(gov, items, onProgress) {
    if (!gov || !items.length) throw new Error('這份公文沒有電子檔（可能是紙本公文）');
    const files = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      onProgress && onProgress(`下載 ${i + 1}/${items.length}`);
      const url = DOWNLOAD + '?cGOV_FK=' + encodeURIComponent(gov) + '&cGDOC_PK=' + encodeURIComponent(it.pk) +
        '&cEATT_FileName=' + encodeURIComponent(it.name);
      const r = await fetch(url, { credentials: 'include' });
      if (!r.ok) throw new Error(`下載「${it.name}」失敗（${r.status}）`);
      const buf = await r.arrayBuffer();
      if (!buf.byteLength) throw new Error(`「${it.name}」是空檔案`);
      files.push({ name: it.name, type: mimeOf(it.name), size: buf.byteLength, b64: toBase64(buf) });
    }
    return files;
  }

  function sendToBackground(action, meta, files) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type: 'GW_HANDOFF', action, meta, files }, (res) => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        if (!res || !res.ok) return reject(new Error((res && res.error) || '擴充功能沒有回應'));
        resolve(res);
      });
    });
  }

  // ---------- 按鈕樣式 ----------
  function injectStyle(doc) {
    if (doc.getElementById('gw-odis-style')) return;
    const st = doc.createElement('style');
    st.id = 'gw-odis-style';
    st.textContent = `
      .gw-btns { display: inline-flex; gap: 4px; margin: 3px 0 0; flex-wrap: wrap; }
      .gw-btn { font: 12px/1.4 "Microsoft JhengHei", sans-serif; border-radius: 4px; padding: 1px 6px; cursor: pointer;
        border: 1px solid #2f6f3e; background: #2f6f3e; color: #fff; white-space: nowrap; }
      .gw-btn.save { background: #fff; color: #2f6f3e; }
      .gw-btn:hover { filter: brightness(1.1); }
      .gw-btn:disabled { opacity: .6; cursor: wait; }
      .gw-btn:focus-visible { outline: 2px solid #c0392b; outline-offset: 1px; }
      .gw-bar { display: flex; gap: 8px; align-items: center; padding: 8px 10px; background: #e2eee4; border-bottom: 2px solid #2f6f3e;
        font: 14px/1.5 "Microsoft JhengHei", sans-serif; color: #1c2a21; flex-wrap: wrap; }
      .gw-bar .gw-btn { font-size: 14px; padding: 4px 12px; }
      .gw-msg { font-size: 12px; color: #2f6f3e; }
      html.gw-hidden td > .gw-btns { display: none !important; }
      html.gw-hide-post .gw-btn.post, html.gw-hide-save .gw-btn.save, html.gw-hide-email .gw-btn.email,
      html.gw-hide-sign .gw-btn.sign, html.gw-hide-archive .gw-btn.archive { display: none !important; }
      .gw-btn.email { background: #0f766e; border-color: #0f766e; }
      .gw-btn.batch-archive { background: #1d4ed8; border-color: #1d4ed8; margin-left: 6px; padding: 2px 10px; border-radius: 999px; font-size: 12.5px; font-weight: 700; vertical-align: middle; }
      .gw-sm-tpl.rec { border: 2px solid #eab308; background: #fefce8; }
      .gw-sm-tpl.rec:hover { background: #fef9c3; }
      .gw-rec-pill { display: inline-block; margin-right: 4px; padding: 0 6px; border-radius: 999px; background: #f59e0b; color: #fff; font-size: 11px; font-weight: 700; vertical-align: middle; }
      .gw-rec-note { font-size: 12px; color: #92400e; background: #fef9c3; border: 1px solid #fde047; border-radius: 6px; padding: 4px 8px; margin: 0 0 6px; }
      .gw-modal-back { position: fixed; inset: 0; z-index: 2147483050; background: rgba(15, 23, 42, .48); display: flex; align-items: center; justify-content: center; padding: 16px; }
      .gw-modal { width: min(680px, 100%); max-height: 88vh; overflow: hidden; display: flex; flex-direction: column; background: #fff; color: #1e293b; border-radius: 12px; box-shadow: 0 18px 46px rgba(0,0,0,.35); font: 14px/1.55 "Microsoft JhengHei", sans-serif; text-align: left; }
      .gw-modal-h { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 16px; background: #1e3a8a; color: #fff; font-size: 16px; font-weight: 700; }
      .gw-modal-h.email { background: #0f766e; }
      .gw-modal-x { border: 0; background: rgba(255,255,255,.18); color: #fff; border-radius: 6px; padding: 2px 9px; cursor: pointer; font-size: 15px; }
      .gw-modal-b { padding: 14px 16px; overflow-y: auto; flex: 1; }
      .gw-modal-f { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: flex-end; padding: 10px 16px; border-top: 1px solid #e2e8f0; background: #f8fafc; }
      .gw-mbtn { border: 1px solid #cbd5e1; background: #fff; color: #1e293b; border-radius: 8px; padding: 6px 13px; font: 700 13.5px/1.3 "Microsoft JhengHei", sans-serif; cursor: pointer; }
      .gw-mbtn:hover { background: #f1f5f9; }
      .gw-mbtn.pri { background: #1d4ed8; border-color: #1d4ed8; color: #fff; }
      .gw-mbtn.pri.email { background: #0f766e; border-color: #0f766e; }
      .gw-mbtn.danger { background: #b91c1c; border-color: #b91c1c; color: #fff; }
      .gw-batch-row { display: flex; gap: 10px; align-items: flex-start; padding: 9px 10px; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 7px; cursor: pointer; }
      .gw-batch-row:hover { background: #f8fafc; }
      .gw-batch-row input { width: 17px; height: 17px; margin-top: 3px; flex: none; }
      .gw-batch-info { flex: 1; min-width: 0; }
      .gw-batch-subj { font-weight: 700; color: #0f172a; word-break: break-word; }
      .gw-batch-meta { font-size: 12.5px; color: #475569; margin-top: 2px; }
      .gw-note-pill { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 12px; font-weight: 700; margin-left: 6px; }
      .gw-note-pill.good { background: #dcfce7; color: #166534; }
      .gw-note-pill.warn { background: #fef3c7; color: #92400e; }
      .gw-note-pill.none { background: #f1f5f9; color: #475569; }
      .gw-batch-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; margin: 0 0 8px; padding: 10px 14px; background: #eff6ff; border: 2px solid #2563eb; border-radius: 8px; font: 13.5px/1.5 "Microsoft JhengHei", sans-serif; color: #1e3a8a; text-align: left; }
      .gw-batch-bar.paused { background: #fffbeb; border-color: #d97706; color: #78350f; }
      .gw-email-field { width: 100%; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 6px; font: 14px/1.4 "Microsoft JhengHei", sans-serif; box-sizing: border-box; margin: 4px 0 10px; }
      .gw-email-preview { white-space: pre-wrap; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; font-size: 13px; max-height: 220px; overflow-y: auto; line-height: 1.6; }
      .gw-email-att { display: flex; gap: 8px; align-items: center; padding: 5px 8px; border: 1px solid #e2e8f0; border-radius: 6px; margin-bottom: 5px; font-size: 13px; }
      .gw-spd-badge { display: inline-block; padding: 1px 7px; border-radius: 999px; background: #dc2626; color: #fff; font-size: 12px; font-weight: 700; margin-right: 6px; }
      .gw-toggle { font: 13px/1.4 "Microsoft JhengHei", sans-serif; border-radius: 999px; padding: 2px 10px; margin-left: 8px;
        cursor: pointer; border: 1px solid #2f6f3e; background: #fff; color: #2f6f3e; white-space: nowrap; vertical-align: middle; }
      .gw-toggle[aria-pressed="false"] { background: #2f6f3e; color: #fff; }
      .gw-toggle:focus-visible { outline: 2px solid #c0392b; outline-offset: 1px; }
      .gw-btn.sign { background: #8a4b08; border-color: #8a4b08; }
      .gw-btn.sign.review { background: #6d28d9; border-color: #6d28d9; }
      .gw-btn.archive { background: #1f4e79; border-color: #1f4e79; }
      .gw-signmenu { position: absolute; z-index: 2147483000; width: 290px; max-height: min(78vh, calc(100vh - 28px)); overflow-y: auto; overscroll-behavior: contain; box-sizing: border-box;
        background: #fff; border: 2px solid #8a4b08; border-radius: 8px;
        box-shadow: 0 6px 20px rgba(0,0,0,.3); padding: 8px; font: 14px/1.5 "Microsoft JhengHei", sans-serif; color: #1c2a21; text-align: left; }
      .gw-sm-h { font-weight: bold; margin: 0 22px 6px 0; }
      .gw-sm-auto { display: block; font-size: 13px; margin: 0 0 6px; color: #8e1f14; font-weight: bold; }
      .gw-sm-cls { display: flex; gap: 10px; flex-wrap: wrap; font-size: 13px; margin: 0 0 6px; }
      .gw-sm-tpl { display: block; width: 100%; text-align: left; margin: 0 0 5px; padding: 5px 8px; border: 1px solid #e0c9a8; background: #fdf6ec;
        border-radius: 6px; cursor: pointer; font: inherit; color: #1c2a21; }
      .gw-sm-tpl:hover { background: #f6e6cf; }
      .gw-sm-tpl small { float: right; color: #6b4a1c; font-size: 12px; }
      .gw-sm-x { position: absolute; right: 6px; top: 4px; border: 0; background: none; cursor: pointer; font-size: 16px; color: #1c2a21; }
      .gw-signmenu button:focus-visible, .gw-signmenu input:focus-visible { outline: 2px solid #c0392b; outline-offset: 1px; }
      .gw-toggle.float { position: fixed; right: 10px; bottom: 10px; z-index: 2147483000; margin: 0; padding: 4px 12px;
        box-shadow: 0 2px 6px rgba(0,0,0,.25); }
      .gw-odis-guide { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 14px;
        margin: 0 0 8px; padding: 9px 14px; background: #eef7f0; border: 1.5px solid #2f6f3e; border-radius: 8px;
        font: 13px/1.55 "Microsoft JhengHei", sans-serif; color: #1c2a21; text-align: left; }
      .gw-odis-guide b { color: #14532d; }
      .gw-odis-guide .gw-og-chips { display: inline-flex; flex-wrap: wrap; gap: 6px; margin-left: 4px; }
      .gw-odis-guide .gw-og-chip { background: #fff; border: 1px solid #b7d7be; border-radius: 999px; padding: 1px 8px; font-size: 12px; }
      .gw-odis-guide .gw-og-act { display: inline-flex; gap: 6px; align-items: center; flex: none; }
      .gw-odis-guide .gw-og-btn { font: inherit; font-size: 12px; font-weight: 700; border-radius: 999px; padding: 3px 10px; cursor: pointer;
        border: 1px solid #2f6f3e; background: #fff; color: #2f6f3e; }
      .gw-odis-guide .gw-og-btn.ok { background: #2f6f3e; color: #fff; }
      .gw-odis-guide .gw-og-btn:hover { filter: brightness(1.06); }
      .gw-odis-updated { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 14px;
        margin: 0 0 8px; padding: 10px 16px; background: #fef9c3; border: 2px solid #eab308; border-radius: 8px;
        font: 13.5px/1.5 "Microsoft JhengHei", sans-serif; color: #422006; text-align: left; }
      .gw-odis-updated button { font: inherit; font-size: 12px; font-weight: 700; border-radius: 999px; padding: 3px 10px; cursor: pointer;
        border: 1px solid #a16207; background: #fff; color: #854d0e; }
      .gw-odis-done { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 14px;
        margin: 0 0 8px; padding: 9px 14px; background: #dcfce7; border: 2px solid #16a34a; border-radius: 8px;
        font: 13.5px/1.5 "Microsoft JhengHei", sans-serif; color: #14532d; text-align: left; }
      .gw-odis-done button { font: inherit; font-size: 12px; font-weight: 700; border-radius: 999px; padding: 2px 10px; cursor: pointer;
        border: 1px solid #15803d; background: #fff; color: #15803d; }
      .gw-opt-btn { font: 12px/1.4 "Microsoft JhengHei", sans-serif; border-radius: 999px; padding: 2px 9px; margin-left: 6px;
        cursor: pointer; border: 1px solid #8a4b08; background: #fdf6ec; color: #6b4a1c; white-space: nowrap; vertical-align: middle; }
      .gw-opt-btn:hover { background: #f6e6cf; }
      .gw-ver { font: 11px/1.2 "Microsoft JhengHei", sans-serif; color: #4b5563; margin-left: 6px; vertical-align: middle; opacity: .82; }
      html.gw-compact .gw-btns .gw-btn.save, html.gw-compact .gw-btns .gw-btn.email { display: none !important; }
      .gw-btn.more { display: none; background: #475569; border-color: #475569; padding: 1px 7px; font-weight: 700; }
      html.gw-compact .gw-btns .gw-btn.more { display: inline-block; }
      .gw-more-menu { position: absolute; z-index: 2147483040; background: #fff; border: 1.5px solid #475569; border-radius: 8px; box-shadow: 0 8px 22px rgba(0,0,0,.26); padding: 5px; display: grid; gap: 4px; min-width: 118px; }
      .gw-more-menu button { text-align: left; border: 0; background: #f8fafc; color: #0f172a; padding: 6px 10px; border-radius: 6px; font: 13px/1.3 "Microsoft JhengHei", sans-serif; cursor: pointer; }
      .gw-more-menu button:hover { background: #e2e8f0; }
      .gw-compact-btn { font: 12px/1.4 "Microsoft JhengHei", sans-serif; border-radius: 999px; padding: 2px 9px; margin-left: 6px; cursor: pointer; border: 1px solid #475569; background: #fff; color: #334155; white-space: nowrap; vertical-align: middle; }
      .gw-compact-btn[aria-pressed="true"] { background: #475569; color: #fff; }
      .gw-stat-pill { font: 11.5px/1.3 "Microsoft JhengHei", sans-serif; color: #166534; background: #dcfce7; border: 1px solid #86efac; border-radius: 999px; padding: 1px 8px; margin-left: 6px; vertical-align: middle; white-space: nowrap; cursor: pointer; }
      .gw-stat-pill:hover { background: #bbf7d0; }
      .gw-reload-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 14px; margin: 0 0 8px; padding: 11px 16px; background: #fef3c7; border: 2px solid #d97706; border-radius: 8px; font: 14px/1.5 "Microsoft JhengHei", sans-serif; color: #78350f; text-align: left; }
      .gw-reload-bar button { border: 0; border-radius: 999px; padding: 5px 14px; background: #d97706; color: #fff; font: 700 13.5px/1.3 "Microsoft JhengHei", sans-serif; cursor: pointer; }
      .gw-grp-chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 8px; }
      .gw-grp-chip { border: 1px solid #0f766e; background: #f0fdfa; color: #0f766e; border-radius: 999px; padding: 2px 10px; font: 700 12px/1.3 "Microsoft JhengHei", sans-serif; cursor: pointer; }
      .gw-grp-chip:hover { background: #ccfbf1; }
      .gw-top-tools { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; padding: 3px 6px; vertical-align: middle; text-align: left; }
      .gw-top-tools.bar { display: flex; margin: 4px 0 6px; padding: 5px 10px; background: #e8f1fb; border: 1px solid #bfdbfe; border-radius: 6px; }
      .gw-top-tools .gw-toggle { margin-left: 0; }
      .gw-copy-list-btn { font: 12px/1.4 "Microsoft JhengHei", sans-serif; border-radius: 999px; padding: 2px 9px; margin-left: 6px; cursor: pointer; border: 1px solid #0f766e; background: #f0fdfa; color: #0f766e; white-space: nowrap; vertical-align: middle; }
      .gw-copy-list-btn:hover { background: #ccfbf1; }
      .gw-due-pill { display: inline-block; margin-left: 4px; padding: 0 6px; border-radius: 999px; font: 700 11px/1.5 "Microsoft JhengHei", sans-serif; white-space: nowrap; vertical-align: middle; }
      .gw-due-pill.over { background: #fee2e2; color: #b91c1c; border: 1px solid #fca5a5; }
      .gw-due-pill.soon { background: #ffedd5; color: #c2410c; border: 1px solid #fdba74; }
      .gw-due-pill.near { background: #fef9c3; color: #854d0e; border: 1px solid #fde047; }`;
    (doc.head || doc.documentElement).appendChild(st);
  }

  function makeButtons(doc, getJob) {
    const wrap = doc.createElement('span');
    wrap.className = 'gw-btns';
    const post = doc.createElement('button');
    post.type = 'button';
    post.className = 'gw-btn post';
    post.textContent = '📤 送校網';
    post.title = '取得本文與附件，打開校網新增公告並自動帶入';
    const save = doc.createElement('button');
    save.type = 'button';
    save.className = 'gw-btn save';
    save.textContent = '📥 存檔';
    save.title = '把本文與附件存到「下載／公文」資料夾，依年月與文號整理';
    const emailBtn = doc.createElement('button');
    emailBtn.type = 'button';
    emailBtn.className = 'gw-btn email';
    emailBtn.textContent = '✉ 轉寄';
    emailBtn.title = '純本機讀取本文與附件（不亂存下載夾），整理成 Email 草稿方便轉寄同仁';
    const moreBtn = doc.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'gw-btn more';
    moreBtn.textContent = '⋯';
    moreBtn.title = '更多功能（存檔、轉寄 Email）';
    moreBtn.setAttribute('aria-label', '更多功能');
    const msg = doc.createElement('span');
    msg.className = 'gw-msg';
    msg.setAttribute('role', 'status');
    wrap.append(post, save, emailBtn, moreBtn, msg);

    const run = async (e, action) => {
      e.preventDefault();
      e.stopPropagation(); // 不要觸發公文清單本身的點選選單
      post.disabled = save.disabled = emailBtn.disabled = true;
      const setMsg = (t) => { msg.textContent = t; };
      try {
        setMsg('讀取中…');
        const { meta, gov, items } = await getJob(setMsg);
        const files = await downloadFiles(gov, items, setMsg);
        if (action === 'email') {
          setMsg('整理轉寄內容…');
          const res = await new Promise((resolve, reject) => {
            chrome.runtime.sendMessage({ type: 'GW_PREPARE_EMAIL', meta, files }, (r) => {
              if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
              if (!r || !r.ok) return reject(new Error((r && r.error) || '整理轉寄內容失敗'));
              resolve(r);
            });
          });
          setMsg(`✓ 已備妥轉寄（${res.files.length} 份檔案）`);
          openEmailModal(doc, res.draft, res.files, files, emailBtn);
          return;
        }
        setMsg(action === 'post' ? '開啟校網…' : '存檔中…');
        const res = await sendToBackground(action, meta, files);
        // 「送校網」改在真正於校網按下「填入校網表單」成功後才計入省時統計，避免只是點開預覽也誤算 +5 分
        if (action === 'save') bumpStat('save');
        setMsg(action === 'post'
          ? `✓ 已送出 ${files.length} 個檔案${res.saved ? '，並存檔' : ''}`
          : `✓ 已存 ${res.saved} 個檔案到下載／公文`);
      } catch (err) {
        if (isCtxInvalid(err)) {
          showReloadCard(doc);
          setMsg('⚠ 外掛剛更新，請按上方「立即重新整理」');
          return;
        }
        console.error('[公文自動填入]', err);
        setMsg('✗ ' + (err && err.message ? err.message : err));
      } finally {
        post.disabled = save.disabled = emailBtn.disabled = false;
      }
    };
    post.addEventListener('click', (e) => run(e, 'post'));
    save.addEventListener('click', (e) => run(e, 'save'));
    emailBtn.addEventListener('click', (e) => run(e, 'email'));
    moreBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const old = doc.querySelector('.gw-more-menu');
      if (old) { old.remove(); if (old._anchor === moreBtn) return; }
      const menu = doc.createElement('div');
      menu.className = 'gw-more-menu';
      menu._anchor = moreBtn;
      const u = globalThis.GW_UI_BUTTONS || {};
      if (u.save !== false) {
        const b1 = doc.createElement('button');
        b1.type = 'button'; b1.textContent = '📥 存檔';
        b1.addEventListener('click', (ev) => { menu.remove(); run(ev, 'save'); });
        menu.appendChild(b1);
      }
      if (u.email !== false) {
        const b2 = doc.createElement('button');
        b2.type = 'button'; b2.textContent = '✉ 轉寄 Email';
        b2.addEventListener('click', (ev) => { menu.remove(); run(ev, 'email'); });
        menu.appendChild(b2);
      }
      const b3 = doc.createElement('button');
      b3.type = 'button'; b3.textContent = '📋 複製文號＋主旨';
      b3.addEventListener('click', async (ev) => {
        ev.preventDefault(); ev.stopPropagation(); menu.remove();
        const tr = moreBtn.closest('tr');
        const mt = tr ? rowMeta(tr) : { docNo: '', subject: '' };
        const txt = [mt.docNo, mt.subject].filter(Boolean).join('｜');
        try { await navigator.clipboard.writeText(txt); msg.textContent = '✓ 已複製文號＋主旨'; }
        catch (err) { msg.textContent = '⚠ 複製失敗'; }
      });
      menu.appendChild(b3);
      if (!menu.children.length) return;
      for (const ev of ['mousedown', 'mouseup', 'dblclick']) menu.addEventListener(ev, (x) => x.stopPropagation());
      doc.body.appendChild(menu);
      const r = moreBtn.getBoundingClientRect();
      const win = doc.defaultView;
      menu.style.left = Math.max(4, Math.min(r.left + win.scrollX, win.scrollX + win.innerWidth - menu.offsetWidth - 8)) + 'px';
      menu.style.top = (r.bottom + win.scrollY + 4) + 'px';
    });
    // 擋掉 mousedown/mouseup 冒泡，避免表格列的選取或選單被觸發
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) wrap.addEventListener(ev, (e) => e.stopPropagation());
    return wrap;
  }

  // ---------- 偵測外掛剛自動更新（消滅 Extension context invalidated 英文錯誤） ----------
  function isCtxInvalid(err) {
    try { if (!chrome || !chrome.runtime || !chrome.runtime.id) return true; } catch (e) { return true; }
    return /context invalidated|message port closed/i.test(String((err && err.message) || err || ''));
  }
  function showReloadCard(doc) {
    if (!doc.body || doc.getElementById('gw-reload-bar')) return;
    const bar = doc.createElement('div');
    bar.id = 'gw-reload-bar';
    bar.className = 'gw-reload-bar';
    bar.setAttribute('role', 'alert');
    bar.innerHTML = '<div>🔄 <b>「公文自動填入」剛剛在背景自動更新到最新版囉！</b>按一下重新整理就能繼續順暢使用～</div><button type="button">🔄 立即重新整理</button>';
    bar.querySelector('button').addEventListener('click', () => location.reload());
    doc.body.insertBefore(bar, doc.body.firstChild);
  }

  // ---------- 純本機「本月省時小統計」（不上傳雲端） ----------
  function monthKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }
  function renderStatPill(doc, st) {
    const pill = doc.querySelector('.gw-stat-pill');
    if (!pill) return;
    const mk = monthKey();
    const s = st && st.month === mk ? st : { sign: 0, archive: 0, post: 0, save: 0, email: 0 };
    const sign = Number(s.sign) || 0;
    const arch = Number(s.archive) || 0;
    const post = Number(s.post) || 0;
    const em = Number(s.email) || 0;
    const sv = Number(s.save) || 0;
    const min = Math.round(sign * 2 + arch * 1.5 + post * 5 + em * 2 + sv * 1);
    if (min > 0) {
      pill.textContent = `本月省 ${min} 分`;
      pill.title = `本月累計：簽辦 ${sign}・歸檔 ${arch}・送校網 ${post}・轉寄 ${em}・存檔 ${sv}\n（點一下到「我的設定」查看明細或歸零）`;
      pill.hidden = false;
    } else {
      pill.hidden = true;
    }
  }
  function bumpStat(kind) {
    try {
      const mk = monthKey();
      chrome.storage.local.get('gwStats', (r) => {
        const cur = (r && r.gwStats && r.gwStats.month === mk) ? { ...r.gwStats } : { month: mk, sign: 0, archive: 0, post: 0, save: 0, email: 0 };
        cur[kind] = (Number(cur[kind]) || 0) + 1;
        chrome.storage.local.set({ gwStats: cur });
        renderStatPill(document, cur);
      });
    } catch (e) { /* ignore */ }
  }

  // ---------- 彈窗焦點鎖定（無障礙與鍵盤操作順暢） ----------
  function trapFocus(modalEl, restoreEl) {
    const getFocusable = () => [...modalEl.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), summary, textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
      .filter((el) => el.getClientRects().length);
    const first = getFocusable()[0];
    if (first) setTimeout(() => first.focus(), 20);
    const onKey = (e) => {
      if (e.key !== 'Tab') return;
      const list = getFocusable();
      if (!list.length) return;
      const head = list[0];
      const tail = list[list.length - 1];
      if (e.shiftKey && document.activeElement === head) { e.preventDefault(); tail.focus(); }
      else if (!e.shiftKey && document.activeElement === tail) { e.preventDefault(); head.focus(); }
    };
    modalEl.addEventListener('keydown', onKey);
    return () => {
      modalEl.removeEventListener('keydown', onKey);
      if (restoreEl && restoreEl.focus) { try { restoreEl.focus(); } catch (e) { /* ignore */ } }
    };
  }

  // ---------- 一鍵顯示／隱藏清單上的按鈕 & 窄螢幕精簡模式（記住設定，所有分頁同步） ----------
  const HIDE_KEY = 'odisHidden';
  const COMPACT_KEY = 'odisCompact';
  let hidden = false;
  let compact = false;
  function applyHidden() {
    document.documentElement.classList.toggle('gw-hidden', hidden);
    for (const t of document.querySelectorAll('.gw-toggle')) {
      t.setAttribute('aria-pressed', String(!hidden));
      t.textContent = hidden ? '📤 顯示送校網' : '🙈 隱藏';
      t.title = hidden ? '顯示每列的「送校網／存檔」按鈕' : '先把每列的「送校網／存檔」按鈕收起來，需要時再按一下打開';
    }
  }
  function applyCompact() {
    document.documentElement.classList.toggle('gw-compact', compact);
    for (const c of document.querySelectorAll('.gw-compact-btn')) {
      c.setAttribute('aria-pressed', String(compact));
      c.textContent = compact ? '▦ 展開' : '▤ 精簡';
      c.title = compact ? '展開每列全部按鈕' : '窄螢幕精簡模式：把「存檔／轉寄」收進 ⋯ 選單，表格不撐高';
    }
  }
  function setHidden(v) {
    hidden = v;
    applyHidden();
    try { chrome.storage.local.set({ [HIDE_KEY]: v }); } catch (e) { /* 擴充功能剛更新：本頁照樣切換 */ }
  }
  function setCompact(v) {
    compact = v;
    applyCompact();
    try { chrome.storage.local.set({ [COMPACT_KEY]: v }); } catch (e) { /* ignore */ }
  }
  const EXT_VER = (() => {
    try { return (chrome.runtime && chrome.runtime.getManifest && chrome.runtime.getManifest().version) || ''; } catch (e) { return ''; }
  })();
  function findToolbarHost(doc) {
    // 1. 優先找清單上方的「查 詢」按鈕
    const query = [...doc.querySelectorAll('input[type=submit], input[type=button], button')]
      .find((b) => /查\s*詢/.test(b.value || b.textContent || ''));
    if (query) return { kind: 'after', el: query };

    // 2. 會核／受會／決行等沒有「查詢」的頁面：找上方藍底資訊列（「目前資料共 … 筆」「友善列印」）左側空白區
    const infoEl = [...doc.querySelectorAll('td, div, p, span')]
      .filter((e) => /目前資料共\s*\d+\s*筆/.test(e.textContent || '') && !e.querySelector('table'))
      .sort((a, b) => a.textContent.length - b.textContent.length)[0];
    if (infoEl) {
      const tr = infoEl.closest('tr');
      if (tr && tr.cells && tr.cells.length >= 2) {
        const leftCell = tr.cells[0];
        if (leftCell !== infoEl.closest('td') && !leftCell.textContent.trim()) {
          return { kind: 'inside', el: leftCell };
        }
      }
      const box = infoEl.closest('td, div');
      if (box) {
        if (box.tagName === 'TR') return { kind: 'before', el: box.closest('table') || box };
        return { kind: 'prepend', el: box };
      }
    }

    // 3. 次優先：直接放在公文清單表格正上方
    const firstBtn = doc.querySelector('.gw-btns');
    const tbl = firstBtn && firstBtn.closest('table');
    if (tbl && tbl.parentElement) return { kind: 'before', el: tbl };

    // 4. 最後備援：右下角浮動
    return { kind: 'float', el: doc.body };
  }
  function placeToggle(doc) {
    if (doc.querySelector('.gw-toggle') || !doc.querySelector('.gw-btns')) return;
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'gw-toggle';
    btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); setHidden(!hidden); });
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) btn.addEventListener(ev, (e) => e.stopPropagation());

    const buildExtras = () => {
      const nodes = [];
      if (!doc.querySelector('.gw-opt-btn')) {
        const opt = doc.createElement('button');
        opt.type = 'button';
        opt.className = 'gw-opt-btn';
        opt.textContent = '⚙ 設定';
        opt.title = '打開「公文自動填入」我的設定（修改範本、檔號與檢查更新）';
        for (const ev of ['mousedown', 'mouseup', 'dblclick']) opt.addEventListener(ev, (e) => e.stopPropagation());
        opt.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          try { chrome.runtime.sendMessage({ type: 'GW_OPEN_OPTIONS' }); } catch (err) { if (isCtxInvalid(err)) showReloadCard(doc); }
        });
        nodes.push(opt);
      }
      if (!doc.querySelector('.gw-compact-btn')) {
        const cmp = doc.createElement('button');
        cmp.type = 'button';
        cmp.className = 'gw-compact-btn';
        for (const ev of ['mousedown', 'mouseup', 'dblclick']) cmp.addEventListener(ev, (e) => e.stopPropagation());
        cmp.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); setCompact(!compact); });
        nodes.push(cmp);
      }
      if (!doc.querySelector('.gw-copy-list-btn')) {
        const clb = doc.createElement('button');
        clb.type = 'button';
        clb.className = 'gw-copy-list-btn';
        clb.textContent = '📋 複製清單';
        clb.title = '一鍵複製本頁所有公文的「文號＋限辦日期＋主旨」，方便貼到 LINE 群或週會交辦';
        for (const ev of ['mousedown', 'mouseup', 'dblclick']) clb.addEventListener(ev, (e) => e.stopPropagation());
        clb.addEventListener('click', async (e) => {
          e.preventDefault(); e.stopPropagation();
          const lines = buildPageSummaryLines(doc);
          if (!lines.length) { clb.textContent = '本頁無公文'; setTimeout(() => { clb.textContent = '📋 複製清單'; }, 1800); return; }
          const tabName = activeTabLabel(doc);
          const text = [`【${tabName}｜共 ${lines.length} 件】`, ...lines].join('\n');
          try {
            await navigator.clipboard.writeText(text);
            clb.textContent = `✓ 已複製 ${lines.length} 件`;
          } catch (err) {
            clb.textContent = '⚠ 複製失敗';
          }
          setTimeout(() => { clb.textContent = '📋 複製清單'; }, 2400);
        });
        nodes.push(clb);
      }
      if (EXT_VER && !doc.querySelector('.gw-ver')) {
        const v = doc.createElement('span');
        v.className = 'gw-ver';
        v.textContent = 'v' + EXT_VER;
        nodes.push(v);
      }
      if (!doc.querySelector('.gw-stat-pill')) {
        const sp = doc.createElement('button');
        sp.type = 'button';
        sp.className = 'gw-stat-pill';
        sp.hidden = true;
        for (const ev of ['mousedown', 'mouseup', 'dblclick']) sp.addEventListener(ev, (e) => e.stopPropagation());
        sp.addEventListener('click', (e) => {
          e.preventDefault(); e.stopPropagation();
          try { chrome.runtime.sendMessage({ type: 'GW_OPEN_OPTIONS' }); } catch (err) { if (isCtxInvalid(err)) showReloadCard(doc); }
        });
        nodes.push(sp);
        try { chrome.storage.local.get('gwStats', (r) => renderStatPill(doc, r && r.gwStats)); } catch (e) { /* ignore */ }
      }
      return nodes;
    };

    const host = findToolbarHost(doc);
    if (host.kind === 'after') {
      host.el.insertAdjacentElement('afterend', btn);
      let prev = btn;
      for (const n of buildExtras()) { prev.insertAdjacentElement('afterend', n); prev = n; }
    } else if (host.kind === 'inside' || host.kind === 'prepend' || host.kind === 'before') {
      const bar = doc.createElement('div');
      bar.className = host.kind === 'before' ? 'gw-top-tools bar' : 'gw-top-tools';
      bar.append(btn, ...buildExtras());
      if (host.kind === 'inside') {
        host.el.style.textAlign = 'left';
        host.el.appendChild(bar);
      } else if (host.kind === 'prepend') {
        bar.style.cssFloat = 'left';
        host.el.insertBefore(bar, host.el.firstChild);
      } else {
        host.el.insertAdjacentElement('beforebegin', bar);
      }
    } else {
      btn.classList.add('float');
      doc.body.appendChild(btn);
    }
    applyHidden();
    applyCompact();
  }
  try {
    chrome.storage.local.get([HIDE_KEY, COMPACT_KEY, 'gwStats'], (r) => {
      hidden = !!(r && r[HIDE_KEY]);
      compact = !!(r && r[COMPACT_KEY]);
      applyHidden();
      applyCompact();
      renderStatPill(document, r && r.gwStats);
    });
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area !== 'local') return;
      if (ch[HIDE_KEY]) { hidden = !!ch[HIDE_KEY].newValue; applyHidden(); }
      if (ch[COMPACT_KEY]) { compact = !!ch[COMPACT_KEY].newValue; applyCompact(); }
      if (ch.gwStats) renderStatPill(document, ch.gwStats.newValue);
    });
  } catch (e) { /* ignore */ }

  // ---------- 更新完成後從設定頁自動進來：顯示新版就緒歡迎條 ----------
  function showUpdatedBanner(ver) {
    if (!ver || !document.body || document.getElementById('gw-odis-updated')) return;
    // 只在最外層或主框架顯示一次，避免多個 iframe 重複出現
    if (window.top !== window && !/USER_LIST_WORK|Home/i.test(location.pathname)) return;
    const bar = document.createElement('div');
    bar.id = 'gw-odis-updated';
    bar.className = 'gw-odis-updated';
    bar.setAttribute('role', 'status');
    bar.innerHTML = `<div>🎉 <b>「公文自動填入小幫手」已成功更新至最新版 v${ver}！</b><br><span style="font-size:12.5px">近期亮點：窄螢幕「▤ 精簡模式」、決行「🗄 批次歸檔核對」、純本機「✉ 轉寄 Email」（含常用群組＆複製無障礙 HTML）、本月省時小統計。</span></div>
      <button type="button" aria-label="關閉更新通知">知道了 ✕</button>`;
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) bar.addEventListener(ev, (e) => e.stopPropagation());
    bar.querySelector('button').addEventListener('click', (e) => { e.stopPropagation(); bar.remove(); });
    document.body.insertBefore(bar, document.body.firstChild);
    setTimeout(() => { if (bar.isConnected) bar.remove(); }, 15000);
  }
  try {
    chrome.storage.local.get('justUpdatedBannerVer', (r) => {
      const info = r && r.justUpdatedBannerVer;
      if (info && info.ver && Date.now() - (info.ts || 0) < 3 * 60 * 1000) {
        chrome.storage.local.remove('justUpdatedBannerVer', () => {});
        showUpdatedBanner(info.ver);
      }
    });
  } catch (e) { /* ignore */ }

  // ---------- 歸檔／自動傳送重整後保留 8 秒綠色確認提示，讓組長安心 ----------
  function showDoneBanner(info) {
    if (!info || !info.ok || !info.ts || !document.body || document.getElementById('gw-odis-done')) return;
    if (Date.now() - Number(info.ts) > 25000) return;
    try {
      const seen = sessionStorage.getItem('gwShownDoneTs');
      if (seen === String(info.ts)) return;
      sessionStorage.setItem('gwShownDoneTs', String(info.ts));
    } catch (e) { /* ignore */ }
    const bar = document.createElement('div');
    bar.id = 'gw-odis-done';
    bar.className = 'gw-odis-done';
    bar.setAttribute('role', 'status');
    const txt = document.createElement('div');
    txt.textContent = `✓ ${info.docNo ? '文號 ' + info.docNo + '：' : ''}${String(info.msg || '').replace(/^✓\s*/, '')}`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = '知道了 ✕';
    btn.addEventListener('click', (e) => { e.stopPropagation(); bar.remove(); });
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) bar.addEventListener(ev, (e) => e.stopPropagation());
    bar.append(txt, btn);
    document.body.insertBefore(bar, document.body.firstChild);
    setTimeout(() => { if (bar.isConnected) bar.remove(); }, 8000);
  }

  // ---------- 初次使用公文清單頁：頂部溫柔新手小導覽條 ----------
  const ODIS_GUIDE_KEY = 'odisGuideDismissed';
  let odisGuideDismissed = true; // 等讀取 storage 確認為 false 才顯示，避免閃爍
  function placeOdisGuide(doc) {
    if (odisGuideDismissed || !doc.body || doc.getElementById('gw-odis-guide') || !doc.querySelector('.gw-btns')) return;
    const bar = doc.createElement('div');
    bar.id = 'gw-odis-guide';
    bar.className = 'gw-odis-guide';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', '公文自動填入功能介紹');
    bar.innerHTML = `<div><b>👋 公文自動填入已就緒！</b>每列文號下方按鈕：
      <span class="gw-og-chips">
        <span class="gw-og-chip">📤 送校網（免下載發公告）</span>
        <span class="gw-og-chip">📥 存檔（自動分類進下載）</span>
        <span class="gw-og-chip">✍ 簽辦（一鍵填便簽）</span>
        <span class="gw-og-chip">🗄 歸檔（決行存查一鍵送出）</span>
      </span>
      （想暫時收起每列按鈕可點「🙈 隱藏」）</div>
      <div class="gw-og-act">
        <button type="button" class="gw-og-btn gw-og-opt">⚙ 我的設定</button>
        <a class="gw-og-btn" href="https://cagoooo.github.io/Akai/wish/" target="_blank" rel="noopener noreferrer" style="text-decoration:none">💬 回饋／許願</a>
        <button type="button" class="gw-og-btn ok gw-og-ok">我知道了 ✕</button>
      </div>`;
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) bar.addEventListener(ev, (e) => e.stopPropagation());
    bar.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.target.closest('.gw-og-opt')) {
        try { chrome.runtime.sendMessage({ type: 'GW_OPEN_OPTIONS' }); } catch (err) { /* ignore */ }
      } else if (e.target.closest('.gw-og-ok')) {
        odisGuideDismissed = true;
        bar.remove();
        try { chrome.storage.local.set({ [ODIS_GUIDE_KEY]: true }); } catch (err) { /* ignore */ }
      }
    });
    doc.body.insertBefore(bar, doc.body.firstChild);
  }
  try {
    chrome.storage.local.get(ODIS_GUIDE_KEY, (r) => {
      odisGuideDismissed = !!(r && r[ODIS_GUIDE_KEY]);
      if (!odisGuideDismissed) placeOdisGuide(document);
    });
  } catch (e) { /* ignore */ }

  // ---------- A. 公文清單（承辦公文匣、查詢結果…） ----------
  function cleanCellText(td) {
    if (!td) return '';
    if (!td.querySelector('.gw-btns, .gw-msg')) return (td.innerText || td.textContent || '').trim();
    const clone = td.cloneNode(true);
    clone.querySelectorAll('.gw-btns, .gw-msg').forEach((n) => n.remove());
    return (clone.textContent || '').trim();
  }
  function rowMeta(tr) {
    const cells = [...tr.children];
    const pop = cells.map((td) => td.getAttribute('onclick') || '').find((s) => /OpenPopMenuUser\(/.test(s)) || '';
    const docNo = (pop.match(/OpenPopMenuUser\(\s*event\s*,\s*'[^']*'\s*,\s*'([^']*)'/) || [])[1] ||
      (tr.innerText.match(/\b\d{10}\b/) || [])[0] || '';
    const popCells = cells.filter((td) => /OpenPopMenuUser\(/.test(td.getAttribute('onclick') || ''));
    const popTexts = popCells.map((td) => cleanCellText(td)).filter(Boolean);
    const subjCands = popTexts.filter((t) => !/^\d{10}\s*(?:檢視|電子檔)?$/.test(t.replace(/\s+/g, '')));
    let subject = (subjCands.length ? subjCands : popTexts).sort((a, b) => b.length - a.length)[0] || '';
    if (!subject || /^\d{10}/.test(subject.replace(/\s+/g, ''))) {
      const si = colIndex(tr, /^主旨$/) >= 0 ? colIndex(tr, /^主旨$/) : colIndex(tr, /主旨/);
      if (si >= 0 && tr.cells[si]) {
        const st = cleanCellText(tr.cells[si]);
        if (st && !/^\d{10}/.test(st.replace(/\s+/g, ''))) subject = st;
      }
    }
    const date = (tr.innerText.match(/\d{3}\/\d{2}\/\d{2}/) || [])[0] || '';
    // 各清單欄位順序不同（承辦公文匣第 2 格是機關；流程清單第 2 格是收文日期），日期、數字、「總收文」不算機關
    const agencyText = popCells[1] ? cleanCellText(popCells[1]) : '';
    let agency = /^[\d/\s]|收文|發文/.test(agencyText) || agencyText.length < 4 ? '' : agencyText;
    if (!agency) {
      const ai = colIndex(tr, /來文機關|發文機關|目前單位|主辦單位/);
      if (ai >= 0 && tr.cells[ai]) {
        const at = cleanCellText(tr.cells[ai]);
        if (at && !/^[\d/\s]|收文|發文/.test(at) && at.length >= 2) agency = at;
      }
    }
    return { docNo, subject: subject.replace(/\s+/g, ''), date, agency };
  }

  // 套用「面板按鈕顯示開關」（從「我的設定」讀取，預設全部開啟）
  function applyUiButtons() {
    const u = globalThis.GW_UI_BUTTONS || {};
    for (const k of ['post', 'save', 'email', 'sign', 'archive']) {
      document.documentElement.classList.toggle('gw-hide-' + k, u[k] === false);
    }
  }
  applyUiButtons();
  (globalThis.GW_CONFIG_READY || Promise.resolve()).then(applyUiButtons);
  globalThis.addEventListener('gw-config-changed', applyUiButtons);

  // ---------- 一鍵轉寄 Email 確認卡片（純本機，不送外部 AI、不加新主機權限） ----------
  function sizeText(n) {
    return n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round((n || 0) / 1024)) + ' KB';
  }
  async function copyRichEmail(draft) {
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard && navigator.clipboard.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([draft.htmlBody || ''], { type: 'text/html' }),
            'text/plain': new Blob([draft.plainBody || ''], { type: 'text/plain' }),
          }),
        ]);
        return true;
      }
    } catch (e) { /* fallback */ }
    try { await navigator.clipboard.writeText(draft.plainBody || ''); return true; } catch (e) { return false; }
  }
  function openEmailModal(doc, draft, renamedFiles, rawFiles, triggerEl) {
    const prev = doc.getElementById('gw-email-modal');
    if (prev) prev.remove();
    const esc = (s) => String(s || '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const groups = Array.isArray(globalThis.GW_EMAIL_GROUPS) ? globalThis.GW_EMAIL_GROUPS : [];
    const back = doc.createElement('div');
    back.id = 'gw-email-modal';
    back.className = 'gw-modal-back';
    const selected = renamedFiles.map((f, i) => ({ ...f, idx: i, include: !f.isMain }));
    const spdBadge = draft.speedPrefix ? `<span class="gw-spd-badge">${esc(draft.speedPrefix)}</span>` : '';
    back.innerHTML = `<div class="gw-modal" role="dialog" aria-modal="true" aria-label="純本機一鍵轉寄 Email">
      <div class="gw-modal-h email"><span>✉ 轉寄公文 Email 草稿（純本機・零 AI）</span><button type="button" class="gw-modal-x" aria-label="關閉">✕</button></div>
      <div class="gw-modal-b">
        <div style="font-size:13px;color:#0f766e;margin-bottom:6px;">${spdBadge}附件已於記憶體整理完成，不會自動塞滿下載資料夾（要夾檔時點下方「⬇ 存所選附件」）。</div>
        ${draft.skipped && draft.skipped.length ? `<div style="font-size:12.5px;color:#92400e;background:#fffbeb;border:1px solid #fde68a;border-radius:6px;padding:5px 8px;margin-bottom:8px;">已自動略過干擾檔：${esc(draft.skipped.join('、'))}</div>` : ''}
        <label style="font-weight:700;font-size:13px;">收件人（選填，可點群組一鍵帶入）</label>
        <input type="text" class="gw-email-field" id="gw-em-to" placeholder="例：a@example.org, b@example.org">
        ${groups.length ? `<div class="gw-grp-chips">${groups.map((g, gi) => `<button type="button" class="gw-grp-chip" data-gi="${gi}">＋ ${esc(g.name)}</button>`).join('')}</div>` : ''}
        <label style="font-weight:700;font-size:13px;">信件主旨</label>
        <input type="text" class="gw-email-field" id="gw-em-subj" value="${esc(draft.subject)}">
        <label style="font-weight:700;font-size:13px;">信件內文預覽（已去頭尾整理好）</label>
        <div class="gw-email-preview">${esc(draft.plainBody)}</div>
        <div style="font-weight:700;font-size:13px;margin:10px 0 6px;">隨信附件（勾選後可一鍵存檔拖進信箱）</div>
        <div id="gw-em-atts">${selected.map((f) => `<label class="gw-email-att"><input type="checkbox" data-i="${f.idx}" ${f.include ? 'checked' : ''}><span style="flex:1">${esc(f.name)}${f.isMain ? '（本文）' : ''}</span><span style="color:#64748b">${sizeText(f.size)}</span></label>`).join('')}</div>
        <div id="gw-em-status" style="font-size:12.5px;color:#0f766e;margin-top:6px;"></div>
      </div>
      <div class="gw-modal-f">
        <button type="button" class="gw-mbtn" id="gw-em-save">⬇ 存所選附件</button>
        ${draft.calendar && draft.calendar.url ? `<button type="button" class="gw-mbtn" id="gw-em-cal" title="加入 Google 日曆（${esc(draft.calendar.dateLabel || '')}）">📅 加入日曆</button>` : ''}
        <button type="button" class="gw-mbtn" id="gw-em-copyid" title="複製「文號｜主旨」，方便貼到 Google 表單或核銷單">📋 複製文號＋主旨</button>
        <button type="button" class="gw-mbtn" id="gw-em-a11y" title="複製符合 AA/AAA 無障礙規範的 HTML 原始碼，非 XOOPS 學校也能貼去公告">&lt;/&gt; 複製無障礙 HTML</button>
        <button type="button" class="gw-mbtn" id="gw-em-copy">📋 複製內文</button>
        <button type="button" class="gw-mbtn" id="gw-em-mailto">預設信箱開啟</button>
        <button type="button" class="gw-mbtn pri email" id="gw-em-gmail">開啟 Gmail 寫信</button>
      </div>
    </div>`;
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) back.addEventListener(ev, (e) => e.stopPropagation());
    let releaseFocus = () => {};
    const close = () => { releaseFocus(); back.remove(); };
    back.querySelector('.gw-modal-x').addEventListener('click', close);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    const status = back.querySelector('#gw-em-status');
    const toInput = back.querySelector('#gw-em-to');
    const subjInput = back.querySelector('#gw-em-subj');
    back.querySelectorAll('.gw-grp-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const g = groups[Number(chip.dataset.gi)];
        if (!g) return;
        const cur = toInput.value.trim();
        toInput.value = cur ? `${cur}, ${g.to}` : g.to;
        status.textContent = `✓ 已加入群組「${g.name}」`;
      });
    });
    back.querySelectorAll('#gw-em-atts input[type=checkbox]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const it = selected.find((x) => x.idx === Number(cb.dataset.i));
        if (it) it.include = cb.checked;
      });
    });
    const buildUrls = () => {
      const to = toInput.value.trim();
      const su = subjInput.value.trim() || draft.subject;
      const body = draft.plainBody.length > 1500 ? draft.plainBody.slice(0, 1480) + '\n…（完整內容請點「複製內文」貼上）' : draft.plainBody;
      return {
        gmail: `https://mail.google.com/mail/?view=cm&fs=1${to ? '&to=' + encodeURIComponent(to) : ''}&su=${encodeURIComponent(su)}&body=${encodeURIComponent(body)}`,
        mailto: `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(su)}&body=${encodeURIComponent(body)}`,
      };
    };
    const calBtn = back.querySelector('#gw-em-cal');
    if (calBtn && draft.calendar && draft.calendar.url) {
      calBtn.addEventListener('click', () => {
        window.open(draft.calendar.url, '_blank', 'noopener');
        status.textContent = `✓ 已開啟 Google 日曆草稿（${draft.calendar.dateLabel}），確認後按「儲存」即可！`;
      });
    }
    back.querySelector('#gw-em-copyid').addEventListener('click', async () => {
      const mNo = (draft.plainBody.match(/發文字號[：:]\s*([^\n]+)/) || [])[1] || '';
      const txt = [mNo.trim(), subjInput.value.trim() || draft.subject].filter(Boolean).join('｜');
      try { await navigator.clipboard.writeText(txt); status.textContent = `✓ 已複製：${txt}`; }
      catch (e) { status.textContent = '⚠ 複製失敗'; }
    });
    back.querySelector('#gw-em-a11y').addEventListener('click', async () => {
      const html = draft.a11yHtml || draft.htmlBody || '';
      try {
        await navigator.clipboard.writeText(html);
        status.textContent = '✓ 已複製 AA/AAA 無障礙 HTML 原始碼，可直接貼到其他公告系統！';
      } catch (e) {
        status.textContent = '⚠ 複製 HTML 失敗';
      }
    });
    let emailStatCounted = false;
    const markEmailUsed = () => {
      if (emailStatCounted) return;
      emailStatCounted = true;
      bumpStat('email');
    };
    back.querySelector('#gw-em-copy').addEventListener('click', async () => {
      const ok = await copyRichEmail(draft);
      if (ok) markEmailUsed();
      status.textContent = ok ? '✓ 已複製乾淨排版內文，可直接貼到 Gmail／Outlook！' : '⚠ 複製失敗，請手動選取預覽文字複製';
    });
    back.querySelector('#gw-em-save').addEventListener('click', async () => {
      const picked = selected.filter((x) => x.include).map((x) => {
        const orig = rawFiles.find((r) => r.name === x.origName);
        return orig ? { name: x.name, type: x.type, b64: orig.b64 } : null;
      }).filter(Boolean);
      if (!picked.length) { status.textContent = '請先勾選至少 1 個附件'; return; }
      status.textContent = '存檔中…';
      chrome.runtime.sendMessage({ type: 'GW_SAVE_EMAIL_FILES', subject: subjInput.value, files: picked }, (r) => {
        if (chrome.runtime.lastError || !r || !r.ok) {
          status.textContent = '✗ 存檔失敗：' + ((r && r.error) || (chrome.runtime.lastError && chrome.runtime.lastError.message) || '');
          return;
        }
        status.textContent = `✓ 已存 ${r.saved} 份附件到「下載／${r.folder}」，可直接拖進寫信視窗！`;
      });
    });
    back.querySelector('#gw-em-gmail').addEventListener('click', async () => {
      await copyRichEmail(draft);
      markEmailUsed();
      window.open(buildUrls().gmail, '_blank', 'noopener');
      status.textContent = '✓ 已開啟 Gmail 並預填主旨／內文（完整排版內文也已先複製好！）';
    });
    back.querySelector('#gw-em-mailto').addEventListener('click', async () => {
      await copyRichEmail(draft);
      markEmailUsed();
      location.href = buildUrls().mailto;
    });
    doc.body.appendChild(back);
    releaseFocus = trapFocus(back, triggerEl);
  }

  // ---------- 決行公文：批次一鍵歸檔（含主管批示核對、預設全不勾選、可暫停續送） ----------
  const BATCH_KEY = 'archiveBatch';
  function readSupervisorNote(tr) {
    const table = tr.closest('table');
    const isNoteHead = (h) => /(?:批示|意見|核稿)/.test(h) && !/日期|時間|限辦|收創|收文|發文|單位|長官|人員|層級|方式|狀態/.test(h);
    const head = table && [...table.querySelectorAll('tr')].find((r) => r.closest('table') === table && [...r.cells].some((c) => c.closest('table') === table && isNoteHead(c.textContent.trim())));
    if (head) {
      const idxs = [...head.cells].map((c, i) => (c.closest('table') === table && isNoteHead(c.textContent.trim()) ? i : -1)).filter((i) => i >= 0);
      for (const i of idxs) {
        const txt = tr.cells[i] ? tr.cells[i].textContent.replace(/\s+/g, ' ').trim() : '';
        if (txt && txt.length <= 40 && !/^(決行|存查|發文|\d+)$/.test(txt) && !/^\d{2,3}\/\d{1,2}\/\d{1,2}(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/.test(txt)) return txt;
      }
    }
    for (const td of tr.cells) {
      const t = td.textContent.replace(/\s+/g, ' ').trim();
      if (/^(如擬|悉|閱|准|可|照辦|依擬|擬辦如擬)$/.test(t)) return t;
    }
    return '';
  }
  function noteBadgeInfo(note) {
    if (/如擬/.test(note)) return { cls: 'good', label: note };
    if (/^(悉|閱|准|可|照辦|依擬)/.test(note)) return { cls: 'warn', label: note };
    if (note) return { cls: 'warn', label: note.slice(0, 16) };
    return { cls: 'none', label: '未讀到批示・請人工確認' };
  }
  // ---------- 相容 input／a／img 的公文系統按鈕選取器 ----------
  const SEL_EDMS_OPEN = 'input[onclick*="EDMS_Open_File"], a[onclick*="EDMS_Open_File"], img[onclick*="EDMS_Open_File"]';
  const SEL_GDMS_MSG = 'input[onclick*="GDMS_Message"], a[onclick*="GDMS_Message"], img[onclick*="GDMS_Message"]';

  // ---------- 限辦日期到期紅黃燈提醒（純視覺，零改動公文資料） ----------
  function parseRocDay(txt) {
    const m = String(txt || '').trim().match(/^(\d{2,4})([/-])(\d{1,2})\2(\d{1,2})(?:\s+(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)?$/);
    if (!m) return null;
    const year = Number(m[1]) + (m[1].length === 4 ? 0 : 1911);
    const d = new Date(year, Number(m[3]) - 1, Number(m[4]));
    if (year < 1912 || d.getFullYear() !== year || d.getMonth() + 1 !== +m[3] || d.getDate() !== +m[4]) return null;
    return d;
  }
  function duePill(doc, due, today) {
    if (!due) return null;
    const diff = Math.round((due.getTime() - today.getTime()) / 86400000);
    if (diff > 3) return null;
    const pill = doc.createElement('span');
    pill.className = 'gw-due-pill ' + (diff < 0 ? 'over' : diff <= 1 ? 'soon' : 'near');
    pill.textContent = diff < 0 ? '逾期' + Math.abs(diff) + '天' :
      diff === 0 ? '今天到期' : diff === 1 ? '明天到期' : '剩' + diff + '天';
    return pill;
  }
  function markDueDates(doc) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    // 只看真正包含 .gw-btns 的「最內層資料列」，絕不掃到包住整張表格的外層排版 <tr>
    for (const w of doc.querySelectorAll('.gw-btns')) {
      const tr = w.closest('tr');
      if (!tr || tr.querySelector('table')) continue;
      const ci = colIndex(tr, /^限辦日期$/) >= 0 ? colIndex(tr, /^限辦日期$/) : colIndex(tr, /限辦日期|辦理期限/);
      if (ci < 0 || !tr.cells[ci]) continue;
      const td = tr.cells[ci];
      if (td.dataset.gwDueDone || td.querySelector('table')) continue;
      const raw = (td.textContent || '').trim();
      // 該格必須真的是單純日期（避免抓到內含多個欄位的排版格）
      if (!/^\d{2,3}\/\d{1,2}\/\d{1,2}$/.test(raw)) continue;
      td.dataset.gwDueDone = '1';
      const pill = duePill(doc, parseRocDay(raw), today);
      if (pill) td.appendChild(pill);
    }
  }
  function activeTabLabel(doc) {
    const tds = [...doc.querySelectorAll('td')].filter((td) => /^(主辦|受會|決行|會核)公文\(\d+\)$/.test(td.textContent.trim()));
    if (tds.length) {
      for (const td of tds) {
        const others = tds.filter((x) => x !== td).map((x) => x.className);
        if (!others.length || !others.includes(td.className)) return td.textContent.trim().replace(/\(\d+\)$/, '');
      }
    }
    if (isCommitList()) return '決行公文';
    return '公文清單';
  }
  function buildPageSummaryLines(doc) {
    const out = [];
    for (const w of doc.querySelectorAll('.gw-btns')) {
      const tr = w.closest('tr');
      if (!tr) continue;
      const mt = rowMeta(tr);
      const ci = colIndex(tr, /^限辦日期$/) >= 0 ? colIndex(tr, /^限辦日期$/) : colIndex(tr, /限辦日期|辦理期限/);
      const dueM = ci >= 0 && tr.cells[ci] ? ((tr.cells[ci].textContent || '').trim().match(/^\d{2,3}\/\d{1,2}\/\d{1,2}/) || [])[0] || '' : '';
      const line = `${out.length + 1}. ${mt.docNo || '無文號'}${dueM ? `（限辦 ${dueM}）` : ''} ${mt.subject || ''}`.trim();
      out.push(line);
    }
    return out;
  }

  function getArchiveCandidates(doc) {
    const out = [];
    for (const tr of doc.querySelectorAll('tr')) {
      const send = tr.querySelector(SEL_GDMS_MSG);
      const ci = colIndex(tr, /^結案方式$/);
      const how = ci >= 0 && tr.cells[ci] ? tr.cells[ci].textContent.trim() : '';
      if (!send || how !== '存查') continue;
      const meta = rowMeta(tr);
      if (!meta.docNo) continue;
      const note = readSupervisorNote(tr);
      const di = colIndex(tr, /^決行日期$/) >= 0 ? colIndex(tr, /^決行日期$/) : colIndex(tr, /決行日期/);
      const commitDate = di >= 0 && tr.cells[di] ? cleanCellText(tr.cells[di]).replace(/\s+/g, ' ').trim() : '';
      out.push({ tr, send, docNo: meta.docNo, subject: meta.subject, date: meta.date, commitDate, agency: meta.agency, note });
    }
    return out;
  }
  async function startArchiveItem(item, doc) {
    const b = item.tr && item.tr.querySelector('.gw-btn.archive');
    if (b) { b.disabled = true; b.textContent = '🗄 歸檔中…'; }
    const msg = item.tr && item.tr.querySelector('.gw-msg');
    if (msg) msg.textContent = `🗄 ${item.docNo} 批次歸檔中…`;
    await chrome.storage.local.set({ pendingArchive: { docNo: item.docNo, ts: Date.now() } });
    item.send.click();
  }
  async function stopArchiveBatch(doc) {
    await chrome.storage.local.remove(BATCH_KEY);
    const bar = doc.getElementById('gw-batch-bar');
    if (bar) bar.remove();
  }
  function renderBatchBar(doc, state) {
    let bar = doc.getElementById('gw-batch-bar');
    if (!state || !state.active) { if (bar) bar.remove(); return; }
    if (!bar) {
      bar = doc.createElement('div');
      bar.id = 'gw-batch-bar';
      doc.body.insertBefore(bar, doc.body.firstChild);
    }
    bar.className = 'gw-batch-bar' + (state.paused ? ' paused' : '');
    const doneN = (state.done || []).length;
    const total = doneN + (state.queue || []).length;
    const msg = state.paused
      ? `⏸ 批次歸檔已暫停（已完成 ${doneN}/${total} 件）${state.reason ? '：' + state.reason : ''}`
      : `🗄 批次歸檔進行中：已完成 ${doneN}/${total} 件${state.current ? '，正在處理 ' + state.current : ''}`;
    bar.innerHTML = `<div><b>${msg}</b></div><div style="display:flex;gap:6px;">
      <button type="button" class="gw-mbtn pri" id="gw-bb-resume">${state.paused ? '已完成，檢查並續送' : '▶ 檢查並續送'}</button>
      <button type="button" class="gw-mbtn danger" id="gw-bb-stop">停止批次</button>
    </div>`;
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) bar.addEventListener(ev, (e) => e.stopPropagation());
    bar.querySelector('#gw-bb-stop').addEventListener('click', () => stopArchiveBatch(doc));
    const resume = bar.querySelector('#gw-bb-resume');
    if (resume) {
      resume.addEventListener('click', async () => {
        const next = { ...state, paused: false, reason: '', ts: Date.now() };
        await chrome.storage.local.set({ [BATCH_KEY]: next });
        tickArchiveBatch(doc);
      });
    }
  }
  let batchTicking = false;
  let batchPollTimer = 0;
  function stopBatchPoll() {
    if (batchPollTimer) { clearInterval(batchPollTimer); batchPollTimer = 0; }
  }
  function ensureBatchPoll(doc) {
    if (batchPollTimer) return;
    batchPollTimer = setInterval(() => {
      if (!isCommitList()) { stopBatchPoll(); return; }
      tickArchiveBatch(doc);
    }, 3000);
  }
  async function tickArchiveBatch(doc) {
    if (!isCommitList() || batchTicking) return;
    batchTicking = true;
    try {
      const r = await chrome.storage.local.get([BATCH_KEY, 'lastArchive']);
      const st = r && r[BATCH_KEY];
      if (!st || !st.active) { stopBatchPoll(); renderBatchBar(doc, null); return; }
      if (Date.now() - (st.ts || 0) > 30 * 60 * 1000) { stopBatchPoll(); await stopArchiveBatch(doc); return; }
      const cands = getArchiveCandidates(doc);
      // 若剛剛完成 current 那件（收到 lastArchive，或該筆已從決行清單消失超過 3.5 秒），更新進度並續送下一件
      const last = r && r.lastArchive;
      const lastMatched = !!(st.current && last && last.docNo === st.current && Number(last.ts) >= Number(st.stepTs || 0));
      const goneFromList = !!(st.current && !cands.some((c) => c.docNo === st.current) && (
        (last && last.ok && Number(last.ts) >= Number(st.stepTs || 0)) ||
        (Date.now() - Number(st.stepTs || 0) >= 3500)
      ));
      if (lastMatched || goneFromList) {
        if ((lastMatched && last.ok) || (!lastMatched && goneFromList)) {
          st.done = [...new Set([...(st.done || []), st.current])];
          st.queue = (st.queue || []).filter((q) => q.docNo !== st.current);
          st.current = '';
          st.paused = false;
          st.reason = '';
          st.ts = Date.now();
          await chrome.storage.local.set({ [BATCH_KEY]: st });
        } else {
          stopBatchPoll();
          st.paused = true;
          st.reason = `文號 ${st.current} 未完成（請手動確認憑證視窗或該件狀態）`;
          st.ts = Date.now();
          await chrome.storage.local.set({ [BATCH_KEY]: st });
          renderBatchBar(doc, st);
          return;
        }
      }
      if (!st.queue || !st.queue.length) {
        const n = (st.done || []).length;
        const skippedList = Array.isArray(st.skipped) ? st.skipped : [];
        stopBatchPoll();
        await stopArchiveBatch(doc);
        const tail = skippedList.length ? `（另略過／未完成 ${skippedList.length} 件：${skippedList.join('、')}）` : '';
        showDoneBanner({ ok: true, docNo: '', msg: `批次歸檔完成！共送出 ${n} 件存查公文${tail}`, ts: Date.now() });
        return;
      }
      renderBatchBar(doc, st);
      if (st.paused) { stopBatchPoll(); return; }
      if (st.current) { ensureBatchPoll(doc); return; }
      // 找下一件；若已不在畫面上（可能已手動送出）就自動標記略過繼續
      const next = st.queue[0];
      const hit = cands.find((c) => c.docNo === next.docNo);
      if (!hit) {
        st.skipped = [...new Set([...(st.skipped || []), next.docNo])];
        st.queue = st.queue.slice(1);
        st.ts = Date.now();
        await chrome.storage.local.set({ [BATCH_KEY]: st });
        setTimeout(() => tickArchiveBatch(doc), 300);
        return;
      }
      st.current = next.docNo;
      st.stepTs = Date.now();
      st.ts = Date.now();
      await chrome.storage.local.set({ [BATCH_KEY]: st });
      renderBatchBar(doc, st);
      ensureBatchPoll(doc);
      setTimeout(() => startArchiveItem(hit, doc), 1200);
    } catch (e) { /* ignore */ } finally { batchTicking = false; }
  }
  function openBatchArchiveModal(doc) {
    const prev = doc.getElementById('gw-batch-modal');
    if (prev) prev.remove();
    const cands = getArchiveCandidates(doc);
    if (!cands.length) return;
    const esc = (s) => String(s || '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const back = doc.createElement('div');
    back.id = 'gw-batch-modal';
    back.className = 'gw-modal-back';
    const hasAnyNote = cands.some((c) => !!(c.note || '').trim());
    const hasRuNi = cands.some((c) => /如擬/.test(c.note || ''));
    const introHtml = hasAnyNote
      ? `為確保安全，下方名單<b>預設全部不勾選</b>！請核對主管批示（<span class="gw-note-pill good">如擬</span> 綠標、<span class="gw-note-pill warn">悉／閱</span> 黃標）後再勾選要歸檔的公文。系統會逐件依序送出，遇憑證視窗會自動暫停等您確認。`
      : `為確保安全，下方名單<b>預設全部不勾選</b>！本頁清單未顯示主管批示欄，請直接核對主旨與決行時間後再勾選或按「全選」。系統會逐件依序送出，遇憑證視窗會自動暫停等您確認。`;
    const onlyOkTitle = hasRuNi
      ? '只勾選批示含「如擬」的可見公文'
      : (hasAnyNote ? '本頁沒有批示含「如擬」的公文' : '本頁清單未顯示批示欄，請核對主旨後勾選或按「全選」');
    back.innerHTML = `<div class="gw-modal" role="dialog" aria-modal="true" aria-label="決行存查批次歸檔核對">
      <div class="gw-modal-h"><span>🗄 決行存查・批次歸檔核對（共 ${cands.length} 件）</span><button type="button" class="gw-modal-x" aria-label="關閉">✕</button></div>
      <div class="gw-modal-b">
        <p style="margin:0 0 10px;font-size:13px;color:#334155;">${introHtml}</p>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px;">
          <input type="text" id="gw-bm-search" placeholder="🔍 篩選文號／主旨／機關／時間…" style="flex:1;min-width:160px;padding:6px 10px;border:1px solid #cbd5e1;border-radius:8px;font:inherit;font-size:13px;">
          <button type="button" class="gw-mbtn" id="gw-bm-all" title="勾選目前顯示的所有公文">全選</button>
          <button type="button" class="gw-mbtn" id="gw-bm-only-ok" ${hasRuNi ? '' : 'disabled'} title="${esc(onlyOkTitle)}">只勾「如擬」</button>
          <button type="button" class="gw-mbtn" id="gw-bm-none" title="取消勾選所有公文">取消全選</button>
        </div>
        <div id="gw-bm-list">${cands.map((c, i) => {
          const b = noteBadgeInfo(c.note);
          const dateLabel = c.commitDate ? `決行 ${c.commitDate}` : (c.date || '');
          const metaText = [c.agency, dateLabel].filter(Boolean).join('｜');
          const hay = [c.docNo, c.subject, c.agency, c.note, c.commitDate || c.date].join(' ').toLowerCase();
          return `<label class="gw-batch-row" data-hay="${esc(hay)}">
            <input type="checkbox" data-i="${i}" data-note="${esc(c.note)}">
            <div class="gw-batch-info">
              <div class="gw-batch-subj">${esc(c.docNo)}　${esc(c.subject || '（無主旨）')}<span class="gw-note-pill ${b.cls}">${esc(b.label)}</span></div>
              ${metaText ? `<div class="gw-batch-meta">${esc(metaText)}</div>` : ''}
            </div>
          </label>`;
        }).join('')}</div>
      </div>
      <div class="gw-modal-f">
        <span id="gw-bm-count" style="margin-right:auto;font-size:13px;color:#475569;">已選 0 / ${cands.length} 件</span>
        <button type="button" class="gw-mbtn" id="gw-bm-cancel">取消</button>
        <button type="button" class="gw-mbtn pri" id="gw-bm-go" disabled>開始批次歸檔</button>
      </div>
    </div>`;
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) back.addEventListener(ev, (e) => e.stopPropagation());
    const close = () => { releaseFocus(); back.remove(); };
    let releaseFocus = () => {};
    const go = back.querySelector('#gw-bm-go');
    const count = back.querySelector('#gw-bm-count');
    const boxes = [...back.querySelectorAll('#gw-bm-list input[type=checkbox]')];
    const searchIn = back.querySelector('#gw-bm-search');
    const refresh = () => {
      const n = boxes.filter((x) => x.checked).length;
      const vis = boxes.filter((x) => { const r = x.closest('.gw-batch-row'); return !r || r.style.display !== 'none'; }).length;
      const visNote = vis < cands.length ? `（篩選顯示 ${vis} 件）` : '';
      count.textContent = `已選 ${n} / ${cands.length} 件${visNote}`;
      go.disabled = n === 0;
    };
    if (searchIn) {
      searchIn.addEventListener('input', () => {
        const q = searchIn.value.trim().toLowerCase();
        back.querySelectorAll('#gw-bm-list .gw-batch-row').forEach((row) => {
          row.style.display = !q || (row.dataset.hay || '').includes(q) ? '' : 'none';
        });
        refresh();
      });
    }
    boxes.forEach((cb) => cb.addEventListener('change', refresh));
    back.querySelector('#gw-bm-all').addEventListener('click', () => {
      boxes.forEach((cb) => {
        const row = cb.closest('.gw-batch-row');
        if (row && row.style.display !== 'none') cb.checked = true;
      });
      refresh();
    });
    back.querySelector('#gw-bm-only-ok').addEventListener('click', () => {
      if (!hasRuNi) return;
      boxes.forEach((cb) => {
        const row = cb.closest('.gw-batch-row');
        if (row && row.style.display !== 'none') cb.checked = /如擬/.test(cb.dataset.note || '');
      });
      refresh();
    });
    back.querySelector('#gw-bm-none').addEventListener('click', () => {
      boxes.forEach((cb) => { cb.checked = false; });
      refresh();
    });
    back.querySelector('.gw-modal-x').addEventListener('click', close);
    back.querySelector('#gw-bm-cancel').addEventListener('click', close);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    go.addEventListener('click', async () => {
      const queue = boxes.filter((cb) => cb.checked).map((cb) => {
        const c = cands[Number(cb.dataset.i)];
        return { docNo: c.docNo, subject: c.subject };
      });
      if (!queue.length) return;
      close();
      await chrome.storage.local.set({ [BATCH_KEY]: { active: true, paused: false, queue, done: [], current: '', reason: '', ts: Date.now(), stepTs: 0 } });
      tickArchiveBatch(doc);
    });
    doc.body.appendChild(back);
    releaseFocus = trapFocus(back, doc.querySelector('.gw-btn.batch-archive'));
  }
  function placeBatchArchiveBtn(doc) {
    if (!isCommitList()) return;
    const cands = getArchiveCandidates(doc);
    let btn = doc.querySelector('.gw-btn.batch-archive');
    if (!cands.length || (globalThis.GW_UI_BUTTONS && globalThis.GW_UI_BUTTONS.archive === false)) {
      if (btn) btn.remove();
      return;
    }
    const anchor = doc.querySelector('.gw-opt-btn') || doc.querySelector('.gw-toggle');
    if (!anchor) return;
    if (!btn) {
      btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'gw-btn batch-archive';
      btn.title = '一次核對並批次歸檔本頁勾選的決行存查公文';
      for (const ev of ['mousedown', 'mouseup', 'dblclick']) btn.addEventListener(ev, (e) => e.stopPropagation());
      btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openBatchArchiveModal(doc); });
      anchor.insertAdjacentElement('afterend', btn);
    }
    btn.textContent = `🗄 批次歸檔 (${cands.length})`;
  }

  // ---------- 主辦公文：✍ 簽辦（選範本 → 打開公文製作 → 自動填便簽） ----------
  // 清單上方分頁「主辦公文(2)」是不是目前選取的那一頁（選取中的分頁 class 跟其他分頁不同）
  function isActiveTab(doc, prefixRe) {
    const tds = [...doc.querySelectorAll('td')].filter((td) => /^(主辦|受會|決行|會核)公文\(\d+\)$/.test(td.textContent.trim()));
    const target = tds.find((td) => prefixRe.test(td.textContent.trim()));
    if (!target) return false;
    const others = tds.filter((td) => td !== target).map((td) => td.className);
    return others.length ? !others.includes(target.className) : true;
  }
  const isMainTab = (doc) => isActiveTab(doc, /^主辦/);
  const isReviewTab = (doc) => isActiveTab(doc, /^(受會|會核)/);
  const QUICK_REVIEW_TPLS = [
    { label: '敬悉', text: '敬悉。', level: '第二層決行' },
    { label: '本處室無意見', text: '本處室無意見，敬悉。', level: '第二層決行' },
    { label: '配合辦理', text: '敬悉，配合辦理。', level: '第二層決行' },
    { label: '同意會辦', text: '同意會辦。', level: '第二層決行' },
  ];

  let signMenu = null;
  function closeSignMenu() { if (signMenu) { signMenu.remove(); signMenu = null; } }
  function openSignMenu(doc, anchor, tr, isReview = false) {
    closeSignMenu();
    const baseT = globalThis.GW_SIGN_TEMPLATES || [];
    const T = isReview ? [...QUICK_REVIEW_TPLS, ...baseT] : baseT;
    const C = globalThis.GW_FILE_CLASSES || [];
    const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
    const meta = rowMeta(tr);
    const docNo = meta.docNo;
    const ready = isReview ? (C.length > 0 || !!(globalThis.GW_CONFIGURED)) : (!!globalThis.GW_CONFIGURED && baseT.length && C.length);
    const rec = ready && globalThis.GW_RECOMMEND_TEMPLATE ? globalThis.GW_RECOMMEND_TEMPLATE(T, meta.subject) : null;
    const m = doc.createElement('div');
    m.className = 'gw-signmenu';
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-label', `${docNo} ${isReview ? '會辦意見' : '簽辦範本'}`);
    // 會辦對象是個人（有所屬單位）時，選單只顯示單位，不把姓名直接寫在畫面上（2026-11-15 使用者要求）
    const coTag = (t) => (globalThis.GW_CO_SUMMARY ? globalThis.GW_CO_SUMMARY(t) : (t.coUnit ? '＋會辦' + (t.coUnitParent || t.coUnit) : ''));
    m.innerHTML = `<div class="gw-sm-h">✍ ${docNo} ${isReview ? '會辦／會核意見（處室主管常用）' : '簽辦（自動填便簽）'}</div>
      ${ready ? `${rec ? `<div class="gw-rec-note">✨ 本機推薦「<b>${esc(rec.label)}</b>」（${esc(rec.reason)}）</div>` : ''}
      <label class="gw-sm-auto"><input type="checkbox" name="gw-auto" ${isReview ? '' : 'checked'}> 填好後自動傳送（陳核／會辦／核稿${globalThis.GW_ALLOW_DECISION_SEND ? '／決行' : ''}）</label>
      ${C.length ? `<div class="gw-sm-cls">${C.map((c, i) => `<label><input type="radio" name="gw-cls" value="${esc(c.cls)}" ${i === 0 ? 'checked' : ''}> ${esc(c.cls)} ${esc(c.name)}</label>`).join('')}</div>` : ''}
      ${T.map((t, i) => `<button type="button" class="gw-sm-tpl${rec && rec.index === i ? ' rec' : ''}" data-i="${i}">${rec && rec.index === i ? '<span class="gw-rec-pill">推薦</span>' : ''}${esc(t.label)}<small>${esc(t.level)}${esc(coTag(t))}</small></button>`).join('')}
      <button type="button" class="gw-sm-tpl gw-sm-setup"><small>⚙ 修改我的範本與檔號（遇 306 未立案點這裡改）${EXT_VER ? '・v' + EXT_VER : ''}</small></button>`
    : `<p class="gw-sm-auto">第一次使用，請先填寫自己的常用擬辦內容和檔號。</p>
      <button type="button" class="gw-sm-tpl gw-sm-setup">⚙ 填寫我的設定<small>只要填一次</small></button>`}
      <button type="button" class="gw-sm-x" aria-label="關閉">✕</button>`;
    for (const ev of ['mousedown', 'mouseup', 'dblclick']) m.addEventListener(ev, (e) => e.stopPropagation());
    m.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (e.target.closest('.gw-sm-x')) return closeSignMenu();
      if (e.target.closest('.gw-sm-setup')) {
        closeSignMenu();
        try { chrome.runtime.sendMessage({ type: 'GW_OPEN_OPTIONS' }); } catch (err) { /* 擴充功能剛更新 */ }
        return;
      }
      const b = e.target.closest('.gw-sm-tpl');
      if (!b) return;
      const t = T[Number(b.dataset.i)];
      if (!t) return;
      const cls = (m.querySelector('input[name=gw-cls]:checked') || {}).value || (C[0] && C[0].cls) || '';
      const c = C.find((x) => x.cls === cls) || C[0] || { cls: '', caseNo: '01' };
      // 設定有問題就不打開公文製作，直接帶到「我的設定」那一格
      const fix = globalThis.GW_CHECK_CO && globalThis.GW_CHECK_CO(t);
      if (fix) {
        closeSignMenu();
        const note = tr.querySelector('.gw-msg');
        if (note) note.textContent = `⚠ ${fix.msg}（已開啟「⚙ 我的設定」並框出那一格）`;
        try { chrome.runtime.sendMessage({ type: 'GW_OPEN_OPTIONS', fix }); } catch (err) { if (note) note.textContent = `⚠ ${fix.msg}`; }
        return;
      }
      const pencil = tr.querySelector(SEL_EDMS_OPEN);
      if (!pencil) { b.textContent = '找不到這列的「公文製作」按鈕'; return; }
      const autoSend = !!(m.querySelector('input[name=gw-auto]') || {}).checked;
      try {
        await chrome.storage.local.set({ signAutoSend: autoSend, pendingSign: { docNo, ts: Date.now(), label: t.label, text: t.text, level: t.level, coUnit: t.coUnit || '', coUnitParent: t.coUnitParent || '', coUnits: t.coUnits || [], fileClass: c.cls, caseNo: c.caseNo, autoSend, allowDecisionSend: !!globalThis.GW_ALLOW_DECISION_SEND } });
      } catch (err) {
        if (isCtxInvalid(err)) { showReloadCard(doc); closeSignMenu(); return; }
        b.textContent = '擴充功能已更新，請重新整理公文系統'; return;
      }
      closeSignMenu();
      const msg = tr.querySelector('.gw-msg');
      if (msg) msg.textContent = `✍ 開啟公文製作，填入「${t.label}」${autoSend ? '後自動傳送' : ''}…`;
      pencil.click(); // 跟手動按「✏ 公文製作」一樣
    });
    doc.body.appendChild(m);
    signMenu = m; // 記下開著的選單，✕／Esc／點外面才關得掉（v1.4.0～v1.8.3 漏寫，✕ 按了沒反應）
    // 主辦公文「自動傳送」預設打勾（使用者 2026-11-06 要求一次到位），會辦／會核預設不勾讓主任先看過
    if (!isReview) {
      try { chrome.storage.local.get('signAutoSend').then((r) => { const cb = m.querySelector('input[name=gw-auto]'); if (cb) cb.checked = r.signAutoSend !== false; }); } catch (e) { /* ignore */ }
    }
    const r = anchor.getBoundingClientRect();
    const win = doc.defaultView;
    m.style.left = Math.max(4, Math.min(r.left + win.scrollX, win.scrollX + win.innerWidth - m.offsetWidth - 8)) + 'px';
    m.style.top = (r.bottom + win.scrollY + 4) + 'px';
    const first = m.querySelector('.gw-sm-tpl');
    if (first) first.focus();
  }

  function addSignButton(doc, wrap, tr, isReview = false) {
    if (wrap.querySelector('.gw-btn.sign') || !tr.querySelector(SEL_EDMS_OPEN)) return;
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = 'gw-btn sign' + (isReview ? ' review' : '');
    b.textContent = isReview ? '✍ 會辦' : '✍ 簽辦';
    b.title = isReview
      ? '受會／會核公文：快速填入「敬悉／本處室無意見／配合辦理」等常用意見'
      : '選簽辦範本，自動打開公文製作並填好便簽（檔號、決行層級、內容）；儲存與傳送由您自己按';
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openSignMenu(doc, b, tr, isReview); });
    wrap.insertBefore(b, wrap.querySelector('.gw-msg'));
  }

  // ---------- 決行公文：🗄 歸檔（存查公文一鍵送檔管人員） ----------
  // 流程（公文系統自己的步驟，擴充功能只是代按）：
  //   傳送至下一關 → 「送下一關(存查歸檔)」確認窗按確定 → 公文製作（決行模式）→ 傳送歸檔 → 線上簽核傳送按確定
  const ARCHIVE_MAX_AGE = 3 * 60 * 1000;
  const isCommitList = () => /USER_LIST_WORK_Commit/i.test(location.pathname);
  function colIndex(tr, re) {
    const table = tr.closest('table');
    if (!table) return -1;
    // 只看「同一個 table」的直屬標題列，絕不誤抓外層或內層巢狀表格的欄位索引
    const head = [...table.querySelectorAll('tr')].find((r) => r.closest('table') === table && [...r.cells].some((c) => c.closest('table') === table && re.test(c.textContent.trim())));
    return head ? [...head.cells].findIndex((c) => re.test(c.textContent.trim())) : -1;
  }
  function addArchiveButton(doc, wrap, tr) {
    if (wrap.querySelector('.gw-btn.archive')) return;
    const send = tr.querySelector(SEL_GDMS_MSG);
    const ci = colIndex(tr, /^結案方式$/);
    const how = ci >= 0 && tr.cells[ci] ? tr.cells[ci].textContent.trim() : '';
    if (!send || how !== '存查') return; // 只處理「存查」；發文等其他結案方式照原本流程
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = 'gw-btn archive';
    b.textContent = '🗄 歸檔';
    b.title = '存查歸檔：自動走「傳送至下一關 → 傳送歸檔 → 檔管人員」並用已記住的憑證 PIN 確定';
    b.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (b.disabled) return;
      const docNo = rowMeta(tr).docNo;
      const msg = wrap.querySelector('.gw-msg');
      // 使用者要求一鍵到底（2026-11-06）：按一下就執行，不再要求按第二次確認
      b.disabled = true;
      b.textContent = '🗄 歸檔中…';
      try {
        await chrome.storage.local.set({ pendingArchive: { docNo, ts: Date.now() } });
      } catch (err) {
        if (isCtxInvalid(err)) { showReloadCard(doc); }
        if (msg) msg.textContent = '✗ 擴充功能已更新，請按上方「立即重新整理」';
        b.disabled = false;
        b.textContent = '🗄 歸檔';
        return;
      }
      if (msg) msg.textContent = `🗄 ${docNo} 存查歸檔中…（公文製作視窗會自動處理；若「確定」出現紅框請自己按）`;
      send.click(); // 跟手動按「傳送至下一關」一樣
    });
    wrap.insertBefore(b, wrap.querySelector('.gw-msg'));
  }

  // 「請設定公文(…)複/傳閱後，將公文送下一關(存查歸檔)並清稿處理!!」確認窗：是擴充功能送來的就代按確定
  async function handleArchiveConfirm() {
    if (!/GDMS_Message/i.test(location.pathname)) return;
    let job = null;
    try { job = (await chrome.storage.local.get('pendingArchive')).pendingArchive; } catch (e) { return; }
    if (!job || Date.now() - job.ts > ARCHIVE_MAX_AGE) return;
    const text = document.body ? document.body.innerText : '';
    if (!text.includes('(' + job.docNo + ')') || !/存查歸檔/.test(text)) return; // 不是這份或不是存查歸檔就不動
    const ok = document.getElementById('btnOK');
    if (ok) ok.click();
  }

  function decorateList(doc) {
    const links = [...doc.querySelectorAll('a[onclick*="EDOCWinOpen"]')];
    // 分頁要「選取完成」才知道是不是主辦公文／受會公文；每次檢查都重新判斷，晚一步選好的也會補上按鈕
    const mainTab = isMainTab(doc);
    const reviewTab = !mainTab && isReviewTab(doc);
    const commitList = isCommitList();
    for (const a of links) {
      const tr = a.closest('tr');
      if (!tr) continue;
      if (!tr.dataset.gwDone) {
        const m = (a.getAttribute('onclick') || '').match(/EDOCWinOpen\('([^']+)'\s*,\s*'([^']+)'\)/);
        if (!m) continue;
        tr.dataset.gwDone = '1';
        const [, gdocPk, govFk] = m;
        // 放在「公文文號」那一格
        const numCell = [...tr.children].find((td) => /^\s*\d{10}\s*$/.test(td.innerText)) || a.closest('td');
        const wrap = makeButtons(doc, async () => {
          const meta = rowMeta(tr);
          const edoc = await fetchEattDoc(gdocPk, govFk);
          const { gov, items } = parseEattDoc(edoc);
          return { meta, gov, items };
        });
        numCell.appendChild(wrap);
      }
      const wrap = tr.querySelector('.gw-btns');
      if (!wrap) continue;
      // 已經處理過的列也再檢查一次（兩個函式都會先看按鈕是不是已經有了，不會重複加）
      if (mainTab) addSignButton(doc, wrap, tr, false);
      if (reviewTab) addSignButton(doc, wrap, tr, true);
      if (commitList) addArchiveButton(doc, wrap, tr);
    }
    markDueDates(doc);
    placeToggle(doc);
    placeBatchArchiveBtn(doc);
    placeOdisGuide(doc);
  }

  // ---------- B. 「電子檔(文號)」視窗 ----------
  function decorateEattPage(doc) {
    if (doc.getElementById('gw-bar')) return;
    const { gov, items } = parseEattDoc(doc);
    if (!items.length) return;
    const bar = doc.createElement('div');
    bar.id = 'gw-bar';
    bar.className = 'gw-bar';
    const label = doc.createElement('strong');
    label.textContent = `公文自動填入：本文＋附件共 ${items.length} 個檔案`;
    bar.appendChild(label);
    const docNo = (doc.title.match(/\((\d+)\)/) || [])[1] || '';
    bar.appendChild(makeButtons(doc, async () => ({ meta: { docNo, subject: '', date: '', agency: '' }, gov, items })));
    doc.body.insertBefore(bar, doc.body.firstChild);
  }

  // ---------- 新北 OD40 清單。預覽不開啟文號，只有本人在簽辦選單選定範本才會開啟原函 ----------
  function startNtpcList(doc) {
    const clerk = location.pathname === '/NTPC_SOD20/OD40/OD4000040_2.ASPX';
    if (!clerk && location.pathname !== '/NTPC_SOD20/OD40/OD4000080_2.ASPX') return;
    const tabs = clerk
      ? { HdlArea: '承辦', InArea: '內會', DeciWaitSend: '已決待發', DeciWaitFill: '已決待歸' }
      : { WaitAuditArea: '待審核', WaitSendDocArea: '待分文', WaitChangeSendArea: '改分',
          SubPreFlowArea: '會辦陳核', CanCancelDeciArea: '可取消決行' };
    const prefix = 'ctl00_MainPlace_bbtnHead';
    const gridSelector = 'table#G_ctl00xMainPlacexugPARAMETER';
    const one = (root, selector) => {
      const nodes = root.querySelectorAll(selector);
      return nodes.length === 1 ? nodes[0] : null;
    };
    function rightFrame() {
      try {
        if (location.origin !== 'https://doc2-4.ntpc.gov.tw' ||
            location.pathname !== '/NTPC_SOD20/OD40/' + (clerk ? 'OD4000040' : 'OD4000080') + '_2.ASPX') return false;
        if (window === window.top) return true;
        const frame = window.frameElement;
        return frame?.matches('frame#FUNC') && frame.contentDocument === doc &&
          frame.ownerDocument.location.origin === location.origin &&
          frame.ownerDocument.location.pathname === '/ntpc_sod20/OdMainFrame.aspx';
      } catch { return false; }
    }
    if (!rightFrame()) return;
    function visible(el) {
      if (!el?.isConnected || el.closest('[hidden],[inert],[aria-hidden="true"],[aria-busy="true"]')) return false;
      const style = getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden' && style.visibility !== 'collapse' &&
        style.opacity !== '0' && el.getClientRects().length > 0;
    }
    function active() {
      const button = one(doc, '#tblHead input.glossyButtonHover');
      if (!visible(button) || !button.id.startsWith(prefix)) return null;
      const key = button.id.slice(prefix.length);
      const label = button.value.replace(/\s+/g, '').replace(/[(（【\[]\d+件?[)）】\]]$/, '');
      return Object.hasOwn(tabs, key) && tabs[key] === label ? key : null;
    }
    function headers(table) {
      if (!visible(table)) return null;
      const head = one(table, ':scope > thead > tr');
      if (!head || (clerk && head.cells.length !== 70)) return null;
      const columns = new Map();
      const required = ['公文文號', '主旨', '限辦日期', ...(clerk?['收創日期','承辦單位']:[])];
      for (const th of head.cells) {
        if (th.tagName !== 'TH' || th.colSpan !== 1 || th.rowSpan !== 1 || th.querySelector('table')) return null;
        if (th.hidden || th.style.display === 'none') continue;
        const name = cleanCellText(th).replace(/\s+/g, '');
        if (!required.includes(name)) continue;
        if (!visible(th)) continue;
        if (columns.has(name)) return null;
        columns.set(name, th.cellIndex);
      }
      if (!required.every((name) => columns.has(name))) return null;
      return { width: head.cells.length, no: columns.get('公文文號'), subject: columns.get('主旨'),
        due: columns.get('限辦日期'), serialFirst: cleanCellText(head.cells[0]).replace(/\s+/g, '') === '序號' };
    }
    function rowInfo(tr, cols) {
      // 承辦列第一格「序號」為列標題 TH，其餘須為 TD。不可整列排除 TH 或先濾掉再算索引。
      if (!visible(tr) || tr.cells.length !== cols.width ||
          tr.querySelector('table,th:not(:first-child),[colspan]:not([colspan="1"]),[rowspan]:not([rowspan="1"])') ||
          (tr.cells[0].tagName === 'TH' && !cols.serialFirst)) return null;
      const numberCell = tr.cells[cols.no];
      const link = one(numberCell, ':scope > div[id$="_CNO_CODE"] > a');
      const subjectCell = tr.cells[cols.subject];
      const dueCell = tr.cells[cols.due];
      if (!visible(numberCell) || !visible(link) || !visible(subjectCell) || !visible(dueCell)) return null;
      const docNo = cleanCellText(link);
      if (!/^\d{10}$/.test(docNo) || numberCell.querySelectorAll('a').length !== 1) return null;
      const subject = cleanCellText(subjectCell);
      if (!subject || /^(?:小計|合計|總計)$/.test(subject)) return null;
      // 只讀原有欄位，排除小幫手自己插入的到期提示。
      const date = [...dueCell.childNodes].filter((n) => !n.classList?.contains('gw-due-pill'))
        .map((n) => n.nodeName === 'BR' ? ' ' : n.innerText ?? n.textContent).join('').trim().replace(/\s+/g, ' ');
      const due = parseRocDay(date);
      return { tr, link, numberCell, dueCell, subjectCell, docNo, subject, due, date: due ? date : '待核對' };
    }

    // 只在承辦列開啟簽辦選單時建立暫時快照。沿用原擬辦時再由原列即時核對。
    // undefined 為一般案件，null 表示會畢列不完整，不得降級成一般沿用。
    function returnedClerk(item) {
      if(clerk && active()==='HdlArea' && cleanCellText(item.tr.cells[8])==='會畢')return true;
    }

    const lifetime=new AbortController();
    const ownsStyle=!doc.getElementById('gw-odis-style');
    injectStyle(doc);
    const baseStyle=ownsStyle && doc.getElementById('gw-odis-style');
    const listStyle=ntpcStyle(doc);
    const dock = doc.createElement('div');
    dock.className = 'gw-ntpc-dock';
    const bar = doc.createElement('div');
    bar.id = 'gw-ntpc-bar';
    bar.setAttribute('role', 'status');
    // 即使待辦為空，也能從清單標頭核對實際載入的版本。
    const version=globalThis.chrome?.runtime?.getManifest?.()?.version;
    if(version)bar.title='新北版公文小幫手 v'+version;
    const entries = new Map();
    const tools=globalThis.GW_NTPC_LIST_TOOLS?.mount(doc,bar,()=>[...entries.values()],openPreview,clerk ? openMail : null);
    const archive=globalThis.GW_NTPC_ARCHIVE_UI?.mount(doc,bar,()=>[...entries.values()],
      globalThis.GW_NTPC_ARCHIVE?.connect?.(doc,bar,clerk?inbox:rightFrame) || globalThis.GW_NTPC_ARCHIVE?.create());
    const reviewRole=tabName=>clerk?tabName==='InArea':tabName==='SubPreFlowArea'||tabName==='WaitAuditArea';
    const reviewBatch=!clerk && globalThis.GW_NTPC_REVIEW_BATCH?.mount(doc,bar,{
      entries:()=>[...entries.values()],active,refresh,archive,flash,
      signing:()=>!!stopWatching,valid:rightFrame
    });
    let previousTab = null;
    let previousRows = new Map();
    let preview = null;
    let timer;
    const observer = new MutationObserver((changes) => {
      if (changes.every(({target}) => preview?.dialog.contains(target))) return;
      // 滑過別的分頁也會出現 glossyButtonHover。只略過該顆按鈕的暫時變色，
      // 不把滑過當成切頁。實際點擊仍以 active() 和當下的資料列重新核對。
      if (previousTab && changes.every(({target,attributeName}) => attributeName==='class' &&
          target.id!==prefix+previousTab && target.matches('#tblHead input.glossyButtonHover:hover')) &&
          doc.getElementById(prefix+previousTab)?.classList.contains('glossyButtonHover')) return;
      if (timer) return;
      timer = setTimeout(refresh, 25);
    });
    function discard(entry) {
      if (preview?.entry === entry) preview.close();
      entry.filesAbort?.abort();
      entry.menu?.destroy();
      entry.wrap.remove();
      entry.pill?.remove();
      entries.delete(entry.tr);
    }
    let openingMail=false;
    let statusNote='', noteTimer, stopWatching;
    // 只問選單和工作是否仍在使用，不讀取文字、擬辦或人員資料。
    const busy=()=>!!(preview || openingMail || stopWatching || reviewBatch?.busy?.() || tools?.busy?.() ||
      [...entries.values()].some(item=>item.filesAbort || item.menu?.busy?.()) ||
      doc.querySelector('#gw-ntpc-dialog,.gw-ntpc-archive-dialog,.gw-ntpc-stats,.gw-ntpc-more[open],.gw-ntpc-copy [aria-expanded=true],'+
        'input[type=checkbox]:checked,textarea,[contenteditable=true],dialog[open],[role=dialog]:not([hidden],[aria-hidden=true]),[aria-busy=true]'));
    // 清單原生勾選、只展開的工具與空欄位會保留在原頁。
    const updateReason=()=>{
      if(openingMail)return '公文清單正在開啟 Gmail 草稿。';
      if(preview || doc.querySelector('#gw-ntpc-dialog'))return '公文清單有小幫手草稿或預覽，請先完成或關閉該面板。';
      if(stopWatching)return '公文清單正在等候簽辦結果。';
      if(reviewBatch?.busy?.())return '主管清單有批次簽核進行中或尚未關閉的核對窗。';
      if(doc.querySelector('.gw-ntpc-archive-dialog'))return '已決待歸的判存核對窗仍開著，請先完成或取消。';
      if(tools?.busy?.())return '清單正在複製資料。';
      for(const item of entries.values()){
        if(item.filesAbort)return '公文清單正在存檔，請等下載完成。';
        if(item.menu?.busy?.(true))return '清單有未完成的簽辦、會辦選擇或意見草稿，請先處理。';
      }
      return '';
    };
    globalThis.GW_NTPC_UPDATE_REASON=updateReason;
    globalThis.GW_NTPC_UPDATE_BUSY=busy;
    globalThis.GW_NTPC_UPDATE_CLEANUP=(manual=false)=>{
      if(lifetime.signal.aborted || (manual?updateReason():busy()))return false;
      lifetime.abort();
      observer.disconnect();
      clearTimeout(timer);
      clearTimeout(noteTimer);
      tools?.destroy?.();
      reviewBatch?.destroy?.();
      archive?.destroy?.();
      for(const item of entries.values())discard(item);
      bar.remove();
      dock.remove();
      listStyle.remove();
      if(baseStyle)baseStyle.remove();
      window.__gongwenOdis=false;
      return true;
    };
    function flash(message,retain=false,problem){
      if(lifetime.signal.aborted)return;
      clearTimeout(noteTimer);
      dock.querySelector('.gw-list-problem')?.remove();
      if(problem){
        const target=doc.createElement('span');
        target.className='gw-list-problem';
        globalThis.GW_EDITION?.problemButton?.(target,'list',problem);
        dock.append(target);
      }
      statusNote=message;
      refresh();
      // SPEED 仍在前景時清單常不可見。正式結果留到下一次簽辦，不在背景倒數清掉。
      if(!retain)noteTimer=setTimeout(()=>{statusNote='';refresh();},12000);
    }
    // 從原清單的真實選單回到待辦理區，不重送表單或自行拼接網址。
    function inbox(){
      if(!rightFrame() || window.name!=='FUNC')return null;
      const links=[...doc.querySelectorAll('form#aspnetForm a.mainlink[target="FUNC"]')]
        .filter(a=>visible(a) && a.textContent.replace(/\s+/g,'')==='>待辦理區');
      const a=links[0];
      if(links.length!==1 || !a.hasAttribute('href') ||
          a.matches('[onclick],[download],[ping],[aria-disabled=true],.disabled') ||
          a.origin!==location.origin || a.pathname!==location.pathname || a.username || a.password || a.hash)return null;
      const keys=[...new URL(a.href).searchParams.keys()];
      return keys.length===2 && keys.includes('strFUN_ITEM_ID') && keys.includes('strFun_Name')?a:null;
    }
    function follow(nonce,start,docNo,method,current,notify){
      const native=['會辦設定','變更陳核流程'].includes(method);
      const fillOnly=native || ['擬辦','內會意見','會核意見'].includes(method);
      stopWatching?.();
      if(statusNote){clearTimeout(noteTimer);statusNote='';dock.querySelector('.gw-list-problem')?.remove();refresh();}
      const runtime=chrome.runtime, link=inbox(), href=link?.href;
      let changed=false, timeout;
      const edited=()=>{changed=true;};
      const events=['pointerdown','keydown','input','change'];
      function stop(){
        clearTimeout(timeout);
        if(stopWatching===stop)stopWatching=null;
        for(const event of events)doc.removeEventListener(event,edited,true);
        try{runtime.onMessage.removeListener(receive);}catch{}
      }
      function receive(m,s,reply){
        const stopped=m?.type==='GWL_STOP' && Object.keys(m).length===2;
        const detail=!fillOnly && m?.result==='stopped' && Object.hasOwn(m,'reason') &&
          globalThis.GW_EDITION?.signStop?.(m.reason);
        if(!m || m.nonce!==nonce || (!stopped && (m.type!=='GWL_STATUS' || Object.keys(m).length!==(detail?4:3) ||
            !(native?['opened','stopped']:fillOnly?['filled','stopped']:['sent','stopped','tested']).includes(m.result))) ||
            !runtime.id || s?.id!==runtime.id || s.tab ||
            (s.url && s.url!=='chrome-extension://'+runtime.id+'/background.js') ||
            (s.origin && s.origin!=='chrome-extension://'+runtime.id))return false;
        stop();
        if(Date.now()<start || Date.now()-start>=180000 || !rightFrame()){reply({ok:false});return false;}
        const sameRow=current();
        if(!sameRow && (fillOnly || m.result==='tested')){reply({ok:false});return false;}
        if(fillOnly){
          const message=native ? (m.result==='opened'?'已點選原站「'+method+'」，請在 SPEED 操作，未送出。':'請至原函開啟「'+method+'」，未送出。') :
            m.result==='filled' ? '已填入並核對'+method+'，未存檔或傳送。' :
            '未能確認'+method+'已填入，請查看 SPEED 原頁。';
          flash(docNo+' '+message);
          notify?.(message);
          reply({ok:true});
          return false;
        }
        if(m.result==='tested'){
          flash(docNo+' 已核對'+method+'流程，測試停在送出前，未改稿或送件。');
          reply({ok:true});return false;
        }
        if(m.result!=='sent'){
          notify?.(stopped?'交接已停止，未送件。':detail?detail+'。請核對 SPEED 原頁。':'未能確認'+method+'成功，請先核對簽核歷程，勿重送。');
          flash(docNo+(stopped?' 簽辦交接已停止，未送件。':detail?
            ' '+detail+'。小幫手本次未按送出。請核對 SPEED 原頁。':
            ' 流程已停止，請看 SPEED 提示。若已送出且尚未確認'+method+'成功，請先核對簽核歷程，勿重送。'),true,detail?m.reason:'unknown');
          reply({ok:true});return false;
        }
        const idle=sameRow && link && !changed && link===inbox() && link.href===href && !preview && !openingMail &&
          ![...entries.values()].some(item=>item.filesAbort) &&
          !doc.querySelector('input[type=checkbox]:checked,textarea,[contenteditable=true],dialog[open],[aria-busy=true]');
        flash(docNo+' 系統回報'+method+'成功。'+(idle?'正在更新待辦理區…':'請以最新清單和簽核歷程為準，勿重送。'),true);
        notify?.('系統回報'+method+'成功。',true);
        // 已收到成功回報與是否適合刷新是兩件事。若原列已移除，只保留結果。
        reply({ok:true});
        if(idle && current() && link===inbox() && link.href===href)link.click();
        return false;
      }
      stopWatching=stop;
      for(const event of events)doc.addEventListener(event,edited,true);
      runtime.onMessage.addListener(receive);
      timeout=setTimeout(()=>{
        stop();
        if(!fillOnly && rightFrame())flash(docNo+' 未收到'+method+'結果，請先核對 SPEED 提示與簽核歷程，勿重送。',true);
      },Math.max(0,start+180000-Date.now()));
    }
    function displayResult(x){
      if(x?.ok && x.batch){reviewBatch?.restore?.(x.batch);return;}
      const valid=clerk?['陳核','順會','並會','會畢','內會陳核'].includes(x?.method):
        reviewRole(x?.role) && ['主管陳核','主管決行','主管順會','主管並會'].includes(x?.method);
      if(!x?.ok || !/^\d{10}$/.test(x.docNo) || !valid || !rightFrame() || stopWatching)return;
      flash({no:x.docNo,method:x.method,role:x.role},true);
    }
    async function recheck(){
      // 只顯示一次送件的結果，清單無論比成功回報早或晚到，都不再操作原函。
      if(!rightFrame() || window.name!=='FUNC')return;
      try{
        const api=chrome.runtime;
        const receive=(m,s)=>{
          if(m?.type==='GWL_RECEIPT' && s?.id===api.id && !s.tab)displayResult(m);
        };
        api.onMessage?.addListener(receive);
        lifetime.signal.addEventListener('abort',()=>api.onMessage?.removeListener(receive),{once:true});
        displayResult(await api.sendMessage({type:'GWL_RECHECK'}));
      }catch{ /* 清單讀取不依賴回報。 */ }
    }
    async function openMail(item,button,selected,status,existingOnly=false,gmail=false) {
      const api=globalThis.chrome?.runtime,shared=globalThis.GW_NOTICE;
      if(!clerk || openingMail || item.filesAbort || !api?.onMessage || !shared ||
          !['HdlArea','InArea','DeciWaitFill'].includes(item.role))return;
      const started=Date.now();
      const current=()=>{
        refresh();
        return shared.fresh(started) && item.link.isConnected && entries.get(item.tr)===item &&
          !item.filesAbort && active()===item.role && button.isConnected && selected();
      };
      if(!current())return;
      let nonce,openingNonce;
      const check=(msg,sender,reply)=>{
        if(msg?.type!=='NTPC_SOURCE_CURRENT' || msg.nonce!==nonce || !shared.background(sender))return false;
        const ok=current();
        if(gmail && ok)status.textContent='正在核對附件與歷程，等候 Gmail 回報…';
        reply({ok});
        return false;
      };
      const request=()=>{
        nonce=crypto.randomUUID();
        return api.sendMessage({type:gmail?'NTPC_OPEN_GMAIL':existingOnly?'NTPC_CONTINUE_MAIL':'NTPC_OPEN_MAIL',nonce,docNo:item.docNo,due:item.date,
          ...(gmail && item.role==='DeciWaitFill'?{decided:true}:{}),...(gmail && openingNonce ? {openingNonce} : {})});
      };
      openingMail=button.disabled=true;
      const clearProgress=gmail && shared.showProgress?.(doc.body,'gmail',true);
      status.textContent='正在核對同案原函…';
      const fallback=gmail?'清單未收到完成回報，請先查看 Gmail 草稿，勿重複建稿。':'未能開啟同案草稿。請在本案 SPEED 視窗按 Alt+Shift+E。未寄出。';
      const mailStatus=r=>{
        if(r?.ok){
          const memo=r.historyMode==='reused'?'沿用歷程 1':r.historyMode==='memory'?'最新歷程僅附信':'更新歷程 1';
          return (r.opinionWarning?'⚠ ':'✓ ')+'Gmail 草稿已附 '+r.count+' 件（沿用 '+r.reused+'、補存 '+r.added+'、'+memo+'）。未寄出。'+
            (r.opinionWarning?'簽核意見有差異，寄出前請核對歷程 PDF。':'');
        }
        const detail={noReceiver:'SPEED 視窗尚未連上新版，請保留未存內容後重新開啟該視窗。',
          duplicate:'同一文號有多個 SPEED 視窗，請保留要使用的那一個。',
          heading:'SPEED 尚未顯示完整文號。',loading:'原函仍在載入。',busy:'SPEED 尚有視窗或工作進行中。',
          existing:'本案已有郵件草稿，已保留原內容。請回該面板繼續。',
          letter:'原函尚無完整可讀的主旨與說明，或有閱覽限制。',
          attachments:'附件件數、格式或外站檔案待核對。',noHistory:'簽核意見或流程尚未顯示完整。',
          history:'完整歷程尚未核對完成，請看 SPEED 提示。',folder:'請在寄信設定連結「公文」資料夾。',
          original:'現有原函無法與本案主旨核對。',download:'補存檔案未完成，請檢查下載紀錄。',
          ambiguous:'同案有多份內容不同的同名檔。',size:'檔案超過可讀取的大小。',identity:'本案檔名或格式無法辨識。',
          unavailable:'所選公文資料夾目前無法讀取。',gmail:'Gmail 尚未確認附檔，請查看草稿。'};
        return detail[r?.code] || (r?.needEditor?'未開啟 SPEED，請檢查彈出視窗。':r?.loading?detail.loading:fallback);
      };
      try{
        api.onMessage.addListener(check);
        let r=await request();
        if(!current())return;
        // 文號只按一次。僅在尚未找到編輯器或仍在載入時等待，已下達開稿要求後不重試。
        let opened=false;
        for(let i=0;(i<30 && r?.needEditor===true) || r?.loading===true;i++){
          if(existingOnly && r.needEditor===true)break;
          if(!opened && r.needEditor===true){
            status.textContent='正在開啟原函與轉寄草稿…';
            item.link.click();
            if(gmail)openingNonce=nonce;
            opened=true;
          }
          await new Promise(resolve=>setTimeout(resolve,i<4?250:500));
          if(!current())return;
          r=await request();
        }
        if(current())status.textContent=gmail?mailStatus(r):r?.ok?'轉寄草稿已在同案 SPEED 開啟。未寄信或建立行程。':
          existingOnly && r?.away?'已切換視窗，保留目前畫面。回本案按「核准通知」可接續，未寄信。':
          existingOnly && r?.needEditor?'取檔的原函視窗已關閉或換案。請核對本案資料夾。未寄信。':fallback;
        if(current() && !r?.ok && !r?.away)globalThis.GW_EDITION?.problemButton?.(status,'mail',r?.code);
      }catch{if(button.isConnected){
        status.textContent=fallback;
        globalThis.GW_EDITION?.problemButton?.(status,'mail');
      }}
      finally{
        if(clearProgress)clearProgress();
        openingMail=false;
        api.onMessage.removeListener(check);
        if(button.isConnected && !button.dataset.locked){
          button.disabled=false;
          if(!selected() && status.textContent.startsWith('正在'))status.textContent='已取消開啟轉寄草稿。';
        }
      }
    }
    function openPreview(item,button) {
      // 預覽只接受工具列選定、重新核對後仍相符的同一筆案件，不觸發原生文號連結。
      const isCurrent=()=>{
        refresh();
        return entries.get(item.tr)===item && item.link.isConnected && active()==='HdlArea';
      };
      if (!clerk || !isCurrent() || !button.isConnected) return;
      preview?.close();
      item.menu?.close();
      preview=ntpcPreview(doc,item,button,()=>{preview=null;},isCurrent);
    }
    function mount(item, today, role) {
      const wrap = doc.createElement('span');
      wrap.className = 'gw-btns';
      for (const type of ['pointerdown', 'mousedown', 'mouseup', 'keydown', 'dblclick']) {
        wrap.addEventListener(type, (e) => e.stopPropagation());
      }
      wrap.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      if (role==='HdlArea' || role==='DeciWaitFill') wrap.classList.add('gw-ntpc-clerk');
      if (role==='DeciWaitFill') wrap.classList.add('gw-ntpc-decided');
      if (role==='InArea') wrap.classList.add('gw-ntpc-inbox');
      if (!clerk && reviewRole(role)) wrap.classList.add('gw-ntpc-manager');
      item.numberCell.append(wrap);
      const pill = role==='HdlArea'||reviewRole(role) ? duePill(doc, item.due, today) : null;
      if (pill) {
        if (role==='HdlArea') pill.classList.add('gw-ntpc-due');
        item.dueCell.append(pill);
      }
      Object.assign(item, { wrap, pill, role, day: today.getTime() });
      entries.set(item.tr, item);
      const isCurrent=()=>{
        refresh();
        return entries.get(item.tr)===item && item.link.isConnected && active()===role;
      };
      const main=clerk && role==='HdlArea';
      if (main || reviewRole(role) || (clerk && role==='DeciWaitFill')) {
        const shortcut=(key,name,tip)=>{
          const b=doc.createElement('button');
          b.type='button'; b.className='gw-btn '+key+' gw-ntpc-'+key;
          b.textContent=name; b.title=tip;
          if(key==='post'){
            try{
              const version=globalThis.chrome?.runtime?.getManifest?.().version;
              if(version)b.title+=' · v'+version;
            }catch{}
          }
          wrap.append(b);
          return b;
        };
        const post=(main || role==='DeciWaitFill') && shortcut('post','校網','自動讀取同案原函，試填新稿（預選有效），依設定同步存檔，不發布');
        if(post)post.setAttribute('aria-haspopup','dialog');
        const save=shortcut('save','存檔','下載原函與來文附件，有簽核意見時自動核對並存入簽辦歷程 PDF');
        const gmail=clerk && (main || role==='InArea' || role==='DeciWaitFill') && shortcut('gmail','寄信','沿用同案檔案、補齊缺件並核對最新歷程，開啟學校 Gmail 草稿，不寄出');
        if(gmail)gmail.classList.add('email');
        if (main && globalThis.GW_NTPC_MENU)
          item.menu=globalThis.GW_NTPC_MENU.mount(doc,wrap,item,isCurrent,follow,()=>returnedClerk(item));
        const result=doc.createElement('span');
        result.setAttribute('role','status');
        result.className='gw-ntpc-save-note';
        if(role==='DeciWaitFill')result.style.order='1';
        wrap.append(result);
        if(gmail)gmail.addEventListener('click',e=>{
          if(!e.isTrusted || gmail.disabled || !isCurrent() || item.filesAbort)return;
          item.menu?.close();
          return openMail(item,gmail,isCurrent,result,false,true);
        });
        if(post)post.addEventListener('click', e=>{
          if (!e.isTrusted || !post.isConnected || !isCurrent()) return;
          preview?.close();
          item.menu?.close();
          preview=ntpcPreview(doc,item,post,()=>{preview=null;},isCurrent,true);
        });
        // 通知與存檔共用一次下載及同案記憶體檔案。先存過的案件只接續郵件面板。
        async function takeFiles(e){
          if(!e.isTrusted || !save.isConnected || !isCurrent() || save.disabled || (openingMail && !item.filesAbort))return;
          if(item.filesAbort){item.filesAbort.abort();return;}
          const launch=globalThis.GW_NTPC_REVIEW?.startFiles;
          if (!launch) {result.textContent='請重新載入清單後再試。';return;}
          item.menu?.close();
          const ctl=item.filesAbort=new AbortController();
          const title=save.title;
          save.textContent='取消存檔';
          save.title='取消尚未交接的檔案工作';
          result.textContent='等候核對原函';
          const working=item.docNo+' 正在開啟原函並存檔，請保留視窗…';
          flash(working,true);
          try {
            const r=await launch(item,isCurrent,ctl.signal);
            if (!save.isConnected) return;
            result.textContent=r?.message || (r?.handedOff?'請到 SPEED 核對下載結果':r?.expired?'已逾三分鐘':'未交接，請核對視窗');
            if (r?.handedOff)save.disabled=true;
            const match=result.textContent.match(/^已存入下載／公文，原函 1 件、附件 (\d+) 件。簽辦歷程 PDF 1 件。(.*)$/);
            if(match){
              result.title=result.textContent;
              result.textContent='✓ 已存 '+(Number(match[1])+2)+' 件'+(match[2]?' · '+match[2]:'');
            }
            if(!r?.ok && !r?.handedOff && !r?.cancelled && !match && !result.textContent.startsWith('已存入'))
              globalThis.GW_EDITION?.problemButton?.(result,'files',r?.code);
          } catch {
            result.textContent='無法連線，請核對原函';
            globalThis.GW_EDITION?.problemButton?.(result,'files');
          }
          finally {
            item.filesAbort=null;save.textContent='存檔';save.title=title;
            if(statusNote===working)flash(item.docNo+' '+(save.isConnected?result.textContent:'存檔已中斷，請查看同案資料夾。'),true);
          }
        }
        save.addEventListener('click',takeFiles);
      }
      if (reviewRole(role) && globalThis.GW_NTPC_REVIEW) {
        const review=globalThis.GW_NTPC_REVIEW;
        const start=review.startFill && (async (req,signal,notify)=>{
          const clickedAt=Date.now();
          // 已在開窗時，先讓唯讀原函收尾。意見內容、筆數及讀取結果不決定傳送。
          const reading=!clerk && archive?.previewRequest?.();
          if(reading)await Promise.resolve(reading).catch(()=>{});
          const action=req.reviewAction==='會辦'?(req.override.length===1?'順會':'並會'):req.reviewAction;
          const method=req.openTool?(req.openTool==='會辦'?'會辦設定':req.openTool):
            action?(!clerk?'主管'+action:action==='會畢'?'會畢':'內會陳核'):role==='InArea'?'內會意見':'會核意見';
          return review.startFill(item,isCurrent,{...req,clickedAt},signal,
            (nonce,time)=>follow(nonce,time,item.docNo,method,isCurrent,notify));
        });
        item.menu=review.mount(doc,wrap,item,isCurrent,role,start,start);
      }
    }
    function update() {
      const valid = rightFrame() && !isCtxInvalid(null);
      const key = valid ? active() : null;
      const table = key && one(doc, gridSelector);
      const cols = table && headers(table);
      const rows = cols ? [...table.querySelectorAll(':scope > tbody > tr')] : [];
      const ready = new Map();
      const counts = new Map();
      // 分頁 class 常比 tbody 先更新。已在另一分頁出現的同一列，必須等文號或節點更新。
      // 不可讓過渡期間「沒有選中分頁」的狀態抹掉上一頁的判斷。
      if (cols) {
        const changed = previousTab && key !== previousTab;
        const current = new Map();
        for (const tr of rows) {
          const node = tr.cells[cols.no];
          const previous = previousRows.get(tr);
          const id = node && !tr.querySelector('table') ? cleanCellText(node) : '';
          const stale = !!((changed || previous?.stale) && previous && previous.id === id);
          current.set(tr, { id, stale });
          if (stale || (key!=='HdlArea' && !tools && !(key==='DeciWaitFill' && archive) && !(reviewRole(key) && globalThis.GW_NTPC_REVIEW))) continue;
          const item = rowInfo(tr, cols);
          if (!item) continue;
          counts.set(item.docNo, (counts.get(item.docNo) || 0) + 1);
          ready.set(tr, item);
        }
        previousRows = current;
        previousTab = key;
      }
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      // 同頁重畫時將原有操作與進度移到同文號的新列。
      const byNo=new Map([...ready.values()].map(item=>[item.docNo,item]));
      const moved=[];
      for (const [tr,entry] of entries) {
        const next=byNo.get(entry.docNo);
        if(!next || (entry.tr===next.tr && entry.link===next.link && entry.numberCell===next.numberCell && entry.dueCell===next.dueCell) || entry.role!==key || counts.get(entry.docNo)!==1 || entry.day!==today.getTime())continue;
        if(entry.wrap.parentNode!==next.numberCell)next.numberCell.append(entry.wrap);
        if(entry.pill && entry.pill.parentNode!==next.dueCell)next.dueCell.append(entry.pill);
        entries.delete(tr);
        Object.assign(entry,next);
        moved.push(entry);
      }
      for(const entry of moved)entries.set(entry.tr,entry);
      for (const [tr, entry] of entries) {
        const now = ready.get(tr);
        if (!now || entry.role!==key || counts.get(entry.docNo) !== 1 || entry.day !== today.getTime() ||
            !entry.wrap.isConnected || entry.wrap.parentNode !== now.numberCell ||
            (entry.pill && entry.pill.parentNode !== now.dueCell) ||
            ['docNo','link','subject','date','subjectCell','dueCell'].some((k) => now[k] !== entry[k])) discard(entry);
      }
      for (const [tr, item] of ready) {
        if (!entries.has(tr) && counts.get(item.docNo) === 1) mount(item, today, key);
      }
      // 原站換頁可能先撤掉選取狀態。舊列已經撤銷，保留上方工具列的空間，
      // 避免下方分頁跑離滑鼠、又觸發 mouseleave 和 mouseenter。
      if (!key && valid) return;
      const who = clerk ? '承辦人' : '主管';
      const status = !valid ? '連線已變更，請保留工作內容後重新開啟清單。'
        : !cols ? '表頭待核對'
        : !clerk && key==='WaitSendDocArea' ? '在原站指定承會辦人、陳主管分文或退總收文改分'
        : !clerk && key==='WaitChangeSendArea' ? '請用原站辦理改分'
        : !clerk && key==='CanCancelDeciArea' ? '抽回後請用原站取消決行，再重新辦理'
        : reviewRole(key) && globalThis.GW_NTPC_REVIEW ? (clerk?'可整理意見 ':'可核稿 ') + entries.size + ' 件'
        : key==='DeciWaitFill' ? '待歸 '+entries.size+' 件'
        : key !== 'HdlArea' ? tools ? '可複製 ' + entries.size + ' 件' : '僅辨識分頁'
        : entries.size ? '可預覽 ' + entries.size + ' 件' : '目前無可預覽案件';
      let note=statusNote;
      if(note && typeof note==='object'){
        const internal=note.method==='會畢' || note.method==='內會陳核';
        const pending=key!==(clerk?(internal?'InArea':'HdlArea'):note.role)||!cols;
        const found=counts.has(note.no);
        const name=clerk?(internal?'內會':'承辦'):tabs[note.role];
        note=note.no+' 系統回報'+note.method+'成功。'+(pending?name+'清單待核對。':
          found?'本案仍列在'+name+'清單，請勿重送。':'已更新待辦理區。');
      }
      const label = '公文小幫手　' + (key ? who + '／' + tabs[key] + '　' : '') + status + (note?'　'+note:'');
      bar.classList.toggle('gw-sent',!!note && /系統回報[^。]*成功/.test(note));
      if (bar.textContent !== label) bar.textContent = label;
      if (bar.parentNode!==dock) dock.prepend(bar);
      if (!dock.isConnected) doc.body.prepend(dock);
    }
    function refresh() {
      if(lifetime.signal.aborted)return;
      clearTimeout(timer);
      timer = null;
      observer.disconnect();
      try { update(); tools?.refresh(); if (archive) archive.refresh(); reviewBatch?.refresh?.(); }
      finally {
        observer.observe(doc.documentElement, { subtree: true, childList: true, characterData: true,
          attributes: true, attributeFilter: ['class', 'id', 'hidden', 'style', 'value', 'aria-hidden', 'aria-busy', 'inert', 'colspan', 'rowspan'] });
      }
    }
    const options={signal:lifetime.signal};
    doc.addEventListener('visibilitychange', refresh, options);
    window.addEventListener('pageshow', refresh, options);
    window.addEventListener('pagehide', () => {
      reviewBatch?.destroy?.();
      stopWatching?.();
      clearTimeout(noteTimer);
      for(const item of entries.values()) item.filesAbort?.abort();
      preview?.close(); observer.disconnect(); clearTimeout(timer);
    },options);
    function refreshProfile(){
      if(lifetime.signal.aborted)return;
      preview?.close();
      for(const entry of [...entries.values()]) discard(entry);
      refresh();
    }
    window.addEventListener('gw-config-changed', () => {
      // 不拆掉正在核對中的待歸列。關窗後再按最新設定重建清單按鈕。
      if(!archive?.deferConfig?.(refreshProfile))refreshProfile();
    },options);
    refresh();
    recheck();
  }

  function ntpcStyle(doc) {
    const style = doc.createElement('style');
    style.id = 'gw-ntpc-style';
    style.textContent = `
      /* 批次歸檔和清單狀態共用第一排，不在分頁上方另外插入一排。 */
      .gw-ntpc-dock {display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;background:#e4f4ee;}
      .gw-ntpc-dock > .gw-ntpc-tools {grid-row:2;grid-column:1/-1;min-width:0;}
      .gw-list-problem {grid-column:1/-1;padding:2px 12px 6px;}
      .gw-copy-problem {font:inherit;border:1px solid #568976;background:white;color:#115646;cursor:pointer;border-radius:5px;padding:3px 8px;}
      .gw-ntpc-dock > .gw-btn.batch-archive {grid-row:1;grid-column:2;margin:0 12px 0 0;}
      .gw-archive-progress {font:14px/1.6 "Microsoft JhengHei",sans-serif;padding:6px 12px;background:#ecf6f5;
        border-left:4px solid #116147;color:#103f3c;overflow-wrap:anywhere;}
      .gw-archive-progress button {margin-left:8px;border:1px solid #699690;padding:2px 8px;border-radius:4px;
        background:white;color:#103f3c;cursor:pointer;}
      #gw-ntpc-bar {grid-row:1;grid-column:1;padding:4px 12px; background:#e4f4ee; color:#164938; border-left:4px solid #167562;
        font:600 13px/1.6 "Microsoft JhengHei",sans-serif;}
      #gw-ntpc-bar.gw-sent {background:#08624c;color:white;border-color:#074436;}
      #gw-ntpc-bar.gw-sent::before {content:'✓　';}
      @media (max-width:470px) {
        /* 窄框架也保留兩行狀態，省時統計固定在下一行，避免「更多工具」增減造成折行。 */
        #gw-ntpc-bar {box-sizing:border-box;min-height:calc(3.2em + 8px);display:flex;align-items:center;}
        .gw-ntpc-dock .gw-ntpc-tools > .gw-stat-pill {order:1;flex-basis:100%;margin:0;}
      }
      /* 文號欄常只有 79px。四個入口依序排兩欄，簽辦的 shadow host 也佔一格。 */
      .gw-btns.gw-ntpc-clerk {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px;
        width:100%;max-width:104px;margin:3px auto 1px;white-space:normal;line-height:1.3;}
      .gw-ntpc-clerk > .gw-btn,.gw-ntpc-clerk > .gw-ntpc-sign {box-sizing:border-box;min-width:0;width:100%;
        font:600 13px/1.4 "Microsoft JhengHei",sans-serif;min-height:25px;}
      .gw-ntpc-clerk > .gw-btn {border-radius:5px;padding:1px 2px;white-space:normal;overflow-wrap:anywhere;}
      .gw-ntpc-clerk > .gw-btn.post {background:#116147;border-color:#116147;color:white;}
      .gw-ntpc-clerk > .gw-btn.save {background:white;color:#244f74;border-color:#7296b2;}
      .gw-ntpc-clerk > .gw-ntpc-sign {display:flex;}
      .gw-ntpc-clerk > .gw-ntpc-save-note {grid-column:1 / -1;min-width:0;}
      .gw-ntpc-clerk[data-ntpc-compact] {gap:1px;margin:1px auto 0;}
      .gw-ntpc-clerk[data-ntpc-compact] > :is(.gw-btn,.gw-ntpc-sign) {font-size:12px;min-height:22px;}
      .gw-btns:not(.gw-ntpc-clerk) > .gw-ntpc-save {font:600 13px/1.5 "Microsoft JhengHei",sans-serif;border:1px solid #7296b2;
        border-radius:5px;background:white;color:#244f74;cursor:pointer;padding:1px 7px;}
      .gw-btns:is(.gw-ntpc-inbox,.gw-ntpc-manager) {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));width:100%;max-width:104px;gap:3px;margin:3px auto;}
      .gw-btns:is(.gw-ntpc-inbox,.gw-ntpc-manager) > button.gw-btn {min-width:0;padding:1px;min-height:25px;font-size:13px;}
      .gw-ntpc-manager > .gw-ntpc-save-note {grid-column:1/-1;order:1;}
      .gw-ntpc-inbox > span {grid-column:1/-1;}
      .gw-btns .gw-ntpc-save-note {flex-basis:100%;font-size:12px;color:#704315;overflow-wrap:anywhere;}
      .gw-btns .gw-ntpc-save-note:empty {display:none;}
      /* 限辦日期保留原文字及列高，讀屏仍能讀取提醒。 */
      .gw-due-pill.gw-ntpc-due {position:absolute;width:1px;height:1px;overflow:hidden;
        padding:0;border:0;margin:0;clip-path:inset(50%);}
      td:has(> .gw-ntpc-due.over) {box-shadow:inset 4px 0 #bc3029;background-color:#ffe5e3;}
      td:has(> .gw-ntpc-due.soon) {box-shadow:inset 4px 0 #c65b10;background-color:#ffeedb;}
      td:has(> .gw-ntpc-due.near) {box-shadow:inset 4px 0 #a77b08;background-color:#fff6c7;}
      #gw-ntpc-dialog .gw-notice-tools {display:flex;flex-wrap:wrap;gap:3px;}
      #gw-ntpc-dialog .gw-notice-tools button {font-size:14px;}
      #gw-ntpc-dialog .gw-ntpc-post-fields label {display:block;margin:6px 0;font-weight:600;}
      #gw-ntpc-dialog .gw-ntpc-post-fields textarea {resize:vertical;min-height:110px;}
      #gw-ntpc-dialog .gw-ntpc-post-fields :is(input,textarea,select) {font-weight:400;}
      #gw-ntpc-dialog {box-sizing:border-box; margin:auto; padding:18px 22px; width:min(550px,94vw);
        max-height:92vh; overflow:auto; overflow-wrap:anywhere; overscroll-behavior:contain;
        border:1px solid #c2d8ce; border-radius:14px; box-shadow:0 14px 48px #062d2638;
        background:white; color:#153b36; text-align:left; font:15px/1.6 "Microsoft JhengHei",sans-serif;}
      #gw-ntpc-dialog::backdrop {background:#0c312c66;}
      #gw-ntpc-dialog header {display:flex;align-items:center;justify-content:space-between;gap:8px;}
      #gw-ntpc-dialog h2 {font-size:19px;font-weight:700;line-height:1.4; margin:0; color:#10493f;}
      #gw-ntpc-dialog p {margin:8px 0; white-space:pre-wrap; color:inherit;}
      #gw-ntpc-dialog .gw-note {color:#45665e; font-size:14px;}
      #gw-ntpc-dialog .gw-choice {font-weight:700; color:#79430d;}
      #gw-ntpc-dialog .gw-draft {padding:12px; background:#eff7f4; border-radius:7px;}
      #gw-ntpc-dialog button, #gw-ntpc-dialog select, #gw-ntpc-dialog input, #gw-ntpc-dialog textarea {
        box-sizing:border-box; border:1px solid #98b8ae; border-radius:6px; padding:6px 10px;
        margin:4px 5px 4px 0; font:inherit; color:#114d42; background:#fff;}
      #gw-ntpc-dialog select, #gw-ntpc-dialog input, #gw-ntpc-dialog textarea {width:100%;}
      #gw-ntpc-dialog details {margin-top:12px; padding-top:8px; border-top:1px solid #d6e3df;}
      #gw-ntpc-dialog .gw-notice {margin:14px 0 0; border:1px solid #c5dcd0; border-radius:9px; padding:12px;}
      #gw-ntpc-dialog .gw-notice legend {color:#10493f; font-weight:700;}
      #gw-ntpc-dialog button.gw-ntpc-trial {background:#126452; color:white; font-weight:700;}
      #gw-ntpc-dialog .gw-notice button:disabled {background:#e7edeb; color:#516861; cursor:default;}
      #gw-ntpc-dialog summary, #gw-ntpc-dialog button {cursor:pointer; font-weight:600;}
      #gw-ntpc-dialog button:hover {background:#e4f4ee;}
      #gw-ntpc-dialog :focus-visible {outline:3px solid #a34b07; outline-offset:2px;}
    `;
    (doc.head || doc.documentElement).append(style);
    return style;
  }

  function ntpcPreview(doc, item, trigger, onClose, isCurrent, postOnly=false) {
    const add = (parent, tag, text, css) => {
      const node = doc.createElement(tag);
      if (text) node.textContent = text;
      if (css) node.className = css;
      if (tag === 'button') node.type = 'button';
      parent.append(node);
      return node;
    };
    const dialog = doc.createElement('dialog');
    dialog.id = 'gw-ntpc-dialog';
    dialog.setAttribute('aria-labelledby', 'gw-ntpc-heading');
    const head = add(dialog, 'header');
    add(head, 'h2', postOnly?'校網 · 公告草稿':'擬辦預覽', '').id = 'gw-ntpc-heading';
    const exit = add(head, 'button', '關閉', 'gw-ntpc-close');
    add(dialog, 'p', '文號 ' + item.docNo + '　｜　限辦日期 ' + item.date, 'gw-note');
    if (!postOnly) {
    add(dialog, 'p', item.subject).style.fontWeight = '700';
    add(dialog, 'p', '資料來自清單，請另核對原函說明與期限。這裡只供預覽，不會填入或送出。', 'gw-note');
    const templates = [...(globalThis.GW_SIGN_TEMPLATES || [])];
    const rec = globalThis.GW_RECOMMEND_TEMPLATE?.(templates, item.subject);
    add(dialog, 'p', rec ? '建議範本 · ' + rec.label + '　' + rec.reason : '請自行選擇範本', 'gw-choice');
    const choices = add(dialog, 'select');
    choices.setAttribute('aria-label', '擬辦範本');
    add(choices, 'option', '選擇擬辦範本');
    for (const tpl of templates) add(choices, 'option', tpl.label);
    const draft = add(dialog, 'p', '', 'gw-draft');
    draft.setAttribute('aria-live', 'polite');
    const showDraft = () => {
      const tpl = templates[choices.selectedIndex - 1];
      draft.textContent = tpl?.text || '選擇範本後可預覽內容。';
    };
    if (rec) choices.selectedIndex = rec.index + 1;
    choices.addEventListener('change', showDraft);
    showDraft();

    const copy = add(dialog, 'button', '複製擬辦');
    const check = add(dialog, 'button', '核對電子檔', 'gw-ntpc-files');
    const editor = add(dialog, 'button', '對照已開啟的原函', 'gw-ntpc-editor');
    add(dialog, 'p', '請先用公文文號開啟同案 SPEED 視窗，再按「對照已開啟的原函」。清單只傳文號及限辦日期，請回編輯器核對擬辦。', 'gw-note');
    const status = add(dialog, 'p', '請先在原清單點同一列主旨，展開「電子檔案」後再核對。', 'gw-note');
    status.setAttribute('role', 'status');
    const files = add(dialog, 'div');
    editor.addEventListener('click', async event => {
      if (!event.isTrusted || editor.disabled || !dialog.isConnected || !isCurrent()) return;
      const nonce = crypto.randomUUID();
      const started = Date.now();
      function verifySource(msg, sender, reply) {
        if (msg?.type !== 'NTPC_SOURCE_CURRENT' || !globalThis.GW_NOTICE.background(sender)) return false;
        reply({ ok: msg.nonce === nonce && globalThis.GW_NOTICE.fresh(started) && dialog.isConnected && isCurrent() });
        return false;
      }
      editor.disabled = true;
      status.textContent = '正在核對已開啟的原函…';
      try {
        chrome.runtime.onMessage.addListener(verifySource);
        const response = await chrome.runtime.sendMessage({
          type: 'NTPC_VIEW_EDITOR', nonce, docNo: item.docNo, due: item.date,
        });
        if (dialog.isConnected) status.textContent = response?.message || '無法核對同案編輯器，請檢查原頁。';
      } catch {
        status.textContent = '無法連線，請保留原稿並檢查編輯器與擴充功能。';
      } finally {
        try { chrome.runtime.onMessage.removeListener(verifySource); } catch {}
        editor.disabled = false;
      }
    });
    copy.addEventListener('click', async (event) => {
      if (!event.isTrusted || !isCurrent()) return;
      if (choices.selectedIndex < 1) { status.textContent = '請先選擇範本。'; return; }
      try {
        await navigator.clipboard.writeText(draft.textContent);
        status.textContent = '已複製擬辦，使用前請補齊待填文字。';
      } catch { status.textContent = '瀏覽器無法複製，請選取範本文字自行複製。'; }
    });
    check.addEventListener('click', (event) => {
      if (!event.isTrusted || !isCurrent()) return;
      files.replaceChildren();
      const result = readNtpcFiles(doc, item.docNo);
      if (!result.ok) { status.textContent = result.message; return; }
      status.textContent = '核對時文號相符，附件 ' + result.attachments.length + ' 件。未開啟或下載檔案。';
      add(files, 'p', '本文　' + result.main.name);
      if (result.main.format === 'di') add(files, 'p', '本文為 .di 電子交換檔，附件 PDF 不能代替原函。', 'gw-note');
      for (const file of result.attachments) add(files, 'p', '附件　' + file.name);
    });
    }
    const cleanNotice = globalThis.GongwenParser && ntpcLocalTools(dialog, add, isCurrent, postOnly ? item : null);
    doc.body.append(dialog);
    // 送校網可能要觸發原生文號連結，避免將它設成 inert。
    if (postOnly && dialog.show) dialog.show();
    else if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    const release = trapFocus(dialog, trigger);
    if (postOnly) dialog.querySelector('.gw-read-notice')?.focus();
    function close() {
      cleanNotice?.();
      if (!dialog.isConnected) return;
      dialog.remove();
      release();
      onClose();
    }
    exit.addEventListener('click', close);
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); close(); });
    dialog.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') { event.preventDefault(); close(); }
    });
    return { entry: item, dialog, close };
  }

  // 原函、清單主旨、文號及限辦日期均不可直接當作可公開內容或活動日期。
  function ntpcLocalTools(dialog, add, isCurrent, item) {
    const parser = globalThis.GongwenParser;
    const box = add(dialog, item?'section':'details');
    if (item) box.className='gw-ntpc-post-fields';
    else add(box, 'summary', '校網公告');
    add(box, 'p', '只填可公開的文字，請移除文號、聯絡資料及內部意見。關閉或換案會清除這裡的文字，已試填的校網新稿會保留。', 'gw-note');
    const pull=item && add(box,'button','重讀同案原函','gw-read-notice');
    const progress=item && add(box,'p','','gw-note');
    const title = add(add(box, 'label', '公開標題'), 'input');
    const body = add(add(box, 'label', '內容（可包含活動日期與時間）'), 'textarea');
    title.maxLength = 200;
    body.rows = 3;
    title.autocomplete = body.autocomplete = 'off';
    const actions = add(box, 'div');
    actions.className = 'gw-notice-tools';
    const output = add(box, 'p', '', 'gw-draft');
    output.hidden = true;
    const note = add(box, 'p', '', 'gw-note');
    note.setAttribute('role', 'status');
    for (const field of [title, body]) field.addEventListener('input', () => {
      output.hidden = true;
      output.textContent = note.textContent = '';
    });
    const tools = ['複製內文', '複製無障礙 HTML'];
    for (const [index, label] of tools.entries()) {
      add(actions, 'button', label).addEventListener('click', async (event) => {
        if (!event.isTrusted || !isCurrent()) return;
        note.textContent = '';
        output.hidden = true;
        const subject = title.value.trim();
        const content = body.value.trim();
        if (!subject || !content) { note.textContent = '請填公開標題與內容。'; return; }
        const prepared = globalThis.GW_NOTICE.prepare({title:subject, body:content, mode:'html', code:'155'});
        if (!prepared.ok) { output.textContent = ''; note.textContent = prepared.message; return; }
        try {
          const text = index === 0 ? content : prepared.html;
          output.textContent = text;
          await navigator.clipboard.writeText(text);
          note.textContent = '已複製' + (index ? ' HTML，請核對連結與層級。' : '內文。');
        } catch {
          output.hidden = !output.textContent;
          note.textContent = '操作未完成，請自行核對並複製文字。';
        }
      });
    }
    const school=globalThis.GW_SCHOOL || globalThis.GW_EDITION.schoolConfig(null);
    const trialCleanup=ntpcTrial(box, add, isCurrent, title, body,school);
    const dispose=()=>trialCleanup?.();
    if (!item) return dispose;
    const api=globalThis.chrome?.runtime, shared=globalThis.GW_NOTICE;
    body.rows=6;
    title.value=item.subject;
    const initial=title.value;
    let closed=false, edited=false, opened=false;
    const category=box.querySelector('.gw-notice select');
    const touched=()=>{edited=true;pull.disabled=true;};
    for(const el of box.querySelectorAll('.gw-notice select')) el.addEventListener('change',touched);
    progress.setAttribute('role','status');
    const edit=()=>{edited=true;pull.disabled=true;progress.textContent='已保留你的修改，請核對公開內容。';};
    for(const field of [title,body]) field.addEventListener('input',edit);
    async function readOriginal() {
      if (closed || edited || pull.disabled || !isCurrent() || !dialog.isConnected) return;
      if (!api?.onMessage || !shared) {
        progress.textContent='無法連線到小幫手，未試填校網。請重新整理承辦清單。';return;
      }
      let nonce=crypto.randomUUID();
      const started=Date.now();
      const current=()=>!closed && !edited && dialog.isConnected && shared.fresh(started) &&
        !body.value && title.value===initial && isCurrent();
      const verify=(msg,sender,reply)=>{
        if(msg?.type!=='NTPC_SOURCE_CURRENT'||msg.nonce!==nonce||!shared.background(sender)) return false;
        reply({ok:current()});
        return false;
      };
      pull.disabled=true;
      dialog.style.display='none';
      const clearProgress=shared.showProgress(dialog.ownerDocument.body,'notice',true);
      let onEditor=false;
      progress.textContent='正在核對已開啟的同案原函…';
      const fallback='無法核對同案原函，未試填校網。請確認 SPEED 文號後重讀。';
      try {
        api.onMessage.addListener(verify);
        const request=()=>api.sendMessage({type:'NTPC_READ_NOTICE',nonce,docNo:item.docNo,due:item.date});
        let r=await request();
        // 已開的 SPEED 也可能還在載入。只重查原函，文號和校網試填各執行一次。
        let openedHere=false;
        for(let i=0;current() && r?.ok===false;i++) {
          if(r.ambiguous || r.blocked || item.filesAbort)break;
          if(r.loading===true) {
            progress.textContent='正在等候 SPEED 載入原函，核對後會自動試填校網。';
          } else if(r.needEditor===true) {
            if(!openedHere){
              if(opened || !item.link?.isConnected)break;
              opened=openedHere=true;
              progress.textContent='正在開啟原函並核對文號，讀完會自動試填校網。';
              item.link.click();
            }
          } else break;
          await new Promise(resolve=>setTimeout(resolve,i<4?250:500));
          if(!current()) return;
          nonce=crypto.randomUUID();
          r=await request();
        }
        if(!current())return;
        if(!r?.ok || !r.subject?.trim() || !r.body?.trim()) {
          switch(r?.code){
            case 'partial': progress.textContent='已辨識原函主旨，但說明不完整，未試填校網。請核對原函後補入公開說明。'; break;
            case 'restricted': progress.textContent='原函受限制或欄位有歧義，未試填校網。請核對文件及公開範圍。'; break;
            case 'unreadable': progress.textContent='無法辨識原函格式，未試填校網。請核對原函主旨和說明。'; break;
            case 'unstable': progress.textContent='原函內容有變動或附件清單尚未穩定，未試填校網。請等載入完成後重讀。'; break;
            case 'duplicate': progress.textContent='同案 SPEED 視窗重複，未試填校網。請保留一個同案視窗後重讀。'; break;
            case 'noReceiver': progress.textContent='SPEED 視窗未連上小幫手，未試填校網。請確認視窗載入完成後重讀。'; break;
            default: progress.textContent=r?.loading?'SPEED 載入逾時，未試填校網。請等載入完成後重讀。':fallback;
          }
          globalThis.GW_EDITION?.problemButton?.(progress,'notice',r?.code);
          return;
        }
        for(const field of [title,body]) field.removeEventListener('input',edit);
        title.value=r.subject;
        const warning=shared.readWarnings[r.warning]||'';
        const publicText=shared.publicBody(r.body)||r.subject;
        const cleaned=publicText!==r.body;
        body.value=publicText;
        const topic=globalThis.GW_EDITION.schoolTopic(r.subject,school.rules);
        if(category)category.value=school.routes[topic] || school.routes.general || '';
        body.dispatchEvent(new Event('input',{bubbles:true}));
        if(category){
          const prompt='請先選擇公告類別，再按「試填公告」跳到校網公告頁。';
          if(!category.value){
            trialCleanup?.awaitCategory?.(nonce);
            progress.textContent=prompt;
            progress.setAttribute('role','alert');
            progress.style.cssText='background:#fff0d4;color:#8c3000;font-weight:bold;font-size:18px;padding:10px';
            category.style.outline='3px solid #bc4d00';
            category.addEventListener('change',()=>{category.style.outline='';progress.style.cssText='';progress.textContent='請按「試填公告」跳到校網公告頁。';},{once:true});
          }
          const card=api.sendMessage({type:'NTPC_NOTICE_CARD',nonce,categories:school.categories,code:category.value});
          const chosen=await card.catch(()=>null);
          if(edited || closed)return;
          if(chosen?.cancelled){dialog.querySelector('.gw-ntpc-close').click();return;}
          if(chosen?.code){
            onEditor=true;
            category.value=chosen.code;
            if(chosen.mode){
              title.value=chosen.title;
              body.value=chosen.body;
              box.querySelectorAll('.gw-notice select')[1].value=chosen.mode;
            }
            category.dispatchEvent(new Event('input',{bubbles:true}));
            progress.style.cssText='';category.style.outline='';
          }
        }
        if(!category?.value){
          trialCleanup?.awaitCategory?.(nonce);
          progress.textContent=Object.keys(school.categories).length?'已讀取原函。請選擇公告分類，再按「試填公告」。':'請先到「我的設定 → 校網公告」讀取自校分類並儲存，再按「校網」。';
          return;
        }
        progress.textContent=(warning||'已帶入同案主旨和說明。')+'將試填新稿（預選有效），依設定同步存檔，不會發布。';
        if (!closed && !edited && isCurrent() && shared.fresh(started)) {
          const result=await trialCleanup?.direct?.(nonce);
          if(result?.ok && dialog.isConnected && !closed)
            progress.textContent=warning+(cleaned?'已略過來函依據行。':'')+'已試填校網新稿（預選有效）。若未自動切換，請切到校網公告分頁核對分類、內容和附件。';
          else if(dialog.isConnected && !closed)
            progress.textContent=warning+(cleaned?'已略過來函依據行。':'')+'原函已讀取，校網試填未完成。'+(result?.message||'請查看下方公告檢查結果。');
        }
      } catch { if (!closed && !edited) progress.textContent=fallback; }
      finally {
        clearProgress();
        if(!onEditor)dialog.style.display='';
        else if(!closed)dialog.querySelector('.gw-ntpc-close').click();
        try { api.onMessage.removeListener(verify); } catch {}
        pull.disabled=closed || edited || !!body.value || title.value!==initial;
        if (body.value && !edited) pull.hidden=true;
      }
    }
    pull.addEventListener('click',e=>{ if(e.isTrusted) readOriginal(); });
    if(Object.keys(school.categories).length)queueMicrotask(readOriginal);
    else {
      pull.hidden=true;
      progress.textContent='請先到「我的設定 → 校網公告」填入校網網址，讀取公告分類並儲存。';
    }
    return ()=>{closed=true;dispose?.();};
  }

  // 本人按「送校網」讀回同案或按「試填公告」才交接四個公開欄位。文號不進校網。
  function ntpcTrial(box, add, isCurrent, title, body,school) {
    const shared = globalThis.GW_NOTICE;
    const runtime = globalThis.chrome?.runtime;
    if (!shared || !runtime?.onMessage) return;
    const field = add(box, 'fieldset', '', 'gw-notice');
    add(field, 'legend', '校網公告'+(school.home?' · '+new URL(school.home).hostname:''));
    add(field, 'p', '分類來自「我的設定 → 校網公告」。請確認下方公告分類，試填後仍可編輯。', 'gw-note');
    const category = add(add(field, 'label', '公告分類'), 'select');
    add(category, 'option', '請選擇分類').value = '';
    for (const [id, label] of Object.entries(school.categories)) add(category, 'option', label).value = id;
    const mode = add(add(field, 'label', '詳細說明格式'), 'select');
    add(mode, 'option', '無障礙 HTML').value = 'html';
    add(mode, 'option', '純文字').value = 'text';
    const view = add(field, 'div', '', 'gw-draft');
    view.hidden = true;
    const trial = add(field, 'button', '試填公告', 'gw-ntpc-trial');
    const status = add(field, 'p', '', 'gw-note');
    status.setAttribute('role', 'status');
    add(field, 'p', '試填預選「有效」並帶入同案附件。按校網「新增」或小幫手「正式發布」才會提交。', 'gw-note');
    const read = () => ({ title: title.value.trim(), body: body.value.trim(), code: category.value, mode: mode.value });
    let job = null;
    let rendered = '';
    function cancel() {
      if (!job) return;
      const nonce = job.nonce;
      job = null;
      try { runtime.sendMessage({ type: 'NTPC_CANCEL', nonce }).catch(() => {}); } catch {}
    }
    function render() {
      cancel();
      rendered = '';
      trial.disabled = true;
      view.replaceChildren();
      view.hidden = true;
      const n = read();
      if (!n.title || !n.body || !n.code) {
        status.textContent = '請填妥上方公開標題、內容並選擇分類。';
        return;
      }
      const result = shared.prepare(n,school.categories);
      if (!result.ok) { status.textContent = result.message; return; }
      view.hidden = false;
      const reminder=shared.bodyReminder(n.body);
      if(reminder)add(view,'p',reminder,'gw-note').style.color='#92400e';
      const heading=shared.rpageTitle(result.title || n.title);
      add(view, 'strong', school.categories[n.code] + '　' + heading);
      if(heading!==n.title)add(view,'p','已縮短公告標題，請核對上方預覽。','gw-note');
      if (n.mode === 'html') {
        const fragment = document.createElement('template');
        fragment.innerHTML = result.html;
        for (const link of fragment.content.querySelectorAll('a')) link.replaceWith(link.textContent + '（另開新視窗）');
        view.append(fragment.content);
      } else add(view, 'p', result.value);
      for (const url of result.links) add(view, 'p', url, 'gw-note');
      rendered = JSON.stringify(n);
      trial.disabled = false;
      status.textContent = '請檢查預覽，確認分類、文字與連結均可公開後按「試填公告」。';
    }
    for (const field of [title, body, mode, category]) field.addEventListener('input', render);
    for (const field of [mode, category]) field.addEventListener('change', render);
    function current(msg, sender, reply) {
      if (msg?.type !== 'NTPC_CURRENT' || !shared.background(sender)) return false;
      const ok=!!job && job.nonce === msg.nonce && field.isConnected &&
        job.preview === JSON.stringify(read()) && isCurrent();
      if(ok && msg.waitingLogin===true)
        status.textContent='請在剛才的校網分頁登入。登入後會自動接續試填。';
      reply({ok});
      return false;
    }
    runtime.onMessage.addListener(current);
    async function transfer(direct,filesFor) {
      if (job || trial.disabled || !field.isConnected || !isCurrent()) return;
      const notice = read();
      if (rendered !== JSON.stringify(notice) || !shared.prepare(notice,school.categories).ok) { render(); return; }
      const request = job = { nonce: crypto.randomUUID(), startedAt: Date.now(), preview: rendered };
      trial.disabled = true;
      status.textContent = '正在核對同案公文及校網新稿…';
      let result;
      try {
        result = await runtime.sendMessage({ type: direct?'NTPC_DIRECT':'NTPC_PREVIEW', nonce: request.nonce, notice, home:school.home, label:school.categories[notice.code], ...(direct && filesFor?{filesFor}:{}) });
      } catch {}
      if (request !== job || !field.isConnected) return;
      job = null;
      // 同稿完成或連線中斷時不重做。若明確退回，核對後可再次手動試填。
      trial.disabled = result?.ok !== false || rendered !== JSON.stringify(read()) || !isCurrent();
      status.textContent = result?.message || '連線中斷，請先檢查校網新稿，不要重複試填。';
      if(!result?.ok)globalThis.GW_EDITION?.problemButton?.(status,'notice',globalThis.GW_EDITION.noticeReason(result));
      return result;
    }
    let pendingSource;
    trial.addEventListener('click',event=>{if(event.isTrusted)return transfer(true,pendingSource);});
    render();
    const dispose=()=>{
      cancel();
      try { runtime.onMessage.removeListener(current); } catch {}
    };
    dispose.awaitCategory=nonce=>{pendingSource=nonce;};
    dispose.direct=filesFor=>transfer(true,filesFor);
    return dispose;
  }

  function init() {
    injectStyle(document);
    document.addEventListener('click', () => {
      closeSignMenu();
      const mm = document.querySelector('.gw-more-menu');
      if (mm) mm.remove();
    });
    // 公文製作視窗填完後，把結果寫回清單那一列
    try {
      chrome.storage.onChanged.addListener((ch, area) => {
        const r = area === 'local' && ((ch.lastSign && ch.lastSign.newValue) || (ch.lastArchive && ch.lastArchive.newValue));
        if (!r) return;
        // 歸檔成功：若正在跑批次歸檔，立刻推進下一件（不苦等 location.reload）；單筆歸檔才自動重整清單
        if (ch.lastArchive && isCommitList()) {
          chrome.storage.local.get(BATCH_KEY, (br) => {
            const batchActive = !!(br && br[BATCH_KEY] && br[BATCH_KEY].active);
            if (batchActive) {
              setTimeout(() => tickArchiveBatch(document), 600);
            } else if (r.ok) {
              setTimeout(() => location.reload(), 2500);
            }
          });
        }
        // 簽辦已自動傳送：主辦公文清單重新整理，那一列會消失
        if (ch.lastSign && r.ok && r.sent && !isCommitList() && /USER_LIST_WORK\.aspx/i.test(location.pathname)) setTimeout(() => location.reload(), 3500);
        for (const w of document.querySelectorAll('td > .gw-btns')) {
          const tr = w.closest('tr');
          if (tr && rowMeta(tr).docNo === r.docNo) { const m = w.querySelector('.gw-msg'); if (m) m.textContent = r.msg; }
        }
      });
    } catch (e) { /* ignore */ }
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeSignMenu();
        const em = document.getElementById('gw-email-modal');
        if (em) em.remove();
        const bm = document.getElementById('gw-batch-modal');
        if (bm) bm.remove();
      }
    });
    // 點選單以外的地方也關閉（選單自己擋掉 mousedown，所以這裡只會收到外面的點擊）
    document.addEventListener('mousedown', (e) => { if (signMenu && !signMenu.contains(e.target)) closeSignMenu(); });
    if (location.pathname.toUpperCase().includes('USER_SHOW_EATTFILE')) decorateEattPage(document);
    handleArchiveConfirm();
    decorateList(document);
    // 全部常數與函式都已初始化後才檢查剛重整完的歸檔／傳送成功橫幅，避免 TDZ
    try {
      chrome.storage.local.get(['lastArchive', 'lastSign'], (r) => {
        if (!r) return;
        if (isCommitList() && r.lastArchive && r.lastArchive.ok) showDoneBanner(r.lastArchive);
        else if (!isCommitList() && r.lastSign && r.lastSign.ok && r.lastSign.sent) showDoneBanner(r.lastSign);
      });
      if (isCommitList()) tickArchiveBatch(document);
    } catch (e) { /* ignore */ }
    // 清單換頁、切換分頁時 ASP.NET 可能只局部更新，持續補上按鈕。
    // 分頁「選取中」只改 class（不增減元素），也要監看，不然晚一步選好主辦分頁時不會補簽辦按鈕（2026-11-09 實際遇到）
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      setTimeout(() => { queued = false; decorateList(document); }, 60); // 不用 requestAnimationFrame：背景分頁、隱藏框架裡不會執行
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  }
  if (document.body) init(); else document.addEventListener('DOMContentLoaded', init);
})();
