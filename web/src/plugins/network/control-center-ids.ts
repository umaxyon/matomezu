// コントロールセンターの定義の id（別のプラグインの定義は id で選ぶ）: スクリーン、選んでいる物のプラグイン状態（値は { kind, id }。スクリーンごと）と、ほかのホストの節・詳しい所を置くスロット
import type { PluginStateId, ScreenId, SlotId } from "../../plugin-api"
export const PICKED_STATE = "@matomezu/control-center:picked" satisfies PluginStateId
export const BELOW_PARTICIPANTS = "@matomezu/control-center:below-participants" satisfies SlotId
export const PICKED_DETAIL = "@matomezu/control-center:picked-detail" satisfies SlotId
export const CONTROL_CENTER_SCREEN = "@matomezu/control-center:screen" satisfies ScreenId
