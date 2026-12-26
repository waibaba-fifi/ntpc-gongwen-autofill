// node test/ntpc-stage7-controls.js — 僅驗證模擬訊號，不載入擴充功能或註冊到任何網頁。
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const unknown = '無法判定';

// data-demo-* 只存在於本檔。真實憑證框的識別方式及訊號可靠性仍待確認。
function oneCheck(doc, job) {
  let used = false;
  return () => {
    if (used) return unknown;
    used = true;
    const age = Date.now() - job.startedAt;
    if (job.byUser !== true || !Number.isSafeInteger(age) || age < 0 || age >= 180000) return unknown;
    const dialogs = doc.querySelectorAll('[role=dialog]');
    const fields = doc.querySelectorAll('input[type=password]');
    if (dialogs.length !== 1 || fields.length !== 1) return unknown;
    const dialog = dialogs[0], field = fields[0];
    if (!dialog.hasAttribute('data-demo-certificate') || dialog.dataset.demoCase !== job.number ||
        !dialog.contains(field) || field.closest('[hidden],[inert],[aria-hidden=true]') ||
        !field.required || !field.willValidate) return unknown;
    const missing = field.validity?.valueMissing;
    return missing === true ? '未填' : missing === false ? '已填' : unknown;
  };
}

const number = '1159900001';
const cases = [
  ['空白', null, '未填'],
  ['已填', state => { state.filled = true; }, '已填'],
  ['找不到欄位', ({ field }) => field.remove()],
  ['重複欄位', ({ field }) => field.after(field.cloneNode())],
  ['重複對話框', ({ dialog }) => dialog.after(dialog.cloneNode())],
  ['非憑證框', ({ dialog }) => dialog.removeAttribute('data-demo-certificate')],
  ['非必填', ({ field }) => { field.required = false; }],
  ['無法驗證', ({ field }) => { field.disabled = true; }],
  ['非本人啟動', ({ job }) => { job.byUser = false; }],
  ['異案', ({ job }) => { job.number = String(Number(number) + 1); }],
  ['三分鐘到期', ({ job }) => { job.startedAt -= 180000; }],
  ['時間倒退', ({ job }) => { job.startedAt += 60000; }],
];

for (const [name, change, expected = unknown] of cases) {
  test('離線憑證欄位訊號：' + name, t => {
    const { window: w } = new JSDOM(`<div role="dialog" data-demo-certificate data-demo-case="${number}">
      <form><input type="password" required><button>確認</button></form></div>`);
    t.after(() => w.close());
    const doc = w.document;
    const state = {
      job: { byUser: true, number, startedAt: Date.now() },
      dialog: doc.querySelector('[role=dialog]'), field: doc.querySelector('input'),
    };
    const forbidden = () => assert.fail('不得讀寫欄位、代按、提交或傳出任何內容');
    w.HTMLElement.prototype.click = w.HTMLFormElement.prototype.submit =
      w.HTMLFormElement.prototype.requestSubmit = w.postMessage = forbidden;
    const proto = w.HTMLInputElement.prototype;
    Object.defineProperty(proto, 'value', { get: forbidden, set: forbidden });
    const validity = Object.getOwnPropertyDescriptor(proto, 'validity').get;
    let checks = 0;
    Object.defineProperty(proto, 'validity', { get() {
      checks++;
      // 空欄使用 jsdom 內建必填檢查，已填僅模擬布林訊號，不建立任何憑證字串。
      return state.filled ? { valueMissing: false } : validity.call(this);
    } });
    change?.(state);
    const check = oneCheck(doc, state.job);
    assert.equal(check(), expected);
    assert.equal(check(), unknown);
    assert.equal(checks, expected === unknown ? 0 : 1);
  });
}
