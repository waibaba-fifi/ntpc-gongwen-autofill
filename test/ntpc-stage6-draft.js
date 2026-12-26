// 只建立虛構的 RPage 空白表單，不載入連線或網站資源。
'use strict';
const categories = {
  155: '校園公告', 157: '考試升學', 158: '營隊競賽', 159: '研習進修', 160: '校外宣導',
  161: '新生專區', 142: '榮譽榜', 163: '國際教育', 162: '新北學科競賽',
};
function select(name, size, value) {
  const options = Array.from({ length: size }, (_, i) =>
    '<option' + (i === value ? ' selected' : '') + '>' + String(i).padStart(2, '0') + '</option>');
  return '<select name="' + name + '">' + options.join('') + '</select>';
}

function draftPage(code) {
  const left = Object.entries(categories).map(([key, label]) =>
    '<li id="' + key + '-+-rcg_name-+-td"><a href="#">' + label + '</a></li>').join('');
  const metadata = ['TB_pt_userid', 'TB_pt_added', 'TB_pt_mod_group', 'TB_pt_mod_user', 'TB_pt_mod_date']
    .map((name) => '<input type="text" name="' + name + '" readonly>').join('');
  const rel = select('RelDateHour', 24, 8) + select('RelDateMin', 60, 30);
  const exp = select('ExpireHour', 24, 16) + select('ExpireMin', 60, 35);
  return `<!doctype html><html lang="zh-Hant"><body>
    <ul id="C11_LeftList_ListDiv">${left}</ul>
    <div id="C11_RightList">
      <h2>${categories[code]}</h2>
      <div id="C11_RightList_ListDiv" hidden><a href="#">新增</a>
        <div id="C11_RightList_ListForm"><a href="#">新增</a></div>
      </div>
      <h4>新增資訊</h4>
      <form id="C11_RightList_FullForm">
        <a id="C11_RightList_sm_basic" class="active">基本資料</a>
        <a id="C11_RightList_sm_ptattach">附件</a>
        ${metadata}
        <input type="text" id="TB_pt_part" name="TB_pt_part">
        <label>資訊名稱<input type="text" id="TB_pt_name" name="TB_pt_name" maxlength="256"></label>
        <input type="text" name="TB_pt_rel_date" value="2035-04-05">${rel}
        <input type="text" name="TB_pt_expire" value="2035-05-05">${exp}
        <input type="text" id="TB_pt_url" name="TB_pt_url">
        <input type="radio" id="TB_pt_newwin_yn_0" name="TB_pt_newwin_yn" checked>
        <input type="radio" id="TB_pt_newwin_yn_1" name="TB_pt_newwin_yn">
        <label><input type="radio" name="TB_pt_acti" id="pt_acti1" value="1" checked>有效</label>
        <label><input type="radio" name="TB_pt_acti" id="pt_acti2" value="0">無效</label>
        <a id="C11_RightList_s_sm_detail" class="active">詳細說明</a>
        <a id="C11_RightList_s_sm_desc">簡單說明</a>
        <div id="C11_RightList_s_sm_div_detail">
          <label><input type="radio" name="TB_pt_html_yn" id="pt_FCKeditor2_fcktext" checked>純文字</label>
          <label><input type="radio" name="TB_pt_html_yn" id="pt_FCKeditor2_fckHTML">HTML</label>
          <textarea id="pt_FCKeditor2_fckid_text" name="TB_pt_detail"></textarea>
          <textarea name="TB_pt_detail_tmp" hidden></textarea>
          <button type="button" id="pt_FCKeditor2_full">HTML編輯/預覽</button>
        </div>
        <div id="C11_RightList_s_sm_div_desc" hidden>
          <textarea id="pt_FCKeditor3_fckid_text" name="TB_pt_desc"></textarea>
        </div>
        <a id="C11_RightList_scg_sm_cg">分類</a>
        <a id="C11_RightList_scg_sm_rcg">公告</a>
        <ul id="C11_RightList_parlist_rcg" hidden><li id="C11_RightList_parlist_rcg_${code}">
          <a class="small_button small_button-close" href="#">Close</a>${categories[code]}</li></ul>
        <input type="file" id="C11_RightList_small_Pic" name="small_Pic">
        <input type="file" id="C11_RightList_bigPic_2" name="bigPic_2">
        <input type="file" id="C11_RightList_ptizip" name="ptizip">
        <div id="C11_RightList_sm_div_ptattach" hidden></div>
        <div class="commbutton">
          <input type="button" id="AddReturn" name="QuickAdd" value="新增並返回">
          <input type="button" id="addContinue" name="addContinue" value="新增">
          <input type="button" name="CancelAdd" value="取消">
        </div>
        <div id="C11_RightList_sm_div_image" hidden>
          <div class="movebutton">
            <input type="button" id="addContinue" name="movedown" value="下移">
            <input type="button" id="AddReturn" name="movelast" value="移到最下方">
          </div>
        </div>
      </form>
    </div>
  </body></html>`;
}


module.exports = { categories, draftPage };
