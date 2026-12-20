// scrap の文言のポルトガル語（ブラジル）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const PT_BR_SCRAP = {
  "@matomezu/scrap:Scrap box": "Recorte",
  "@matomezu/scrap:Scrap settings": "Configurações do recorte",
  "@matomezu/scrap:Border": "Borda",
  "@matomezu/scrap:Border color": "Cor da borda",
  "@matomezu/scrap:Cancel": "Cancelar",
  "@matomezu/scrap:OK": "OK",
} as const satisfies Partial<Record<MessageKey, string>>
