// フランス語のプラグインの見た目（言語パックだけで、結ぶ見た目は無い）。画面の並びには訳の無い物を置き、訳はフランス語で開くときだけ読み込む
import { definePluginUi } from "../../plugin-api/ui"
import { frenchPlugin } from "./plugin"

export const LANGUAGE_FR_UI = definePluginUi(frenchPlugin({}), {})

export const LANGUAGE_FR_LOADER = {
  lang: "fr",
  load: async () => definePluginUi(frenchPlugin((await import("./texts")).FR_TEXTS), {}),
}
