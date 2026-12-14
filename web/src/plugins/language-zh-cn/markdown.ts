// markdown の文言の中国語（簡体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_CN_MARKDOWN = {
  "@matomezu/markdown:Meeting notes": "会议记录",
  "@matomezu/markdown:To write down a meeting: what was decided and what is left to do":
    "记录会议：决定了什么，还有什么待办",
  "@matomezu/markdown:Weekly meeting": "每周例会",
  "@matomezu/markdown:Decided": "已决定",
  "@matomezu/markdown:Release on the 20th": "20 日发布",
  "@matomezu/markdown:Keep the old screen for a month": "旧界面保留一个月",
  "@matomezu/markdown:To do": "待办",
  "@matomezu/markdown:Update the manual": "更新手册",
  "@matomezu/markdown:Tell the customers": "通知客户",
  "@matomezu/markdown:Markdown": "Markdown",
  "@matomezu/markdown:GitHub-like": "类 GitHub",
  "@matomezu/markdown:Source": "源码",
  "@matomezu/markdown:Preview": "预览",
  "@matomezu/markdown:Source only": "仅源码",
  "@matomezu/markdown:Side by side": "左右并排",
  "@matomezu/markdown:Top and bottom": "上下并排",
  "@matomezu/markdown:Preview only": "仅预览",
  "@matomezu/markdown:Panes": "窗格",
  "@matomezu/markdown:Line numbers": "行号",
  "@matomezu/markdown:Underline the cursor line": "为光标所在行加下划线",
  "@matomezu/markdown:Show spaces and tabs": "显示空格和制表符",
  "@matomezu/markdown:Tab key": "Tab 键",
  "@matomezu/markdown:Number of spaces": "空格数",
  "@matomezu/markdown:Spaces": "空格",
  "@matomezu/markdown:Tab": "制表符",
  "@matomezu/markdown:Right-click: Markdown": "右键单击：Markdown",
} as const satisfies Partial<Record<MessageKey, string>>
