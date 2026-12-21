// bundled-image の文言のドイツ語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const DE_BUNDLED_IMAGE = {
  "@matomezu/bundled-image:Bundled image": "Mitgeliefertes Bild",
  "@matomezu/bundled-image:No image": "Kein Bild",
} as const satisfies Partial<Record<MessageKey, string>>
