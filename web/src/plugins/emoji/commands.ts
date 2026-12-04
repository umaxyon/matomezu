// 絵文字パネルを開くコマンド（焦点のある入力Form に開く。開いていれば閉じる）と、そのキー（文字を書いている間の Mod+;）
import { textAssistCommand } from "../base"
import { kit } from "./kit"

// 入力補助パネルのウィジェットの id（このプラグインの ui の defineTextAssist と同じ）
export const PANEL = kit.name("panel")

export const PANEL_OPEN = kit.defineScreenCommand({
  id: "panel-open",
  title: "Open emoji panel",
  ...textAssistCommand(PANEL),
})

export const PANEL_KEYS = [
  kit.defineKey({ id: "panel-open-mod-semicolon", key: "Mod+;", command: PANEL_OPEN.id, scope: "text" }),
]
