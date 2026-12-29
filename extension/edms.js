/*
 * 新北版 SPEED 使用原版面板外觀與擬辦推薦，在桃園的事件與待辦流程之前返回。
 * 桃園原版文書編輯（edms.tycg.gov.tw/DocEditorHome）：
 *   - 從公文系統清單按「✍ 簽辦」選好範本後，編輯器打開時自動填入便簽
 *   - 左下角也有「✍ 簽辦範本」小面板，可直接在編輯器裡套用
 * SPEED 只在本人點擊對應操作時填入、存檔或傳送。清單檔案工作只能在同案新視窗取得原函及來文附件。
 */
(function () {
  'use strict';
  if (window.__gwEdms) return;
  const speed = globalThis.GW_EDITION?.id === 'ntpc-chshs';
  const speedPage = () => window.top === window && !location.hash && location.origin === 'https://doc2-4.ntpc.gov.tw' &&
    location.pathname === '/SPEED30/SUPERDESK/SUPERDESK/Editor';
  if (speed ? (!speedPage() || globalThis.GW_EDITION.stage !== 16) : location.origin !== 'https://edms.tycg.gov.tw') return;
  window.__gwEdms = true;

  const T = globalThis.GW_SIGN_TEMPLATES || [];
  const C = globalThis.GW_FILE_CLASSES || [];
  const MAX_AGE = 3 * 60 * 1000;

  // ---------- 畫面：左下角分流高亮引導（簽辦模式 vs 決行歸檔模式）＋訊息 ----------
  const host = document.createElement('div');
  host.id = 'gw-sign-host';
  const shadow = host.attachShadow({ mode: speed ? 'closed' : 'open' });
  const baseStyle = `
    <style>
      :host { all: initial; }
      .wrap { position: fixed; left: 56px; bottom: 18px; z-index: 2147483000; font: 14px/1.5 "Microsoft JhengHei", "PingFang TC", "Noto Sans TC", sans-serif; color: #1c2a21; }
      button { font: inherit; cursor: pointer; }
      .mode-sign[hidden], .mode-archive[hidden] { display: none !important; }

      /* 左下角高亮主按鈕（共用骨架） */
      .fab {
        position: relative; display: inline-flex; align-items: center; gap: 7px;
        border: 2px solid rgba(255,255,255,.92);
        color: #fff; border-radius: 999px; padding: 10px 16px;
        font-size: 15px; font-weight: 700; letter-spacing: .03em;
        transition: transform .16s ease, box-shadow .16s ease, background .16s ease;
      }
      .fab:hover { transform: translateY(-2px); animation: none; }
      .fab:active { transform: translateY(0); }
      .fab:disabled { opacity: .78; cursor: wait; transform: none; animation: none; }
      .fab-icon { font-size: 16px; line-height: 1; }
      .fab-badge {
        display: inline-block; padding: 1px 7px; border-radius: 999px;
        font-size: 12px; font-weight: 800; line-height: 1.4;
        box-shadow: 0 1px 2px rgba(0,0,0,.15);
      }
      .fab-arrow { font-size: 11px; opacity: .9; transition: transform .18s ease; }

      /* 簽辦模式：翠綠高亮 */
      .fab-sign {
        background: linear-gradient(135deg, #167942 0%, #24a85a 100%);
        box-shadow: 0 6px 18px rgba(22, 121, 66, .42), 0 0 0 0 rgba(36, 168, 90, .55);
        animation: gw-fab-pulse 2.4s ease-out infinite;
      }
      .fab-sign:hover {
        background: linear-gradient(135deg, #126637 0%, #1e964f 100%);
        box-shadow: 0 10px 24px rgba(22, 121, 66, .52);
      }
      .fab-sign[aria-expanded="true"] {
        background: #14532d;
        box-shadow: 0 4px 12px rgba(20, 83, 45, .38);
        animation: none;
      }
      .fab-sign[aria-expanded="true"] .fab-arrow { transform: rotate(180deg); }
      .fab-sign .fab-badge { background: #fde047; color: #14532d; }
      .fab-sign .fab-badge.warn { background: #fed7aa; color: #9a3412; }

      @keyframes gw-fab-pulse {
        0%   { box-shadow: 0 6px 18px rgba(22, 121, 66, .42), 0 0 0 0 rgba(36, 168, 90, .62); }
        65%  { box-shadow: 0 6px 18px rgba(22, 121, 66, .42), 0 0 0 13px rgba(36, 168, 90, 0); }
        100% { box-shadow: 0 6px 18px rgba(22, 121, 66, .42), 0 0 0 0 rgba(36, 168, 90, 0); }
      }

      /* 決行歸檔模式：寶藍高亮（與簽辦流程視覺明確區隔） */
      .fab-archive {
        background: linear-gradient(135deg, #1d4ed8 0%, #2563eb 100%);
        box-shadow: 0 6px 18px rgba(29, 78, 216, .42), 0 0 0 0 rgba(59, 130, 246, .55);
        animation: gw-archive-pulse 2.4s ease-out infinite;
      }
      .fab-archive:hover {
        background: linear-gradient(135deg, #1e40af 0%, #1d4ed8 100%);
        box-shadow: 0 10px 24px rgba(29, 78, 216, .52);
      }
      .fab-archive .fab-badge { background: #fde047; color: #1e3a8a; }
      /* 熟手模式降噪：使用 3 次以上後停止呼吸脈衝、尺寸略微精巧，不干擾閱讀 */
      .fab.calm { animation: none; padding: 8px 14px; font-size: 14px; }
      .fab.calm:hover { transform: translateY(-2px); }

      @keyframes gw-archive-pulse {
        0%   { box-shadow: 0 6px 18px rgba(29, 78, 216, .42), 0 0 0 0 rgba(59, 130, 246, .62); }
        65%  { box-shadow: 0 6px 18px rgba(29, 78, 216, .42), 0 0 0 13px rgba(59, 130, 246, 0); }
        100% { box-shadow: 0 6px 18px rgba(29, 78, 216, .42), 0 0 0 0 rgba(59, 130, 246, 0); }
      }

      /* 首次／引導提示氣泡（共用結構） */
      .guide {
        display: none; position: absolute; left: 0; bottom: 58px; width: 274px;
        color: #fff; border-radius: 12px;
        padding: 11px 12px 10px;
        animation: gw-guide-float 2.6s ease-in-out infinite;
      }
      .guide.show { display: block; }
      .guide::after {
        content: ""; position: absolute; left: 26px; bottom: -9px;
        width: 14px; height: 14px; transform: rotate(45deg);
      }
      .guide-sign {
        background: #133a22; border: 2px solid #4ade80;
        box-shadow: 0 12px 28px rgba(19, 58, 34, .34);
      }
      .guide-sign::after { background: #133a22; border-right: 2px solid #4ade80; border-bottom: 2px solid #4ade80; }
      .guide-sign .guide-desc { color: #ecfdf5; }
      .guide-sign .guide-open { background: #4ade80; color: #0f321c; }
      .guide-sign .guide-open:hover { background: #86efac; }
      .guide-sign .guide-ok { color: #bbf7d0; }

      .guide-archive {
        background: #172554; border: 2px solid #60a5fa;
        box-shadow: 0 12px 28px rgba(23, 37, 84, .36);
      }
      .guide-archive::after { background: #172554; border-right: 2px solid #60a5fa; border-bottom: 2px solid #60a5fa; }
      .guide-archive .guide-desc { color: #eff6ff; }
      .guide-archive .guide-open { background: #60a5fa; color: #0f172a; }
      .guide-archive .guide-open:hover { background: #93c5fd; }
      .guide-archive .guide-ok { color: #bfdbfe; }

      .guide-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 4px; }
      .guide-title { font-size: 14px; font-weight: 800; color: #fde047; }
      .guide-x {
        border: 0; background: transparent; color: rgba(255,255,255,.78);
        font-size: 14px; line-height: 1; padding: 2px 4px; border-radius: 4px;
      }
      .guide-x:hover { color: #fff; background: rgba(255,255,255,.14); }
      .guide-desc { margin: 0 0 9px; font-size: 12.5px; line-height: 1.5; }
      .guide-actions { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .guide-open {
        border: 0; font-size: 12.5px; font-weight: 800;
        padding: 5px 11px; border-radius: 999px;
      }
      .guide-ok {
        border: 0; background: transparent; font-size: 12px; padding: 4px 6px;
        text-decoration: underline; text-underline-offset: 2px;
      }
      .guide-ok:hover { color: #fff; }

      @keyframes gw-guide-float {
        0%, 100% { transform: translateY(0); }
        50%      { transform: translateY(-4px); }
      }

      /* 展開後的簽辦範本面板（範本多時固定頭尾、中間清單順暢上下捲動，不超出視窗頂端） */
      .panel { display: none; position: absolute; left: 0; bottom: 58px; width: 324px; max-width: calc(100vw - 72px);
        max-height: min(76vh, calc(100vh - 90px)); box-sizing: border-box;
        background: #fff; border: 2px solid #1e874b;
        border-radius: 12px; box-shadow: 0 12px 30px rgba(0,0,0,.26); padding: 12px; }
      .panel.open { display: flex; flex-direction: column; }
      .panel-head { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0 0 8px; }
      .panel h2 { font-size: 15px; font-weight: 800; margin: 0; color: #14532d; }
      .panel-x { border: 0; background: #eef5f0; color: #2f553c; border-radius: 6px; padding: 2px 7px; font-size: 13px; }
      .panel-x:hover { background: #dbece0; color: #14532d; }
      .cls { flex: none; display: flex; gap: 10px; flex-wrap: wrap; margin: 0 0 8px; font-size: 13px; }
      .list { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding-right: 4px;
        scrollbar-width: thin; scrollbar-color: #86b898 #edf4ef; }
      .list::-webkit-scrollbar { width: 7px; }
      .list::-webkit-scrollbar-track { background: #edf4ef; border-radius: 999px; }
      .list::-webkit-scrollbar-thumb { background: #86b898; border-radius: 999px; }
      .list::-webkit-scrollbar-thumb:hover { background: #1e874b; }
      .tpl { display: block; width: 100%; box-sizing: border-box; text-align: left; margin: 0 0 6px; padding: 7px 9px; border: 1px solid #c9d8cd; background: #f4f8f5; border-radius: 8px; transition: background .12s ease, border-color .12s ease; }
      .tpl:hover { background: #e2eee4; border-color: #24a85a; }
      .tpl.rec { border: 2px solid #eab308; background: #fefce8; }
      .tpl.rec:hover { background: #fef9c3; }
      .rec-pill { display: inline-block; margin-right: 4px; padding: 0 6px; border-radius: 999px; background: #f59e0b; color: #fff; font-size: 11px; font-weight: 700; }
      .rec-note { font-size: 12px; color: #92400e; background: #fef9c3; border: 1px solid #fde047; border-radius: 6px; padding: 4px 8px; margin: 0 0 7px; }
      .email-back { position: fixed; inset: 0; z-index: 2147483050; background: rgba(15,23,42,.5); display: flex; align-items: center; justify-content: center; padding: 16px; }
      .email-card { width: min(620px, 100%); max-height: 86vh; display: flex; flex-direction: column; background: #fff; color: #1e293b; border-radius: 12px; overflow: hidden; box-shadow: 0 18px 46px rgba(0,0,0,.35); }
      .email-h { display: flex; align-items: center; justify-content: space-between; padding: 11px 15px; background: #0f766e; color: #fff; font-weight: 700; font-size: 15px; }
      .email-h button { border: 0; background: rgba(255,255,255,.18); color: #fff; border-radius: 6px; padding: 2px 8px; }
      .email-b { padding: 12px 15px; overflow-y: auto; font-size: 13.5px; }
      .email-b input { width: 100%; box-sizing: border-box; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 6px; margin: 4px 0 10px; font: inherit; }
      .email-prev { white-space: pre-wrap; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 9px 11px; max-height: 220px; overflow-y: auto; font-size: 13px; line-height: 1.55; }
      .email-f { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; padding: 10px 15px; border-top: 1px solid #e2e8f0; background: #f8fafc; }
      .em-btn { border: 1px solid #cbd5e1; background: #fff; color: #1e293b; border-radius: 8px; padding: 6px 12px; font-weight: 700; font-size: 13px; }
      .em-btn.pri { background: #0f766e; border-color: #0f766e; color: #fff; }
      .tpl small { display: block; color: #3d4f43; font-size: 12px; }
      .note { flex: none; display: block; font-size: 12px; color: #3d4f43; margin: 6px 0 0; padding-top: 6px; border-top: 1px solid #e2eee4; }
      .toast { position: fixed; left: 50%; top: 56px; transform: translateX(-50%); width: min(640px, calc(100vw - 32px)); padding: 11px 14px; border-radius: 10px;
        background: #1c2a21; color: #fff; box-shadow: 0 10px 28px rgba(0,0,0,.32); display: none; z-index: 2147483001; }
      .toast.show { display: flex; align-items: flex-start; gap: 10px; }
      .toast.err { background: #8e1f14; border: 2px solid #fca5a5; }
      .toast-body { flex: 1; min-width: 0; font-size: 13.5px; line-height: 1.55; white-space: pre-line; }
      .toast-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
      .toast-btn { border: 0; border-radius: 999px; padding: 4px 11px; font-size: 12.5px; font-weight: 700; cursor: pointer; background: #fde047; color: #1c2a21; }
      .toast-btn:hover { filter: brightness(1.06); }
      .toast-x { border: 0; background: rgba(255,255,255,.16); color: #fff; border-radius: 6px; padding: 2px 8px; font-size: 13px; flex: none; }
      .toast-x:hover { background: rgba(255,255,255,.28); }
      button:focus-visible, input:focus-visible { outline: 3px solid #c0392b; outline-offset: 2px; }

      @media (prefers-reduced-motion: reduce) {
        .fab, .guide { animation: none; transition: none; }
      }
    </style>`;
  if (speed) {
    Promise.resolve(globalThis.GW_CONFIG_READY).then(() => {
      if (!speedPage() || isCtxInvalid(null)) return;
      if (document.body) mountSpeed();
      else document.addEventListener('DOMContentLoaded', mountSpeed, { once: true });
    });
    return;
  }
  shadow.innerHTML = baseStyle + `
    <div class="wrap">
      <!-- 簽辦流程專用 UI（主辦公文） -->
      <div class="mode-sign">
        <div class="guide guide-sign" role="region" aria-label="快速簽辦功能引導">
          <div class="guide-head">
            <span class="guide-title">✨ 點這裡一鍵自動簽辦</span>
            <button class="guide-x" type="button" aria-label="關閉簽辦提示">✕</button>
          </div>
          <p class="guide-desc">不用重複手打便簽！點開選範本，自動填好檔號、決行層級與擬辦內容。</p>
          <div class="guide-actions">
            <button class="guide-open" type="button">立即打開範本 →</button>
            <button class="guide-ok" type="button">我知道了</button>
          </div>
        </div>
        <div class="panel" role="dialog" aria-label="簽辦範本">
          <div class="panel-head">
            <h2>✍ 簽辦範本（自動填便簽）</h2>
            <button class="panel-x" type="button" aria-label="關閉簽辦範本">✕</button>
          </div>
          <div class="cls" role="radiogroup" aria-label="檔號"></div>
          <div class="list"></div>
          <label class="note"><input type="checkbox" class="auto"> 填好後自動傳送（陳核／會辦，系統會先儲存）</label>
        </div>
        <button class="fab fab-sign" type="button" aria-expanded="false" title="點這裡開啟一鍵簽辦範本，自動填好檔號、決行層級與便簽內容">
          <span class="fab-icon" aria-hidden="true">⚡</span>
          <span class="fab-text">一鍵簽辦範本</span>
          <span class="fab-badge">快速</span>
          <span class="fab-arrow" aria-hidden="true">▲</span>
        </button>
      </div>

      <!-- 決行歸檔專用 UI（決行公文） -->
      <div class="mode-archive" hidden>
        <div class="guide guide-archive" role="region" aria-label="一鍵歸檔功能引導">
          <div class="guide-head">
            <span class="guide-title">🗄 決行公文可直接一鍵歸檔</span>
            <button class="guide-x" type="button" aria-label="關閉歸檔提示">✕</button>
          </div>
          <p class="guide-desc">這份公文已進入決行階段，點下方按鈕就能自動「傳送歸檔 → 檔管人員」。</p>
          <div class="guide-actions">
            <button class="guide-open" type="button">立即一鍵歸檔 →</button>
            <button class="guide-ok" type="button">我知道了</button>
          </div>
        </div>
        <button class="fab fab-archive" type="button" title="存查歸檔：自動執行「傳送歸檔 → 檔管人員」並完成確定">
          <span class="fab-icon" aria-hidden="true">🗄</span>
          <span class="fab-text">一鍵歸檔</span>
          <span class="fab-badge">決行存查</span>
        </button>
      </div>
    </div>
    <div class="toast" role="status" aria-live="polite">
      <div class="toast-body">
        <div class="toast-msg"></div>
        <div class="toast-actions" hidden></div>
      </div>
      <button class="toast-x" type="button" aria-label="關閉提示">✕</button>
    </div>`;
  const $ = (s) => shadow.querySelector(s);
  const modeSign = $('.mode-sign');
  const modeArchive = $('.mode-archive');
  const panel = $('.panel');
  const fab = $('.fab-sign');
  const fabBadge = $('.fab-sign .fab-badge');
  const guide = $('.guide-sign');
  const archiveBtn = $('.fab-archive');
  const archiveText = $('.fab-archive .fab-text');
  const archiveGuide = $('.guide-archive');
  const toast = $('.toast');
  const toastMsg = $('.toast-msg');
  const toastActions = $('.toast-actions');
  let toastTimer = 0;
  let guideDismissed = false;
  let fabUsedCount = 0;
  let archiveGuideDismissed = false;
  let archiveUsedCount = 0;
  let storageLoaded = false;
  let isArchiveMode = false;
  let running = false;
  let archiving = false;
  $('.toast-x').addEventListener('click', () => toast.classList.remove('show'));
  function say(msg, err, ms, actions) {
    toastMsg.textContent = msg;
    toast.classList.toggle('err', !!err);
    toastActions.textContent = '';
    if (Array.isArray(actions) && actions.length) {
      for (const act of actions) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'toast-btn';
        b.textContent = act.label;
        b.addEventListener('click', act.onClick);
        toastActions.appendChild(b);
      }
      toastActions.hidden = false;
    } else {
      toastActions.hidden = true;
    }
    toast.classList.add('show');
    clearTimeout(toastTimer);
    if (ms !== 0) toastTimer = setTimeout(() => toast.classList.remove('show'), ms || 8000);
  }
  function hideGuide(persist) {
    guide.classList.remove('show');
    if (persist) {
      guideDismissed = true;
      try { chrome.storage.local.set({ edmsGuideDismissed: true }); } catch (e) { /* ignore */ }
    }
  }
  function hideArchiveGuide(persist) {
    archiveGuide.classList.remove('show');
    if (persist) {
      archiveGuideDismissed = true;
      try { chrome.storage.local.set({ edmsArchiveGuideDismissed: true }); } catch (e) { /* ignore */ }
    }
  }
  function setPanelOpen(open) {
    if (isArchiveMode && open) return;
    panel.classList.toggle('open', open);
    fab.setAttribute('aria-expanded', String(open));
    if (open) {
      fabUsedCount += 1;
      applyCalmMode();
      const shouldPersist = fabUsedCount >= 2;
      hideGuide(shouldPersist);
      try { chrome.storage.local.set({ edmsFabUsedCount: fabUsedCount }); } catch (e) { /* ignore */ }
    }
  }
  function showActiveGuideIfNeeded() {
    if (!storageLoaded || running || archiving) return;
    if (isArchiveMode) {
      guide.classList.remove('show');
      if (!archiveGuideDismissed) archiveGuide.classList.add('show');
    } else {
      archiveGuide.classList.remove('show');
      if (!guideDismissed && !panel.classList.contains('open')) guide.classList.add('show');
    }
  }
  // 依頁面是否出現「傳送歸檔」切換左下角模式：決行歸檔頁只顯示「一鍵歸檔」，主辦公文頁顯示「一鍵簽辦範本」
  function syncMode() {
    const nextArchive = hasArchiveMenu();
    if (nextArchive !== isArchiveMode) {
      isArchiveMode = nextArchive;
      modeSign.hidden = isArchiveMode;
      modeArchive.hidden = !isArchiveMode;
      if (isArchiveMode) {
        panel.classList.remove('open');
        fab.setAttribute('aria-expanded', 'false');
        guide.classList.remove('show');
      } else {
        archiveGuide.classList.remove('show');
      }
      showActiveGuideIfNeeded();
    }
  }
  // 熟手模式：用過 3 次以上自動降噪（關閉脈衝動畫、略微縮小）
  function applyCalmMode() {
    fab.classList.toggle('calm', fabUsedCount >= 3);
    archiveBtn.classList.toggle('calm', archiveUsedCount >= 3);
  }
  // 還沒看過引導的組長，進入頁面稍等選單就緒後自動浮出對應引導氣泡；按過「我知道了」或使用 2 次後不再干擾
  try {
    chrome.storage.local.get(['edmsGuideDismissed', 'edmsFabUsedCount', 'edmsArchiveGuideDismissed', 'edmsArchiveUsedCount']).then((r) => {
      guideDismissed = !!r.edmsGuideDismissed;
      fabUsedCount = Number(r.edmsFabUsedCount) || 0;
      archiveGuideDismissed = !!r.edmsArchiveGuideDismissed;
      archiveUsedCount = Number(r.edmsArchiveUsedCount) || 0;
      storageLoaded = true;
      applyCalmMode();
      setTimeout(() => { syncMode(); showActiveGuideIfNeeded(); }, 350);
    });
  } catch (e) {
    storageLoaded = true;
    setTimeout(() => { syncMode(); showActiveGuideIfNeeded(); }, 350);
  }

  // 範本、檔號來自每位組長自己的設定（讀完設定才畫；設定頁改了會即時更新）
  const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  function renderLists() {
    if (!globalThis.GW_CONFIGURED) {
      fabBadge.textContent = '待設定';
      fabBadge.classList.add('warn');
      $('.cls').innerHTML = '';
      $('.list').innerHTML = '<p class="note">還沒設定自己的擬辦範本和檔號。</p><button class="tpl gw-setup" type="button">⚙ 第一次使用：填寫我的設定</button><button class="tpl gw-email-here" type="button"><small>✉ 轉寄此件 Email（Alt+Shift+E）</small></button>';
      return;
    }
    fabBadge.textContent = '快速';
    fabBadge.classList.remove('warn');
    const subj = readSubjectHint();
    const rec = globalThis.GW_RECOMMEND_TEMPLATE ? globalThis.GW_RECOMMEND_TEMPLATE(T, subj) : null;
    const coTag = (t) => (globalThis.GW_CO_SUMMARY ? globalThis.GW_CO_SUMMARY(t) : (t.coUnit ? '＋會辦' + (t.coUnitParent || t.coUnit) : ''));
    $('.cls').innerHTML = C.map((c, i) => `<label><input type="radio" name="cls" value="${esc(c.cls)}" ${i === 0 ? 'checked' : ''}> ${esc(c.cls)} ${esc(c.name)}</label>`).join('');
    $('.list').innerHTML = (rec ? `<div class="rec-note">✨ 本機推薦「<b>${esc(rec.label)}</b>」（${esc(rec.reason)}）</div>` : '') +
      T.map((t, i) => `<button class="tpl${rec && rec.index === i ? ' rec' : ''}" type="button" data-i="${i}">${rec && rec.index === i ? '<span class="rec-pill">推薦</span>' : ''}${esc(t.label)}<small>內容：${esc(t.text.split('\n').join(' '))}｜${esc(t.level)}${esc(coTag(t))}</small></button>`).join('') +
      '<button class="tpl gw-email-here" type="button"><small>✉ 轉寄此件 Email（純本機・Alt+Shift+E）</small></button>' +
      '<button class="tpl gw-setup" type="button"><small>⚙ 修改我的範本與檔號</small></button>';
  }
  renderLists();
  (globalThis.GW_CONFIG_READY || Promise.resolve()).then(renderLists);
  globalThis.addEventListener('gw-config-changed', renderLists);
  fab.addEventListener('click', () => setPanelOpen(!panel.classList.contains('open')));
  $('.panel-x').addEventListener('click', () => setPanelOpen(false));
  $('.guide-sign .guide-x').addEventListener('click', () => hideGuide(true));
  $('.guide-sign .guide-ok').addEventListener('click', () => hideGuide(true));
  $('.guide-sign .guide-open').addEventListener('click', () => {
    hideGuide(true);
    setPanelOpen(true);
  });
  $('.guide-archive .guide-x').addEventListener('click', () => hideArchiveGuide(true));
  $('.guide-archive .guide-ok').addEventListener('click', () => hideArchiveGuide(true));
  $('.guide-archive .guide-open').addEventListener('click', () => {
    hideArchiveGuide(true);
    triggerArchiveNow();
  });
  archiveBtn.addEventListener('click', () => {
    archiveUsedCount += 1;
    applyCalmMode();
    hideArchiveGuide(archiveUsedCount >= 2);
    try { chrome.storage.local.set({ edmsArchiveUsedCount: archiveUsedCount }); } catch (e) { /* ignore */ }
    triggerArchiveNow();
  });
  document.addEventListener('click', (e) => {
    if (panel.classList.contains('open') && !e.composedPath().includes(host)) setPanelOpen(false);
  });
  function readSubjectHint() {
    try {
      const m = (document.body.innerText || '').match(/主\s*旨\s*[：:]\s*([^\n]{2,120})/);
      return m ? m[1].trim() : '';
    } catch (e) { return ''; }
  }
  let emailWaiter = null;
  function requestEmailFromEdms() {
    if (emailWaiter) return;
    panel.classList.remove('open');
    fab.setAttribute('aria-expanded', 'false');
    say('正在整理目前公文的 Email 轉寄草稿…', false, 0);
    window.postMessage({ type: 'GW_EXTRACT_EMAIL_INFO' }, '*');
    emailWaiter = setTimeout(() => { emailWaiter = null; say('⚠ 讀不到目前公文內容，請先確認公文已載入完成。', true, 6000); }, 4000);
  }
  function bumpStat(kind) {
    try {
      const d = new Date();
      const mk = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      chrome.storage.local.get('gwStats', (r) => {
        const cur = (r && r.gwStats && r.gwStats.month === mk) ? { ...r.gwStats } : { month: mk, sign: 0, archive: 0, post: 0, save: 0, email: 0 };
        cur[kind] = (Number(cur[kind]) || 0) + 1;
        chrome.storage.local.set({ gwStats: cur });
      });
    } catch (e) { /* ignore */ }
  }
  function isCtxInvalid(err) {
    try { if (!chrome || !chrome.runtime || !chrome.runtime.id) return true; } catch (e) { return true; }
    return /context invalidated|message port closed/i.test(String((err && err.message) || err || ''));
  }
  function sayReloadNeeded() {
    say('🔄 「公文自動填入」剛剛在背景自動更新到最新版囉！按下方按鈕重新整理這頁就能繼續使用～', true, 0, [
      { label: '🔄 立即重新整理', onClick: () => location.reload() },
    ]);
  }
  function openEdmsEmailModal(draft) {
    const old = shadow.querySelector('.email-back');
    if (old) old.remove();
    const groups = Array.isArray(globalThis.GW_EMAIL_GROUPS) ? globalThis.GW_EMAIL_GROUPS : [];
    const back = document.createElement('div');
    back.className = 'email-back';
    back.innerHTML = `<div class="email-card" role="dialog" aria-modal="true" aria-label="轉寄公文 Email 草稿">
      <div class="email-h"><span>✉ 轉寄公文 Email 草稿（純本機・零 AI）</span><button type="button" class="em-x" aria-label="關閉">✕</button></div>
      <div class="email-b">
        <div style="font-size:12.5px;color:#0f766e;margin-bottom:6px;">${draft.speedPrefix ? '<b>' + esc(draft.speedPrefix) + '</b> ' : ''}已從目前編輯畫面整理好主旨與說明（若需夾帶完整附件 PDF，也可回公文清單點「✉ 轉寄」）。</div>
        ${draft.skipped && draft.skipped.length ? `<div style="font-size:12px;color:#92400e;background:#fffbeb;border:1px solid #fde68a;border-radius:6px;padding:4px 8px;margin-bottom:8px;">已略過干擾檔：${esc(draft.skipped.join('、'))}</div>` : ''}
        <label><b>收件人（選填，可點群組帶入）</b><input type="text" class="em-to" placeholder="例：a@example.org, b@example.org"></label>
        ${groups.length ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin:-4px 0 8px;">${groups.map((g, gi) => `<button type="button" class="em-btn em-grp" data-gi="${gi}" style="border-color:#0f766e;color:#0f766e;background:#f0fdfa;padding:2px 9px;border-radius:999px;font-size:12px;">＋ ${esc(g.name)}</button>`).join('')}</div>` : ''}
        <label><b>信件主旨</b><input type="text" class="em-subj" value="${esc(draft.subject)}"></label>
        <b>信件內文預覽</b>
        <div class="email-prev">${esc(draft.plainBody)}</div>
        <div class="em-st" style="font-size:12.5px;color:#0f766e;margin-top:6px;"></div>
      </div>
      <div class="email-f">
        ${draft.calendar && draft.calendar.url ? `<button type="button" class="em-btn em-cal" title="加入 Google 日曆（${esc(draft.calendar.dateLabel || '')}）">📅 加入日曆</button>` : ''}
        <button type="button" class="em-btn em-copyid" title="複製「文號｜主旨」">📋 複製文號＋主旨</button>
        <button type="button" class="em-btn em-a11y" title="複製 AA/AAA 無障礙 HTML 原始碼">&lt;/&gt; 複製無障礙 HTML</button>
        <button type="button" class="em-btn em-copy">📋 複製內文</button>
        <button type="button" class="em-btn em-mailto">預設信箱開啟</button>
        <button type="button" class="em-btn pri em-gmail">開啟 Gmail 寫信</button>
      </div>
    </div>`;
    const prevActive = shadow.activeElement || document.activeElement;
    const close = () => {
      back.remove();
      if (prevActive && prevActive.focus) { try { prevActive.focus(); } catch (e) { /* ignore */ } }
    };
    back.querySelector('.em-x').addEventListener('click', close);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    back.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const list = [...back.querySelectorAll('button:not([disabled]), input:not([disabled])')].filter((x) => x.getClientRects().length);
      if (!list.length) return;
      const head = list[0];
      const tail = list[list.length - 1];
      if (e.shiftKey && shadow.activeElement === head) { e.preventDefault(); tail.focus(); }
      else if (!e.shiftKey && shadow.activeElement === tail) { e.preventDefault(); head.focus(); }
    });
    const st = back.querySelector('.em-st');
    const toIn = back.querySelector('.em-to');
    back.querySelectorAll('.em-grp').forEach((chip) => {
      chip.addEventListener('click', () => {
        const g = groups[Number(chip.dataset.gi)];
        if (!g) return;
        const cur = toIn.value.trim();
        toIn.value = cur ? `${cur}, ${g.to}` : g.to;
        st.textContent = `✓ 已加入群組「${g.name}」`;
      });
    });
    const copyIt = async () => {
      try {
        if (typeof ClipboardItem !== 'undefined' && navigator.clipboard && navigator.clipboard.write) {
          await navigator.clipboard.write([new ClipboardItem({
            'text/html': new Blob([draft.htmlBody || ''], { type: 'text/html' }),
            'text/plain': new Blob([draft.plainBody || ''], { type: 'text/plain' }),
          })]);
          return true;
        }
      } catch (e) { /* fallback */ }
      try { await navigator.clipboard.writeText(draft.plainBody || ''); return true; } catch (e) { return false; }
    };
    const buildUrls = () => {
      const to = toIn.value.trim();
      const su = back.querySelector('.em-subj').value.trim() || draft.subject;
      const body = draft.plainBody.length > 1500 ? draft.plainBody.slice(0, 1480) + '\n…（完整內容請按「複製內文」貼上）' : draft.plainBody;
      return {
        gmail: `https://mail.google.com/mail/?view=cm&fs=1${to ? '&to=' + encodeURIComponent(to) : ''}&su=${encodeURIComponent(su)}&body=${encodeURIComponent(body)}`,
        mailto: `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(su)}&body=${encodeURIComponent(body)}`,
      };
    };
    const calBtn = back.querySelector('.em-cal');
    if (calBtn && draft.calendar && draft.calendar.url) {
      calBtn.addEventListener('click', () => {
        window.open(draft.calendar.url, '_blank', 'noopener');
        st.textContent = `✓ 已開啟 Google 日曆草稿（${draft.calendar.dateLabel}），確認後按「儲存」即可！`;
      });
    }
    back.querySelector('.em-copyid').addEventListener('click', async () => {
      const mNo = (draft.plainBody.match(/發文字號[：:]\s*([^\n]+)/) || [])[1] || pageDocNo();
      const txt = [mNo.trim(), back.querySelector('.em-subj').value.trim() || draft.subject].filter(Boolean).join('｜');
      try { await navigator.clipboard.writeText(txt); st.textContent = `✓ 已複製：${txt}`; }
      catch (e) { st.textContent = '⚠ 複製失敗'; }
    });
    back.querySelector('.em-a11y').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(draft.a11yHtml || draft.htmlBody || '');
        st.textContent = '✓ 已複製 AA/AAA 無障礙 HTML 原始碼！';
      } catch (e) { st.textContent = '⚠ 複製 HTML 失敗'; }
    });
    let emailStatCounted = false;
    const markEmailUsed = () => {
      if (emailStatCounted) return;
      emailStatCounted = true;
      bumpStat('email');
    };
    back.querySelector('.em-copy').addEventListener('click', async () => {
      const ok = await copyIt();
      if (ok) markEmailUsed();
      st.textContent = ok ? '✓ 已複製乾淨排版內文！' : '⚠ 複製失敗，請手動選取文字複製';
    });
    back.querySelector('.em-gmail').addEventListener('click', async () => {
      await copyIt();
      markEmailUsed();
      window.open(buildUrls().gmail, '_blank', 'noopener');
      st.textContent = '✓ 已開啟 Gmail 並預填主旨／內文（完整排版內文已複製）';
    });
    back.querySelector('.em-mailto').addEventListener('click', async () => {
      await copyIt();
      markEmailUsed();
      location.href = buildUrls().mailto;
    });
    shadow.appendChild(back);
    setTimeout(() => toIn.focus(), 20);
  }
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data || ev.data.type !== 'GW_EMAIL_INFO_RESULT') return;
    if (emailWaiter) { clearTimeout(emailWaiter); emailWaiter = null; }
    const info = ev.data.info || {};
    toast.classList.remove('show');
    try {
      chrome.runtime.sendMessage({
        type: 'GW_EMAIL_FROM_TEXT',
        meta: { docNo: pageDocNo(), agency: info.agency || '', date: info.date || '', speed: info.speed || '', subject: info.subject || readSubjectHint() },
        bodyText: info.bodyText || '',
        attachmentNames: info.attachmentNames || [],
      }, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          if (isCtxInvalid(chrome.runtime.lastError)) sayReloadNeeded();
          else say('⚠ 整理轉寄草稿失敗，請稍後再試', true, 5000);
          return;
        }
        openEdmsEmailModal(res.draft);
      });
    } catch (e) {
      if (isCtxInvalid(e)) sayReloadNeeded();
      else say('⚠ 整理轉寄草稿失敗，請稍後再試', true, 5000);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (panel.classList.contains('open')) setPanelOpen(false);
      const eb = shadow.querySelector('.email-back');
      if (eb) eb.remove();
    } else if (e.altKey && e.shiftKey && (e.key === 'E' || e.key === 'e')) {
      e.preventDefault();
      requestEmailFromEdms();
    }
  });
  shadow.addEventListener('click', (e) => {
    if (e.target.closest('.gw-email-here')) {
      requestEmailFromEdms();
      return;
    }
    if (e.target.closest('.gw-setup')) {
      try { chrome.runtime.sendMessage({ type: 'GW_OPEN_OPTIONS' }); } catch (err) { sayReloadNeeded(); }
      return;
    }
    const b = e.target.closest('.tpl');
    if (!b) return;
    const t = T[Number(b.dataset.i)];
    if (!t || !C.length) return;
    const cls = (shadow.querySelector('input[name=cls]:checked') || {}).value || C[0].cls;
    const c = C.find((x) => x.cls === cls) || C[0];
    panel.classList.remove('open');
    fab.setAttribute('aria-expanded', 'false');
    // 設定有問題就不開始填，直接帶到「我的設定」那一格
    const fix = globalThis.GW_CHECK_CO && globalThis.GW_CHECK_CO(t);
    if (fix) {
      openFix(fix);
      say(`⚠ ${fix.msg}（已開啟「⚙ 我的設定」並框出那一格）`, true, 0);
      return;
    }
    const autoSend = $('.auto').checked;
    try { chrome.storage.local.set({ signAutoSend: autoSend }); } catch (err) { /* ignore */ }
    run({ text: t.text, level: t.level, coUnit: t.coUnit || '', coUnitParent: t.coUnitParent || '', coUnits: t.coUnits || [], label: t.label, fileClass: c.cls, caseNo: c.caseNo, autoSend, allowDecisionSend: !!globalThis.GW_ALLOW_DECISION_SEND });
  });
  // 「自動傳送」預設打勾（使用者 2026-11-06 要求一次到位），記住上次的選擇
  try { chrome.storage.local.get('signAutoSend').then((r) => { $('.auto').checked = r.signAutoSend !== false; }); } catch (e) { $('.auto').checked = true; }

  // 監聽「檔號設定」視窗一鍵存入的請求
  window.addEventListener('message', async (ev) => {
    if (ev.source !== window || !ev.data || ev.data.type !== 'GW_GRAB_CLASS') return;
    const cls = String(ev.data.cls || '').trim();
    const name = String(ev.data.name || '').trim();
    const caseNo = String(ev.data.caseNo || '01').trim() || '01';
    if (!/^\d{1,6}$/.test(cls)) {
      window.postMessage({ type: 'GW_GRAB_CLASS_DONE', ok: false, msg: `分類號「${cls}」格式不正確` }, '*');
      return;
    }
    try {
      const r = await chrome.storage.local.get('gwConfig');
      const prev = r && r.gwConfig;
      const baseClasses = (prev && Array.isArray(prev.classes) ? prev.classes : []).map((c) => ({ ...c }));
      const idx = baseClasses.findIndex((c) => String(c.cls || '').trim() === cls);
      const isUpdate = idx >= 0;
      if (isUpdate) baseClasses[idx] = { cls, name: name || baseClasses[idx].name || '', caseNo };
      else baseClasses.push({ cls, name, caseNo });
      const defTpls = (globalThis.GW_SUGGESTED_TEMPLATES || globalThis.GW_SIGN_TEMPLATES || []).map((t) => ({ ...t }));
      const nextCfg = {
        version: 1,
        office: (prev && prev.office) || '',
        title: (prev && prev.title) || '',
        createUrl: (prev && prev.createUrl) || '',
        appendFileType: !!(prev && prev.appendFileType),
        includeDocNoInMain: !!(prev && prev.includeDocNoInMain),
        uiButtons: prev && prev.uiButtons ? prev.uiButtons : undefined,
        emailGroups: prev && Array.isArray(prev.emailGroups) ? prev.emailGroups : undefined,
        allowDecisionSend: !!(prev && prev.allowDecisionSend),
        classes: baseClasses,
        templates: (prev && Array.isArray(prev.templates) && prev.templates.length) ? prev.templates : defTpls,
        updatedAt: new Date().toISOString(),
      };
      await chrome.storage.local.set({ gwConfig: nextCfg });
      const label = `${cls}${name ? ' ' + name : ''}（案次 ${caseNo}）`;
      const msg = isUpdate ? `已更新「${label}」到我的設定！` : `已新增「${label}」到我的設定！`;
      say(`✓ ${msg}`, false, 6000);
      window.postMessage({ type: 'GW_GRAB_CLASS_DONE', ok: true, msg }, '*');
    } catch (e) {
      const msg = '儲存失敗，請重新整理頁面再試';
      say(`⚠ ${msg}`, true, 6000);
      window.postMessage({ type: 'GW_GRAB_CLASS_DONE', ok: false, msg }, '*');
    }
  });

  // 頁面要求「真人點擊」確定時才用：只在擴充功能自己啟動的歸檔／自動傳送工作中、每次工作只准一次
  let clickAllowed = false;

  // ---------- 叫頁面世界的 edms-main.js 動手 ----------
  let signSending = false; // 這次簽辦要自動傳送：允許代按一次「確定」
  let jobDocNo = ''; // 送出後畫面會變成空白首頁、讀不到文號，所以開工時先記下來
  let jobLabel = ''; // 出錯時要告訴設定頁是哪一個範本
  function openFix(fix) {
    try { chrome.runtime.sendMessage({ type: 'GW_OPEN_OPTIONS', fix }); } catch (e) { /* 擴充功能剛更新 */ }
  }
  function run(job) {
    if (running) return;
    running = true;
    hideGuide(false);
    jobLabel = job.label || '';
    jobDocNo = job.docNo || pageDocNo();
    signSending = !!job.autoSend;
    if (signSending) {
      clickAllowed = true;
      // 第一次存檔若讓頁面重新載入，載入後接著傳送（2 分鐘內、同文號才算）
      try { chrome.storage.local.set({ pendingSendOnly: { docNo: jobDocNo, ts: Date.now(), label: job.label } }); } catch (e) { /* ignore */ }
    }
    say(job.sendOnly ? '便簽已存檔，接著自動傳送…' : `填入中：${job.label}（檔號 ${job.fileClass}/${job.caseNo}、${job.level}）${job.autoSend ? '，填好後自動傳送' : ''}…`, false, 0);
    window.postMessage({ type: 'GW_SIGN_FILL', job }, '*');
  }
  // 針對不同卡關點給各校組長聽得懂的「原因＋下一步怎麼做」指引與快速救援按鈕
  function buildHelpHint(rawMsg, steps) {
    const m = String(rawMsg || '');
    if (/分類號未立案|306/.test(m)) {
      return '\n👉 怎麼解決：點下方按鈕打開「我的設定」，照貴校以前辦過公文右上角的「分類號／案次號」修改後儲存即可';
    }
    if (/便簽沒有開出來|找不到右下角的「簽」/.test(m)) {
      return '\n👉 怎麼確認：1. 確認這份在「主辦公文」分頁（受會／決行公文不走簽辦）　2. 可先手動點一下右下角「簽」或按「切換到簽辦面板」再試一次';
    }
    if (/沒有出現「傳送」/.test(m)) {
      return '\n👉 接下來：便簽檔號與內容都已幫您填好！請點開左側或下方「便簽」畫面看有無系統提示窗（常見為該校檔號未立案），或直接按上方「儲存」→「傳送」即可完成';
    }
    if (/PIN 碼/.test(m)) {
      return '\n👉 安全提醒：外掛不讀取也不會儲存密碼，請直接在視窗裡輸入自然人憑證 PIN 碼再按「確定」就完成了';
    }
    if (steps && steps.length >= 4) {
      return '\n👉 便簽內容已經先幫您填好，確認無誤後可手動完成最後傳送';
    }
    return '';
  }
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data || ev.data.type !== 'GW_SIGN_DONE') return;
    running = false;
    signSending = false;
    clickAllowed = false;
    try { chrome.storage.local.remove('pendingSendOnly'); } catch (e) { /* ignore */ }
    const msg = ev.data.ok
      ? ev.data.steps.includes('傳送')
        ? `✓ 已填好便簽並送出（${ev.data.msg}）。`
        : (ev.data.steps.includes('會辦單位')
        ? '✓ 已填好便簽：檔號、決行層級、內容、會辦單位（設定會辦時公文系統已自動存成草稿，尚未傳送）。請檢查內容，有改再按「儲存」，最後自己按「傳送」。'
        : '✓ 已填好便簽：檔號、決行層級、內容。請檢查後自己按「儲存」與「傳送」。')
      : `✗ 自動${ev.data.steps.includes('內容') ? '傳送' : '填入'}停在「${(ev.data.steps.includes('內容') ? '傳送' : ['便簽', '檔號', '決行層級', '內容', '會辦單位'][ev.data.steps.length]) || ''}」：${ev.data.msg}（已完成：${ev.data.steps.join('、') || '無'}）`;
    // 是設定填錯造成的：直接打開「我的設定」停在那一格
    const fix = !ev.data.ok && ev.data.fix;
    if (fix) openFix({ ...fix, tpl: jobLabel });
    const help = ev.data.ok ? '' : buildHelpHint(ev.data.msg, ev.data.steps);
    const actions = ev.data.ok ? null : [
      { label: '⚙ 修改我的檔號／範本', onClick: () => openFix(fix ? { ...fix, tpl: jobLabel } : { field: 'cls', msg: '請核對貴校已立案的分類號與案次號' }) },
      { label: '✍ 重開簽辦面板', onClick: () => { toast.classList.remove('show'); setPanelOpen(true); } },
      { label: '💬 回報／許願', onClick: () => window.open('https://cagoooo.github.io/Akai/wish/', '_blank', 'noopener,noreferrer') },
    ];
    say(fix ? `${msg}（已自動打開「⚙ 我的設定」）${help}` : `${msg}${help}`, !ev.data.ok, ev.data.ok ? 12000 : 0, actions); // 失敗訊息留著，按 ✕ 才關
    // 清單那一列也顯示結果（公文系統視窗切回來就看得到）
    const sent = !!(ev.data.ok && ev.data.steps.includes('傳送'));
    if (ev.data.ok) bumpStat('sign');
    try { chrome.storage.local.set({ lastSign: { docNo: jobDocNo || pageDocNo(), ok: !!ev.data.ok, sent, msg, ts: Date.now() } }); } catch (e) { /* ignore */ }
    if (sent) closeEditorSoon();
  });

  // ---------- 從公文系統清單送來的工作 ----------
  // 左上角「文號1159900001」；只看可見的短文字元素，不受頁面其他文字影響
  const pageDocNo = () => {
    for (const el of document.querySelectorAll('span, div, td, a, label')) {
      if (el.children.length) continue;
      const m = (el.textContent || '').trim().match(/^文號\s*(\d{10})/);
      if (m && el.getClientRects().length) return m[1];
    }
    return '';
  };
  let checking = false;
  async function tryPending() {
    if (checking || running) return;
    checking = true;
    try {
      const { pendingSign: job, pendingSendOnly: so } = await chrome.storage.local.get(['pendingSign', 'pendingSendOnly']);
      if (!job && so) {
        if (Date.now() - so.ts > 2 * 60 * 1000) { await chrome.storage.local.remove('pendingSendOnly'); return; }
        if (pageDocNo() !== so.docNo) return;
        await chrome.storage.local.remove('pendingSendOnly');
        run({ docNo: so.docNo, label: so.label || '傳送', autoSend: true, sendOnly: true, fileClass: '', caseNo: '', level: '' });
        return;
      }
      if (!job) return;
      if (Date.now() - job.ts > MAX_AGE) { await chrome.storage.local.remove('pendingSign'); return; }
      const no = pageDocNo();
      if (!no || no !== job.docNo) return; // 還在載入別份公文
      await chrome.storage.local.remove('pendingSign');
      run(job);
    } catch (e) { /* 擴充功能剛更新 */ } finally { checking = false; }
  }
  try { chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.pendingSign && ch.pendingSign.newValue) tryPending(); }); } catch (e) { /* ignore */ }
  setInterval(tryPending, 1000);

  // ---------- 決行公文「🗄 歸檔」：公文製作在決行模式（有「傳送歸檔」）才切換成一鍵歸檔流程 ----------
  const hasArchiveMenu = () => [...document.querySelectorAll('a, span, div, li')]
    .some((e) => e.children.length <= 1 && e.textContent.trim() === '傳送歸檔' && e.getClientRects().length);
  function triggerArchiveNow(docNoOverride) {
    if (archiving) return;
    if (!hasArchiveMenu()) {
      say('目前頁面沒有「傳送歸檔」功能，請確認這份公文是否已在決行模式。', true, 8000);
      return;
    }
    archiving = true;
    hideGuide(false);
    hideArchiveGuide(false);
    archiveBtn.disabled = true;
    archiveText.textContent = '歸檔中…';
    const docNo = docNoOverride || pageDocNo();
    jobDocNo = docNo;
    say(`歸檔中${docNo ? '：' + docNo : ''}（存查歸檔 → 檔管人員）…`, false, 0);
    clickAllowed = true;
    window.postMessage({ type: 'GW_ARCHIVE', docNo }, '*');
  }
  async function tryArchive() {
    syncMode();
    if (archiving) return;
    try {
      const { pendingArchive: job } = await chrome.storage.local.get('pendingArchive');
      if (!job) return;
      if (Date.now() - job.ts > MAX_AGE) { await chrome.storage.local.remove('pendingArchive'); return; }
      if (pageDocNo() !== job.docNo || !hasArchiveMenu()) return;
      await chrome.storage.local.remove('pendingArchive');
      triggerArchiveNow(job.docNo);
    } catch (e) { /* 擴充功能剛更新 */ }
  }
  window.addEventListener('message', (ev) => {
    if (ev.source === window && ev.data && ev.data.type === 'GW_ARCHIVE_ASK') say(ev.data.msg, false, 0);
  });
  // 頁面要求「真人點擊」確定：只在擴充功能自己啟動的歸檔工作進行中、且每次工作只准一次
  window.addEventListener('message', async (ev) => {
    if (ev.source !== window || !ev.data || ev.data.type !== 'GW_TRUSTED_CLICK') return;
    let res;
    if (!(archiving || signSending) || !clickAllowed) res = { ok: false, error: '不是擴充功能啟動的歸檔或傳送，不代按' };
    else {
      clickAllowed = false;
      try { res = await chrome.runtime.sendMessage({ type: 'GW_TRUSTED_CLICK', x: ev.data.x, y: ev.data.y }); }
      catch (e) { res = { ok: false, error: String(e && e.message || e) }; }
    }
    window.postMessage({ type: 'GW_TRUSTED_CLICK_RESULT', ok: !!(res && res.ok), error: res && res.error || '' }, '*');
  });
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data || ev.data.type !== 'GW_ARCHIVE_DONE') return;
    archiving = false;
    archiveBtn.disabled = false;
    archiveText.textContent = '一鍵歸檔';
    const msg = ev.data.ok
      ? '✓ 已送出存查歸檔（檔管人員）。公文系統清單重新整理後，這份會從決行公文消失。'
      : `✗ 歸檔沒有完成：${ev.data.msg}`;
    say(msg, !ev.data.ok, ev.data.ok ? 12000 : 0);
    try { chrome.storage.local.set({ lastArchive: { docNo: jobDocNo || pageDocNo(), ok: !!ev.data.ok, msg, ts: Date.now() } }); } catch (e) { /* ignore */ }
    if (ev.data.ok) { bumpStat('archive'); closeEditorSoon(); }
  });
  setInterval(tryArchive, 1000);

  // 自動送出成功後關掉公文製作視窗（使用者 2026-11-06 要求）：只關公文系統開出來的彈出視窗（名稱 EDMS_Frame），
  // 自己在分頁開的不關；等 2.5 秒讓結果訊息看得到、清單那一列先收到結果
  function closeEditorSoon() {
    if (window.name !== 'EDMS_Frame' && !window.opener) return;
    setTimeout(() => {
      try { chrome.runtime.sendMessage({ type: 'GW_CLOSE_EDITOR' }); } catch (e) { try { window.close(); } catch (e2) { /* ignore */ } }
    }, 2500);
  }

  let modeObs = null;
  // SPEED 同一視窗的一次性擬辦。主辦交接與純預覽分流，不註冊桃園 MAIN 的訊息。
  function mountSpeed() {
    const reader = globalThis.GW_SPEED_READER;
    const opinion = globalThis.GW_SPEED_OPINION;
    const flow = globalThis.GW_SPEED_FLOW;
    const dispatch = globalThis.GW_SPEED_DISPATCH;
    if (!reader || !opinion || !flow || !speedPage() || isCtxInvalid(null)) return;
    shadow.innerHTML = baseStyle + `
      <style>
        .wrap {left:14px; bottom:14px; color:#153c34; line-height:1.55;}
        .fab-sign,.fab-sign:hover,.fab-sign[aria-expanded=true] {background:#114d43;animation:none;}
        .panel {bottom:54px; padding:0; border:1px solid #9cbeae; width:min(500px,calc(100vw - 28px));
          max-width:calc(100vw - 28px); max-height:min(810px,calc(100dvh - 84px)); overflow:hidden;}
        .panel-head {background:#114d43;color:white; padding:12px 16px; margin:0;}
        .panel h2 {color:inherit; font-size:17px;}
        .panel-x {color:#153c34; padding:5px 9px;}
        .list {padding:12px 16px; overflow-wrap:anywhere;}
        .case,.dates {display:flex;justify-content:space-between;gap:6px;flex-wrap:wrap;color:#365d52;font-size:13px;}
        .subject {font-size:16px; font-weight:700; margin:8px 0;}
        summary {cursor:pointer; font-weight:700; color:#175d4e;}
        .body {white-space:pre-wrap; margin:6px 0 10px; padding:10px; border-radius:7px; background:#eff7f4;
          max-height:clamp(100px,21vh,230px); overflow:auto;}
        .deadlines {margin:6px 0 12px; font-size:13px; white-space:pre-wrap; color:#824710;}
        label {display:block; font-weight:700;}
        select,textarea {box-sizing:border-box; font:inherit; font-weight:400; width:100%; padding:7px 9px;
          border:1px solid #89ae9e; color:inherit; background:white; border-radius:7px; margin:4px 0 8px;}
        textarea {resize:vertical; min-height:86px;}
        footer {padding:10px 16px 12px; border-top:1px solid #d9e7e1;}
        .status {margin-bottom:8px; font-size:13px; color:#36594e;}
        .status.error {color:#8b380c;}
        .redaction {display:flex;gap:7px;align-items:flex-start;color:#853c11;font-size:13px;margin-bottom:6px;}
        .route {font-size:13px;color:#175d4e;margin-bottom:6px;white-space:pre-wrap;}
        .destinations {margin-bottom:8px;padding:7px 10px;border-radius:7px;background:#eff7f4;}
        .destinations p {margin:5px 0;font-size:13px;}
        .destinations textarea {min-height:54px;}
        .co-tools {display:flex; align-items:center; gap:6px;}
        .co-tools select {flex:1; min-width:0; margin:4px 0;}
        .co-tools button {white-space:nowrap;}
        .em-btn.send-draft:enabled {color:white;background:#99400c;border-color:#99400c;font-weight:bold;}
        .em-btn.send-draft:hover:enabled {background:#723005;}
        .panel.files-only .list > .rec-note,.panel.files-only .list > .rec-note ~ *,
        .panel.files-only .actions button:not(.read) {display:none;}
        .quick {display:flex;flex-wrap:wrap;gap:5px;margin:7px 0;}
        .quick button {background:#eff7f4;color:#114d43;border:1px solid #94bbad;border-radius:6px;padding:6px 9px;}
        .quick button:disabled {color:#526a65;background:#edf1ef;}
        .quick button:hover:enabled {background:#d6efe4;}
        .actions {display:flex; gap:6px; flex-wrap:wrap; justify-content:flex-end;}
        .em-btn {font-size:14px; padding:7px 10px;}
        .em-btn:disabled {cursor:default; color:#536961; background:#e6eeeb; border-color:#d5e4de;}
        @media (max-height:400px) {
          .panel.open {display:block; overflow-y:auto;}
          .list {overflow:visible;}
        }
        :focus-visible {outline:3px solid #c77817; outline-offset:2px;}
        [hidden] {display:none!important;}
      </style>
      <div class="wrap">
        <button type="button" class="fab fab-sign" aria-expanded="false" aria-controls="speed-panel">公文小幫手</button>
        <section id="speed-panel" class="panel" role="region" aria-labelledby="speed-title">
          <div class="panel-head"><h2 id="speed-title">新北版 · 原函與擬辦</h2>
            <div><button class="panel-x clear-case" type="button" aria-label="清除本案的小幫手草稿並關閉，不影響公文系統">清除本案</button>
            <button class="panel-x fold" type="button" aria-label="收合本案面板">收合</button></div></div>
          <div class="list">
            <div class="case"><strong class="number"></strong><span class="time"></span></div>
            <div class="subject"></div>
            <details open><summary>來文說明</summary><div class="body" tabindex="0"></div></details>
            <div class="dates"></div><div class="deadlines"></div>
            <div class="file-area"></div>
            <button class="em-btn ntpc-email" type="button" aria-keyshortcuts="Alt+Shift+E">轉寄草稿與日曆</button>
            <div class="rec-note"></div>
            <details><summary>範本快填 · 點選即填入，不存檔</summary><div class="quick"></div></details>
            <label>常用擬辦<select class="templates"></select></label>
            <details class="destinations">
              <summary>本案會辦對象</summary>
              <div class="co-tools">
                <select class="co-picker" aria-label="追加本案會辦人員" disabled></select>
                <button class="em-btn co-clear" type="button" disabled>清除對象</button>
              </div>
              <p>每行一位，格式為「處室｜姓名」或「處室｜帳號_姓名」。一位順會，多位並會。留空則陳核。</p>
              <textarea class="co-input" rows="2" aria-label="本案會辦對象" placeholder="留空送系統預設主管" autocomplete="off" spellcheck="false"></textarea>
            </details>
            <div class="route" role="status"></div>
            <label>個人意見草稿<textarea class="opinion-draft" rows="4" autocomplete="off" spellcheck="false" placeholder="先選範本，或自行輸入擬辦意見"></textarea></label>
          </div>
          <footer>
            <div class="redaction" hidden></div>
            <div class="status" role="status" aria-live="polite"></div>
            <div class="actions">
              <button type="button" class="em-btn read">重讀本案</button>
              <button type="button" class="em-btn copy" disabled>複製擬辦</button>
              <button type="button" class="em-btn fill" disabled>填入個人意見</button>
              <button type="button" class="em-btn pri save-draft" disabled>填入並存檔</button>
              <button type="button" class="em-btn send-draft" disabled>一鍵陳核</button>
            </div>
          </footer>
        </section>
      </div>`;
    const find = selector => shadow.querySelector(selector);
    const toggle = find('.fab-sign'), box = find('.panel'), list = find('.templates');
    const draft = find('.opinion-draft'), copy = find('.copy'), fill = find('.fill'), reread = find('.read');
    const co = find('.co-input'), send = find('.send-draft');
    const picker = find('.co-picker'), clearPeople = find('.co-clear');
    // 原本的草稿仍是面板第一個編輯欄。會辦資料留在同案，不寫回範本設定。
    find('.destinations').before(draft.closest('label'));
    const status = find('.status');
    const redaction = find('.redaction'), save = find('.save-draft'), quick = find('.quick');
    const expanded = (tpl, task) => globalThis.GW_EXPAND_TEMPLATE(tpl?.text || '', task.subject, task.body);
    const say = (text, warn = false) => {
      status.textContent = text;
      status.classList.toggle('error', warn);
      if(warn && /停止|失效|失敗|無法|未能|待查|變更|未送出|中斷|找不到/.test(text))
        globalThis.GW_EDITION?.problemButton?.(status,'speed',job?.listPhase);
    };
    const show = open => {
      box.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', String(open));
    };
    const fresh = (stamp, now = Date.now()) => {
      const elapsed = now - stamp;
      return Number.isSafeInteger(stamp) && Number.isSafeInteger(now) && elapsed < MAX_AGE;
    };
    // 倒數不因校時增加。保留原起點及頁面單調計時。
    function timely(task) {
      const now = Date.now();
      if (!task.expired && fresh(task.startedAt, now) &&
          performance.now() - task.openedAt < MAX_AGE) {
        task.lastCheck = Math.max(task.lastCheck,now);
        return true;
      }
      task.expired = true;
      return false;
    }
    const visible = node => !!node?.isConnected && !node.closest('[hidden],[inert],[aria-hidden=true]') &&
      node.getClientRects().length && getComputedStyle(node).visibility === 'visible' &&
      (!node.checkVisibility || node.checkVisibility({ visibilityProperty:true, opacityProperty:true }));
    let active = true;
    function headingNumber(heading) {
      const text=(heading?.innerText ?? heading?.textContent ?? '').replace(/[\u200b\ufeff]/g,'');
      const match=text.match(/公\s*文\s*文\s*號(?:\s*[：:]\s*|\s+)(\d{10})(?!\d)/);
      return match && text.match(/\d{10}/g)?.length===1 && text.match(/公\s*文\s*文\s*號/g)?.length===1 ? match[1] : null;
    }
    function identity() {
      if (!active || !speedPage() || isCtxInvalid(null) || !host.isConnected ||
          !document.body.matches('.editor-normal,.editor-read-doc') ||
          [...document.querySelectorAll('input[type=password]')].some(visible)) return null;
      const titles = [...document.querySelectorAll('div.noselect.desktop-title')].filter(visible);
      if (titles.length !== 1) return null;
      const heading=titles[0],docNo=headingNumber(heading);
      return docNo ? {heading,docNo,page:document.body} : null;
    }
    const matches = (job, now) => !!now && job.page === now.page &&
      job.docNo === now.docNo;
    let job = null, writing = false, checkTimer, clock, probe, partial, removeFiles;
    let launch=null, ticket=null, touched=false, reviewCase=null, filesCase=null, notify;
    let interactions=0, edited=false, temporary=null, lastStop=null;
    let personalEdit=null, otherEdits=false;
    const clear = () => {
      notify?.destroy();notify=null;
      if (typeof removeFiles==='function') removeFiles();
      removeFiles=null;
      box.classList.remove('files-only');
      find('#speed-title').textContent='新北版 · 原函與擬辦';
      find('.file-area').replaceChildren();
      redaction.hidden = true;
      redaction.textContent = find('.route').textContent = '';
      quick.replaceChildren();
      save.disabled = send.disabled = true;
      co.value = '';
      co.disabled = true;
      picker.replaceChildren();
      picker.disabled = clearPeople.disabled = true;
      job = partial = null;
      clearInterval(clock);
      clearTimeout(checkTimer);
      checkTimer = null;
      for (const sel of ['.number','.time','.subject','.body','.dates','.deadlines','.rec-note']) find(sel).textContent = '';
      draft.value = '';
      list.replaceChildren();
      draft.disabled = list.disabled = copy.disabled = fill.disabled = true;
    };
    function invalidate(message) {
      clear();
      say(message, true);
    }
    function close() {
      if (writing) return;
      // 收合保留本案草稿，離頁或換案一律清除。
      if (!job?.dirty && !job?.drafts.size) clear();
      show(false);
      toggle.focus();
    }
    // 固定擬辦不依賴公告款次。只接受原函已辨識唯一主旨、無限閱標記的情形。
    function readSignLetter(allowSubject) {
      const letter=reader.read(document);
      if(!allowSubject || letter.ok || letter.blocked || !letter.subject)return letter;
      const editors=[...document.querySelectorAll('.ContentEditor')].filter(visible);
      if(editors.length!==1)return letter;
      return {...letter,ok:true,editor:editors[0],subjectOnly:true,body:'',paragraphs:[]};
    }
    // 比對原擬辦與本次選定的範本，忽略 SPEED 重排的空格、換行。
    const sameDraft=(a,b)=>a?.replace(/\s+/g,'')===b?.replace(/\s+/g,'');
    function stillSame(task) {
      if (!task || job !== task) return false;
      const now=identity();
      // 速別窗和會辦窗都可能讓同案原函重畫。開窗後依本頁文號接續，不再重讀全文。
      if(task.routeOpened && task.spent)return now?.page===task.page && now.docNo===task.docNo;
      if (!matches(task,now)) return false;
      // 同案的說明可能較晚才載入。保留已選擬辦，不用說明全文判斷換案。
      const letter = readSignLetter(true);
      return !letter.blocked && now.docNo===task.docNo;
    }
    function live(task) {
      return (task?.portalJob || task?.managerSign || !document.hidden) && stillSame(task) && timely(task);
    }
    // 原生成功視窗會暫時把 SPEED 原頁標成 aria-hidden。這份快照只可用於
    // 已點擊後的回報，絕不取代存檔、開流程、選人或正式傳送前的 current()。
    function outcomeCheck(task,text,approved) {
      const {heading,editor,page,docNo}=task;
      const wrapper=heading.closest('div.wrapper.l-a4');
      const field=document.querySelector('#flow-opinion-input');
      const unit=document.querySelector('#unit-opinion-input');
      const title=heading.textContent;
      const only=(selector,node)=>document.querySelectorAll(selector).length===1 && document.querySelector(selector)===node;
      return (id,phase)=>{
        if(phase==='sent' || (phase==='confirm' && task.managerSign)){
          // 送出後可能已換成另一個抬頭元件，以當前文號辨識同案。
          return writing && active && job===task && id===docNo && speedPage() && document.body===page &&
            headingNumber(document.querySelector('div.noselect.desktop-title'))===docNo;
        }
        if(!wrapper || !field || !unit || !wrapper.contains(editor))return false;
        if((!writing && phase!=='display') || !active || !speedPage() || isCtxInvalid(null) || !host.isConnected ||
           job!==task || task.docNo!==id || id!==docNo || document.body!==page ||
           !page.matches('body.editor-normal,body.editor-read-doc') || !timely(task) || !approved() ||
           !wrapper.matches('div.wrapper.l-a4[aria-hidden=true]') || wrapper.closest('[hidden],[inert]') ||
           !wrapper.contains(heading) || !wrapper.contains(editor) ||
           !only('div.noselect.desktop-title',heading) || !only('.ContentEditor',editor) ||
           heading.textContent!==title ||
           // 存檔先把原頁遮住，再插入浮窗。過渡時只等待，不當成已成功或允許送出。
           (phase!=='transition' && ![...document.querySelectorAll('.k-overlay,.k-window,.k-dialog')].some(visible)) ||
           [...document.querySelectorAll('input[type=password],dialog[open]')].some(el=>el.getClientRects().length && getComputedStyle(el).visibility==='visible'))
          return false;
        // 已完成的結果僅供面板顯示，原站關窗動畫重繪右欄時仍保留。
        // 前面已確認文號、原函和頁面都沒換，不能用這個狀態授權新的操作。
        if(phase==='display' && task.confirmedSent)return true;
        if(phase==='confirm' && dispatch?.attempted(docNo))return true;
        if(!page.matches('body.editor-normal:not(.editor-read-doc)') || !wrapper.contains(field) ||
           !only('#flow-opinion-input',field) || !only('#unit-opinion-input',unit))return false;
        const rendered=field.innerText ?? [...field.childNodes].map(n=>n.nodeName==='BR'?'\n':n.textContent).join('');
        if(task.existing?.returned)return task.existing.matches(true);
        return rendered.replace(/\r\n?/g,'\n').trim()===text;
      };
    }
    function setDestinations(tpl) {
      const pairs = tpl?.coUnits ?? (tpl?.coUnit ? [{parent:tpl.coUnitParent,unit:tpl.coUnit}] : []);
      co.value = Array.isArray(pairs) ? pairs.map(t=>(t?.parent||'')+'｜'+(t?.unit||'')).join('\n') : '｜';
      co.disabled = false;
    }
    function destination() {
      if (!co.value.trim()) return flow.plan(null);
      const pairs = co.value.trim().split(/\r?\n/).filter(s=>s.trim()).map(s=>{
        const v=s.split(/[|｜]/g).map(x=>x.trim());
        return v.length===2 ? {parent:v[0],unit:v[1]} : v.length===1?{unit:v[0]}:null;
      });
      return flow.plan({coUnits:pairs});
    }
    const contacts = () => (globalThis.GW_NTPC_CONTACTS || []).map(({unit,parent,duty})=>({unit,parent,...(duty?{duty}:{})}));
    function editablePeople(task) {
      return task && !task.review && !task.filesOnly && !task.configChanged &&
        !task.spent && !task.expired && !writing && !co.disabled;
    }
    function updatePeople(route) {
      const ready = editablePeople(job);
      clearPeople.disabled = !ready || !co.value;
      picker.disabled = !ready || !job.contacts.length;
      if (picker.disabled) return;
      for (const [i,person] of job.contacts.entries()) {
        picker.options[i+1].disabled = !route ||
          !globalThis.GW_NTPC_VALID_SELECTION?.([...route.targets, person]);
      }
    }
    function changePeople(e, clearAll) {
      const task = job;
      const option = picker.options[picker.selectedIndex];
      const person = task?.contacts?.[picker.value];
      picker.value = '';
      if (!e.isTrusted || !editablePeople(task) || !live(task)) return;
      if (clearAll) {
        if (clearPeople.disabled) return;
        co.value = '';
      } else {
        if (picker.disabled || !person || option?.disabled) return;
        const route = destination();
        if (!route ||
            !globalThis.GW_NTPC_VALID_SELECTION?.([...route.targets,person])) {
          say('請核對會辦名單，若已更新設定請重讀本案。', true);
          return;
        }
        co.value = (co.value.trimEnd() ? co.value.trimEnd()+'\n' : '') + person.parent+'｜'+person.unit;
      }
      task.dirty = true;
      updateDraft();
    }
    picker.addEventListener('change', e => changePeople(e,false));
    clearPeople.addEventListener('click', e => changePeople(e,true));
    function replacing(task,value) {
      const prior=task?.templatePrior;
      return !!prior && !sameDraft(prior.text,value) && prior.matches();
    }
    function updateDraft() {
      if (job?.filesOnly) return;
      const value = draft.value.trim();
      copy.disabled = !job || !value || writing;
      const placeholder = /待填|請改姓名|請填寫|[｛{][^｝}\n]+[｝}]/.test(value);
      const unavailable = !job || writing || job.spent || job.expired || job.existing?.returned===true;
      const replace = !unavailable && replacing(job,value);
      const blocked = unavailable || (!replace && !job.snapshot?.ok);
      const canSelect = !unavailable && (job.snapshot?.ok || (!job.review && !job.configChanged && opinion.existing(document)));
      fill.disabled = copy.disabled || blocked || placeholder;
      const anchor = job?.saveButton;
      const filled=job?.filled;
      const canContinue=filled && !writing && !job.spent && !job.expired && !job.configChanged &&
        !job.review && !placeholder && value===filled.text && filled.matches();
      save.textContent=filled&&!replace?'存檔已填意見':'填入並存檔';
      save.disabled = (!canContinue && fill.disabled) || !anchor || anchor !== flow.button(document,'存檔');
      for (const [i,b] of [...quick.children].entries()) {
        b.disabled = !canSelect;
        const original = b.dataset.original;
        const shown = i === job.chosen ? draft.value : job.drafts.get(i) ?? original;
        b.title = shown;
        b.textContent = job.templates[i].label + (shown !== original ? '（已修改）' : '');
      }
      const route = job ? destination() : null;
      if (job) {
        updatePeople(route);
        const missing = !route || (route.targets.length > 0 && !globalThis.GW_NTPC_VALID_SELECTION?.(route.targets));
        const resume = job.existing && sameDraft(job.existing.text,value) && job.existing.matches();
        send.textContent = route ? '一鍵'+route.method : '一鍵簽辦';
        send.disabled = !dispatch || missing || !value || placeholder || job.spent || writing || job.expired ||
          dispatch.attempted(job.docNo) || (!resume && !canContinue && fill.disabled) || !flow.button(document,route?.action);
        const to = route?.targets.map(t=>[t.parent,t.unit].filter(Boolean).join(' ')).join('、');
        find('.route').textContent = !route ? '會辦對象尚未設定完整，請檢查處室、人員及重複項目。' :
          route.summary+'　'+(missing ? '請核對處室、人員及重複項目。' : (to || '系統選定主管及速別')+
          (resume ? '。一鍵操作會直接傳送已存擬辦。' : '。填入後直接進入'+route.method+'，不另按存檔。'));
      }
      const review = job?.review;
      save.hidden = send.hidden = find('.destinations').hidden = !!review;
      if (review) {
        save.disabled = send.disabled = co.disabled = true;
        find('.route').textContent=job.reviewAction?'已選「'+job.reviewAction+'」，核對本案後直接辦理。':
          (review==='InArea'?'內會':'主管意見')+'只填入個人意見，不存檔、不傳送。';
      }
      if (job && !job.spent && !writing && !job.expired) {
        if (replace) say(placeholder?'請先補齊範本的待填項目。':'填入時會以新範本取代右側個人意見。',placeholder);
        else if (filled) say(canContinue ? '已填入並核對，尚未存檔或送出。可直接存檔或選擇傳送方式。' :
          '原頁或草稿已變更。請核對個人意見後重讀本案，未存檔或送出。',!canContinue);
        else if (job.savedHere && job.existing?.text===value && job.existing.matches())
          say('存檔完成，已核對本次承辦歷程。尚未送出。'+(send.disabled?'請核對會辦對象與傳送入口。':'可直接接續'+route.method+'。'));
        else if (job.existing && !send.disabled) say('沿用原有意見，不重填或另存。');
        else if (!job.snapshot?.ok) say(job.reason || '請展開個人意見，再按「重讀本案」。', true);
        else if (placeholder) say('請先補齊範本的待填項目。', true);
        else if (review) say('已核對受會案件，可填入空白個人意見。');
        else say(anchor ? '「填入並存檔」會儲存至公文系統，不送件。' : '可填入空白個人意見。尚未辨識到可用的存檔按鈕。');
      }
    }
    function clockTick() {
      const task = job;
      if (!task || writing || task.spent) return;
      if (!matches(task, identity())) {
        invalidate('案件或連線已變更，舊預覽已清除。請保留系統工作內容後重新核對。');
        return;
      }
      if (!timely(task)) {
        clearInterval(clock);
        task.snapshot = null;
        find('.time').textContent = '核對已逾時';
        fill.disabled = save.disabled = send.disabled = true;
        picker.disabled = clearPeople.disabled = true;
        for (const b of quick.children) b.disabled = true;
        say('已逾三分鐘或時間異常，請按「重讀本案」重新核對。', true);
        return;
      }
      const left = Math.ceil((MAX_AGE - (task.lastCheck - task.startedAt)) / 1000);
      find('.time').textContent = '核對有效 ' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
    }
    function readNow(link = null) {
      if (writing) return false;
      const openedAt = performance.now(), startedAt = link?.startedAt ?? Date.now();
      if (isCtxInvalid(null)) {
        invalidate('擴充功能連線已失效。請保留原頁工作內容，再重新開啟公文。');
        return false;
      }
      const now = identity();
      if (!now || (link && (!matches(link, now) || !fresh(link.startedAt)))) {
        invalidate('找不到唯一的公文抬頭或核對已失效。請確認目前是本案編輯頁。');
        return false;
      }
      const letter = readSignLetter(link?.fixedText);
      const keep = !!(job && (job.dirty || job.drafts.size) && matches(job, now) && letter.ok && stillSame(job));
      const previous = keep ? {text:draft.value, index:job.chosen, drafts:job.drafts, destinations:job.destinations, co:co.value, tpl:job.templates[job.chosen]} : null;
      clear();
      if (!letter.ok) {
        if (!letter.blocked && letter.subject) {
          partial = { ...now, subject:letter.subject };
          find('.subject').textContent = '主旨　' + letter.subject;
        }
        say(letter.message, true);
        return false;
      }
      const filesOnly = filesCase===now.docNo;
      find('.ntpc-email').hidden=filesOnly || !globalThis.GW_NTPC_NOTIFY;
      const snapshot = filesOnly ? null : opinion.inspect(document);
      const due = link?.due || '請核對承辦清單';
      job = { ...now, portalJob:!!link?.portalJob, managerSign:!!link?.managerSign, editor: letter.editor, subject: letter.subject, body: letter.body,
        review:reviewCase?.docNo===now.docNo ? reviewCase.role : null,
        filesOnly, startedAt, lastCheck: startedAt, openedAt, dirty: keep === true, snapshot, reason: snapshot?.message,
        subjectOnly:!!letter.subjectOnly, drafts:new Map(), destinations:new Map(),
        existing:filesOnly || snapshot.ok ? null : opinion.existing?.(document),
        saveButton:filesOnly ? null : flow.button(document,'存檔') };
      if(link?.returned && snapshot?.ok && !job.review && !keep){
        job.existing=globalThis.GW_SPEED_RECEIPT?.returned(document,now.docNo,link.returned,snapshot);
      }
      if (job.subjectOnly) {
        redaction.textContent = letter.message+' 本次只使用固定擬辦文字。';
        redaction.hidden = false;
      }
      find('.number').textContent = '文號 ' + now.docNo;
      find('.subject').textContent = '主旨　' + letter.subject;
      find('.body').textContent = letter.body;
      const owner=job;
      if (globalThis.GW_NTPC_FILES) {
        removeFiles=globalThis.GW_NTPC_FILES.mount(document,find('.file-area'),{
          docNo:owner.docNo, source:owner.editor,
          current:()=>!writing && (owner.portalJob || !document.hidden) && stillSame(owner) && timely(owner),
          currentReport:()=>!writing && !owner.spent && stillSame(owner) && timely(owner)
        });
      }
      find('.dates').textContent = '系統限辦日期　' + due;
      const hints = [letter.subject, ...letter.paragraphs.map(p => p.text)].filter(s =>
        /截止|期限|時間內|日前|以前|報名至|繳交至|前送達|前回[覆復]|前填報/.test(s));
      find('.deadlines').textContent = '原函期限　' + (hints.length ? '請核對下列原文\n' + hints.join('\n') : '請逐項核對原函');
      if (filesOnly) {
        // 檔案工作不存取意見欄、產生擬辦或建立簽辦憑證。重讀僅更新清單，不重按下載。
        box.classList.add('files-only');
        find('#speed-title').textContent='新北版 · 原函與附件';
        find('details').open=false;
        const files=find('.ntpc-files');
        if (files) files.open=true;
        find('.list').scrollTop=0;
        clock=setInterval(clockTick,1000);
        clockTick();
        if (job) say(files ? '僅取得檔案，不儲存擬辦或送件。請核對 Chrome 下載紀錄。' :
          '檔案工具未載入。請使用公文系統的匯出及附件功能。',!files);
        return !!job;
      }
      const templates = [...T];
      job.contacts = job.review ? [] : contacts();
      picker.add(new Option(job.contacts.length ? '選擇常用人員，加入下方名單' : '尚無常用人員，可直接手填', ''));
      job.contacts.forEach(({unit,parent,duty},i) => picker.add(new Option((duty?duty+'｜':'')+parent+'　'+unit,String(i))));
      const rec = globalThis.GW_RECOMMEND_TEMPLATE?.(templates, letter.subject);
      find('.rec-note').textContent = rec ? '建議「' + rec.label + '」　' + rec.reason : '請自行選擇範本或撰寫擬辦。';
      list.add(new Option('自行撰寫', ''));
      templates.forEach((tpl, i) => list.add(new Option(tpl.label, String(i))));
      const sameTemplate = keep && previous.tpl === templates[previous.index];
      const chosen = keep ? (sameTemplate ? previous.index : -1) : job.existing ? -1 : rec?.index ?? -1;
      list.selectedIndex = chosen + 1;
      draft.value = keep ? previous.text : job.existing?.text ?? expanded(templates[chosen],job);
      setDestinations(templates[chosen]);
      if (keep) co.value=previous.co;
      if (sameTemplate) job.destinations=previous.destinations;
      job.templates = templates;
      job.chosen = chosen;
      if (sameTemplate) job.drafts = previous.drafts;
      for (const [index,tpl] of templates.entries()) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = tpl.label;
        btn.dataset.original = expanded(tpl, job);
        btn.addEventListener('click', e=>{
          if (!e.isTrusted || btn.disabled || !job || writing || job.spent || job.expired || !btn.isConnected) return;
          selectTemplate(index);
          if (fill.disabled) { draft.focus(); return; }
          return applyDraft(e,false);
        });
        quick.append(btn);
      }
      draft.disabled = list.disabled = false;
      find('.list').scrollTop = 0;
      find('details').open = true;
      clock = setInterval(clockTick, 1000);
      clockTick();
      updateDraft();
      return !!job;
    }
    toggle.addEventListener('click', e => {
      if (!e.isTrusted || writing) return;
      if (box.classList.contains('open')) { close(); return; }
      show(true);
      if ((job?.dirty || job?.drafts.size) && stillSame(job)) { clockTick(); return; }
      // 手動展開的原函預覽不能蓋掉同案剛才的簽辦結果。仍可按「重讀」另行查看。
      if(lastStop && fresh(lastStop.startedAt) && matches(lastStop,identity())){
        say(lastStop.message,true);
        return;
      }
      readNow();
    });
    find('.fold').addEventListener('click', close);
    find('.clear-case').addEventListener('click', e => {
      if (!e.isTrusted || writing) return;
      lastStop=null;
      clear();
      show(false);
      toggle.focus();
    });
    function openNotification(e) {
      if(e.isTrusted)return showNotification();
    }
    // 清單寄信只建立獨立的唯讀工作，不重設擬辦、重新計時簽辦或沿用過期權限。
    let gmailPanel=null;
    async function startCaseGmail(now,msg,ready){
      const fail=code=>({ok:false,code});
      const valid=()=>active && !writing && !launch && !isCtxInvalid(null) &&
        fresh(msg.startedAt) && now.docNo===identity()?.docNo;
      if(!valid() || !ready?.current())return fail('changed');
      if(gmailPanel?.visible() || notify?.visible()){
        const panel=gmailPanel?.visible()?gmailPanel:notify;
        if(!panel.pristine?.())return fail('existing');
        const result=await panel.startGmail(msg.decided===true);
        if(result?.code!=='existing')return result;
        if(!panel.pristine() || !ready.current())return fail('existing');
        panel.destroy();
      }
      const opened=openMailPanel(now,valid,toggle,true);
      if(!opened.ok)return opened;
      gmailPanel=opened.panel;
      return gmailPanel.startGmail(msg.decided===true);
    }
    // 郵件草稿只取原函，與個人擬辦及右側意見分開。
    function readMailLetter(doc){
      const letter=reader.readNotice(doc);
      if(letter.blocked || (letter.ok && letter.body))return letter;
      const fallback=reader.readPublic(doc);
      return fallback.ok && !fallback.body ? {...fallback,body:fallback.subject} : fallback;
    }
    function openMailPanel(now,valid,trigger,quick=false,owner=null,gmailCurrent=valid){
      const fail=code=>({ok:false,code});
      const letter=readMailLetter(document);
      if(!letter.ok || !letter.body)return fail('letter');
      const source=letter.editor;
      const currentReport=()=>{
        if(!valid() || !source.isConnected)return false;
        const next=readMailLetter(document);
        return next.ok;
      };
      const current=currentReport;
      let area,mount;
      const release=()=>{mount?.();area?.remove();};
      try{
        if(!owner && globalThis.GW_NTPC_FILES){
          area=document.createElement('div');
          area.hidden=true;shadow.append(area);
          mount=globalThis.GW_NTPC_FILES.mount(document,area,{docNo:now.docNo,source,current,currentReport});
        }
        const mail=(owner?removeFiles:mount)?.mail?.(letter.subject);
        if(quick && !mail?.gmail){release();return fail('attachments');}
        const panel=globalThis.GW_NTPC_NOTIFY.open(document,shadow,trigger,{
          docNo:now.docNo,subject:letter.subject,body:letter.body,speed:letter.speed,mail,
          current,reportCurrent:currentReport,gmailCurrent,release,textOnly:false,
          files:owner?()=>{const p=find('.ntpc-files');if (p) {p.open=true;p.scrollIntoView?.({block:'nearest'});}}:null
        });
        if(!panel?.visible()){release();return fail('busy');}
        return {ok:true,panel};
      }catch{release();return fail('connection');}
    }
    function showNotification(link=null) {
      if (!active || writing || document.hidden || launch || !globalThis.GW_NTPC_NOTIFY) return;
      if(gmailPanel?.visible() || notify?.visible())return true;
      if (!job) { show(true); readNow(link); }
      const task=job;
      const now=identity(),startedAt=link?.startedAt??Date.now();
      if(!now || (link && (!matches(link,now) || !fresh(startedAt))))return;
      if ((!link && (task?.filesOnly || filesCase===now.docNo)) || task?.spent || (task && !live(task))) {
        say('請先核對同案原函，必要時按重讀本案。',true);return;
      }
      if(link)show(true);
      // 沒有可沿用的簽辦預覽時，仍可建立獨立的唯讀郵件工作。
      const valid=()=>active && !writing && !launch && matches(now,identity()) &&
        (task ? !task.spent && stillSame(task) && timely(task) : !job && fresh(startedAt));
      const gmailCurrent=()=>active && !writing && !launch && now.docNo===identity()?.docNo &&
        (task ? !task.spent && timely(task) : !job && fresh(startedAt));
      const opened=openMailPanel(now,valid,find('.ntpc-email'),false,task,gmailCurrent);
      if(!opened.ok)return;
      notify=opened.panel;
      return true;
    }
    find('.ntpc-email').addEventListener('click',openNotification);
    document.addEventListener('keydown',e=>{
      if (!e.isTrusted || e.defaultPrevented || e.repeat || e.isComposing || e.metaKey || e.ctrlKey ||
          !e.altKey || !e.shiftKey || !/^e$/i.test(e.key) ||
          e.target?.closest?.('input[type=password]') || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      openNotification(e);
    });
    reread.addEventListener('click', e => { if (e.isTrusted) {lastStop=null;readNow();} });
    function selectTemplate(index,fromList=false) {
      if (!job || job.filesOnly || writing) return;
      job.drafts.set(job.chosen,draft.value);
      job.destinations.set(job.chosen,co.value);
      job.chosen = index;
      // 只在明選承辦範本的當下記住右側舊稿。開啟面板、推薦、重讀和自行撰寫都不授權取代。
      job.templatePrior=index>=0 && !job.review && !job.existing?.returned && !job.configChanged ?
        opinion.existing(document) : null;
      setDestinations(job.templates[index]);
      if (!fromList && job.destinations.has(index)) co.value=job.destinations.get(index);
      list.selectedIndex = index + 1;
      draft.value = (fromList ? null : job.drafts.get(index)) ?? expanded(job.templates[index],job);
      job.dirty = true;
      updateDraft();
    }
    list.addEventListener('change', () => selectTemplate(list.selectedIndex - 1));
    co.addEventListener('input',()=>{if(job && !writing){job.dirty=true;updateDraft();}});
    draft.addEventListener('input', () => {
      if (!job) return;
      job.dirty = true;
      updateDraft();
    });
    copy.addEventListener('click', async e => {
      if (!e.isTrusted || copy.disabled || !job) return;
      if (!stillSame(job)) { invalidate('原函或文號已變更，請重新讀取。'); return; }
      const task = job;
      try {
        await navigator.clipboard.writeText(draft.value);
        if (job === task) say('擬辦已複製。請在正確的案件中使用。');
      } catch { if (job === task) say('瀏覽器未允許複製，請自行選取草稿。', true); }
    });
    fill.addEventListener('click', e => applyDraft(e,false));
    save.addEventListener('click', e => applyDraft(e,true));
    send.addEventListener('click', e => applyDraft(e,true,true));
    // 原站只收起成功通知時，補關這次由清單新開且未另行編輯的同案視窗。
    function closeReviewSoon(task,text){
      setTimeout(()=>{
        if(!task.confirmedSent || touched || edited || writing || launch ||
           task.dirty || !timely(task) || job!==task || headingNumber(document.querySelector('div.noselect.desktop-title'))!==task.docNo || !host.isConnected ||
           notify?.visible() || gmailPanel?.visible() || draft.value.trim()!==text)return;
        if(opinion.cleanAfterReview?.(document,text))window.close();
      },900);
    }
    async function applyDraft(e, withSave, transmit=false) {
      const task = job;
      if (task?.filesOnly) return;
      const fromList=!!ticket && e===ticket && ticket.job===task && ticket.autoSend===transmit;
      if (fromList) ticket=null;
      // 受會須由清單明選動作，保留編輯頁的主辦送件按鈕為停用狀態。
      const internal=fromList && transmit && withSave && task?.review && task.reviewAction===e.reviewAction &&
        !!flow.reviewPlan(e.reviewAction,task.review,e.override) && e.approved?.();
      const action = internal ? fill : transmit ? send : withSave ? save : fill;
      if ((task?.review && (withSave || transmit) && !internal) || !(e.isTrusted || fromList) || !task || writing || task.spent || task.expired || action.disabled || (document.hidden && !(fromList && (task.portalJob || task.managerSign)))) return;
      updateDraft();
      if (action.disabled) return;
      if (isCtxInvalid(null)) { invalidate('擴充功能連線已失效。請保留原頁工作內容，再重新開啟公文。'); return; }
      if (!timely(task)) { clockTick(); return; }
      if (!stillSame(task)) { invalidate('文號或原函已變更，請重新核對。'); return; }
      const text = draft.value.trim();
      const route = internal ? flow.reviewPlan(e.reviewAction,task.review,e.override) : destination();
      const resume = !!(transmit && task.existing && sameDraft(task.existing.text,text) && task.existing.matches());
      if(internal && (resume || task.existing || task.filled || co.value || !task.snapshot?.ok))return;
      const trialOnly=fromList && e.trialOnly===true;
      if(trialOnly && (!e.resumeOnly || !resume || !transmit || !e.approved?.()))return;
      const replace=!resume && replacing(task,text);
      if(replace){
        task.snapshot=task.templatePrior.forReplacement();
        if(!task.snapshot?.ok)return;
      }
      const editAtStart=personalEdit;
      const filled=replace ? null : task.filled;
      if(filled && (!withSave || task.configChanged || filled.text!==text || !filled.matches()))return;
      if (fromList && e.resumeOnly && !resume) return;
      if(task.existing?.returned && (!fromList || !e.resumeOnly || !resume || route?.method!=='陳核'))return;
      const directDraft=!!(transmit && !resume && !trialOnly);
      if (transmit && (!route || !dispatch || (!resume && !directDraft))) return;
      const recipients = co.value;
      writing = task.spent = true;
      clearInterval(clock);
      picker.disabled = clearPeople.disabled = true;
      co.disabled = send.disabled = save.disabled = fill.disabled = copy.disabled = reread.disabled = toggle.disabled = draft.disabled = list.disabled = true;
      for (const b of quick.children) b.disabled = true;
      say('正在核對本案個人意見…');
      try {
        // 流程新視窗會讓原頁退到背景。每次跨頁前仍須重查原案、文字、對象及三分鐘時效。
        const current = () => {
          if (fromList && e.approved && !e.approved()) return null;
          if (personalEdit!==editAtStart) return null;
          const valid = transmit ? stillSame(task) && timely(task) && co.value===recipients &&
            draft.value.trim()===text && !task.configChanged : live(task);
          return valid && (!filled || !task.configChanged) ? task.docNo : null;
        };
        const sameOutcome=withSave && !trialOnly ? outcomeCheck(task,text,()=>
          (!fromList || !e.approved || e.approved()) && !task.configChanged &&
          co.value===recipients && draft.value.trim()===text) : undefined;
        const io = {
          current,
          sameOutcome,
          phase:fromList && transmit ? code=>{task.listPhase=code;} : undefined,
          onRouteOpen:()=>{task.routeOpened=true;},
          onSent:transmit && !trialOnly ? ()=>{
            // 關閉原站提示後可能立即換頁，先送出計數，不等統計寫入。
            const kind=request.plan.action==='會辦'?'consult':request.plan.action==='會畢'?'finish':
              request.plan.action==='決行'?'decide':['WaitAuditArea','SubPreFlowArea'].includes(request.reviewRole)?'review':'submit';
            globalThis.GW_NTPC_STATS?.record(kind);
            if(fromList)return e.onSent?.();
          } : undefined,
          hasOpinion: () => task.existing?.returned || (replace ?
            sameDraft(document.querySelector('#flow-opinion-input')?.textContent,text) :
            !!document.querySelector('#flow-opinion-input')?.textContent.trim()),
          fill: () => resume ? {ok:task.existing.matches()} : filled ?
            {ok:filled.matches(),message:'已填意見變更，未存檔或送出。'} :
            opinion.fill(document, task.snapshot, text, () => personalEdit===editAtStart && live(task), transmit),
          matches: value => resume ? task.existing.matches(true) : filled ?
            filled.text===value && filled.matches(true) : opinion.retained(document,task.snapshot,value),
          canSave: () => resume ? task.existing.matches() :
            (filled ? filled.matches() : opinion.retained(document,task.snapshot,text,true)) &&
              task.saveButton === flow.button(document,'存檔'),
        };
        if (withSave && !trialOnly && !directDraft && !resume) io.save = () => {
          say('已核對填入內容，等待系統回報存檔結果…');
          return flow.save(document,task.saveButton,current,sameOutcome);
        };
        const request={byUser:fromList || e.isTrusted,docNo:task.docNo,startedAt:task.startedAt,
          plan:route || flow.plan(null),text,resume,directDraft,...(trialOnly?{trialOnly:true}:{}),
          ...(internal?{reviewAction:e.reviewAction,reviewRole:task.review}:{})};
        if(task.existing?.returned)request.returned=task.existing;
        const result = transmit ? await dispatch.run(document,request,io,say) :
          withSave && dispatch?.saveOnly ? await dispatch.saveOnly(document,request,io,say) : await flow.run(request,io);
        if(transmit && !trialOnly && result.state==='sending' && !result.ok &&
           result.message?.startsWith('傳送結果待查'))task.outcomeWarning=result.message;
        if (job !== task) return;
        // 正式成功已在原頁完成核對，關閉提示時 SPEED 可能立即換頁。
        if (!stillSame(task) && !(transmit && !trialOnly && result.ok && result.state==='sent')) {
          if(sameOutcome?.(task.docNo)){
            // 同案的視窗仍在。保留已選草稿供核對，不能靠遮罩下的資料重新授權。
            task.dirty=true;
            task.maskedStop=()=>sameOutcome(task.docNo,'display');
            find('.time').textContent=result.state==='sending'?'傳送結果待查':'本次已停止';
            say(result.message,true);
            return;
          }
          if(task.routeOpened && !dispatch.attempted(task.docNo)){
            invalidate(route.method+'已停止。'+result.message); return;
          }
          if(transmit && result.stopReason==='prefilled') {
            invalidate(result.message); return;
          }
          invalidate(transmit && result.state==='sending' ? task.outcomeWarning || '傳送結果待查，請核對簽核歷程，勿重送。' :
            '案件已變更，填入結果待核對。請檢查原頁，勿重複填入。'); return;
        }
        if(fromList && !withSave && !transmit && result.ok && result.state==='filled' &&
            live(task) && draft.value.trim()===text && io.matches(text))task.listFilled=true;
        if(trialOnly && result.ok && result.state==='tested')task.listTested=true;
        if (transmit && !trialOnly && result.ok && result.state==='sent') {
          task.confirmedSent=true;
          task.maskedStop=()=>sameOutcome(task.docNo,'display');
          if(fromList)task.listSent=true;
          if(fromList && e.newReviewWindow && result.noticeClosed)closeReviewSoon(task,text);
        }
        // 只填入後能接續第一次存檔，已核實存檔後則沿用原稿。兩者都不延長原來的三分鐘。
        if(result.ok && !transmit && !task.review && !task.configChanged && live(task) &&
            (result.state==='filled' ||
             result.state==='saved' && dispatch?.saveOnly)){
          const record=opinion.existing(document);
          if(record?.text===text && record.matches() && io.matches(text)){
            task.spent=false;
            task.filled=result.state==='filled'?record:null;
            task.existing=result.state==='saved'?record:null;
            task.savedHere=!!task.existing;
            task.reason='原頁或草稿已變更，請核對意見後重讀本案。';
            clock=setInterval(clockTick,1000);
          }
        }
        task.dirty = !result.ok;
        task.drafts.set(task.chosen,draft.value);
        find('.time').textContent = result.state==='tested'?'流程測試 · 未送出':result.state==='unverified'?'存檔歷程待查':result.state==='sending'?'傳送結果待查':!result.ok ? '本次已停止' : result.state === 'sent' ? '系統回報成功' :
          result.state === 'saved' ? '已存檔 · 未送件' : '已核對 · 未存檔';
        say(result.state === 'saved' && !route ? '系統顯示已存檔。會辦對象待補，尚未送出。' : result.message, !result.ok);
        if (result.state === 'saved' && route && live(task)) {
          const next = flow.button(document,route.action);
          next?.animate?.([{outline:'3px solid #ce7400',outlineOffset:'4px'},{outline:'3px solid transparent'}],{duration:4000});
        }
      } catch {
        say(transmit ? '請查看原頁及簽核歷程確認結果，勿重送。' : '填入結果待核對，請檢查原頁，不要重複填入。', true);
      } finally {
        writing = reread.disabled = toggle.disabled = false;
        if (job === task) {
          task.snapshot = task.templatePrior = null;
          draft.disabled = list.disabled = co.disabled = false;
          updateDraft();
        }
      }
    }
    shadow.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
    for (const type of ['click','keyup','keypress','input','change']) shadow.addEventListener(type, e => e.stopPropagation());

    // 先前的 NTPC_SHOW 訊息僅供預覽。清單指令只能從同案新視窗領取一次。
    const uuid = s => typeof s === 'string' && /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/.test(s);
    const runtime = chrome.runtime;
    let noticeSource,noticeCopy,noticeProgress;
    function stopNoticeProgress(){
      noticeProgress?.card?.();noticeProgress?.clear();
      noticeProgress=null;
    }
    window.addEventListener('pagehide',()=>{stopNoticeProgress();noticeCopy=noticeSource=null;});
    // 只有本次由承辦列新開的暫時原函才會收到收尾訊息。只在原文件內自行關閉，
    // 不依視窗標題猜測，不關已開的同案、不清除編輯中的意見或未完成的郵件。
    function trackReadOnly(now,msg,kind,operation){
      temporary=null;
      const letter=readSignLetter(true);
      const check=()=>!touched && !edited && !job && !writing && !launch && !notify?.visible() &&
        matches(now,identity()) && fresh(msg.startedAt) && !document.querySelector('[aria-busy=true]') &&
        ![...document.querySelectorAll('dialog[open],[role=alertdialog],[role=dialog],.k-overlay,.k-window,.k-loading-mask')].some(visible);
      const same=()=>{
        const current=readSignLetter(true);
        return letter.ok && current.ok;
      };
      const saved=check() && opinion.existing(document);
      const record=saved && {docNo:now.docNo,text:saved.text,resume:true};
      if(record)record.before=globalThis.GW_SPEED_RECEIPT?.capture(document,record);
      const clean=()=>{
        if(now.page.matches('.editor-read-doc') && !document.querySelector('#flow-opinion-input[contenteditable=true]'))return true;
        const unit=document.querySelector('#unit-opinion-input');
        if(!unit || unit.textContent.trim() || unit.querySelector(':not(br,div,p)'))return false;
        return saved ? saved.matches() && !!globalThis.GW_SPEED_RECEIPT?.read(document,record)?.historyMatches :
          opinion.inspect(document).ok;
      };
      const eligible=check() && !gmailPanel?.visible() && clean() && letter.ok;
      return Promise.resolve(operation()).then(result=>{
        if(eligible && result?.ok && (kind==='gmail'?result.count>=2:
            ['saved','reused'].includes(result.history) && result.pdf && result.total===result.count && !result.outside && !result.missing)){
          temporary={nonce:msg.nonce,docNo:now.docNo,kind,valid:()=>check() && same() && clean() &&
            (kind==='gmail'?gmailPanel?.visible() && gmailPanel.completed?.():!gmailPanel?.visible())};
        }
        return result;
      });
    }
    function preview(msg, sender) {
      const denied = { ok: false, message: '請確認原函已開啟、文號唯一且核對未逾時。' };
      if (isCtxInvalid(null) || !runtime.id || sender?.id !== runtime.id || sender.tab ||
          (sender.url && sender.url !== 'chrome-extension://' + runtime.id + '/background.js') ||
          !uuid(msg?.nonce)) return denied;
      if(msg.type==='NTPC_NOTICE_CARD'){
        const p=noticeProgress;
        if(!p || p.nonce!==msg.nonce || p.targetId!==msg.targetId)return denied;
        return new Promise(resolve=>{
          const letter=p.letter;
          p.card=globalThis.GW_NOTICE.noticeCard(shadow,{edit:p.clear.edit,title:letter.subject,body:globalThis.GW_NOTICE.publicBody(letter.body)||letter.subject},msg.categories,msg.code,resolve);
          p.card.files(p.summary);
          p.clear();
        });
      }
      if(msg.type==='NTPC_NOTICE_PROGRESS' || msg.type==='NTPC_NOTICE_END'){
        if(noticeProgress?.nonce===msg.nonce && noticeProgress.targetId===msg.targetId){
          const p=noticeProgress;
          if(msg.type==='NTPC_NOTICE_PROGRESS'){p.card?.progress(msg.stage);return {ok:true};}
          if(p.card && msg.message){
            p.clear();p.card.finish(msg.message,msg.ok,msg.fillStarted);
            if(msg.ok)setTimeout(()=>{if(noticeProgress===p)stopNoticeProgress();},15000);
          }else stopNoticeProgress();
        }
        return {ok:true};
      }
      const now = identity();
      if (!now) {
        if(msg.type==='NTPC_IDENTIFY' && active && !writing && !launch && ![...document.querySelectorAll('input[type=password]')].some(visible)){
          const titles=[...document.querySelectorAll('div.noselect.desktop-title')].filter(visible);
          if(!titles.length || (titles.length===1 && /^(?:載入中|讀取中|請稍候|Loading)?[.…。\s]*$/i.test(titles[0].textContent)))return {ok:false,loading:true};
        }
        return denied;
      }
      if(msg.type==='NTPC_NOTICE_COPY'){
        const pending=noticeCopy;
        if(!pending || Object.keys(msg).length!==3 || pending.nonce!==msg.nonce ||
           pending.targetId!==msg.targetId || !matches(pending.page,now))return denied;
        noticeCopy=null;
        return pending.save();
      }
      if(msg.type==='NTPC_NOTICE_FILES'){
        const proof=noticeSource;
        if(!proof || Object.keys(msg).length!==(msg.copy===true?4:3) || proof.nonce!==msg.nonce || proof.targetId!==msg.targetId ||
            !matches(proof.page,now))return denied;
        noticeSource=null;
        const p=noticeProgress;
        if(p){
          p.letter=proof.source;
          p.clear.update('已讀取主旨和說明，正在取回附件。完成後會在原函上顯示公告視窗。');
        }
        const current=()=>{
          if(!active || writing || launch || isCtxInvalid(null) || !fresh(proof.startedAt) ||
              !matches(proof.page,identity()))return false;
          return true;
        };
        const offer=msg.copy===true?save=>{
          if(!current() || noticeSource)return;
          noticeCopy={page:now,nonce:msg.nonce,targetId:msg.targetId,save};
          setTimeout(()=>{if(noticeCopy?.nonce===msg.nonce)noticeCopy=null;},
            Math.max(0,proof.startedAt+MAX_AGE-Date.now()));
        }:null;
        return GW_NTPC_FILES.forNotice(document,now.docNo,proof.source.editor,current,offer,proof.startedAt).then(packet=>{
          if(p && packet?.ok)p.summary={...packet,files:packet.files.map(({name})=>({name}))};
          return packet;
        });
      }
      if (msg.type === 'NTPC_IDENTIFY' && Object.keys(msg).length === 2) {
        const targetId = crypto.randomUUID();
        probe = { ...now, nonce: msg.nonce, targetId, checked: Date.now() };
        setTimeout(() => { if (probe?.targetId === targetId) probe = null; }, MAX_AGE);
        return { ok: true, docNo: now.docNo, targetId };
      }
      if (!['NTPC_SHOW','NTPC_SHOW_MAIL','NTPC_GMAIL_READY','NTPC_SHOW_GMAIL','NTPC_DECISION_TEXT','NTPC_NOTICE_TEXT','NTPC_EXPORT'].includes(msg.type) || !probe || msg.nonce !== probe.nonce || msg.targetId !== probe.targetId ||
          Object.keys(msg).length !== (['NTPC_SHOW_GMAIL','NTPC_EXPORT'].includes(msg.type) && msg.decided===true?7:6) || !matches(probe, now) || now.docNo !== msg.docNo ||
          !fresh(msg.startedAt) || !fresh(probe.checked) || typeof msg.due !== 'string' ||
          !/^(?:待核對|\d{2,4}[/-]\d\d?[/-]\d\d?(?: \d\d:\d\d(?::\d\d)?)?)$/.test(msg.due)) return denied;
      if(msg.type==='NTPC_GMAIL_READY'){
        const ticket=probe;
        const valid=()=>active && !writing && !launch && !isCtxInvalid(null) &&
          fresh(msg.startedAt) && now.docNo===identity()?.docNo;
        const clearProgress=globalThis.GW_NOTICE.showProgress(shadow,'gmail',true);
        return globalThis.GW_NTPC_FILES.readyForMail(document,now.docNo,readMailLetter,valid).then(result=>{
          if(probe!==ticket || !valid())return {ok:false,code:'changed'};
          if(!result.ok)return result;
          ticket.gmail=result;
          return {ok:true};
        }).finally(clearProgress);
      }
      const ready=probe.gmail;
      probe = null;
      if(msg.type==='NTPC_SHOW_GMAIL')return trackReadOnly(now,msg,'gmail',()=>startCaseGmail(now,msg,ready));
      if(msg.type==='NTPC_DECISION_TEXT'){
        if(writing || launch || !active || !matches(now,identity()))return {ok:false};
        const letter=readSignLetter(true);
        if(letter.blocked || !letter.ok || !letter.subject)return {ok:false};
        const note=globalThis.GW_SPEED_RECEIPT?.decision?.(document);
        return note && matches(now,identity())?{ok:true,subject:letter.subject,note}:{ok:false};
      }
      if(msg.type==='NTPC_SHOW_MAIL'){
        if(writing || launch || !active || !matches(now,identity()))return {ok:false};
        const showMail=()=>({ok:active && !writing && !launch && !isCtxInvalid(null) &&
          fresh(msg.startedAt) && matches(now,identity()) &&
          showNotification({...now,startedAt:msg.startedAt,due:msg.due})===true});
        // Chrome 切回原函後，visibilitychange 可能晚於 tabs.update。只等本次切回，不重開面板。
        if(document.hidden)return new Promise(resolve=>{
          const finish=()=>{
            clearTimeout(timer);
            document.removeEventListener('visibilitychange',finish);
            try{resolve(document.hidden?{ok:false}:showMail());}catch{resolve({ok:false});}
          };
          const timer=setTimeout(finish,1200);
          document.addEventListener('visibilitychange',finish,{once:true});
        });
        return showMail();
      }
      if (msg.type==='NTPC_EXPORT') {
        if (writing || launch || !active || !globalThis.GW_NTPC_FILES?.fromList) return denied;
        return trackReadOnly(now,msg,'files',async()=>{
          const progress=globalThis.GW_NOTICE?.showProgress?.(shadow,'files',true);
          try{
            return await GW_NTPC_FILES.fromList(document,now.docNo,()=>active && !writing && !launch &&
              fresh(msg.startedAt) && matches(now,identity()) && !isCtxInvalid(null),msg.nonce,msg.startedAt,msg.decided===true,
              message=>progress?.update?.(message));
          }finally{progress?.();}
        });
      }
      if (msg.type==='NTPC_NOTICE_TEXT') {
        // 既有擬辦、批示、附件與核稿歷程不進入清單草稿。僅在校網試填讀回成功後取附件。
        if (!active || writing || launch || !matches(now,identity())) return denied;
        const source=reader.readPublic(document);
        if(!source.ok && !source.blocked && ![...document.querySelectorAll('.ContentEditor')].some(el=>visible(el)&&el.textContent.trim()))
          return {ok:false,loading:true};
        if (!matches(now,identity())) return denied;
        // 失敗只傳固定代碼，避免將未通過檢查的原函片段帶回清單。
        if (!source.ok) return {ok:false,code:source.blocked?'restricted':source.subject?'partial':'unreadable'};
        if (!source.editor?.isConnected) return denied;
        const valid=()=>active && !writing && !launch && !probe && !isCtxInvalid(null) &&
          fresh(msg.startedAt) && matches(now,identity());
        stopNoticeProgress();
        const waiting=noticeProgress={nonce:msg.nonce,targetId:msg.targetId,clear:globalThis.GW_NOTICE.showProgress(shadow,'notice',true)};
        setTimeout(()=>{if(waiting===noticeProgress && !waiting.card)stopNoticeProgress();},MAX_AGE);
        return GW_NTPC_FILES.readyForNotice(document,now.docNo,source,reader.readPublic,valid).then(letter=>{
          if(!valid())return denied;
          if(!letter)return {ok:false,code:'unstable'};
          noticeCopy=null;
          noticeSource={page:now,source:letter,nonce:msg.nonce,targetId:msg.targetId,startedAt:msg.startedAt};
          setTimeout(()=>{if(noticeSource?.targetId===msg.targetId)noticeSource=null;},
            Math.max(0,msg.startedAt+MAX_AGE-Date.now()));
          const issued=GW_NTPC_FILES.issueDate?.(letter.editor || source.editor);
          return {ok:true,subject:letter.subject,body:letter.body,...(issued?{issued}:{}),...(letter.warning?{warning:letter.warning}:{})};
        }).finally(()=>{
          if(waiting===noticeProgress && noticeSource?.nonce!==waiting.nonce)stopNoticeProgress();
        });
      }
      if (writing || job?.dirty || job?.spent)
        return { ok:false, message:'編輯器已有擬辦或正在處理，請直接回原視窗核對。' };
      show(true);
      const ok = readNow({ ...now, startedAt: msg.startedAt, due: msg.due });
      return { ok, message: ok ? '同案原函已在 SPEED 視窗顯示。請切回編輯器核對，尚未填入。' :
        '未能完整辨識原函，請切回編輯器查看原因。' };
    }
    // 已有手動操作的視窗不接手。即使 Chrome 沒保留 openerTabId，仍需核對新開的來源清單。
    function openerIsClerk() {
      try {
        const opener=window.opener;
        if (!opener || opener.closed || opener.location.origin!==location.origin) return false;
        const atList=path=>['/NTPC_SOD20/OD40/OD4000040_2.ASPX','/NTPC_SOD20/OD40/OD4000080_2.ASPX'].includes(path);
        if (atList(opener.location.pathname)) return true;
        if (opener.location.pathname!=='/ntpc_sod20/OdMainFrame.aspx') return false;
        const pane=opener.document.querySelector('frame#FUNC')?.contentWindow;
        return pane?.location.origin===location.origin && atList(pane.location.pathname);
      } catch { return false; }
    }
    const samePerson = (a,b) => a?.unit===b?.unit && a?.parent===b?.parent;
    const samePeople = (a,b) => Array.isArray(a) && Array.isArray(b) &&
      a.length===b.length && a.every((person,i)=>samePerson(person,b[i]));
    // 原範本與本案選取的人員分開驗證。名單若不符，不能靜默恢復範本的流向。
    function approvedReview(data){
      const formal=Object.hasOwn(data,'reviewAction');
      if(Object.hasOwn(data,'openTool'))return data.autoSend===false && !formal &&
        ['WaitAuditArea','SubPreFlowArea'].includes(data.role) &&
        (data.openTool==='會辦' || (data.role==='WaitAuditArea' && data.openTool==='變更陳核流程'));
      if(Object.hasOwn(data,'newReviewWindow') && (!formal || data.newReviewWindow!==true))return false;
      return ['InArea','SubPreFlowArea','WaitAuditArea'].includes(data.role) && data.autoSend===formal &&
        (!formal || !!flow.reviewPlan(data.reviewAction,data.role,data.override)) &&
        (data.reviewAction==='會辦' ? approvedOverride(data) : !Object.hasOwn(data,'override')) &&
        typeof data.text==='string' && !!data.text.trim() && !/待填|請改姓名|請填寫|[{}｛｝]/.test(data.text) &&
        Object.keys(data).every(k=>['ok','docNo','nonce','startedAt','clickedAt','due','role','text','autoSend','reviewAction','newReviewWindow','override'].includes(k));
    }
    function approvedTemplate(data) {
      if(Object.hasOwn(data,'trialOnly'))return false;
      if (!Number.isSafeInteger(data?.index) || data.index<0 || typeof data.autoSend!=='boolean') return false;
      return !!data.template && globalThis.GW_NTPC_VALID_SELECTION?.(data.template.coUnits) && approvedOverride(data);
    }
    function approvedResume(data) {
      return data?.resumeOnly===true && data.autoSend===true &&
        (!Object.hasOwn(data,'trialOnly') || data.trialOnly===true) &&
        Object.keys(data).every(k=>['docNo','due','ok','nonce','startedAt','autoSend','resumeOnly','override','trialOnly','returned','newReviewWindow'].includes(k)) &&
        (!Object.hasOwn(data,'returned') || (!Object.hasOwn(data,'override') && data.returned===true)) &&
        approvedOverride(data);
    }
    function approvedOverride(data) {
      if (!Object.hasOwn(data,'override')) return true;
      const rows = data.override, people = contacts();
      return Array.isArray(rows) && rows.length>0 && globalThis.GW_NTPC_VALID_SELECTION?.(rows) &&
        rows.every(row => Object.keys(row).length===2 && people.some(person => samePerson(person,row)));
    }
    function reusableSignPage(bound){
      const quick=reviewCase && reviewCase.role===bound.reviewRole && reviewCase.docNo===bound.docNo;
      if(dispatch?.completed?.(bound.docNo) && matches(bound,identity()) && !writing && !otherEdits)return true;
      return matches(bound,identity()) && !otherEdits && (!reviewCase || quick) && !filesCase &&
        (!job || (!job.dirty && ((quick && job.listFilled) ||
          (!job.spent && (!job.drafts.size || job.filled || job.savedHere))) && stillSame(job))) &&
        (!notify?.visible() || notify.completed?.()) && (!gmailPanel?.visible() || gmailPanel.completed?.()) &&
        !dispatch?.attempted(bound.docNo);
    }
    async function claim(probeToken,bound=null,reviewRole=null) {
      const initial=interactions;
      const idle=()=>launch===probeToken && !writing && active && !isCtxInvalid(null) &&
        (bound ? initial===interactions && reusableSignPage(bound) : !job && !touched);
      const start=Date.now();
      let previous, source;
      // 同一份原函穩定後才能領取。檔案工作也適用沒有個人意見欄的唯讀頁。
      while (idle() && fresh(start)) {
        const now=identity();
        const letter=now && readSignLetter(true);
        if (letter?.ok) {
          if (previous && matches(previous,now)) {source=letter.editor;break;}
          previous=now;
        } else previous=null;
        await new Promise(r=>setTimeout(r,150));
      }
      if (!idle() || !previous || !matches(previous,identity()) || !fresh(start) || (document.hidden && !reviewRole && !globalThis.GW_SPEED_RECEIPT?.portalInfo?.(source,previous.docNo))) return;
      const wrapper=previous.heading.closest('div.wrapper.l-a4');
      const title=previous.heading.textContent;
      const data=await runtime.sendMessage({type:'GWL_CLAIM',docNo:previous.docNo,sameOpener:openerIsClerk(),supportsTrial:true,
        ...(bound?{targetId:bound.targetId}:{})});
      const report=data?.ok===true && data.nonce===probeToken && data.docNo===previous.docNo &&
        !data.filesOnly && (data.autoSend===false || (data.autoSend===true && (!data.role || approvedReview(data))));
      let reported=false;
      // 只容許未啟動簽辦前，同一原頁的短暫遮罩。遮住時不讀稿、不寫入、不開流程。
      const unchanged=()=>wrapper?.isConnected && wrapper.contains(previous.heading) && wrapper.contains(source) &&
        previous.heading.textContent===title &&
        document.querySelectorAll('div.noselect.desktop-title').length===1 &&
        document.querySelectorAll('.ContentEditor').length===1;
      const masked=()=>data?.autoSend===true && !job && !edited && !touched && active && launch===probeToken &&
        !writing && !isCtxInvalid(null) && speedPage() && host.isConnected && previous.page===document.body &&
        unchanged() && wrapper.getAttribute('aria-hidden')==='true' &&
        !document.querySelector('input[type=password],dialog[open],[role=alertdialog],.k-window[aria-modal=true]');
      const receipt={masked,unchanged,onSent:async()=>{
        if(!report || reported || data.trialOnly || data.autoSend!==true || !fresh(data.startedAt) || !runtime?.id)return;
        reported=true;
        await runtime.sendMessage({type:'GWL_RESULT',nonce:probeToken,docNo:previous.docNo,result:'sent'});
      }};
      try{await runClaim(data,previous,probeToken,idle,start,receipt);}
      catch(err){if(!receipt.task?.spent)receipt.stop='error';throw err;}
      finally{
        if(report && !reported && fresh(data.startedAt) && runtime?.id){
          try{
            const result=data.openTool ? (receipt.opened?'opened':'stopped') :
              data.trialOnly===true ? (receipt.task?.listTested===true?'tested':'stopped') :
              data.autoSend===false ? (receipt.task?.listFilled===true?'filled':'stopped') :
              receipt.task?.listSent===true?'sent':'stopped';
            // 進入正式送出後，即使沒有成功訊息，也絕不回報「未送出」。
            const code=result==='stopped' && data.autoSend && !dispatch?.attempted(previous.docNo) &&
              (receipt.task?.listPhase || receipt.stop);
            const detail=globalThis.GW_EDITION?.signStop?.(code);
            if(detail){
              lastStop={...previous,startedAt:data.startedAt,message:detail+'。小幫手本次未按送出。'};
              if(!receipt.task?.spent && (!box.classList.contains('open') || receipt.waiting || partial) &&
                 matches(previous,identity()))say(lastStop.message,true);
            }else if(result==='stopped' && data.autoSend && dispatch?.attempted(previous.docNo)){
              lastStop={...previous,startedAt:data.startedAt,message:receipt.task?.outcomeWarning ||
                '傳送結果待查，請核對最新簽核歷程，勿重送。'};
            }
            await runtime.sendMessage({type:'GWL_RESULT',nonce:probeToken,docNo:previous.docNo,result,
              ...(detail?{reason:code}:{})});
          }catch{ /* 原清單離開或背景重啟，保留 SPEED 已有的結果。 */ }
        }
      }
    }
    async function runClaim(data,previous,probeToken,idle,start,receipt){
      const portalJob=!!(data?.ok && !data.role && (data.filesOnly || data.autoSend && !data.trialOnly) &&
        globalThis.GW_SPEED_RECEIPT?.portalInfo?.(document.querySelector('.ContentEditor'),previous.docNo));
      const managerSign=data?.autoSend && ['WaitAuditArea','SubPreFlowArea'].includes(data.role);
      const interrupted=()=>document.hidden && !portalJob && !managerSign?'hidden':!matches(previous,identity())?'changed':!idle()?'interrupted':'';
      const within=()=>fresh(data.startedAt);
      let coverStart;
      const state=()=>{
        // 主管原函重畫時抬頭及本文可能一起換掉。只依目前的文號接續。
        if(managerSign){
          if(!idle())return 'interrupted';
          const current=identity();
          if(!current)return 'covered';
          if(!matches(previous,current))return 'changed';
          return readSignLetter(true)?.ok?'':'covered';
        }
        const reason=interrupted();
        if(coverStart!==undefined && !receipt.unchanged())return 'changed';
        if(reason==='changed' && receipt.masked()){
          coverStart??=Date.now();
          return 'covered';
        }
        return reason;
      };
      receipt.stop=state();
      if(receipt.stop && receipt.stop!=='covered')return;
      receipt.stop='invalid';
      if(data && Object.hasOwn(data,'trialOnly') && !approvedResume(data))return;
      if (data && Object.hasOwn(data,'filesOnly')) {
        launch=null;
        show(true);
        if (data.filesOnly!==true || data.ok!==true || data.nonce!==probeToken || data.docNo!==previous.docNo ||
            !fresh(data.startedAt) || typeof data.due!=='string' ||
            !/^(?:待核對|\d{2,4}([/-])\d\d?\1\d\d?(?: \d\d:\d\d(?::\d\d)?)?)$/.test(data.due) ||
            Object.keys(data).length!==6) {
          say('檔案工作已失效或文號不符，未要求匯出及下載。',true);
          return;
        }
        filesCase=data.docNo;
        if (!readNow({...previous,portalJob,startedAt:data.startedAt,due:data.due})) return;
        const task=job;
        if (task?.filesOnly && live(task)) {
          await removeFiles?.requestAll?.(()=>!touched && job===task && task.filesOnly);
        }
        return;
      }
      if(data && (Object.hasOwn(data,'role') || Object.hasOwn(data,'reviewAction')) && !approvedReview(data))return;
      if(data && Object.hasOwn(data,'newReviewWindow') &&
         (data.newReviewWindow!==true || data.autoSend!==true || data.trialOnly))return;
      // 直接進入公務雲的設定視窗，由本人操作外會、改流程或關閉。這裡不啟動簽辦。
      if(data?.openTool && data.ok && data.nonce===probeToken && data.docNo===previous.docNo){
        while(within() && !state()){
          const button=flow.button(document,data.openTool,data.openTool);
          if(button){launch=null;button.click();receipt.opened=true;return;}
          await new Promise(resolve=>setTimeout(resolve,150));
        }
        return;
      }
      // 只有簽辦、受會才等可編輯頁及承辦欄，並重查同案與時效。
      const editable=()=>previous.page.matches('body.editor-normal:not(.editor-read-doc)') &&
        document.querySelector('#flow-opinion-input');
      // SPEED 會先建空白意見框，稍後才顯示工具列、載入已存意見及其歷程。
      // 等到本次所需原生控制項可用才讀取快照，不重點範本、不延長送件時效。
      let emptyAt, waitReason, requestedHandling=false;
      const replaceReview=managerSign || data?.reviewAction==='陳核';
      const controlsReady=()=>{
        receipt.stop='field';
        waitReason='個人意見欄尚未就緒';
        if(!editable())return false;
        const saved=opinion.existing?.(document);
        const blank=!saved && opinion.inspect(document).ok;
        // 遮罩、重繪或欄位未齊時，不能把無法讀取當成空白稿。
        if(!saved && !blank){emptyAt=undefined;return false;}
        if(!data.autoSend)return true;
        if(data.reviewAction){
          receipt.stop='entry';
          waitReason='找不到唯一可用的「'+data.reviewAction+'」按鈕';
          if(saved && !replaceReview)return true;
          if(!flow.button(document,data.reviewAction,data.reviewAction)){emptyAt=undefined;return false;}
          emptyAt??=Date.now();
          return Date.now()-emptyAt>=300;
        }
        const targets=data.override||data.template?.coUnits||[];
        receipt.stop='entry';
        waitReason='找不到可用的'+(targets.length?'會辦':'陳核')+'入口';
        if(!flow.button(document,targets.length?'會辦':'陳核'))return false;
        if(data.resumeOnly && blank && !data.returned){
          // 只對已可編輯且持續空白的欄位提早回報無稿，不套用其他範本。
          emptyAt??=Date.now();
          return Date.now()-emptyAt>=4500;
        }
        emptyAt=undefined;
        // 只在會畢且個人意見空白時讀原擬辦，不等簽核歷程或附件表格。
        if(data.returned && blank){
          if(!requestedHandling){
            const tag=[...document.querySelectorAll('.aside-mod.comment-list.active .comment-filter > .tag.comment-type-2')]
              .find(n=>n.textContent.trim()==='承辦');
            if(tag && !tag.matches('.selected,.active,.on,[aria-selected=true],[aria-pressed=true]')){
              requestedHandling=true;
              tag.click();
              return false;
            }
          }
          receipt.stop='returned';
          waitReason='未讀到會畢案原擬辦';
          return !!globalThis.GW_SPEED_RECEIPT?.returned(document,previous.docNo,true,opinion.inspect(document),
            code=>{receipt.stop=code;});
        }
        return true;
      };
      // 已開啟的同案可以帶有舊稿。選範本之後才輸入的內容優先，包括背景尚未領案的時段。
      if(personalEdit?.at>=(data?.clickedAt??data?.startedAt) ||
         ((edited || job?.filled || job?.savedHere) && ((data?.role && !managerSign) || data?.resumeOnly))) {
        receipt.stop='interrupted';
        show(true);say('個人意見已修改，保留原稿，未送出。',true);
        return;
      }
      let ready=false,readyAfterCover=false;
      const incoming=document.querySelector('.ContentEditor');
      if(incoming && data?.ok && data.autoSend===true && !data.trialOnly && !data.role &&
         data.nonce===probeToken && data.docNo===previous.docNo && fresh(data.startedAt) &&
         (data.resumeOnly?approvedResume(data):approvedTemplate(data)) && editable() && !state() &&
         globalThis.GW_SPEED_RECEIPT?.portalInfo?.(incoming,data.docNo)){
        const safe=()=>idle() && !otherEdits && fresh(data.startedAt);
        const result=await globalThis.GW_NTPC_FILES?.attachPortal?.(document,data.docNo,incoming,safe,
          message=>{show(true);say(message);});
        if(result!==true){
          receipt.stop=result||'portal';
          show(true);say(globalThis.GW_EDITION.signStop(receipt.stop)+'。未送出。',true);
          return;
        }
      }
      while (data?.ok && within()) {
        const reason=state();
        if(reason){
          receipt.stop=reason;
          if(reason!=='covered')return;
          readyAfterCover=false;
          emptyAt=undefined;
        }else if(coverStart!==undefined && !readyAfterCover){
          readyAfterCover=true;
        }else if(controlsReady()){ready=true;break;}
        else if(data.autoSend && !job && Date.now()-start>=650 && waitReason!==receipt.waiting){
          receipt.waiting=waitReason;
          show(true);
          say('正在核對本案。'+waitReason+'，等待 SPEED 載入中。');
        }
        await new Promise(r=>setTimeout(r,150));
      }
      const reason=state();
      if(reason){receipt.stop=reason;return;}
      receipt.waiting=null;
      launch=null;
      const review=data && Object.hasOwn(data,'role');
      const resumeOnly=data && Object.hasOwn(data,'resumeOnly');
      const permitted=resumeOnly ? approvedResume(data) : review
        ? approvedReview(data)
        : approvedTemplate(data);
      if (!data?.ok || data.nonce!==probeToken || data.docNo!==previous.docNo ||
          !fresh(data.startedAt) || !permitted || !editable() || filesCase===previous.docNo) {
        if(!permitted || !fresh(data?.startedAt) || filesCase===previous.docNo)receipt.stop='invalid';
        show(true);
        say('清單工作已失效、案號不符或範本已變更。未自動填入或傳送。',true);
        return;
      }
      if(!ready){
        show(true);
        say(data.reviewAction?(data.role==='InArea'?'內會':'主管')+waitReason+'，未填入或送出。':data.returned?'會畢案'+(waitReason||'未完成核對')+'，未填入或送出。':
          '未等到可用的簽辦欄位或按鈕。請查看系統提示，未自動填入、存檔或送出。',true);
        return;
      }
      dispatch?.begin?.(data.docNo);
      if (review) reviewCase={docNo:data.docNo,role:data.role};
      if(gmailPanel?.visible() && gmailPanel.completed?.())gmailPanel.destroy();
      show(true);
      const fixedText=review || resumeOnly || !/[{}｛｝]/.test(data.template.text);
      receipt.stop='letter';
      if (!readNow({...previous,portalJob,managerSign,startedAt:data.startedAt,due:data.due,fixedText,returned:resumeOnly && data.returned})) return;
      const task=job;
      if (!task || task.docNo!==data.docNo || !live(task)) return;
      receipt.task=task;
      receipt.stop='draft';
      if (review) {
        task.reviewAction=data.reviewAction;
        // 明選的主管陳核、決行、會辦與內會陳核，只替換個人意見。
        if(replaceReview && task.existing){
          const next=task.existing.forReplacement();
          if(!next?.ok)return;
          task.snapshot=next;
          task.existing=null;
        }
        selectTemplate(-1);
        draft.value=data.text;
        co.value='';
        updateDraft();
        if (fill.disabled) {
          say('無法核對空白個人意見。原有意見不變，未存檔或傳送。',true);
          return;
        }
        const approved=()=>approvedReview(data) && task.review===data.role && !task.configChanged &&
          !co.value && draft.value.trim()===data.text.trim() && !task.existing;
        if(data.autoSend && !approved())return;
        ticket=Object.freeze({job:task,autoSend:data.autoSend,
          ...(data.autoSend?{reviewAction:data.reviewAction,override:data.override,newReviewWindow:data.newReviewWindow,approved,onSent:receipt.onSent}:{})});
        await applyDraft(ticket,data.autoSend,data.autoSend);
        return;
      }
      // 只接續原稿。清單不提供意見文字，也不能在空白案件降級成套用建議範本。
      if (resumeOnly) {
        if (!task.existing || task.review || task.filesOnly) {
          say('找不到可沿用的已存擬辦，未填入或送出。',true);
          return;
        }
        setDestinations({coUnits:data.override || []});
        updateDraft();
        const approved=()=>!task.configChanged && approvedResume(data) && task.chosen===-1 &&
          list.selectedIndex===0 && task.existing?.text===draft.value.trim() &&
          samePeople(destination()?.targets,data.override || []);
        if (!approved() || send.disabled || !task.existing.matches()) {
          say('無法核對已存擬辦或會辦對象，保留原稿，未送出。',true);
          return;
        }
        ticket=Object.freeze({job:task,autoSend:true,approved,resumeOnly:true,trialOnly:data.trialOnly===true,newReviewWindow:data.newReviewWindow,onSent:receipt.onSent});
        await applyDraft(ticket,true,true);
        return;
      }
      const index=Math.min(data.index,task.templates.length);
      task.templates[index]=data.template;
      if(!list.options[index+1])list.add(new Option(data.template.label,String(index)));
      else list.options[index+1].textContent=data.template.label;
      selectTemplate(index,true);
      if (Object.hasOwn(data,'override')) {
        setDestinations({coUnits:data.override});
        updateDraft();
      }
      const approved = () => !task.configChanged && approvedTemplate(data) &&
        task.chosen===index && list.selectedIndex===index+1 &&
        samePeople(destination()?.targets,data.override || data.template.coUnits);
      const action=data.autoSend?send:fill;
      if (!approved() || action.disabled) {
        say('自動簽辦暫停。請檢查原函、待填資料、會辦對象及可用欄位。',true);
        return;
      }
      ticket=Object.freeze({job:task,autoSend:data.autoSend,approved,newReviewWindow:data.newReviewWindow,onSent:receipt.onSent});
      await applyDraft(ticket,data.autoSend,data.autoSend);
    }
    // 僅回報本頁既有的工作旗標，不讀取意見、憑證或公文內容。
    globalThis.GW_NTPC_EDITOR_UPDATE_REASON=()=>{
      if(writing || launch || ticket)return 'SPEED 正在接手或傳送公文，請等本次工作完成。';
      if((notify?.visible() && !notify.completed?.()) || (gmailPanel?.visible() && !gmailPanel.completed?.()))
        return 'SPEED 有開啟中的轉寄草稿，請先完成或收起草稿。';
      if(job?.dirty || otherEdits || (edited || job?.filled) && !job?.savedHere && document.querySelector('#flow-opinion-input')?.textContent.trim())
        return 'SPEED 原函有編輯紀錄，請保留未存內容，完成編輯後關閉該原函。';
      return '';
    };
    for (const type of ['pointerdown','keydown','beforeinput','input','change','drop']) {
      document.addEventListener(type,e=>{
        if(!e.isTrusted)return;
        touched=true;
        interactions++;
        if(['beforeinput','input','change','drop'].includes(type) && e.target!==host){
          edited=true;
          if(e.target?.closest?.('#flow-opinion-input')) personalEdit={at:Date.now()};
          else otherEdits=true;
        }
      },true);
    }
    runtime.onMessage.addListener((msg, sender, reply) => {
      if(msg?.type==='GWL_RELEASE_EDITOR'){
        const t=temporary;
        if(!runtime.id || sender?.id!==runtime.id || sender.tab ||
           sender.url!=='chrome-extension://'+runtime.id+'/background.js' || !t ||
           Object.keys(msg).length!==4 || t.docNo!==msg.docNo || t.nonce!==msg.nonce || t.kind!==msg.kind){
          reply({ok:false});return false;
        }
        temporary=null;
        const ok=!!t.valid();
        reply({ok});
        if(ok && t.valid())window.close();
        return false;
      }
      if (msg?.type==='GWL_PROBE') {
        const reloaded=Object.hasOwn(msg,'reloadAt');
        const reuse=Object.hasOwn(msg,'targetId');
        const reviewRole=['WaitAuditArea','SubPreFlowArea'].includes(msg.reviewRole) ? msg.reviewRole : undefined;
        const candidate=reviewRole && probe ? {...probe,reviewRole} : probe;
        const bound=reuse && !reloaded && uuid(msg.targetId) && probe?.targetId===msg.targetId &&
          probe.nonce===msg.nonce && fresh(probe.checked) && reusableSignPage(candidate) ? candidate : null;
        // 既有視窗只有真正換成操作後建立的文件才可領取。切回原頁、快取還原都不接手。
        const recent=!reloaded || fresh(msg.reloadAt);
        const ok=recent && !!runtime.id && sender?.id===runtime.id && !sender.tab &&
          (!sender.url || sender.url==='chrome-extension://'+runtime.id+'/background.js') &&
          uuid(msg.nonce) && Object.keys(msg).length===2+Number(!!reviewRole)+Number(reloaded||reuse) &&
          (reuse ? !!bound : !touched && !job && !notify?.visible() && !gmailPanel?.visible()) && !writing && !launch && active;
        reply({ok});
        if(ok) {
          if(reuse)probe=null;
          lastStop=null;
          launch=msg.nonce;
          const token=launch;
          claim(token,bound,reviewRole).catch(()=>{if(launch===token)ticket=null;}).finally(()=>{
            if(launch===token)launch=null;
          });
        }
        return false;
      }
      if (msg?.type === 'GWS_CHECK' && dispatch) return dispatch.receive(msg,sender,reply);
      if (!['NTPC_NOTICE_CARD','NTPC_NOTICE_PROGRESS','NTPC_NOTICE_END','NTPC_IDENTIFY','NTPC_SHOW','NTPC_SHOW_MAIL','NTPC_GMAIL_READY','NTPC_SHOW_GMAIL','NTPC_DECISION_TEXT','NTPC_NOTICE_TEXT','NTPC_NOTICE_FILES','NTPC_NOTICE_COPY','NTPC_EXPORT'].includes(msg?.type)) return false;
      try {
        const result=preview(msg,sender);
        if(msg.type==='NTPC_NOTICE_CARD'||msg.type==='NTPC_SHOW_MAIL'||msg.type==='NTPC_GMAIL_READY'||msg.type==='NTPC_SHOW_GMAIL'||msg.type==='NTPC_EXPORT'||msg.type==='NTPC_NOTICE_TEXT'||msg.type==='NTPC_NOTICE_FILES'||msg.type==='NTPC_NOTICE_COPY'){Promise.resolve(result).then(reply,()=>reply({ok:false}));return true;}
        reply(result);
      }
      catch { reply({ ok:false, message:'編輯器狀態無法核對，已停止。' }); }
      return false;
    });
    function sync() {
      checkTimer = null;
      if (!active) return;
      if (!host.isConnected && document.body && speedPage()) document.body.append(host);
      if (partial && (!matches(partial, identity()) || reader.read(document).subject !== partial.subject)) {
        invalidate('案件或原函已變更，請重新核對。');
      }
      if (!job || writing) return;
      // 同案郵件獨立進行，原函重畫不銷毀正在編寫的草稿。簽辦仍使用自己的工作識別。
      if(notify?.visible() && job.docNo===identity()?.docNo)return;
      if(job.spent && job.maskedStop?.())return;
      if (!stillSame(job)) { invalidate('案件、原函或連線已變更，請重新核對。'); return; }
      if (job.spent || job.expired || job.filesOnly) return;
      if(job.filled || job.savedHere){
        const record=job.filled||job.existing;
        if(!record?.matches(true)){
          job.filled=job.existing=null;
          job.savedHere=false;
          job.reason='原頁意見已變更，請核對後重讀本案。';
          updateDraft();
        }
        return;
      }
      const next = opinion.inspect(document);
      if (job.snapshot?.ok && (!next.ok || next.field !== job.snapshot.field || next.unit !== job.snapshot.unit)) {
        job.snapshot = null;
        job.reason = next.message || '意見欄已變更，請重新讀取本案。';
        updateDraft();
      } else if (!job.snapshot?.ok && next.ok) {
        // 先前隱藏的意見欄開啟時允許繼續同案。已經失效的核對不自動續期。
        if (job.snapshot) {
          job.snapshot = next;
          job.reason = '';
        } else job.reason = '請按「重讀本案」重新核對意見欄。';
        updateDraft();
      }
    }
    const observer = new MutationObserver(() => {
      if (!checkTimer) checkTimer = setTimeout(sync, 100);
    });
    function start() {
      active = true;
      sync();
      observer.observe(document.documentElement, { subtree:true, childList:true, characterData:true,
        attributes:true, attributeFilter:['class','style','aria-hidden','aria-disabled','contenteditable','hidden','id','aria-busy','inert'] });
    }
    window.addEventListener('pagehide', () => {
      active = false;
      temporary=null;
      interactions++;
      launch=ticket=null;
      touched=true;
      observer.disconnect();
      clear();
      show(false);
      probe = null;
    });
    window.addEventListener('pageshow', start);
    window.addEventListener('gw-config-changed', () => {
      if (launch || ticket || writing) return;
      if (job) job.configChanged=true;
      if (job && !writing) {
        job.filled=job.existing=null;
        job.savedHere=false;
        job.snapshot = job.templatePrior = null;
        job.reason = '設定已更新，請重讀本案。';
        updateDraft();
      }
    });
    start();
  }

  function mount() {
    if (!host.isConnected) document.body.appendChild(host);
    syncMode();
    if (!modeObs && document.body) {
      let obsTimer = 0;
      modeObs = new MutationObserver(() => {
        if (obsTimer) return;
        obsTimer = setTimeout(() => { obsTimer = 0; syncMode(); }, 120);
      });
      modeObs.observe(document.body, { childList: true, subtree: true });
    }
    tryPending();
  }
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
})();
