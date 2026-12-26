// bundled-image の文言のイタリア語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const IT_BUNDLED_IMAGE = {
  "@matomezu/bundled-image:Bundled image": "Immagine inclusa",
  "@matomezu/bundled-image:No image": "Nessuna immagine",
} as const satisfies Partial<Record<MessageKey, string>>
