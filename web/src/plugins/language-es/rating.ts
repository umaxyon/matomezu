// rating の文言のスペイン語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ES_RATING = {
  "@matomezu/rating:Star rating": "Valoración con estrellas",
  "@matomezu/rating:Color": "Color",
  "@matomezu/rating:Step": "Paso",
  "@matomezu/rating:Per star": "Por estrella",
  "@matomezu/rating:Up to half": "Hasta media",
  "@matomezu/rating:Star rating {value} of {max}": "Valoración con estrellas: {value} de {max}",
  "@matomezu/rating:Number": "Número",
  "@matomezu/rating:Number hidden": "Ocultar",
  "@matomezu/rating:Number shown": "Mostrar",
  "@matomezu/rating:Number of stars": "Número de estrellas",
  "@matomezu/rating:Caption": "Leyenda",
  "@matomezu/rating:Write caption": "Escribir leyenda",
  "@matomezu/rating:Star rating caption writing": "Escritura de la leyenda de la valoración",
  "@matomezu/rating:OK": "Aceptar",
  "@matomezu/rating:Cancel": "Cancelar",
  "@matomezu/rating:Does not fit on the paper": "No cabe en el papel",
} as const satisfies Partial<Record<MessageKey, string>>
