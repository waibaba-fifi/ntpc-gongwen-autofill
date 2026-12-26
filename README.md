# 新北市學校公文自動填入小幫手｜中和高中版

本專案改編自阿凱老師（桃園市龍潭區石門國民小學）開源的**桃園版「[#156 公文自動填入小幫手](https://github.com/cagoooo/tw-school-gongwen-autofill)」**，以 [v1.9.63 原始碼](https://github.com/cagoooo/tw-school-gongwen-autofill/tree/439943b7ac26094bbcc8e0a53a8a8c14f306f309) 為基礎，針對新北市公務雲與中和高中校網改作。感謝原作者以 [MIT 授權](LICENSE) 開放原始碼。

[桃園版工具介紹](https://cagoooo.github.io/Akai/tool/156/) · [原版改造手冊](https://github.com/cagoooo/tw-school-gongwen-autofill/blob/439943b7ac26094bbcc8e0a53a8a8c14f306f309/docs/ADAPTATION-GUIDE.md) · [PDF.js 授權](extension/vendor/pdfjs-LICENSE.txt)

## 目前版本

**1.9.63.114（修訂 98）** 屬於校內試用版。原版提供公文解析、無障礙 HTML、範本與本機工具。本版對接新北市公務雲 SPEED、附件下載區及中和高中校網，新增對應的簽辦流程與 Gmail 草稿功能。

| 工作 | 操作方式 |
| --- | --- |
| 承辦與會辦 | 在文號下方選「簽辦」，可選擇意見、陳核、順會或並會。開啟自動傳送後，選範本可能直接送件。 |
| 主管簽核 | 在待審核或會辦陳核清單閱讀擬辦與會辦意見。支援單件快填、如擬陳核、如擬決行及批次操作。 |
| 已決待歸 | 查看主管批示，選擇歸檔分類，辦理單件或批次判存。 |
| 存檔與寄信 | 存檔會整理原函、附件與簽辦歷程。選「寄信」會把草稿與附件帶到 Gmail，寄出前請核對收件人。 |
| 校網公告 | 試填公告後可調整標題、內文、附件及下架時間。按「正式發布」會實際提交。 |

## 安裝與設定

1. 下載這個儲存庫的 ZIP 並解壓縮到固定位置。
2. 在 Chrome 開啟 `chrome://extensions`，啟用「開發人員模式」。
3. 按「載入未封裝項目」，選取含有 `manifest.json` 的 `extension` 資料夾。
4. 點小幫手圖示開啟「我的設定」，先選處室和職務，再調整擬辦、會辦對象及歸檔分類。切換分區會保留未存修改，最後按「儲存設定」。
5. 確認公務雲目前登入的身分。初次試用請先用範例或只快填，正式陳核、決行、會辦及判存可能直接改變案件狀態。

設定與個人名單保存在本機。請勿提交公文、試填稿、設定備份、真實姓名、登入資料或憑證。回報問題請使用虛構內容。原專案及本儲存庫都不需要接收公文資料。

## 維護與測試

- 程式放在 `extension/`。原作者的 MIT 版權聲明保留在 [LICENSE](LICENSE)。
- 以 Node.js 24 在儲存庫根目錄執行 `npm ci` 及 `npm test`，使用虛構資料測試。另有選用的 Chrome 介面測試，需自行準備 Playwright 和 Chrome。
- 本機更新工具為 [scripts/stage-local-update.cjs](scripts/stage-local-update.cjs)。要升級已安裝的中和高中版，從新版程式目錄執行 `node scripts/stage-local-update.cjs extension "原安裝資料夾的完整路徑"`。請指向原有的 `extension` 資料夾，來源與目的地須分開。工具只接受較新的相容版號，完成後由小幫手等候閒置再載入。
- GitHub 存放原始碼和版本紀錄。推送程式碼不會自動改寫其他電腦的安裝資料夾。

