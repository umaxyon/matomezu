// スクラップルック: スクラップトレイ（書庫のシステムフォルダ）でサムネイルを押すと開くダイアログと、そこから置く間の、置く先のステージの状態。
// 置けるのは、書庫のスクリーンと上下に並んだブックスクリーンのカレントのステージ（stageAboveLower）で、開いているページにスクラップフレームを置けるとき。
// そのときは書庫を引っ込め（上の行を窓いっぱいに広げる）、置く先のページ全体を収める倍率にして、置く先のステージにダイアログを開く。
// 掴むとダイアログを閉じて置こうとし（スクラップの大きさの点線の枠をポインタと一緒に運ぶ）、離した所が紙の上なら置く（carry.tsx）。置けなければダイアログに戻る。
// 置けないときは、書庫のスクリーンに、見るだけのダイアログを開く

import { kit } from "../kit"
import type { ViewAt } from "../zoom"
import { SCRAP } from "./scrap"

// スクラップルックのダイアログ: スクラップのレコード record。places は、開いたステージに置けるか（false なら書庫のスクリーンに開き、見るだけ）
export interface ScrapLookArgs {
  record: string
  places: boolean
}
export const SCRAP_LOOK_DIALOG = kit.defineDialogWith<ScrapLookArgs>()({
  id: "scrap-look",
  title: "Look at the scrap",
  content: a => ({ kind: SCRAP.id, id: a.record }),
})

// スクラップルックを開くコマンドと、消す確かめを開くコマンドの id（look-open.ts。スクラップトレイの shownRows が名乗る）
export const LOOK_OPEN_ID = "scrap-look-open"
export const REMOVE_ASK_ID = "scrap-remove-ask"

// スクラップのレコード record をスクラップトレイから消す確かめのダイアログ（書庫の行の Delete が開く）
export const SCRAP_REMOVE_DIALOG = kit.defineDialogWith<{ record: string }>()({
  id: "scrap-remove",
  title: "Remove a scrap",
  content: a => ({ kind: SCRAP.id, id: a.record }),
})

// 置く先のステージの、スクラップルックを開いてから終えるまでの状態: スクラップのレコード record、開いた書庫のスクリーン library、開く前の見え方 back（置けたか、やめたら戻す）。
// 掴んで運んでいる間は、ステージの「離したときに置く」印（toolbox/release.ts）も立てる
export interface ScrapLook {
  record: string
  library: string
  back: ViewAt
}
export const SCRAP_LOOK = kit.definePluginStateOf<ScrapLook>()({ id: "scrap-look", scope: "stage" })

export const SCRAP_LOOK_STATES = [SCRAP_LOOK] as const
