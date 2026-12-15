// release-notes の文言のスペイン語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ES_RELEASE_NOTES = {
  "@matomezu/release-notes:Release notes": "Notas de la versión",
  "@matomezu/release-notes:No lines yet": "Aún no hay líneas",
} as const satisfies Partial<Record<MessageKey, string>>
