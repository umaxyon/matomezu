// bundled-image の文言のポルトガル語（ブラジル）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const PT_BR_BUNDLED_IMAGE = {
  "@matomezu/bundled-image:Bundled image": "Imagem incluída",
  "@matomezu/bundled-image:No image": "Sem imagem",
} as const satisfies Partial<Record<MessageKey, string>>
