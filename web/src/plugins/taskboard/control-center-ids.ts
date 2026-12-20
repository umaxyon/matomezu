// コントロールセンターなどの定義の id（別のプラグインの定義は id で選ぶ）: コントロールセンターのスクリーン（書き先・行き先）と、
// コンテンツエリアに出す表示のプラグイン状態 content-area（値はスロット content-areas に置いた画面のウィジェットの id）と、プロジェクトの画面のウィジェットの id
import type { PluginStateId, ScreenId, SlotId, WidgetId } from "../../plugin-api"
export const CONTROL_CENTER_SCREEN = "@matomezu/control-center:screen" satisfies ScreenId
export const CONTENT_AREA_STATE = "@matomezu/control-center:content-area" satisfies PluginStateId
export const PROJECTS_AREA = "@matomezu/control-center:projects-area" satisfies WidgetId
// コントロールセンターが開くスロット: サイドカラム・プロジェクトの画面の上・ワークルームの枠の列・参加者の行の下の 1 行
export const SIDE_COLUMN = "@matomezu/control-center:side-column" satisfies SlotId
export const CONTROL_CENTER_PROJECTS = "@matomezu/control-center:projects" satisfies SlotId
export const WORKROOM_COLUMNS = "@matomezu/control-center:workroom-columns" satisfies SlotId
export const WORKROOM_ROW_LINE = "@matomezu/control-center:workroom-row-line" satisfies SlotId
