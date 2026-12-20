// scrap の文言の中国語（簡体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_CN_SCRAP = {
  "@matomezu/scrap:Scrap box": "剪贴",
  "@matomezu/scrap:Scrap settings": "剪贴设置",
  "@matomezu/scrap:Border": "边框",
  "@matomezu/scrap:Border color": "边框颜色",
  "@matomezu/scrap:Cancel": "取消",
  "@matomezu/scrap:OK": "确定",
} as const satisfies Partial<Record<MessageKey, string>>
