// 韓国語のプラグインの見た目（言語パックだけで、結ぶ見た目は無い）
import { definePluginUi } from "../../plugin-api/ui"
import { LANGUAGE_KO_PLUGIN } from "."

export const LANGUAGE_KO_UI = definePluginUi(LANGUAGE_KO_PLUGIN, {})
