// scrap の文言のフランス語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const FR_SCRAP = {
  "@matomezu/scrap:Scrap box": "Extrait",
  "@matomezu/scrap:Scrap settings": "Paramètres de l'extrait",
  "@matomezu/scrap:Border": "Bordure",
  "@matomezu/scrap:Border color": "Couleur de la bordure",
  "@matomezu/scrap:Cancel": "Annuler",
  "@matomezu/scrap:OK": "OK",
} as const satisfies Partial<Record<MessageKey, string>>
