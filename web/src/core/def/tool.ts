// 道具の定義: ステージか、ステージを並べないスクリーンで、ポインタが何をするか。道具は組（ToolSetDef）にまとめ、ページのタイプ（PageTypeDef の tools）と
// ステージを並べないスクリーンの定義（ScreenDef の tools）が、使う組を id で名指す。
// 道具で何をするかは、描くビュー（プレゼンテーション・アイテム・スクリーンのビュー）が今の道具の定義を見て決める。土台が見るのは pans・performs と、組の places だけ:
// pans はステージをドラッグすると紙をずらす道具、
// performs はその道具で行うアクション（ステージなら開いているページで、スクリーンなら定義の toolsOn が答えるレコードで問い、どれも認可ステップに止められるなら、
// その道具は使えず、組の使える道具に替わる。表に無いアクションは W012）。
// ほかのプラグインが道具ごとに読むものは、読む側が ToolExtras（定義オブジェクトの拡張ポイント）に書き足す。
// アイコンは、見た目を結ぶとき（ui/plugin.ts の toolIcons）にこの id で結ぶ
import type { ActionId, ToolExtras, ToolSetExtras } from "../catalog"
import type { MessageKey } from "../i18n/i18n"

export interface ToolDef<Tt extends string = MessageKey> extends ToolExtras {
  id: string // 本当の id（例: @matomezu/base:hand）
  title: Tt
  pans?: boolean
  performs?: readonly ActionId[]
}

// 道具の組。並びは回す順で、先頭が初めの道具（ほかのプラグインの道具も、本当の id で並べられる）
export interface ToolSetDef extends ToolSetExtras {
  id: string
  tools: readonly string[]
  // 組のうち、アイテムを置く道具（tools のどれか: E089。置こうとすると、この道具に替える）。ステージを並べないスクリーンが名指す組には書けない（置く紙が無い: E086）
  places?: string
}
