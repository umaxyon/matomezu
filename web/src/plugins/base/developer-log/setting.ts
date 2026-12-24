// 実行ログ: 入の間だけ、常駐が AI の MCP 公開ツールの呼び出しとその結末をメモリに持ち、コントロールセンターに見る画面を出す（利用者の設定の項目）
import { z } from "zod"
import { kit } from "../kit"

export const DEVELOPER_LOG = kit.defineSetting({
  id: "developer-log",
  title: "Execution log",
  help: kit.message(
    "Adds a screen to the control center that shows the calls of AIs and the warnings. For people who make plugins. Only calls made after you turn it on are kept.",
  ),
  schema: z.boolean(),
  role: "developer-log",
  default: false,
  userOnly: true,
})
