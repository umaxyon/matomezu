// スペイン語のプラグインの見た目（言語パックだけで、結ぶ見た目は無い）
import { definePluginUi } from "../../plugin-api/ui"
import { LANGUAGE_ES_PLUGIN } from "."

export const LANGUAGE_ES_UI = definePluginUi(LANGUAGE_ES_PLUGIN, {})
