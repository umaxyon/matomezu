// release-notes の文言のイタリア語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const IT_RELEASE_NOTES = {
  "@matomezu/release-notes:Release notes": "Note di rilascio",
  "@matomezu/release-notes:No lines yet": "Ancora nessuna riga",
} as const satisfies Partial<Record<MessageKey, string>>
