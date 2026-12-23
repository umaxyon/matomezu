// スペイン語のプラグインの見た目（言語パックだけで、結ぶ見た目は無い）。画面の並びには訳の無い物を置き、訳はスペイン語で開くときだけ読み込む
import { definePluginUi } from "../../plugin-api/ui"
import { spanishPlugin } from "./plugin"

export const LANGUAGE_ES_UI = definePluginUi(spanishPlugin({}), {})

export const LANGUAGE_ES_LOADER = {
  lang: "es",
  load: async () => definePluginUi(spanishPlugin((await import("./texts")).ES_TEXTS), {}),
}
