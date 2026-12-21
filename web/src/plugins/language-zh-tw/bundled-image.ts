// bundled-image の文言の中国語（繁体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_TW_BUNDLED_IMAGE = {
  "@matomezu/bundled-image:Bundled image": "隨附圖片",
  "@matomezu/bundled-image:No image": "沒有圖片",
} as const satisfies Partial<Record<MessageKey, string>>
