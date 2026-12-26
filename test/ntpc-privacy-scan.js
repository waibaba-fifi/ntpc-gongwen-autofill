'use strict';

// 在副本執行 node test/ntpc-privacy-scan.js。離線、唯讀，永遠不印命中內容或原始錯誤。
// 0＝無新增警示，1＝新增命中或需排除，2＝未能完成盤點。--strict 同時攔截沿用的命中及待看圖檔。
// 原版是本機 Git 最初匯入的版本。相同檔名的原有行只分類，不因來自原版就視為安全。
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const git = (...args) => execFileSync('git', args, {
  cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024,
});
const names = (...args) => git(...args).toString('utf8').split('\0').filter(Boolean);
const decode = bytes => new TextDecoder('utf-8', { fatal: true }).decode(bytes);
const lines = text => text.split(/\r\n?|\n/);
const reservedEmail = /@(?:[a-z0-9-]+\.)*(?:example\.(?:org|net|com)|invalid|test|example)$/i;
const family = '[陳林黃張李王吳劉蔡楊許鄭謝郭洪邱曾廖賴徐周葉蘇莊呂江何蕭羅高潘簡朱鍾彭游詹胡施沈余趙盧梁顏柯孫魏翁戴范方宋鄧杜傅侯曹薛丁卓阮馬董唐温溫藍連白石汪田邵易顧姚邢馮程龔賈段尹夏湯嚴雷秦金康毛龍龐麥歐鄒俞駱韓孟袁涂柳]';
const person = family + '[一-鿿]{1,2}';
const role = '(?:承辦人?|聯絡人|姓名|代理人|簽核人|收件人|教師|處室主管|組長|主任|校長|組員|幹事|秘書|申請人|發文者)';
const likelyName = new RegExp(role + '[：: －—\\-「」"\\x27]*' + person + '(?![一-鿿])|' +
  person + '(?:老師|主任|組長|校長|同學|先生|小姐|教授|教師)|(?<![一-鿿])' +
  family + '[一-鿿]{2}(?![一-鿿])');

