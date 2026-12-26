// 離線測試共用的虛構承辦清單。
'use strict';
function page(role='HdlArea') {
  const manager=role==='SubPreFlowArea'||role==='WaitAuditArea';
  const title={HdlArea:'承辦',InArea:'內會',SubPreFlowArea:'會辦陳核',WaitAuditArea:'待審核'}[role];
  const labels = ['序號', '選取', '類別', '紙/線', '公文文號', '主旨', '限辦日期', '收創日期', '狀態', '承辦單位'];
  const fields = ['1', '', '', '', '<div id="demo_CNO_CODE"><a>1159900001</a></div>', '虛構內部主旨', '116/01/02'];
  if(manager){
    labels.splice(3,0,'速'); labels.splice(5,0,'狀態'); labels.splice(9,3,'承辦單位','','承辦人員','上一流程送出時間','收創日期','狀態');
    labels[19]='決行日期';
    fields.splice(3,0,''); fields.splice(5,0,'');
  }
  function cells(header) {
    return Array.from({length:manager?59:70}, (_,i) => {
      const tag = header || !i ? 'th' : 'td';
      return '<' + tag + '>' + ((header ? labels : fields)[i] || '') + '</' + tag + '>';
    }).join('');
  }
  return '<div id="tblHead"><input id="ctl00_MainPlace_bbtnHead'+role+'" class="glossyButtonHover" value="'+title+'(1)"></div>' +
    '<table id="G_ctl00xMainPlacexugPARAMETER"><thead><tr>' + cells(true) + '</tr></thead><tbody><tr>' +
    cells(false) + '</tr></tbody></table>';
}
module.exports = { page };
