// service-icon の文言のドイツ語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const DE_SERVICE_ICON = {
  "@matomezu/service-icon:Service icon": "Dienstsymbol",
  "@matomezu/service-icon:Add service icon": "Dienstsymbol hinzufügen",
  "@matomezu/service-icon:Edit service icon": "Dienstsymbol bearbeiten",
  "@matomezu/service-icon:Caption": "Beschriftung",
  "@matomezu/service-icon:Cancel": "Abbrechen",
  "@matomezu/service-icon:Add": "Hinzufügen",
  "@matomezu/service-icon:OK": "OK",
} as const satisfies Partial<Record<MessageKey, string>>
