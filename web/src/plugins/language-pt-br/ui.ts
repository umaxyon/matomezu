// ポルトガル語（ブラジル）のプラグインの見た目（言語パックだけで、結ぶ見た目は無い）。画面の並びには訳の無い物を置き、訳はポルトガル語（ブラジル）で開くときだけ読み込む
import { definePluginUi } from "../../plugin-api/ui"
import { brazilianPortuguesePlugin } from "./plugin"

export const LANGUAGE_PT_BR_UI = definePluginUi(brazilianPortuguesePlugin({}), {})

export const LANGUAGE_PT_BR_LOADED = {
  lang: "pt-BR",
  load: async () => definePluginUi(brazilianPortuguesePlugin((await import("./texts")).PT_BR_TEXTS), {}),
}
