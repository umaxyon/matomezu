// rating の文言のポルトガル語（ブラジル）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const PT_BR_RATING = {
  "@matomezu/rating:Star rating": "Avaliação por estrelas",
  "@matomezu/rating:Color": "Cor",
  "@matomezu/rating:Step": "Passo",
  "@matomezu/rating:Per star": "Por estrela",
  "@matomezu/rating:Up to half": "Até meia",
  "@matomezu/rating:Star rating {value} of {max}": "Avaliação por estrelas {value} de {max}",
  "@matomezu/rating:Number": "Número",
  "@matomezu/rating:Number hidden": "Ocultar",
  "@matomezu/rating:Number shown": "Mostrar",
  "@matomezu/rating:Number of stars": "Número de estrelas",
  "@matomezu/rating:Caption": "Legenda",
  "@matomezu/rating:Write caption": "Escrever legenda",
  "@matomezu/rating:Star rating caption writing": "Escrita da legenda da avaliação por estrelas",
  "@matomezu/rating:OK": "OK",
  "@matomezu/rating:Cancel": "Cancelar",
  "@matomezu/rating:Does not fit on the paper": "Não cabe no papel",
} as const satisfies Partial<Record<MessageKey, string>>
