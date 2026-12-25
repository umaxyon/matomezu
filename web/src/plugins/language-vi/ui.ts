// ベトナム語のプラグインの見た目（言語パックだけで、結ぶ見た目は無い）。画面の並びには訳の無い物を置き、訳はベトナム語で開くときだけ読み込む
import { definePluginUi } from "../../plugin-api/ui"
import { vietnamesePlugin } from "./plugin"

export const LANGUAGE_VI_UI = definePluginUi(vietnamesePlugin({}), {})

export const LANGUAGE_VI_LOADER = {
  lang: "vi",
  load: async () => definePluginUi(vietnamesePlugin((await import("./texts")).VI_TEXTS), {}),
}
