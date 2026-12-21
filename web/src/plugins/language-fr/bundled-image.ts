// bundled-image の文言のフランス語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const FR_BUNDLED_IMAGE = {
  "@matomezu/bundled-image:Bundled image": "Image intégrée",
  "@matomezu/bundled-image:No image": "Aucune image",
} as const satisfies Partial<Record<MessageKey, string>>
