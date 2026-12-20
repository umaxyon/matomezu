// タスクボードが開くスロットの名前（taskboard の ui で、core/catalog.ts の SlotTable に書き足す）
import { kit } from "../kit"

// プロジェクトのレーンの右に並べる、プラグインフレームを置くスロット。追加プラグインが、自分の描く枠を足す（レーンではなく、プロジェクトのデータに無い）。そのボードのプロジェクトの id と、プロジェクトの画面の一番上のボードかを受け取る
export const PLUGIN_FRAMES = kit.name("plugin-frames")

// レーンのチケットカードの並びの先頭に置く、プラグインフレームのスロット。追加プラグインが、レーンの中に自分の描く枠を足す（チケットではない）。そのボードのプロジェクトとレーンの id と、一番上のボードかを受け取る
export const LANE_FRAMES = kit.name("lane-frames")

// ストーリーの地図の帯の［＋ ストーリー］の右に並べるボタンを置くスロット。そのストーリーの地図のプロジェクトの id を受け取る
export const STORY_MAP_FOOTER = kit.name("story-map-footer")

// 題の帯からの切り替えを、入力中の文を確かめてから行えるようにする。
export const WORKFLOW_VIEW = kit.name("workflow-view")
