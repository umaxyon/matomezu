// release-notes の文言のドイツ語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const DE_RELEASE_NOTES = {
  "@matomezu/release-notes:Release notes": "Versionshinweise",
  "@matomezu/release-notes:No lines yet": "Noch keine Zeilen",
} as const satisfies Partial<Record<MessageKey, string>>
