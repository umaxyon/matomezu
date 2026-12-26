// rating の文言のイタリア語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const IT_RATING = {
  "@matomezu/rating:Star rating": "Valutazione a stelle",
  "@matomezu/rating:Color": "Colore",
  "@matomezu/rating:Step": "Passo",
  "@matomezu/rating:Per star": "Per stella",
  "@matomezu/rating:Up to half": "Fino a metà",
  "@matomezu/rating:Star rating {value} of {max}": "Valutazione a stelle {value} su {max}",
  "@matomezu/rating:Number": "Numero",
  "@matomezu/rating:Number hidden": "Nascondi",
  "@matomezu/rating:Number shown": "Mostra",
  "@matomezu/rating:Number of stars": "Numero di stelle",
  "@matomezu/rating:Caption": "Didascalia",
  "@matomezu/rating:Write caption": "Scrivi didascalia",
  "@matomezu/rating:Star rating caption writing": "Scrittura della didascalia della valutazione a stelle",
  "@matomezu/rating:OK": "OK",
  "@matomezu/rating:Cancel": "Annulla",
  "@matomezu/rating:Does not fit on the paper": "Non entra nella carta",
} as const satisfies Partial<Record<MessageKey, string>>
