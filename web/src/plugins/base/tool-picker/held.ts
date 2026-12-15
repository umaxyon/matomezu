// 見せたまま持つ右プレスメニューのプラグイン状態の宣言: ランドマークの準備が開いた物は、ポインタが離れても、窓から焦点が外れても、窓の大きさが変わっても閉じず、準備を戻すときに閉じる（持つのは hold-picker.tsx）
import type { Point } from "../../../core/geom"
import { kit } from "../kit"

// 持っている右プレスメニューを出した所（画面の座標。持っていなければ無し）
export const HELD_PICKER = kit.definePluginStateOf<Point>()({ id: "held-picker", scope: "window" })
