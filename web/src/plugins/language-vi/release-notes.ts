// release-notes の文言のベトナム語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const VI_RELEASE_NOTES = {
  "@matomezu/release-notes:Release notes": "Ghi chú phát hành",
  "@matomezu/release-notes:No lines yet": "Chưa có dòng nào",
} as const satisfies Partial<Record<MessageKey, string>>
