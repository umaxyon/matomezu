// 参加の要求が添える、ADE のワークスペースの名前と AI の UI（利用者がその会話と話している所）の形と、画面に出す文
import { z } from "zod"
import type { MessageKey } from "../../../core/i18n/i18n"
import { kit } from "../kit"

// ADE のワークスペースの名前の、いちばん多い文字の数。常駐も参加の頼みをこの数で断り、MCP はこの数に切って添える（internal/aiwire の AdeWorkspaceMax）
export const ADE_WORKSPACE_MAX = 120
// ADE のワークスペースの名前（MCP が ADE に訊いて添えた物）
export const ADE_WORKSPACE = z
  .string()
  .trim()
  .min(1)
  .refine(name => [...name].length <= ADE_WORKSPACE_MAX)

// AI の UI（利用者がその会話と話している所。MCP が AI のプログラムの部品に訊いて添える）。値は閉じた組にせず、短い文字なら受ける
// （AI のプログラムの部品が新しい値を添えても断らずに残し、画面はそのまま出す）
export const AI_UI = z
  .string()
  .trim()
  .min(1)
  .refine(ui => [...ui].length <= 40)
// 分かる AI の UI を画面に出す文の鍵: 端末と、Claude Desktop などのデスクトップのアプリ
const AI_UI_LABELS: Readonly<Record<string, MessageKey>> = {
  terminal: kit.message("Terminal"),
  desktop: kit.message("Desktop"),
}
// AI の UI を画面に出す文（参加の頼みの郵便と、コントロールセンターのワークルームの枠が使う）: 分かる値は訳し、ほかの値はそのまま
export const aiUiText = (ui: string, t: (key: MessageKey) => string): string => {
  const label = AI_UI_LABELS[ui]
  return label ? t(label) : ui
}
