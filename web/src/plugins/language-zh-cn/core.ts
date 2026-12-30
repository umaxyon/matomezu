// 土台の文言の中国語（簡体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_CN_CORE = {
  "An edit could not be saved": "无法保存编辑",
  "Timed out": "超时",
  "This was not sent. Click the screen once, then try again": "未发送。请先点击一次屏幕，然后重试",
  "Text that changed while the AI was using this browser was not kept. Check what you wrote":
    "AI 操作此浏览器期间更改的文字未保留。请检查您写的内容",
  "The data written by another version of the plugin is kept, so this cannot be written":
    "插件的其他版本写入的数据已保留，因此无法写入",
  "Whole screen": "整个界面",
  "Screens without stages": "没有舞台的界面",
  "While writing text": "编写文字时",
  Stage: "舞台",
  "While a dialog is open": "对话框打开时",
  "While a context menu is open": "上下文菜单打开时",
  "While the right-press menu is open": "右键长按菜单打开时",
} as const satisfies Partial<Record<MessageKey, string>>
