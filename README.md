<p align="center">
  <img src="docs/preview/banner.png" width="100%" alt="公文自動填入小幫手｜新北版">
</p>

<p align="center">
  <strong>在新北市公務雲處理簽辦、會辦與判存，從同一份原函準備 Gmail 草稿和校網公告。</strong>
</p>

<p align="center">
  <a href="https://github.com/waibaba-fifi/ntpc-gongwen-autofill/archive/refs/heads/main.zip"><strong>下載試用版 ZIP</strong></a>　·　
  <a href="#安裝與設定">安裝與設定</a>　·　
  <a href="#設定校網公告分類">設定公告分類</a>　·　
  <a href="#功能一覽">功能一覽</a>　·　
  <a href="https://github.com/waibaba-fifi/ntpc-gongwen-autofill/issues">問題回報</a>
</p>

<p align="center">
  <sub>Chrome 擴充功能　 · 　新北版 v1.9.63.115　 · 　改編自阿凱老師的<a href="https://github.com/cagoooo/tw-school-gongwen-autofill">桃園版「公文自動填入小幫手」</a>　 · 　<a href="LICENSE">MIT 授權</a></sub>
</p>

## 一份研習公文，怎麼辦？

收到「校園閱讀推廣教師研習」來函，小幫手會從主旨推薦「教師研習」範本。左側列出來文說明與報名期限，按「填入個人意見」就能把擬辦帶到右側。

[![離線示範，中央是虛構研習來函，左側顯示推薦範本，右側已填入擬辦，尚未送出](docs/preview/speed.png)](docs/preview/speed.png)

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>主管待審核</strong><br>
      在主旨下方看承辦擬辦和會辦意見，可單件處理或批次簽核。
    </td>
    <td width="50%" valign="top">
      <strong>我的擬辦範本</strong><br>
      自訂常用文字、調整順序，也能為範本指定會辦對象。
    </td>
  </tr>
  <tr>
    <td valign="top"><a href="docs/preview/manager.png"><img src="docs/preview/manager.png" width="100%" alt="主管待審核清單示範，三件虛構公文的意見與限辦日期"></a></td>
    <td valign="top"><a href="docs/preview/settings.png"><img src="docs/preview/settings.png" width="100%" alt="我的設定示範，展開教師研習範本編輯文字"></a></td>
  </tr>
</table>

<sub>點圖可放大。公務雲畫面為離線模擬，小幫手介面由本版程式顯示。文號、來函、簽核意見與人員資料均為虛構。</sub>

## 功能一覽

| 在哪裡 | 可以怎麼用 |
| --- | --- |
| **承辦清單** | 在文號下方按「簽辦」，選擬辦範本，也可指定對象順會或並會。會畢後可沿用原擬辦陳核。 |
| **主管清單** | 在待審核或會辦陳核查看各方意見，選「如擬陳核」「如擬決行」或自訂意見。批次操作每批選一種動作。 |
| **已決待歸** | 查看主管批示，依關鍵字帶入歸檔分類，逐件或批次判存。 |
| **存檔與寄信** | 整理原函、附件及簽辦歷程。按「寄信」會將信件與附件帶到 Gmail 草稿，由使用者寄出。 |
| **校網公告** | 把主旨、說明和來文附件帶到自己學校的 RPage 公告分類，試填後可修改內容及下架時間。 |

## 安裝與設定

