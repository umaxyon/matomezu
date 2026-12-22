// 中国語（簡体字）のプラグインの見た目（言語パックだけで、結ぶ見た目は無い）。画面の並びには訳の無い物を置き、訳は中国語（簡体字）で開くときだけ読み込む
import { definePluginUi } from "../../plugin-api/ui"
import { simplifiedChinesePlugin } from "./plugin"

export const LANGUAGE_ZH_CN_UI = definePluginUi(simplifiedChinesePlugin({}), {})

export const LANGUAGE_ZH_CN_LOADER = {
  lang: "zh-CN",
  load: async () => definePluginUi(simplifiedChinesePlugin((await import("./texts")).ZH_CN_TEXTS), {}),
}
