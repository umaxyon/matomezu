// 絵文字のプラグイン: どの入力Form でも、入力補助パネル（絵文字パネル）と、: と名前の入力サジェストで絵文字を挿す。絵文字の表（files/emoji/data.json）はこのプラグインが配る。
// 紙の上の絵文字を絵で描くのと絵文字セットは base
import { defineBuiltin } from "../../plugin-api/builtin"
import { PANEL_KEYS, PANEL_OPEN } from "./commands"
import { kit } from "./kit"
import { RECENT, SKIN_TONE } from "./settings"

export type { EmojiRow } from "./table"

export const EMOJI_PLUGIN = defineBuiltin(
  kit.plugin({
    title: "Emoji",
    description: "Pick emoji from a panel or with :name in any text field",
    userSettings: [RECENT, SKIN_TONE],
    commands: [PANEL_OPEN],
    keys: PANEL_KEYS,
  }),
)

declare module "../../core/catalog" {
  interface CommandTable {
    "@matomezu/emoji:panel-open": typeof PANEL_OPEN
  }
  interface UserSettingTable {
    "@matomezu/emoji:recent": typeof RECENT
    "@matomezu/emoji:skin-tone": typeof SKIN_TONE
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
