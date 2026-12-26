// 虛構的本機練習資料。只產生記憶體中的 PDF 位元組，不讀取檔案或連線。
(function () {
  'use strict';
  // 一頁式文字 PDF。使用 Identity-H 與 ToUnicode 對映，不依賴系統字型或繪圖函式庫。
  function demoPdf(kind) {
    const title = '示範校園閱讀研習';
    const lines = kind === 'history' ? ['示範學校簽辦歷程表','示範文號 1159900001',title,'示範流程：收件、簽核、完成'] : kind === 'attachment' ? [title + '實施計畫', '一、目的', '二、實施方式'] : [
      '示範機關 函', '發文日期：中華民國115年12月1日', '發文字號：1159900001',
      '主旨：' + title, '說明：', '一、研習內容', '（一）教學工作坊',
      '１、活動簡章：https://example.org/demo', '二、研習訂於116年6月12日下午2時至4時。',
      '正本：示範收文單位', '副本：示範副本單位',
    ];
    const hex = text => Array.from(text, c => c.charCodeAt(0).toString(16).padStart(4, '0')).join('');
    const chars = [...new Set(lines.join(''))];
    const map = [
      '/CIDInit /ProcSet findresource begin', '12 dict begin', 'begincmap',
      '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
      '/CMapName /Synthetic def', '/CMapType 2 def',
      '1 begincodespacerange', '<0000> <FFFF>', 'endcodespacerange',
    ];
    while (chars.length) {
      const group = chars.splice(0, 100);
      map.push(group.length + ' beginbfchar', ...group.map(ch => '<' + hex(ch) + '> <' + hex(ch) + '>'), 'endbfchar');
    }
    map.push('endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end');
    const stream = entries => {
      const data = entries.join('\n');
      return '<< /Length ' + data.length + ' >>\nstream\n' + data + '\nendstream';
    };
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F0 4 0 R >> >> /Contents 7 0 R >>',
      '<< /Type /Font /Subtype /Type0 /BaseFont /Synthetic /Encoding /Identity-H /DescendantFonts [5 0 R] /ToUnicode 6 0 R >>',
      '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Synthetic /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 1000 /FontDescriptor 8 0 R >>',
      stream(map),
      stream(['BT /F0 12 Tf 72 780 Td 20 TL', ...lines.map(s => '<' + hex(s) + '> Tj T*'), 'ET']),
      '<< /Type /FontDescriptor /FontName /Synthetic /Flags 4 /FontBBox [0 -200 1000 800] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >>',
    ];
    let result = '%PDF-1.7\n';
    const offsets = ['0000000000 65535 f '];
    for (const [i, contents] of objects.entries()) {
      offsets.push(String(result.length).padStart(10, '0') + ' 00000 n ');
      result += (i + 1) + ' 0 obj\n' + contents + '\nendobj\n';
    }
    const xref = result.length;
    result += 'xref\n0 ' + offsets.length + '\n' + offsets.join('\n') + '\n';
    result += 'trailer\n<< /Root 1 0 R /Size ' + offsets.length + ' >>\nstartxref\n' + xref + '\n%%EOF\n';
    return Uint8Array.from(result, c => c.charCodeAt(0));
  }
  globalThis.GW_DEMO_PDF = demoPdf;
})();
