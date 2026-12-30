// 土台の文言の中国語（繁体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_TW_CORE = {
  "An edit could not be saved": "無法儲存編輯",
  "Timed out": "逾時",
  "This was not sent. Click the screen once, then try again": "未傳送。請先點擊一次畫面，然後重試",
  "Text that changed while the AI was using this browser was not kept. Check what you wrote":
    "AI 操作此瀏覽器期間變更的文字未保留。請檢查您寫的內容",
  "The data written by another version of the plugin is kept, so this cannot be written":
    "外掛較新版本寫入的資料會保留，因此無法寫入",
  "Whole screen": "整個畫面",
  "Screens without stages": "沒有舞台的畫面",
  "While writing text": "編寫文字時",
  Stage: "舞台",
  "While a dialog is open": "對話方塊開啟時",
  "While a context menu is open": "快顯選單開啟時",
  "While the right-press menu is open": "右鍵長按選單開啟時",
} as const satisfies Partial<Record<MessageKey, string>>
