// bundled-image の文言のスペイン語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ES_BUNDLED_IMAGE = {
  "@matomezu/bundled-image:Bundled image": "Imagen incluida",
  "@matomezu/bundled-image:No image": "Sin imagen",
} as const satisfies Partial<Record<MessageKey, string>>
