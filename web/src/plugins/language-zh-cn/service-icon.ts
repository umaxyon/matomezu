// service-icon の文言の中国語（簡体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_CN_SERVICE_ICON = {
  "@matomezu/service-icon:Service icon": "服务图标",
  "@matomezu/service-icon:Add service icon": "添加服务图标",
  "@matomezu/service-icon:Edit service icon": "编辑服务图标",
  "@matomezu/service-icon:Caption": "标题",
  "@matomezu/service-icon:Cancel": "取消",
  "@matomezu/service-icon:Add": "添加",
  "@matomezu/service-icon:OK": "确定",
} as const satisfies Partial<Record<MessageKey, string>>
