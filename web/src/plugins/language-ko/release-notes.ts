// release-notes の文言の韓国語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const KO_RELEASE_NOTES = {
  "@matomezu/release-notes:Release notes": "릴리스 노트",
  "@matomezu/release-notes:No lines yet": "아직 항목 없음",
} as const satisfies Partial<Record<MessageKey, string>>
