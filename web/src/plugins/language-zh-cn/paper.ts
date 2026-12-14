// paper の文言の中国語（簡体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_CN_PAPER = {
  "@matomezu/paper:Place item": "放置项目",
  "@matomezu/paper:Move items": "移动项目",
  "@matomezu/paper:Update item": "更新项目",
  "@matomezu/paper:Resize item": "调整项目大小",
  "@matomezu/paper:Remove items": "移除项目",
  "@matomezu/paper:Reparent item": "更改项目的上级",
  "@matomezu/paper:Paste items": "粘贴项目",
  "@matomezu/paper:Cut": "剪切",
  "@matomezu/paper:Settings…": "设置…",
  "@matomezu/paper:Copy": "复制",
  "@matomezu/paper:Paste": "粘贴",
  "@matomezu/paper:Duplicate": "创建副本",
  "@matomezu/paper:Cannot be copied": "无法复制",
  "@matomezu/paper:It was copied in another matomezu": "已在另一个 matomezu 中复制",
  "@matomezu/paper:The plugins were updated, so this copy cannot be pasted": "插件已更新，无法粘贴此副本",
  "@matomezu/paper:Delete": "删除",
  "@matomezu/paper:Select all": "全选",
  "@matomezu/paper:Does not fit on the paper": "纸张放不下",
  "@matomezu/paper:No free spot": "没有空位",
  "@matomezu/paper:Paper": "纸张",
  "@matomezu/paper:Right-click: paper": "右键单击：纸张",
  "@matomezu/paper:Right-click: item": "右键单击：项目",
} as const satisfies Partial<Record<MessageKey, string>>
