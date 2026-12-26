#!/usr/bin/env node
'use strict';

// node scripts/stage-local-update.cjs <candidate-extension-dir> <installed-extension-dir> [--bootstrap]
// Only touches the two unpacked folders. The extension decides when it is safe to reload.
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

const OLD_NAME = '公文自動填入小幫手（新北市中和高中）';
const NAME = '公文自動填入小幫手（新北版）';
const READY = 'update-ready.json';
const MANIFEST = 'manifest.json';
const check = (value, message) => { if (!value) throw new Error(message); };
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const stat = file => fs.lstatSync(file, { throwIfNoEntry: false });

function folder(input, allowMissing) {
  check(input && !input.includes('\0') && !/^(?:[\\/]{2}|[A-Za-z]:[^\\/])/.test(input) &&
    !input.split(/[\\/]/).includes('..'), '請指定本機資料夾的完整路徑，不能包含上層跳轉。');
  const full = path.resolve(input);
  const root = path.parse(full).root;
  check(full !== root && !/^[/\\]{2}/.test(root), '不可使用磁碟根目錄或網路路徑。');
  let current = root;
  for (const part of full.slice(root.length).split(path.sep)) {
    check(!/^(?:\.git|\.codex|User Data|Default|Profile \d+|Guest Profile|System Profile|google-chrome|chromium)$/i.test(part)
      && !/[:. ]$/.test(part) && !part.includes(':'), '不可使用瀏覽器、設定或版本庫資料夾。');
    current = path.join(current, part);
    const item = stat(current);
    check(item ? item.isDirectory() && !item.isSymbolicLink() : allowMissing && current === full,
      '路徑必須是實體資料夾，不能經過連結。');
  }
  return full;
}

function versionNumber(version) {
  check(typeof version === 'string' && /^(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){0,3}$/.test(version),
    'Chrome 版號格式不正確。');
  const parts = version.split('.').map(Number);
  check(parts.some(n => n > 0) && parts.every(n => n < 65536), 'Chrome 版號超出範圍。');
  while (parts.length < 4) parts.push(0);
  return parts.reduce((value, n) => value * 65536n + BigInt(n), 0n);
}

function readManifest(dir) {
  const file = path.join(dir, MANIFEST);
  const item = stat(file);
  check(item?.isFile() && item.nlink === 1 && item.size <= 1024 * 1024, '找不到一般的 manifest.json。');
  const bytes = fs.readFileSync(file);
  const data = JSON.parse(bytes.toString('utf8'));
  check(data.manifest_version === 3 && [NAME,OLD_NAME].includes(data.name), '請指定新北版小幫手資料夾。');
  versionNumber(data.version);
  return { data, bytes };
}

function sorted(items = []) {
  check(Array.isArray(items) && items.every(v => typeof v === 'string'), '權限清單格式不正確。');
  return [...items].sort();
}

function scope(m) {
  const scripts = (m.content_scripts || []).map(({ js, css, ...rules }) =>
    JSON.stringify(Object.fromEntries(Object.keys(rules).sort().map(key =>
      [key, Array.isArray(rules[key]) ? sorted(rules[key]) : rules[key]]))));
  return JSON.stringify([sorted(m.host_permissions), sorted(m.optional_permissions),
    sorted(m.optional_host_permissions), scripts.sort(), m.key, m.update_url, m.externally_connectable,
    m.web_accessible_resources, m.content_security_policy, m.oauth2, m.incognito]);
}

function validateUpgrade(old, next, bootstrap, portal) {
  check(versionNumber(next.version) > versionNumber(old.version), '新版號必須比目前的版號高。');
  let expected=old;
  if(old.name===OLD_NAME && next.name===NAME){
    const legacy='https://www.chshs.ntpc.edu.tw';
    const keep=old.content_scripts.filter(group=>!group.matches.includes(legacy+'/platform/home.php'));
    check(old.version==='1.9.63.114' && next.version==='1.9.63.115' &&
      keep.length===old.content_scripts.length-1 && old.host_permissions.includes(legacy+'/*') &&
      !old.optional_host_permissions, '舊校版轉換限 .114 升 .115。');
    expected={...old,host_permissions:old.host_permissions.filter(p=>p!==legacy+'/*'),
      optional_host_permissions:['https://*.ntpc.edu.tw/*'],content_scripts:keep};
  }else check(next.name===old.name,'不相容的版本。');
  if(portal){
    const rule={matches:['https://doc2-attach.ntpc.gov.tw/ntpc_sodatt/*'],js:['ntpc-portal.js'],run_at:'document_idle',all_frames:false};
    check(!bootstrap && old.version==='1.9.63.73' && next.version==='1.9.63.74' &&
      JSON.stringify(next.content_scripts.at(-1))===JSON.stringify(rule),
      '--ntpc-portal 僅用於已授權的 .73 升 .74 新北附件下載區。');
    expected={...old,content_scripts:[...old.content_scripts,rule]};
  }
  check(scope(expected) === scope(next), '網站權限、注入範圍或身分設定有變，請另外檢查。');
  const same = JSON.stringify(sorted(old.permissions)) === JSON.stringify(sorted(next.permissions));
  if (bootstrap) {
    check(old.version === '1.9.63.66' && next.version === '1.9.63.67' &&
      sorted(old.permissions).join(',') === 'downloads,storage' &&
      sorted(next.permissions).join(',') === 'alarms,downloads,scripting,storage',
    '--bootstrap 僅用於 .66 升 .67 新增 alarms 和 scripting。');
  } else {
    check(same, '擴充功能權限變更，不能直接升版。');
  }
}

