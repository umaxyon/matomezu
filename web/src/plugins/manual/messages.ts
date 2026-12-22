// マニュアルの画面と定義の文言
import { defineMessages } from "../../plugin-api"

export const MANUAL_MESSAGES = defineMessages({
  "Added plugin: {plugin}": { en: "Added plugin: {plugin}", ja: "追加プラグイン　{plugin}" },
  "Removing manuals": {
    en: "Uninstalling removes this plugin’s manuals, notes and marks on them. Reinstalling will not restore the notes or marks.",
    ja: "アンインストールすると、このプラグインのマニュアルと、そこに付けた付箋・マークが消えます。入れ直しても付箋・マークは戻りません。",
  },
  Manuals: { en: "Manuals", ja: "マニュアル" },
  "Read-only": { en: "Read-only", ja: "読み取り専用" },
  "Codex settings": { en: "Codex settings", ja: "Codex の設定" },
  "matomezu intro slides": { en: "matomezu intro slides", ja: "matomezu紹介スライド" },
  "matomezu intro image": { en: "matomezu intro image", ja: "matomezu紹介スライドの画像" },
  "Read about Codex settings": { en: "Read about Codex settings", ja: "Codex の設定を読む" },
})
