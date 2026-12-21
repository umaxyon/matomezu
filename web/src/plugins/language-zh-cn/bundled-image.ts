// bundled-image の文言の中国語（簡体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_CN_BUNDLED_IMAGE = {
  "@matomezu/bundled-image:Bundled image": "随附图片",
  "@matomezu/bundled-image:No image": "无图片",
} as const satisfies Partial<Record<MessageKey, string>>
