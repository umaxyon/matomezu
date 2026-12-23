// service-icon の文言のフランス語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const FR_SERVICE_ICON = {
  "@matomezu/service-icon:Service icon": "Icône de service",
  "@matomezu/service-icon:Add service icon": "Ajouter une icône de service",
  "@matomezu/service-icon:Edit service icon": "Modifier l'icône de service",
  "@matomezu/service-icon:Caption": "Légende",
  "@matomezu/service-icon:Cancel": "Annuler",
  "@matomezu/service-icon:Add": "Ajouter",
  "@matomezu/service-icon:OK": "OK",
} as const satisfies Partial<Record<MessageKey, string>>
