// 韓国語のプラグインの見た目（言語パックだけで、結ぶ見た目は無い）。画面の並びには訳の無い物を置き、訳は韓国語で開くときだけ読み込む
import { definePluginUi } from "../../plugin-api/ui"
import { koreanPlugin } from "./plugin"

export const LANGUAGE_KO_UI = definePluginUi(koreanPlugin({}), {})

export const LANGUAGE_KO_LOADED = {
  lang: "ko",
  load: async () => definePluginUi(koreanPlugin((await import("./texts")).KO_TEXTS), {}),
}
