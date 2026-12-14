// scrap の文言のドイツ語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const DE_SCRAP = {
  "@matomezu/scrap:Scrap box": "Ausschnitt",
  "@matomezu/scrap:Scrap settings": "Ausschnitteinstellungen",
  "@matomezu/scrap:Border": "Rahmen",
  "@matomezu/scrap:Border color": "Rahmenfarbe",
  "@matomezu/scrap:Cancel": "Abbrechen",
  "@matomezu/scrap:OK": "OK",
} as const satisfies Partial<Record<MessageKey, string>>
