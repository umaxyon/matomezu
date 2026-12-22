// service-icon の文言の韓国語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const KO_SERVICE_ICON = {
  "@matomezu/service-icon:Service icon": "서비스 아이콘",
  "@matomezu/service-icon:Add service icon": "서비스 아이콘 추가",
  "@matomezu/service-icon:Edit service icon": "서비스 아이콘 편집",
  "@matomezu/service-icon:Caption": "캡션",
  "@matomezu/service-icon:Cancel": "취소",
  "@matomezu/service-icon:Add": "추가",
  "@matomezu/service-icon:OK": "확인",
} as const satisfies Partial<Record<MessageKey, string>>
