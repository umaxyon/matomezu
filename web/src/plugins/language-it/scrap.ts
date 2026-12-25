// scrap の文言のイタリア語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const IT_SCRAP = {
  "@matomezu/scrap:Scrap box": "Ritaglio",
  "@matomezu/scrap:Scrap settings": "Impostazioni del ritaglio",
  "@matomezu/scrap:Border": "Bordo",
  "@matomezu/scrap:Border color": "Colore del bordo",
  "@matomezu/scrap:Cancel": "Annulla",
  "@matomezu/scrap:OK": "OK",
} as const satisfies Partial<Record<MessageKey, string>>
