// tour の文言の中国語（簡体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_CN_TOUR = {
  "@matomezu/tour:Tour": "导览",
  "@matomezu/tour:Tours an AI sends to the user by mail": "AI 通过邮件发送给用户的导览",
  "@matomezu/tour:Tour mail": "导览",
  "@matomezu/tour:Send a tour": "发送导览",
  "@matomezu/tour:Take back a tour": "撤回导览",
  "@matomezu/tour:End a tour": "结束导览",
  "@matomezu/tour:Take the tour ({count} spots)": "开始导览（{count} 个站点）",
  "@matomezu/tour:Watched to the end": "已看完",
  "@matomezu/tour:Stopped at {seen} / {count}": "在 {seen} / {count} 处停止",
  "@matomezu/tour:The AI took this tour back": "AI 已撤回此导览",
} as const satisfies Partial<Record<MessageKey, string>>
