// scrap の文言のスペイン語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ES_SCRAP = {
  "@matomezu/scrap:Scrap box": "Recorte",
  "@matomezu/scrap:Scrap settings": "Configuración del recorte",
  "@matomezu/scrap:Border": "Borde",
  "@matomezu/scrap:Border color": "Color del borde",
  "@matomezu/scrap:Cancel": "Cancelar",
  "@matomezu/scrap:OK": "Aceptar",
} as const satisfies Partial<Record<MessageKey, string>>
