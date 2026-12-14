// release-notes の文言の中国語（繁体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_TW_RELEASE_NOTES = {
  "@matomezu/release-notes:Release notes": "版本資訊",
  "@matomezu/release-notes:No lines yet": "尚無內容",
} as const satisfies Partial<Record<MessageKey, string>>
