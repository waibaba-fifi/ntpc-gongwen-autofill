# 新北版 1.9.63.158 操作限制變更紀錄

接續 [桃園版與新北版流程對照](FLOW-AUDIT-156.md)。下表按操作入口整理本次改動與仍會停下的情況。檔名省略 .js，測試使用虛構資料。未操作正式公文。

| 操作 | 本次取消或放寬 | 仍須留意 | 程式與回歸測試 |
|---|---|---|---|
| 清單簽辦與主管簽核 | 同案流程窗可接手，等原站控制項就緒，重繪後取可操作的按鈕。開案等待沿用逐件時效 | 文號不同、下一關不明或已經送出就不再按。每件三分鐘，不共用整批時間 | ntpc-launch、ntpc-route、ntpc-broker、sign-templates。stage10-route、broker、integrated、stage11-launch |
| 順會與並會 | 原站已有相符人員就沿用，並會可以只補缺少的人。帳號相同可更換職稱。處室選單重畫可重選 | 只靠姓名選人時等處室名單更新，同名無法區分或右側多出未選人員會停 | ntpc-co、ntpc-broker。stage10-co、broker、route |
| 承辦意見與會畢 | 不要求單位欄或固定外框。沿用時先取已有個人意見，空白時讀承辦擬辦。明選新範本可覆蓋舊稿。存意見以原站成功為準，取消重比歷程時間及全文。下載區補檔失敗顯示提醒 | 選完才手打的內容會保留。原站未明確成功不當成功，不代填憑證 | edms、speed-opinion、speed-receipt、speed-dispatch、speed-flow、speed-reader。stage7-opinion、flow、stage10-receipt |
| 判存與批示 | 清單暫空保留選案，重整後依文號尋列。同案歸檔註記可接續，接受簡稱、空格及全形冒號。批示未讀到可較快再試 | 批次仍逐件執行。執行中再按會回報進度，不並行送同一批。沒有歸檔表單或未取得成功回應會顯示停點 | ntpc-archive-ui、ntpc-archive-worker。stage20-archive |
| 原函、站內附件與另存 | 同案重畫後沿用能用的連結，允許同站轉址，檔名可從下載屬性取得。接受完整的分段回應，延伸可存格式。另行補檔面板不再三分鐘就關閉 | 明列別案文號、登入頁或未完整回傳的分段檔不當成可用附件 | ntpc-files、ntpc-downloads、ntpc-local-files。stage11-files、local-files、stage16-download |
| 外站與新北附件下載區 | 公開直連支援更多格式、一般查詢參數及頁內片段。下載區交接延至十分鐘。已取得的同案附件可沿用 | 需登入、驗證或沒有明確檔案連結的普通網站仍需自行取檔。新北專用下載區另有自動流程 | edition、ntpc-portal、ntpc-draft-worker、ntpc-files。stage19-portal、stage7-flow |
| 歷程匯出 | 已開匯出選單就接續，頁面另有表單也能使用報表的 Form1。自動關閉本次原函不再比對承辦歷程時間 | 仍取同案 PDF 的所有頁面。不把其他舊報表當成這次匯出，不關使用者編輯中的視窗 | ntpc-crystal、ntpc-crystal-post、edms。stage7-flow |
| Gmail 和本機草稿 | 開著的同案郵件面板不再跟著簽辦三分鐘失效。未指定帳號用第一個登入帳號。支援更多收件地址格式及 Gmail 收件標籤。關閉舊寫信頁後可重新開啟。本機 EML 附件合計上限調至 32 MiB | 指定信箱與登入不符、寫信頁已有內容或上傳未完成，不能回報已附好。只建草稿 | ntpc-gmail、ntpc-notify、ntpc-draft-store、ntpc-draft-worker、ntpc-files。stage17-mail、stage7-flow |
| RPage 公告 | 新稿工具列重複或分開、已帶網址、編號或多分類仍可試填。純文字可用角括號。重複加欄連結只用一個。移除無關彈窗及重複快照阻擋。跨頁附件合計須小於 90 MB，校網一般交接等待延至十分鐘 | 保留已有標題、內文或附件的稿件。指定分類仍需存在。敏感檔名仍依原設定確認。發布由使用者觸發 | notice、notice-files、panel、background、rpage-create。stage6-draft、bridge、panel、files、flow |
| 設定與預覽 | 手動更新不用等失聯的另一個設定頁。更新後返回設定的有效時間延至十分鐘。本機 PDF 預覽上限調至 50 MiB | 已知有未存設定仍會提示，預覽仍限可讀文字的 PDF、最多 30 頁 | ntpc-update、ntpc-update-pages、local-preview。stage18-update、pages。預覽大小僅靜態核對 |

## 維護方式

對照清單、原函、背景工作和目標頁一起查。測試以使用者能否走完流程為準，包含重繪、同案接續、只操作一次及保留未存內容。新增可能中斷操作的條件前，先向使用者說明影響並取得同意。這份紀錄不會在擴充功能執行時加入任何條件。
