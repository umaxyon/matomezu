// OpenCode のデスクトップ版の画面のプラグイン: アプリの窓ごとに動く。することは clear.ts
import plugin from "@opencode/plugin"
import { startClears } from "./clear"

export default plugin.defineWindow(ctx => {
  startClears({
    Server: ctx.GetService("Server"),
    Sessions: ctx.GetService("Sessions"),
    Tabs: ctx.GetService("Tabs"),
  })
})
