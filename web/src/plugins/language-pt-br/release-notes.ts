// release-notes の文言のポルトガル語（ブラジル）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const PT_BR_RELEASE_NOTES = {
  "@matomezu/release-notes:Release notes": "Notas da versão",
  "@matomezu/release-notes:No lines yet": "Ainda não há linhas",
} as const satisfies Partial<Record<MessageKey, string>>
