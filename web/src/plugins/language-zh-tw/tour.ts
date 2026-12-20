// tour の文言の中国語（繁体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_TW_TOUR = {
  "@matomezu/tour:Tour": "導覽",
  "@matomezu/tour:Tours an AI sends to the user by mail": "AI 以郵件寄給使用者的導覽",
  "@matomezu/tour:Tour mail": "導覽",
  "@matomezu/tour:Send a tour": "寄送導覽",
  "@matomezu/tour:Take back a tour": "撤回導覽",
  "@matomezu/tour:End a tour": "結束導覽",
  "@matomezu/tour:Take the tour ({count} spots)": "參加導覽（{count} 個站點）",
  "@matomezu/tour:Watched to the end": "已看到最後",
  "@matomezu/tour:Stopped at {seen} / {count}": "停在 {seen} / {count}",
  "@matomezu/tour:The AI took this tour back": "AI 已撤回此導覽",
} as const satisfies Partial<Record<MessageKey, string>>
