// service-icon の文言のイタリア語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const IT_SERVICE_ICON = {
  "@matomezu/service-icon:Service icon": "Icona di servizio",
  "@matomezu/service-icon:Add service icon": "Aggiungi icona di servizio",
  "@matomezu/service-icon:Edit service icon": "Modifica icona di servizio",
  "@matomezu/service-icon:Caption": "Didascalia",
  "@matomezu/service-icon:Cancel": "Annulla",
  "@matomezu/service-icon:Add": "Aggiungi",
  "@matomezu/service-icon:OK": "OK",
} as const satisfies Partial<Record<MessageKey, string>>
