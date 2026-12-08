// タスクボードが開くスロットの名前（taskboard の ui で、core/catalog.ts の SlotTable に書き足す）
import { kit } from "../kit"

// プロジェクトのレーンの右に並べる、プラグインフレームを置くスロット。追加プラグインが、自分の描く枠を足す（レーンではなく、プロジェクトのデータに無い）。そのボードのプロジェクトの id を受け取る
export const PLUGIN_FRAMES = kit.name("plugin-frames")

// ストーリーの地図の帯の［＋ ストーリー］の右に並べるボタンを置くスロット。そのストーリーの地図のプロジェクトの id を受け取る
export const STORY_MAP_FOOTER = kit.name("story-map-footer")
