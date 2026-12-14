// markdown の文言の中国語（繁体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_TW_MARKDOWN = {
  "@matomezu/markdown:Meeting notes": "會議紀錄",
  "@matomezu/markdown:To write down a meeting: what was decided and what is left to do":
    "記錄會議：決定了什麼、還有什麼要做",
  "@matomezu/markdown:Weekly meeting": "每週會議",
  "@matomezu/markdown:Decided": "已決定",
  "@matomezu/markdown:Release on the 20th": "20日發布",
  "@matomezu/markdown:Keep the old screen for a month": "舊畫面保留一個月",
  "@matomezu/markdown:To do": "待辦",
  "@matomezu/markdown:Update the manual": "更新手冊",
  "@matomezu/markdown:Tell the customers": "通知顧客",
  "@matomezu/markdown:Markdown": "Markdown",
  "@matomezu/markdown:GitHub-like": "類 GitHub",
  "@matomezu/markdown:Source": "原始碼",
  "@matomezu/markdown:Preview": "預覽",
  "@matomezu/markdown:Source only": "僅原始碼",
  "@matomezu/markdown:Side by side": "左右並排",
  "@matomezu/markdown:Top and bottom": "上下並排",
  "@matomezu/markdown:Preview only": "僅預覽",
  "@matomezu/markdown:Panes": "窗格",
  "@matomezu/markdown:Line numbers": "行號",
  "@matomezu/markdown:Underline the cursor line": "為游標所在行加底線",
  "@matomezu/markdown:Show spaces and tabs": "顯示空格與定位字元",
  "@matomezu/markdown:Tab key": "Tab 鍵",
  "@matomezu/markdown:Number of spaces": "空格數",
  "@matomezu/markdown:Spaces": "空格",
  "@matomezu/markdown:Tab": "定位字元",
  "@matomezu/markdown:Right-click: Markdown": "右鍵：Markdown",
} as const satisfies Partial<Record<MessageKey, string>>
