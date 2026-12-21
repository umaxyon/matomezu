// bundled-image の文言の韓国語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const KO_BUNDLED_IMAGE = {
  "@matomezu/bundled-image:Bundled image": "번들 이미지",
  "@matomezu/bundled-image:No image": "이미지 없음",
} as const satisfies Partial<Record<MessageKey, string>>
