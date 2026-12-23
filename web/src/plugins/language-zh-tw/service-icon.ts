// service-icon の文言の中国語（繁体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_TW_SERVICE_ICON = {
  "@matomezu/service-icon:Service icon": "服務圖示",
  "@matomezu/service-icon:Add service icon": "新增服務圖示",
  "@matomezu/service-icon:Edit service icon": "編輯服務圖示",
  "@matomezu/service-icon:Caption": "標題",
  "@matomezu/service-icon:Cancel": "取消",
  "@matomezu/service-icon:Add": "新增",
  "@matomezu/service-icon:OK": "確定",
} as const satisfies Partial<Record<MessageKey, string>>
