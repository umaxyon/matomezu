// paper の文言の中国語（繁体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_TW_PAPER = {
  "@matomezu/paper:Place item": "放置項目",
  "@matomezu/paper:Move items": "移動項目",
  "@matomezu/paper:Update item": "更新項目",
  "@matomezu/paper:Resize item": "調整項目大小",
  "@matomezu/paper:Remove items": "移除項目",
  "@matomezu/paper:Reparent item": "變更項目的上層",
  "@matomezu/paper:Paste items": "貼上項目",
  "@matomezu/paper:Cut": "剪下",
  "@matomezu/paper:Settings…": "設定…",
  "@matomezu/paper:Copy": "複製",
  "@matomezu/paper:Paste": "貼上",
  "@matomezu/paper:Duplicate": "建立副本",
  "@matomezu/paper:Cannot be copied": "無法複製",
  "@matomezu/paper:It was copied in another matomezu": "這是在另一個 matomezu 中複製的",
  "@matomezu/paper:The plugins were updated, so this copy cannot be pasted": "外掛已更新，因此無法貼上此複製內容",
  "@matomezu/paper:Delete": "刪除",
  "@matomezu/paper:Select all": "全選",
  "@matomezu/paper:Does not fit on the paper": "超出紙張範圍",
  "@matomezu/paper:No free spot": "沒有空位",
  "@matomezu/paper:Paper": "紙張",
  "@matomezu/paper:Right-click: paper": "右鍵：紙張",
  "@matomezu/paper:Right-click: item": "右鍵：項目",
} as const satisfies Partial<Record<MessageKey, string>>
