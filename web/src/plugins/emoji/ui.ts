// 絵文字のプラグインの見た目: 入力補助パネル（絵文字パネル）と、: と名前の入力サジェスト
import { definePluginUi } from "../../plugin-api/ui"
import { defineTextAssist, defineTextSuggester } from "../base/ui"
import { EMOJI_PLUGIN } from "."
import { PANEL } from "./commands"
import { EmojiPanel } from "./EmojiPanel"
import { SmileIcon } from "./icons"
import { kit } from "./kit"
import { useEmojiSuggest } from "./suggest"

const EMOJI_PANEL = defineTextAssist({
  id: PANEL,
  title: kit.message("Emoji"),
  Icon: SmileIcon,
  Panel: EmojiPanel,
})

const EMOJI_SUGGEST = defineTextSuggester({ id: kit.name("suggest"), useSuggest: useEmojiSuggest })

export const EMOJI_UI = definePluginUi(EMOJI_PLUGIN, { widgets: [EMOJI_PANEL, EMOJI_SUGGEST] })

declare module "../../core/catalog" {
  interface WidgetTable {
    "@matomezu/emoji:panel": typeof EMOJI_PANEL
    "@matomezu/emoji:suggest": typeof EMOJI_SUGGEST
  }
}
