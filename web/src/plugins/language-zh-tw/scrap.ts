// scrap の文言の中国語（繁体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_TW_SCRAP = {
  "@matomezu/scrap:Scrap box": "剪貼",
  "@matomezu/scrap:Scrap settings": "剪貼設定",
  "@matomezu/scrap:Border": "邊框",
  "@matomezu/scrap:Border color": "邊框顏色",
  "@matomezu/scrap:Cancel": "取消",
  "@matomezu/scrap:OK": "確定",
} as const satisfies Partial<Record<MessageKey, string>>
