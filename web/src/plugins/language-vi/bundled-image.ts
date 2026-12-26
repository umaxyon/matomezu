// bundled-image の文言のベトナム語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const VI_BUNDLED_IMAGE = {
  "@matomezu/bundled-image:Bundled image": "Hình ảnh đi kèm",
  "@matomezu/bundled-image:No image": "Không có hình ảnh",
} as const satisfies Partial<Record<MessageKey, string>>
