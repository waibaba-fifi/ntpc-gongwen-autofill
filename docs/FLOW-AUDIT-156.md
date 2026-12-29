# 1.9.63.156 新北版流程對照與變更清冊

對照 [桃園版 2.0.0 固定原碼](https://github.com/cagoooo/tw-school-gongwen-autofill/tree/55a4ffacb695d15b24a92ce6b65f04210ce5f65b/extension)。本次按使用者操作分組。下表檔名省略 .js。兩地系統的編輯器與校網不同，相同用途可能分散在多個檔案。

## 操作對照

|用途|桃園端可回查的位置|新北端對照|執行方式|
|---|---|---|---|
|清單與進度|odis、background|odis、ntpc-list-tools、ntpc-menu、ntpc-stats、background|依原站角色及分頁提供按鈕，清單在背景或重載時接回批次進度。統計不決定是否送件。|
|開函、傳送|edms 第 14 行、edms-main 第 1097、1125 行|edms、edms-main、ntpc-launch、ntpc-broker、ntpc-route、speed-dispatch、speed-opinion|保留文號與逐件時效，正式送件依所選動作處理。原站明確成功才算完成。|
|會辦、主管|edms-main 第 586、704 行|ntpc-co、ntpc-review、ntpc-review-batch、sign-templates|同名人員按單位識別。明選新意見可覆蓋舊意見，選後新打的內容保留。主管批次各做同一動作。|
|歸檔|odis 第 1212、1233、1391、1952 行|ntpc-archive、ntpc-archive-ui、ntpc-archive-notice、ntpc-archive-worker|SPEED 歸檔註記由原站帶案次及年限。快選看最後決行，前層批示供閱讀，不用勾已通知。|
|原函、意見|parser 第 169、207 行及 edms|parser、speed-reader、speed-receipt、speed-flow|SPEED 右欄分頁讀承辦、會辦及核判。四秒補讀主任意見，讀不到不攔判存。|
|檔案、報表|odis 第 45 行、parser|ntpc-files、ntpc-local-files、ntpc-downloads、ntpc-attachment-order、ntpc-portal、ntpc-crystal、ntpc-crystal-post|新北另有下載區、參考附件及 Crystal 報表。存檔可含其他單位參考附件，寄信和公告沒有因此多夾。|
|郵件|odis 第 744、758 行|mail-setup、ntpc-draft-store、ntpc-draft-worker、ntpc-gmail、ntpc-notify|新北另有授權資料夾與 Gmail 自動附檔。沒有自動寄出。|
|校網|nss 第 690、758、902 行、panel、bridge-main、school-news-fab|notice、notice-files、rpage-create、panel、bridge-main、school-news-fab|分類和附件依 RPage 重畫後的欄位接續。試填預設有效，按原站新增或正式發布才會提交。|
|設定、回報與版本|edition、options、sign-templates、diag|edition、options、local-preview、demo-pdf、ntpc-update、ntpc-update-pages|兩版各有設定與回報。新北另有本機練習及未封裝更新。更新等待不屬於簽辦限制。|

## .156 相對 .155 的處理

|項目|決定與操作結果|定位|
|---|---|---|
|陳核送件|取消固定再等 100 毫秒重比整組畫面。送出用重取的按鈕和當下對象。|ntpc-route|
|簽辦操作|取消一般滑鼠按下與鍵盤事件一律中止。|ntpc-route|
|會辦名單|移除下拉索引、控制項快照等比對。沿用已選對象，順會順序及並會模式依選擇。|ntpc-co|
|主管回條|移除送件中關窗 15 秒就判定不明的獨立期限。用當件剩餘時間等回報，不補送。|ntpc-launch|
|開函|同案優先本次開啟、來源清單、前景與最近使用。已交接的工作留在原視窗，另一視窗開啟不取消它。接收端未就緒可繼續等。|ntpc-launch、background|
|主管及判存批次|同批內同一文號只按第一次出現的順序處理一次。抽回後的新批次可重辦。|ntpc-launch、ntpc-archive、ntpc-archive-ui|
|判存按鈕|不依賴清單按鈕是否啟用。移除原站路徑固定填成真的三個資格值及多餘覆核。測試轉接器另有模擬欄位。|ntpc-archive、ntpc-archive-worker|
|歸檔註記|分類選好由原站帶出欄位，交給歸檔頁處理，外層不再對照初始預設值。|ntpc-archive|
|批示|同文號主旨顯示有差異時仍可讀取、恢復。移除批示兩千字上限。|ntpc-archive-ui、ntpc-archive-worker、speed-receipt、background|
|原函和報表|無關頁籤增減不再取消已認到的原函。同一來源開多份本次報表時優先前景及近期頁，僅關選中的本次新報表。來源不明且多份不任選。|background|
|校網分類|同一校網依設定中現行分類名稱，忽略舊面板名稱差異。|background|
|校網試填|新請求可接替未填寫的等待。已在寫入的等完成再接下一份，同一請求不重複填。|background|
|Gmail|接收端未就緒由約 22.5 秒延至最多 600 次、每次間隔 300 毫秒。領取後不重建。|ntpc-draft-worker|
|資料夾|授權資料夾名稱自訂。優先現行檔名，副本不再干擾。相同優先度內容衝突時補取。|mail-setup、ntpc-draft-store|
|附件|大檔無法走快取時回到存檔流程。取消手動補檔 20 件及公開直連 10 件截斷。移除清單重用前的附件與網址快照比對，實際取件仍限本案來源。|ntpc-files、ntpc-downloads|
|檔案格式|下載、補檔與本機識別增加 EPUB、Markdown 等格式。一般附件及下載區 PDF 容許檔頭前有少量前置資料。校網手選 JSON 保留。|notice-files、ntpc-files、ntpc-downloads、ntpc-draft-store、ntpc-portal|
|檔案大小|HTTP 預告長度不同採實收內容。外站直連 PDF 仍需完整結尾。原站標示大小落差提醒，實際落盤與交付位元組不符仍算寫入失敗。|ntpc-files、ntpc-downloads、ntpc-local-files|
|下載區|發文字號不再固定十位，可含尾碼，下載區網址尾斜線可省略。公務雲內部案件文號與函上發文字號分開處理。|ntpc-portal、speed-receipt|

## 仍可能需要人工處理

- 公文文號不同、本人選擇的收件對象無法辨認、正式送件逐件三分鐘屆滿、原站要憑證或退回、送出後沒有結果時停止。結果不明不自動重送。清單提示留存時間和逐案時效分開。
- 先前明選保留的校網敏感檔名發布確認仍在。名單或學號只提醒。校網缺分類、尚未登入、後台已有編輯中的稿件或無權限時，需處理原站畫面。附件跨頁交付仍有 50,000,000 位元組額度。
- Gmail 仍要登入設定帳號、允許讀取資料夾、取得必要附件並完成上傳。逐筆簽核意見差異只提醒。SPEED、Gmail 和校網的工作都不會代填憑證。
- 原始附件來源無法辨識、網路失敗、空檔、下載到錯誤頁、不支援的格式或磁碟寫入不完整，仍可能提示缺件。下載區需要原函提供的查詢資料。
- 以上是操作摘要。下方的語法索引包含等待、快取、按鈕狀態、資料解析與錯誤處理，不能將節點數解讀成攔截次數，也無法靠靜態搜尋保證每種實機組合都測過。

## 重建逐行清冊

在此版本的專案根目錄使用 Node 24 和桃園版固定提交的本機副本。工具只讀取原碼，不載入擴充功能，不連線，也不讀使用者資料。報表含原始碼，保留在本機。

```sh
node --expose-internals scripts/audit-flow.cjs ../tw-school-gongwen-autofill ../flow-156.html
```

列入兩版 extension 根目錄所有自有 JS，逐筆提供檔名、行列、函式、語法類型、片段及可展開原碼。相同片段指另一版也有完全相同的文字，不代表執行效果相同。排除 vendor、圖示、靜態版面及未啟用的原生轉檔腳本。此清冊不隨擴充功能執行。

## 前版 53 項的沿革

以下保留 .155 當時結論與 .154 位置，方便對照。涉及 22、24、34、43–45、48 等項目的現行行為以本頁 .156 表格為準。

|編號|功能|.154 位置|處理|結果|
|---|---|---|---|---|
|1|校網新增|rpage-create:190|調整|RPage 分類切換到公告錨點時繼續，其他模組不填|
|2|傳送|ntpc-route:88|調整|原站重畫時等待可用按鈕，憑證仍由本人操作|
|3|承辦簽辦|edms:1959|取消|背景原函仍能領取工作|
|4|承辦操作|edms:1094|取消|一般操作不因頁面在背景而退出|
|5|承辦接手|edms:2012|取消|承辦接手不因切到背景而中斷|
|6|原函遮罩|edms:1968|調整|遮罩解除後重新找本案文號|
|7|會辦與陳核|ntpc-launch:560|取消|移除開窗後獨立十秒門檻|
|8|清單開窗|ntpc-launch:585|保留|未開窗提示，區別正在載入|
|9|主管快填|ntpc-review:300|調整|主管選單跟隨重新建立的文號欄|
|10|主管選單|ntpc-review:74|取消|不因暫時無法接收滑鼠事件而失效|
|11|主管批次|ntpc-launch:77|保留|結果不明時不自動重送|
|12|主管回條|ntpc-launch:125|保留|清單結果提示獨立計時|
|13|傳送|speed-dispatch:273|調整|等候重畫中的傳送入口，最長約四秒|
|14|會辦人選|speed-dispatch:210|保留|同名對象無法辨識時不任選|
|15|流程視窗|ntpc-route:72|調整|流程頁僅錨點改變時可接續|
|16|待歸批示|ntpc-archive-ui:404|取消|清單在背景仍可排程讀批示|
|17|待歸重讀|ntpc-archive-ui:670|調整|回到清單補讀，正式作業優先|
|18|待歸多窗|ntpc-archive-worker:812|調整|優先認本次開出的同案視窗|
|19|待歸快取|ntpc-archive-worker:629|取消|校時倒退不丟掉批示|
|20|歸檔註記|ntpc-archive-notice:19|調整|歸檔註記重取本案標題|
|21|判存原函|ntpc-archive-worker:58|調整|原函重畫後重找文號與內容區|
|22|判存|ntpc-archive:329|保留|同一批次出現重複文號時整批不啟動。這一條不比對過去批次。|
|23|寄信切回|edms:1835|取消|不因寄信原函未在短時間內回到前景而退出|
|24|寄信及校網|background:725|保留|已優先本次開窗，多個同案仍無法分辨時不猜|
|25|Gmail|ntpc-draft-worker:26|調整|分開顯示前一稿開啟中或正在帶附件|
|26|Gmail|ntpc-draft-worker:28|調整|同名加編號，分開提示郵件欄位與缺件|
|27|Gmail|ntpc-gmail:8|保留|Gmail 指定帳號|
|28|Gmail|ntpc-gmail:71|調整|重找 Gmail 重建的欄位，保留原有草稿|
|29|Gmail|ntpc-gmail:79|調整|等待收件人顯示，最長約三分鐘|
|30|Gmail|ntpc-gmail:102|保留|上傳失敗提示，草稿不寄出|
|31|校網|background:274|調整|同時有多個後台時優先目前或最近分頁|
|32|校網|background:289|調整|續接所選登入頁|
|33|校網|background:303|調整|鎖定本次分頁後不受其他頁干擾|
|34|校網附件|notice-files:51|調整|校網檔案欄補支援 EPUB、Markdown 等格式，危險格式仍排除，其他下載通道格式未全面變更|
|35|校網附件|notice-files:318|保留|跨頁附件解碼後合計小於五千萬位元組，補入提示|
|36|校網附件|notice-files:234|調整|已帶入同一檔案時可接續補空欄|
|37|校網發布|notice-files:267|調整|重認已帶入檔案，保留手動選檔，不直接發布|
|38|校網發布|notice-files:10|保留|指定敏感檔名發布前確認|
|39|校網新增|rpage-create:185|調整|延長公告載入等待至三分鐘，不重複新增|
|40|清單存檔|ntpc-files:1446|調整|存檔時重取同案原函|
|41|手動補檔|ntpc-local-files:43|調整|本機補選可部分、改名、重名編號|
|42|本機檔案|ntpc-local-files:23|保留|大小落差提醒|
|43|本機重用|ntpc-draft-store:98|保留|找不到同案可重用檔就補取|
|44|本機路徑|ntpc-draft-store:123|保留|使用已授權的公文資料夾|
|45|下載區|ntpc-portal:39|保留|依原函提供的發文字號與驗證碼，不猜其他格式|
|46|下載區|ntpc-portal:46|調整|附件下載區等待延至約三分鐘|
|47|下載區|ntpc-portal:52|取消|下載區不因時間倒退中止|
|48|歷程報表|background:1037|保留|依本次開窗紀錄排除舊報表|
|49|歷程報表|background:1026|調整|報表匯出等待延至三分鐘，不重按|
|50|原函解析|speed-reader:40|調整|兩份原函或重複主旨暫時並存時通知呼叫端等待|
|51|說明辨識|speed-reader:177|調整|排除驗證資料行與獨立換行的驗證碼，保留其他說明|
|52|更新恢復|ntpc-update-pages:176|取消|重新接回頁面不因校時倒退失敗|
|53|本機練習|local-preview:134|取消|本機練習移除負時間差限制|
