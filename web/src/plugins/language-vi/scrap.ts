// scrap の文言のベトナム語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const VI_SCRAP = {
  "@matomezu/scrap:Scrap box": "Mẩu cắt",
  "@matomezu/scrap:Scrap settings": "Cài đặt mẩu cắt",
  "@matomezu/scrap:Border": "Viền",
  "@matomezu/scrap:Border color": "Màu viền",
  "@matomezu/scrap:Cancel": "Hủy",
  "@matomezu/scrap:OK": "OK",
} as const satisfies Partial<Record<MessageKey, string>>
