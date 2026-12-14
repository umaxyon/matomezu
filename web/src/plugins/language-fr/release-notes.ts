// release-notes の文言のフランス語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const FR_RELEASE_NOTES = {
  "@matomezu/release-notes:Release notes": "Notes de version",
  "@matomezu/release-notes:No lines yet": "Aucune ligne pour l'instant",
} as const satisfies Partial<Record<MessageKey, string>>