// 每類每行記一次。個資類規則刻意保留部分偽陽性，供人工逐一覆核。
function classify(s) {
  const issues = [];
  // 僅略過中文句末提示，以及保留測試網域中明示為虛構的單一查詢參數，仍檢查其餘字串。
  const secrets = s.replace(/^\s*const\s+secret\s*=\s*["'][一-鿿,]+。["'];\s*$/i, '')
    .replace(/https?:\/\/(?:[\w-]+\.)*example\.(?:com|net|org)(?:\/[\w./-]*)?\?(?:token|key)=(?:sample|example|test|demo|fake|dummy)(?=["'&\s#]|$)/ig, '');
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:gh[pousr]_[\w-]{20,}|github_pat_[\w-]{30,}|glpat-[\w-]{18,}|AIza[\w-]{35}|ya29\.[\w.-]{16,}|xox[baprs]-[\w-]{10,}|(?:AKIA|ASIA)[A-Z0-9]{16}|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,})\b/.test(s) ||
      /\bBearer\s+[A-Za-z0-9+._~/-]{8,}|https?:\/\/[^/\s:@]+:[^/\s@]+@|hooks\.slack\.com\/services\/[\w/-]{12,}/i.test(s) ||
      /(?:Authorization|Cookie|Set-Cookie)\s*:\s*(?:Basic\s+[\w+/=]{10,}|[\w.]+=[\w%./+=-]{6,})/i.test(s) ||
      /(?:^|[\s;])(?:[A-Z0-9_]+_)?(?:PASS(?:WORD|CODE|WD)|PIN|SECRET|API[_-]?KEY|(?:ACCESS[_-]?|REFRESH[_-]?)?TOKEN|CLIENT[_-]?SECRET)[\t ]*=[\t ]*[\w./+=-]{8,}(?=$|[\s;#])/.test(s) ||
      /[?&](?:code|state|session[_-]?key|authtoken|id_token|security_token|access[_-]?key|jwt|nonce|sso|credential)=[\w+/.=-]{8,}/i.test(s) ||
      /(?:\b(?:pass(?:word|code|wd)|pin|secret|api[_-]?key|(?:access[_-]?|refresh[_-]?)?token|client[_-]?secret)|密碼|授權碼)["']?\s*[:=：]\s*(?:["'][^"'\s$<>{}]{4,}["']|\d{4,}\b)/i.test(secrets) ||
      /[?&](?:auth|(?:access[_-]?|refresh[_-]?)?token|ticket|secret|session(?:id)?|sid|signature|api[_-]?key|key|sig|password|pin|x-goog-signature|x-amz-signature)=[^'"&$#\s<>{}]+/i.test(secrets)) {
    issues.push('權杖或憑證');
  }
  if (/(?<![A-Z0-9])[A-Z][1289]\d{8}(?![A-Z0-9])/i.test(s) ||
      /[一-鿿]{1,4}[縣市][一-鿿]{1,5}[區鄉鎮市][一-鿿\d]{1,12}[路街][一-鿿\d -]{1,14}號/.test(s)) issues.push('證號或地址');
  if (/(?<![\w])(?:\+?886[- ]?|0)(?:9\d{2}[- ]?\d{3}[- ]?\d{3}|[2-8]\d?[- ]?\d{3,4}[- ]?\d{4})(?!\d)|\(0[2-8]\d?\)\s*\d{3,4}[- ]?\d{4}/.test(s)) issues.push('電話');
  if ((s.match(/[\w.%+-]+@[\w.-]+\.[a-z]{2,}\b/ig) || []).some(v => !reservedEmail.test(v))) issues.push('電子郵件');
  if (likelyName.test(s.replace(/陳核|連結/g, ' '))) issues.push('疑似姓名');
  if (/(?<!\d)(?!115990000\d)(?:0[89]\d|1[0-3]\d)\d{7}(?!\d)|(?:字第|文號[：: ]*)\s*(?!115990000\d)\d{8,12}(?!\d)/.test(s)) issues.push('疑似舊文號');
  if (/(?:^|[\s"'(])(?:\.{0,2}\/)?(?:samples?|private)[\\/][^\s"']+|file:\/\/\/|(?<![\w/])[a-z]:[\\/]{1,2}[\w.一-鿿]{2,}|(?<![\w/])\/(?:users|home)\/[\w.一-鿿]+|\\\\[\w.-]+\\(?:users|share|public)\\/i.test(s)) issues.push('樣本或本機路徑');
  return issues;
}

const vendor = new Set(['extension/vendor/pdf.min.js', 'extension/vendor/pdf.worker.min.js']);
const licenses = new Set(['LICENSE', 'extension/vendor/pdfjs-LICENSE.txt']);
const sensitiveFile = /(?:^|\/)(?:\.env(?:\..*)?|\.npmrc|\.netrc|(?:private|samples?|credentials?|secrets?|\.ssh)(?:\/|\.|$))|\.(?:pem|pfx|p12|jks|key|cer|crt|kdbx|har|log|pdf|docx?|xlsx?|odt|ods|zip|7z|rar|eml|msg|sqlite|db)$/i;
const allowedPath = /^[a-z0-9._/-]{1,140}$/i;
function display(file, index) {
  if (!allowedPath.test(file) || /[\w-]{40,}|\d{7,}/.test(file) || sensitiveFile.test(file) ||
      classify(file).length) return '[檔名已遮蔽 #' + index + ']';
  return file;
}

// PNG 只查容器與額外資訊，像素一律另列人工檢查，沒有 OCR 或上傳圖像。
function hasPngMetadata(data) {
  if (data.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return true;
  for (let offset = 8; offset + 12 <= data.length;) {
    const type = data.toString('ascii', offset + 4, offset + 8);
    offset += data.readUInt32BE(offset) + 12;
    if (type === 'IEND') return offset !== data.length;
    if (!/^(?:IHDR|PLTE|IDAT|sRGB|gAMA|cHRM|pHYs|tRNS|bKGD|sBIT)$/.test(type)) return true;
  }
  return true;
}

function main() {
  const first = git('rev-list', '--max-parents=0', 'HEAD').toString().trim();
  if (!/^[a-f0-9]{40,64}$/.test(first) || git('rev-parse', '--show-prefix').toString().trim()) throw Error();
  const origin = new Set(names('ls-tree', '--name-only', '-rz', first));
  const tracked = new Set(names('ls-files', '--cached', '-z'));
  const files = [...new Set([...tracked, ...names('ls-files', '--others', '--exclude-standard', '-z')])].sort();
  const ignoredInPackage = names('ls-files', '--others', '--ignored', '--exclude-standard', '-z', '--', 'extension');
  const counts = { 文字: 0, 圖像: 0, 授權: 0, 第三方: 0, 未讀: 0, 排除: 0, 新增: 0, 沿用: 0 };
  const groups = new Map();
  function report(kind, rule, file, line) {
    const label = kind + '／' + rule;
    if (!groups.has(label)) groups.set(label, new Map());
    const group = groups.get(label);
    if (!group.has(file)) group.set(file, []);
    if (line) group.get(file).push(line);
    counts[kind]++;
  }
  files.forEach((file, idx) => {
    const label = display(file, idx + 1);
    try {
      const parts = file.split('/');
      if (parts.some(p => !p || p === '.' || p === '..' || /[\\:\0]/.test(p))) throw Error();
      let location = root;
      for (const part of parts) {
        location = path.join(location, part);
        if (fs.lstatSync(location).isSymbolicLink()) throw Error();
      }
      if (!fs.statSync(location).isFile()) throw Error();
      if (sensitiveFile.test(file)) return report('排除', '敏感檔案，請移出分享範圍', label);
      if (label.startsWith('[')) report('排除', '檔名請人工核對', label);
      const data = fs.readFileSync(location);
      const baseline = origin.has(file) ? git('cat-file', 'blob', first + ':' + file) : null;
      if (/\.png$/i.test(file)) {
        report('圖像', '人工查看畫面', label);
        if (hasPngMetadata(data)) report('排除', '圖像含額外區塊或格式異常', label);
        return;
      }
      if (data.includes(0)) throw Error();
      const text = decode(data);
      const old = baseline && !baseline.includes(0) ? decode(baseline) : '';
      const unchanged = !!baseline && text.replace(/\r\n/g, '\n') === old.replace(/\r\n/g, '\n');
      if ((licenses.has(file) || vendor.has(file)) && unchanged) {
        if (licenses.has(file)) report('授權', '保留原始標示', label);
        else report('第三方', 'PDF.js 僅比對原版，未套用內容規則', label);
        return;
      }
      if (licenses.has(file) || vendor.has(file)) report('排除', '原始授權或第三方檔案變動，核對來源', label);
      counts.文字++;
      const available = new Map();
      if (baseline && !unchanged) for (const line of lines(old)) available.set(line, (available.get(line) || 0) + 1);
      lines(text).forEach((line, i) => {
        const n = available.get(line) || 0;
        if (n) available.set(line, n - 1);
        for (const issue of classify(line.normalize('NFKC'))) report(unchanged || n ? '沿用' : '新增', issue, label, i + 1);
      });
    } catch {
      report('未讀', '檔案缺失、非文字、連結或讀取失敗', label);
    }
  });
  console.log('本機分享盤點　受版控 %d　新增 %d　合計 %d　文字 %d　圖像 %d　原始授權 %d　第三方原碼 %d',
    tracked.size, files.length - tracked.size, files.length, counts.文字, counts.圖像, counts.授權, counts.第三方);
  console.log('未涵蓋 Git 歷史、忽略的本機資料及未輸出的壓縮包。打包前請另核對實際檔案清單。');
  console.log('extension/ 下忽略但可能誤包的檔案 %d，請勿直接封裝此類檔案。', ignoredInPackage.length);
  for (const [group, list] of [...groups].sort(([a], [b]) => a.localeCompare(b, 'zh-Hant'))) {
    console.log('%s　%d 檔', group, list.size);
    for (const [file, numbers] of list) console.log('  %s', file + (numbers.length ? ':' + numbers.join(',') : ''));
  }
  console.log('待核對項目按規則與行計數　新增 %d　沿用 %d　排除 %d　未讀 %d',
    counts.新增, counts.沿用, counts.排除, counts.未讀);
  console.log('分享前請核對舊樣本、姓名及聯絡欄位，改用虛構資料。移除敏感路徑和權杖，若曾外洩請撤銷。規則無法證明已完全匿名。');
  const strict = process.argv.includes('--strict');
  if (counts.未讀) process.exitCode = 2;
  else if (counts.新增 || counts.排除 || ignoredInPackage.length || (strict && (counts.沿用 || counts.圖像))) process.exitCode = 1;
}

try { main(); } catch {
  console.error('無法完成盤點，請確認 Git 可用且位於有唯一初始版本的專案副本。');
  process.exitCode = 2;
}
