// フランス語のプラグインの見た目（言語パックだけで、結ぶ見た目は無い）
import { definePluginUi } from "../../plugin-api/ui"
import { LANGUAGE_FR_PLUGIN } from "."

export const LANGUAGE_FR_UI = definePluginUi(LANGUAGE_FR_PLUGIN, {})
