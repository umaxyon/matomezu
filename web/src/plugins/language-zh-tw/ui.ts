// 中国語（繁体字）のプラグインの見た目（言語パックだけで、結ぶ見た目は無い）。画面の並びには訳の無い物を置き、訳は中国語（繁体字）で開くときだけ読み込む
import { definePluginUi } from "../../plugin-api/ui"
import { traditionalChinesePlugin } from "./plugin"

export const LANGUAGE_ZH_TW_UI = definePluginUi(traditionalChinesePlugin({}), {})

export const LANGUAGE_ZH_TW_LOADER = {
  lang: "zh-TW",
  load: async () => definePluginUi(traditionalChinesePlugin((await import("./texts")).ZH_TW_TEXTS), {}),
}
