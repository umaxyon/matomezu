// ドイツ語のプラグインの見た目（言語パックだけで、結ぶ見た目は無い）。画面の並びには訳の無い物を置き、訳はドイツ語で開くときだけ読み込む
import { definePluginUi } from "../../plugin-api/ui"
import { germanPlugin } from "./plugin"

export const LANGUAGE_DE_UI = definePluginUi(germanPlugin({}), {})

export const LANGUAGE_DE_LOADER = {
  lang: "de",
  load: async () => definePluginUi(germanPlugin((await import("./texts")).DE_TEXTS), {}),
}
