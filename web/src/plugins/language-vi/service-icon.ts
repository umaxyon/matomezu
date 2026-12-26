// service-icon の文言のベトナム語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const VI_SERVICE_ICON = {
  "@matomezu/service-icon:Service icon": "Biểu tượng dịch vụ",
  "@matomezu/service-icon:Add service icon": "Thêm biểu tượng dịch vụ",
  "@matomezu/service-icon:Edit service icon": "Chỉnh sửa biểu tượng dịch vụ",
  "@matomezu/service-icon:Caption": "Chú thích",
  "@matomezu/service-icon:Cancel": "Hủy",
  "@matomezu/service-icon:Add": "Thêm",
  "@matomezu/service-icon:OK": "OK",
} as const satisfies Partial<Record<MessageKey, string>>
