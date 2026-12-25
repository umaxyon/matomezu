// イタリア語のプラグインの見た目（言語パックだけで、結ぶ見た目は無い）。画面の並びには訳の無い物を置き、訳はイタリア語で開くときだけ読み込む
import { definePluginUi } from "../../plugin-api/ui"
import { italianPlugin } from "./plugin"

export const LANGUAGE_IT_UI = definePluginUi(italianPlugin({}), {})

export const LANGUAGE_IT_LOADER = {
  lang: "it",
  load: async () => definePluginUi(italianPlugin((await import("./texts")).IT_TEXTS), {}),
}
