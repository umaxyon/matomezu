// release-notes の文言の中国語（簡体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_CN_RELEASE_NOTES = {
  "@matomezu/release-notes:Release notes": "发行说明",
  "@matomezu/release-notes:No lines yet": "暂无条目",
} as const satisfies Partial<Record<MessageKey, string>>