1. [下載 ZIP](https://github.com/waibaba-fifi/ntpc-gongwen-autofill/archive/refs/heads/main.zip)，解壓縮到固定位置。
2. 在 Chrome 網址列輸入 `chrome://extensions`，開啟「開發人員模式」。
3. 按「載入未封裝項目」，選取含有 `manifest.json` 的 **`extension` 資料夾**。
4. 點小幫手圖示開啟「我的設定」，先選處室和職務，再調整擬辦、會辦對象及歸檔分類。切換分區會保留未存修改，最後按「儲存設定」。

> [!IMPORTANT]
> 初次試用請先用範例或「只快填」。開啟自動傳送後，選範本可能直接送件。陳核、會辦、決行及判存會變更案件狀態，按校網「正式發布」會提交公告。

設定與個人名單保存在本機。這是公開儲存庫，回報問題請用虛構資料，勿貼上真實公文、試填稿、個人名單、設定備份或登入資訊。

## 設定校網公告分類

各校的分類名稱與代碼可以不同。第一次設定時，請用平常管理公告的 Chrome 設定檔操作。

1. 登入自己的 RPage 後台，打開「公告模組」，讓左側分類清單保持展開。
2. 在小幫手「我的設定 → 校網公告」貼上學校的 HTTPS 網址，按 **讀取公告分類**。Chrome 詢問時，只允許畫面上這所學校的網域。
3. 在「一般公告」選常用分類，再為「教師研習」「營隊競賽」等指定去處。例如研習可以放到「教師進修」，競賽可以放到「學生活動」。多種類型可以共用同一分類。
4. 按 **儲存設定**。下次從公文清單按「校網」，小幫手會依主旨帶入分類。選「沿用一般公告」就跟著第一格走，第一格也留空時可在試填時自行選擇。

讀取時只取分類名稱和代碼。學校調整分類後，可回來重讀並儲存。如果顯示未讀到分類，請先確認後台已登入且左側清單可見。

[![虛構校網的七個分類示範，研習與競賽分別對應不同的下拉選項](docs/preview/school.png)](docs/preview/school.png)

**目前支援範圍**　公文系統對接 `doc2-4.ntpc.gov.tw`。校網支援 `*.ntpc.edu.tw` 的 RPage 標準公告模組（C11），其他版型尚待實測。校網設定可留空。Gmail 自動附檔目前限中和高中校務信箱。

<details>
<summary><strong>維護、測試與本機更新</strong></summary>

- 程式放在 `extension/`。以 Node.js 24 在儲存庫根目錄執行 `npm ci` 及 `npm test`，使用虛構資料測試。選用的 Chrome 介面測試需另備 Playwright 和 Chrome。
- 從中和高中版 1.9.63.114 升級時，從新版程式目錄執行 `node scripts/stage-local-update.cjs extension "原安裝資料夾的完整路徑"`。請指向原有的 `extension` 資料夾，來源與目的地須分開。[本機更新工具](scripts/stage-local-update.cjs)只接受較新的相容版號，這次因改名與校網權限調整，請先儲存手邊工作，等小幫手閒置後到 `chrome://extensions` 重新載入一次。保留原設定，首次使用校網請按「讀取公告分類」授權。
- GitHub 存放原始碼和版本紀錄。推送程式碼不會自動改寫其他電腦的安裝資料夾。

</details>

## 改版來源與致謝

本專案改編自阿凱老師（桃園市龍潭區石門國民小學）開源的**桃園版「[#156 公文自動填入小幫手](https://github.com/cagoooo/tw-school-gongwen-autofill)」**，以 [v1.9.63 原始碼](https://github.com/cagoooo/tw-school-gongwen-autofill/tree/439943b7ac26094bbcc8e0a53a8a8c14f306f309) 為基礎，針對新北市公務雲與各校 RPage 公告模組改作。感謝原作者以 [MIT 授權](LICENSE) 開放原始碼。

本版沿用原專案的公文解析、無障礙 HTML、範本與本機工具，並加入新北市公務雲 SPEED、附件下載區、各校 RPage 與 Gmail 草稿的整合。

[桃園版工具介紹](https://cagoooo.github.io/Akai/tool/156/) · [原版改造手冊](https://github.com/cagoooo/tw-school-gongwen-autofill/blob/439943b7ac26094bbcc8e0a53a8a8c14f306f309/docs/ADAPTATION-GUIDE.md) · [PDF.js 授權](extension/vendor/pdfjs-LICENSE.txt)