function snapshot(src, manifest) {
  const files = new Map();
  const seen = new Set();
  function walk(dir, prefix) {
    for (const name of fs.readdirSync(dir).sort()) {
      const file = path.join(dir, name);
      const entry = stat(file);
      check(entry && !entry.isSymbolicLink(), '套件不可包含連結。');
      if (name.startsWith('.') || (!prefix && name === READY)) continue;
      check(/^[a-z0-9_-][a-z0-9._-]*$/i.test(name) && !name.includes('..') && !name.endsWith('.') &&
        !/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name), '套件內有不安全的檔名。');
      const key = prefix + name;
      check(!seen.has(key.toLowerCase()) && key.toLowerCase() !== READY, '套件名稱重複或保留。');
      seen.add(key.toLowerCase());
      if (entry.isDirectory()) {
        check(!/^(?:default|chromium|google-chrome)$/i.test(name), '不可包含瀏覽器資料。');
        walk(file, key + '/');
      } else {
        check(entry.isFile() && entry.nlink === 1 && !/^native\/.*\.json$/i.test(key) &&
          !/^(?:Preferences|Cookies|History|Bookmarks)$/i.test(name), '不能複製使用者設定或特殊檔案。');
        if (key !== MANIFEST) files.set(key, fs.readFileSync(file));
      }
    }
  }
  walk(src, '');
  files.set(MANIFEST, manifest.bytes); // Commit the manifest after the payload.
  const hashes = Object.fromEntries([...files].map(([key, bytes]) => [key, sha256(bytes)]));
  files.set(READY, Buffer.from(JSON.stringify({ version: manifest.data.version, files: hashes }) + '\n'));
  return files;
}

function writePackage(dest, files) {
  const pending = [];
  const committed = [];
  const tag = '.stage-' + randomUUID();
  try {
    for (const [key, bytes] of files) {
      let dir = dest;
      for (const part of key.split('/').slice(0, -1)) {
        dir = path.join(dir, part);
        const entry = stat(dir);
        if (!entry) fs.mkdirSync(dir);
        else check(entry.isDirectory() && !entry.isSymbolicLink(), '目的地包含連結或非資料夾。');
      }
      const file = path.join(dest, key);
      const previous = stat(file);
      check(!previous || (previous.isFile() && previous.nlink === 1), '目的檔案不能是連結或特殊檔案。');
      const tmp = path.join(dir, tag + '-' + pending.length);
      const old = previous ? fs.readFileSync(file) : null;
      const fd = fs.openSync(tmp, 'wx');
      pending.push({ tmp, file, old });
      try { fs.writeFileSync(fd, bytes); }
      finally { fs.closeSync(fd); }
      check(sha256(fs.readFileSync(tmp)) === sha256(bytes), '暫存檔雜湊不符。');
    }
    // The final rename publishes the marker. Readers never see a partly written JSON file.
    for (const item of pending) {
      fs.renameSync(item.tmp, item.file);
      committed.push(item);
    }
  } catch (error) {
    for (const { tmp, file, old } of committed.reverse()) {
      if (old === null) fs.unlinkSync(file);
      else {
        fs.writeFileSync(tmp, old, { flag: 'wx' });
        fs.renameSync(tmp, file);
      }
    }
    throw error;
  } finally {
    for (const { tmp } of pending) if (stat(tmp)) fs.unlinkSync(tmp);
  }
}

function main(args) {
  const bootstrap = args.includes('--bootstrap');
  const portal = args.includes('--ntpc-portal');
  const dirs = args.filter(arg => arg !== '--bootstrap' && arg !== '--ntpc-portal');
  check(dirs.length === 2 && args.length === (bootstrap || portal ? 3 : 2) && dirs.every(a => !a.startsWith('--')),
    '用法：node scripts/stage-local-update.cjs <候選資料夾> <安裝資料夾> [--bootstrap|--ntpc-portal]');
  const src = folder(dirs[0], false);
  const dest = folder(dirs[1], true);
  const separated = (a, b) => {
    const rel = path.relative(a, b);
    return path.isAbsolute(rel) || rel.startsWith('..' + path.sep);
  };
  check(separated(src, dest) && separated(dest, src), '來源與目的資料夾不能重疊。');
  const candidate = readManifest(src);
  const files = snapshot(src, candidate);
  if (!stat(dest)) fs.mkdirSync(dest);
  // Validate a populated destination before placing even a lock file inside it.
  if (fs.readdirSync(dest).length) readManifest(dest);
  const lock = path.join(dest, '.stage-local-update.lock');
  fs.closeSync(fs.openSync(lock, 'wx'));
  try {
    const present = fs.readdirSync(dest).some(name => name !== path.basename(lock));
    if (present) validateUpgrade(readManifest(dest).data, candidate.data, bootstrap, portal);
    else check(!bootstrap && !portal, '空資料夾首次安裝不使用升級參數。');
    writePackage(dest, files);
    console.log(JSON.stringify({ staged: candidate.data.version, files: files.size - 1 }));
  } finally {
    fs.unlinkSync(lock);
  }
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error.code || error.message);
  process.exitCode = 1;
}
